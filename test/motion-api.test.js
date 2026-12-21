// STU-M2: lib/motion-api.js, text to motion in the Studio: the motion service's joints (HumanML3D, 22 joints, y up)
// become OpenPose keypoints per frame for the pose tools (M4: motion to images). Written before the code.
const test = require('node:test');
const assert = require('node:assert');
const express = require('express');
const http = require('node:http');
const M = require('../lib/motion-api.js');

// A standing person facing +z (toward the camera), 1.7 m tall, HumanML3D joint order.
function standing(dx = 0) {
  const j = Array.from({ length: 22 }, () => [0, 0, 0]);
  const set = (i, x, y) => { j[i] = [x + dx, y, 0]; };
  set(0, 0, 0.95); set(1, 0.1, 0.9); set(2, -0.1, 0.9); set(3, 0, 1.05); set(4, 0.1, 0.5); set(5, -0.1, 0.5);
  set(6, 0, 1.2); set(7, 0.1, 0.08); set(8, -0.1, 0.08); set(9, 0, 1.3); set(10, 0.1, 0.02); set(11, -0.1, 0.02);
  set(12, 0, 1.45); set(13, 0.08, 1.4); set(14, -0.08, 1.4); set(15, 0, 1.6); set(16, 0.18, 1.4); set(17, -0.18, 1.4);
  set(18, 0.2, 1.15); set(19, -0.2, 1.15); set(20, 0.22, 0.9); set(21, -0.22, 0.9);
  return j;
}

test('toOpenPose: one OpenPose JSON per frame, BODY18 from the 22 joints, fitted into the canvas', () => {
  const frames = M.toOpenPose([standing(), standing(0.2)], { width: 512, height: 768 });
  assert.strictEqual(frames.length, 2);
  const f = frames[0];
  assert.strictEqual(f.canvas_width, 512);
  assert.strictEqual(f.canvas_height, 768);
  const p = f.people[0].pose_keypoints_2d;
  assert.strictEqual(p.length, 54);
  const pt = (i) => [p[3 * i], p[3 * i + 1], p[3 * i + 2]];
  // the character's right (HumanML3D joint 17, x < 0) is on the image left; y grows downward
  assert.ok(pt(2)[0] < pt(5)[0], 'r_shoulder left of l_shoulder in the image');
  assert.ok(pt(1)[1] < pt(8)[1], 'neck above the hips');
  assert.ok(pt(0)[1] < pt(1)[1], 'nose above the neck');
  assert.ok(pt(10)[1] > pt(9)[1], 'ankle below the knee');
  for (let i = 0; i < 18; i++) assert.strictEqual(pt(i)[2], 1, `point ${i} has confidence 1`);
  // the whole motion (both frames) fits inside the canvas with a margin
  for (const fr of frames) {
    const q = fr.people[0].pose_keypoints_2d;
    for (let i = 0; i < 18; i++) {
      assert.ok(q[3 * i] > 10 && q[3 * i] < 502, `x ${q[3 * i]}`);
      assert.ok(q[3 * i + 1] > 10 && q[3 * i + 1] < 758, `y ${q[3 * i + 1]}`);
    }
  }
  // the second frame is moved 0.2 m to the character's left = to the image right
  assert.ok(frames[1].people[0].pose_keypoints_2d[0] > p[0]);
  // same scale for every frame: the shoulder width is equal
  const w = (q) => q[15] - q[6];
  assert.ok(Math.abs(w(frames[1].people[0].pose_keypoints_2d) - w(p)) < 1e-6);
});

async function withServer(router, fn) {
  const app = express();
  app.use(express.json());
  app.use('/api', router);
  const srv = app.listen(0);
  await new Promise((r) => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  try { await fn(base); } finally { srv.close(); }
}

test('POST /motion: checks the request, calls the service, answers BVH and OpenPose frames', async () => {
  const calls = [];
  const fakeFetch = async (url, opts) => {
    calls.push({ url, body: JSON.parse(opts.body) });
    return { ok: true, status: 200, json: async () => ({ fps: 20, frames: 2, joints: [standing(), standing()], bvh: 'HIERARCHY\n' }) };
  };
  await withServer(M.motionRouter({ motionUrl: 'http://motion:8000', fetch: fakeFetch }), async (base) => {
    let r = await fetch(base + '/motion/info');
    assert.deepStrictEqual(await r.json(), { enabled: true, maxSeconds: 9.8 });
    r = await fetch(base + '/motion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'a person waves.', seconds: 3, seed: 4 }) });
    const j = await r.json();
    assert.strictEqual(r.status, 200, JSON.stringify(j));
    assert.deepStrictEqual(calls, [{ url: 'http://motion:8000/motion', body: { prompt: 'a person waves.', seconds: 3, seed: 4 } }]);
    assert.strictEqual(j.fps, 20);
    assert.strictEqual(j.bvh, 'HIERARCHY\n');
    assert.strictEqual(j.openpose.length, 2);
    assert.strictEqual(j.openpose[0].canvas_width, 512);
    for (const [body, msg] of [[{}, 'prompt'], [{ prompt: 'x'.repeat(301) }, 'prompt'], [{ prompt: 'a', seconds: 20 }, 'seconds'], [{ prompt: 'a', seed: 'x' }, 'seed']]) {
      r = await fetch(base + '/motion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
      assert.strictEqual(r.status, 400);
      assert.match((await r.json()).error, new RegExp(msg));
    }
    assert.strictEqual(calls.length, 1, 'bad requests never reach the service');
  });
});

test('without a motion service: info says so and POST answers 503', async () => {
  await withServer(M.motionRouter({ motionUrl: '' }), async (base) => {
    let r = await fetch(base + '/motion/info');
    assert.deepStrictEqual(await r.json(), { enabled: false, maxSeconds: 9.8 });
    r = await fetch(base + '/motion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'a person waves.' }) });
    assert.strictEqual(r.status, 503);
    assert.match((await r.json()).error, /not set up/);
  });
});

test('a failing service gives 502 with its message', async () => {
  const fakeFetch = async () => ({ ok: false, status: 500, json: async () => ({ error: 'boom' }) });
  await withServer(M.motionRouter({ motionUrl: 'http://motion:8000', fetch: fakeFetch }), async (base) => {
    const r = await fetch(base + '/motion', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ prompt: 'a person waves.' }) });
    assert.strictEqual(r.status, 502);
    assert.match((await r.json()).error, /boom/);
  });
});
