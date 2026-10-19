// STU-PE1: lib/pose-api.js, the pose editor's HTTP API in Kreative Studio: ops, renders and the user's saved poses
// with provenance (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const { poseRouter } = require('../lib/pose-api');

async function server(dataDir) {
  const app = express();
  app.use(express.json({ limit: '2mb' }));
  app.use('/api', (req, res, next) => {
    const email = req.headers['x-forwarded-email'];
    if (!email) return res.status(401).json({ error: 'Unauthorized' });
    req.userEmail = email;
    req.userId = email.replace(/[^a-z0-9]/gi, '_');
    next();
  });
  app.use('/api', poseRouter({ dataDir }));
  const srv = http.createServer(app);
  await new Promise(r => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (method, url, body, email = 'me@example.com') => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-Email': email }, body: body && JSON.stringify(body) });
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  return { srv, call };
}

test('GET /pose/info lists presets, ops and the joints with their limits', async () => {
  const { srv, call } = await server(fs.mkdtempSync(path.join(os.tmpdir(), 'pose-')));
  try {
    const r = await call('GET', '/pose/info');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.presets, ['t_pose', 'cowboy_shot', 'action', 'sitting', 'waving', 'fists']);
    assert.deepStrictEqual(r.body.ops, ['set_joint', 'curl_finger', 'mirror', 'look_at', 'ik', 'move_root', 'reset', 'preset']);
    const elbow = r.body.joints.find(j => j.name === 'l_elbow');
    assert.deepStrictEqual(elbow, { name: 'l_elbow', limits: { bend: [0, 150], side: [-10, 10], twist: [-90, 90] } });
    assert.ok(!r.body.joints.some(j => j.name === 'l_index_tip'), 'leaves cannot turn, so they are not listed');
  } finally { srv.close(); }
});

test('POST /pose/ops applies ops to a pose (or the rest pose) and reports notes and errors', async () => {
  const { srv, call } = await server(fs.mkdtempSync(path.join(os.tmpdir(), 'pose-')));
  try {
    let r = await call('POST', '/pose/ops', { ops: [{ op: 'set_joint', joint: 'l_elbow', bend: 300 }] });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.pose.joints, { l_elbow: { bend: 150, side: 0, twist: 0 } });
    assert.deepStrictEqual(r.body.notes, ['l_elbow bend 300 limited to 150']);
    r = await call('POST', '/pose/ops', { pose: r.body.pose, ops: { op: 'mirror', from: 'l' } });
    assert.deepStrictEqual(r.body.pose.joints.r_elbow, { bend: 150, side: 0, twist: 0 });
    r = await call('POST', '/pose/ops', { ops: [{ op: 'fly' }] });
    assert.strictEqual(r.status, 400);
    assert.match(r.body.error, /^Unknown op "fly"/);
    r = await call('POST', '/pose/ops', { ops: 'x' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.body.error, 'ops must be an op object or a list of them.');
    r = await call('POST', '/pose/ops', { pose: { version: 2 }, ops: [] });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.body.error, 'pose must be a version 1 pose.');
  } finally { srv.close(); }
});

test('POST /pose/render returns OpenPose and depth PNGs, the keypoints and the view used', async () => {
  const { srv, call } = await server(fs.mkdtempSync(path.join(os.tmpdir(), 'pose-')));
  try {
    const r = await call('POST', '/pose/render', { view: { width: 256, height: 384, yaw: 20 } });
    assert.strictEqual(r.status, 200);
    for (const k of ['openpose', 'depth', 'parts']) {
      assert.match(r.body[k], /^data:image\/png;base64,/);
      const png = Buffer.from(r.body[k].split(',')[1], 'base64');
      assert.strictEqual(png.readUInt32BE(16), 256);
      assert.strictEqual(png.readUInt32BE(20), 384);
    }
    assert.strictEqual(r.body.keypoints.people[0].pose_keypoints_2d.length, 54);
    assert.ok(r.body.view.scale > 0 && r.body.view.center.length === 3);
    const big = await call('POST', '/pose/render', { view: { width: 5000, height: 10 } });
    assert.strictEqual(big.status, 400);
    assert.strictEqual(big.body.error, 'width and height must be whole numbers from 64 to 2048.');
  } finally { srv.close(); }
});

test('saved poses: per user, with provenance and their pictures', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pose-'));
  const { srv, call } = await server(dir);
  try {
    const ops = [{ op: 'preset', name: 'waving' }, { op: 'curl_finger', hand: 'r', finger: 'all', amount: 0.2 }];
    const made = await call('POST', '/pose/ops', { ops });
    let r = await call('POST', '/poses', { name: ' Wave hello ', pose: made.body.pose, view: { width: 512, height: 768 },
      provenance: { source: 'editor', ops, parent: null } });
    assert.strictEqual(r.status, 201);
    const id = r.body.id;
    assert.match(id, /^[0-9a-f-]{36}$/);
    r = await call('GET', '/poses');
    assert.strictEqual(r.body.poses.length, 1);
    const item = r.body.poses[0];
    assert.strictEqual(item.id, id);
    assert.strictEqual(item.name, 'Wave hello');
    assert.strictEqual(item.provenance.source, 'editor');
    assert.strictEqual(item.provenance.by, 'me@example.com');
    assert.deepStrictEqual(item.provenance.ops, ops);
    assert.ok(Math.abs(Date.parse(item.provenance.created) - Date.now()) < 60000);
    r = await call('GET', `/poses/${id}`);
    assert.deepStrictEqual(r.body.pose, made.body.pose);
    r = await call('GET', `/poses/${id}/openpose.png`);
    assert.strictEqual(r.type, 'image/png');
    assert.strictEqual(r.body.readUInt32BE(16), 512);
    r = await call('GET', `/poses/${id}/depth.png`);
    assert.strictEqual(r.type, 'image/png');
    r = await call('GET', `/poses/${id}/parts.png`); // STU-PE3
    assert.strictEqual(r.type, 'image/png');
    r = await call('GET', `/poses/${id}/keypoints.json`);
    assert.strictEqual(r.body.canvas_width, 512);
    // another user sees nothing of it
    r = await call('GET', '/poses', null, 'other@example.com');
    assert.deepStrictEqual(r.body.poses, []);
    r = await call('GET', `/poses/${id}`, null, 'other@example.com');
    assert.strictEqual(r.status, 404);
    // bad input
    r = await call('POST', '/poses', { name: '', pose: made.body.pose });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(r.body.error, 'Give the pose a name (up to 80 characters).');
    r = await call('GET', '/poses/../../etc/x.png');
    assert.ok(r.status === 404 || r.status === 400);
    r = await call('GET', `/poses/${id}/secret.txt`);
    assert.strictEqual(r.status, 404);
    // delete
    r = await call('DELETE', `/poses/${id}`);
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual((await call('GET', '/poses')).body.poses, []);
  } finally { srv.close(); }
});
