// STU-PE1: public/js/pose/depth-parts.js, the mannequin shapes for the depth picture (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/pose/vec.js');
const FK = require('../public/js/pose/fk.js');
const PARTS = require('../public/js/pose/depth-parts.js');

const near = (a, b, eps = 1e-9) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));

test('primitives: 5 ellipsoids and the capsules of neck, limbs, palms and fingers', () => {
  const w = FK.solve(FK.defaultPose());
  const p = PARTS.primitives(w);
  const ell = p.filter(s => s.type === 'ellipsoid'), cap = p.filter(s => s.type === 'capsule');
  assert.strictEqual(ell.length, 5);
  // neck 1 + per side: 5 limb segments, 5 palm, 4 thumb + 4 x 3 fingers... thumb 3 segments + 12 = 15 finger segments
  assert.strictEqual(cap.length, 1 + 2 * (5 + 5 + 15));
  const head = ell.find(s => s.radii[2] === 0.118);
  near(head.c, [0, 0, 1.68]);
  assert.deepStrictEqual(head.radii, [0.088, 0.10, 0.118]);
  const thigh = cap.find(s => s.r === 0.075 && s.a[0] > 0);
  near(thigh.a, w.pos.l_hip);
  near(thigh.b, w.pos.l_knee);
  const tip = cap.find(s => s.r === 0.009 && V.len(V.sub(s.b, w.pos.l_index_tip)) < 1e-9);
  near(tip.a, w.pos.l_index_dip);
  assert.ok(cap.some(s => s.r === 0.012 && V.len(V.sub(s.b, w.pos.r_thumb_cmc)) < 1e-9), 'palm to the thumb base');
});

test('ellipsoids follow their joint', () => {
  const w = FK.solve({ ...FK.defaultPose(), joints: { chest: { twist: 30 } } });
  const chest = PARTS.primitives(w).find(s => s.type === 'ellipsoid' && s.radii[0] === 0.165);
  const want = V.add(w.pos.chest, V.matVec(w.rot.chest, V.sub([0, -0.02, 1.33], [0, 0, 1.36])));
  near(chest.c, want);
  assert.deepStrictEqual(chest.rot, w.rot.chest);
});

test('every capsule has both ends', () => {
  const w = FK.solve(FK.defaultPose());
  for (const s of PARTS.primitives(w)) if (s.type === 'capsule') assert.ok(Array.isArray(s.a) && Array.isArray(s.b), JSON.stringify(s));
  const shin = PARTS.primitives(w).find(s => s.r === 0.055 && s.a[0] < 0);
  near(shin.b, w.pos.r_ankle);
});
