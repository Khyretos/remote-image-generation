// STU-M2: the "Motion from text" part (a stub motion service; the real one is Kompanion tools/motion). Was: STU-PE3: the "Check a picture" part of the Pose tab in the browser: pick OpenPose keypoints (or a picture), check
// them against the puppet, read the per-bone result, see the overlay, make the puppet match the picture, download a
// repaint mask; the Parts view and Parts PNG; phone width and contrast in both themes. With OUT set it also writes the
// screenshots for the look approval. Written before the code.
// Run: test/e2e/run.sh check        OUT=/host/dir test/e2e/run.sh check   (run.sh mounts $OUT at /out)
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
  try { await fn(); console.log(`motion ${name}: ok`); } catch (e) { failures.push(name); console.log(`motion ${name}: FAILED ${e.message.replace(/\s+/g, ' ').slice(0, 400)}`); }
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
  // stub motion service: a person standing, then 0.3 m to the left
  const joints = (dx) => { const j = Array.from({ length: 22 }, () => [0, 0, 0]); const set = (i, x, y) => { j[i] = [x + dx, y, 0]; };
    set(0, 0, 0.95); set(1, 0.1, 0.9); set(2, -0.1, 0.9); set(4, 0.1, 0.5); set(5, -0.1, 0.5); set(7, 0.1, 0.08); set(8, -0.1, 0.08);
    set(12, 0, 1.45); set(15, 0, 1.6); set(16, 0.18, 1.4); set(17, -0.18, 1.4); set(18, 0.2, 1.15); set(19, -0.2, 1.15); set(20, 0.22, 0.9); set(21, -0.22, 0.9); return j; };
  const motion = http.createServer((req, res) => { let b = ''; req.on('data', (c) => { b += c; }); req.on('end', () => {
    const q = JSON.parse(b); res.setHeader('Content-Type', 'application/json');
    if (q.prompt.includes('fail')) { res.statusCode = 500; return res.end(JSON.stringify({ error: 'model fell over' })); }
    res.end(JSON.stringify({ fps: 20, frames: 20, joints: Array.from({ length: 20 }, (_, i) => joints(i * 0.015)), bvh: 'HIERARCHY\nROOT Hips\n' })); }); });
  await new Promise(r => motion.listen(0, '127.0.0.1', r));
  process.env.MOTION_URL = `http://127.0.0.1:${motion.address().port}`;
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'check-data-'));
  process.env.GENERATED_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'check-gen-'));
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
    await page.waitForSelector('#panel-pose.active #pose-motion', { timeout: 8000 });
    return page;
  };
  const pose = page => page.evaluate(() => KKPoseEditor.stage.getPose());

  await section('motion', async () => {
    const page = await open(1280);
    await page.waitForSelector('#pose-motion');
    assert.strictEqual(await page.isDisabled('#motion-bvh'), true);
    assert.strictEqual(await page.isHidden('#motion-preview'), true);
    await page.fill('#motion-prompt', 'a person walks to the left');
    await page.click('#motion-run');
    await page.waitForFunction(() => /20 frames/.test(document.getElementById('motion-summary').textContent));
    assert.strictEqual(await page.isVisible('#motion-preview'), true);
    const lit = await page.$eval('#motion-preview', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] || d[i + 1] || d[i + 2]) n++; return n; });
    assert.ok(lit > 200, `preview pixels ${lit}`);
    const [bvh] = await Promise.all([page.waitForEvent('download'), page.click('#motion-bvh')]);
    assert.match(bvh.suggestedFilename(), /a-person-walks-to-the-left\.bvh$/);
    assert.match(fs.readFileSync(await bvh.path(), 'utf8'), /^HIERARCHY/);
    const [fr] = await Promise.all([page.waitForEvent('download'), page.click('#motion-frames')]);
    const frames = JSON.parse(fs.readFileSync(await fr.path(), 'utf8'));
    assert.strictEqual(frames.length, 20);
    assert.strictEqual(frames[0].people[0].pose_keypoints_2d.length, 54);
    await page.fill('#motion-prompt', 'please fail');
    await page.click('#motion-run');
    await page.waitForFunction(() => document.getElementById('error-msg-motion').textContent.length > 0);
    assert.match(await page.textContent('#error-msg-motion'), /model fell over/);
    await page.close();
  });

  await section('phone and contrast', async () => {
    for (const scheme of ['dark', 'light']) {
      const page = await open(390, scheme, 844);
      await page.fill('#motion-prompt', 'a person walks to the left');
      await page.click('#motion-run');
      await page.waitForFunction(() => /frames/.test(document.getElementById('motion-summary').textContent));
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, `${scheme}: page scrolls sideways by ${over}px`);
      const low = await page.evaluate(`(${LOW_CONTRAST})(document.querySelector('#pose-motion'))`);
      assert.deepStrictEqual(low, [], `${scheme}: low contrast ${JSON.stringify(low)}`);
      if (SHOTS) { await page.$eval('#pose-motion', (e) => e.scrollIntoView()); await page.screenshot({ path: `/out/motion-phone-${scheme}.png` }); }
      await page.close();
    }
    if (SHOTS) {
      const page = await open(1280, 'dark', 1000);
      await page.fill('#motion-prompt', 'a person walks to the left');
      await page.click('#motion-run');
      await page.waitForFunction(() => /frames/.test(document.getElementById('motion-summary').textContent));
      await page.$eval('#pose-motion', (e) => e.scrollIntoView());
      await page.waitForTimeout(400);
      await page.screenshot({ path: '/out/motion-desktop.png' });
      await page.close();
    }
  });

  if (errors.length) { failures.push('page errors'); console.log('motion page errors: FAILED ' + errors.join(' | ').slice(0, 400)); }
  await browser.close();
  srv.close(); stub.close(); motion.close();
  console.log(failures.length ? `e2e motion FAILED: ${failures.join(', ')}` : 'e2e motion: all ok');
  process.exit(failures.length ? 1 : 0);
})();
