// STU-D1: DELETE /api/jobs/:id and POST /api/jobs/delete remove finished jobs, their local files
// and their Kompanion run; a running job stays (stub Kompanion; written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('delete one, clear failed, keep running, delete in Kompanion too', async () => {
  const deletes = [];
  let runs = [
    { id: 'local1', type: 'vn-portrait', prompt: 'old', state: 'done', files: ['f'], names: ['a.png'], startedAt: '2026-10-05T05:00:00Z' },
    { id: 'k1', type: 'icon', prompt: 'made in Kompanion', state: 'done', files: ['f'], names: ['k1-1.png'], startedAt: '2026-10-07T05:00:00Z' },
    { id: 'k9', type: 'icon', prompt: 'gone in Kompanion', state: 'done', files: ['f'], names: ['k9-1.png'], startedAt: '2026-10-07T05:00:00Z' }
  ];
  const stub = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'DELETE' && req.url.startsWith('/api/studio/service/runs/')) {
        const id = decodeURIComponent(req.url.split('/').pop());
        deletes.push([req.headers['x-studio-user'], id]);
        runs = runs.filter(r => r.id !== id);
        res.statusCode = id === 'gone' ? 404 : 204;
        return res.end(id === 'gone' ? '{"error":"Not found."}' : '');
      }
      if (req.method === 'GET' && req.url === '/api/studio/service/runs/kb') return res.end('{"id":"kb","state":"running","outputs":[]}');
      if (req.url === '/api/studio/service/mine') return res.end(JSON.stringify(runs));
      if (req.url === '/api/studio/service/import') { res.statusCode = 201; return res.end('{"imported":true}'); }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stud1-'));
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'stud1-gen-'));
  fs.mkdirSync(path.join(gen, 'images', 'me_example.com', 'oc'), { recursive: true });
  const localFile = path.join(gen, 'images', 'me_example.com', 'oc', 'b.png');
  fs.writeFileSync(localFile, 'png');
  const u = 'me_example.com';
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify([
    { promptId: 'local1', kind: 'image', user: u, preset: 'portrait', prompt: 'old', created: 1000, status: 'done', finished: true, imported: true, images: [{ filename: 'a.png', subfolder: '' }] },
    { promptId: 'local2', kind: 'image', user: u, preset: 'oc', prompt: 'mine, local', created: 1500, status: 'done', finished: true, imported: true, images: [{ filename: 'b.png', subfolder: 'me_example.com/oc' }] },
    { promptId: 'fail1', kind: 'image', user: u, preset: 'oc', prompt: 'failed', created: 2000, status: 'error', finished: true, images: [] },
    { promptId: 'fail2', kind: 'image', user: u, preset: 'oc', prompt: 'failed too', created: 2100, status: 'error', finished: true, images: [] },
    { promptId: 'run1', kind: 'image', user: u, preset: 'oc', prompt: 'running', created: 2200, status: 'done', finished: true, kompanionId: 'k1', images: [{ filename: 'k1-1.png', subfolder: '', kompanion: 0 }] },
    { promptId: 'k9', kind: 'image', user: u, preset: 'k:icon', prompt: 'gone', created: 2300, status: 'done', finished: true, kompanionId: 'k9', fromKompanion: true, images: [] },
    { promptId: 'busy', kind: 'image', user: u, preset: 'oc', prompt: 'busy', created: 2400, status: 'running', finished: false, kompanionId: 'kb', images: [] },
    { promptId: 'other1', kind: 'image', user: 'someone_example.com', preset: 'oc', prompt: 'not mine', created: 3000, status: 'error', finished: true, images: [] }
  ]));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = dir;
  process.env.GENERATED_DIR = gen;
  const { app, loadJobs } = require('../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const headers = { 'X-Forwarded-Email': 'me@example.com', 'Content-Type': 'application/json' };
  // A running Kompanion job (busy) is followed after a restart, so it stays running.
  const ids = async () => (await (await fetch(`${base}/jobs`, { headers })).json()).map(j => j.promptId).sort();
  try {
    // A local job: its file goes, and its imported copy in Kompanion too.
    assert.strictEqual((await fetch(`${base}/jobs/local2`, { method: 'DELETE', headers })).status, 204);
    assert.ok(!fs.existsSync(localFile), 'local file still on disk');
    assert.deepStrictEqual(deletes, [['me@example.com', 'local2']]);
    // A job made in Kompanion deletes its run there.
    assert.strictEqual((await fetch(`${base}/jobs/run1`, { method: 'DELETE', headers })).status, 204);
    assert.deepStrictEqual(deletes[1], ['me@example.com', 'k1']);
    // Running, someone else's, and unknown jobs stay.
    assert.strictEqual((await fetch(`${base}/jobs/busy`, { method: 'DELETE', headers })).status, 409);
    assert.strictEqual((await fetch(`${base}/jobs/other1`, { method: 'DELETE', headers })).status, 404);
    // Clear failed: only this user's failed jobs.
    const r = await (await fetch(`${base}/jobs/delete`, { method: 'POST', headers, body: JSON.stringify({ ids: ['busy'], failed: true }) })).json();
    assert.deepStrictEqual(r.deleted.sort(), ['fail1', 'fail2']);
    assert.deepStrictEqual(r.skipped, ['busy']);
    // A run deleted in Kompanion (k9 is no longer in /mine) leaves this library on the next sync.
    runs = runs.filter(x => x.id !== 'k9');
    assert.deepStrictEqual(await ids(), ['busy', 'local1']);
    await new Promise(r => setTimeout(r, 1300));
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'), 'utf8')).map(j => j.promptId).sort();
    assert.deepStrictEqual(saved, ['busy', 'local1', 'other1']);
  } finally {
    srv.close();
    stub.close();
  }
});
