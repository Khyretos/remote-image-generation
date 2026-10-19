// STU-PE3: lib/posecheck-api.js, the HTTP API of the pose check: target pose vs the pose found in an image (OpenPose
// keypoints, or an image sent on to the DWPose detector), with the fix as PE1 ops and boxes to repaint (written before
// the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const express = require('express');
const FK = require('../public/js/pose/fk.js');
const P = require('../public/js/pose/project.js');
const OPS = require('../public/js/pose/ops.js');
const { posecheckRouter } = require('../lib/posecheck-api');

async function server(opts) {
  const app = express();
  app.use(express.json({ limit: '20mb' }));
  app.use('/api', (req, res, next) => {
    if (!req.headers['x-forwarded-email']) return res.status(401).json({ error: 'Unauthorized' });
    next();
  });
  app.use('/api', posecheckRouter(opts));
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (method, url, body) => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-Email': 'me@example.com' }, body: body && JSON.stringify(body) });
    return { status: res.status, body: await res.json() };
  };
  return { srv, call };
}

const withJoints = (pose, joints) => ({ ...pose, joints: { ...pose.joints, ...joints } });
const T = withJoints(FK.defaultPose(), { l_shoulder: { bend: 0, side: 80, twist: 0 } });
const WRONG = withJoints(T, { l_shoulder: { bend: 0, side: 20, twist: 0 } });
// OpenPose JSON of a pose on a 512 x 768 image, as a detector would return it
const openpose = (pose) => { const w = FK.solve(pose); return P.openposeJSON(P.keypoints(P.makeView({ width: 512, height: 768 }, w), w)); };

test('GET /pose/check/info says whether a detector is set up, the default tolerance and the bones', async () => {
  const a = await server({});
  const b = await server({ detectUrl: 'http://anatomy:8000' });
  try {
    const r = await a.call('GET', '/pose/check/info');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body, { detector: false, tol: 20, bones: ['torso', 'head', 'l_upper_arm', 'l_forearm', 'r_upper_arm', 'r_forearm', 'l_thigh', 'l_shin', 'r_thigh', 'r_shin'] });
    assert.strictEqual((await b.call('GET', '/pose/check/info')).body.detector, true);
  } finally { a.srv.close(); b.srv.close(); }
});

test('POST /pose/check with matching keypoints passes and suggests nothing', async () => {
  const { srv, call } = await server({});
  try {
    const r = await call('POST', '/pose/check', { pose: T, keypoints: openpose(T) });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.pass, true);
    assert.strictEqual(r.body.check.pass, true);
    assert.strictEqual(r.body.suggestion, null);
    assert.deepStrictEqual(r.body.regions, []);
    assert.strictEqual(r.body.detected.canvas_width, 512);
    assert.strictEqual(r.body.target.canvas_height, 768);
    assert.strictEqual(r.body.target.people[0].pose_keypoints_2d.length, 54);
  } finally { srv.close(); }
});

test('a wrong arm: the suggested ops, applied through /pose/ops logic, pass a second check', async () => {
  const { srv, call } = await server({});
  try {
    const kp = openpose(WRONG);
    const r = await call('POST', '/pose/check', { pose: T, keypoints: kp });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.pass, false);
    assert.strictEqual(r.body.check.worst, 'l_upper_arm');
    assert.deepStrictEqual(r.body.suggestion.ops.map((o) => o.joint), ['l_shoulder']);
    assert.strictEqual(r.body.suggestion.after.pass, true);
    assert.deepStrictEqual(r.body.regions.map((x) => x.bone), r.body.check.bones.filter((b) => b.status === 'wrong').map((b) => b.name));
    for (const x of r.body.regions) assert.strictEqual(x.box.length, 4);
    const fixed = OPS.apply(T, r.body.suggestion.ops).pose;
    assert.deepStrictEqual(fixed, r.body.suggestion.pose);
    const again = await call('POST', '/pose/check', { pose: fixed, keypoints: kp });
    assert.strictEqual(again.body.pass, true);
  } finally { srv.close(); }
});

