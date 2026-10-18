// STU-D1: delete a job with Undo, Clear failed, and delete a selection; phone-width screenshots.
// Run: test/e2e/run.sh delete
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const deletes = [];
(async () => {
  const stub = http.createServer((req, res) => {
    req.resume();
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/service/workflows') return res.end('[]');
      if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
      if (req.url.startsWith('/api/studio/service/mine')) return res.end('[]');
      if (req.method === 'DELETE') { deletes.push(req.url); res.statusCode = 204; return res.end(); }
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stud1e2e-'));
  process.env.DATA_DIR = dir;
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'stud1gen-'));
  process.env.GENERATED_DIR = gen;
  fs.mkdirSync(path.join(gen, 'images'));
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89v9/PQAJYwPRUGkTqQAAAABJRU5ErkJggg==', 'base64');
  for (const n of ['d1', 'd2']) fs.writeFileSync(path.join(gen, 'images', `${n}.png`), pixel);
  const u = 'a_b.c';
  const job = (id, status, created, prompt) => ({ promptId: id, kind: 'image', user: u, preset: 'oc', prompt, created, status, finished: true, error: status === 'error' ? 'ComfyUI stopped answering' : undefined, images: status === 'done' ? [{ filename: `${id}.png`, subfolder: '' }] : [] });
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify([
    job('d1', 'done', Date.now() - 50000, 'a knight in silver armour'), job('d2', 'done', Date.now() - 40000, 'a fox with a green scarf'),
    job('f1', 'error', Date.now() - 30000, 'failed one'), job('f2', 'error', Date.now() - 20000, 'failed two')
  ]));
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  const shots = process.env.SHOTS || '/tmp';
  try {
    for (const scheme of ['dark', 'light']) {
      const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width: 390, height: 844 }, colorScheme: scheme });
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(url);
      await page.waitForSelector('.job-card[data-prompt-id="d1"] [data-act="delete"]', { timeout: 8000 });
      await page.locator('[data-act="pick"][data-id="d1"]').click();
      await page.locator('.jobs-head').scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/ks-delete-${scheme}.png` });
      await page.locator('[data-act="pick-clear"]').click();
      if (scheme === 'light') break;
      const visible = () => page.locator('.job-card:not([hidden])').count();
      assert.strictEqual(await visible(), 4);
      // Clear failed hides both failed jobs; Undo brings them back.
      assert.strictEqual(await page.locator('[data-act="clear-failed"]').textContent(), 'Clear failed (2)');
      await page.click('[data-act="clear-failed"]');
      assert.strictEqual(await visible(), 2);
      await page.click('.toast-stack .toast button');
      assert.strictEqual(await visible(), 4);
      // Delete one: gone for real after 10 s.
      await page.click('[data-act="delete"][data-id="d2"]');
      assert.strictEqual(await visible(), 3);
      await page.waitForSelector('.toast-stack .toast[role="status"]', { state: 'detached', timeout: 12000 });
      await page.waitForFunction(() => !document.querySelector('[data-prompt-id="d2"]'), null, { timeout: 4000 });
      assert.ok(!fs.existsSync(path.join(gen, 'images', 'd2.png')), 'd2.png still on disk');
      // Pick both failed jobs and delete them from the bar.
      await page.click('[data-act="pick"][data-id="f1"]');
      await page.click('[data-act="pick"][data-id="f2"]');
      assert.strictEqual(await page.locator('[data-act="delete-picked"]').textContent(), 'Delete 2');
      await page.click('[data-act="delete-picked"]');
      await page.waitForSelector('.toast-stack .toast[role="status"]', { state: 'detached', timeout: 12000 });
      await page.waitForFunction(() => document.querySelectorAll('.job-card').length === 1, null, { timeout: 4000 });
      await new Promise(r => setTimeout(r, 1500));
      const saved = JSON.parse(fs.readFileSync(path.join(dir, 'jobs.json'), 'utf8')).map(j => j.promptId);
      assert.deepStrictEqual(saved, ['d1']);
      await page.close();
    }
    assert.deepStrictEqual(errors, []);
    console.log('delete e2e: ok');
    setTimeout(() => process.exit(0), 100);
  } finally {
    await browser.close();
    srv.close();
    stub.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
