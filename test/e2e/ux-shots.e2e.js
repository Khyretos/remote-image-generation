// STU-UX1: screenshots of the Studio at 390, 768 and 1300 px in light and dark, with a seeded library.
// Run: SHOTS=/out/dir test/e2e/run.sh ux-shots   (the out dir must be mounted; run.sh mounts test/ read-only,
// so SHOTS defaults to /tmp/ux-shots inside the container and the files are copied out by the caller)
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

function png(w, h, [r1, g1, b1], [r2, g2, b2]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    raw[y * (w * 3 + 1)] = 0;
    for (let x = 0; x < w; x++) {
      const t = (x + y) / (w + h);
      const o = y * (w * 3 + 1) + 1 + x * 3;
      raw[o] = r1 + (r2 - r1) * t; raw[o + 1] = g1 + (g2 - g1) * t; raw[o + 2] = b1 + (b2 - b1) * t;
    }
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
  ['portrait', 'tall', 'silver haired knight, purple cloak, soft light', [74, 31, 99], [242, 140, 40]],
  ['landscape', 'wide', 'misty mountains at dawn, pine forest', [30, 60, 90], [200, 210, 230]],
  ['character', 'tall', 'cyborg warrior, white armour with purple accents', [40, 20, 60], [180, 160, 220]],
  ['portrait', 'square', 'fox girl with orange scarf, autumn street', [120, 50, 20], [250, 200, 120]],
  ['landscape', 'wide', 'neon city in the rain, reflections', [20, 10, 40], [255, 80, 200]],
  ['character', 'tall', 'mage in a blue robe holding a lantern', [10, 30, 70], [120, 200, 255]],
  ['portrait', 'tall', 'elderly sailor, weathered face, sea spray', [50, 60, 70], [210, 200, 180]],
  ['landscape', 'square', 'quiet beach with a red lighthouse', [60, 120, 160], [240, 220, 190]]
];
const DIMS = { tall: [96, 128], wide: [160, 90], square: [112, 112] };

(async () => {
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
    if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
    if (req.url.startsWith('/api/studio/service/mine')) return res.end('[]'); // Kompanion's /mine is a list of runs
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ux1-data-'));
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'ux1-gen-'));
  const now = Date.UTC(2026, 9, 17, 12, 0, 0);
  const jobs = SAMPLES.map(([preset, size, prompt, c1, c2], i) => {
    const filename = `sample_${i}.png`;
    const sub = `${USER}/${preset}`;
    fs.mkdirSync(path.join(gen, 'images', sub), { recursive: true });
    const [w, h] = DIMS[size];
    fs.writeFileSync(path.join(gen, 'images', sub, filename), png(w, h, c1, c2));
    return { promptId: `p${i}`, kind: 'image', user: USER, preset, prompt, seed: String(1000 + i), created: now - i * 3600e3, status: 'done', progress: 100, images: [{ filename, subfolder: sub }], position: 0, finished: true, imported: false };
  });
  jobs.push({ promptId: 'pe', kind: 'image', user: USER, preset: 'portrait', prompt: 'a test that failed', seed: '7', created: now - 9 * 3600e3, status: 'error', progress: 0, images: [], finished: true, error: 'no GPU became free in time', imported: false });
  fs.writeFileSync(path.join(data, 'jobs.json'), JSON.stringify(jobs));
  process.env.DATA_DIR = data;
  process.env.GENERATED_DIR = gen;
  process.env.COMFY_URL = process.env.KOMPANION_URL; // the stub answers 404 for /view, so images come from GENERATED_DIR
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const out = process.env.SHOTS || '/tmp/ux-shots';
  fs.mkdirSync(out, { recursive: true });
  const browser = await chromium.launch();
  const errors = [];
  try {
    for (const scheme of ['light', 'dark']) {
      for (const [w, h] of [[390, 844], [768, 1024], [1300, 900]]) {
        const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width: w, height: h }, colorScheme: scheme });
        page.on('pageerror', e => errors.push(`${w}/${scheme}: ${e.message}`));
        await page.addInitScript(s => { try { localStorage.setItem('theme', s); } catch {} }, scheme);
        await page.goto(url);
        await page.waitForSelector('#prompt-input', { timeout: 8000 });
        await page.waitForTimeout(1500);
        const sideways = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
        if (sideways) errors.push(`${w}/${scheme}: sideways scroll`);
        await page.screenshot({ path: path.join(out, `studio-${w}-${scheme}.png`), fullPage: true });
        const first = await page.$('.job-card .job-prompt');
        if (first && await page.$('#details-drawer')) {
          await first.click();
          await page.waitForTimeout(400);
          await page.screenshot({ path: path.join(out, `studio-${w}-${scheme}-drawer.png`) });
        }
        await page.close();
      }
    }
    console.log(errors.length ? 'ux-shots: issues ' + errors.join(' / ') : 'ux-shots: ok');
  } catch (e) {
    console.log('ux-shots: FAILED ' + e.message.split('\n')[0]);
    process.exitCode = 1;
  } finally {
    await browser.close();
    srv.close();
    stub.close();
    process.exit(process.exitCode || 0);
  }
})();
