// STU-PE3: the "Check a picture" part of the Pose tab in the browser: pick OpenPose keypoints (or a picture), check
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
const FK = require('../../public/js/pose/fk.js');
const P = require('../../public/js/pose/project.js');

const failures = [];
async function section(name, fn) {
  try { await fn(); console.log(`check ${name}: ok`); } catch (e) { failures.push(name); console.log(`check ${name}: FAILED ${e.message.replace(/\s+/g, ' ').slice(0, 400)}`); }
}

// What a detector would read from a picture of the default pose with the left upper arm raised sideways.
function keypointsFile(dir) {
  const pose = FK.defaultPose();
  pose.joints = { ...pose.joints, l_shoulder: { bend: 0, side: 80, twist: 0 } };
  const w = FK.solve(pose);
  const json = P.openposeJSON(P.keypoints(P.makeView({ width: 512, height: 768 }, w), w));
  const f = path.join(dir, 'picture-keypoints.json');
  fs.writeFileSync(f, JSON.stringify(json));
  return f;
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
  delete process.env.POSE_DETECT_URL; // no detector: pictures get the 503 message, keypoints work
  // Screenshots only: a stub detector that answers with /out/detected.json (DWPose's real answer for /out/picture.png)
  let detector = null;
  if (SHOTS && fs.existsSync('/out/detected.json')) {
    detector = http.createServer((req, res) => { req.resume(); req.on('end', () => { res.setHeader('Content-Type', 'application/json'); res.end(fs.readFileSync('/out/detected.json')); }); });
    await new Promise(r => detector.listen(0, '127.0.0.1', r));
  }
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'check-data-'));
  process.env.GENERATED_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'check-gen-'));
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'check-in-'));
  const kpFile = keypointsFile(tmp);
  const pngFile = path.join(tmp, 'picture.png');
  fs.writeFileSync(pngFile, Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64'));
  if (detector) process.env.POSE_DETECT_URL = `http://127.0.0.1:${detector.address().port}`;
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
    await page.waitForSelector('#panel-pose.active #pose-check', { timeout: 8000 });
    return page;
  };
  const pose = page => page.evaluate(() => KKPoseEditor.stage.getPose());

  await section('panel', async () => {
    const page = await open(1280);
    assert.strictEqual(await page.isDisabled('#check-run'), true, 'Check waits for a file');
    assert.strictEqual(await page.isDisabled('#check-apply'), true);
    assert.strictEqual(await page.isDisabled('#check-mask'), true);
    assert.strictEqual(await page.isHidden('#check-overlay'), true);
    assert.match(await page.textContent('#check-hint'), /OpenPose JSON/);
    await page.close();
  });

  await section('keypoints', async () => {
    const page = await open(1280);
    await page.setInputFiles('#check-file', kpFile);
    // the file is read asynchronously; the button comes on when that is done
    await page.waitForFunction(() => !document.getElementById('check-run').disabled);
    await page.click('#check-run');
    await page.waitForSelector('#check-bones li', { timeout: 8000 });
    const items = await page.$$eval('#check-bones li', (els) => els.map((e) => ({ bone: e.dataset.bone, status: e.dataset.status, text: e.textContent })));
    assert.strictEqual(items.length, 10);
    const arm = items.find((i) => i.bone === 'l_upper_arm');
    assert.strictEqual(arm.status, 'wrong', JSON.stringify(arm));
    assert.match(arm.text, /Left upper arm/);
    assert.match(arm.text, /\d+(\.\d)?°/);
    assert.strictEqual(items.find((i) => i.bone === 'torso').status, 'ok');
    assert.match(await page.textContent('#check-summary'), /Left upper arm/);
    assert.strictEqual(await page.isVisible('#check-overlay'), true);
    assert.strictEqual(await page.isDisabled('#check-apply'), false);
    assert.strictEqual(await page.isDisabled('#check-mask'), false);
    // the overlay is drawn (not blank)
    const lit = await page.$eval('#check-overlay', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] || d[i + 1] || d[i + 2]) n++; return n; });
    assert.ok(lit > 500, `overlay pixels ${lit}`);
    // repaint mask: a PNG download
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#check-mask')]);
    assert.match(dl.suggestedFilename(), /mask\.png$/);
    const buf = fs.readFileSync(await dl.path());
    assert.strictEqual(buf.readUInt32BE(0), 0x89504e47);
    // match the picture: the puppet takes the picture's arm, the check then passes, undo goes back
    const before = await pose(page);
    await page.click('#check-apply');
    await page.waitForFunction(() => /match/i.test(document.getElementById('check-summary').textContent));
    const after = await pose(page);
    assert.notDeepStrictEqual(after.joints.l_shoulder, before.joints.l_shoulder);
    assert.strictEqual(await page.$eval('#check-bones li[data-bone="l_upper_arm"]', (e) => e.dataset.status), 'ok');
    assert.strictEqual(await page.isDisabled('#pose-undo'), false);
    await page.close();
  });

  await section('picture without detector', async () => {
    if (detector) return; // the screenshot run has a stub detector
    const page = await open(1280);
    await page.setInputFiles('#check-file', pngFile);
    await page.click('#check-run');
    await page.waitForFunction(() => document.getElementById('error-msg-check').textContent.length > 0);
    assert.match(await page.textContent('#error-msg-check'), /OpenPose keypoints instead/);
    assert.strictEqual(await page.$$eval('#check-bones li', (l) => l.length), 0);
    await page.close();
  });

  await section('parts view', async () => {
    const page = await open(1280);
    await page.click('#pose-show + .segmented .seg-btn[data-value="parts"]');
    const colours = await page.$eval('#pose-canvas', (c) => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; const s = new Set(); for (let i = 0; i < d.length; i += 64) s.add(d[i] + ',' + d[i + 1] + ',' + d[i + 2]); return s.size; });
    assert.ok(colours >= 10, `parts view colours ${colours}`);
    const [dl] = await Promise.all([page.waitForEvent('download'), page.click('#pose-dl-parts')]);
    assert.match(dl.suggestedFilename(), /parts\.png$/);
    // the PE1 downloads too (they failed on an undefined stage until STU-PE3)
    for (const k of ['openpose', 'depth']) {
      const [d] = await Promise.all([page.waitForEvent('download'), page.click(`#pose-dl-${k}`)]);
      assert.match(d.suggestedFilename(), new RegExp(`${k}\\.png$`));
    }
    await page.close();
  });

  await section('phone and contrast', async () => {
    for (const scheme of ['dark', 'light']) {
      const page = await open(390, scheme, 844);
      await page.setInputFiles('#check-file', kpFile);
      await page.click('#check-run');
      await page.waitForSelector('#check-bones li');
      const over = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
      assert.ok(over <= 0, `${scheme}: page scrolls sideways by ${over}px`);
      const box = await page.$eval('#check-overlay', (c) => c.getBoundingClientRect().width);
      assert.ok(box <= 390, `${scheme}: overlay ${box}px wide`);
      const low = await page.evaluate(`(${LOW_CONTRAST})(document.querySelector('#pose-check'))`);
      assert.deepStrictEqual(low, [], `${scheme}: low contrast ${JSON.stringify(low)}`);
      if (SHOTS) {
        await page.$eval('#pose-check', (e) => e.scrollIntoView());
        await page.screenshot({ path: `/out/check-phone-${scheme}.png` });
      }
      await page.close();
    }
    if (SHOTS) {
      const page = await open(1280, 'dark', 1000);
      if (detector) await page.evaluate(() => KKPoseEditor.stage.apply([{ op: 'preset', name: 'waving' }]));
      await page.setInputFiles('#check-file', detector ? '/out/picture.png' : kpFile);
      await page.click('#check-run');
      await page.waitForSelector('#check-bones li');
      await page.$eval('#pose-check', (e) => e.scrollIntoView());
      await page.screenshot({ path: '/out/check-desktop.png', fullPage: false });
      await page.$eval('#check-overlay', (e) => e.scrollIntoView());
      await page.screenshot({ path: '/out/check-overlay.png' });
      await page.click('#pose-show + .segmented .seg-btn[data-value="parts"]');
      await page.$eval('#pose-canvas', (e) => e.scrollIntoView());
      await page.screenshot({ path: '/out/parts-desktop.png' });
      await page.close();
    }
  });

  if (errors.length) { failures.push('page errors'); console.log('check page errors: FAILED ' + errors.join(' | ').slice(0, 400)); }
  await browser.close();
  srv.close(); stub.close(); if (detector) detector.close();
  console.log(failures.length ? `e2e check FAILED: ${failures.join(', ')}` : 'e2e check: all ok');
  process.exit(failures.length ? 1 : 0);
})();
