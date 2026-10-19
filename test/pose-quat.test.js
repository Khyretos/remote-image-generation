// STU-PE2: public/js/pose/quat.js (unit quaternions [x, y, z, w], glTF order), written before the code.
const test = require('node:test');
const assert = require('node:assert');
const V = require('../public/js/pose/vec.js');
const Q = require('../public/js/pose/quat.js');

const near = (a, b, eps, msg) => {
  assert.strictEqual(a.length, b.length, msg);
  for (let i = 0; i < a.length; i++) assert.ok(Math.abs(a[i] - b[i]) < eps, `${msg}: [${a}] vs [${b}]`);
};
// q and -q are the same rotation
const sameRot = (a, b, msg) => {
  const d = Math.abs(a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3]);
  assert.ok(Math.abs(d - 1) < 1e-6, `${msg}: [${a}] vs [${b}]`);
};

test('identity and axis-angle', () => {
  assert.deepStrictEqual(Q.identity(), [0, 0, 0, 1]);
  const s = Math.SQRT1_2;
  near(Q.fromAxisAngle([0, 0, 1], 90), [0, 0, s, s], 1e-12, 'z 90');
  near(Q.fromAxisAngle([2, 0, 0], 180), [1, 0, 0, 0], 1e-12, 'axis is normalised');
});

test('toMat matches vec.axisAngle, fromMat inverts toMat', () => {
  const cases = [
    [[1, 0, 0], 30],
    [[0, 1, 0], -75],
    [[0, 0, 1], 170],
    [[1, 2, 3], 120],
    [[-1, 0.5, 0.2], 179.5],
  ];
  for (const [axis, deg] of cases) {
    const q = Q.fromAxisAngle(axis, deg);
    const M = Q.toMat(q);
    near(M, V.axisAngle(V.norm(axis), deg), 1e-9, `toMat ${axis} ${deg}`);
    sameRot(Q.fromMat(M), q, `fromMat ${axis} ${deg}`);
    const n = Math.hypot(...Q.fromMat(M));
    assert.ok(Math.abs(n - 1) < 1e-9, 'fromMat gives a unit quaternion');
  }
  sameRot(Q.fromMat(V.identity()), [0, 0, 0, 1], 'identity');
});

test('fromMat of every bend/side/twist matrix round-trips through vec.matToEuler', () => {
  for (const e of [{ bend: 40, side: -20, twist: 10 }, { bend: -80, side: 60, twist: -45 }, { bend: 0, side: 0, twist: 170 }]) {
    const back = V.matToEuler(Q.toMat(Q.fromMat(V.eulerToMat(e))));
    for (const k of ['bend', 'side', 'twist']) assert.ok(Math.abs(back[k] - e[k]) < 1e-6, `${k}: ${back[k]} vs ${e[k]}`);
  }
});

test('mul composes like matMul', () => {
  const a = Q.fromAxisAngle([1, 0, 0], 40);
  const b = Q.fromAxisAngle([0, 1, 1], -65);
  near(Q.toMat(Q.mul(a, b)), V.matMul(Q.toMat(a), Q.toMat(b)), 1e-9, 'mul');
});

test('slerp: ends, middle, constant speed, shortest path', () => {
  const a = Q.identity();
  const b = Q.fromAxisAngle([0, 0, 1], 120);
  near(Q.slerp(a, b, 0), a, 1e-12, 't=0');
  near(Q.slerp(a, b, 1), b, 1e-12, 't=1');
  sameRot(Q.slerp(a, b, 0.5), Q.fromAxisAngle([0, 0, 1], 60), 'middle');
  sameRot(Q.slerp(a, b, 0.25), Q.fromAxisAngle([0, 0, 1], 30), 'quarter (constant speed, not nlerp)');
  // -b is the same rotation: slerp must still take the 60 degree way, not the 300 degree one
  const nb = b.map((x) => -x);
  sameRot(Q.slerp(a, nb, 0.5), Q.fromAxisAngle([0, 0, 1], 60), 'shortest path');
  // nearly equal quaternions must not divide by zero
  const c = Q.fromAxisAngle([0, 0, 1], 1e-7);
  const m = Q.slerp(a, c, 0.5);
  assert.ok(m.every(Number.isFinite), `finite: ${m}`);
  assert.ok(Math.abs(Math.hypot(...m) - 1) < 1e-9, 'unit');
});

test('normalize', () => {
  near(Q.normalize([0, 0, 0, 2]), [0, 0, 0, 1], 1e-12, 'normalize');
  near(Q.normalize([0, 0, 0, 0]), [0, 0, 0, 1], 1e-12, 'zero -> identity');
});
