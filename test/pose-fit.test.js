// STU-PE3: public/js/pose/posefit.js (fit the puppet to what the image shows, as PE1 set_joint ops; boxes around the
// wrong bones for a repaint), written before the code. Done-when of STU-PE3: an image with a wrong arm gets a
// suggestion that, applied, passes the check.
const test = require('node:test');
const assert = require('node:assert');
const FK = require('../public/js/pose/fk.js');
const P = require('../public/js/pose/project.js');
const OPS = require('../public/js/pose/ops.js');
const PC = require('../public/js/pose/posecheck.js');
const FIT = require('../public/js/pose/posefit.js');

const withJoints = (pose, joints) => ({ ...pose, joints: { ...pose.joints, ...joints } });
// What a detector would read from an image of this pose: its own framing (the image is not the target's camera).
const seen = (pose, view = {}) => { const w = FK.solve(pose); return P.keypoints(P.makeView(view, w), w); };
const bone = (r, name) => r.bones.find((b) => b.name === name);
// The target, with its own camera, against the image: the same call the API makes after applying the ops.
const check = (pose, detected) => PC.compare(seen(pose), detected);

const T = withJoints(FK.defaultPose(), { l_shoulder: { bend: 0, side: 80, twist: 0 }, r_shoulder: { bend: 0, side: 10, twist: 0 } });

test('a pose that already matches gives no ops', () => {
  const r = FIT.fit(T, seen(T));
  assert.strictEqual(r.before.pass, true);
  assert.strictEqual(r.after.pass, true);
  assert.deepStrictEqual(r.ops, []);
  assert.strictEqual(r.swapped, false);
});

test('a wrong upper arm: the ops set only l_shoulder and, applied to the target, pass the check', () => {
  const img = withJoints(T, { l_shoulder: { bend: 0, side: 20, twist: 0 } });
  const det = seen(img);
  const r = FIT.fit(T, det);
  assert.strictEqual(r.before.pass, false);
  assert.strictEqual(bone(r.before, 'l_upper_arm').status, 'wrong');
  assert.strictEqual(r.after.pass, true);
  assert.ok(bone(r.after, 'l_upper_arm').err <= 2, `after ${bone(r.after, 'l_upper_arm').err}`);
  assert.deepStrictEqual(r.ops.map((o) => [o.op, o.joint]), [['set_joint', 'l_shoulder']]);
  assert.deepStrictEqual(Object.keys(r.ops[0]), ['op', 'joint', 'bend', 'side', 'twist']);
  const applied = OPS.apply(T, r.ops).pose;
  assert.strictEqual(check(applied, det).pass, true);
  assert.deepStrictEqual(applied, r.pose);
});

test('a wrong forearm (elbow bent upward in the image) is fixed with the elbow and the shoulder twist', () => {
  const img = withJoints(T, { l_shoulder: { bend: 0, side: 80, twist: 90 }, l_elbow: { bend: 90, side: 0, twist: 0 } });
  const det = seen(img);
  const r = FIT.fit(T, det);
  assert.strictEqual(bone(r.before, 'l_forearm').status, 'wrong');
  assert.strictEqual(bone(r.before, 'l_upper_arm').status, 'ok');
  assert.strictEqual(r.after.pass, true, JSON.stringify(r.after.bones));
  for (const o of r.ops) assert.ok(['l_shoulder', 'l_elbow'].includes(o.joint), o.joint);
  assert.strictEqual(check(OPS.apply(T, r.ops).pose, det).pass, true);
});

test('a leg kicked out to the side is fixed at the hip', () => {
  const img = withJoints(T, { r_hip: { bend: 0, side: 45, twist: 0 } });
  const det = seen(img);
  const r = FIT.fit(T, det);
  assert.strictEqual(bone(r.before, 'r_thigh').status, 'wrong');
  assert.strictEqual(r.after.pass, true, JSON.stringify(r.after.bones));
  assert.ok(r.ops.some((o) => o.joint === 'r_hip'));
  assert.strictEqual(check(OPS.apply(T, r.ops).pose, det).pass, true);
});

