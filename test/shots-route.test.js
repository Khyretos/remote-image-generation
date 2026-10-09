// STU-C2: Headshot and Cowboy shot on an OC sheet send the sheet picture to Kompanion's oc-shots with the
// sheet's prompt, seed, rating, face prompt and background; a new sheet keeps those on its job.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('shots of a sheet reuse its prompt, seed and extras', async () => {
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
      if (/^\/api\/studio\/service\/runs\/k[134]\/files\/0$/.test(req.url)) {
        res.setHeader('Content-Type', 'image/png');
        return res.end('PNG-OF-K1');
      }
      if (req.url.startsWith('/api/studio/service/runs/')) return res.end('{"state":"running","outputs":[]}');
      // no /mine: the library sync keeps the jobs (an empty list would drop the fixtures)
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stuc2-'));
  const u = 'me_example.com';
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify([
    { promptId: 'sheet1', kind: 'image', user: u, email: 'me@example.com', preset: 'k:oc-sheet', prompt: 'android gentleman', seed: 300, rating: 'sensitive', params: { face_prompt: '1boy, moustache', background: 'starry' }, created: 1000, status: 'done', finished: true, imported: true, kompanionId: 'k1', images: [{ filename: 'k1-1.png', subfolder: '', kompanion: 0 }] },
    { promptId: 'old', kind: 'image', user: u, email: 'me@example.com', preset: 'oc', prompt: 'knight', seed: 5, created: 900, status: 'done', finished: true, imported: true, kompanionId: 'k3', images: [{ filename: 'k3-1.png', subfolder: '', kompanion: 0 }] },
    { promptId: 'icon1', kind: 'image', user: u, email: 'me@example.com', preset: 'k:icon', prompt: 'a cork', seed: 9, created: 800, status: 'done', finished: true, imported: true, kompanionId: 'k4', images: [{ filename: 'k4-1.png', subfolder: '', kompanion: 0 }] },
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
  const field = (m, name) => (m.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`)) || [])[1];
  try {
    // Headshot of a new sheet: everything from the sheet, size tall.
    let r = await post('/refine', { action: 'headshot', sourceJob: 'sheet1', sourceFile: 'k1-1.png' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    const job = await r.json();
    let m = makes.at(-1);
    assert.strictEqual(field(m, 'type'), 'oc-shots');
    assert.strictEqual(field(m, 'prompt'), 'android gentleman');
    assert.strictEqual(field(m, 'size'), 'tall');
    assert.strictEqual(field(m, 'seed'), '300');
    assert.strictEqual(field(m, 'rating'), 'sensitive');
    assert.strictEqual(field(m, 'params'), '{"shot":"headshot","face_prompt":"1boy, moustache","background":"starry"}');
    assert.match(m, /name="source"; filename="k1-1\.png"\r\nContent-Type: image\/png\r\n\r\nPNG-OF-K1\r\n/);
    const jobs = await (await fetch(`${base}/jobs`, { headers })).json();
    const made = jobs.find(j => j.promptId === job.promptId);
    assert.strictEqual(made.preset, 'refine:headshot');
    assert.strictEqual(made.refineOf, 'sheet1');
    assert.strictEqual(made.seed, 300);
    // Cowboy shot of an old sheet (no extras kept): square, general, empty face prompt, white.
    r = await post('/refine', { action: 'cowboy', sourceJob: 'old', sourceFile: 'k3-1.png' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    m = makes.at(-1);
    assert.strictEqual(field(m, 'size'), 'square');
    assert.strictEqual(field(m, 'seed'), '5');
    assert.strictEqual(field(m, 'rating'), 'general');
    assert.strictEqual(field(m, 'params'), '{"shot":"cowboy","face_prompt":"","background":"white"}');
    // A picture that is no sheet gives no prompt: refused.
    const n = makes.length;
    r = await post('/refine', { action: 'headshot', sourceJob: 'icon1', sourceFile: 'k4-1.png' });
    assert.strictEqual(r.status, 400);
    assert.strictEqual((await r.json()).error, 'Say who is on the sheet.');
    assert.strictEqual(makes.length, n, 'nothing refused reached Kompanion');
    // A new OC sheet keeps its rating and extras on the job, for its shots later.
    r = await post('/generate', { preset: 'k:oc-sheet', prompt: 'teal knight', size: 'wide', rating: 'general', seed: '304', facePrompt: 'green eyes', background: 'white' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    const sheetId = (await r.json()).promptId;
    const all = await (await fetch(`${base}/jobs`, { headers })).json();
    const s = all.find(j => j.promptId === sheetId);
    assert.strictEqual(s.rating, 'general');
    assert.deepStrictEqual(s.params, { face_prompt: 'green eyes', background: 'white' });
  } finally {
    srv.close();
    stub.close();
  }
});
