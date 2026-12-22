// STU-UX1: the facelift's behaviour: sticky header with a Kompanion link, uniform library cards with badges,
// skeletons while images load, a progress ring, the details drawer, the lightbox (arrows, zoom, keys), the
// empty state with an example, motion only on transform/opacity, WCAG AA on the key text, no sideways scroll.
// Run: test/e2e/run.sh ux1      UX1=header,cards,... runs only those sections (all by default).
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ONLY = (process.env.UX1 || 'header,badges,thumbs,nobar,tab,ringupdate,cards,skeleton,ring,drawer,layout,lightbox,zoom,empty,example,motion,contrast,phone').split(',');
const on = s => ONLY.includes(s);

function png(w, h, [r1, g1, b1], [r2, g2, b2]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (x + y) / (w + h), o = y * (w * 3 + 1) + 1 + x * 3;
    raw[o] = r1 + (r2 - r1) * t; raw[o + 1] = g1 + (g2 - g1) * t; raw[o + 2] = b1 + (b2 - b1) * t;
  }
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

const rows = [
  { name: 'character', studio: { label: 'Character', hint: 'Full body, clean background', sizes: ['tall', 'square'], order: 1 }, params: [{ name: 'rating' }], face: true, problems: [] },
  { name: 'landscape', studio: { label: 'Landscape', hint: 'Wide place, no people', sizes: ['wide', 'square', 'tall'], order: 3 }, params: [], face: false, problems: [] }
];
const USER = 'a_b.c';
const SAMPLES = [
  ['portrait', 'tall', 'silver haired knight, purple cloak, soft light, a long prompt that goes on and on about the cloak and the light and the castle behind him', [74, 31, 99], [242, 140, 40]],
  ['landscape', 'wide', 'misty mountains at dawn', [30, 60, 90], [200, 210, 230]],
  ['portrait', 'square', 'fox girl with orange scarf', [120, 50, 20], [250, 200, 120]]
];
const DIMS = { tall: [96, 128], wide: [160, 90], square: [112, 112] };

function seed(withJobs) {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ux1-data-'));
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'ux1-gen-'));
  const now = Date.now();
  const jobs = !withJobs ? [] : SAMPLES.map(([preset, size, prompt, c1, c2], i) => {
    const filename = `sample_${i}.png`, sub = `${USER}/${preset}`;
    fs.mkdirSync(path.join(gen, 'images', sub), { recursive: true });
    const [w, h] = DIMS[size];
    fs.writeFileSync(path.join(gen, 'images', sub, filename), png(w, h, c1, c2));
    return { promptId: `p${i}`, kind: 'image', user: USER, preset, prompt, seed: String(1000 + i), created: now - (i + 1) * 3600e3, status: 'done', progress: 1, images: [{ filename, subfolder: sub }], position: 0, finished: true, imported: false };
  });
  if (withJobs) {
    jobs.push({ promptId: 'pe', kind: 'image', user: USER, preset: 'portrait', prompt: 'a test that failed', seed: '7', created: now - 9 * 3600e3, status: 'error', progress: 0, images: [], finished: true, error: 'no GPU became free in time', imported: false });
    jobs.push({ promptId: 'pr', kind: 'image', user: USER, preset: 'scene', prompt: 'a scene still running', seed: '8', created: now - 60e3, status: 'running', progress: 0.4, images: [], finished: false, kompanionId: 'kr1' });
  }
  fs.writeFileSync(path.join(data, 'jobs.json'), JSON.stringify(jobs));
  return { data, gen };
}

const failures = [];
async function section(name, fn) {
  if (!on(name)) return;
  try { await fn(); console.log(`ux1 ${name}: ok`); } catch (e) { failures.push(name); console.log(`ux1 ${name}: FAILED ${e.message.split('\n')[0]}`); }
}

// luminance contrast of an element's text against the first opaque background up its ancestors
const CONTRAST = `(sel) => {
  const el = document.querySelector(sel); if (!el) return 'missing ' + sel;
  const rgb = s => { const c = rgb.c ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true }); c.clearRect(0, 0, 1, 1); c.fillStyle = s; c.fillRect(0, 0, 1, 1); const [r, g, b, a] = c.getImageData(0, 0, 1, 1).data; return [r, g, b, a / 255]; };  // the browser reads any way of writing a colour
  const lum = ([r, g, b]) => { const f = c => { c /= 255; return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; }; return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b); };
  let bg = null;
  for (let n = el; n && n.nodeType === 1; n = n.parentElement) { const c = rgb(getComputedStyle(n).backgroundColor); if (c.length === 3 || (c.length === 4 && c[3] > 0.9)) { bg = c.slice(0, 3); break; } }
  bg = bg || [255, 255, 255];
  const fg = rgb(getComputedStyle(el).color).slice(0, 3);
  const a = lum(fg), b = lum(bg);
  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}`;

