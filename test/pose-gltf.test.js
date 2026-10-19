// STU-PE2: public/js/pose/gltf.js (skinned mannequin + the clip as a glTF animation), written before the code.
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/pose/vec.js');
const S = require('../public/js/pose/skeleton.js');
const FK = require('../public/js/pose/fk.js');
const Q = require('../public/js/pose/quat.js');
const A = require('../public/js/pose/anim.js');
const BVH = require('../public/js/pose/bvh.js');
const GLB = require('../public/js/pose/glb.js');
const GL = require('../public/js/pose/gltf.js');

const pose = (joints, pos) => ({ version: 1, root: { pos: pos || [0, 0, 0.95] }, joints });
const yUp = (p) => [p[0], p[2], -p[1]];

function readAccessor(json, bin, i) {
  const acc = json.accessors[i];
  const bv = json.bufferViews[acc.bufferView];
  const n = { SCALAR: 1, VEC3: 3, VEC4: 4, MAT4: 16 }[acc.type];
  const T = { 5126: Float32Array, 5123: Uint16Array }[acc.componentType];
  const off = (bv.byteOffset || 0) + (acc.byteOffset || 0);
  assert.strictEqual(off % T.BYTES_PER_ELEMENT, 0, 'aligned');
  assert.ok(off + acc.count * n * T.BYTES_PER_ELEMENT <= bv.byteOffset + bv.byteLength, 'inside its view');
  const arr = new T(bin.buffer.slice(bin.byteOffset + off, bin.byteOffset + off + acc.count * n * T.BYTES_PER_ELEMENT));
  const out = [];
  for (let k = 0; k < acc.count; k++) out.push(n === 1 ? arr[k] : [...arr.subarray(k * n, k * n + n)]);
  return out;
}

function clip() {
  let c = A.newClip({ fps: 6, length: 1 });
  c = A.setKey(c, 0, pose({ l_hip: { bend: 30 }, r_knee: { bend: -40 }, l_elbow: { bend: 60 }, chest: { twist: 10 } }, [0, 0, 0.93]), 'linear');
  c = A.setKey(c, 0.5, pose({ r_hip: { bend: 30 }, l_knee: { bend: -40 }, r_shoulder: { bend: 40, side: 20 } }, [0, -0.5, 0.96]), 'linear');
  return c;
}

