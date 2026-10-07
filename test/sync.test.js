// KS-03: GET /api/jobs sends this user's finished local jobs to Kompanion once and shows the
// user's Kompanion runs (stub Kompanion; written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('one library: import local jobs, show Kompanion runs', async () => {
  const imports = [];
  let mines = 0;
  const stub = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/service/import') { imports.push({ user: req.headers['x-studio-user'], body: JSON.parse(body) }); res.statusCode = 201; return res.end('{"imported":true}'); }
      if (req.url === '/api/studio/service/mine') {
        mines++;
        return res.end(JSON.stringify([
          { id: 'local1', type: 'vn-portrait', prompt: 'old', state: 'done', files: ['f'], names: ['local1-1.png'], startedAt: '2026-10-05T05:00:00Z' },
          { id: 'k1', type: 'icon', prompt: 'made in Kompanion', state: 'done', files: ['f'], names: ['k1-1.png'], startedAt: '2026-10-07T05:00:00Z' },
          { id: 'k2', type: 'icon', prompt: 'still running', state: 'running', files: [], names: [], startedAt: '2026-10-07T05:01:00Z' }
        ]));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ks03-'));
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify([
    { promptId: 'local1', kind: 'image', user: 'me_example.com', preset: 'portrait', prompt: 'old', seed: 3, created: 1000, status: 'done', finished: true, images: [{ filename: 'a.png', subfolder: 'me_example.com/portrait' }] },
    { promptId: 'local2', kind: 'image', user: 'me_example.com', preset: 'oc', prompt: 'failed', seed: 4, created: 2000, status: 'error', finished: true, images: [] },
    { promptId: 'other1', kind: 'image', user: 'someone_example.com', preset: 'oc', prompt: 'not mine', seed: 5, created: 3000, status: 'done', finished: true, images: [{ filename: 'b.png', subfolder: 'x' }] }
  ]));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = dir;
  process.env.GENERATED_DIR = '/generated';
  const { app, loadJobs } = require('../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const headers = { 'X-Forwarded-Email': 'me@example.com' };
  try {
    const list = await (await fetch(`${base}/jobs`, { headers })).json();
    assert.deepStrictEqual(imports.map(i => [i.user, i.body.id, i.body.type, i.body.files[0]]),
      [['me@example.com', 'local1', 'vn-portrait', '/generated/images/me_example.com/portrait/a.png']]);
    assert.deepStrictEqual(list.map(j => j.promptId).sort(), ['k1', 'local1', 'local2']);
    const k1 = list.find(j => j.promptId === 'k1');
    assert.strictEqual(k1.kompanionId, 'k1');
    assert.strictEqual(k1.preset, 'k:icon');
    assert.deepStrictEqual(k1.images, [{ filename: 'k1-1.png', subfolder: '', kompanion: 0 }]);
    assert.strictEqual(list.find(j => j.promptId === 'local1').kompanionId, undefined);

    // A second look within 15 s neither imports again nor asks Kompanion again.
    await (await fetch(`${base}/jobs`, { headers })).json();
    assert.strictEqual(imports.length, 1);
    assert.strictEqual(mines, 1);
    await new Promise(r => setTimeout(r, 1300));
    const saved = JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'), 'utf8'));
    assert.strictEqual(saved.find(j => j.promptId === 'local1').imported, true);
    assert.ok(saved.some(j => j.promptId === 'k1'));
  } finally {
    srv.close();
    stub.close();
  }
});
