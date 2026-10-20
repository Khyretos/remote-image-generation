// KS-03: one library with Kompanion (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { Kompanion, importPayload, runJob } = require('../lib/kompanion');

test('importPayload: a local image job', () => {
  const job = { promptId: 'p1', kind: 'image', user: 'u', preset: 'portrait', prompt: 'a', seed: 5, created: 1000, status: 'done',
    images: [{ filename: 'a_00001_.png', subfolder: 'u/portrait' }] };
  assert.deepStrictEqual(importPayload(job, '/generated'), {
    id: 'p1', type: 'vn-portrait', prompt: 'a', seed: 5, seconds: null, lyrics: null, state: 'done', created: 1000,
    files: ['/generated/images/u/portrait/a_00001_.png'] });
});

test('importPayload: audio, k: presets, and what is skipped', () => {
  const sfx = { promptId: 'p2', kind: 'sfx', preset: 'sfx', prompt: 'b', seed: 1, seconds: 2, created: 7, status: 'done', images: [],
    files: [{ name: 'x.ogg' }, { name: 'x.wav' }] };
  const p = importPayload(sfx, '/generated');
  assert.strictEqual(p.type, 'sfx');
  assert.strictEqual(p.seconds, 2);
  assert.deepStrictEqual(p.files, ['/generated/audio/x.ogg', '/generated/audio/x.wav']);
  const music = { ...sfx, kind: 'music', preset: 'music', lyrics: '[Instrumental]' };
  assert.strictEqual(importPayload(music, '/generated').lyrics, '[Instrumental]');
  const icon = { promptId: 'p3', kind: 'image', preset: 'k:icon', prompt: 'c', seed: 1, created: 1, status: 'done', images: [{ filename: 'i.png', subfolder: '' }] };
  assert.strictEqual(importPayload(icon, '/generated').type, 'icon');
  assert.deepStrictEqual(importPayload(icon, '/generated').files, ['/generated/images/i.png']);
  assert.strictEqual(importPayload({ ...icon, status: 'error' }, '/generated'), null);
  assert.strictEqual(importPayload({ ...icon, kompanionId: 'k' }, '/generated'), null);
  assert.strictEqual(importPayload({ ...icon, fromKompanion: true }, '/generated'), null);
});

test('runJob: a Kompanion run becomes a job', () => {
  const run = { id: 'r1', type: 'vn-scene', prompt: 'p', state: 'done', files: ['/api/studio/runs/r1/files/0'], names: ['r1-1.png'], startedAt: '2026-10-05T05:29:39.331Z' };
  const job = runJob(run, 'u', 'e@x');
  assert.strictEqual(job.promptId, 'r1');
  assert.strictEqual(job.kompanionId, 'r1');
  assert.strictEqual(job.kind, 'image');
  assert.strictEqual(job.preset, 'scene');
  assert.strictEqual(job.user, 'u');
  assert.strictEqual(job.email, 'e@x');
  assert.strictEqual(job.created, 1791178179331);
  assert.strictEqual(job.status, 'done');
  assert.strictEqual(job.finished, true);
  assert.strictEqual(job.fromKompanion, true);
  assert.deepStrictEqual(job.images, [{ filename: 'r1-1.png', subfolder: '', kompanion: 0 }]);
  assert.deepStrictEqual(job.files, []);
  const audio = runJob({ id: 'r2', type: 'music', prompt: 'm', seconds: 30, state: 'done', files: ['a', 'b'], names: ['r2.ogg', 'r2.wav'], startedAt: '' }, 'u', 'e@x');
  assert.strictEqual(audio.kind, 'music');
  assert.strictEqual(audio.seconds, 30);
  assert.deepStrictEqual(audio.images, []);
  assert.deepStrictEqual(audio.files, [{ name: 'r2.ogg', mime: 'audio/ogg', kompanion: 0 }, { name: 'r2.wav', mime: 'audio/wav', kompanion: 1 }]);
  assert.strictEqual(runJob({ id: 'r3', type: 'icon', state: 'failed', error: 'x', files: [], startedAt: '' }, 'u', 'e').preset, 'k:icon');
  assert.strictEqual(runJob({ id: 'r3', type: 'icon', state: 'failed', error: 'x', files: [], startedAt: '' }, 'u', 'e').status, 'error');
  assert.strictEqual(runJob({ id: 'r4', type: 'video', state: 'done', files: ['f'], startedAt: '' }, 'u', 'e').kind, 'video');
});

test('importJob and mine call the service', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, user: req.headers['x-studio-user'], body });
      res.setHeader('Content-Type', 'application/json');
      res.end(req.url.endsWith('/mine') ? '[{"id":"r1"}]' : '{"imported":true}');
    });
  });
  await new Promise(r => srv.listen(0, r));
  const k = new Kompanion({ url: `http://127.0.0.1:${srv.address().port}`, token: 't' });
  assert.deepStrictEqual(await k.importJob('e@x', { id: 'p1' }), { imported: true });
  assert.deepStrictEqual(await k.mine('e@x'), [{ id: 'r1' }]);
  srv.close();
  assert.deepStrictEqual(seen[0], { method: 'POST', url: '/api/studio/service/import', user: 'e@x', body: '{"id":"p1"}' });
  assert.deepStrictEqual(seen[1], { method: 'GET', url: '/api/studio/service/mine', user: 'e@x', body: '' });
});

test('runJob: a 3D run shows its preview and offers the .glb (3D-01)', () => {
  const run = { id: 'r5', type: 'image-to-3d', prompt: '3d model', state: 'done', files: ['/a', '/b'], names: ['r5-1.glb', 'r5-2.png'], startedAt: '' };
  const job = runJob(run, 'u', 'e@x');
  assert.strictEqual(job.kind, 'model');
  assert.strictEqual(job.preset, 'k:image-to-3d');
  assert.deepStrictEqual(job.images, [{ filename: 'r5-2.png', subfolder: '', kompanion: 1 }]);
  assert.deepStrictEqual(job.files, [{ name: 'r5-1.glb', mime: 'model/gltf-binary', kompanion: 0 }]);
});
