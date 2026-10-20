// 3D-01: a "3D model" refine becomes a model job; when Kompanion finishes, the preview is its picture and the .glb a file.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('a 3D model refine keeps the preview as the picture and the .glb as a file', async () => {
  let polls = 0;
  const stub = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'POST' && req.url === '/api/studio/service/make') {
        res.statusCode = 202;
        return res.end(JSON.stringify({ ids: ['m1'], faceTags: '' }));
      }
      if (req.url.startsWith('/api/studio/service/runs/m1')) {
        polls++;
        return res.end(JSON.stringify(polls < 2 ? { state: 'running', outputs: [] }
          : { state: 'done', outputs: ['/g/kompanion/m1-1.glb', '/g/kompanion/m1-2.png'] }));
      }
      if (req.url === '/api/studio/service/mine') return res.end('[]');
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '3d01-'));
  fs.writeFileSync(path.join(dir, 'jobs.json'), '[]');
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = dir;
  const { app, loadJobs } = require('../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const headers = { 'X-Forwarded-Email': 'me@example.com' };
  try {
    const fd = new FormData();
    fd.append('action', 'model3d');
    fd.append('source', new Blob(['PNG'], { type: 'image/png' }), 'source.png');
    const r = await fetch(`${base}/refine`, { method: 'POST', headers, body: fd });
    assert.strictEqual(r.status, 200, await r.clone().text());
    const { promptId } = await r.json();
    let job;
    for (let i = 0; i < 300; i++) {
      job = (await (await fetch(`${base}/jobs`, { headers })).json()).find(j => j.promptId === promptId);
      if (job && job.status === 'done') break;
      await new Promise(res => setTimeout(res, 50));
    }
    assert.strictEqual(job.status, 'done');
    assert.strictEqual(job.kind, 'model');
    assert.deepStrictEqual(job.images, [{ filename: 'm1-2.png', subfolder: '', kompanion: 1 }]);
    assert.deepStrictEqual(job.files, [{ name: 'm1-1.glb', mime: 'model/gltf-binary', kompanion: 0 }]);
  } finally {
    srv.close();
    stub.close();
  }
});
