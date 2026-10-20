// 3D-01: the "3D model" refine step in the browser: no amount, the run is sent as model3d, and the finished card shows the
// preview picture and a GLB download (stub Kompanion, real server.js, Playwright). Run: test/e2e/run.sh model3d
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');

(async () => {
  const makes = [];
  let polls = 0;
  const stub = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/service/workflows') return res.end('[]');
      if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
      if (req.url.startsWith('/api/studio/service/mine')) return res.end(JSON.stringify({ runs: [], names: {} }));
      if (req.method === 'POST' && req.url === '/api/studio/service/make') {
        makes.push(Buffer.concat(chunks).toString('latin1'));
        res.statusCode = 202;
        return res.end(JSON.stringify({ ids: ['m1'], faceTags: '' }));
      }
      if (req.url === '/api/studio/service/runs/m1/files/0') { res.setHeader('Content-Type', 'model/gltf-binary'); return res.end('glTF-BYTES'); }
      if (req.url === '/api/studio/service/runs/m1/files/1') { res.setHeader('Content-Type', 'image/png'); return res.end(PNG); }
      if (req.url.startsWith('/api/studio/service/runs/m1')) {
        polls++;
        return res.end(JSON.stringify(polls < 2 ? { state: 'running', outputs: [] } : { state: 'done', outputs: ['/g/m1-1.glb', '/g/m1-2.png'] }));
      }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), '3d01e2e-'));
  process.env.DATA_DIR = dir;
  const pic = path.join(dir, 'front.png');
  fs.writeFileSync(pic, PNG);
  const { app } = require('../../server');
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const browser = await chromium.launch();
  const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width: 1300, height: 900 } });
  const errors = [];
  page.on('pageerror', e => errors.push(e.message));
  try {
    await page.goto(`http://127.0.0.1:${srv.address().port}/`);
    await page.click('.tab-btn[data-tab="refine"]');
    await page.setInputFiles('#refine-upload', pic);
    await page.click('.step-btn[data-step="model3d"]');
    assert.strictEqual(await page.locator('#refine-hint').textContent(), 'A 3D model (.glb) of the character, coloured from the picture, for Blender and the 3D viewer. Works best on one full-body front view.');
    assert.strictEqual(await page.locator('#refine-amount-group').isHidden(), true, 'no amount for a 3D model');
    assert.strictEqual(await page.locator('#refine-prompt-group').isHidden(), true);
    assert.strictEqual(await page.locator('#refine-rating-group').isHidden(), true);
    await page.click('#generate-btn-refine');
    await page.waitForFunction(() => document.querySelector('.job-card[data-kind="model"] a[title="Download the 3D model"]'), null, { timeout: 15000 });
    const m = makes.at(-1);
    assert.match(m, /name="type"\r\n\r\nimage-to-3d\r\n/);
    assert.ok(!/name="params"/.test(m) || /name="params"\r\n\r\n\{\}\r\n/.test(m), 'no params for a 3D model');
    const card = page.locator('.job-card[data-kind="model"]').first();
    assert.strictEqual(await card.locator('.job-header').textContent().then(t => t.includes('3D model')), true, 'labelled 3D model');
    assert.strictEqual(await card.locator('img').count(), 1, 'the preview is the picture');
    assert.match(await card.locator('a[title="Download the 3D model"]').getAttribute('href'), /^\/api\/audio-file\?id=.+&name=m1-1\.glb&download=1$/);
    const dl = await page.request.get(new URL(await card.locator('a[title="Download the 3D model"]').getAttribute('href'), page.url()).href);
    assert.strictEqual(await dl.text(), 'glTF-BYTES');
    // Switching back to a step with an amount shows it again.
    await page.click('.step-btn[data-step="4k"]');
    assert.strictEqual(await page.locator('#refine-amount-group').isHidden(), false);
    assert.deepStrictEqual(errors, []);
    if (process.env.OUT) {
      await page.click('.step-btn[data-step="model3d"]');
      for (const scheme of ['light', 'dark']) {
        await page.emulateMedia({ colorScheme: scheme });
        await page.screenshot({ path: `/out/model3d-${scheme}-1300.png`, fullPage: false });
        await page.setViewportSize({ width: 390, height: 844 });
        await page.screenshot({ path: `/out/model3d-${scheme}-390.png`, fullPage: true });
        await page.setViewportSize({ width: 1300, height: 900 });
      }
    }
    console.log('e2e model3d: ok');
  } catch (e) {
    console.log('e2e model3d: FAILED ' + e.message);
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.close();
    stub.close();
    // follow() keeps polling Kompanion; end the process so a failure cannot hang the check.
    process.exit(process.exitCode || 0);
  }
})();
