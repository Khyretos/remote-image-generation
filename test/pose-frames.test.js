// STU-PE2: public/js/pose/frames.js (OpenPose frame sequence and sprite strip of a clip), written before the code.
const test = require('node:test');
const assert = require('node:assert');
const FK = require('../public/js/pose/fk.js');
const A = require('../public/js/pose/anim.js');
const P = require('../public/js/pose/project.js');
const R = require('../public/js/pose/raster.js');
const D = require('../public/js/pose/draw-openpose.js');
const F = require('../public/js/pose/frames.js');

const pose = (joints, pos) => ({ version: 1, root: { pos: pos || [0, 0, 0.95] }, joints });

function walk() {
  let c = A.newClip({ fps: 4, length: 1, loop: false });
  c = A.setKey(c, 0, pose({ l_hip: { bend: 30 }, r_hip: { bend: -20 } }, [0, 0, 0.95]), 'linear');
  c = A.setKey(c, 1, pose({ l_hip: { bend: -20 }, r_hip: { bend: 30 } }, [0, -0.8, 0.95]), 'linear');
  return c;
}

test('fitView: one view that holds every frame', () => {
  const c = walk();
  const view = F.fitView(c, { width: 200, height: 300, yaw: 90 });
  assert.strictEqual(view.width, 200);
  assert.strictEqual(view.height, 300);
  for (const t of A.frameTimes(c)) {
    const w = FK.solve(A.sample(c, t));
    for (const p of Object.values(w.pos)) {
      const s = P.toScreen(view, p);
      assert.ok(s[0] >= 0 && s[0] <= 200 && s[1] >= 0 && s[1] <= 300, `t=${t} point off screen: ${s}`);
    }
  }
});

test('sequence: one keypoint set per frame, all in the same view (the figure moves across it)', () => {
  const c = walk();
  const seq = F.sequence(c, { width: 200, height: 300, yaw: 90 });
  assert.deepStrictEqual(seq.map((s) => s.t), A.frameTimes(c));
  const view = F.fitView(c, { width: 200, height: 300, yaw: 90 });
  seq.forEach((s) => {
    assert.deepStrictEqual(s.keypoints, P.keypoints(view, FK.solve(A.sample(c, s.t))));
    assert.strictEqual(s.keypoints.width, 200);
    assert.ok(s.keypoints.body[1], 'neck visible');
  });
  const x0 = seq[0].keypoints.body[1][0];
  const x4 = seq[4].keypoints.body[1][0];
  assert.ok(Math.abs(x4 - x0) > 40, `the neck moves across the frame: ${x0} -> ${x4}`);
  const d = F.sequence(c);
  assert.strictEqual(d[0].keypoints.width, 256, 'default width');
  assert.strictEqual(d[0].keypoints.height, 384, 'default height');
});

test('strip: frames side by side (or in rows of cols), each drawn like a single OpenPose image', () => {
  const c = walk();
  const opts = { width: 64, height: 96, yaw: 90 };
  const seq = F.sequence(c, opts);
  const img = F.strip(c, opts);
  assert.strictEqual(img.width, 64 * 5);
  assert.strictEqual(img.height, 96);
  const grid = F.strip(c, { ...opts, cols: 2 });
  assert.strictEqual(grid.width, 128);
  assert.strictEqual(grid.height, 96 * 3);
  for (const [im, cols] of [[img, 5], [grid, 2]]) {
    seq.forEach((s, i) => {
      const cell = R.create(64, 96);
      D.drawOpenPose(cell, s.keypoints);
      const ox = (i % cols) * 64;
      const oy = Math.floor(i / cols) * 96;
      for (let y = 0; y < 96; y++) {
        const a = cell.data.subarray(y * 64 * 4, (y + 1) * 64 * 4);
        const start = ((oy + y) * im.width + ox) * 4;
        const b = im.data.subarray(start, start + 64 * 4);
        assert.ok(a.every((v, k) => v === b[k]), `cols ${cols} frame ${i} row ${y} differs`);
      }
    });
  }
  // the unused cell of the grid stays black
  const last = grid.data.subarray(((96 * 2) * 128 + 64) * 4, ((96 * 2) * 128 + 128) * 4);
  assert.ok(last.every((v, k) => (k % 4 === 3 ? v === 255 : v === 0)), 'empty cell is black');
});
