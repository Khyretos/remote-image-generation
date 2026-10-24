// STU-C2: a headshot or a cowboy shot of an OC sheet's character is a refine step (Kompanion's oc-shots
// type) that takes the sheet's prompt, face prompt, background, rating and seed unless the form says otherwise.
const test = require('node:test');
const assert = require('node:assert');
const { refineRequest, ACTIONS } = require('../lib/refine');

const none = { hasMask: false, hasFace: false };
const sheet = { prompt: 'android gentleman, white suit', seed: 300, rating: 'sensitive', params: { face_prompt: '1boy, moustache', background: 'starry' } };

test('headshot and cowboy are oc-shots with their own size', () => {
  assert.deepStrictEqual(Object.keys(ACTIONS), ['4k', 'change', 'repaint', 'chibi', 'parts', 'headshot', 'cowboy', 'model3d']); // model3d: 3D-01
  const h = refineRequest({ action: 'headshot' }, { ...none, sheet });
  assert.strictEqual(h.type, 'oc-shots');
  assert.strictEqual(h.size, 'tall');
  const c = refineRequest({ action: 'cowboy' }, { ...none, sheet });
  assert.strictEqual(c.type, 'oc-shots');
  assert.strictEqual(c.size, 'square');
  assert.strictEqual(refineRequest({ action: '4k' }, none).size, 'square');
});

test('the sheet gives prompt, face prompt, background, rating and seed', () => {
  const h = refineRequest({ action: 'headshot' }, { ...none, sheet });
  assert.strictEqual(h.prompt, 'android gentleman, white suit');
  assert.deepStrictEqual(h.params, { shot: 'headshot', face_prompt: '1boy, moustache', background: 'starry' });
  assert.strictEqual(h.rating, 'sensitive');
  assert.strictEqual(h.seed, 300);
  const c = refineRequest({ action: 'cowboy', prompt: ' a knight ', facePrompt: ' grey beard ', background: 'white', rating: 'general', seed: '12', likeness: '0.5', face_likeness: '0.9' }, { ...none, sheet }); // face_likeness is no setting: dropped
  assert.strictEqual(c.prompt, 'a knight');
  assert.deepStrictEqual(c.params, { shot: 'cowboy', face_prompt: 'grey beard', background: 'white', likeness: 0.5 });
  assert.strictEqual(c.rating, 'general');
  assert.strictEqual(c.seed, undefined); // the form's own seed: the route reads it
});

test('an old sheet without extras, and an upload', () => {
  const old = refineRequest({ action: 'headshot' }, { ...none, sheet: { prompt: 'knight', seed: 5 } });
  assert.deepStrictEqual(old.params, { shot: 'headshot', face_prompt: '', background: 'white' });
  assert.strictEqual(old.rating, 'general');
  assert.strictEqual(old.seed, 5);
  const up = refineRequest({ action: 'cowboy', prompt: 'knight', background: 'pink' }, none);
  assert.deepStrictEqual(up.params, { shot: 'cowboy', face_prompt: '', background: 'white' });
  assert.strictEqual(up.seed, undefined);
  assert.throws(() => refineRequest({ action: 'headshot' }, none), { message: 'Say who is on the sheet.' });
  assert.throws(() => refineRequest({ action: 'headshot', facePrompt: 'a'.repeat(501) }, { ...none, sheet }), { message: 'Keep the face description under 500 characters.' });
  assert.throws(() => refineRequest({ action: 'cowboy', likeness: '2' }, { ...none, sheet }), { message: 'likeness must be between 0 and 1.' });
  assert.throws(() => refineRequest({ action: 'cowboy' }, { hasMask: true, hasFace: false, sheet }), { message: 'Only Repaint takes a painted area.' });
});

test('other steps ignore the sheet', () => {
  const r = refineRequest({ action: 'chibi' }, { ...none, sheet });
  assert.strictEqual(r.prompt, 'chibi version');
  assert.strictEqual(r.rating, 'general');
  assert.strictEqual(r.seed, undefined);
  assert.deepStrictEqual(r.params, {});
});
