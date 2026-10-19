// STU-PE1: public/js/pose/vec.js, the vector and 3x3 matrix helpers of the pose editor (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/pose/vec.js');

const near = (a, b, eps = 1e-6) => {
  if (Array.isArray(a)) {
    assert.strictEqual(a.length, b.length);
    a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));
  } else assert.ok(Math.abs(a - b) < eps, `expected ${b} got ${a}`);
};

test('vectors', () => {
  assert.deepStrictEqual(V.add([1, 2, 3], [4, 5, 6]), [5, 7, 9]);
  assert.deepStrictEqual(V.sub([1, 2, 3], [4, 5, 6]), [-3, -3, -3]);
  assert.deepStrictEqual(V.scale([1, 2, 3], 2), [2, 4, 6]);
  assert.strictEqual(V.dot([1, 2, 3], [4, 5, 6]), 32);
  assert.deepStrictEqual(V.cross([1, 0, 0], [0, 1, 0]), [0, 0, 1]);
  assert.strictEqual(V.len([3, 4, 0]), 5);
  near(V.norm([0, 3, 4]), [0, 0.6, 0.8]);
  assert.deepStrictEqual(V.norm([0, 0, 0]), [0, 0, 0]);
});

test('matrices are 9 numbers, row-major', () => {
  assert.deepStrictEqual(V.identity(), [1, 0, 0, 0, 1, 0, 0, 0, 1]);
  const A = [1, 2, 3, 4, 5, 6, 7, 8, 9];
  assert.deepStrictEqual(V.transpose(A), [1, 4, 7, 2, 5, 8, 3, 6, 9]);
  assert.deepStrictEqual(V.matVec(A, [1, 0, 0]), [1, 4, 7]);
  assert.deepStrictEqual(V.matMul(A, V.identity()), A);
  assert.deepStrictEqual(V.matMul([0, 1, 0, 1, 0, 0, 0, 0, 1], A), [4, 5, 6, 1, 2, 3, 7, 8, 9]);
  // columns are the three basis vectors
  assert.deepStrictEqual(V.fromBasis([1, 2, 3], [4, 5, 6], [7, 8, 9]), [1, 4, 7, 2, 5, 8, 3, 6, 9]);
});

test('axisAngle turns counter-clockwise about the axis (degrees)', () => {
  near(V.matVec(V.axisAngle([0, 0, 1], 90), [1, 0, 0]), [0, 1, 0]);
  near(V.matVec(V.axisAngle([1, 0, 0], 90), [0, 1, 0]), [0, 0, 1]);
  near(V.matVec(V.axisAngle([0, 2, 0], 90), [0, 0, 1]), [1, 0, 0]); // axis need not be unit length
  near(V.axisAngle([1, 1, 1], 0), V.identity());
});

test('euler: R = Rz(side) * Rx(bend) * Ry(twist), and back', () => {
  near(V.eulerToMat({ bend: 0, side: 0, twist: 0 }), V.identity());
  // bend tips +Y toward +Z
  near(V.matVec(V.eulerToMat({ bend: 90, side: 0, twist: 0 }), [0, 1, 0]), [0, 0, 1]);
  // side turns +Y toward -X
  near(V.matVec(V.eulerToMat({ bend: 0, side: 90, twist: 0 }), [0, 1, 0]), [-1, 0, 0]);
  // twist turns about +Y: +Z goes to +X
  near(V.matVec(V.eulerToMat({ bend: 0, side: 0, twist: 90 }), [0, 0, 1]), [1, 0, 0]);
  const M = V.matMul(V.axisAngle([0, 0, 1], 20), V.matMul(V.axisAngle([1, 0, 0], -35), V.axisAngle([0, 1, 0], 50)));
  near(V.eulerToMat({ bend: -35, side: 20, twist: 50 }), M);
  const e = V.matToEuler(M);
  near([e.bend, e.side, e.twist], [-35, 20, 50], 1e-6);
  for (const g of [{ bend: 80, side: -60, twist: 170 }, { bend: -10, side: 120, twist: -45 }]) {
    const back = V.matToEuler(V.eulerToMat(g));
    near([back.bend, back.side, back.twist], [g.bend, g.side, g.twist], 1e-6);
  }
});

test('rotBetween takes one direction onto another', () => {
  near(V.matVec(V.rotBetween([1, 0, 0], [0, 1, 0]), [1, 0, 0]), [0, 1, 0]);
  near(V.matVec(V.rotBetween([0, 0, 2], [0, 3, 3]), V.norm([0, 0, 1])), V.norm([0, 1, 1]));
  near(V.rotBetween([0, 1, 0], [0, 1, 0]), V.identity());
  // opposite directions: any half turn that maps a onto b
  const R = V.rotBetween([0, 0, 1], [0, 0, -1]);
  near(V.matVec(R, [0, 0, 1]), [0, 0, -1]);
  near(V.matMul(R, V.transpose(R)), V.identity());
});

test('signedAngle measures a to b about an axis (degrees, -180..180)', () => {
  near(V.signedAngle([1, 0, 0], [0, 1, 0], [0, 0, 1]), 90);
  near(V.signedAngle([1, 0, 0], [0, 1, 0], [0, 0, -1]), -90);
  near(V.signedAngle([1, 0, 0.5], [0, 1, -3], [0, 0, 1]), 90); // the parts along the axis do not count
  near(V.signedAngle([1, 0, 0], [1, 0, 0], [0, 0, 1]), 0);
});
