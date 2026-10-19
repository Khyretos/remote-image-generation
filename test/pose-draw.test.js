// STU-PE1: the pose renders for ControlNet: project.js (camera, OpenPose keypoints and JSON), raster.js (pixels, PNG),
// draw-openpose.js (the OpenPose picture) and depth.js (the depth picture of the mannequin). Written before the code.
const test = require('node:test');
const assert = require('node:assert');
const FK = require('../public/js/pose/fk.js');
const P = require('../public/js/pose/project.js');
const R = require('../public/js/pose/raster.js');
const D = require('../public/js/pose/draw-openpose.js');

const rest = () => FK.solve(FK.defaultPose());
const px = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [...img.data.slice(i, i + 3)]; };
const near = (a, b, eps = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));

test('drawOpenPose: OpenPose colours on black', () => {
  const w = rest();
  const view = P.makeView({ width: 512, height: 768 }, w);
  const kp = P.keypoints(view, w);
  const img = R.create(512, 768);
  D.drawOpenPose(img, kp);
  assert.deepStrictEqual(px(img, ...kp.body[0]), [255, 0, 0], 'nose');
  assert.deepStrictEqual(px(img, ...kp.body[1]), [255, 85, 0], 'neck');
  assert.deepStrictEqual(px(img, ...kp.left[8]), [0, 0, 255], 'hand points are blue');
  assert.deepStrictEqual(px(img, 2, 2), [0, 0, 0]);
  // the middle of the right upper arm is a limb: 0.6 x the limb colour (255, 170, 0)
  const mid = kp.body[2].map((v, i) => (v + kp.body[3][i]) / 2);
  assert.deepStrictEqual(px(img, ...mid), [153, 102, 0]);
  const empty = R.create(64, 64);
  D.drawOpenPose(empty, { width: 64, height: 64, body: Array(18).fill(null), left: Array(21).fill(null), right: Array(21).fill(null) });
  assert.ok(empty.data.every((v, i) => (i % 4 === 3 ? v === 255 : v === 0)));
  assert.strictEqual(D.HAND_EDGES.length, 20);
  assert.deepStrictEqual(D.HAND_EDGES[4], [0, 5]);
});
