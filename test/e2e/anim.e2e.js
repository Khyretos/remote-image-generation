// STU-PE2: the Animation part of the Pose tab in the browser: example walk, timeline keys, scrubbing, adding and
// removing keys, eases, play, clip settings, exports (BVH, .glb, sprite strip, OpenPose frames), saved clips, phone
// width and contrast in both themes. With OUT set it also writes the screenshots for the look approval.
// Run: test/e2e/run.sh anim        OUT=/host/dir test/e2e/run.sh anim   (run.sh mounts $OUT at /out)
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const rows = [{ name: 'character', studio: { label: 'Character', hint: 'Full body', sizes: ['tall'], order: 1 }, params: [], face: true, problems: [] }];
const SHOTS = fs.existsSync('/out');
const { LOW_CONTRAST } = require('./contrast.js');

const failures = [];
async function section(name, fn) {
  try { await fn(); console.log(`anim ${name}: ok`); } catch (e) { failures.push(name); console.log(`anim ${name}: FAILED ${e.message.replace(/\s+/g, ' ').slice(0, 400)}`); }
}

(async () => {
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
    if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
    if (req.url.startsWith('/api/studio/service/mine')) return res.end('[]');
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.COMFY_URL = process.env.KOMPANION_URL;
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'anim-data-'));
  process.env.GENERATED_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'anim-gen-'));
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  const open = async (width, scheme = 'dark', height = 900) => {
    const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width, height }, colorScheme: scheme, acceptDownloads: true });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector('#prompt-input', { timeout: 8000 });
    await page.click('.tab-btn[data-tab="pose"]');
    await page.waitForSelector('#panel-pose.active #pose-anim', { timeout: 8000 });
    await page.waitForFunction(() => new Promise(r => { const y = scrollY; setTimeout(() => r(scrollY === y), 250); }));
    return page;
  };
  const clip = page => page.evaluate(() => KKAnimEditor.clip());
  const pose = page => page.evaluate(() => KKPoseEditor.stage.getPose());
  const setRange = (page, sel, v) => page.$eval(sel, (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);
  const download = async (page, sel) => {
    const [d] = await Promise.all([page.waitForEvent('download'), page.click(sel)]);
    const file = path.join(os.tmpdir(), `anim-${Date.now()}-${d.suggestedFilename()}`);
    await d.saveAs(file);
    return { name: d.suggestedFilename(), bytes: fs.readFileSync(file) };
  };
  const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) < eps, `${msg}: ${a} vs ${b}`);

  try {
    const page = await open(1300);
    await section('walk', async () => {
      await page.click('#anim-walk');
      assert.strictEqual(await page.locator('#anim-timeline .anim-key').count(), 4);
      const c = await clip(page);
      assert.deepStrictEqual(c.keys.map(k => k.t), [0, 0.25, 0.5, 0.75]);
      assert.strictEqual(await page.getAttribute('#anim-timeline .anim-key[data-t="0"]', 'aria-pressed'), 'true');
      assert.strictEqual((await pose(page)).joints.l_hip.bend, 25);
      assert.strictEqual(await page.$eval('#anim-ease', s => s.value), 'linear');
    });
    await section('scrub', async () => {
      await setRange(page, '#anim-time', 0.125);
      close(await page.evaluate(() => KKAnimEditor.time()), 0.125, 1e-9, 'time');
      close((await pose(page)).joints.l_hip.bend, 12.5, 0.01, 'sampled l_hip');
      assert.match(await page.textContent('#anim-time-val'), /0\.1[23] s/);
      assert.strictEqual(await page.locator('#anim-timeline .anim-key[aria-pressed="true"]').count(), 0, 'no key selected between keys');
      assert.strictEqual(await page.locator('#anim-remove').isDisabled(), true);
    });
    await section('add-remove', async () => {
      await page.evaluate(() => KKPoseEditor.stage.apply({ op: 'set_joint', joint: 'neck', twist: 30 }));
      await page.click('#anim-add');
      let c = await clip(page);
      assert.deepStrictEqual(c.keys.map(k => k.t), [0, 0.125, 0.25, 0.5, 0.75]);
      assert.strictEqual(c.keys[1].pose.joints.neck.twist, 30, 'the key takes the editor pose');
      assert.strictEqual(await page.getAttribute('#anim-timeline .anim-key[data-t="0.125"]', 'aria-pressed'), 'true');
      assert.match(await page.textContent('#anim-add'), /Update key/);
      await page.click('#anim-remove');
      c = await clip(page);
      assert.deepStrictEqual(c.keys.map(k => k.t), [0, 0.25, 0.5, 0.75]);
    });
    await section('ease', async () => {
      await page.click('#anim-timeline .anim-key[data-t="0.25"]');
      close(await page.evaluate(() => KKAnimEditor.time()), 0.25, 1e-9, 'clicking a key moves the time to it');
      await page.selectOption('#anim-ease', 'step');
      assert.strictEqual((await clip(page)).keys[1].ease, 'step');
    });
    await section('play', async () => {
      await setRange(page, '#anim-time', 0);
      await page.click('#anim-play');
      assert.match(await page.textContent('#anim-play'), /Pause/);
      await page.waitForTimeout(400);
      assert.ok(await page.evaluate(() => KKAnimEditor.playing()), 'playing');
      const t1 = await page.evaluate(() => KKAnimEditor.time());
      assert.ok(t1 > 0.1, `time moves while playing: ${t1}`);
      await page.click('#anim-play');
      assert.match(await page.textContent('#anim-play'), /Play/);
      const t2 = await page.evaluate(() => KKAnimEditor.time());
      await page.waitForTimeout(250);
      assert.strictEqual(await page.evaluate(() => KKAnimEditor.time()), t2, 'paused');
    });
    await section('export', async () => {
      let f = await download(page, '#anim-dl-bvh');
      assert.match(f.name, /\.bvh$/);
      assert.match(f.bytes.toString(), /^HIERARCHY/);
      f = await download(page, '#anim-dl-glb');
      assert.match(f.name, /\.glb$/);
      assert.strictEqual(f.bytes.readUInt32LE(0), 0x46546c67);
      f = await download(page, '#anim-dl-strip');
      assert.match(f.name, /\.png$/);
      assert.ok(f.bytes.readUInt32BE(16) > f.bytes.readUInt32BE(20), 'a strip is wider than tall');
      if (SHOTS) fs.writeFileSync('/out/anim-walk-strip.png', f.bytes);
      f = await download(page, '#anim-dl-frames');
      assert.match(f.name, /\.json$/);
      assert.strictEqual(JSON.parse(f.bytes.toString()).frames.length, 24);
    });
    await section('settings', async () => {
      await page.selectOption('#anim-fps', '12');
      await page.fill('#anim-length', '2');
      await page.press('#anim-length', 'Enter');
      await page.uncheck('#anim-loop');
      const c = await clip(page);
      assert.strictEqual(c.fps, 12);
      assert.strictEqual(c.length, 2);
      assert.strictEqual(c.loop, false);
      assert.strictEqual(c.keys.length, 4, 'keys stay inside a longer clip');
      assert.strictEqual(await page.$eval('#anim-time', el => +el.max), 2, 'the time slider follows the length');
      const left = await page.$eval('#anim-timeline .anim-key[data-t="0.5"]', el => parseFloat(el.style.left));
      close(left, 25, 0.01, 'key markers sit at t / length');
    });
    await section('library', async () => {
      await page.fill('#anim-name', 'Walk test');
      await page.click('#anim-save');
      await page.waitForSelector('#anim-library .anim-card', { timeout: 8000 });
      assert.match(await page.textContent('#anim-library .anim-card'), /Walk test/);
      assert.strictEqual(await page.locator('#anim-library .anim-card img').count(), 1, 'strip preview');
      await page.click('#anim-timeline .anim-key[data-t="0.5"]');
      await page.click('#anim-remove');
      assert.strictEqual((await clip(page)).keys.length, 3);
      await page.click('#anim-library .anim-card button:has-text("Load")');
      const c = await clip(page);
      assert.strictEqual(c.keys.length, 4);
      assert.strictEqual(c.fps, 12);
      assert.strictEqual(await page.$eval('#anim-fps', s => s.value), '12', 'the controls follow a loaded clip');
      page.once('dialog', d => d.accept());
      await page.click('#anim-library .anim-card button:has-text("Delete")');
      await page.waitForFunction(() => !document.querySelector('#anim-library .anim-card'));
    });
    await page.close();

    for (const scheme of ['dark', 'light']) {
      await section(`phone-${scheme}`, async () => {
        const p = await open(390, scheme, 844);
        await p.click('#anim-walk');
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll at 390 px');
        const box = await p.locator('#anim-timeline').boundingBox();
        assert.ok(box.width > 250 && box.width <= 390, `timeline ${box.width}`);
        for (const k of await p.locator('#anim-timeline .anim-key').all()) {
          const b = await k.boundingBox();
          assert.ok(b.width >= 24 && b.height >= 24, `key marker ${b.width}x${b.height} too small to tap`);
        }
        assert.deepStrictEqual(await p.evaluate(`(${LOW_CONTRAST})(document.querySelector('#pose-anim'))`), []);
        await p.close();
      });
    }

    if (SHOTS) {
      for (const scheme of ['dark', 'light']) for (const w of [390, 1300]) {
        const p = await open(w, scheme, w === 390 ? 844 : 900);
        await p.click('#anim-walk');
        await setRange(p, '#anim-time', 0.375);
        await p.locator('#pose-anim').scrollIntoViewIfNeeded();
        await p.evaluate(() => document.querySelectorAll('.toast-stack').forEach(e => e.remove()));
        await p.screenshot({ path: `/out/anim-${w}-${scheme}-1-walk.png` });
        await p.locator('#pose-anim').screenshot({ path: `/out/anim-${w}-${scheme}-2-timeline.png` });
        await p.fill('#anim-name', 'Walk cycle');
        await p.click('#anim-save');
        await p.waitForSelector('#anim-library .anim-card', { timeout: 8000 });
        await p.waitForTimeout(400);
        await p.evaluate(() => document.querySelectorAll('.toast-stack').forEach(e => e.remove()));
        await p.locator('#pose-anim').screenshot({ path: `/out/anim-${w}-${scheme}-3-saved.png` });
        await p.close();
      }
    }
    await section('no-page-errors', async () => assert.ok(errors.length === 0, errors.slice(0, 5).join(' | ')));
  } finally {
    await browser.close();
    srv.close(); stub.close();
  }
  if (failures.length) { console.log(`e2e anim: FAILED ${failures.join(', ')}`); process.exit(1); }
  console.log('e2e anim: ok');
  process.exit(0);
})().catch(e => { console.log(`e2e anim: FAILED ${e.message}`); process.exit(1); });
