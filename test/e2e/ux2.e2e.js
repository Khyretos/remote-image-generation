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

const ALL = 'groups,help,fielderr,formstyle,validate,validate2,segments,toastapi,waveapi,queue,elapsed,failed,redoapi,retry,audio,video,controls,toast,focus,taborder,filters,themes,keys,keymap,contrast,phone,polish';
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
  try {
    await section('groups', async () => {
      const page = await open(1300);
      const groups = await page.$$eval('#generate-form fieldset.field-group', fs => fs.map(f => (f.querySelector(':scope > legend')?.textContent || '').trim()));
      assert.ok(groups.length >= 2, `#generate-form has ${groups.length} fieldset.field-group, want 2 or more`);
      assert.ok(groups.every(Boolean), 'every fieldset.field-group has a legend with text');
      const shape = await page.$$eval('#generate-form fieldset.field-group', fs => fs.map(f => ({ parent: f.parentElement.id, nested: !!f.parentElement.closest('fieldset'), preset: !!f.querySelector('.preset-group'), prompt: !!f.querySelector('#prompt-input'), sheet: !!f.querySelector('#sheet-extras'), size: !!f.querySelector('#size-toggles'), advanced: !!f.querySelector('#advanced-details') })));
      assert.ok(shape.every(f => f.parent === 'generate-form' && !f.nested), `each fieldset.field-group is a direct child of #generate-form, none nested (${JSON.stringify(shape.map(f => f.parent))})`);
      const one = k => shape.filter(f => f[k]).length;
      assert.ok(one('preset') === 1 && one('prompt') === 1 && one('size') === 1, 'the type buttons, the prompt and the sizes sit in exactly one group each');
      assert.ok(!shape.some(f => f.preset && f.prompt) && !shape.some(f => f.prompt && f.size), 'type, prompt and size are separate groups');
      assert.ok(shape.some(f => f.prompt && f.sheet), 'the OC sheet extras sit with the prompt');
      assert.ok(!shape.some(f => f.advanced), 'Advanced stays outside the groups');
      assert.ok(await page.evaluate(() => [...document.querySelectorAll('#generate-form *')].length > 0 && document.querySelector('#generate-form').innerHTML.includes("STU-R2: the OC sheet's face-fix prompt and background")), 'existing comments stay');
      for (const tab of ['image', 'video', 'music', 'sfx']) {
        await page.click(`.tab-btn[data-tab="${tab}"]`);
        const unlabeled = await page.$$eval('.tab-panel.active textarea, .tab-panel.active input[type="text"], .tab-panel.active input[type="number"]',
          els => els.filter(e => !(e.labels && e.labels.length) && !e.getAttribute('aria-label')).map(e => e.id));
        assert.deepStrictEqual(unlabeled, [], `${tab}: fields without a label`);
      }
      await page.close();
    });
    await section('help', async () => {
      const page = await open(1300);
      for (const id of ['prompt-input', 'video-prompt', 'music-style', 'sfx-desc']) {
        const help = await page.$eval(`#${id}`, el => (el.getAttribute('aria-describedby') || '').split(/\s+/).filter(Boolean)
          .map(x => document.getElementById(x)).filter(h => h && h.classList.contains('field-hint')).map(h => h.textContent.trim()));
        assert.ok(help.length === 1 && help[0].length >= 10, `#${id} is described by one .field-hint with real text (got ${JSON.stringify(help)})`);
      }
      await page.close();
    });
    await section('fielderr', async () => {
      const page = await open(1300);
      await page.evaluate(() => fieldError(document.getElementById('music-style'), 'Add at least one style tag.'));
      assert.strictEqual(await page.getAttribute('#music-style', 'aria-invalid'), 'true', 'fieldError sets aria-invalid="true"');
      assert.strictEqual(await page.locator('#music-style-error.field-error').count(), 1, 'fieldError adds one p#music-style-error.field-error');
      assert.strictEqual((await page.textContent('#music-style-error')).trim(), 'Add at least one style tag.', 'with the message');
      assert.ok(await page.$eval('#music-style-error', e => e.previousElementSibling?.id === 'music-style' || e.parentElement.contains(document.getElementById('music-style'))), 'the error sits with its field');
      assert.ok(((await page.getAttribute('#music-style', 'aria-describedby')) || '').split(/\s+/).includes('music-style-error'), 'aria-describedby names the error');
      await page.evaluate(() => fieldError(document.getElementById('music-style'), 'Second message.'));
      assert.strictEqual(await page.locator('#music-style-error').count(), 1, 'a second call reuses the same error');
      assert.strictEqual((await page.textContent('#music-style-error')).trim(), 'Second message.', 'and updates its text');
      assert.strictEqual(((await page.getAttribute('#music-style', 'aria-describedby')) || '').split(/\s+/).filter(x => x === 'music-style-error').length, 1, 'the id is in aria-describedby once');
      await page.click('.tab-btn[data-tab="music"]');
      await page.focus('#music-style');
      await page.keyboard.type('x');
      assert.notStrictEqual(await page.getAttribute('#music-style', 'aria-invalid'), 'true', 'typing in the field clears it');
      assert.strictEqual(await page.locator('#music-style-error').count(), 0, 'and removes the error');
      await page.evaluate(() => { fieldError(document.getElementById('sfx-desc'), 'x'); clearFieldError(document.getElementById('sfx-desc')); });
      assert.strictEqual(await page.locator('#sfx-desc-error').count(), 0, 'clearFieldError removes it too');
      await page.close();
    });
    await section('formstyle', async () => {
      const page = await open(1300);
      const fs = await page.$eval('#generate-form fieldset.field-group', f => { const cs = getComputedStyle(f); return { border: cs.borderTopStyle, legendFloat: getComputedStyle(f.querySelector('legend')).fontWeight }; });
      assert.notStrictEqual(fs.border, 'groove', 'fieldset.field-group has no default groove border');
      assert.ok(Number(fs.legendFloat) >= 600, 'legends are bold (600+)');
      await page.evaluate(() => fieldError(document.getElementById('prompt-input'), 'Describe what to make.'));
      const st = await page.evaluate(() => {
        const err = getComputedStyle(document.getElementById('prompt-input-error'));
        const inp = getComputedStyle(document.getElementById('prompt-input'));
        const probe = document.createElement('span'); probe.style.color = 'var(--danger)'; document.body.append(probe);
        const danger = getComputedStyle(probe).color; probe.remove();
        return { err: err.color, border: inp.borderTopColor, danger };
      });
      assert.strictEqual(st.err, st.danger, '.field-error uses --danger');
      assert.strictEqual(st.border, st.danger, 'an invalid field gets a --danger border');
      await page.click('#advanced-details > summary');
      const seg = await page.$$eval('#rating-group .segmented [role="radio"]', bs => bs.map(b => getComputedStyle(b).backgroundColor));
      assert.ok(seg.length >= 2 && new Set(seg).size >= 2, 'the checked segment looks different from the others');
      assert.match(await page.$eval('#rating-group .segmented', s => getComputedStyle(s).display), /flex/, '.segmented is a flex row');
      await page.close();
    });
    await section('toastapi', async () => {
      const page = await open(1300);
      let hit = 0;
      await page.exposeFunction('ux2Hit', () => { hit++; });
      await page.evaluate(() => toast('Copied', { timeout: 600 }));
      const t = page.locator('.toast-stack > .toast[role="status"]');
      assert.strictEqual((await t.first().textContent()).trim(), 'Copied', 'toast(msg) shows a .toast[role=status] with the message inside .toast-stack');
      assert.strictEqual(await page.getAttribute('.toast-stack', 'aria-live'), 'polite', '.toast-stack is aria-live="polite"');
      await page.waitForTimeout(1000);
      assert.strictEqual(await t.count(), 0, 'it goes away after its timeout');
      await page.evaluate(() => toast('Deleted.', { action: 'Undo', onAction: () => window.ux2Hit(), timeout: 0 }));
      await page.waitForTimeout(700);
      assert.strictEqual(await t.count(), 1, 'timeout 0 keeps it');
      await page.click('.toast-stack .toast button:has-text("Undo")');
      await page.waitForTimeout(100);
      assert.strictEqual(hit, 1, 'the action button calls onAction');
      assert.strictEqual(await t.count(), 0, 'and closes the toast');
      const ret = await page.evaluate(() => { const el = toast('Oops', { kind: 'error', timeout: 0 }); return el instanceof HTMLElement && el.getAttribute('role'); });
      assert.strictEqual(ret, 'alert', 'toast returns its element; kind error is role=alert');
      await page.close();
    });
    await section('waveapi', async () => {
      const page = await open(1300);
      await page.evaluate(() => {
        const d = document.createElement('div');
        d.innerHTML = '<div class="wave-player" id="wp" data-src="/api/audio-file?id=pm&name=pm.wav"><button type="button" class="wave-play" aria-label="Play"></button><canvas class="wave" aria-hidden="true"></canvas><span class="wave-time">0:00</span><audio preload="none" src="/api/audio-file?id=pm&name=pm.wav"></audio></div>';
        document.querySelector('.job-panel').prepend(d);
      });
      await page.waitForSelector('#wp canvas.wave[data-ready="1"]', { timeout: 8000 });
      const inked = await page.$eval('#wp canvas.wave', c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n / (d.length / 4); });
      assert.ok(inked > 0.05 && inked < 0.95, `players.js draws the waveform of a new .wave-player (${(inked * 100).toFixed(0)} % inked)`);
      await page.click('#wp .wave-play');
      await page.waitForTimeout(400);
      assert.strictEqual(await page.getAttribute('#wp .wave-play', 'aria-label'), 'Pause', 'Play becomes Pause');
      assert.ok(await page.$eval('#wp audio', a => !a.paused), 'the audio plays');
      await page.waitForTimeout(1200);
      assert.match((await page.textContent('#wp .wave-time')).trim(), /^0:0[1-2]/, 'the time follows playback');
      await page.click('#wp .wave-play');
      await page.waitForTimeout(200);
      assert.strictEqual(await page.getAttribute('#wp .wave-play', 'aria-label'), 'Play', 'Pause becomes Play again');
      await page.close();
    });
    await section('validate', async () => {
      const page = await open(1300);
      let posts = 0;
      page.on('request', r => { if (r.method() === 'POST' && /\/api\/(generate|audio)/.test(r.url())) posts++; });
      await page.fill('#prompt-input', '');
      await page.click('#generate-btn');
      await page.waitForTimeout(300);
      assert.strictEqual(await page.getAttribute('#prompt-input', 'aria-invalid'), 'true', 'an empty prompt marks #prompt-input aria-invalid="true"');
      assert.ok(await visible(page, '#prompt-input-error.field-error'), '#prompt-input-error (.field-error) is shown');
      assert.ok(((await page.textContent('#prompt-input-error')) || '').trim().length >= 5, 'the error says what is wrong');
      const ids = (await page.getAttribute('#prompt-input', 'aria-describedby') || '').split(/\s+/);
      assert.ok(ids.includes('prompt-input-error'), '#prompt-input aria-describedby names the error');
      assert.ok(await page.$eval('#prompt-input', el => (el.getAttribute('aria-describedby') || '').split(/\s+/).some(x => document.getElementById(x)?.classList.contains('field-hint'))), 'the hint stays in aria-describedby');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'prompt-input', 'focus moves to the field with the error');
      assert.strictEqual(posts, 0, 'nothing is sent while the prompt is empty');
      await page.keyboard.type('a fox');
      assert.notStrictEqual(await page.getAttribute('#prompt-input', 'aria-invalid'), 'true', 'typing clears aria-invalid');
      assert.strictEqual(await page.locator('#prompt-input-error').count(), 0, 'typing removes #prompt-input-error');
      assert.ok(!((await page.getAttribute('#prompt-input', 'aria-describedby')) || '').includes('prompt-input-error'), 'typing removes the error from aria-describedby');
      await page.close();
    });
    await section('validate2', async () => {
      const page = await open(1300);
      let posts = 0;
      page.on('request', r => { if (r.method() === 'POST' && /\/api\/(generate|audio)/.test(r.url())) posts++; });
      await page.click('.tab-btn[data-tab="music"]');
      await page.fill('#music-style', '');
      await page.click('#generate-btn-music');
      await page.waitForTimeout(300);
      assert.strictEqual(await page.getAttribute('#music-style', 'aria-invalid'), 'true', 'empty music style tags mark #music-style invalid');
      assert.ok(await visible(page, '#music-style-error.field-error'), '#music-style-error is shown');
      assert.strictEqual(posts, 0, 'nothing is sent for empty music tags');
      await page.click('.tab-btn[data-tab="sfx"]');
      await page.fill('#sfx-desc', '');
      await page.click('#generate-btn-sfx');
      await page.waitForTimeout(300);
      assert.strictEqual(await page.getAttribute('#sfx-desc', 'aria-invalid'), 'true', 'an empty sound description marks #sfx-desc invalid');
      await page.click('.tab-btn[data-tab="video"]');
      await page.fill('#video-prompt', '');
      await page.click('#generate-btn-video');
      await page.waitForTimeout(300);
      assert.strictEqual(await page.getAttribute('#video-prompt', 'aria-invalid'), 'true', 'an empty motion description marks #video-prompt invalid');
      assert.strictEqual(posts, 0, 'nothing is sent for empty sound or video');
      await page.close();
    });
    await section('segments', async () => {
      const page = await open(1300);
      await page.click('#advanced-details > summary');
      const n = await page.$eval('#rating-select', s => s.options.length);
      const radios = page.locator('#rating-group .segmented[role="radiogroup"] [role="radio"]');
      assert.strictEqual(await radios.count(), n, `rating has a .segmented radiogroup with one radio per option (${n})`);
      assert.ok(!(await page.isVisible('#rating-select')), 'the rating <select> itself is hidden');
      await page.click('#rating-group .segmented [role="radio"]:has-text("Sensitive")');
      assert.strictEqual(await page.$eval('#rating-select', s => s.value), 'sensitive', 'clicking Sensitive sets the select to sensitive');
      assert.strictEqual(await page.getAttribute('#rating-group .segmented [role="radio"]:has-text("Sensitive")', 'aria-checked'), 'true', 'Sensitive is aria-checked');
      assert.strictEqual(await page.getAttribute('#rating-group .segmented [role="radio"]:has-text("General")', 'aria-checked'), 'false', 'General is no longer checked');
      await page.click('.tab-btn[data-tab="video"]');
      const vr = page.locator('#panel-video .segmented[role="radiogroup"] [role="radio"]');
      assert.strictEqual(await vr.count(), 3, 'video resolution is a segmented control with 3 radios');
      await page.click('#panel-video .segmented [role="radio"]:has-text("Portrait")');
      assert.strictEqual(await page.$eval('#video-size', s => s.value), '704x1280', 'Portrait sets #video-size to 704x1280');
      await page.focus('#panel-video .segmented [role="radio"][aria-checked="true"]');
      await page.keyboard.press('ArrowLeft');
      assert.strictEqual(await page.$eval('#video-size', s => s.value), '832x480', 'ArrowLeft picks the previous option');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.getAttribute('aria-checked')), 'true', 'focus moves with the choice');
      await page.close();
    });
    await section('queue', async () => {
      const page = await open(1300);
      await page.evaluate(() => updateJob({ promptId: 'pq', kind: 'image', preset: 'portrait', prompt: 'waiting in line', seed: '11', created: Date.now() - 30e3, status: 'queued', progress: 0, images: [], position: 2 }));
      const info = page.locator('.job-card[data-prompt-id="pq"] .queue-info');
      assert.ok(await info.isVisible(), 'a queued card shows .queue-info');
      assert.match((await info.textContent()).trim(), /2nd in line/, 'it says 2nd in line');
      assert.ok(await visible(page, '.job-card[data-prompt-id="pq"] [data-act="cancel"]'), 'a queued card has Cancel');
      await page.evaluate(() => updateJob({ promptId: 'pq', kind: 'image', preset: 'portrait', prompt: 'waiting in line', seed: '11', created: Date.now() - 30e3, status: 'queued', progress: 0, images: [], position: 1 }));
      assert.match((await info.textContent()).trim(), /next|1st in line/i, 'position 1 says next (or 1st in line)');
      await page.close();
    });
    await section('elapsed', async () => {
      const page = await open(1300);
      await page.waitForSelector('.job-card[data-prompt-id="pr"] .queue-info .elapsed', { timeout: 8000 });
      const first = (await page.textContent('.job-card[data-prompt-id="pr"] .elapsed')).trim();
      assert.match(first, /^\d+:\d{2}$/, `a running card shows elapsed time as m:ss (got "${first}")`);
      const [m, s] = first.split(':').map(Number);
      assert.ok(m * 60 + s >= 60 && m * 60 + s < 600, `elapsed counts from the job's start (${first})`);
      await page.waitForTimeout(2200);
      assert.notStrictEqual((await page.textContent('.job-card[data-prompt-id="pr"] .elapsed')).trim(), first, 'elapsed time ticks');
      assert.ok(await visible(page, '.job-card[data-prompt-id="pr"] [data-act="cancel"]'), 'a running card has Cancel');
      await page.close();
    });
    await section('failed', async () => {
      const page = await open(1300);
      const reason = page.locator('.job-card[data-prompt-id="pe"] .fail-reason');
      assert.ok(await reason.isVisible(), 'a failed card shows .fail-reason');
      assert.strictEqual((await reason.textContent()).trim(), 'Ran out of GPU memory', 'out-of-memory tracebacks become one short line');
      assert.ok(((await reason.getAttribute('title')) || '').includes('CUDA out of memory'), 'the full error stays in the title');
      assert.strictEqual((await page.textContent('.job-card[data-prompt-id="pe2"] .fail-reason')).trim(), 'No GPU became free in time', 'other errors keep their last line, capitalised');
      for (const id of ['pe', 'pe2']) {
        for (const act of ['retry', 'delete']) {
          const b = page.locator(`.job-card[data-prompt-id="${id}"] .job-actions [data-act="${act}"]`);
          assert.ok(await b.first().isVisible(), `${id}: .job-actions has a visible ${act} button`);
          const name = await b.first().evaluate(el => (el.getAttribute('aria-label') || el.textContent || el.title).trim());
          assert.match(name, act === 'retry' ? /retry/i : /delete/i, `${id} ${act} button is named`);
        }
      }
      const long = await page.$$eval('.fail-reason', els => els.map(e => e.textContent.trim()).filter(t => t.length > 81));
      assert.deepStrictEqual(long, [], 'reasons are at most 80 characters');
      await page.close();
    });
    await section('redoapi', async () => {
      const page = await open(1300);
      await page.evaluate(() => redoJob('pm'));
      assert.strictEqual(await page.getAttribute('.tab-btn[data-tab="music"]', 'aria-selected'), 'true', 'redoJob of a music job opens the Music tab');
      assert.strictEqual(await page.inputValue('#music-style'), 'chiptune, upbeat', 'and puts its style tags back');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'generate-btn-music', 'and focuses Generate Music');
      await page.evaluate(() => redoJob('pv'));
      assert.strictEqual(await page.inputValue('#video-prompt'), 'the knight turns around', 'a video job fills #video-prompt');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'generate-btn-video', 'and focuses Generate Video');
      await page.evaluate(() => redoJob('pe2'));
      assert.strictEqual(await page.getAttribute('.tab-btn[data-tab="image"]', 'aria-selected'), 'true', 'an image job opens the Image tab');
      assert.strictEqual(await page.inputValue('#prompt-input'), 'a scene that never started', 'and fills the prompt');
      assert.strictEqual(await page.getAttribute('.preset-btn[data-preset="scene"]', 'aria-checked'), 'true', 'and picks its type');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'generate-btn', 'and focuses Generate');
      await page.close();
    });
    await section('retry', async () => {
      const page = await open(1300);
      await page.click('.tab-btn[data-tab="music"]');
      await page.click('.job-card[data-prompt-id="pe"] .job-actions [data-act="retry"]');
      await page.waitForTimeout(200);
      assert.strictEqual(await page.getAttribute('.tab-btn[data-tab="image"]', 'aria-selected'), 'true', 'Retry goes back to the Image tab');
      assert.strictEqual(await page.inputValue('#prompt-input'), 'a knight that ran out of memory', 'Retry puts the prompt back');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'generate-btn', 'Retry focuses Generate');
      assert.strictEqual(await page.getAttribute('.preset-btn[data-preset="portrait"]', 'aria-checked'), 'true', 'Retry picks the job\'s type');
      await page.close();
    });
    await section('audio', async () => {
      const page = await open(1300);
      const card = '.job-card[data-prompt-id="pm"]';
      assert.strictEqual(await page.locator(`${card} audio[controls]`).count(), 0, 'no native audio controls on the card');
      assert.ok(await visible(page, `${card} .wave-player`), 'the music card has a .wave-player');
      assert.strictEqual(await page.getAttribute(`${card} .wave-play`, 'aria-label'), 'Play', 'the play button is labelled Play');
      await page.waitForSelector(`${card} canvas.wave[data-ready="1"]`, { timeout: 8000 });
      const inked = await page.$eval(`${card} canvas.wave`, c => { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 3; i < d.length; i += 4) if (d[i] > 0) n++; return n / (d.length / 4); });
      assert.ok(inked > 0.05 && inked < 0.95, `the waveform is drawn (${(inked * 100).toFixed(0)} % of the canvas inked)`);
      await page.click(`${card} .wave-play`);
      await page.waitForTimeout(400);
      assert.strictEqual(await page.getAttribute(`${card} .wave-play`, 'aria-label'), 'Pause', 'playing turns the button into Pause');
      assert.ok(await page.$eval(`${card} .wave-player audio`, a => !a.paused), 'the audio plays');
      await page.click(`${card} .wave-play`);
      assert.ok(await page.$eval(`${card} .wave-player audio`, a => a.paused), 'Pause pauses it');
      const box = await page.locator(`${card} canvas.wave`).boundingBox();
      await page.mouse.click(box.x + box.width * 0.75, box.y + box.height / 2);
      await page.waitForTimeout(200);
      const t = await page.$eval(`${card} .wave-player audio`, a => a.currentTime);
      assert.ok(t > 1.2 && t < 1.8, `a click at 3/4 of the waveform seeks to about 1.5 s (got ${t.toFixed(2)})`);
      assert.match((await page.textContent(`${card} .wave-time`)).trim(), /^\d+:\d{2}/, 'the time shows as m:ss');
      const dl = await page.$$eval(`${card} .job-actions a[download]`, as => as.map(a => a.getAttribute('href')));
      assert.ok(dl.length === 2 && dl.every(h => h.includes('download=1')), 'two download links (OGG and WAV)');
      await page.close();
    });
    await section('video', async () => {
      const page = await open(1300);
      const card = '.job-card[data-prompt-id="pv"]';
      const v = await page.$eval(`${card} video`, el => ({ src: el.getAttribute('src') || '', preload: el.getAttribute('preload'), inline: el.hasAttribute('playsinline'), controls: el.hasAttribute('controls') }));
      assert.ok(v.src.endsWith('#t=0.1'), `the video shows its first frame as poster (src ends with #t=0.1: ${v.src})`);
      assert.strictEqual(v.preload, 'metadata', 'preload="metadata"');
      assert.ok(v.inline && v.controls, 'playsinline and controls');
      const loop = page.locator(`${card} [data-act="loop"]`);
      assert.strictEqual(await loop.getAttribute('aria-pressed'), 'false', 'a Loop toggle, off at first');
      await loop.click();
      assert.strictEqual(await loop.getAttribute('aria-pressed'), 'true', 'Loop toggles on');
      assert.ok(await page.$eval(`${card} video`, el => el.loop), 'the video loops');
      const dl = await page.$$eval(`${card} .job-actions a[download]`, as => as.map(a => a.getAttribute('href')));
      assert.ok(dl.length === 1 && dl[0].includes('download=1'), 'one download link');
      await page.close();
    });
    await section('controls', async () => {
      const page = await open(1300);
      const h = await page.$$eval('.job-card[data-prompt-id="p0"] .job-actions .act-btn, .job-card[data-prompt-id="pm"] .job-actions .act-btn, .job-card[data-prompt-id="pv"] .job-actions .act-btn, .job-card[data-prompt-id="pe"] .job-actions .act-btn',
        bs => [...new Set(bs.map(b => Math.round(b.getBoundingClientRect().height)))]);
      assert.strictEqual(h.length, 1, `card controls share one height (got ${h.join(', ')} px)`);
      await page.close();
    });
    await section('toast', async () => {
      const page = await open(1300);
      await page.click('.job-card[data-prompt-id="p1"] [data-act="delete"]');
      const t = page.locator('.toast-stack .toast[role="status"]');
      assert.ok(await t.first().isVisible(), 'deleting shows a .toast[role=status] in .toast-stack');
      assert.strictEqual(await page.locator('.undo-toast').count(), 0, 'the old .undo-toast is gone');
      assert.strictEqual(await page.$eval('.toast-stack', s => getComputedStyle(s).position), 'fixed', '.toast-stack is fixed');
      await page.evaluate(() => toast('Something went wrong', { kind: 'error' }));
      const err = page.locator('.toast-stack .toast[role="alert"]');
      assert.ok(await err.first().isVisible(), 'toast(msg, {kind: "error"}) shows a .toast[role=alert]');
      const [a, b] = [await t.first().boundingBox(), await err.first().boundingBox()];
      assert.ok(a.y + a.height <= b.y + 1 || b.y + b.height <= a.y + 1, 'two toasts stack without overlapping');
      await t.first().locator('button:has-text("Undo")').click();
      assert.ok(await visible(page, '.job-card[data-prompt-id="p1"]'), 'Undo brings the card back');
      assert.strictEqual(await page.locator('.toast-stack .toast[role="status"]').count(), 0, 'Undo removes its toast');
      await page.close();
    });
    await section('focus', async () => {
      for (const [scheme, want] of [['dark', 'rgb(243, 148, 31)'], ['light', 'rgb(92, 57, 142)']]) {
        const page = await open(1300, { scheme });
        await page.mouse.click(5, 300);
        const seen = {};
        for (let i = 0; i < 90; i++) {
          await page.keyboard.press('Tab');
          const f = await page.evaluate(() => {
            const el = document.activeElement; if (!el || el === document.body) return null;
            const cs = getComputedStyle(el);
            const kind = el.matches('.tab-btn') ? 'tab' : el.matches('.chip') ? 'chip' : el.matches('.job-card') ? 'card' : el.matches('.act-btn') ? 'act' : el.matches('.seg-btn') ? 'seg' : el.matches('.preset-btn') ? 'preset' : el.closest('header') ? 'header' : 'other';
            return { kind, style: cs.outlineStyle, width: parseFloat(cs.outlineWidth), color: cs.outlineColor, name: el.tagName + '.' + el.className };
          });
          if (!f) continue;
          if (!seen[f.kind]) seen[f.kind] = f;
          assert.ok(f.style !== 'none' && f.width >= 2, `${scheme}: ${f.name} has a 2px focus ring (got ${f.style} ${f.width})`);
        }
        for (const k of ['tab', 'preset', 'chip', 'card']) {
          assert.ok(seen[k], `${scheme}: Tab reaches a ${k}`);
          assert.strictEqual(seen[k].color, want, `${scheme}: ${k} focus ring is ${want}`);
        }
        if (seen.header) assert.strictEqual(seen.header.color, 'rgb(243, 148, 31)', `${scheme}: header controls (purple header) ring in orange`);
        await page.close();
      }
    });
    await section('taborder', async () => {
      const page = await open(1300);
      assert.deepStrictEqual(await page.$$eval('[tabindex]', els => els.filter(e => e.tabIndex > 0).map(e => e.outerHTML.slice(0, 60))), [], 'no positive tabindex');
      const order = [];
      for (let i = 0; i < 70; i++) {
        await page.keyboard.press('Tab');
        order.push(await page.evaluate(() => { const el = document.activeElement; return el.closest('header') ? 'header' : el.matches('.tab-btn') ? 'tab' : el.id === 'prompt-input' ? 'prompt' : el.id === 'library-search' ? 'search' : el.matches('.job-card') ? 'card' : 'x'; }));
      }
      const first = k => order.indexOf(k);
      assert.strictEqual(order[0], 'header', 'the first Tab lands in the header');
      assert.ok(first('tab') >= 0 && first('tab') < first('prompt'), 'tabs come before the prompt');
      assert.ok(first('search') >= 0 && first('search') < first('card'), 'the library search comes before the first card');
      await page.close();
    });
    await section('filters', async () => {
      const page = await open(1300);
      const n = (sel) => page.$eval(`${sel} b`, el => Number(el.textContent));
      const total = await n('.chip[data-filter="all"]');
      assert.strictEqual(total, await page.$$eval('.job-card', c => c.length), 'All counts every card');
      const failed = await n('.chip[data-state="failed"]');
      await page.click('.chip[data-state="failed"]');
      assert.strictEqual(await page.$$eval('.job-card', c => c.filter(x => x.offsetParent).length), failed, 'Failed shows the failed ones');
      await page.click('.chip[data-filter="audio"]');
      assert.ok(await visible(page, '#library-none'), 'nothing matches: the page says so');
      assert.ok(!(await page.isVisible('[data-act="clear-failed"]')), 'Clear failed never reaches cards the filter hides');
      await page.click('#library-none button');
      assert.strictEqual(await n('.chip[data-filter="all"]'), total, 'Show all brings every card back');
      await page.close();
    });
    await section('themes', async () => {
      const page = await open(1300);
      for (const theme of ['light', 'dark', 'kompas-light', 'kompas-dark']) {
        await page.evaluate(t => kkTheme.set(t), theme);
        await page.waitForTimeout(400);   // colours fade
        const bad = await page.evaluate(`(${LOW_CONTRAST})()`);
        assert.strictEqual(bad.length, 0, `${theme}: ${bad.slice(0, 4).join(', ')}`);
      }
      await page.close();
    });
    await section('keys', async () => {
      const page = await open(1300);
      await page.focus('#prompt-input');
      await page.keyboard.press('Control+k');
      assert.strictEqual(await page.evaluate(() => document.activeElement?.id), 'library-search', 'Ctrl+K focuses #library-search, even from the prompt');
      assert.ok(await page.$eval('#library-search', el => (el.labels && el.labels.length) || el.getAttribute('aria-label')), 'the search has a label');
      await page.keyboard.type('fox');
      await page.waitForTimeout(250);
      assert.ok(await visible(page, '.job-card[data-prompt-id="p2"]'), 'the fox card stays');
      assert.ok(!(await page.isVisible('.job-card[data-prompt-id="p0"]')), 'the knight card hides');
      assert.ok(!(await page.isVisible('.job-card[data-prompt-id="pm"]')), 'the music card hides');
      await page.click('.chip[data-filter="audio"]');
      await page.click('.chip[data-filter="all"]');
      assert.ok(!(await page.isVisible('.job-card[data-prompt-id="p0"]')), 'the search still applies after changing the type filter');
      await page.focus('#library-search');
      await page.keyboard.press('Escape');
      assert.strictEqual(await page.inputValue('#library-search'), '', 'Escape clears the search');
      assert.ok(await visible(page, '.job-card[data-prompt-id="p0"]'), 'every card is back');
      await page.close();
    });
    await section('keymap', async () => {
      const page = await open(1300);
      await page.focus('#prompt-input');
      await page.keyboard.type('what?');
      assert.ok(!(await page.isVisible('#keymap')), 'typing ? in a field does not open the keyboard map');
      await page.mouse.click(5, 300);
      await page.keyboard.press('Shift+Slash');
      assert.ok(await visible(page, '#keymap'), '? opens #keymap');
      assert.ok(await page.$eval('#keymap', d => d.tagName === 'DIALOG' || d.getAttribute('role') === 'dialog'), '#keymap is a dialog');
      const text = await page.textContent('#keymap');
      assert.ok(/Ctrl\s*\+\s*K/i.test(text) && /Esc/i.test(text), 'the map lists Ctrl+K and Esc');
      await page.keyboard.press('Escape');
      assert.ok(!(await page.isVisible('#keymap')), 'Escape closes it');
      await page.close();
    });
    await section('contrast', async () => {
      for (const scheme of ['dark', 'light']) {
        const page = await open(1300, { scheme });
        await page.evaluate(() => toast('Saved', {}));
        const bad = new Set();
        for (const tab of ['image', 'refine', 'video', 'music', 'sfx']) {
          await page.click(`.tab-btn[data-tab="${tab}"]`);
          await page.$$eval('.tab-panel.active details', ds => ds.forEach(d => { d.open = true; }));
          await page.waitForTimeout(250);
          for (const b of await page.evaluate(`(${LOW_CONTRAST})()`)) bad.add(b);
        }
        await page.click('.tab-btn[data-tab="image"]');
        await page.fill('#prompt-input', '');
        await page.click('#generate-btn');
        await page.click('.job-card[data-prompt-id="p0"]', { position: { x: 100, y: 230 } });
        await page.waitForTimeout(300);
        for (const b of await page.evaluate(`(${LOW_CONTRAST})()`)) bad.add(b);
        await page.keyboard.press('Escape');
        await page.mouse.click(5, 300);
        await page.keyboard.press('Shift+Slash');
        await page.waitForTimeout(200);
        for (const b of await page.evaluate(`(${LOW_CONTRAST})(document.getElementById('keymap'))`)) bad.add(b);
        assert.deepStrictEqual([...bad].slice(0, 12), [], `${scheme}: text under WCAG AA`);
        await page.close();
      }
    });
    await section('phone', async () => {
      for (const scheme of ['light', 'dark']) {
        const page = await open(390, { scheme, height: 800, isMobile: true, hasTouch: true });
        const wide = async what => {
          const w = await page.evaluate(() => Math.max(document.documentElement.scrollWidth, document.body.scrollWidth));
          assert.ok(w <= 390, `${scheme} 390 px: ${what} is ${w} px wide`);
        };
        for (const tab of ['image', 'refine', 'video', 'music', 'sfx']) {
          await page.click(`.tab-btn[data-tab="${tab}"]`);
          await page.$$eval('.tab-panel.active details', ds => ds.forEach(d => { d.open = true; }));
          await page.waitForTimeout(200);
          await wide(`the ${tab} tab`);
        }
        await page.evaluate(() => toast('A longer message that has to wrap on a narrow phone screen', { action: 'Undo' }));
        await wide('a toast');
        await page.click('.job-card[data-prompt-id="pm"]', { position: { x: 20, y: 20 } });
        await page.waitForTimeout(250);
        await wide('the drawer');
        await page.keyboard.press('Escape');
        await page.evaluate(() => document.getElementById('keymap')?.showModal?.());
        await page.waitForTimeout(200);
        await wide('the keyboard map');
        await page.close();
      }
    });
    await section('polish', async () => {
      const page = await open(1300);
      const card = '.job-card[data-prompt-id="pm"]';
      const icons = await page.$eval(`${card} .wave-play`, b => ({ play: getComputedStyle(b.querySelector('.i-play')).display, pause: getComputedStyle(b.querySelector('.i-pause')).display }));
      assert.ok(icons.play !== 'none' && icons.pause === 'none', `a paused player shows only the play icon (${JSON.stringify(icons)})`);
      const wide = await page.$eval(card, c => c.querySelector('canvas.wave').getBoundingClientRect().width / c.getBoundingClientRect().width);
      assert.ok(wide >= 0.5, `the waveform uses at least half the card's width (${(wide * 100).toFixed(0)} %)`);
      await page.mouse.click(5, 300);
      await page.keyboard.press('Shift+Slash');
      await page.waitForTimeout(300);
      const box = await page.locator('#keymap').boundingBox();
      assert.ok(Math.abs(box.x - (1300 - box.x - box.width)) < 4, `the keyboard map is centred (left ${Math.round(box.x)} px, right ${Math.round(1300 - box.x - box.width)} px)`);
      await page.close();
    });
  } finally {
    await browser.close();
    srv.close(); stub.close();
  }
  const pageErrors = [...new Set(errors)];
  if (pageErrors.length) { console.log(`ux2 page errors: FAILED ${pageErrors.slice(0, 3).join(' | ')}`); failures.push('pageerrors'); }
  console.log(failures.length ? `e2e ux2: FAILED ${failures.join(',')}` : 'e2e ux2: ok');
  process.exit(failures.length ? 1 : 0);
})().catch(e => { console.log(`e2e ux2: FAILED ${e.message}`); process.exit(1); });
