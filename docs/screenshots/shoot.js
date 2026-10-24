// Takes the README screenshots: server.js with a demo library (placeholder pictures, no ComfyUI or
// Kompanion needed) and Playwright. Run in the Playwright image, like test/e2e/run.sh:
//   docker run --rm -u 1000:1000 -e HOME=/tmp -e PLAYWRIGHT_MODULE=/pw/node_modules/playwright \
//     -v "$PWD:/app" -v "$MODS:/app/node_modules:ro" -v "$PW:/pw/node_modules:ro" -w /app \
//     mcr.microsoft.com/playwright:v1.63.0-noble timeout 300 node docs/screenshots/shoot.js
// MODS: the image's /app/node_modules (docker cp kreative-studio:/app/node_modules MODS/); PW: a node_modules with playwright.
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const OUT = process.env.OUT || path.join(__dirname);
const USER = 'demo_example.com';

// A soft placeholder picture: diagonal gradient with a light glow, so cards look like cards
function png(w, h, [r1, g1, b1], [r2, g2, b2]) {
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const t = (x + y) / (w + h), o = y * (w * 3 + 1) + 1 + x * 3;
    const d = Math.hypot(x - w * 0.62, y - h * 0.38) / Math.hypot(w, h), glow = Math.max(0, 0.45 - d) * 180;
    raw[o] = Math.min(255, r1 + (r2 - r1) * t + glow);
    raw[o + 1] = Math.min(255, g1 + (g2 - g1) * t + glow * 0.8);
    raw[o + 2] = Math.min(255, b1 + (b2 - b1) * t + glow);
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

// 3 s of mono PCM that swells and fades, so the music card has a waveform
function wav() {
  const rate = 8000, n = rate * 3, data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i / 5) * Math.sin(i / 900) * Math.sin(Math.PI * i / n) * 30000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const SAMPLES = [
  ['portrait', 'silver haired knight, purple cloak, soft light', [44, 31, 63], [204, 169, 255], 208, 304],
  ['oc', 'fox girl with an orange scarf, character sheet', [92, 57, 142], [243, 148, 31], 304, 208],
  ['scene', 'misty mountains at dawn, small village', [30, 60, 90], [244, 238, 252], 304, 208],
  ['portrait', 'tired detective in the rain, neon signs', [12, 9, 23], [191, 78, 255], 208, 304],
  ['scene', 'cosy library at night, warm lamps', [60, 30, 20], [243, 148, 31], 304, 208],
  ['portrait', 'cheerful baker with flour on her cheek', [120, 60, 90], [253, 231, 204], 208, 304],
];

function seed() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-data-'));
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'shots-gen-'));
  const now = Date.now();
  const jobs = SAMPLES.map(([preset, prompt, c1, c2, w, h], i) => {
    const filename = `sample_${i}.png`, sub = `${USER}/${preset}`;
    fs.mkdirSync(path.join(gen, 'images', sub), { recursive: true });
    fs.writeFileSync(path.join(gen, 'images', sub, filename), png(w, h, c1, c2));
    return { promptId: `p${i}`, kind: 'image', user: USER, preset, prompt, seed: String(4200 + i), created: now - (i + 2) * 3600e3, status: 'done', progress: 1, images: [{ filename, subfolder: sub }], position: 0, finished: true };
  });
  fs.mkdirSync(path.join(gen, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(gen, 'audio', 'pm.wav'), wav());
  jobs.push({ promptId: 'pm', kind: 'music', user: USER, preset: 'music', prompt: 'lofi piano, rain, calm', seed: 3, seconds: 3, created: now - 1.5 * 3600e3, status: 'done', progress: 1, images: [], files: [{ name: 'pm.wav', mime: 'audio/wav' }], finished: true });
  fs.writeFileSync(path.join(data, 'jobs.json'), JSON.stringify(jobs));
  return { data, gen };
}

(async () => {
  // A stand-in for ComfyUI and Kompanion that answers 404: pictures then come from GENERATED_DIR
  const stub = http.createServer((req, res) => { res.statusCode = 404; res.end('{}'); });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  const dead = `http://127.0.0.1:${stub.address().port}`;
  Object.assign(process.env, { COMFY_URL: dead, KOMPANION_JOBS: 'off', KOMPANION_URL: dead, LOCAL_USER: 'demo@example.com' });
  const { data, gen } = seed();
  process.env.DATA_DIR = data;
  process.env.GENERATED_DIR = gen;
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch();
  const open = async (width, height, scheme, mobile = false) => {
    const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: scheme, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: mobile ? 3 : 1.5 });
    const page = await ctx.newPage();
    await page.goto(url);
    await page.waitForSelector('.job-card[data-prompt-id="p0"]', { timeout: 10000 });
    await page.waitForTimeout(1200);
    return page;
  };
  const tab = async (page, name) => { await page.click(`.tab-btn[data-tab="${name}"]`); await page.waitForTimeout(900); };
  try {
    let p = await open(1400, 1000, 'dark');
    await p.fill('#prompt-input', 'silver haired knight, purple cloak, soft light');
    await p.screenshot({ path: `${OUT}/01-image.png` });
    await p.locator('.job-card[data-prompt-id="p1"]').click();
    await p.waitForTimeout(900);
    await p.screenshot({ path: `${OUT}/02-details.png` });
    await p.keyboard.press('Escape');
    await tab(p, 'pose');
    await p.screenshot({ path: `${OUT}/03-pose.png` });
    await tab(p, 'refine');
    await p.screenshot({ path: `${OUT}/04-refine.png` });
    await tab(p, 'music');
    await p.screenshot({ path: `${OUT}/05-music.png` });
    await p.context().close();
    p = await open(1400, 1000, 'light');
    await p.screenshot({ path: `${OUT}/06-light.png` });
    await p.context().close();
    p = await open(390, 844, 'dark', true);
    await p.getByRole('heading', { name: 'Your library' }).evaluate(el => el.scrollIntoView({ block: 'start' }));
    await p.waitForTimeout(600);
    await p.screenshot({ path: `${OUT}/07-phone.png` });
    await p.context().close();
  } finally {
    await browser.close();
    srv.close(); stub.close();
  }
  console.log('shots: ok');
  process.exit(0);
})().catch(e => { console.log(`shots: FAILED ${e.message}`); process.exit(1); });
