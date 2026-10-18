// STU-UX2: Lighthouse accessibility score of the Studio page, dark and light, phone (390 px) and desktop (1300 px).
// Every run must reach 95. Run: LH=/path/to/node_modules/with/lighthouse test/e2e/run.sh lighthouse
// (run.sh mounts $LH at /lh/node_modules). Uses the same seeded library as ux2.e2e.js, with the stub Kompanion.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const zlib = require('node:zlib');
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');

const MIN = 95;
const USER = 'a_b.c';

function png(w, h) {
  const raw = Buffer.alloc((w * 3 + 1) * h, 120);
  for (let y = 0; y < h; y++) raw[y * (w * 3 + 1)] = 0;
  const chunk = (type, data) => {
    const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type), data]);
    const crc = Buffer.alloc(4); crc.writeUInt32BE(zlib.crc32(td));
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(w, 0); ihdr.writeUInt32BE(h, 4); ihdr[8] = 8; ihdr[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

function seed() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-data-'));
  const gen = fs.mkdtempSync(path.join(os.tmpdir(), 'lh-gen-'));
  const now = Date.now();
  const sub = `${USER}/portrait`;
  fs.mkdirSync(path.join(gen, 'images', sub), { recursive: true });
  const jobs = ['silver haired knight, purple cloak', 'fox girl with orange scarf'].map((prompt, i) => {
    fs.writeFileSync(path.join(gen, 'images', sub, `s${i}.png`), png(64, 64));
    return { promptId: `p${i}`, kind: 'image', user: USER, preset: 'portrait', prompt, seed: String(i), created: now - (i + 1) * 3600e3, status: 'done', progress: 1, images: [{ filename: `s${i}.png`, subfolder: sub }], finished: true, imported: false };
  });
  jobs.push({ promptId: 'pe', kind: 'image', user: USER, preset: 'portrait', prompt: 'a failed one', seed: '7', created: now - 9 * 3600e3, status: 'error', progress: 0, images: [], finished: true, error: 'RuntimeError: CUDA out of memory', imported: false });
  jobs.push({ promptId: 'pr', kind: 'image', user: USER, preset: 'scene', prompt: 'still running', seed: '8', created: now - 65e3, status: 'running', progress: 0.4, images: [], finished: false, kompanionId: 'kr1' });
  fs.writeFileSync(path.join(data, 'jobs.json'), JSON.stringify(jobs));
  return { data, gen };
}

(async () => {
  const stub = http.createServer((req, res) => {
    res.setHeader('Content-Type', 'application/json');
    if (req.url === '/api/studio/service/workflows') return res.end('[]');
    if (req.url === '/api/studio/target/service') return res.end(JSON.stringify({ target: 'auto', choices: [] }));
    if (req.url.startsWith('/api/studio/service/mine')) return res.end('[]');
    if (req.url.startsWith('/api/studio/service/runs/kr1')) return res.end(JSON.stringify({ id: 'kr1', state: 'running', progress: 0.4, outputs: [] }));
    res.statusCode = 404; res.end('{}');
  });
  await new Promise(r => stub.listen(0, '127.0.0.1', r));
  process.env.KOMPANION_URL = `http://127.0.0.1:${stub.address().port}`;
  process.env.KOMPANION_STUDIO_TOKEN = 't';
  process.env.COMFY_URL = process.env.MUSIC_URL = process.env.SFX_URL = process.env.KOMPANION_URL;
  const s = seed();
  process.env.DATA_DIR = s.data;
  process.env.GENERATED_DIR = s.gen;
  const { app, loadJobs } = require('../../server');
  await loadJobs();
  const srv = app.listen(0, '127.0.0.1');
  await new Promise(r => srv.once('listening', r));
  const url = `http://127.0.0.1:${srv.address().port}/`;
  const { default: lighthouse } = await import('/lh/node_modules/lighthouse/core/index.js');

  const fails = [];
  let port = 9333;
  for (const scheme of ['dark', 'light']) {
    for (const [form, width] of [['mobile', 390], ['desktop', 1300]]) {
      port++;
      const browser = await chromium.launch({ args: [`--remote-debugging-port=${port}`, `--blink-settings=preferredColorScheme=${scheme === 'dark' ? 0 : 1}`] });
      try {
        const r = await lighthouse(url, { port, output: 'json', logLevel: 'error', onlyCategories: ['accessibility'], extraHeaders: { 'X-Forwarded-Email': 'a@b.c' } }, {
          extends: 'lighthouse:default',
          settings: { formFactor: form, screenEmulation: { mobile: form === 'mobile', width, height: form === 'mobile' ? 800 : 900, deviceScaleFactor: 1, disabled: false }, throttlingMethod: 'provided' }
        });
        const score = Math.round(r.lhr.categories.accessibility.score * 100);
        const failed = Object.values(r.lhr.audits).filter(a => a.score === 0 && a.scoreDisplayMode === 'binary').map(a => {
          const items = (a.details?.items || []).slice(0, 3).map(i => i.node?.selector || i.node?.snippet || '').filter(Boolean);
          return `${a.id}${items.length ? ' [' + items.join(' | ') + ']' : ''}`;
        });
        console.log(`lighthouse ${scheme} ${width}: ${score}${failed.length ? ' failing: ' + failed.join('; ') : ''}`);
        if (score < MIN) fails.push(`${scheme} ${width} (${score})`);
      } finally {
        await browser.close();
      }
    }
  }
  srv.close(); stub.close();
  console.log(fails.length ? `e2e lighthouse: FAILED ${fails.join(', ')} under ${MIN}` : 'e2e lighthouse: ok');
  process.exit(fails.length ? 1 : 0);
})().catch(e => { console.log(`e2e lighthouse: FAILED ${e.message}`); process.exit(1); });
