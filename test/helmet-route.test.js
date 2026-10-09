// STU-C3: "Has a helmet" on an OC sheet asks Kompanion for a pair (helmet on, face visible, one seed); a
// headshot or cowboy shot of either side is made for both sides, each from its own sheet, as a new pair.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

test('a helmet sheet and its shots come in pairs', async () => {
  const makes = [];
  const stub = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.method === 'POST' && req.url === '/api/studio/service/make') {
        const body = Buffer.concat(chunks).toString('latin1');
        makes.push(body);
        res.statusCode = 202;
        if (body.includes('helmet_desc') && !body.includes('"helmet":')) {
          return res.end(JSON.stringify({ ids: ['ron', 'roff'], faceTags: '', helmet: ['on', 'off'], pairs: ['p1', 'p1'] }));
        }
        return res.end(JSON.stringify({ ids: [`r${makes.length}`], faceTags: '' }));
      }
      const file = req.url.match(/^\/api\/studio\/service\/runs\/(k[56])\/files\/0$/);
      if (file) {
        res.setHeader('Content-Type', 'image/png');
        return res.end(`PNG-OF-${file[1]}`);
      }
      if (req.url.startsWith('/api/studio/service/runs/')) return res.end('{"state":"running","outputs":[]}');
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stuc3-'));
  const u = 'me_example.com';
  const sheet = (id, k, helmet) => ({ promptId: id, kind: 'image', user: u, email: 'me@example.com', preset: 'k:oc-sheet', prompt: 'teal knight', seed: 304, rating: 'general', params: { face_prompt: 'green eyes', background: 'white', helmet_desc: 'white helmet, teal visor' }, helmet, pair: 'p0', created: 1000, status: 'done', finished: true, imported: true, kompanionId: k, images: [{ filename: `${k}-1.png`, subfolder: '', kompanion: 0 }] });
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify([sheet('on1', 'k5', 'on'), sheet('off1', 'k6', 'off')]));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = dir;
  const { app, loadJobs } = require('../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const headers = { 'X-Forwarded-Email': 'me@example.com' };
  const post = (url, fields) => {
    const fd = new FormData();
    for (const [k, v] of Object.entries(fields)) fd.append(k, v);
    return fetch(`${base}${url}`, { method: 'POST', headers, body: fd });
  };
  const field = (m, name) => (m.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)\\r\\n`)) || [])[1];
  try {
    // A new sheet with a helmet: one request with helmet_desc, two jobs with the same seed.
    let r = await post('/generate', { preset: 'k:oc-sheet', prompt: 'teal knight', size: 'wide', rating: 'general', seed: '304', facePrompt: 'green eyes', background: 'white', helmet: 'white helmet, teal visor' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    assert.deepStrictEqual(JSON.parse(field(makes.at(-1), 'params')), { face_prompt: 'green eyes', background: 'white', helmet_desc: 'white helmet, teal visor' });
    const ids = (await r.json()).promptIds;
    let jobs = await (await fetch(`${base}/jobs`, { headers })).json();
    const made = ids.map(id => jobs.find(j => j.promptId === id));
    assert.deepStrictEqual(made.map(j => [j.helmet, j.pair, j.seed]), [['on', 'p1', 304], ['off', 'p1', 304]]);
    // Too long a helmet description is refused before Kompanion.
    const n = makes.length;
    r = await post('/generate', { preset: 'k:oc-sheet', prompt: 'x', size: 'wide', helmet: 'h'.repeat(301) });
    assert.strictEqual(r.status, 400);
    assert.strictEqual(makes.length, n);
    // A headshot of the helmet side: both sides, each from its own sheet, one new pair.
    r = await post('/refine', { action: 'headshot', sourceJob: 'on1', sourceFile: 'k5-1.png' });
    assert.strictEqual(r.status, 200, await r.clone().text());
    const shots = makes.slice(-2);
    const p = shots.map(m => JSON.parse(field(m, 'params')));
    assert.deepStrictEqual(p.map(x => [x.shot, x.helmet, x.helmet_desc]), [['headshot', 'on', 'white helmet, teal visor'], ['headshot', 'off', 'white helmet, teal visor']]);
    assert.ok(p[0].pair && p[0].pair === p[1].pair && p[0].pair !== 'p0');
    assert.match(shots[0], /PNG-OF-k5/);
    assert.match(shots[1], /PNG-OF-k6/);
    assert.deepStrictEqual(shots.map(m => field(m, 'seed')), ['304', '304']);
    const shotIds = (await r.json()).promptIds;
    jobs = await (await fetch(`${base}/jobs`, { headers })).json();
    assert.deepStrictEqual(shotIds.map(id => jobs.find(j => j.promptId === id)).map(j => [j.refineOf, j.helmet]), [['on1', 'on'], ['off1', 'off']]);
  } finally {
    srv.close();
    stub.close();
  }
});
