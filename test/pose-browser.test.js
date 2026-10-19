// STU-PE1: the pose modules as the browser loads them (classic scripts in index.html order, no module/require):
// every file registers itself on globalThis.KKPose under the name the editor uses.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

test('index.html order loads every pose module onto KKPose', () => {
  const html = fs.readFileSync(path.join(__dirname, '../public/index.html'), 'utf8');
  const files = [...html.matchAll(/<script src="\/js\/pose\/([\w-]+\.js)"><\/script>/g)].map(m => m[1]);
  assert.deepStrictEqual(files, ['vec.js', 'skeleton.js', 'fk.js', 'ik.js', 'lookat.js', 'presets.js', 'ops.js', 'project.js',
    'raster.js', 'draw-openpose.js', 'depth-parts.js', 'depth.js', 'partmap.js', 'posecheck.js', 'quat.js', 'anim.js', 'clips.js']);
  const ctx = vm.createContext({});
  ctx.globalThis = ctx;
  for (const f of files) vm.runInContext(fs.readFileSync(path.join(__dirname, '../public/js/pose', f), 'utf8'), ctx, { filename: f });
  const K = ctx.KKPose;
  assert.deepStrictEqual(Object.keys(K).sort(), ['anim', 'clips', 'depth', 'depthParts', 'draw', 'fk', 'ik', 'lookat', 'ops', 'partmap', 'posecheck', 'presets', 'project', 'quat', 'raster', 'skeleton', 'vec']);
  assert.strictEqual(JSON.stringify(K.presets.NAMES), JSON.stringify(['t_pose', 'cowboy_shot', 'action', 'sitting', 'waving', 'fists'])); // another realm's array
  const r = K.ops.apply(K.fk.defaultPose(), [{ op: 'preset', name: 'waving' }, { op: 'curl_finger', hand: 'r', finger: 'all', amount: 0.5 }]);
  const w = K.fk.solve(r.pose);
  const view = K.project.makeView({ width: 128, height: 192 }, w);
  const img = K.raster.create(128, 192);
  K.depth.render(view, w, img);
  K.draw.drawOpenPose(img, K.project.keypoints(view, w));
  assert.ok(img.data.some((v, i) => i % 4 !== 3 && v > 0));
  // STU-PE3: the part-colour map runs in the browser too
  assert.ok(K.partmap.legend(K.partmap.render(view, w, K.raster.create(128, 192))).length >= 15);
  // STU-PE2: the timeline modules run in the browser too (the exports run on the server)
  const mid = K.anim.sample(K.clips.CLIPS.walk, 0.125);
  assert.ok(Math.abs(mid.joints.l_hip.bend - 12.5) < 1e-6, `walk at 0.125 s: l_hip ${mid.joints.l_hip.bend}`);
});
