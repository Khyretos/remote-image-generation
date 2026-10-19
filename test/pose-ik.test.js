// STU-PE1: public/js/pose/ik.js (two-bone IK for arms and legs) and lookat.js (head direction), written before the code.
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/pose/vec.js');
const FK = require('../public/js/pose/fk.js');
const IK = require('../public/js/pose/ik.js');
const LA = require('../public/js/pose/lookat.js');

const withJoints = (pose, joints) => ({ ...pose, joints: { ...pose.joints, ...joints } });
const dist = (a, b) => V.len(V.sub(a, b));

test('CHAINS name the three joints of each limb', () => {
  assert.deepStrictEqual(IK.CHAINS.l_arm, { joints: ['l_shoulder', 'l_elbow', 'l_wrist'], sign: 1 });
  assert.deepStrictEqual(IK.CHAINS.r_leg, { joints: ['r_hip', 'r_knee', 'r_ankle'], sign: -1 });
  assert.deepStrictEqual(Object.keys(IK.CHAINS), ['l_arm', 'r_arm', 'l_leg', 'r_leg']);
});

test('arm IK puts the wrist on a reachable target with a forward elbow bend', () => {
  const pose = FK.defaultPose();
  const target = [0.25, -0.35, 1.25];
  const r = IK.solve(pose, { chain: 'l_arm', target });
  assert.strictEqual(r.reached, true);
  assert.deepStrictEqual(Object.keys(r.joints), ['l_shoulder', 'l_elbow']);
  assert.ok(r.joints.l_elbow.bend > 20, `elbow bend ${r.joints.l_elbow.bend}`);
  assert.ok(Math.abs(r.joints.l_elbow.side) < 10 && Math.abs(r.joints.l_elbow.twist) < 10, JSON.stringify(r.joints.l_elbow));
  const w = FK.solve(withJoints(pose, r.joints));
  assert.ok(dist(w.pos.l_wrist, target) < 2e-3, `wrist ${w.pos.l_wrist} misses by ${dist(w.pos.l_wrist, target)}`);
});

test('the same IK on the right side gives the same numbers (mirror)', () => {
  const pose = FK.defaultPose();
  const l = IK.solve(pose, { chain: 'l_arm', target: [0.25, -0.35, 1.25] });
  const r = IK.solve(pose, { chain: 'r_arm', target: [-0.25, -0.35, 1.25] });
  for (const k of ['bend', 'side', 'twist']) {
    assert.ok(Math.abs(l.joints.l_shoulder[k] - r.joints.r_shoulder[k]) < 1e-6, `shoulder ${k}`);
    assert.ok(Math.abs(l.joints.l_elbow[k] - r.joints.r_elbow[k]) < 1e-6, `elbow ${k}`);
  }
});

test('an unreachable target straightens the arm toward it', () => {
  const pose = FK.defaultPose();
  const target = [0.19, -2, 1.46];
  const r = IK.solve(pose, { chain: 'l_arm', target });
  assert.strictEqual(r.reached, false);
  const w = FK.solve(withJoints(pose, r.joints));
  const dir = V.norm(V.sub(w.pos.l_wrist, w.pos.l_shoulder));
  assert.ok(V.dot(dir, V.norm(V.sub(target, w.pos.l_shoulder))) > 0.999);
});

test('leg IK lifts the knee forward (negative knee bend)', () => {
  const pose = FK.defaultPose();
  const target = [0.11, -0.25, 0.35];
  const r = IK.solve(pose, { chain: 'l_leg', target });
  assert.strictEqual(r.reached, true);
  assert.ok(r.joints.l_knee.bend < -20, `knee bend ${r.joints.l_knee.bend}`);
  const w = FK.solve(withJoints(pose, r.joints));
  assert.ok(dist(w.pos.l_ankle, target) < 2e-3);
  assert.ok(w.pos.l_knee[1] < -0.1, 'knee in front');
});

test('a pole point picks the elbow side', () => {
  const pose = FK.defaultPose();
  const target = [0.25, -0.35, 1.25];
  const r = IK.solve(pose, { chain: 'l_arm', target, pole: [0.8, 0, 1.3] });
  const w = FK.solve(withJoints(pose, r.joints));
  assert.ok(w.pos.l_elbow[0] > 0.35, `elbow out to the side: ${w.pos.l_elbow}`);
  assert.ok(dist(w.pos.l_wrist, target) < 2e-3);
});

test('IK keeps the rest of the pose and works on a turned body', () => {
  const pose = { ...FK.defaultPose(), joints: { pelvis: { twist: 40 }, spine: { bend: 15 } } };
  const target = FK.solve(pose).pos.l_wrist.map((v, i) => v + [0.05, -0.2, 0.25][i]);
  const r = IK.solve(pose, { chain: 'l_arm', target });
  const w = FK.solve(withJoints(pose, r.joints));
  assert.ok(dist(w.pos.l_wrist, target) < 2e-3);
});

test('look_at: yaw and pitch split 40/60 over neck and head', () => {
  const pose = FK.defaultPose();
  assert.deepStrictEqual(LA.lookAt(pose, { yaw: 50, pitch: 20 }).joints, {
    neck: { bend: -8, side: 0, twist: 20 }, head: { bend: -12, side: 0, twist: 30 } });
  const ahead = LA.lookAt(pose, { target: [0, -3, 1.68] }).joints;
  for (const j of ['neck', 'head']) for (const k of ['bend', 'twist']) assert.ok(Math.abs(ahead[j][k]) < 1e-6);
  const left = LA.lookAt(pose, { target: [3, 0, 1.68] }).joints;
  assert.ok(Math.abs(left.neck.twist - 36) < 1e-6 && Math.abs(left.head.twist - 54) < 1e-6, JSON.stringify(left));
  const up = LA.lookAt(pose, { target: [0, -1, 2.68] }).joints;
  assert.ok(Math.abs(up.head.bend + 27) < 1e-6, JSON.stringify(up));
  // the existing head tilt (side) is kept
  const tilted = { ...pose, joints: { head: { side: 12 } } };
  assert.strictEqual(LA.lookAt(tilted, { yaw: 0, pitch: 0 }).joints.head.side, 12);
  assert.throws(() => LA.lookAt(pose, {}), { message: 'look_at needs a target [x,y,z] or yaw and pitch.' });
});
