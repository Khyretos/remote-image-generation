// STU-PE1: the pose renders for ControlNet: project.js (camera, OpenPose keypoints and JSON), raster.js (pixels, PNG),
// draw-openpose.js (the OpenPose picture) and depth.js (the depth picture of the mannequin). Written before the code.
const test = require('node:test');
const assert = require('node:assert');
const FK = require('../public/js/pose/fk.js');
const OPS = require('../public/js/pose/ops.js');
const P = require('../public/js/pose/project.js');
const R = require('../public/js/pose/raster.js');
const DEPTH = require('../public/js/pose/depth.js');

const rest = () => FK.solve(FK.defaultPose());
const px = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [...img.data.slice(i, i + 3)]; };
const near = (a, b, eps = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));

test('depth: nearest white, background black, a forward hand is nearer than the chest', () => {
  const pose = OPS.apply(FK.defaultPose(), [{ op: 'set_joint', joint: 'l_elbow', bend: 90 }]).pose;
  const w = FK.solve(pose);
  const view = P.makeView({ width: 256, height: 384 }, rest());
  const img = R.create(256, 384);
  const t = Date.now();
  DEPTH.render(view, w, img);
  assert.ok(Date.now() - t < 3000, 'renders in under 3 s');
  assert.deepStrictEqual(px(img, 1, 1), [0, 0, 0]);
  const chest = P.toScreen(view, w.pos.chest);
  const hand = P.toScreen(view, w.pos.l_middle_mcp);
  const c = px(img, chest[0], chest[1]), h = px(img, hand[0], hand[1]);
  assert.ok(c[0] > 40 && c[0] === c[1] && c[1] === c[2], `chest grey ${c}`);
  assert.ok(h[0] > c[0], `hand ${h} nearer than chest ${c}`);
  let max = 0;
  for (let i = 0; i < img.data.length; i += 4) max = Math.max(max, img.data[i]);
  assert.strictEqual(max, 255);
  const prims = DEPTH.primitives(w);
  assert.ok(prims.length >= 40 && prims.every(p => p.type === 'capsule' || p.type === 'ellipsoid'));
});
