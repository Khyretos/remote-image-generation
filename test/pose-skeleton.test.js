// STU-PE1: public/js/pose/skeleton.js, the base mesh's joint table with 21-point hands (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const S = require('../public/js/pose/skeleton.js');
const V = require('../public/js/pose/vec.js');

const near = (a, b, eps = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));

// tools/pose-sheet/base_mesh.py, the joints the four-view sheet was rendered from
const BASE = {
  nose: [0, -0.105, 1.66], r_eye: [-0.035, -0.092, 1.70], l_eye: [0.035, -0.092, 1.70],
  r_ear: [-0.088, 0, 1.68], l_ear: [0.088, 0, 1.68], neck: [0, 0, 1.49], head: [0, 0, 1.68],
  r_shoulder: [-0.19, 0, 1.46], l_shoulder: [0.19, 0, 1.46], r_elbow: [-0.29, 0, 1.18], l_elbow: [0.29, 0, 1.18],
  r_wrist: [-0.37, -0.03, 0.93], l_wrist: [0.37, -0.03, 0.93], r_hip: [-0.10, 0, 0.95], l_hip: [0.10, 0, 0.95],
  r_knee: [-0.11, -0.01, 0.52], l_knee: [0.11, -0.01, 0.52], r_ankle: [-0.11, 0.01, 0.09], l_ankle: [0.11, 0.01, 0.09],
};

test('body joints keep the base mesh rest positions', () => {
  for (const [k, p] of Object.entries(BASE)) near(S.byName[k].rest, p);
  near(S.byName.pelvis.rest, [0, 0, 0.95]);
  near(S.byName.l_toe.rest, [0.11, -0.13, 0.02]);
  assert.deepStrictEqual(S.BODY18, ['nose', 'neck', 'r_shoulder', 'r_elbow', 'r_wrist', 'l_shoulder', 'l_elbow', 'l_wrist',
    'r_hip', 'r_knee', 'r_ankle', 'l_hip', 'l_knee', 'l_ankle', 'r_eye', 'l_eye', 'r_ear', 'l_ear']);
});

test('the table is a tree, parents first', () => {
  const seen = new Set();
  assert.strictEqual(S.JOINTS[0].name, 'pelvis');
  assert.strictEqual(S.JOINTS[0].parent, null);
  for (const j of S.JOINTS) {
    assert.ok(!seen.has(j.name), `duplicate ${j.name}`);
    if (j.parent !== null) assert.ok(seen.has(j.parent), `${j.name} before its parent ${j.parent}`);
    if (j.aim !== null) assert.strictEqual(S.byName[j.aim].parent, j.name, `${j.name} aims at a child`);
    seen.add(j.name);
    assert.strictEqual(S.byName[j.name], j);
  }
  assert.strictEqual(S.byName.l_elbow.parent, 'l_shoulder');
  assert.strictEqual(S.byName.l_shoulder.parent, 'chest');
  assert.strictEqual(S.byName.l_hip.parent, 'pelvis');
  assert.strictEqual(S.byName.l_index_mcp.parent, 'l_wrist');
  assert.strictEqual(S.byName.l_index_tip.parent, 'l_index_dip');
  assert.strictEqual(S.byName.l_thumb_cmc.parent, 'l_wrist');
  assert.strictEqual(S.byName.l_wrist.aim, 'l_middle_mcp');
  assert.strictEqual(S.byName.head.aim, 'head_top');
  assert.strictEqual(S.byName.l_index_tip.aim, null);
});

test('hands: 21 OpenPose points each, a relaxed hanging hand', () => {
  assert.strictEqual(S.HAND.length, 21);
  assert.deepStrictEqual(S.HAND.slice(0, 6), ['wrist', 'thumb_cmc', 'thumb_mcp', 'thumb_ip', 'thumb_tip', 'index_mcp']);
  assert.strictEqual(S.HAND[20], 'pinky_tip');
  for (const s of ['l', 'r']) for (const h of S.HAND) assert.ok(S.byName[`${s}_${h}`], `${s}_${h}`);
  const p = n => S.byName[n].rest;
  const reach = V.len(V.sub(p('l_middle_tip'), p('l_wrist')));
  assert.ok(Math.abs(reach - 0.19) < 1e-6, `hand length ${reach}`);
  assert.ok(p('l_middle_tip')[2] < 0.93 - 0.15, 'fingers hang down');
  assert.ok(p('l_thumb_tip')[1] < p('l_pinky_mcp')[1], 'thumb in front of the pinky');
  // the palm faces the body: the left palm normal points toward -X
  assert.ok(S.byName.l_index_mcp.front[0] < -0.9);
  assert.ok(S.byName.r_index_mcp.front[0] > 0.9);
});

test('left and right mirror each other', () => {
  for (const j of S.JOINTS) {
    const twin = S.byName[S.mirrorName(j.name)];
    near(twin.rest, [-j.rest[0], j.rest[1], j.rest[2]]);
    near(twin.front, [-j.front[0], j.front[1], j.front[2]]);
    assert.deepStrictEqual(twin.limits, j.limits);
  }
  assert.strictEqual(S.mirrorName('l_knee'), 'r_knee');
  assert.strictEqual(S.mirrorName('r_pinky_tip'), 'l_pinky_tip');
  assert.strictEqual(S.mirrorName('neck'), 'neck');
});

test('limits: degrees for bend, side and twist; leaves do not turn', () => {
  for (const j of S.JOINTS) {
    for (const k of ['bend', 'side', 'twist']) {
      const [lo, hi] = j.limits[k];
      assert.ok(lo <= 0 && 0 <= hi, `${j.name}.${k} holds the rest pose`);
    }
    if (j.aim === null) assert.deepStrictEqual(j.limits, { bend: [0, 0], side: [0, 0], twist: [0, 0] }, j.name);
  }
  assert.deepStrictEqual(S.byName.l_elbow.limits.bend, [0, 150]);
  assert.deepStrictEqual(S.byName.l_knee.limits.bend, [-150, 0]);
  assert.deepStrictEqual(S.FINGERS.index, ['index_mcp', 'index_pip', 'index_dip']);
  assert.deepStrictEqual(S.FINGERS.thumb, ['thumb_cmc', 'thumb_mcp', 'thumb_ip']);
  assert.deepStrictEqual(Object.keys(S.FINGERS), ['thumb', 'index', 'middle', 'ring', 'pinky']);
});
