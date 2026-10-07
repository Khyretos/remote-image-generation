// KS-04: Kompanion's licence warnings in the browser (stub Kompanion, real server.js, Playwright).
// Run: test/e2e/run.sh warnings (needs the kreative-studio:local image's node_modules and Playwright).
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const rows = [
  { name: 'scene', studio: { label: 'Scene', hint: 'A place', sizes: ['wide'], order: 2 }, params: [], face: false, problems: [] },
  { name: 'sprite', studio: { label: 'Sprite', hint: 'One object', sizes: ['square'], order: 3 }, params: [], face: false, problems: ['a.safetensors: X licence: check it'] },
  { name: 'oc-sheet', studio: { label: 'OC sheet', sizes: ['wide'], order: 6 }, params: [], face: true, problems: ['nova.safetensors: Fair AI: unknown licence'] },
  { name: 'video', studio: { label: 'Video', sizes: ['wide'], order: 9 }, params: [], problems: ['wan.safetensors: Y: check it'] }
];

(async () => {
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
    if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
    if (req.url.startsWith('/api/studio/service/mine')) return res.end(JSON.stringify({ runs: [], names: {} }));
    res.statusCode = 404;
    res.end('{}');
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'ks04e2e-'));
  const { app } = require('../../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    const warn = page.locator('#licence-warning');
    // The OC sheet preset is chosen at the start and its model is warned about.
    await page.waitForFunction(() => document.getElementById('licence-warning') && !document.getElementById('licence-warning').hidden, null, { timeout: 5000 });
    assert.strictEqual(await warn.textContent(), 'Licence warning: nova.safetensors: Fair AI: unknown licence');
    // VN portrait has no warning.
    await page.click('.preset-btn[data-preset="portrait"]');
    assert.strictEqual(await warn.isHidden(), true);
    // Kompanion's Sprite type has one, Scene not.
    await page.click('.preset-btn[data-preset="k:sprite"]');
    assert.strictEqual(await warn.textContent(), 'Licence warning: a.safetensors: X licence: check it');
    await page.click('.preset-btn[data-preset="k:scene"]');
    assert.strictEqual(await warn.isHidden(), true);
    // Video's warning sits in the video panel; the Generate button stays enabled (warn, never block).
    assert.strictEqual(await page.locator('#licence-warning-video').textContent(), 'Licence warning: wan.safetensors: Y: check it');
    assert.strictEqual(await page.locator('#generate-btn').isDisabled(), false);
    assert.deepStrictEqual(errors, []);
    if (process.env.SHOT) { process.env.URL = `http://127.0.0.1:${srv.address().port}/`; await page.click('.preset-btn[data-preset="oc"]'); await require(process.env.SHOT)(); }
    console.log('e2e warnings: ok');
  } catch (e) {
    console.log('e2e warnings: FAILED ' + e.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.close();
    stub.close();
    process.exit(process.exitCode || 0); // server.js keeps timers and SSE open
  }
})();
