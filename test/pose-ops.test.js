// STU-PE1: public/js/pose/ops.js, the JSON op API (set_joint, curl_finger, mirror, look_at, ik, move_root,
// reset, preset) that the editor, Claude and local models share (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/pose/vec.js');
const FK = require('../public/js/pose/fk.js');
const OPS = require('../public/js/pose/ops.js');
const PRESETS = require('../public/js/pose/presets.js');

test('set_joint sets, adds and clamps to the joint limits', () => {
  const start = FK.defaultPose();
  let r = OPS.apply(start, [{ op: 'set_joint', joint: 'l_elbow', bend: 90 }]);
  assert.deepStrictEqual(r.pose.joints.l_elbow, { bend: 90, side: 0, twist: 0 });
  assert.deepStrictEqual(start.joints, {}, 'the input pose is not changed');
  assert.deepStrictEqual(r.notes, []);
  r = OPS.apply(r.pose, { op: 'set_joint', joint: 'l_elbow', bend: 30, twist: -20, add: true });
  assert.deepStrictEqual(r.pose.joints.l_elbow, { bend: 120, side: 0, twist: -20 });
  r = OPS.apply(r.pose, { op: 'set_joint', joint: 'l_elbow', bend: 200 });
  assert.deepStrictEqual(r.pose.joints.l_elbow, { bend: 150, side: 0, twist: -20 });
  assert.deepStrictEqual(r.notes, ['l_elbow bend 200 limited to 150']);
  assert.deepStrictEqual(OPS.clamp('l_knee', { bend: 10 }), { bend: 0, side: 0, twist: 0 });
});

test('bad ops say what is wrong', () => {
  const p = FK.defaultPose();
  assert.throws(() => OPS.apply(p, [{ op: 'fly' }]), { message: 'Unknown op "fly". Use one of: set_joint, curl_finger, mirror, look_at, ik, move_root, reset, preset.' });
  assert.throws(() => OPS.apply(p, [{ op: 'set_joint', joint: 'tail', bend: 1 }]), { message: 'Unknown joint "tail".' });
  assert.throws(() => OPS.apply(p, [{ op: 'set_joint', joint: 'neck', bend: 'lots' }]), { message: 'bend must be a number.' });
  assert.throws(() => OPS.apply(p, [{ op: 'curl_finger', hand: 'l', finger: 'index', amount: 2 }]), { message: 'amount must be between 0 and 1.' });
  assert.throws(() => OPS.apply(p, [{ op: 'curl_finger', hand: 'x', finger: 'index', amount: 1 }]), { message: 'hand must be l, r or both.' });
  assert.throws(() => OPS.apply(p, [{ op: 'curl_finger', hand: 'l', finger: 'toe', amount: 1 }]), { message: 'finger must be thumb, index, middle, ring, pinky or all.' });
  assert.throws(() => OPS.apply(p, [{ op: 'ik', chain: 'tail', target: [0, 0, 0] }]), { message: 'chain must be l_arm, r_arm, l_leg or r_leg.' });
  assert.throws(() => OPS.apply(p, [{ op: 'preset', name: 'moonwalk' }]), { message: `Unknown preset "moonwalk". Use one of: ${Object.keys(PRESETS.PRESETS).join(', ')}.` });
});

test('curl_finger bends the finger joints to a share of their limit', () => {
  let r = OPS.apply(FK.defaultPose(), [{ op: 'curl_finger', hand: 'r', finger: 'index', amount: 0.5 }]);
  assert.deepStrictEqual(r.pose.joints.r_index_mcp, { bend: 45, side: 0, twist: 0 });
  assert.deepStrictEqual(r.pose.joints.r_index_pip, { bend: 55, side: 0, twist: 0 });
  assert.deepStrictEqual(r.pose.joints.r_index_dip, { bend: 40, side: 0, twist: 0 });
  assert.strictEqual(r.pose.joints.l_index_mcp, undefined);
  r = OPS.apply(FK.defaultPose(), [{ op: 'curl_finger', hand: 'both', finger: 'all', amount: 1 }]);
  for (const s of ['l', 'r']) {
    assert.strictEqual(r.pose.joints[`${s}_thumb_ip`].bend, 80);
    assert.strictEqual(r.pose.joints[`${s}_pinky_pip`].bend, 110);
  }
  // a fist pulls the finger tips toward the palm
  const w = FK.solve(r.pose);
  const rest = FK.solve(FK.defaultPose());
  assert.ok(V.len(V.sub(w.pos.l_middle_tip, w.pos.l_wrist)) < V.len(V.sub(rest.pos.l_middle_tip, rest.pos.l_wrist)) - 0.06);
});

