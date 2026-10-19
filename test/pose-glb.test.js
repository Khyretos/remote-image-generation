// STU-PE2: public/js/pose/glb.js (binary glTF container), written before the code.
const test = require('node:test');
const assert = require('node:assert');
const GLB = require('../public/js/pose/glb.js');


test('glb pack: header, space-padded JSON chunk, zero-padded BIN chunk, unpack round trip', () => {
  const json = { asset: { version: '2.0' }, a: 'xy' };
  const bin = new Uint8Array([1, 2, 3, 4, 5]);
  const out = GLB.pack(json, bin);
  assert.ok(out instanceof Uint8Array);
  const dv = new DataView(out.buffer, out.byteOffset, out.byteLength);
  assert.strictEqual(dv.getUint32(0, true), 0x46546c67, 'magic glTF');
  assert.strictEqual(dv.getUint32(4, true), 2, 'version');
  assert.strictEqual(dv.getUint32(8, true), out.length, 'total length');
  assert.strictEqual(out.length % 4, 0);
  const jl = dv.getUint32(12, true);
  assert.strictEqual(dv.getUint32(16, true), 0x4e4f534a, 'JSON chunk type');
  assert.strictEqual(jl % 4, 0);
  const text = new TextDecoder().decode(out.subarray(20, 20 + jl));
  assert.deepStrictEqual(JSON.parse(text), json);
  assert.ok(/^[^ ]* *$/.test(text.slice(JSON.stringify(json).length)), 'padded with spaces');
  const bl = dv.getUint32(20 + jl, true);
  assert.strictEqual(dv.getUint32(24 + jl, true), 0x004e4942, 'BIN chunk type');
  assert.strictEqual(bl, 8);
  assert.deepStrictEqual([...out.subarray(28 + jl, 28 + jl + 8)], [1, 2, 3, 4, 5, 0, 0, 0]);
  const back = GLB.unpack(out);
  assert.deepStrictEqual(back.json, json);
  assert.deepStrictEqual([...back.bin.subarray(0, 5)], [1, 2, 3, 4, 5]);
  const noBin = GLB.pack({ asset: { version: '2.0' } }, new Uint8Array(0));
  assert.strictEqual(new DataView(noBin.buffer, noBin.byteOffset).getUint32(8, true), noBin.length);
  assert.strictEqual(noBin.length, 12 + 8 + new DataView(noBin.buffer, noBin.byteOffset).getUint32(12, true), 'no BIN chunk when bin is empty');
  assert.throws(() => GLB.unpack(new Uint8Array(12)), /not a glb/);
});