test('fitted values stay inside the joint limits and are rounded to 0.1', () => {
  const img = withJoints(T, { l_shoulder: { bend: 0, side: 20, twist: 0 } });
  const r = FIT.fit(T, seen(img));
  for (const o of r.ops) {
    assert.deepStrictEqual(OPS.clamp(o.joint, o), { bend: o.bend, side: o.side, twist: o.twist }, o.joint);
    for (const k of ['bend', 'side', 'twist']) assert.strictEqual(Math.round(o[k] * 10) / 10, o[k], `${o.joint} ${k}`);
  }
});

test('a detector that swapped left and right is read swapped, and the fit still passes', () => {
  const img = withJoints(T, { l_shoulder: { bend: 0, side: 20, twist: 0 } });
  const det = PC.swapSides(seen(img));
  const r = FIT.fit(T, det);
  assert.strictEqual(r.swapped, true);
  assert.strictEqual(r.after.pass, true);
  assert.strictEqual(r.after.swapped, true);
});

test('fit does not change its input pose', () => {
  const t = JSON.parse(JSON.stringify(T));
  FIT.fit(t, seen(withJoints(T, { l_shoulder: { bend: 0, side: 20, twist: 0 } })));
  assert.deepStrictEqual(t, T);
});

test('the view option sets the camera the target is seen from', () => {
  const img = withJoints(T, { l_shoulder: { bend: 0, side: 20, twist: 0 } });
  const view = { yaw: 30, width: 512, height: 768 };
  const det = seen(img, view);
  const r = FIT.fit(T, det, { view });
  assert.strictEqual(r.after.pass, true);
  assert.strictEqual(PC.compare(seen(OPS.apply(T, r.ops).pose, view), det).pass, true);
});

test('regions: a padded box around the target and detected points of each wrong bone, clamped to the image', () => {
  const nulls = (n) => Array.from({ length: n }, () => null);
  const kp = (pts) => { const body = nulls(18); for (const [i, p] of Object.entries(pts)) body[i] = p; return { width: 512, height: 768, body, left: nulls(21), right: nulls(21) }; };
  const t = kp({ 6: [400, 170], 7: [500, 170], 5: [300, 170] });
  const d = kp({ 6: [400, 170], 7: [400, 270], 5: [300, 170] });
  const c = PC.compare(t, d);
  // l_forearm: x 400..500, y 170..270, pad 24 -> [376, 146, 524 -> 512, 294]
  assert.deepStrictEqual(FIT.regions(t, d, c), [{ bone: 'l_forearm', joint: 'l_elbow', box: [376, 146, 512, 294] }]);
  assert.deepStrictEqual(FIT.regions(t, d, c, { pad: 0 }), [{ bone: 'l_forearm', joint: 'l_elbow', box: [400, 170, 500, 270] }]);
  assert.deepStrictEqual(FIT.regions(t, t, PC.compare(t, t)), []);
});

test('regions use the swapped detection when the check was swapped', () => {
  const nulls = (n) => Array.from({ length: n }, () => null);
  const t = { width: 512, height: 768, body: nulls(18), left: nulls(21), right: nulls(21) };
  t.body[5] = [300, 170]; t.body[6] = [400, 170]; t.body[7] = [500, 170];
  t.body[2] = [200, 170]; t.body[3] = [190, 270]; t.body[4] = [185, 370];
  const d = PC.swapSides(t);
  d.body[4] = [400, 270]; // read back swapped, this is the l_wrist: l_forearm (400,170)->(400,270), 90 degrees off
  const c = PC.compare(t, d);
  assert.strictEqual(c.swapped, true);
  assert.deepStrictEqual(FIT.regions(t, d, c, { pad: 0 }), [{ bone: 'l_forearm', joint: 'l_elbow', box: [400, 170, 500, 270] }]);
});
