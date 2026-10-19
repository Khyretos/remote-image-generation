// STU-PE3: public/js/pose/posecheck.js (detected OpenPose keypoints vs the target pose, per-bone 2D angle error),
// written before the code. Every expected number comes from the spec formula (lesson 395): err = the angle between
// the target and detected bone directions on screen, in degrees, rounded to 0.1.
const test = require('node:test');
const assert = require('node:assert');
const PC = require('../public/js/pose/posecheck.js');

const nulls = (n) => Array.from({ length: n }, () => null);

// A front-facing figure on a 512 x 768 canvas: left arm (figure's left = image right) raised sideways, right arm down.
function target() {
  const body = nulls(18);
  body[0] = [256, 100]; // nose
  body[1] = [256, 160]; // neck
  body[2] = [200, 170]; // r_shoulder
  body[3] = [190, 270]; // r_elbow
  body[4] = [185, 370]; // r_wrist
  body[5] = [312, 170]; // l_shoulder
  body[6] = [412, 170]; // l_elbow (straight out to the side)
  body[7] = [512 - 12, 170]; // l_wrist
  body[8] = [226, 360]; // r_hip
  body[9] = [226, 520]; // r_knee
  body[10] = [226, 680]; // r_ankle
  body[11] = [286, 360]; // l_hip
  body[12] = [286, 520]; // l_knee
  body[13] = [286, 680]; // l_ankle
  return { width: 512, height: 768, body, left: nulls(21), right: nulls(21) };
}
const copy = (kp) => ({ ...kp, body: kp.body.map((p) => p && p.slice()), left: kp.left.slice(), right: kp.right.slice() });
const bone = (r, name) => r.bones.find((b) => b.name === name);

test('BONES: ten body bones, parents first, each with its point indices and the joint that moves it', () => {
  assert.deepStrictEqual(PC.BONES.map((b) => b.name), [
    'torso', 'head', 'l_upper_arm', 'l_forearm', 'r_upper_arm', 'r_forearm', 'l_thigh', 'l_shin', 'r_thigh', 'r_shin',
  ]);
  assert.deepStrictEqual(PC.BONES[0], { name: 'torso', a: [1], b: [8, 11], joint: 'spine' });
  assert.deepStrictEqual(PC.BONES[1], { name: 'head', a: [1], b: [0], joint: 'neck' });
  assert.deepStrictEqual(PC.BONES[3], { name: 'l_forearm', a: [6], b: [7], joint: 'l_elbow' });
  assert.deepStrictEqual(PC.BONES[8], { name: 'r_thigh', a: [8], b: [9], joint: 'r_hip' });
});

test('fromOpenPose reads people[0], drops low-confidence and (0, 0) points, fills missing hands', () => {
  const pose = [];
  for (let i = 0; i < 18; i++) pose.push(10 + i, 20 + i, 0.9);
  pose[3] = 0; pose[4] = 0; // point 1 at (0, 0)
  pose[8] = 0.2; // point 2 below the 0.3 default
  const json = { canvas_width: 640, canvas_height: 480, people: [{ pose_keypoints_2d: pose, hand_left_keypoints_2d: [] }] };
  const kp = PC.fromOpenPose(json);
  assert.strictEqual(kp.width, 640);
  assert.strictEqual(kp.height, 480);
  assert.strictEqual(kp.body.length, 18);
  assert.deepStrictEqual(kp.body[0], [10, 20]);
  assert.strictEqual(kp.body[1], null);
  assert.strictEqual(kp.body[2], null);
  assert.deepStrictEqual(kp.body[17], [27, 37]);
  assert.deepStrictEqual(kp.left, nulls(21));
  assert.deepStrictEqual(kp.right, nulls(21));
  // minConf option, and the ComfyUI POSE_KEYPOINT list form (one entry per image)
  assert.deepStrictEqual(PC.fromOpenPose([json], { minConf: 0.1 }).body[2], [12, 22]);
});

test('fromOpenPose reads hands and throws when there is no person', () => {
  const hand = [];
  for (let i = 0; i < 21; i++) hand.push(100 + i, 200, 1);
  const kp = PC.fromOpenPose({ canvas_width: 10, canvas_height: 10, people: [{ pose_keypoints_2d: [], hand_right_keypoints_2d: hand }] });
  assert.deepStrictEqual(kp.body, nulls(18));
  assert.deepStrictEqual(kp.right[20], [120, 200]);
  assert.throws(() => PC.fromOpenPose({ canvas_width: 10, canvas_height: 10, people: [] }), /No person in the keypoints/);
  assert.throws(() => PC.fromOpenPose([]), /No person in the keypoints/);
});

test('swapSides swaps every left/right body pair and the hands, and leaves nose and neck', () => {
  const kp = target();
  kp.body[14] = [250, 95]; kp.body[15] = [262, 95]; kp.body[16] = [240, 100]; kp.body[17] = [272, 100];
  kp.left[0] = [1, 1];
  const s = PC.swapSides(kp);
  assert.deepStrictEqual(s.body[0], kp.body[0]);
  assert.deepStrictEqual(s.body[1], kp.body[1]);
  for (const [a, b] of [[2, 5], [3, 6], [4, 7], [8, 11], [9, 12], [10, 13], [14, 15], [16, 17]]) {
    assert.deepStrictEqual(s.body[a], kp.body[b], `body ${a}`);
    assert.deepStrictEqual(s.body[b], kp.body[a], `body ${b}`);
  }
  assert.deepStrictEqual(s.right[0], [1, 1]);
  assert.strictEqual(s.left[0], null);
  assert.deepStrictEqual(kp.left[0], [1, 1], 'the input is not changed');
});

