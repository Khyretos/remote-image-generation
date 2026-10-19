// STU-PE1: the pose renders for ControlNet: project.js (camera, OpenPose keypoints and JSON), raster.js (pixels, PNG),
// draw-openpose.js (the OpenPose picture) and depth.js (the depth picture of the mannequin). Written before the code.
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const R = require('../public/js/pose/raster.js');

const rest = () => FK.solve(FK.defaultPose());
const px = (img, x, y) => { const i = (Math.round(y) * img.width + Math.round(x)) * 4; return [...img.data.slice(i, i + 3)]; };
const near = (a, b, eps = 1e-6) => a.forEach((x, i) => assert.ok(Math.abs(x - b[i]) < eps, `index ${i}: expected ${b[i]} got ${x}`));

test('raster: polygons, circles and lines fill pixel centres', () => {
  const img = R.create(20, 10);
  assert.strictEqual(img.data.length, 800);
  assert.deepStrictEqual([...img.data.slice(0, 4)], [0, 0, 0, 255]);
  R.fillPolygon(img, [[2, 2], [6, 2], [6, 6], [2, 6]], [255, 0, 0]);
  let red = 0;
  for (let i = 0; i < 200; i++) if (img.data[i * 4] === 255) red++;
  assert.strictEqual(red, 16);
  assert.deepStrictEqual(px(img, 2, 2), [255, 0, 0]);
  assert.deepStrictEqual(px(img, 6, 6), [0, 0, 0]);
  const c = R.create(40, 40, [9, 9, 9]);
  R.fillCircle(c, 20, 20, 10, [0, 0, 255]);
  let blue = 0;
  for (let i = 0; i < 1600; i++) if (c.data[i * 4 + 2] === 255) blue++;
  assert.ok(Math.abs(blue - Math.PI * 100) < 12, `circle pixels ${blue}`);
  assert.deepStrictEqual(px(c, 0, 0), [9, 9, 9]);
  const l = R.create(30, 30);
  R.thickLine(l, 5, 15, 25, 15, 4, [0, 255, 0]);
  assert.deepStrictEqual(px(l, 15, 14), [0, 255, 0]);
  assert.deepStrictEqual(px(l, 15, 18), [0, 0, 0]);
  assert.deepStrictEqual(px(l, 2, 15), [0, 0, 0], 'no caps past the ends');
});

test('encodePNG writes a valid RGBA PNG', () => {
  const img = R.create(3, 2, [10, 20, 30]);
  const png = Buffer.from(R.encodePNG(img, zlib.deflateSync));
  assert.deepStrictEqual([...png.slice(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
  assert.strictEqual(png.toString('latin1', 12, 16), 'IHDR');
  assert.strictEqual(png.readUInt32BE(16), 3);
  assert.strictEqual(png.readUInt32BE(20), 2);
  assert.deepStrictEqual([...png.slice(24, 29)], [8, 6, 0, 0, 0]);
  // the IHDR CRC (zlib's crc32 over type + data)
  assert.strictEqual(png.readUInt32BE(29), zlib.crc32(png.slice(12, 29)));
  const idat = png.indexOf('IDAT');
  const len = png.readUInt32BE(idat - 4);
  const raw = zlib.inflateSync(png.slice(idat + 4, idat + 4 + len));
  assert.deepStrictEqual([...raw.slice(0, 5)], [0, 10, 20, 30, 255]);
  assert.strictEqual(raw.length, 2 * (1 + 3 * 4));
  assert.strictEqual(png.toString('latin1', png.length - 8, png.length - 4), 'IEND');
});
