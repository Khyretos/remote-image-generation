// KS-02: Kompanion's types in Kreative Studio (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { Kompanion, typeList } = require('../lib/kompanion');

const rows = [
  { name: 'scene', studio: { label: 'Scene', hint: 'A place', sizes: ['wide', 'square'], order: 2 }, params: [{ name: 'prompt' }], face: false },
  { name: 'character', studio: { label: 'Character', hint: 'One person', sizes: [], order: 1 }, params: [{ name: 'prompt' }, { name: 'rating' }], face: true },
  { name: 'vn-portrait', studio: { label: 'VN portrait', sizes: ['tall'], order: 8 }, params: [] },
  { name: 'video', studio: { label: 'Video', sizes: ['wide'], order: 6 }, params: [] },
  { name: 'z-image-turbo', studio: null, params: [] },
  { name: 'broken', error: 'bad toml', runnable: false }
];

test('typeList keeps the new studio types in order', () => {
  assert.deepStrictEqual(typeList(rows), [
    { id: 'character', label: 'Character', hint: 'One person', sizes: ['square'], face: true, rating: true },
    { id: 'scene', label: 'Scene', hint: 'A place', sizes: ['wide', 'square'], face: false, rating: false }
  ]);
});

test('types and make with a count against a stub Kompanion', async () => {
  const seen = [];
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, user: req.headers['x-studio-user'], body });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
      res.statusCode = 202;
      res.end(JSON.stringify({ ids: ['r1', 'r2', 'r3', 'r4'], faceTags: '1woman, black hair' }));
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const k = new Kompanion({ url: `http://127.0.0.1:${srv.address().port}`, token: 't' });
  try {
    const types = await k.types('a@b.c');
    assert.deepStrictEqual(types.map(t => t.id), ['character', 'scene']);
    const made = await k.make('a@b.c', { type: 'scene', prompt: 'a forest', size: 'square', count: 4 });
    assert.deepStrictEqual(made, { ids: ['r1', 'r2', 'r3', 'r4'], faceTags: '1woman, black hair' });
    assert.ok(seen[1].body.includes('name="count"\r\n\r\n4'), 'count is sent');
    assert.strictEqual(await k.makeImage('a@b.c', { type: 'scene', prompt: 'x', size: 'wide' }), 'r1');
    assert.ok(!seen[2].body.includes('name="count"'), 'no count when not given');
    assert.strictEqual(seen[0].user, 'a@b.c');
  } finally {
    srv.close();
  }
});
