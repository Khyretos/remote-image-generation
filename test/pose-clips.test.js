// STU-PE2: public/js/pose/clips.js (example clips; a 4-key walk cycle), written before the code.
const test = require('node:test');
const assert = require('node:assert');
const FK = require('../public/js/pose/fk.js');
const OPS = require('../public/js/pose/ops.js');
const A = require('../public/js/pose/anim.js');
const C = require('../public/js/pose/clips.js');

const swap = (n) => (n.startsWith('l_') ? 'r_' + n.slice(2) : n.startsWith('r_') ? 'l_' + n.slice(2) : n);

test('NAMES and the walk clip shape', () => {
  assert.deepStrictEqual(C.NAMES, ['walk']);
  const w = C.CLIPS.walk;
  assert.deepStrictEqual({ ...w, keys: undefined }, { version: 1, fps: 24, length: 1, loop: true, keys: undefined });
  assert.deepStrictEqual(w.keys.map((k) => k.t), [0, 0.25, 0.5, 0.75]);
  for (const k of w.keys) {
    assert.strictEqual(k.ease, 'linear');
    assert.strictEqual(k.pose.version, 1);
  }
});

test('the second half mirrors the first (left and right swapped)', () => {
  const k = C.CLIPS.walk.keys;
  for (const [a, b] of [[0, 2], [1, 3]]) {
    const pa = k[a].pose;
    const pb = k[b].pose;
    assert.deepStrictEqual(pb.root, pa.root, `key ${b} root`);
    assert.deepStrictEqual(Object.keys(pb.joints).sort(), Object.keys(pa.joints).map(swap).sort(), `key ${b} joints`);
    for (const [n, e] of Object.entries(pa.joints)) {
      const m = pb.joints[swap(n)];
      const centre = swap(n) === n;
      for (const f of ['bend', 'side', 'twist']) {
        const want = (centre && f !== 'bend' ? -1 : 1) * (e[f] || 0);
        assert.ok(Math.abs((m[f] || 0) - want) < 1e-9, `key ${b} ${swap(n)}.${f}`);
      }
    }
  }
});

test('every key is inside the joint limits', () => {
  for (const k of C.CLIPS.walk.keys) {
    for (const [n, e] of Object.entries(k.pose.joints)) {
      const c = OPS.clamp(n, e);
      for (const f of ['bend', 'side', 'twist']) assert.strictEqual(c[f] || 0, e[f] || 0, `${n}.${f} outside its limits`);
    }
  }
});

test('a believable walk: feet alternate in front, one foot near the ground in every frame', () => {
  const c = C.CLIPS.walk;
  const front = [];
  for (const t of A.frameTimes(c)) {
    const w = FK.solve(A.sample(c, t));
    const low = Math.min(w.pos.l_ankle[2], w.pos.r_ankle[2]);
    assert.ok(low > 0.05 && low < 0.14, `t=${t.toFixed(3)}: lowest ankle at ${low.toFixed(3)} m`);
    front.push(w.pos.l_ankle[1] - w.pos.r_ankle[1]); // negative: left foot in front (-Y)
  }
  assert.ok(front[0] < -0.2, `key 0: left foot leads by ${-front[0]}`);
  assert.ok(front[12] > 0.2, `key 2: right foot leads by ${front[12]}`);
  const w1 = FK.solve(C.CLIPS.walk.keys[1].pose);
  assert.ok(w1.pos.r_ankle[2] - w1.pos.l_ankle[2] > 0.05, 'key 1: the swinging right foot is lifted');
});
