// STU-PE1: the Pose tab in the browser: presets, dragging the IK handles, joint and finger sliders, mirror, undo,
// ops as JSON, saving and loading poses with provenance, phone width, contrast in both themes. With OUT set it also
// writes the screenshots for the look approval (390 and 1300 px, light and dark).
// Run: test/e2e/run.sh pose        OUT=/host/dir test/e2e/run.sh pose   (run.sh mounts $OUT at /out)
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const rows = [{ name: 'character', studio: { label: 'Character', hint: 'Full body', sizes: ['tall'], order: 1 }, params: [], face: true, problems: [] }];
const SHOTS = fs.existsSync('/out');

// the contrast check of ux2.e2e.js: every own-text element against the background it sits on
const LOW_CONTRAST = `(root) => {
  const rgba = s => { const c = rgba.c ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }); c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };  // the browser reads any way of writing a colour
  const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  const over = (top, under) => [0, 1, 2].map(i => top[i] * top[3] + under[i] * (1 - top[3]));
  const bgOf = el => {
    const layers = [];
    for (let n = el; n && n.nodeType === 1; n = n.parentElement) {
      const c = rgba(getComputedStyle(n).backgroundColor);
      if (c && c[3] > 0) { layers.push(c); if (c[3] >= 0.99) break; }
    }
    let base = layers.length && layers[layers.length - 1][3] >= 0.99 ? layers.pop().slice(0, 3) : [255, 255, 255];
    while (layers.length) base = over(layers.pop(), base);
    return base;
  };
  const name = el => el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + (el.classList.length ? '.' + [...el.classList].join('.') : '');
  const bad = [];
  for (const el of root.querySelectorAll('*')) {
    if (el.closest('video, audio, canvas, svg, script, style, [hidden], dialog:not([open])')) continue;
    if (el.disabled || el.closest('[aria-disabled="true"]')) continue;
    const own = [...el.childNodes].some(n => n.nodeType === 3 && n.textContent.trim());
    if (!own) continue;
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (!r.width || !r.height || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
    const fg = rgba(cs.color); if (!fg) continue;
    const bg = bgOf(el), col = over(fg, bg);
    const a = lum(col), b = lum(bg), ratio = (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    const px = parseFloat(cs.fontSize), large = px >= 24 || (px >= 18.66 && Number(cs.fontWeight) >= 700);
    if (ratio < (large ? 3 : 4.5)) bad.push(name(el) + ' ' + ratio.toFixed(2));
  }
  return bad;
}`;

