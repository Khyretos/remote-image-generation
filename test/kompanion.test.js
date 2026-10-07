// KS-01: Kreative Studio's client for Kompanion's Studio service API (written before the module).
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const { Kompanion, presetType, sizeName, videoFrames, jobState } = require('../lib/kompanion');

test('presets map to Kompanion workflows', () => {
  assert.strictEqual(presetType('oc'), 'oc-sheet');
  assert.strictEqual(presetType('portrait'), 'vn-portrait');
  assert.strictEqual(presetType('scene'), 'vn-scene');
  assert.strictEqual(presetType('video'), 'video');
  assert.strictEqual(presetType('nope'), null);
});

test('sizes and frames', () => {
  assert.strictEqual(sizeName(1280, 704), 'wide');
  assert.strictEqual(sizeName(704, 1280), 'tall');
  assert.strictEqual(sizeName(960, 960), 'square');
  assert.strictEqual(videoFrames(3), 73);
  assert.strictEqual(videoFrames(1), 25);
  assert.strictEqual(videoFrames(5), 121);
  assert.strictEqual(videoFrames(2.5), 61);
  assert.strictEqual(videoFrames(1.1), 25);
});

test('run states map to job states', () => {
  assert.deepStrictEqual(jobState({ state: 'running' }), { status: 'running', finished: false });
  assert.deepStrictEqual(jobState({ state: 'done' }), { status: 'done', finished: true });
  assert.deepStrictEqual(jobState({ state: 'failed', error: 'boom' }), { status: 'error', finished: true, error: 'boom' });
});

test('disabled without url or token', () => {
  assert.strictEqual(new Kompanion({ url: '', token: 'x' }).enabled, false);
  assert.strictEqual(new Kompanion({ url: 'http://k', token: '' }).enabled, false);
  assert.strictEqual(new Kompanion({ url: 'http://k/', token: 'x' }).enabled, true);
});

test('make, follow and file against a stub Kompanion', async () => {
  const seen = [];
  let polls = 0;
  const srv = http.createServer((req, res) => {
    let body = '';
    req.on('data', c => { body += c; });
    req.on('end', () => {
      seen.push({ method: req.method, url: req.url, auth: req.headers.authorization, user: req.headers['x-studio-user'], type: req.headers['content-type'] || '', body });
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/service/make' || req.url === '/api/studio/service/audio') return res.end(JSON.stringify({ ids: ['r1'] }));
      if (req.url === '/api/studio/service/runs/r1') {
        polls++;
        return res.end(JSON.stringify(polls < 2 ? { id: 'r1', state: 'running', outputs: [] } : { id: 'r1', state: 'done', outputs: ['/out/users/u/a.png'] }));
      }
      if (req.url === '/api/studio/service/runs/r1/files/0') { res.setHeader('Content-Type', 'image/png'); return res.end('PNG'); }
      if (req.url === '/api/studio/service/runs/bad') { res.statusCode = 403; return res.end(JSON.stringify({ error: 'no adult' })); }
      res.statusCode = 404; res.end('{}');
    });
  });
  await new Promise(r => srv.listen(0, '127.0.0.1', r));
  const k = new Kompanion({ url: `http://127.0.0.1:${srv.address().port}/`, token: 'tok', pollMs: 20 });
  try {
    const id = await k.makeImage('ana@example.com', { type: 'vn-portrait', prompt: 'a knight', size: 'tall', rating: 'general', seed: 7, face: { buffer: Buffer.from('x'), mime: 'image/png', name: 'f.png' }, faceWeight: 0.8 });
    assert.strictEqual(id, 'r1');
    const mk = seen[0];
    assert.strictEqual(mk.method, 'POST');
    assert.strictEqual(mk.auth, 'Bearer tok');
    assert.strictEqual(mk.user, 'ana@example.com');
    assert.ok(mk.type.startsWith('multipart/form-data'));
    for (const part of ['name="type"', 'vn-portrait', 'name="prompt"', 'a knight', 'name="size"', 'name="seed"', 'name="rating"', 'name="face"', 'name="face_weight"', '0.8']) assert.ok(mk.body.includes(part), part);

    assert.strictEqual(await k.makeAudio('ana@example.com', { kind: 'music', prompt: 'calm', lyrics: '[Instrumental]', seconds: 30 }), 'r1');
    assert.deepStrictEqual(JSON.parse(seen[1].body), { kind: 'music', prompt: 'calm', lyrics: '[Instrumental]', seconds: 30 });
    assert.ok(seen[1].type.startsWith('application/json'));

    const job = { status: 'queued' };
    const changes = [];
    await k.follow('ana@example.com', 'r1', job, j => changes.push(j.status));
    assert.strictEqual(job.status, 'done');
    assert.strictEqual(job.finished, true);
    assert.deepStrictEqual(job.outputs, ['/out/users/u/a.png']);
    assert.deepStrictEqual(changes, ['running', 'done']);

    const f = await k.file('ana@example.com', 'r1', 0);
    assert.strictEqual(f.headers.get('content-type'), 'image/png');
    assert.strictEqual(await f.text(), 'PNG');

    await assert.rejects(k.run('ana@example.com', 'bad'), /no adult/);
  } finally {
    srv.close();
  }
});
