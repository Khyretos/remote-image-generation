// STU-R2: POST /api/refine sends a library picture (or an upload), the painted mask and the step's
// settings to Kompanion's refine-* type; /api/generate passes the OC sheet's face prompt and background.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('refine a library picture, an upload, and the OC sheet extras', async () => {
  const makes = [];
  const stub = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'POST' && req.url === '/api/studio/service/make') {
        makes.push(Buffer.concat(chunks).toString('latin1'));
        res.statusCode = 202;
        return res.end(JSON.stringify({ ids: [`r${makes.length}`], faceTags: '' }));
      }
      if (req.url === '/api/studio/service/runs/k1/files/0') {
        res.setHeader('Content-Type', 'image/png');
        return res.end('PNG-OF-K1');
      }
      if (req.url.startsWith('/api/studio/service/runs/')) return res.end('{"state":"running","outputs":[]}');
      if (req.url === '/api/studio/service/mine') return res.end('[]');
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stur2-'));
  const u = 'me_example.com';
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify([
    { promptId: 'sheet1', kind: 'image', user: u, email: 'me@example.com', preset: 'oc', prompt: 'android gentleman', created: 1000, status: 'done', finished: true, imported: true, kompanionId: 'k1', images: [{ filename: 'k1-1.png', subfolder: '', kompanion: 0 }] },
    { promptId: 'other', kind: 'image', user: 'someone_example.com', preset: 'oc', prompt: 'x', created: 1000, status: 'done', finished: true, imported: true, kompanionId: 'k2', images: [{ filename: 'k2-1.png', subfolder: '', kompanion: 0 }] }
  ]));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = dir;
  const { app, loadJobs } = require('../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const headers = { 'X-Forwarded-Email': 'me@example.com' };
  const post = (url, fields, files = {}) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    for (const [k, v] of Object.entries(files)) fd.append(k, new Blob([v], { type: 'image/png' }), `${k}.png`);
    return fetch(`${base}${url}`, { method: 'POST', headers, body: fd });
  };
  try {
    // Repaint a library picture: its bytes come from Kompanion, the mask goes along, strength in params.
    let r = await post('/refine', { action: 'repaint', sourceJob: 'sheet1', sourceFile: 'k1-1.png', prompt: 'closed dragon helmet', strength: '0.8', seed: '7' }, { mask: 'MASK-BYTES' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    const job = await r.json();
    let m = makes.at(-1);
    assert.match(m, /name="type"\r\n\r\nrefine-repaint\r\n/);
    assert.match(m, /name="prompt"\r\n\r\nclosed dragon helmet\r\n/);
    assert.match(m, /name="params"\r\n\r\n\{"strength":0\.8\}\r\n/);
    assert.match(m, /name="source"; filename="k1-1\.png"\r\nContent-Type: image\/png\r\n\r\nPNG-OF-K1\r\n/);
    assert.match(m, /name="mask"; filename="mask\.png"\r\nContent-Type: image\/png\r\n\r\nMASK-BYTES\r\n/);
    assert.match(m, /name="seed"\r\n\r\n7\r\n/);
    const jobs = await (await fetch(`${base}/jobs`, { headers })).json();
    const made = jobs.find(j => j.promptId === job.promptId);
    assert.strictEqual(made.preset, 'refine:repaint');
    assert.strictEqual(made.refineOf, 'sheet1');
    // An uploaded picture for 4K: default prompt, no rating, no mask.
    r = await post('/refine', { action: '4k', size: '4096' }, { source: 'UPLOADED' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    m = makes.at(-1);
    assert.match(m, /name="type"\r\n\r\nrefine-4k\r\n/);
    assert.match(m, /name="prompt"\r\n\r\nsame picture\r\n/);
    assert.match(m, /name="params"\r\n\r\n\{"size":4096\}\r\n/);
    assert.ok(!/name="rating"/.test(m) && !/name="mask"/.test(m), 'no rating or mask for 4K');
    // Refused: someone else's picture, no picture, a mask on Recolour, a bad number.
    const n = makes.length;
    assert.strictEqual((await post('/refine', { action: 'chibi', sourceJob: 'other', sourceFile: 'k2-1.png' })).status, 404);
    r = await post('/refine', { action: 'chibi' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).error, 'Pick a picture to refine.');
    r = await post('/refine', { action: 'change', prompt: 'red' }, { source: 'S', mask: 'M' });
    assert.strictEqual((await r.json()).error, 'Only Repaint takes a painted area.');
    r = await post('/refine', { action: 'change', prompt: 'red', strength: '3' }, { source: 'S' });
    assert.strictEqual((await r.json()).error, 'strength must be between 0.2 and 1.');
    assert.strictEqual(makes.length, n, 'nothing refused reached Kompanion');
    // The OC sheet passes its face prompt and background; other types do not.
    r = await post('/generate', { preset: 'oc', prompt: 'android gentleman', facePrompt: '1boy, moustache', background: 'starry' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    assert.match(makes.at(-1), /name="params"\r\n\r\n\{"face_prompt":"1boy, moustache","background":"starry"\}\r\n/);
    r = await post('/generate', { preset: 'oc', prompt: 'x', background: 'beach' });
    assert.match(makes.at(-1), /"background":"white"/);
    r = await post('/generate', { preset: 'k:icon', prompt: 'a cork', size: 'square', facePrompt: 'ignored' });
    assert.ok(!/name="params"/.test(makes.at(-1)), 'no params for other types');
  } finally {
    srv.close();
    stub.close();
  }
});
