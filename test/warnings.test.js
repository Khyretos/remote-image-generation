// KS-04: Kompanion's licence warnings (LIC-01: warn, never block) show in Kreative Studio (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { typeList, presetWarnings } = require('../lib/kompanion');

const rows = [
  { name: 'scene', studio: { label: 'Scene', hint: 'A place', sizes: ['wide'], order: 2 }, params: [], face: false, problems: [] },
  { name: 'sprite', studio: { label: 'Sprite', hint: 'One object', sizes: ['square'], order: 3 }, params: [], face: false, problems: ['a.safetensors: X licence: check it', 'b.safetensors: Y: check it'] },
  { name: 'oc-sheet', studio: { label: 'OC sheet', sizes: ['wide'], order: 6 }, params: [], face: true, problems: ['nova.safetensors: Fair AI: unknown licence'] },
  { name: 'vn-scene', studio: { label: 'VN scene', sizes: ['wide'], order: 8 }, params: [], problems: [] },
  { name: 'video', studio: { label: 'Video', sizes: ['wide'], order: 9 }, params: [] },
  { name: 'z-image-turbo', studio: null, params: [], problems: ['z: odd'] }
];

test('typeList adds a warning only to types with licence problems', () => {
  const types = typeList(rows);
  assert.deepStrictEqual(types.map(t => t.id), ['scene', 'sprite']);
  assert.strictEqual(types[0].warning, undefined);
  assert.strictEqual(types[1].warning, 'a.safetensors: X licence: check it; b.safetensors: Y: check it');
});

test('presetWarnings maps the built-in presets and video to their warnings', () => {
  assert.deepStrictEqual(presetWarnings(rows), { 'oc-sheet': 'nova.safetensors: Fair AI: unknown licence' });
  assert.deepStrictEqual(presetWarnings([]), {});
});

test('GET /api/types returns the types and the preset warnings', async () => {
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
    if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ks04-'));
  const { app } = require('../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  try {
    const r = await fetch(`http://127.0.0.1:${srv.address().port}/api/types`, { headers: { 'X-Forwarded-Email': 'a@b.c' } });
    const j = await r.json();
    assert.strictEqual(j.enabled, true);
    assert.deepStrictEqual(j.types.map(t => t.id), ['scene', 'sprite']);
    assert.strictEqual(j.types[1].warning, 'a.safetensors: X licence: check it; b.safetensors: Y: check it');
    assert.deepStrictEqual(j.warnings, { 'oc-sheet': 'nova.safetensors: Fair AI: unknown licence' });
  } finally {
    srv.close();
    stub.close();
  }
});
