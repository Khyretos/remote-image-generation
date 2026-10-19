// STU-PE2: lib/anim-api.js, the HTTP API for clips (key poses on a timeline): sample, export (BVH, .glb,
// OpenPose sprite strip, OpenPose frame JSON) and the user's saved clips with provenance (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const os = require('node:os');
const fs = require('node:fs');
const path = require('node:path');
const express = require('express');
const A = require('../public/js/pose/anim.js');
const GLB = require('../public/js/pose/glb.js');
const { animRouter } = require('../lib/anim-api');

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
  app.use('/api', animRouter({ dataDir }));
  const srv = http.createServer(app);
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const call = async (method, url, body, email = 'me@example.com') => {
    const res = await fetch(base + url, { method, headers: { 'Content-Type': 'application/json', 'X-Forwarded-Email': email }, body: body && JSON.stringify(body) });
    const type = res.headers.get('content-type') || '';
    return { status: res.status, type, disposition: res.headers.get('content-disposition'), body: type.includes('json') ? await res.json() : Buffer.from(await res.arrayBuffer()) };
  };
  return { srv, call };
}

const pose = (joints, pos) => ({ version: 1, root: { pos: pos || [0, 0, 0.95] }, joints });
function clip() {
  let c = A.newClip({ fps: 4, length: 1 });
  c = A.setKey(c, 0, pose({ l_hip: { bend: 30 } }), 'linear');
  c = A.setKey(c, 0.5, pose({ r_hip: { bend: 30 } }, [0, -0.3, 0.95]), 'linear');
  return c;
}
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'anim-'));

test('GET /anim/info lists eases and export formats', async () => {
  const { srv, call } = await server(tmp());
  try {
    const r = await call('GET', '/anim/info');
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.eases, A.EASES);
    assert.deepStrictEqual(r.body.formats, ['bvh', 'glb', 'strip', 'frames']);
  } finally { srv.close(); }
});

test('POST /anim/sample returns the pose at a time', async () => {
  const { srv, call } = await server(tmp());
  try {
    const c = clip();
    const r = await call('POST', '/anim/sample', { clip: c, t: 0.75 });
    assert.strictEqual(r.status, 200);
    assert.deepStrictEqual(r.body.pose, JSON.parse(JSON.stringify(A.sample(c, 0.75))));
    const bad = await call('POST', '/anim/sample', { clip: c, t: 'x' });
    assert.strictEqual(bad.status, 400);
    assert.match(bad.body.error, /t must be a number/);
  } finally { srv.close(); }
});

test('POST /anim/export gives each format as a download', async () => {
  const { srv, call } = await server(tmp());
  try {
    const c = clip();
    let r = await call('POST', '/anim/export', { clip: c, format: 'bvh', name: 'Walk 1' });
    assert.strictEqual(r.status, 200);
    assert.match(r.type, /^text\/plain/);
    assert.strictEqual(r.disposition, 'attachment; filename="walk-1.bvh"');
    assert.match(r.body.toString(), /^HIERARCHY\nROOT pelvis/);
    assert.match(r.body.toString(), /\nFrames: 4\n/);
    r = await call('POST', '/anim/export', { clip: c, format: 'glb', hands: true });
    assert.strictEqual(r.type, 'model/gltf-binary');
    assert.strictEqual(r.disposition, 'attachment; filename="clip.glb"');
    const g = GLB.unpack(new Uint8Array(r.body));
    assert.strictEqual(g.json.asset.version, '2.0');
    assert.ok(g.json.nodes.some((n) => n.name === 'l_index_mcp'), 'hands: true adds the fingers');
    r = await call('POST', '/anim/export', { clip: c, format: 'strip', view: { width: 64, height: 96, yaw: 90 } });
    assert.strictEqual(r.type, 'image/png');
    assert.deepStrictEqual([...r.body.subarray(1, 4)], [80, 78, 71], 'PNG');
    assert.strictEqual(r.body.readUInt32BE(16), 64 * 4, 'strip width');
    assert.strictEqual(r.body.readUInt32BE(20), 96, 'strip height');
    r = await call('POST', '/anim/export', { clip: c, format: 'strip', view: { width: 64, height: 96, cols: 2 } });
    assert.strictEqual(r.body.readUInt32BE(16), 128, 'cols');
    assert.strictEqual(r.body.readUInt32BE(20), 192);
    r = await call('POST', '/anim/export', { clip: c, format: 'frames', view: { width: 64, height: 96 } });
    assert.match(r.type, /^application\/json/);
    assert.strictEqual(r.disposition, 'attachment; filename="clip-openpose.json"');
    assert.strictEqual(r.body.fps, 4);
    assert.strictEqual(r.body.frames.length, 4);
    assert.strictEqual(r.body.frames[1].t, 0.25);
    assert.strictEqual(r.body.frames[1].openpose.canvas_width, 64);
    assert.strictEqual(r.body.frames[1].openpose.people[0].pose_keypoints_2d.length, 54);
    r = await call('POST', '/anim/export', { clip: c, format: 'gif' });
    assert.strictEqual(r.status, 400);
    assert.match(r.body.error, /format must be one of bvh, glb, strip, frames/);
  } finally { srv.close(); }
});