test('mirror copies one side to the other, swap flips the whole pose', () => {
  const p = { ...FK.defaultPose(), joints: { l_elbow: { bend: 80, side: 3, twist: 10 }, r_knee: { bend: -40, side: 0, twist: 0 }, neck: { bend: 5, side: 10, twist: 20 } } };
  let r = OPS.apply(p, [{ op: 'mirror', from: 'l' }]);
  assert.deepStrictEqual(r.pose.joints.r_elbow, { bend: 80, side: 3, twist: 10 });
  assert.strictEqual(r.pose.joints.r_knee, undefined, 'the right side is replaced by the left (the left knee is at rest)');
  r = OPS.apply({ ...p, root: { pos: [0.2, 0, 0.95] } }, [{ op: 'mirror', from: 'swap' }]);
  assert.deepStrictEqual(r.pose.joints.r_elbow, { bend: 80, side: 3, twist: 10 });
  assert.deepStrictEqual(r.pose.joints.l_knee, { bend: -40, side: 0, twist: 0 });
  assert.strictEqual(r.pose.joints.l_elbow, undefined);
  assert.deepStrictEqual(r.pose.joints.neck, { bend: 5, side: -10, twist: -20 });
  assert.deepStrictEqual(r.pose.root.pos, [-0.2, 0, 0.95]);
  // the swapped pose is the mirror image of the original
  const a = FK.solve(p).pos;
  const b = FK.solve(OPS.apply(p, [{ op: 'mirror', from: 'swap' }]).pose).pos;
  for (const [k, v] of Object.entries(a)) {
    const m = b[k.startsWith('l_') ? 'r_' + k.slice(2) : k.startsWith('r_') ? 'l_' + k.slice(2) : k];
    assert.ok(V.len(V.sub(m, [-v[0], v[1], v[2]])) < 1e-9, k);
  }
  assert.throws(() => OPS.apply(p, [{ op: 'mirror', from: 'up' }]), { message: 'from must be l, r or swap.' });
});

test('ik, look_at, move_root and reset go through the same clamp', () => {
  let r = OPS.apply(FK.defaultPose(), [{ op: 'ik', chain: 'l_arm', target: [0.25, -0.35, 1.25] }]);
  const w = FK.solve(r.pose);
  assert.ok(V.len(V.sub(w.pos.l_wrist, [0.25, -0.35, 1.25])) < 2e-3);
  r = OPS.apply(FK.defaultPose(), [{ op: 'ik', chain: 'l_arm', target: [0.19, -2, 1.46] }]);
  assert.ok(r.notes.includes('l_arm cannot reach the target'), JSON.stringify(r.notes));
  r = OPS.apply(FK.defaultPose(), [{ op: 'look_at', yaw: 150, pitch: 0 }]);
  assert.deepStrictEqual(r.pose.joints.neck, { bend: 0, side: 0, twist: 60 });
  assert.deepStrictEqual(r.notes, ['head twist 90 limited to 60']);
  r = OPS.apply(r.pose, [{ op: 'move_root', pos: [0, 0, 0.5] }, { op: 'reset', joints: ['head'] }]);
  assert.deepStrictEqual(r.pose.root.pos, [0, 0, 0.5]);
  assert.strictEqual(r.pose.joints.head, undefined);
  assert.ok(r.pose.joints.neck);
  r = OPS.apply(r.pose, [{ op: 'reset' }]);
  assert.deepStrictEqual(r.pose, FK.defaultPose());
});

test('presets are op lists and land within the limits', () => {
  for (const name of ['t_pose', 'cowboy_shot', 'action', 'sitting', 'waving', 'fists']) assert.ok(PRESETS.PRESETS[name], name);
  for (const [name, ops] of Object.entries(PRESETS.PRESETS)) {
    assert.ok(Array.isArray(ops) && ops.length > 0, name);
    const r = OPS.apply(FK.defaultPose(), [{ op: 'preset', name }]);
    assert.deepStrictEqual(r.notes.filter(n => n.includes('limited')), [], `${name}: ${r.notes}`);
    const w = FK.solve(r.pose);
    const lowest = Math.min(...Object.values(w.pos).map(p => p[2]));
    assert.ok(lowest > -0.02 && lowest < 0.6, `${name}: lowest point ${lowest}`);
  }
  const sit = FK.solve(OPS.apply(FK.defaultPose(), [{ op: 'preset', name: 'sitting' }]).pose).pos;
  assert.ok(sit.l_knee[1] < -0.3, 'sitting: thighs forward');
  // a preset starts from the rest pose
  const r = OPS.apply({ ...FK.defaultPose(), joints: { l_ankle: { bend: 30 } } }, [{ op: 'preset', name: 't_pose' }]);
  assert.strictEqual(r.pose.joints.l_ankle, undefined);
});
