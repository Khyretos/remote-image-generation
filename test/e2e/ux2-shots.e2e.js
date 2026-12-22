// STU-UX2 screenshots (for the look approval): the library with queue, failed, audio and video cards, the form
// with a validation message and segmented controls, a toast and the keyboard map, at 390 and 1300 px, light and dark.
// Run: OUT=/host/dir test/e2e/run.sh ux2-shots   (run.sh mounts $OUT at /out)
// Based on the harness of ux2.e2e.js:
// STU-UX2: the facelift's second part: grouped form fields with inline help and validation, segmented
// controls, the queue (place in line, elapsed time, cancel, a failed job's short reason with Retry/Delete),
// audio with a waveform and video with poster/loop/download, toasts, focus rings, tab order, Ctrl+K search
// and the keyboard map, contrast of every text in both themes, nothing wider than a 390 px phone.
// Run: test/e2e/run.sh ux2      UX2=groups,help,... runs only those sections (all by default).
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const assert = require('node:assert');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const ALL = 'groups,help,fielderr,formstyle,validate,validate2,segments,toastapi,waveapi,queue,elapsed,failed,redoapi,retry,audio,video,controls,toast,focus,taborder,keys,keymap,contrast,phone';
const ONLY = (process.env.UX2 || ALL).split(',');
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

// 2 s of mono 16-bit PCM: a tone that swells and fades, so the waveform has a shape
function wav() {
  const rate = 8000, n = rate * 2, data = Buffer.alloc(n * 2);
  for (let i = 0; i < n; i++) data.writeInt16LE(Math.round(Math.sin(i / 6) * Math.sin(Math.PI * i / n) * 30000), i * 2);
  const h = Buffer.alloc(44);
  h.write('RIFF', 0); h.writeUInt32LE(36 + data.length, 4); h.write('WAVE', 8); h.write('fmt ', 12);
  h.writeUInt32LE(16, 16); h.writeUInt16LE(1, 20); h.writeUInt16LE(1, 22); h.writeUInt32LE(rate, 24);
  h.writeUInt32LE(rate * 2, 28); h.writeUInt16LE(2, 32); h.writeUInt16LE(16, 34); h.write('data', 36); h.writeUInt32LE(data.length, 40);
  return Buffer.concat([h, data]);
}

const rows = [
  { name: 'character', studio: { label: 'Character', hint: 'Full body, clean background', sizes: ['tall', 'square'], order: 1 }, params: [{ name: 'rating' }], face: true, problems: [] }
];
const USER = 'a_b.c';
const OOM = 'Traceback (most recent call last):\n  File "/comfy/execution.py", line 152, in run\n    output = node.run()\nRuntimeError: CUDA out of memory. Tried to allocate 2.00 GiB (GPU 0; 15.98 GiB total capacity)';
const SAMPLES = [
  ['portrait', 'silver haired knight, purple cloak, soft light', [74, 31, 99], [242, 140, 40]],
  ['scene', 'misty mountains at dawn', [30, 60, 90], [200, 210, 230]],
  ['portrait', 'fox girl with orange scarf', [120, 50, 20], [250, 200, 120]]
];

function seed() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'ux2-data-'));
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'ux2-gen-'));
  const now = Date.now();
  const jobs = SAMPLES.map(([preset, prompt, c1, c2], i) => {
    const filename = `sample_${i}.png`, sub = `${USER}/${preset}`;
    fs.mkdirSync(path.join(gen, 'images', sub), { recursive: true });
    fs.writeFileSync(path.join(gen, 'images', sub, filename), png(112, 112, c1, c2));
    return { promptId: `p${i}`, kind: 'image', user: USER, preset, prompt, seed: String(1000 + i), created: now - (i + 1) * 3600e3, status: 'done', progress: 1, images: [{ filename, subfolder: sub }], position: 0, finished: true, imported: false };
  });
  jobs.push({ promptId: 'pe', kind: 'image', user: USER, preset: 'portrait', prompt: 'a knight that ran out of memory', seed: '7', created: now - 9 * 3600e3, status: 'error', progress: 0, images: [], finished: true, error: OOM, imported: false });
  jobs.push({ promptId: 'pe2', kind: 'image', user: USER, preset: 'scene', prompt: 'a scene that never started', seed: '9', created: now - 10 * 3600e3, status: 'error', progress: 0, images: [], finished: true, error: 'no GPU became free in time', imported: false });
  jobs.push({ promptId: 'pr', kind: 'image', user: USER, preset: 'scene', prompt: 'a scene still running', seed: '8', created: now - 65e3, status: 'running', progress: 0.4, images: [], finished: false, kompanionId: 'kr1' });
  fs.mkdirSync(path.join(gen, 'audio'), { recursive: true });
  fs.writeFileSync(path.join(gen, 'audio', 'pm.wav'), wav());
  jobs.push({ promptId: 'pm', kind: 'music', user: USER, preset: 'music', prompt: 'chiptune, upbeat', seed: 3, seconds: 2, created: now - 2 * 3600e3, status: 'done', progress: 1, images: [], files: [{ name: 'pm.wav', mime: 'audio/wav' }, { name: 'pm.wav', mime: 'audio/wav' }], finished: true, imported: false });
  fs.mkdirSync(path.join(gen, 'images', `${USER}/video`), { recursive: true });
  fs.writeFileSync(path.join(gen, 'images', `${USER}/video`, 'pv.mp4'), Buffer.alloc(16));
  jobs.push({ promptId: 'pv', kind: 'video', user: USER, preset: 'video', prompt: 'the knight turns around', seed: '5', created: now - 3 * 3600e3, status: 'done', progress: 1, images: [{ filename: 'pv.mp4', subfolder: `${USER}/video` }], finished: true, imported: false });
  fs.writeFileSync(path.join(data, 'jobs.json'), JSON.stringify(jobs));
  return { data, gen };
}