test('clips are checked before any work', async () => {
  const { srv, call } = await server(tmp());
  try {
    const c = clip();
    const cases = [
      [{ ...c, version: 2 }, /clip must be a version 1 clip/],
      [{ ...c, fps: 0 }, /fps must be a whole number from 1 to 60/],
      [{ ...c, fps: 7.5 }, /fps must be a whole number from 1 to 60/],
      [{ ...c, length: 0 }, /length must be a number of seconds above 0, up to 60/],
      [{ ...c, length: 61 }, /length must be a number of seconds above 0, up to 60/],
      [{ ...c, keys: 'x' }, /keys must be a list/],
      [{ ...c, keys: [{ t: 0, pose: { version: 3 }, ease: 'linear' }] }, /key 1: pose must be a version 1 pose/],
      [{ ...c, keys: [{ t: 0, pose: pose({}), ease: 'wobble' }] }, /key 1: unknown ease: wobble/],
      [{ ...c, keys: [{ t: 2, pose: pose({}), ease: 'linear' }] }, /key 1: key time 2 is outside the clip/],
      [{ ...c, keys: Array.from({ length: 201 }, (_, i) => ({ t: i / 1000, pose: pose({}), ease: 'linear' })) }, /at most 200 keys/],
    ];
    for (const [bad, msg] of cases) {
      const r = await call('POST', '/anim/sample', { clip: bad, t: 0 });
      assert.strictEqual(r.status, 400, String(msg));
      assert.match(r.body.error, msg);
    }
    const r = await call('POST', '/anim/export', { clip: { ...c, fps: 60, length: 60 }, format: 'bvh' });
    assert.strictEqual(r.status, 400, 'too many frames');
    assert.match(r.body.error, /at most 1800 frames/);
  } finally { srv.close(); }
});

test('saved clips: save with provenance, list, get, files, per user, delete', async () => {
  const dir = tmp();
  const { srv, call } = await server(dir);
  try {
    const c = clip();
    let r = await call('POST', '/anims', { name: '  ', clip: c });
    assert.strictEqual(r.status, 400);
    assert.match(r.body.error, /Give the clip a name/);
    r = await call('POST', '/anims', { name: 'Walk', clip: c, view: { width: 64, height: 96 }, provenance: { source: 'api', parent: 'abc' } });
    assert.strictEqual(r.status, 201);
    const id = r.body.id;
    assert.match(id, /^[0-9a-f-]{36}$/);
    const folder = path.join(dir, 'anims', 'me_example_com', id);
    for (const f of ['meta.json', 'clip.bvh', 'clip.glb', 'strip.png', 'frames.json']) assert.ok(fs.existsSync(path.join(folder, f)), f);
    r = await call('GET', '/anims');
    assert.strictEqual(r.body.anims.length, 1);
    assert.strictEqual(r.body.anims[0].name, 'Walk');
    assert.strictEqual(r.body.anims[0].provenance.source, 'api');
    assert.strictEqual(r.body.anims[0].provenance.parent, 'abc');
    assert.strictEqual(r.body.anims[0].provenance.by, 'me@example.com');
    assert.ok(!Number.isNaN(Date.parse(r.body.anims[0].provenance.created)));
    r = await call('GET', `/anims/${id}`);
    assert.deepStrictEqual(r.body.clip, JSON.parse(JSON.stringify(c)));
    r = await call('GET', `/anims/${id}/clip.glb`);
    assert.strictEqual(r.type, 'model/gltf-binary');
    r = await call('GET', `/anims/${id}/strip.png`);
    assert.strictEqual(r.type, 'image/png');
    r = await call('GET', `/anims/${id}/clip.bvh`);
    assert.match(r.type, /^text\/plain/);
    r = await call('GET', `/anims/${id}/frames.json`);
    assert.strictEqual(r.body.frames.length, 4);
    r = await call('GET', `/anims/${id}/meta.json`);
    assert.strictEqual(r.status, 404);
    r = await call('GET', `/anims/${id}`, undefined, 'other@example.com');
    assert.strictEqual(r.status, 404, 'another user does not see it');
    r = await call('GET', '/anims/../poses');
    assert.strictEqual(r.status, 404);
    r = await call('DELETE', `/anims/${id}`);
    assert.strictEqual(r.status, 200);
    assert.ok(!fs.existsSync(folder));
    r = await call('GET', '/anims');
    assert.deepStrictEqual(r.body.anims, []);
  } finally { srv.close(); }
});
