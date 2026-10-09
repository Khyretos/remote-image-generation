// STU-C2: an OC sheet card has Headshot and Cowboy shot (no Animate), one click starts an oc-shots run with
// the sheet's prompt and seed, and the sheet's finished shots show small under it; phone-width screenshots.
// Run: test/e2e/run.sh shots (FIXTURES=<dir with sheet.png, headshot.png, cowboy.png> for real pictures)
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const makes = [];
(async () => {
  const stub = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', c => chunks.push(c));
    req.on('end', () => {
      res.setHeader('Content-Type', 'application/json');
      if (req.url === '/api/studio/service/workflows') return res.end('[]');
      if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
      if (req.method === 'POST' && req.url === '/api/studio/service/make') {
        makes.push(Buffer.concat(chunks).toString('latin1'));
        res.statusCode = 202;
        return res.end(JSON.stringify({ ids: [`r${makes.length}`], faceTags: '' }));
      }
      if (req.url.startsWith('/api/studio/service/runs/')) return res.end('{"state":"queued","outputs":[]}');
      res.statusCode = 404;
      res.end('{}');
    });
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'stuc2e2e-'));
  process.env.DATA_DIR = dir;
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'stuc2gen-'));
  process.env.GENERATED_DIR = gen;
  fs.mkdirSync(path.join(gen, 'images'));
  const pixel = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mN89v9/PQAJYwPRUGkTqQAAAABJRU5ErkJggg==', 'base64');
  const fx = process.env.FIXTURES;
  for (const [id, name] of [['s1', 'sheet'], ['h1', 'headshot'], ['c1', 'cowboy'], ['i1', 'headshot']]) {
    fs.writeFileSync(path.join(gen, 'images', `${id}.png`), fx ? fs.readFileSync(path.join(fx, `${name}.png`)) : pixel);
  }
  const u = 'a_b.c';
  const job = (id, preset, created, prompt, extra = {}) => ({ promptId: id, kind: 'image', user: u, email: 'a@b.c', preset, prompt, seed: 304, created, status: 'done', finished: true, images: [{ filename: `${id}.png`, subfolder: '' }], ...extra });
  const loq = '1boy, android gentleman, curled black handlebar moustache, black over-ear headphones, white suit, purple tie';
  fs.writeFileSync(path.join(dir, 'jobs.json'), JSON.stringify([
    job('s1', 'k:oc-sheet', Date.now() - 60000, loq, { rating: 'general', params: { face_prompt: '1boy, moustache', background: 'starry' } }),
    job('h1', 'refine:headshot', Date.now() - 40000, loq, { refineOf: 's1' }),
    job('c1', 'refine:cowboy', Date.now() - 30000, loq, { refineOf: 's1' }),
    job('i1', 'k:icon', Date.now() - 20000, 'a cork')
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
      const sheet = page.locator('.job-card[data-prompt-id="s1"]');
      await sheet.locator('[data-act="headshot"]').waitFor({ timeout: 8000 });
      assert.strictEqual(await sheet.locator('[data-act="cowboy"]').count(), 1);
      assert.strictEqual(await sheet.locator('[data-act="animate"]').count(), 0, 'no Animate on a sheet');
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="i1"] [data-act="animate"]').count(), 1, 'Animate stays on other pictures');
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="i1"] [data-act="headshot"]').count(), 0);
      assert.strictEqual(await sheet.locator('.sheet-shots .job-image-link').count(), 2, 'both shots under the sheet');
      await sheet.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${shots}/ks-shots-${scheme}.png` });
      if (scheme === 'dark') {
        const n = makes.length;
        const cards = await page.locator('.job-card').count();
        await sheet.locator('[data-act="cowboy"]').click();
        await page.waitForFunction(() => document.querySelector('.job-card[data-prompt-id="s1"] [data-act="cowboy"] span')?.textContent === 'Started', null, { timeout: 5000 });
        assert.strictEqual(makes.length, n + 1);
        const m = makes.at(-1);
        assert.match(m, /name="type"\r\n\r\noc-shots\r\n/);
        assert.match(m, /name="size"\r\n\r\nsquare\r\n/);
        assert.match(m, /name="seed"\r\n\r\n304\r\n/);
        assert.match(m, /name="params"\r\n\r\n\{"shot":"cowboy","face_prompt":"1boy, moustache","background":"starry"\}\r\n/);
        // the new run shows up as its own card
        await page.waitForFunction((c) => document.querySelectorAll('.job-card').length === c + 1, cards, { timeout: 5000 });
      }
      await page.close();
    }
    assert.deepStrictEqual(errors, []);
    console.log('shots e2e: ok');
    setTimeout(() => process.exit(0), 100);
  } finally {
    await browser.close();
    srv.close();
    stub.close();
  }
})().catch(e => { console.error(e); process.exit(1); });