test('gltf: skinned mannequin with one node per joint and the clip as an animation', () => {
  const c = clip();
  const names = BVH.jointNames(false);
  const { json, bin } = GL.toGLTF(c);
  assert.strictEqual(json.asset.version, '2.0');
  assert.strictEqual(json.buffers.length, 1);
  assert.strictEqual(json.buffers[0].byteLength, bin.length);
  for (const bv of json.bufferViews) assert.strictEqual((bv.byteOffset || 0) % 4, 0, 'bufferViews start on 4 bytes');
  assert.strictEqual(json.nodes.length, names.length + 1);
  names.forEach((n, i) => {
    assert.strictEqual(json.nodes[i].name, n);
    const parent = S.byName[n].parent;
    const want = parent ? yUp(V.sub(S.byName[n].rest, S.byName[parent].rest)) : yUp(S.byName[n].rest);
    for (let k = 0; k < 3; k++) assert.ok(Math.abs(json.nodes[i].translation[k] - want[k]) < 1e-6, `${n} translation`);
    const kids = names.map((m, j) => (S.byName[m].parent === n ? j : -1)).filter((j) => j >= 0);
    assert.deepStrictEqual(json.nodes[i].children || [], kids, `${n} children`);
  });
  const meshNode = json.nodes[names.length];
  assert.strictEqual(meshNode.mesh, 0);
  assert.strictEqual(meshNode.skin, 0);
  assert.deepStrictEqual(json.scenes[json.scene].nodes, [0, names.length]);
  assert.deepStrictEqual(json.skins[0].joints, names.map((_, i) => i));
  const ibm = readAccessor(json, bin, json.skins[0].inverseBindMatrices);
  names.forEach((n, i) => {
    const t = yUp(S.byName[n].rest);
    const want = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -t[0], -t[1], -t[2], 1];
    for (let k = 0; k < 16; k++) assert.ok(Math.abs(ibm[i][k] - want[k]) < 1e-6, `${n} inverse bind`);
  });
  const prim = json.meshes[0].primitives[0];
  const pos = readAccessor(json, bin, prim.attributes.POSITION);
  const acc = json.accessors[prim.attributes.POSITION];
  for (let k = 0; k < 3; k++) {
    assert.ok(Math.abs(acc.min[k] - Math.min(...pos.map((p) => p[k]))) < 1e-6, 'POSITION min');
    assert.ok(Math.abs(acc.max[k] - Math.max(...pos.map((p) => p[k]))) < 1e-6, 'POSITION max');
  }
  assert.strictEqual(readAccessor(json, bin, prim.indices).length, names.length * 36);
  assert.ok(prim.attributes.JOINTS_0 !== undefined && prim.attributes.WEIGHTS_0 !== undefined);
  assert.strictEqual(json.accessors[prim.attributes.JOINTS_0].componentType, 5123);

  const anim = json.animations[0];
  assert.strictEqual(anim.channels.length, names.length + 1);
  const times = readAccessor(json, bin, anim.samplers[0].input);
  const want = [...A.frameTimes(c), c.length];
  assert.strictEqual(times.length, want.length, 'a looping clip closes with t = length');
  times.forEach((t, k) => assert.ok(Math.abs(t - want[k]) < 1e-6, `time ${k}`));
  const tin = json.accessors[anim.samplers[0].input];
  assert.ok(Math.abs(tin.min[0] - 0) < 1e-9 && Math.abs(tin.max[0] - c.length) < 1e-6, 'input min/max');

  // walk the node tree at every frame: joints land where the Studio FK puts them
  const rot = {};
  let root = null;
  for (const ch of anim.channels) {
    const s = anim.samplers[ch.sampler];
    assert.strictEqual(s.interpolation, 'LINEAR');
    const out = readAccessor(json, bin, s.output);
    if (ch.target.path === 'rotation') rot[ch.target.node] = out;
    else if (ch.target.path === 'translation') {
      assert.strictEqual(ch.target.node, 0);
      root = out;
    }
  }
  assert.ok(root, 'root translation channel');
  want.forEach((t, k) => {
    const w = FK.solve(A.sample(c, t));
    const gpos = [];
    const grot = [];
    names.forEach((n, i) => {
      const R = Q.toMat(rot[i][k]);
      const parent = S.byName[n].parent;
      if (!parent) {
        gpos[i] = root[k];
        grot[i] = R;
      } else {
        const pi = names.indexOf(parent);
        gpos[i] = V.add(gpos[pi], V.matVec(grot[pi], json.nodes[i].translation));
        grot[i] = V.matMul(grot[pi], R);
      }
      const d = V.len(V.sub(gpos[i], yUp(w.pos[n])));
      assert.ok(d < 1e-4, `frame ${k} ${n} off by ${d}`);
    });
  });
});

test('toGLB packs toGLTF; hands add the finger joints', () => {
  const c = clip();
  const g = GL.toGLB(c);
  const { json } = GLB.unpack(g);
  assert.strictEqual(json.nodes.length, BVH.jointNames(false).length + 1);
  const h = GLB.unpack(GL.toGLB(c, { hands: true })).json;
  assert.strictEqual(h.nodes.length, BVH.jointNames(true).length + 1);
  let one = A.newClip({ fps: 4, length: 1, loop: false });
  one = A.setKey(one, 0, pose({}), 'linear');
  const j1 = GL.toGLTF(one);
  assert.strictEqual(j1.json.accessors[j1.json.animations[0].samplers[0].input].count, 5, 'one-shot: frameTimes only');
});
