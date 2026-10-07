// KS-05: the simple path (type, prompt, size, Generate) up front; the rest under a closed "Advanced".
// Run: test/e2e/run.sh simple
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const rows = [
  { name: 'character', studio: { label: 'Character', hint: 'Full body, clean background', sizes: ['tall', 'square'], order: 1 }, params: [{ name: 'rating' }], face: true, problems: [] },
  { name: 'landscape', studio: { label: 'Landscape', hint: 'Wide place, no people', sizes: ['wide', 'square', 'tall'], order: 3 }, params: [], face: false, problems: [] }
];
const makes = [];
const field = (body, name) => { const m = body.match(new RegExp(`name="${name}"\\r\\n\\r\\n([^\\r]*)`)); return m ? m[1] : undefined; };

(async () => {
  const stub = http.createServer((req, res) => {
    let body = '';
    req.setEncoding('latin1');
    req.on('data', c => { body += c; });
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
      if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
      if (req.url.startsWith('/api/studio/service/mine')) return res.end(JSON.stringify({ runs: [], names: {} }));
      if (req.url === '/api/studio/service/make') {
        makes.push(body);
        const n = Number(field(body, 'count') || 1);
        res.statusCode = 202;
        return res.end(JSON.stringify({ ids: Array.from({ length: n }, (_, i) => `r${makes.length}-${i}`), faceTags: '' }));
      }
      if (req.url.startsWith('/api/studio/service/runs/')) return res.end(JSON.stringify({ state: 'running', outputs: [] }));
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ks05e2e-'));
  const { app } = require('../../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  try {
    const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width: 1100, height: 900 } });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector('.preset-btn[data-preset="k:landscape"]', { timeout: 8000 });
    // Up front: type cards, prompt, size, Generate. Advanced starts closed and holds the rest.
    for (const sel of ['.preset-toggles', '#prompt-input', '#size-group', '#generate-btn']) assert.ok(await page.isVisible(sel), `${sel} visible`);
    assert.strictEqual(await page.locator('#advanced-details').getAttribute('open'), null);
    for (const sel of ['#face-group', '#rating-group', '#seed-input', '#make-four']) assert.strictEqual(await page.isVisible(sel), false, `${sel} hidden in Advanced`);
    assert.strictEqual(await page.locator('#advanced-details #face-group').count(), 1);
    assert.strictEqual(await page.locator('#advanced-details #rating-group').count(), 1);
    assert.strictEqual(await page.locator('#generate-4-btn').count(), 0);
    // Uniform type cards, the chosen one's hint under them.
    const heights = await page.locator('.preset-btn').evaluateAll(els => els.map(e => Math.round(e.getBoundingClientRect().height)));
    assert.strictEqual(new Set(heights).size, 1, `card heights ${heights}`);
    assert.strictEqual(await page.locator('#type-hint').textContent(), 'Front, side and back views of your hero');
    // A built-in preset shows its one fixed size.
    assert.deepStrictEqual(await page.locator('#size-toggles .size-btn').allTextContents(), ['Wide']);
    await page.click('.preset-btn[data-preset="portrait"]');
    assert.deepStrictEqual(await page.locator('#size-toggles .size-btn').allTextContents(), ['Tall']);
    // Simple path: Landscape, a prompt, Square, Generate.
    await page.click('.preset-btn[data-preset="k:landscape"]');
    assert.strictEqual(await page.locator('#type-hint').textContent(), 'Wide place, no people');
    await page.click('#size-toggles .size-btn[data-size="square"]');
    await page.fill('#prompt-input', 'misty mountains');
    await page.click('#generate-btn');
    await page.waitForFunction(() => true);
    for (let i = 0; i < 50 && makes.length < 1; i++) await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(makes.length, 1, 'one make');
    assert.strictEqual(field(makes[0], 'type'), 'landscape');
    assert.strictEqual(field(makes[0], 'size'), 'square');
    assert.strictEqual(field(makes[0], 'count'), undefined);
    // Advanced: seed and Make 4.
    await page.click('#advanced-details summary');
    assert.ok(await page.isVisible('#make-four'), 'Make 4 shows with Kompanion');
    await page.fill('#seed-input', '42');
    await page.check('#make-four');
    await page.click('#generate-btn');
    for (let i = 0; i < 50 && makes.length < 2; i++) await new Promise(r => setTimeout(r, 100));
    assert.strictEqual(makes.length, 2, 'second make');
    assert.strictEqual(field(makes[1], 'count'), '4');
    assert.strictEqual(field(makes[1], 'seed'), '42');
    // Phone width: nothing wider than the screen.
    const phone = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width: 390, height: 844 } });
    await phone.goto(url);
    await phone.waitForSelector('.preset-btn[data-preset="k:landscape"]');
    assert.ok(await phone.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), 'no sideways scroll at 390 px');
    if (process.env.SHOT) { process.env.URL = url; await require(process.env.SHOT)(); }
    assert.deepStrictEqual(errors, []);
    console.log('e2e simple: ok');
  } catch (e) {
    console.log('e2e simple: FAILED ' + e.message.split('\n')[0] + (errors.length ? ' / page errors: ' + errors.join(' / ') : ''));
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.close();
    stub.close();
    process.exit(process.exitCode || 0); // server.js keeps timers and SSE open
  }
})();
