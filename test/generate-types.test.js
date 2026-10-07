// KS-02: Kompanion's types, sizes, "Make 4" and face tags through server.js (stub Kompanion; written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const rows = [
  { name: 'scene', studio: { label: 'Scene', hint: 'A place', sizes: ['wide', 'square'], order: 2 }, params: [{ name: 'prompt' }], face: false },
  { name: 'vn-portrait', studio: { label: 'VN portrait', sizes: ['tall'], order: 8 }, params: [{ name: 'rating' }], face: true }
];
const makes = [];

function field(body, name) {
  const m = body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`));
  return m ? m[1] : undefined;
}

test('types, sizes, Make 4 and face tags via Kompanion', async () => {
  const stub = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('latin1');
    req.on('data', c => { body += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
      if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
      if (req.url === '/api/studio/service/make') {
        makes.push(body);
        const n = Number(field(body, 'count') || 1);
        res.statusCode = 202;
        return res.end(JSON.stringify({ ids: Array.from({ length: n }, (_, i) => `r${makes.length}-${i}`), faceTags: body.includes('name="face"') ? '1woman, black hair' : '' }));
      }
      if (req.url.startsWith('/api/studio/service/runs/')) return res.end(JSON.stringify({ state: 'done', outputs: [] }));
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ks02-'));
  const { app } = require('../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const base = `http://127.0.0.1:${srv.address().port}/api`;
  const headers = { 'X-Forwarded-Email': 'me@example.com' };
  try {
    const t = await (await fetch(`${base}/types`, { headers })).json();
    assert.deepStrictEqual(t.enabled, true);
    assert.deepStrictEqual(t.types.map(x => x.id), ['scene']);

    let fd = new FormData();
    fd.append('preset', 'k:scene');
    fd.append('prompt', 'a forest');
    fd.append('size', 'square');
    fd.append('count', '4');
    let r = await fetch(`${base}/generate`, { method: 'POST', headers, body: fd });
    let j = await r.json();
    assert.strictEqual(r.status, 200, JSON.stringify(j));
    assert.strictEqual(j.promptIds.length, 4);
    assert.strictEqual(j.promptId, j.promptIds[0]);
    assert.strictEqual(field(makes[0], 'type'), 'scene');
    assert.strictEqual(field(makes[0], 'size'), 'square');
    assert.strictEqual(field(makes[0], 'count'), '4');
    assert.strictEqual(field(makes[0], 'prompt'), 'a forest');
    assert.strictEqual(field(makes[0], 'rating'), undefined, 'a type without rating gets none');

    fd = new FormData();
    fd.append('preset', 'portrait');
    fd.append('prompt', 'a knight');
    fd.append('rating', 'sensitive');
    fd.append('face', new Blob([Buffer.from('fakejpeg')], { type: 'image/jpeg' }), 'me.jpg');
    r = await fetch(`${base}/generate`, { method: 'POST', headers, body: fd });
    j = await r.json();
    assert.strictEqual(r.status, 200, JSON.stringify(j));
    assert.strictEqual(j.promptIds.length, 1);
    assert.strictEqual(j.faceTags, '1woman, black hair', 'face tags come from Kompanion');
    assert.strictEqual(field(makes[1], 'type'), 'vn-portrait');
    assert.strictEqual(field(makes[1], 'size'), 'tall');
    assert.strictEqual(field(makes[1], 'prompt'), 'a knight', 'Kompanion puts the face tags in front, not Kreative Studio');
    assert.strictEqual(field(makes[1], 'rating'), 'sensitive');
    assert.strictEqual(field(makes[1], 'count'), undefined);

    const jobs = await (await fetch(`${base}/jobs`, { headers })).json();
    const list = Array.isArray(jobs) ? jobs : jobs.jobs;
    assert.strictEqual(list.filter(x => x.preset === 'k:scene').length, 4);
  } finally {
    srv.close();
    stub.close();
  }
});