const failures = [];
async function section(name, fn) {
  if (!on(name)) return;
  try { await fn(); console.log(`ux2 ${name}: ok`); } catch (e) { failures.push(name); console.log(`ux2 ${name}: FAILED ${e.message.split('\n')[0]}`); }
}

// Every visible element with its own text: contrast of its colour against the background it sits on,
// layers with transparency blended down to the first opaque one. Returns the ones under AA.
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
  for (const el of (root || document.body).querySelectorAll('*')) {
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

(async () => {
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/studio/service/workflows') return res.end(JSON.stringify(rows));
    if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
    if (req.url.startsWith('/api/studio/service/mine')) return res.end('[]');
    if (req.url.startsWith('/api/studio/service/runs/kr1')) return res.end(JSON.stringify({ id: 'kr1', state: 'running', progress: 0.4, outputs: [] }));
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.COMFY_URL = process.env.KOMPANION_URL; // 404 for /view: files come from GENERATED_DIR
  process.env.MUSIC_URL = process.env.KOMPANION_URL; // 404: audio comes from GENERATED_DIR
  process.env.SFX_URL = process.env.KOMPANION_URL;
  const full = seed();
  process.env.DATA_DIR = full.data;
  process.env.GENERATED_DIR = full.gen;
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const browser = await chromium.launch({ args: ['--autoplay-policy=no-user-gesture-required'] });
  const errors = [];
  const open = async (width, opts = {}) => {
    const { scheme, height, ...rest } = opts;
    const page = await browser.newPage({ extraHTTPHeaders: { 'X-Forwarded-Email': 'a@b.c' }, viewport: { width, height: height || 900 }, colorScheme: scheme || 'dark', ...rest });
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForSelector('#prompt-input', { timeout: 8000 });
    await page.waitForSelector('.job-card[data-prompt-id="pm"]', { timeout: 8000 });
    return page;
  };
  const visible = (page, sel) => page.locator(sel).first().isVisible();
  const tabTo = async (page, test, max = 120) => {
    for (let i = 0; i < max; i++) {
      await page.keyboard.press('Tab');
      if (await page.evaluate(test)) return true;
    }
    return false;
  };
  const out = '/out';
  try {
    for (const scheme of ['dark', 'light']) {
      for (const w of [390, 1300]) {
        const page = await open(w, { scheme, height: w === 390 ? 844 : 900 });
        await page.evaluate(() => updateJob({ promptId: 'pq', kind: 'image', preset: 'portrait', prompt: 'a paladin waiting in line', seed: '11', created: Date.now() - 30e3, status: 'queued', progress: 0, images: [], position: 2 }));
        await page.waitForSelector('.job-card[data-prompt-id="pm"] canvas.wave[data-ready="1"]', { timeout: 8000 }).catch(() => {});
        await page.waitForTimeout(800);
        await page.screenshot({ path: `${out}/ux2-${w}-${scheme}-library.png`, fullPage: true });
        await page.click('#advanced-details > summary');
        await page.fill('#prompt-input', '');
        await page.click('#generate-btn');
        await page.waitForTimeout(300);
        await page.locator('#generate-form').screenshot({ path: `${out}/ux2-${w}-${scheme}-form.png` });
        await page.evaluate(() => { toast('Deleted.', { action: 'Undo', timeout: 0 }); toast('Kompanion did not answer.', { kind: 'error', timeout: 0 }); });
        await page.mouse.click(2, 300);
        await page.keyboard.press('Shift+Slash');
        await page.waitForTimeout(400);
        await page.screenshot({ path: `${out}/ux2-${w}-${scheme}-keymap-toasts.png` });
        await page.close();
      }
    }
  } finally {
    await browser.close();
    srv.close(); stub.close();
  }
  console.log(`e2e ux2-shots: ok (${fs.readdirSync(out).filter(f => f.startsWith('ux2-')).length} files)`);
  process.exit(0);
})().catch(e => { console.log(`e2e ux2-shots: FAILED ${e.message}`); process.exit(1); });
