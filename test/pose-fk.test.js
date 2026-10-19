// STU-PE1: public/js/pose/fk.js, joint frames and forward kinematics (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const S = require('../public/js/pose/skeleton.js');
const V = require('../public/js/pose/vec.js');
const FK = require('../public/js/pose/fk.js');

const near = (a, b, eps = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));
const pose = joints => ({ ...FK.defaultPose(), joints });

test('frames: Y along the bone, X = Y x front, Z = X x Y', () => {
  for (const j of S.JOINTS) {
    const B = FK.frame(j.name);
    const [X, Y, Z] = [0, 1, 2].map(c => [B[c], B[3 + c], B[6 + c]]);
    if (j.aim === null) { assert.deepStrictEqual(B, V.identity(), j.name); continue; }
    near(Y, V.norm(V.sub(S.byName[j.aim].rest, j.rest)));
    near(X, V.norm(V.cross(Y, j.front)));
    near(Z, V.cross(X, Y));
  }
});

test('the default pose is the rest pose', () => {
  const p = FK.defaultPose();
  assert.deepStrictEqual(p, { version: 1, root: { pos: [0, 0, 0.95] }, joints: {} });
  const w = FK.solve(p);
  for (const j of S.JOINTS) {
    near(w.pos[j.name], j.rest);
    near(w.rot[j.name], V.identity());
  }
});

test('local: bend is the same on both sides, side and twist flip for r_ joints', () => {
  const e = { bend: 30, side: 20, twist: 10 };
  const B = FK.frame('l_elbow');
  near(FK.local('l_elbow', e), V.matMul(B, V.matMul(V.eulerToMat(e), V.transpose(B))));
  const Br = FK.frame('r_elbow');
  near(FK.local('r_elbow', e), V.matMul(Br, V.matMul(V.eulerToMat({ bend: 30, side: -20, twist: -10 }), V.transpose(Br))));
  near(FK.local('l_elbow', {}), V.identity());
  near(FK.local('l_index_tip', e), V.identity());
});

test('elbow bend 90 brings the forearm forward and the hand along', () => {
  const rest = FK.solve(FK.defaultPose());
  const w = FK.solve(pose({ l_elbow: { bend: 90 } }));
  const fore0 = V.sub(rest.pos.l_wrist, rest.pos.l_elbow);
  const fore = V.sub(w.pos.l_wrist, w.pos.l_elbow);
  assert.ok(Math.abs(V.len(fore) - V.len(fore0)) < 1e-9, 'bone length kept');
  assert.ok(Math.abs(V.dot(V.norm(fore), V.norm(fore0))) < 1e-9, 'a right angle');
  assert.ok(fore[1] < -0.2, 'toward the front (-Y)');
  near(w.pos.l_elbow, rest.pos.l_elbow);
  assert.ok(Math.abs(V.len(V.sub(w.pos.l_middle_tip, w.pos.l_wrist)) - 0.19) < 1e-9);
  // the same values on the right side give the mirror image
  const m = FK.solve(pose({ r_elbow: { bend: 90 } }));
  near(m.pos.r_wrist, [-w.pos.l_wrist[0], w.pos.l_wrist[1], w.pos.l_wrist[2]]);
});

test('shoulder side 90 raises the arm outward on either side', () => {
  const l = FK.solve(pose({ l_shoulder: { side: 90 } }));
  assert.ok(l.pos.l_elbow[0] > 0.19 + 0.2 && l.pos.l_elbow[2] > 1.46, 'left arm out and up');
  const r = FK.solve(pose({ r_shoulder: { side: 90 } }));
  near(r.pos.r_elbow, [-l.pos.l_elbow[0], l.pos.l_elbow[1], l.pos.l_elbow[2]]);
});

test('pelvis twist turns the whole body, root pos moves it', () => {
  const w = FK.solve(pose({ pelvis: { twist: 90 } }));
  near(w.pos.l_hip, [0, 0.1, 0.95]);
  near(w.pos.nose, [0.105, 0, 1.66]);
  const moved = FK.solve({ version: 1, root: { pos: [1, 2, 0.5] }, joints: {} });
  near(moved.pos.l_knee, [1.11, 1.99, 0.07]);
});
