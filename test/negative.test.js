// STU-N1: the negative prompt typed in Kreative Studio (same rules as Kompanion's negative_param).
const test = require('node:test');
const assert = require('node:assert');
const { cleanNegative } = require('../lib/negative');

test('blank or missing gives an empty string', () => {
  assert.strictEqual(cleanNegative(undefined), '');
  assert.strictEqual(cleanNegative(null), '');
  assert.strictEqual(cleanNegative('  , '), '');
});

test('trims spaces and commas at both ends', () => {
  assert.strictEqual(cleanNegative(' blurry, hats, '), 'blurry, hats');
});

test('caps the length at 500 characters', () => {
  assert.strictEqual(cleanNegative('a'.repeat(500)), 'a'.repeat(500));
  assert.throws(() => cleanNegative('a'.repeat(501)), { message: 'Keep the negative prompt under 500 characters.' });
});

test('the adult guard cannot be negated', () => {
  const message = 'Adult and mature stay in every picture; take them out of the negative prompt.';
  assert.throws(() => cleanNegative('blurry, Adult'), { message });
  assert.throws(() => cleanNegative('mature woman'), { message });
  assert.throws(() => cleanNegative('ADULTS'), { message });
  assert.strictEqual(cleanNegative('immature style, adulterated'), 'immature style, adulterated');
});