test('the same keypoints pass with every bone ok and err 0', () => {
  const r = PC.compare(target(), target());
  assert.strictEqual(r.pass, true);
  assert.strictEqual(r.swapped, false);
  assert.strictEqual(r.worst, null);
  assert.strictEqual(r.tol, 20);
  assert.strictEqual(r.bones.length, 10);
  for (const b of r.bones) {
    assert.strictEqual(b.status, 'ok', b.name);
    assert.strictEqual(b.err, 0, b.name);
  }
  assert.deepStrictEqual(Object.keys(r.bones[0]), ['name', 'joint', 'err', 'status']);
});

test('a forearm pointing down instead of sideways is wrong by 90 degrees', () => {
  const d = copy(target());
  d.body[7] = [412, 270]; // target forearm (412,170)->(500,170) points +x; detected (412,170)->(412,270) points +y
  const r = PC.compare(target(), d);
  assert.strictEqual(r.pass, false);
  assert.deepStrictEqual(bone(r, 'l_forearm'), { name: 'l_forearm', joint: 'l_elbow', err: 90, status: 'wrong' });
  assert.strictEqual(bone(r, 'l_upper_arm').status, 'ok');
  assert.strictEqual(r.worst, 'l_forearm');
});

test('tol decides ok or wrong; err is rounded to 0.1 degree', () => {
  const d = copy(target());
  // r_shin target (226,520)->(226,680) points +y; detected turned 15 degrees: (sin 15, cos 15) * 160
  d.body[10] = [226 + 160 * Math.sin(Math.PI / 12), 520 + 160 * Math.cos(Math.PI / 12)];
  assert.deepStrictEqual(bone(PC.compare(target(), d), 'r_shin'), { name: 'r_shin', joint: 'r_knee', err: 15, status: 'ok' });
  const strict = PC.compare(target(), d, { tol: 10 });
  assert.strictEqual(strict.tol, 10);
  assert.strictEqual(bone(strict, 'r_shin').status, 'wrong');
  assert.strictEqual(strict.pass, false);
  // 33.3 degrees: atan2 of the detected direction, rounded to one decimal
  d.body[10] = [226 + 100, 520 + 152];
  const want = Math.round((Math.atan2(100, 152) * 180) / Math.PI * 10) / 10; // 33.3
  assert.strictEqual(bone(PC.compare(target(), d), 'r_shin').err, want);
});

test('the torso goes from the neck to the middle of the hips', () => {
  const d = copy(target());
  // move both hips 100 px to the right: torso target (256,160)->(256,360), detected (256,160)->(356,360)
  d.body[8] = [326, 360];
  d.body[11] = [386, 360];
  const err = Math.round((Math.atan2(100, 200) * 180) / Math.PI * 10) / 10; // 26.6
  assert.deepStrictEqual(bone(PC.compare(target(), d), 'torso'), { name: 'torso', joint: 'spine', err, status: 'wrong' });
});

test('missing detected points give "missing" (pass unless strict); missing target points give "skip"', () => {
  const d = copy(target());
  d.body[7] = null;
  const r = PC.compare(target(), d);
  assert.deepStrictEqual(bone(r, 'l_forearm'), { name: 'l_forearm', joint: 'l_elbow', err: null, status: 'missing' });
  assert.strictEqual(r.pass, true);
  assert.strictEqual(PC.compare(target(), d, { strict: true }).pass, false);
  const t = copy(target());
  t.body[4] = null;
  assert.deepStrictEqual(bone(PC.compare(t, target()), 'r_forearm'), { name: 'r_forearm', joint: 'r_elbow', err: null, status: 'skip' });
});

test('left and right swapped by the detector: the swapped reading wins unless swap is false', () => {
  const d = PC.swapSides(target());
  const r = PC.compare(target(), d);
  assert.strictEqual(r.swapped, true);
  assert.strictEqual(r.pass, true);
  const plain = PC.compare(target(), d, { swap: false });
  assert.strictEqual(plain.swapped, false);
  assert.strictEqual(plain.pass, false);
  assert.ok(['l_upper_arm', 'r_upper_arm', 'l_forearm', 'r_forearm'].includes(plain.worst), plain.worst);
});

test('worst is the wrong bone with the largest error', () => {
  const d = copy(target());
  d.body[7] = [412, 270]; // l_forearm 90
  d.body[13] = [286 + 100, 520 + 160]; // l_shin atan2(100, 160) = 32
  const r = PC.compare(target(), d);
  assert.strictEqual(r.worst, 'l_forearm');
  assert.strictEqual(bone(r, 'l_shin').err, Math.round((Math.atan2(100, 160) * 180) / Math.PI * 10) / 10);
});
