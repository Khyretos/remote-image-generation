// STU-PE1: the pose renders for ControlNet: project.js (camera, OpenPose keypoints and JSON), raster.js (pixels, PNG),
// draw-openpose.js (the OpenPose picture) and depth.js (the depth picture of the mannequin). Written before the code.
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/pose/vec.js');
const FK = require('../public/js/pose/fk.js');
const P = require('../public/js/pose/project.js');

const rest = () => FK.solve(FK.defaultPose());
const px = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [...img.data.slice(i, i + 3)]; };
const near = (a, b, eps = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));

test('makeView fits the figure inside the padding, front view shows the left side on the right', () => {
  const w = rest();
  const view = P.makeView({ width: 512, height: 768 }, w);
  const pts = Object.values(w.pos).map(p => P.toScreen(view, p));
  const ys = pts.map(p => p[1]), xs = pts.map(p => p[0]);
  assert.ok(Math.abs(Math.min(...ys) - 768 * 0.06) < 0.01 && Math.abs(Math.max(...ys) - 768 * 0.94) < 0.01, `top ${Math.min(...ys)} bottom ${Math.max(...ys)}`);
  assert.ok(Math.min(...xs) > 512 * 0.06 - 0.01 && Math.max(...xs) < 512 * 0.94 + 0.01);
  assert.ok(P.toScreen(view, w.pos.l_shoulder)[0] > P.toScreen(view, w.pos.r_shoulder)[0], 'figure left on the image right');
  assert.ok(P.toScreen(view, w.pos.nose)[2] > P.toScreen(view, w.pos.head)[2], 'nose nearer the camera');
  // a frozen view (scale + centre) projects exactly like the fitted one
  const frozen = P.makeView({ width: 512, height: 768, scale: view.scale, center: view.center }, FK.solve({ ...FK.defaultPose(), joints: { l_shoulder: { side: 90 } } }));
  near(P.toScreen(frozen, w.pos.l_knee), P.toScreen(view, w.pos.l_knee));
  // fromScreen undoes toScreen
  const turned = P.makeView({ width: 640, height: 640, yaw: 35, pitch: -20 }, w);
  const s = P.toScreen(turned, w.pos.l_wrist);
  near(P.fromScreen(turned, s[0], s[1], s[2]), w.pos.l_wrist);
});

test('keypoints: 18 body points, 21 per hand, faces turned away are hidden', () => {
  const w = rest();
  const front = P.keypoints(P.makeView({ width: 512, height: 768 }, w), w);
  assert.strictEqual(front.width, 512);
  assert.strictEqual(front.body.length, 18);
  assert.strictEqual(front.left.length, 21);
  assert.strictEqual(front.right.length, 21);
  assert.ok(front.body.every(p => p !== null));
  // yaw 90: the figure faces the image right, its left ear turns away
  const side = P.keypoints(P.makeView({ width: 512, height: 768, yaw: 90 }, w), w);
  assert.strictEqual(side.body[17], null, 'l_ear hidden');
  assert.ok(side.body[16] !== null, 'r_ear seen');
  const back = P.keypoints(P.makeView({ width: 512, height: 768, yaw: 180 }, w), w);
  assert.deepStrictEqual([back.body[0], back.body[14], back.body[15]], [null, null, null]);
  // points outside the picture are dropped
  const tight = P.keypoints(P.makeView({ width: 512, height: 768, scale: 900, center: [0, 0, 1.6] }, w), w);
  assert.strictEqual(tight.body[10], null, 'r_ankle off the bottom');
  assert.ok(tight.body[0] !== null);
});

test('openposeJSON writes the OpenPose people format', () => {
  const kp = { width: 10, height: 20, body: Array(18).fill(null), left: Array(21).fill(null), right: Array(21).fill(null) };
  kp.body[0] = [1.5, 2];
  kp.left[20] = [3, 4];
  const j = P.openposeJSON(kp);
  assert.strictEqual(j.canvas_width, 10);
  assert.strictEqual(j.canvas_height, 20);
  const p = j.people[0];
  assert.strictEqual(p.pose_keypoints_2d.length, 54);
  assert.deepStrictEqual(p.pose_keypoints_2d.slice(0, 6), [1.5, 2, 1, 0, 0, 0]);
  assert.strictEqual(p.hand_left_keypoints_2d.length, 63);
  assert.deepStrictEqual(p.hand_left_keypoints_2d.slice(60), [3, 4, 1]);
  assert.deepStrictEqual(p.hand_right_keypoints_2d, Array(63).fill(0));
});
