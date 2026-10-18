// STU-R2: lib/refine.js turns the Refine form into a Kompanion refine run (type, prompt, params,
// rating) and refuses what the step cannot take (written before the code).
const test = require('node:test');
const assert = require('node:assert');
const { refineRequest, ACTIONS } = require('../lib/refine');

const none = { hasMask: false, hasFace: false };

test('each action names its Kompanion type', () => {
  assert.deepStrictEqual(Object.keys(ACTIONS).slice(0, 5), ['4k', 'change', 'repaint', 'chibi', 'parts']);
  assert.strictEqual(refineRequest({ action: '4k' }, none).type, 'refine-4k');
  assert.strictEqual(refineRequest({ action: 'change', prompt: 'red' }, none).type, 'refine-change');
  assert.strictEqual(refineRequest({ action: 'repaint', prompt: 'helmet' }, { hasMask: true, hasFace: false }).type, 'refine-repaint');
  assert.strictEqual(refineRequest({ action: 'chibi' }, none).type, 'refine-chibi');
  assert.strictEqual(refineRequest({ action: 'parts' }, none).type, 'refine-parts');
  assert.throws(() => refineRequest({ action: 'x' }, none), { message: 'Pick what to do with the picture.' });
});

test('prompts: defaults where a step needs none, required where it says what changes', () => {
  assert.strictEqual(refineRequest({ action: '4k', prompt: '  ' }, none).prompt, 'same picture');
  assert.strictEqual(refineRequest({ action: 'parts' }, none).prompt, 'parts');
  assert.strictEqual(refineRequest({ action: 'chibi' }, none).prompt, 'chibi version');
  assert.strictEqual(refineRequest({ action: 'chibi', prompt: ' 1boy, moustache ' }, none).prompt, '1boy, moustache');
  assert.throws(() => refineRequest({ action: 'change', prompt: '' }, none), { message: 'Say what should change.' });
  assert.throws(() => refineRequest({ action: 'repaint' }, { hasMask: true, hasFace: false }), { message: 'Say what should change.' });
  assert.throws(() => refineRequest({ action: 'change', prompt: 'a'.repeat(2001) }, none), { message: 'Keep the description under 2000 characters.' });
});

test('params: only the step own ones, as numbers in range', () => {
  assert.deepStrictEqual(refineRequest({ action: 'change', prompt: 'red', strength: '0.7', keep: '0.5', size: '4096' }, none).params, { strength: 0.7, keep: 0.5 });
  assert.deepStrictEqual(refineRequest({ action: '4k', size: '4096' }, none).params, { size: 4096 });
  assert.deepStrictEqual(refineRequest({ action: '4k', size: '' }, none).params, {});
  assert.deepStrictEqual(refineRequest({ action: 'parts', head: '120' }, none).params, { head: 120 });
  assert.deepStrictEqual(refineRequest({ action: 'chibi', likeness: 0.4 }, none).params, { likeness: 0.4 });
  assert.throws(() => refineRequest({ action: '4k', size: '5000' }, none), { message: 'size must be between 2048 and 4096.' });
  assert.throws(() => refineRequest({ action: '4k', size: '3000.5' }, none), { message: 'size must be between 2048 and 4096.' });
  assert.throws(() => refineRequest({ action: 'change', prompt: 'red', strength: 'lots' }, none), { message: 'strength must be between 0.2 and 1.' });
  assert.throws(() => refineRequest({ action: 'repaint', prompt: 'x', strength: '0.1' }, { hasMask: true, hasFace: false }), { message: 'strength must be between 0.3 and 1.' });
});

test('mask and face photo only for Repaint, mask required there', () => {
  assert.throws(() => refineRequest({ action: 'repaint', prompt: 'helmet' }, none), { message: 'Paint the area to change.' });
  assert.throws(() => refineRequest({ action: 'change', prompt: 'red' }, { hasMask: true, hasFace: false }), { message: 'Only Repaint takes a painted area.' });
  assert.throws(() => refineRequest({ action: 'chibi' }, { hasMask: false, hasFace: true }), { message: 'Only Repaint takes a face photo.' });
  assert.ok(refineRequest({ action: 'repaint', prompt: 'dark skin, short black hair' }, { hasMask: true, hasFace: true }));
});

test('rating: only steps that draw get one; chibi never the adult ones', () => {
  assert.strictEqual(refineRequest({ action: '4k', rating: 'explicit' }, none).rating, undefined);
  assert.strictEqual(refineRequest({ action: 'parts' }, none).rating, undefined);
  assert.strictEqual(refineRequest({ action: 'change', prompt: 'red' }, none).rating, 'general');
  assert.strictEqual(refineRequest({ action: 'change', prompt: 'red', rating: 'questionable' }, none).rating, 'questionable');
  assert.strictEqual(refineRequest({ action: 'change', prompt: 'red', rating: 'weird' }, none).rating, 'general');
  assert.strictEqual(refineRequest({ action: 'chibi', rating: 'sensitive' }, none).rating, 'sensitive');
  assert.throws(() => refineRequest({ action: 'chibi', rating: 'explicit' }, none), { message: 'Chibi comes in general or sensitive only.' });
});

test('the type picker leaves the refine steps out', () => {
  const { typeList } = require('../lib/kompanion');
  const rows = [
    { name: 'icon', studio: { label: 'Icon', order: 1 }, params: [] },
    { name: 'refine-4k', studio: { label: '4K for an artist', order: 101, refine: true }, params: [] }
  ];
  assert.deepStrictEqual(typeList(rows).map(t => t.id), ['icon']);
});

// 3D-01: a 3D model (.glb) of the character in a picture, through Kompanion's image-to-3d type.
test('model3d makes a 3D model from the picture, nothing else to fill in', () => {
  const r = refineRequest({ action: 'model3d', prompt: '', rating: 'explicit', size: '9000' }, none);
  assert.deepStrictEqual(r, { type: 'image-to-3d', prompt: '3d model', params: {}, rating: undefined, size: 'square', seed: undefined });
  assert.throws(() => refineRequest({ action: 'model3d' }, { hasMask: true, hasFace: false }), { message: 'Only Repaint takes a painted area.' });
});