test('tol, swap and strict are passed through; a bad tol is a 400', async () => {
  const { srv, call } = await server({});
  try {
    const r = await call('POST', '/pose/check', { pose: T, keypoints: openpose(WRONG), tol: 80 });
    assert.strictEqual(r.body.check.tol, 80);
    assert.strictEqual(r.body.pass, true);
    for (const tol of [0, 91, 'x']) {
      const bad = await call('POST', '/pose/check', { pose: T, keypoints: openpose(T), tol });
      assert.strictEqual(bad.status, 400, String(tol));
      assert.strictEqual(bad.body.error, 'tol must be a number of degrees from 1 to 90.');
    }
    const kp = openpose(T);
    kp.people[0].pose_keypoints_2d[7 * 3 + 2] = 0; // no l_wrist
    assert.strictEqual((await call('POST', '/pose/check', { pose: T, keypoints: kp })).body.pass, true);
    assert.strictEqual((await call('POST', '/pose/check', { pose: T, keypoints: kp, strict: true })).body.pass, false);
  } finally { srv.close(); }
});

test('bad input: no pose, no keypoints or image, no person', async () => {
  const { srv, call } = await server({});
  try {
    let r = await call('POST', '/pose/check', { keypoints: openpose(T) });
    assert.deepStrictEqual([r.status, r.body.error], [400, 'pose must be a version 1 pose.']);
    r = await call('POST', '/pose/check', { pose: T });
    assert.deepStrictEqual([r.status, r.body.error], [400, 'Send keypoints (OpenPose JSON) or an image.']);
    r = await call('POST', '/pose/check', { pose: T, keypoints: { canvas_width: 512, canvas_height: 768, people: [] } });
    assert.deepStrictEqual([r.status, r.body.error], [400, 'No person in the keypoints.']);
  } finally { srv.close(); }
});

test('an image without a detector is a 503 that says to send keypoints', async () => {
  const { srv, call } = await server({});
  try {
    const r = await call('POST', '/pose/check', { pose: T, image: 'data:image/png;base64,' + 'iVBORw0KGgo=' });
    assert.strictEqual(r.status, 503);
    assert.strictEqual(r.body.error, 'Pose detection is not set up yet (the DWPose model is not installed), so send OpenPose keypoints instead.');
  } finally { srv.close(); }
});

test('an image goes to the detector as raw bytes and its OpenPose answer is checked', async () => {
  const calls = [];
  const fakeFetch = async (url, init) => {
    calls.push({ url, type: init.headers['Content-Type'], body: Buffer.from(init.body), method: init.method });
    return { ok: true, status: 200, json: async () => openpose(WRONG) };
  };
  const { srv, call } = await server({ detectUrl: 'http://anatomy:8000', fetch: fakeFetch });
  try {
    const png = Buffer.from('89504e470d0a1a0a00', 'hex');
    const r = await call('POST', '/pose/check', { pose: T, image: 'data:image/png;base64,' + png.toString('base64') });
    assert.strictEqual(r.status, 200);
    assert.strictEqual(r.body.pass, false);
    assert.deepStrictEqual(calls.map((c) => [c.method, c.url, c.type]), [['POST', 'http://anatomy:8000/pose', 'image/png']]);
    assert.ok(calls[0].body.equals(png));
  } finally { srv.close(); }
});

test('a detector error is a 502; an image that is not a PNG or JPEG data URL is a 400', async () => {
  const fakeFetch = async () => ({ ok: false, status: 500, json: async () => ({}) });
  const { srv, call } = await server({ detectUrl: 'http://anatomy:8000', fetch: fakeFetch });
  try {
    let r = await call('POST', '/pose/check', { pose: T, image: 'data:image/png;base64,' + 'iVBORw0KGgo=' });
    assert.deepStrictEqual([r.status, r.body.error], [502, 'The pose detector failed (HTTP 500).']);
    r = await call('POST', '/pose/check', { pose: T, image: 'data:image/gif;base64,' + 'R0lGOD' });
    assert.deepStrictEqual([r.status, r.body.error], [400, 'image must be a PNG or JPEG data URL.']);
  } finally { srv.close(); }
});