const failures = [];
async function section(name, fn) {
  try { await fn(); console.log(`pose ${name}: ok`); } catch (e) { failures.push(name); console.log(`pose ${name}: FAILED ${e.message.replace(/\s+/g, ' ').slice(0, 400)}`); }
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
  process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pose-data-'));
  process.env.GENERATED_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'pose-gen-'));
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  const open = async (width, scheme = 'dark', height = 900) => {
    const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width, height }, colorScheme: scheme });
    page.setDefaultTimeout(6000);
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector('#prompt-input', { timeout: 8000 });
    await page.click('.tab-btn[data-tab="pose"]');
    await page.waitForSelector('#panel-pose.active #pose-canvas', { timeout: 8000 });
    // switchTab scrolls the form into view smoothly: wait until the page stops moving before measuring points
    await page.waitForFunction(() => new Promise(r => { const y = scrollY; setTimeout(() => r(scrollY === y), 250); }));
    return page;
  };
  const pose = page => page.evaluate(() => KKPoseEditor.stage.getPose());
  // a joint's point in page coordinates
  const at = async (page, joint) => {
    // the form column scrolls on its own (clicking Undo below the canvas scrolls it): bring the joint into view first
    await page.evaluate(j => {
      const c = document.querySelector('#pose-canvas'), [, y] = KKPoseEditor.stage.screenOf(j);
      const top = c.getBoundingClientRect().top + y;
      if (top < 40 || top > innerHeight - 40) c.scrollIntoView({ block: 'center' });
    }, joint);
    const box = await page.locator('#pose-canvas').boundingBox();
    const [x, y] = await page.evaluate(j => KKPoseEditor.stage.screenOf(j), joint);
    return [box.x + x, box.y + y];
  };
  const drag = async (page, joint, dx, dy) => {
    const [x, y] = await at(page, joint);
    await page.mouse.move(x, y);
    await page.mouse.down();
    for (let i = 1; i <= 8; i++) await page.mouse.move(x + dx * i / 8, y + dy * i / 8);
    await page.mouse.up();
  };
  const setRange = (page, sel, v) => page.$eval(sel, (el, v) => {
    el.value = v;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  }, v);

  try {
    const page = await open(1300);
    await section('canvas', async () => {
      const lit = await page.$eval('#pose-canvas', c => {
        const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
        let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] > 30) n++;
        return n;
      });
      assert.ok(lit > 5000, `lit pixels ${lit}`);
      assert.strictEqual(await page.locator('.pose-chip').count(), 6);
    });
    await section('preset', async () => {
      await page.click('.pose-chip:has-text("Waving")');
      const p = await pose(page);
      assert.ok(p.joints.r_shoulder && p.joints.r_elbow, JSON.stringify(p.joints));
      assert.deepStrictEqual(await page.evaluate(() => KKPoseEditor.log()), [{ op: 'preset', name: 'waving' }]);
    });
    await section('drag-ik', async () => {
      const before = await pose(page);
      await drag(page, 'l_wrist', 40, -140);
      const after = await pose(page);
      assert.notDeepStrictEqual(after.joints.l_shoulder, before.joints.l_shoulder);
      const log = await page.evaluate(() => KKPoseEditor.log());
      assert.strictEqual(log[log.length - 1].op, 'ik');
      assert.strictEqual(log[log.length - 1].chain, 'l_arm');
      assert.strictEqual(await page.locator('#pose-undo').isDisabled(), false);
      await page.click('#pose-undo');
      assert.deepStrictEqual((await pose(page)).joints, before.joints);
    });
    await section('drag-look-root', async () => {
      await drag(page, 'nose', 30, 0);
      assert.ok(Math.abs((await pose(page)).joints.head?.twist || 0) > 3, 'head turned');
      await drag(page, 'pelvis', 0, 60);
      const root = (await pose(page)).root.pos;
      assert.ok(root[2] < 0.9, `root lowered: ${root}`);
    });
    await section('joint-sliders', async () => {
      const [x, y] = await at(page, 'l_shoulder');
      await page.mouse.click(x + 3, y + 3);
      assert.strictEqual((await page.textContent('#pose-joint-name')).trim(), 'Left shoulder');
      assert.strictEqual(await page.locator('#pose-joint-sliders input[type=range]').count(), 3);
      await setRange(page, '#pose-joint-sliders input[type=range] >> nth=0', '90');
      assert.strictEqual((await pose(page)).joints.l_shoulder.bend, 90);
    });
    await section('fingers', async () => {
      await page.selectOption('#pose-hand', 'r');
      await setRange(page, '#pose-fingers input[data-finger="index"]', '50');
      assert.strictEqual((await pose(page)).joints.r_index_mcp.bend, 45);
      await page.click('#pose-fist');
      assert.strictEqual((await pose(page)).joints.r_pinky_pip.bend, 110);
      assert.strictEqual(await page.$eval('#pose-fingers input[data-finger="ring"]', el => el.value), '100');
      await page.click('#pose-open');
      assert.strictEqual((await pose(page)).joints.r_pinky_pip, undefined);
    });
    await section('ops-json', async () => {
      await page.click('#pose-ops-details > summary');
      await page.fill('#pose-ops-input', '[{"op":"mirror","from":"l"}]');
      await page.click('#pose-ops-apply');
      assert.strictEqual((await pose(page)).joints.r_shoulder.bend, 90);
      await page.fill('#pose-ops-input', '{"op":"fly"}');
      await page.click('#pose-ops-apply');
      assert.match(await page.textContent('#error-msg-pose'), /Unknown op "fly"/);
    });
    await section('save-load', async () => {
      const saved = await pose(page);
      await page.fill('#pose-name', 'Wave fixed');
      await page.click('#pose-save');
      await page.waitForSelector('.pose-card figcaption:has-text("Wave fixed")', { timeout: 8000 }).catch(async e => {
        throw new Error(`no saved card: ${await page.textContent('#error-msg-pose')} | ${await page.innerHTML('#pose-library')}`.slice(0, 300));
      });
      await page.waitForFunction(() => document.querySelector('.pose-card img')?.naturalWidth === 512, null, { timeout: 8000 });
      await page.click('#pose-reset');
      assert.deepStrictEqual((await pose(page)).joints, {});
      await page.click('.pose-card button[data-act="load"]');
      await page.waitForFunction(() => Object.keys(KKPoseEditor.stage.getPose().joints).length > 0);
      assert.deepStrictEqual(await pose(page), saved);
      const list = await page.evaluate(() => fetch('/api/poses').then(r => r.json()));
      assert.strictEqual(list.poses[0].provenance.source, 'editor');
      assert.ok(list.poses[0].provenance.ops.length >= 3, JSON.stringify(list.poses[0].provenance.ops));
    });
    await section('zoom-and-frame', async () => {
      // a hand fills the canvas, the knuckle sits in the middle (rest pose: the fingers hang, not toward the camera)
      const kept = await pose(page);
      await page.click('#pose-reset');
      await page.selectOption('#pose-zoom', 'r');
      const box = await page.locator('#pose-canvas').boundingBox();
      const [x, y] = await page.evaluate(() => KKPoseEditor.stage.screenOf('r_middle_mcp'));
      assert.ok(Math.abs(x - box.width / 2) < 3 && Math.abs(y - box.height / 2) < 3, `knuckle at ${x},${y}`);
      const [tx, ty] = await page.evaluate(() => KKPoseEditor.stage.screenOf('r_middle_tip'));
      assert.ok(Math.hypot(tx - x, ty - y) > box.width * 0.15, `finger ${Math.hypot(tx - x, ty - y)} px of ${box.width}: ${JSON.stringify(await page.evaluate(() => KKPoseEditor.stage.getPose().joints))}`);
      await page.selectOption('#pose-zoom', 'body');
      // an op that lifts the arm out of the frame refits the body view
      await page.evaluate(() => KKPoseEditor.stage.apply({ op: 'set_joint', joint: 'l_shoulder', side: 170 }));
      const [, hy] = await page.evaluate(() => KKPoseEditor.stage.screenOf('l_middle_tip'));
      assert.ok(hy > 0, `hand in frame: ${hy}`);
      assert.strictEqual(await page.evaluate(() => KKPoseEditor.stage.outOfFrame()), false);
      await page.evaluate(p => KKPoseEditor.stage.setPose(p), kept);
    });
    await section('flip', async () => {
      const before = await pose(page);
      await page.click('#pose-flip');
      const after = await pose(page);
      assert.deepStrictEqual(after.joints.r_shoulder, before.joints.l_shoulder);
    });
    await page.close();

    for (const scheme of ['dark', 'light']) {
      await section(`phone-${scheme}`, async () => {
        const p = await open(390, scheme, 844);
        assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390), 'no sideways scroll at 390 px');
        const box = await p.locator('#pose-canvas').boundingBox();
        assert.ok(box.width <= 390 && box.width > 250, `canvas ${box.width}`);
        await p.click('.pose-chip:has-text("Cowboy shot")');
        await drag(p, 'r_wrist', -20, -80);
        assert.strictEqual(await p.evaluate(() => KKPoseEditor.log().at(-1).op), 'ik', 'touch-size drag works');
        assert.deepStrictEqual(await p.evaluate(`(${LOW_CONTRAST})(document.querySelector('#panel-pose'))`), []);
        await p.close();
      });
    }

    if (SHOTS) {
      for (const scheme of ['dark', 'light']) for (const w of [390, 1300]) {
        const p = await open(w, scheme, w === 390 ? 844 : 900);
        // a sheet's wrong hand: the right hand curled into a claw, then fixed by a drag and by an ops call
        await p.evaluate(() => KKPoseEditor.stage.apply([{ op: 'preset', name: 'waving' },
          { op: 'set_joint', joint: 'r_index_mcp', bend: -20 }, { op: 'set_joint', joint: 'r_middle_pip', bend: 110 },
          { op: 'set_joint', joint: 'r_ring_mcp', side: 20 }, { op: 'set_joint', joint: 'r_wrist', side: 40 }]));
        await p.screenshot({ path: `/out/pose-${w}-${scheme}-1-wrong-hand.png` });
        await p.selectOption('#pose-zoom', 'r');
        await p.locator('#pose-canvas').screenshot({ path: `/out/pose-${w}-${scheme}-1b-wrong-hand-zoom.png` });
        await p.selectOption('#pose-zoom', 'body');
        await drag(p, 'r_wrist', 10, -20);
        await p.click('#pose-ops-details > summary');
        await p.fill('#pose-ops-input', '[{"op":"curl_finger","hand":"r","finger":"all","amount":0.05},{"op":"set_joint","joint":"r_ring_mcp","side":0},{"op":"set_joint","joint":"r_wrist","side":0}]');
        await p.click('#pose-ops-apply');
        const [x, y] = await at(p, 'r_shoulder');
        await p.mouse.click(x + 3, y + 3);
        await p.screenshot({ path: `/out/pose-${w}-${scheme}-2-fixed.png` });
        await p.selectOption('#pose-zoom', 'r');
        await p.locator('#pose-canvas').screenshot({ path: `/out/pose-${w}-${scheme}-2b-fixed-zoom.png` });
        await p.selectOption('#pose-zoom', 'body');
        await p.fill('#pose-name', 'Wave, hand fixed');
        await p.click('#pose-save');
        await p.waitForSelector('.pose-card', { timeout: 8000 });
        await p.waitForTimeout(400);
        await p.evaluate(() => document.querySelectorAll('.toast-stack').forEach(e => e.remove()));
        await p.locator('#panel-pose').screenshot({ path: `/out/pose-${w}-${scheme}-3-saved.png` });
        await p.close();
      }
    }
    await section('no-page-errors', async () => assert.ok(errors.length === 0, errors.slice(0, 5).join(' | ')));
  } finally {
    await browser.close();
    srv.close(); stub.close();
  }
  if (failures.length) { console.log(`e2e pose: FAILED ${failures.join(', ')}`); process.exit(1); }
  console.log('e2e pose: ok');
  process.exit(0);
})().catch(e => { console.log(`e2e pose: FAILED ${e.message}`); process.exit(1); });