(async () => {
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
    if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
    if (req.url.startsWith('/api/studio/service/mine')) return res.end('[]'); // Kompanion's /mine is a list of runs
    if (req.url.startsWith('/api/studio/service/runs/kr1')) return res.end(JSON.stringify({ id: 'kr1', state: 'running', progress: 0.4, outputs: [] }));
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.KOMPANION_LINK = 'https://kompanion.kreative-kompas.com/'; // since 544f2df an empty KOMPANION_LINK hides the Kompanion links
  process.env.COMFY_URL = process.env.KOMPANION_URL; // 404 for /view: images come from GENERATED_DIR
  const full = seed(true);
  process.env.DATA_DIR = full.data;
  process.env.GENERATED_DIR = full.gen;
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const errors = [];
  const open = async (width, opts = {}) => {
    const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width, height: 900 }, ...opts });
    page.on('pageerror', e => errors.push(e.message));
    if (opts.slowImages) await page.route('**/api/image?**', async r => { await new Promise(x => setTimeout(x, 1500)); await r.continue(); });
    await page.goto(url);
    await page.waitForSelector('#prompt-input', { timeout: 8000 });
    if (opts.empty) return page;
    await page.waitForSelector('.job-card[data-prompt-id="p0"]', { timeout: 8000 });
    return page;
  };
  try {
    await section('header', async () => {
      const page = await open(1300);
      assert.strictEqual(await page.$eval('header.header', h => getComputedStyle(h).position), 'sticky', 'header is position: sticky');
      const link = page.locator('header.header a.kompanion-link');
      assert.strictEqual(await link.count(), 1, 'one a.kompanion-link in the header');
      assert.strictEqual(await link.getAttribute('href'), 'https://kompanion.kreative-kompas.com/');
      assert.ok(await link.isVisible(), 'Kompanion link visible at 1300 px');
      await page.mouse.wheel(0, 2000); await page.waitForTimeout(300);
      assert.ok((await page.$eval('header.header', h => h.getBoundingClientRect().top)) === 0, 'header stays at the top after scrolling');
      await page.close();
    });
    await section('badges', async () => {
      const page = await open(1300);
      assert.strictEqual((await page.locator('.job-card[data-prompt-id="p0"] .badge-type').textContent()).trim(), 'VN portrait', 'p0 .badge-type');
      assert.strictEqual((await page.locator('.job-card[data-prompt-id="p1"] .badge-type').textContent()).trim(), 'landscape', 'p1 .badge-type');
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="p0"] .badge-type.kind-badge').count(), 1, 'the type badge keeps class kind-badge');
      assert.strictEqual((await page.locator('.job-card[data-prompt-id="pe"] .badge-status').textContent()).trim(), 'Failed', 'pe .badge-status says Failed');
      assert.ok(await page.$eval('.job-card[data-prompt-id="pe"] .badge-status', b => b.classList.contains('status-error')), 'pe .badge-status has class status-error');
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="p0"] .badge-status').count(), 0, 'a done card has no .badge-status');
      await page.waitForSelector('.job-card[data-prompt-id="pr"]', { timeout: 8000 });
      assert.strictEqual((await page.locator('.job-card[data-prompt-id="pr"] .badge-status').textContent()).trim(), 'Making', 'running card .badge-status says Making');
      await page.close();
    });
    await section('thumbs', async () => {
      const page = await open(1300);
      for (const id of ['p0', 'p1', 'p2']) assert.strictEqual(await page.locator(`.job-card[data-prompt-id="${id}"] .job-thumb.job-images img`).count(), 1, `${id}: img inside div.job-thumb.job-images`);
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="pe"] .job-thumb .media-placeholder').count(), 1, 'failed card keeps a placeholder inside .job-thumb');
      await page.close();
      const slow = await open(1300, { slowImages: true });
      assert.strictEqual(await slow.locator('.job-card[data-prompt-id="p0"] .job-thumb.is-loading').count(), 1, 'p0 thumb starts with .is-loading');
      assert.strictEqual(await slow.locator('.job-card[data-prompt-id="pe"] .job-thumb.is-loading').count(), 0, 'a thumb without an image has no .is-loading');
      await slow.close();
    });
    await section('nobar', async () => {
      const page = await open(1300);
      await page.waitForSelector('.job-card[data-prompt-id="pr"]', { timeout: 8000 });
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="pr"] .progress-bar-bg').count(), 0, 'the old progress bar is gone (the ring replaces it)');
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="pr"] .job-prompt').count(), 1, 'running card still shows its prompt');
      await page.close();
    });
    await section('tab', async () => {
      const page = await open(1300);
      for (const id of ['p0', 'pe']) assert.strictEqual(await page.$eval(`.job-card[data-prompt-id="${id}"]`, c => c.tabIndex), 0, `${id}: card is focusable (tabIndex 0)`);
      await page.close();
    });
    await section('ringupdate', async () => {
      const page = await open(1300);
      await page.waitForSelector('.job-card[data-prompt-id="pr"] svg.progress-ring', { timeout: 8000 });
      await page.evaluate(() => updateJob({ ...jobsById.get('pr'), progress: 0.5 }));
      await page.evaluate(() => { window.__thumb = document.querySelector('.job-card[data-prompt-id="pr"] .job-thumb'); });
      await page.evaluate(() => updateJob({ ...jobsById.get('pr'), progress: 0.7 }));
      assert.strictEqual(await page.$eval('.job-card[data-prompt-id="pr"] svg.progress-ring', r => r.getAttribute('aria-valuenow')), '70', 'a progress update moves the ring to 70');
      assert.strictEqual(await page.$eval('.job-card[data-prompt-id="pr"] .ring-fill', r => r.getAttribute('stroke-dasharray')), '70 100', 'ring-fill stroke-dasharray follows (70 100)');
      assert.ok(await page.evaluate(() => window.__thumb === document.querySelector('.job-card[data-prompt-id="pr"] .job-thumb')), 'a progress update does not re-render the card (same thumb node)');
      await page.close();
    });
    await section('cards', async () => {
      const page = await open(1300);
      await page.waitForTimeout(800);
      const ids = ['p0', 'p1', 'p2', 'pe'];
      const hs = [];
      for (const id of ids) hs.push(await page.$eval(`.job-card[data-prompt-id="${id}"]`, c => Math.round(c.getBoundingClientRect().height)));
      assert.strictEqual(new Set(hs).size, 1, `cards p0,p1,p2,pe have one height, got ${hs}`);
      for (const id of ['p0', 'p1', 'p2']) {
        const ratio = await page.$eval(`.job-card[data-prompt-id="${id}"] .job-thumb`, t => t.getBoundingClientRect().width / t.getBoundingClientRect().height);
        assert.ok(Math.abs(ratio - 1) < 0.02, `${id}: .job-thumb is square, ratio ${ratio}`);
        assert.strictEqual(await page.$eval(`.job-card[data-prompt-id="${id}"] .job-thumb img`, i => getComputedStyle(i).objectFit), 'cover', `${id}: thumb img object-fit cover`);
      }
      const clamp = await page.$eval('.job-card[data-prompt-id="p0"] .job-prompt', p => getComputedStyle(p).webkitLineClamp);
      assert.strictEqual(String(clamp), '2', 'prompt clamps at 2 lines');
      await page.close();
    });
    await section('skeleton', async () => {
      const page = await open(1300, { slowImages: true });
      assert.ok(await page.locator('.job-card[data-prompt-id="p0"] .job-thumb.is-loading').count() === 1, 'p0 thumb has .is-loading while its image loads');
      await page.waitForFunction(() => document.querySelector('.job-card[data-prompt-id="p0"] .job-thumb img')?.complete, null, { timeout: 8000 });
      await page.waitForTimeout(200);
      assert.strictEqual(await page.locator('.job-card[data-prompt-id="p0"] .job-thumb.is-loading').count(), 0, 'p0 thumb drops .is-loading after load');
      await page.close();
    });
    await section('ring', async () => {
      const page = await open(1300);
      await page.waitForSelector('.job-card[data-prompt-id="pr"]', { timeout: 8000 });
      const ring = page.locator('.job-card[data-prompt-id="pr"] svg.progress-ring');
      assert.strictEqual(await ring.count(), 1, 'running card shows svg.progress-ring');
      assert.strictEqual(await ring.getAttribute('aria-valuenow'), '40', 'ring aria-valuenow is the percent (40)');
      assert.strictEqual(await ring.getAttribute('role'), 'progressbar');
      assert.strictEqual(await page.locator('.job-card[data-status="done"] .progress-ring').count(), 0, 'finished cards have no progress ring');
      assert.strictEqual(await page.locator('.job-card[data-status="error"] .progress-ring').count(), 0, 'failed cards have no progress ring');
      await page.close();
    });
    await section('drawer', async () => {
      const page = await open(1300);
      const drawer = page.locator('#details-drawer');
      assert.strictEqual(await drawer.count(), 1, 'an #details-drawer exists');
      assert.ok(!(await drawer.isVisible()), 'drawer hidden at start');
      await page.click('.job-card[data-prompt-id="p0"] .job-prompt');
      await page.waitForTimeout(300);
      assert.ok(await drawer.isVisible(), 'clicking a card opens the drawer');
      assert.strictEqual((await page.locator('#details-drawer .drawer-prompt').textContent()).trim(), SAMPLES[0][2], 'drawer shows the whole prompt');
      assert.ok((await page.locator('#details-drawer .drawer-meta').textContent()).includes('1000'), 'drawer meta shows the seed');
      for (const sel of ['[data-act="redo"]', 'a.drawer-download', '[data-act="delete"]', 'a.drawer-kompanion']) assert.strictEqual(await page.locator(`#details-drawer ${sel}`).count(), 1, `drawer has ${sel}`);
      assert.ok((await page.locator('#details-drawer a.drawer-download').getAttribute('href')).includes('download=1'), 'download link has download=1');
      assert.ok(await page.$eval('main.container', m => m.classList.contains('has-drawer')), 'main gets .has-drawer when the drawer opens');
      await page.click('.job-card[data-prompt-id="p1"] .job-prompt');
      await page.waitForTimeout(200);
      assert.strictEqual((await page.locator('#details-drawer .drawer-prompt').textContent()).trim(), SAMPLES[1][2], 'another card switches the drawer');
      await page.click('#details-drawer [data-act="redo"]');
      assert.strictEqual(await page.inputValue('#prompt-input'), SAMPLES[1][2], 'Redo puts the prompt back in the form');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'generate-btn', 'Redo focuses Generate');
      await page.click('.job-card[data-prompt-id="p0"] .job-prompt');
      await page.keyboard.press('Escape');
      await page.waitForTimeout(300);
      assert.ok(!(await drawer.isVisible()), 'Escape closes the drawer');
      assert.ok(!(await page.$eval('main.container', m => m.classList.contains('has-drawer'))), 'closing drops .has-drawer');
      await page.focus('.job-card[data-prompt-id="p2"]');
      await page.keyboard.press('Enter');
      await page.waitForTimeout(300);
      assert.ok(await drawer.isVisible(), 'Enter on a focused card opens the drawer');
      await page.click('#details-drawer .drawer-close');
      await page.waitForTimeout(300);
      assert.ok(!(await drawer.isVisible()), '.drawer-close closes the drawer');
      await page.close();
    });
    await section('layout', async () => {
      const page = await open(1300);
      await page.click('.job-card[data-prompt-id="p0"] .job-prompt');
      await page.waitForTimeout(300);
      const lib = await page.$eval('.job-panel', e => e.getBoundingClientRect());
      const dr = await page.$eval('#details-drawer', e => e.getBoundingClientRect());
      assert.ok(dr.left >= lib.right - 1, `drawer sits beside the library at 1300 px (drawer left ${dr.left}, library right ${lib.right})`);
      assert.ok(dr.width >= 280 && dr.width <= 400, `drawer is 280-400 px wide at 1300 px (got ${dr.width})`);
      assert.ok(lib.width >= 400, `library keeps at least 400 px with the drawer open (got ${lib.width})`);
      assert.strictEqual(await page.$eval('#details-drawer', e => getComputedStyle(e).position), 'sticky', 'drawer is sticky at 1300 px');
      await page.close();
      const mid = await open(1000);
      await mid.click('.job-card[data-prompt-id="p0"] .job-prompt');
      await mid.waitForTimeout(300);
      const m = await mid.$eval('#details-drawer', e => ({ pos: getComputedStyle(e).position, right: Math.round(e.getBoundingClientRect().right), top: Math.round(e.getBoundingClientRect().top) }));
      assert.deepStrictEqual(m, { pos: 'fixed', right: 1000, top: 0 }, 'below 1200 px the drawer is a fixed sheet on the right edge');
      await mid.close();
    });
    await section('lightbox', async () => {
      const page = await open(1300);
      await page.click('.job-card[data-prompt-id="p0"] .job-image-link');
      await page.waitForSelector('.lightbox', { timeout: 3000 });
      const src = () => page.$eval('.lightbox img', i => i.getAttribute('src'));
      assert.ok((await src()).includes('promptId=p0'), 'lightbox shows p0');
      for (const sel of ['.lightbox-prev', '.lightbox-next', '.lightbox-zoom']) assert.strictEqual(await page.locator(`.lightbox ${sel}`).count(), 1, `lightbox has ${sel}`);
      await page.keyboard.press('ArrowRight');
      assert.ok((await src()).includes('promptId=p1'), 'ArrowRight shows the next card (p1)');
      await page.click('.lightbox .lightbox-next');
      assert.ok((await src()).includes('promptId=p2'), '.lightbox-next shows p2');
      await page.keyboard.press('ArrowLeft');
      assert.ok((await src()).includes('promptId=p1'), 'ArrowLeft goes back to p1');
      await page.keyboard.press('+');
      await page.waitForTimeout(250);
      assert.ok(await page.$eval('.lightbox', b => b.classList.contains('zoomed')), '+ zooms (.lightbox.zoomed)');
      await page.keyboard.press('-');
      await page.waitForTimeout(250);
      assert.ok(!(await page.$eval('.lightbox', b => b.classList.contains('zoomed'))), '- zooms out');
      await page.click('.lightbox .lightbox-zoom');
      assert.ok(await page.$eval('.lightbox', b => b.classList.contains('zoomed')), '.lightbox-zoom toggles zoom');
      assert.strictEqual(await page.$eval('.lightbox .lightbox-zoom', b => b.getAttribute('aria-pressed')), 'true', 'zoom button aria-pressed true');
      await page.keyboard.press('Escape');
      assert.strictEqual(await page.locator('.lightbox').count(), 0, 'Escape closes the lightbox');
      await page.close();
    });
    await section('zoom', async () => {
      const page = await open(1300);
      await page.click('.job-card[data-prompt-id="p0"] .job-image-link');
      await page.waitForSelector('.lightbox', { timeout: 3000 });
      assert.strictEqual(await page.$eval('.lightbox img', i => getComputedStyle(i).transform), 'none', 'not zoomed: no transform');
      await page.keyboard.press('+');
      await page.waitForTimeout(300);
      const tf = await page.$eval('.lightbox img', i => getComputedStyle(i).transform);
      assert.ok(tf !== 'none' && Number(tf.match(/matrix\(([\d.]+)/)?.[1]) >= 1.5, `zoomed image is scaled to at least 1.5 (transform ${tf})`);
      for (const sel of ['.lightbox-prev', '.lightbox-next', '.lightbox-zoom']) {
        const b = await page.$eval(`.lightbox ${sel}`, e => { const r = e.getBoundingClientRect(); return { pos: getComputedStyle(e).position, w: r.width, h: r.height }; });
        assert.ok(b.pos === 'fixed' && b.w >= 44 && b.h >= 44, `${sel} is a fixed button of at least 44x44 px (got ${JSON.stringify(b)})`);
      }
      await page.close();
    });
    await section(on('empty') ? 'empty' : 'example', async () => {
      const empty = seed(false);
      const save = { d: process.env.DATA_DIR };
      // a second server on an empty library
      const mod = path.resolve(__dirname, '../../server.js');
      delete require.cache[mod];
      process.env.DATA_DIR = empty.data;
      const srv2mod = require('../../server');
      await srv2mod.loadJobs();
      const srv2 = srv2mod.app.listen(0, '127.0.0.1');
      await new Promise(r => srv2.once('listening', r));
      const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width: 1300, height: 900 } });
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(`http://127.0.0.1:${srv2.address().port}/`);
      await page.waitForSelector('#prompt-input', { timeout: 8000 });
      await page.waitForTimeout(1500);
      if (!(await page.locator('.empty-state').count())) throw new Error('no .empty-state; #jobs-list holds: ' + (await page.$eval('#jobs-list', l => l.innerHTML.replace(/\s+/g, ' ').slice(0, 200))) + ' api: ' + (await page.evaluate(() => Promise.all(['/api/me', '/api/presets', '/api/types', '/api/jobs'].map(u => Promise.race([fetch(u).then(r => u + ' ' + r.status), new Promise(r => setTimeout(() => r(u + ' hangs'), 3000))]))).then(a => a.join(', ')))) + ' errors: ' + errors.join(' / ') + ' manual: ' + (await page.evaluate(async () => { try { await loadJobs(); return document.getElementById('jobs-list').innerHTML.slice(0, 80); } catch (e) { return 'threw ' + e.message; } })));
      assert.ok(await page.isVisible('.empty-state'), '.empty-state visible on an empty library');
      assert.strictEqual(await page.locator('.empty-state button.try-example').count(), 1, 'empty state has button.try-example');
      if (on('example')) {
        await page.click('.empty-state button.try-example');
        assert.ok((await page.inputValue('#prompt-input')).length > 10, 'Try an example fills the prompt');
        assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'prompt-input', 'Try an example focuses the prompt');
      }
      await page.close();
      srv2.close();
      process.env.DATA_DIR = save.d;
    });
    await section('motion', async () => {
      const page = await open(1300);
      const props = await page.evaluate(() => {
        const out = {};
        for (const sel of ['.job-card', '.job-thumb img', '#details-drawer', '.act-btn', '.chip']) {
          const el = document.querySelector(sel); if (!el) { out[sel] = 'missing'; continue; }
          const cs = getComputedStyle(el);
          out[sel] = cs.transitionDuration.split(',').some(d => parseFloat(d) > 0) ? cs.transitionProperty : 'none';
        }
        return out;
      });
      for (const [sel, p] of Object.entries(props)) {
        assert.notStrictEqual(p, 'missing', `${sel} exists`);
        if (p === 'none') continue;
        // nothing that lays the page out again; colour and shadow are the designer's hover effects (kk-fx.css)
        const bad = p.split(',').map(s => s.trim()).filter(s => !['transform', 'translate', 'scale', 'opacity', 'box-shadow', 'border-color', 'background-color'].includes(s));
        assert.deepStrictEqual(bad, [], `${sel} transitions nothing that moves the layout, has ${p}`);
      }
      await page.close();
      const calm = await open(1300, { reducedMotion: 'reduce' });
      const d = await calm.$eval('.job-card', c => getComputedStyle(c).transitionDuration);
      assert.ok(d.split(',').every(x => parseFloat(x) <= 0.01), `reduced motion: .job-card transition ${d}`);
      await calm.close();
    });
    await section('contrast', async () => {
      for (const colorScheme of ['light', 'dark']) {
        const page = await open(1300, { colorScheme });
        await page.click('.job-card[data-prompt-id="p0"] .job-prompt');
        await page.waitForTimeout(300);
        for (const sel of ['.job-card[data-prompt-id="p0"] .badge-type', '.job-card[data-prompt-id="p0"] .job-prompt', '.job-card[data-prompt-id="pe"] .badge-status', 'header.header a.kompanion-link', '#details-drawer .drawer-prompt', '#details-drawer .drawer-meta']) {
          const r = await page.evaluate(new Function(`return (${CONTRAST})(${JSON.stringify(sel)})`));
          assert.ok(typeof r === 'number' && r >= 4.5, `${colorScheme}: ${sel} contrast ${typeof r === 'number' ? r.toFixed(2) : r} < 4.5`);
        }
        await page.close();
      }
    });
    await section('phone', async () => {
      for (const colorScheme of ['light', 'dark']) {
        const page = await open(390, { colorScheme });
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${colorScheme}: no sideways scroll at 390 px`);
        await page.click('.job-card[data-prompt-id="p0"] .job-prompt');
        await page.waitForTimeout(300);
        const w = await page.$eval('#details-drawer', e => e.getBoundingClientRect().width);
        assert.ok(w >= 380, `${colorScheme}: drawer is full width at 390 px (got ${w})`);
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), `${colorScheme}: no sideways scroll with the drawer open`);
        await page.close();
      }
    });
    if (errors.length) { failures.push('page errors'); console.log('ux1 page errors: ' + errors.join(' / ')); }
  } finally {
    await browser.close();
    srv.close();
    stub.close();
    console.log(failures.length ? `e2e ux1: FAILED ${failures.join(', ')}` : 'e2e ux1: ok');
    process.exit(failures.length ? 1 : 0);
  }
})();
