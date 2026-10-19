// STU-PE2: tools/anim-cli.js, clips from saved poses and their exports without the browser (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const A = require('../public/js/pose/anim.js');
const GLB = require('../public/js/pose/glb.js');
const { main } = require('../tools/anim-cli.js');

const run = (argv) => {
  let out = '';
  let err = '';
  const code = main(argv, { out: (s) => { out += s; }, err: (s) => { err += s; } });
  return { code, out, err };
};
const pose = (joints, pos) => ({ version: 1, root: { pos: pos || [0, 0, 0.95] }, joints });
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'anim-cli-'));

test('--poses builds an evenly spaced looping clip and prints it', () => {
  const dir = tmp();
  // a saved pose (meta.json shape, with .pose) and a bare pose both work
  fs.writeFileSync(path.join(dir, 'a.json'), JSON.stringify({ id: 'x', pose: pose({ l_hip: { bend: 30 } }) }));
  fs.writeFileSync(path.join(dir, 'b.json'), JSON.stringify(pose({ r_hip: { bend: 30 } })));
  const r = run(['--poses', `${path.join(dir, 'a.json')},${path.join(dir, 'b.json')}`, '--fps', '12', '--length', '1.2']);
  assert.strictEqual(r.code, 0, r.err);
  const clip = JSON.parse(r.out);
  assert.deepStrictEqual({ ...clip, keys: undefined }, { version: 1, fps: 12, length: 1.2, loop: true, keys: undefined });
  assert.deepStrictEqual(clip.keys.map((k) => k.t), [0, 0.6]);
  assert.deepStrictEqual(clip.keys.map((k) => k.ease), ['ease-in-out', 'ease-in-out']);
  assert.strictEqual(clip.keys[0].pose.joints.l_hip.bend, 30);
  const r2 = run(['--poses', `${path.join(dir, 'a.json')},${path.join(dir, 'b.json')}`, '--no-loop', '--ease', 'linear', '--times', '0,0.9']);
  assert.strictEqual(r2.code, 0, r2.err);
  const c2 = JSON.parse(r2.out);
  assert.strictEqual(c2.loop, false);
  assert.strictEqual(c2.length, 1, 'default length');
  assert.deepStrictEqual(c2.keys.map((k) => [k.t, k.ease]), [[0, 'linear'], [0.9, 'linear']]);
  const one = run(['--poses', path.join(dir, 'a.json'), '--no-loop']);
  assert.deepStrictEqual(JSON.parse(one.out).keys.map((k) => k.t), [0], 'one pose: t = 0');
  const nl = run(['--poses', `${path.join(dir, 'a.json')},${path.join(dir, 'b.json')},${path.join(dir, 'a.json')}`, '--no-loop', '--length', '2']);
  assert.deepStrictEqual(JSON.parse(nl.out).keys.map((k) => k.t), [0, 1, 2], 'one-shot: the last pose sits on the end');
});

test('--clip with --out writes the export picked by the file extension', () => {
  const dir = tmp();
  let c = A.newClip({ fps: 4, length: 1 });
  c = A.setKey(c, 0, pose({ l_hip: { bend: 30 } }), 'linear');
  c = A.setKey(c, 0.5, pose({ r_hip: { bend: 30 } }), 'linear');
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify(c));
  const at = (f) => path.join(dir, f);
  let r = run(['--clip', at('c.json'), '--out', at('w.bvh')]);
  assert.strictEqual(r.code, 0, r.err);
  assert.match(fs.readFileSync(at('w.bvh'), 'utf8'), /^HIERARCHY/);
  assert.ok(r.err.includes(at('w.bvh')), 'says where it wrote');
  r = run(['--clip', at('c.json'), '--out', at('w.glb'), '--hands']);
  assert.strictEqual(r.code, 0, r.err);
  assert.ok(GLB.unpack(new Uint8Array(fs.readFileSync(at('w.glb')))).json.nodes.some((n) => n.name === 'r_pinky_dip'));
  r = run(['--clip', at('c.json'), '--out', at('s.png'), '--width', '64', '--height', '96', '--cols', '2']);
  assert.strictEqual(r.code, 0, r.err);
  assert.strictEqual(fs.readFileSync(at('s.png')).readUInt32BE(16), 128);
  r = run(['--clip', at('c.json'), '--out', at('f.json'), '--width', '64', '--height', '96']);
  assert.strictEqual(r.code, 0, r.err);
  assert.strictEqual(JSON.parse(fs.readFileSync(at('f.json'), 'utf8')).frames.length, 4);
  r = run(['--clip', at('c.json'), '--sample', '0.25']);
  assert.strictEqual(r.code, 0, r.err);
  assert.ok(Math.abs(JSON.parse(r.out).joints.l_hip.bend - 15) < 1e-6, 'sample prints the pose at t');
});

test('errors go to stderr with exit code 1', () => {
  const dir = tmp();
  let r = run(['--colour', 'red']);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.err.trim(), 'error: unknown flag --colour');
  r = run([]);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.err.trim(), 'error: give --clip FILE or --poses FILE,FILE,...');
  fs.writeFileSync(path.join(dir, 'c.json'), JSON.stringify({ version: 1, fps: 0, length: 1, keys: [] }));
  r = run(['--clip', path.join(dir, 'c.json')]);
  assert.strictEqual(r.code, 1);
  assert.match(r.err, /^error: fps must be a whole number/);
  fs.writeFileSync(path.join(dir, 'p.json'), JSON.stringify(pose({})));
  r = run(['--poses', path.join(dir, 'p.json'), '--out', path.join(dir, 'x.gif')]);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.err.trim(), 'error: --out must end in .bvh, .glb, .png or .json');
  r = run(['--poses', `${path.join(dir, 'p.json')},${path.join(dir, 'p.json')}`, '--times', '0']);
  assert.strictEqual(r.code, 1);
  assert.strictEqual(r.err.trim(), 'error: --times needs one time per pose');
});
