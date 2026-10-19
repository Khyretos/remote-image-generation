// STU-PE3: public/js/pose/partmap.js, the part-colour map of the mannequin (the owner, 2026-10-19: "colour-coded body
// parts so the image generator knows which part goes where"). Every body part gets one flat colour, the nearest
// shape wins per pixel, the background stays black. Written before the code.
const test = require('node:test');
const assert = require('node:assert');
const FK = require('../public/js/pose/fk.js');
const OPS = require('../public/js/pose/ops.js');
const P = require('../public/js/pose/project.js');
const R = require('../public/js/pose/raster.js');
const DEPTH = require('../public/js/pose/depth.js');
const PM = require('../public/js/pose/partmap.js');

const px = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [...img.data.slice(i, i + 3)]; };
const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];

const PARTS = ['head', 'neck', 'chest', 'abdomen', 'pelvis',
  'l_upper_arm', 'l_forearm', 'l_hand', 'r_upper_arm', 'r_forearm', 'r_hand',
  'l_thigh', 'l_shin', 'l_foot', 'r_thigh', 'r_shin', 'r_foot'];

test('PARTS lists 17 body parts in order, each with a distinct colour and a label', () => {
  assert.deepStrictEqual(PM.PARTS.map((p) => p.part), PARTS);
  const seen = new Set();
  for (const p of PM.PARTS) {
    assert.strictEqual(p.rgb.length, 3, p.part);
    assert.ok(p.rgb.every((v) => Number.isInteger(v) && v >= 0 && v <= 255), p.part);
    assert.ok(p.rgb.some((v) => v > 0), `${p.part} is not black`);
    assert.strictEqual(typeof p.label, 'string');
    seen.add(p.rgb.join(','));
  }
  assert.strictEqual(seen.size, 17);
  assert.deepStrictEqual(PM.colorOf('l_forearm'), PM.PARTS[6].rgb);
  assert.strictEqual(PM.colorOf('tail'), null);
});

test('every depth shape names a known part', () => {
  const prims = DEPTH.primitives(FK.solve(FK.defaultPose()));
  for (const p of prims) assert.ok(PARTS.includes(p.part), `shape part ${p.part}`);
  for (const part of PARTS) assert.ok(prims.some((p) => p.part === part), `a shape for ${part}`);
});

test('render: flat part colours at the right places, black background, only palette colours', () => {
  const w = FK.solve(FK.defaultPose());
  const view = P.makeView({ width: 256, height: 384 }, w);
  const img = R.create(256, 384);
  const t = Date.now();
  assert.strictEqual(PM.render(view, w, img), img);
  assert.ok(Date.now() - t < 3000, 'renders in under 3 s');
  assert.deepStrictEqual(px(img, 1, 1), [0, 0, 0]);
  const at = (joint) => P.toScreen(view, w.pos[joint]);
  assert.deepStrictEqual(px(img, ...at('chest')), PM.colorOf('chest'));
  assert.deepStrictEqual(px(img, ...mid(at('l_knee'), at('l_ankle'))), PM.colorOf('l_shin'));
  assert.deepStrictEqual(px(img, ...mid(at('r_hip'), at('r_knee'))), PM.colorOf('r_thigh'));
  assert.deepStrictEqual(px(img, ...mid(at('l_elbow'), at('l_wrist'))), PM.colorOf('l_forearm'));
  const head = P.toScreen(view, [w.pos.head[0], w.pos.head[1], w.pos.head[2] + 0.06]);
  assert.deepStrictEqual(px(img, ...head), PM.colorOf('head'));
  const allowed = new Set(['0,0,0', ...PM.PARTS.map((p) => p.rgb.join(','))]);
  const used = new Set();
  for (let i = 0; i < img.data.length; i += 4) {
    const k = `${img.data[i]},${img.data[i + 1]},${img.data[i + 2]}`;
    assert.ok(allowed.has(k), `pixel ${i / 4} has ${k}`);
    used.add(k);
  }
  assert.ok(used.size >= 15, `at least 15 parts visible, got ${used.size - 1}`);
});

test('the nearest shape wins: a forearm bent forward covers the chest', () => {
  const pose = OPS.apply(FK.defaultPose(), [
    { op: 'set_joint', joint: 'l_shoulder', bend: 0, side: -60 },
    { op: 'set_joint', joint: 'l_elbow', bend: 110 },
  ]).pose;
  const w = FK.solve(pose);
  const view = P.makeView({ width: 256, height: 384 }, FK.solve(FK.defaultPose()));
  const img = PM.render(view, w, R.create(256, 384));
  const depth = DEPTH.render(view, w, R.create(256, 384));
  // where the forearm is drawn, it must be the nearest thing: compare with the depth picture of the same pose
  const a = P.toScreen(view, w.pos.l_elbow), b = P.toScreen(view, w.pos.l_wrist);
  const m = mid(a, b);
  assert.deepStrictEqual(px(img, ...m), PM.colorOf('l_forearm'));
  assert.ok(px(depth, ...m)[0] > 0);
});

test('legend: one entry per part that is visible in the picture, in PARTS order', () => {
  const w = FK.solve(FK.defaultPose());
  const view = P.makeView({ width: 128, height: 192 }, w);
  const img = PM.render(view, w, R.create(128, 192));
  const lg = PM.legend(img);
  assert.ok(lg.length >= 15);
  assert.deepStrictEqual(Object.keys(lg[0]), ['part', 'label', 'rgb', 'pixels']);
  const order = lg.map((e) => PARTS.indexOf(e.part));
  assert.deepStrictEqual(order, order.slice().sort((x, y) => x - y));
  assert.ok(lg.every((e) => e.pixels > 0));
  const total = lg.reduce((s, e) => s + e.pixels, 0);
  let lit = 0;
  for (let i = 0; i < img.data.length; i += 4) if (img.data[i] || img.data[i + 1] || img.data[i + 2]) lit++;
  assert.strictEqual(total, lit);
});
