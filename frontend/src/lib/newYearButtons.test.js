import test from 'node:test';
import assert from 'node:assert/strict';
import { cssHasBrightBrandOrange, isBrightBrandOrange } from './newYearButtons.js';

test('bright brand orange is detected and nearby colors are left alone', () => {
  assert.equal(isBrightBrandOrange(220, 105, 0), true);
  assert.equal(isBrightBrandOrange(201, 106, 16), true);
  assert.equal(isBrightBrandOrange(200, 100, 26), true);
  assert.equal(isBrightBrandOrange(184, 90, 0), true);
  assert.equal(isBrightBrandOrange(220, 38, 38), false);
  assert.equal(isBrightBrandOrange(128, 0, 0), false);
  assert.equal(isBrightBrandOrange(61, 31, 0), false);
  assert.equal(isBrightBrandOrange(22, 163, 74), false);
  assert.equal(isBrightBrandOrange(253, 240, 228), false);
  assert.equal(cssHasBrightBrandOrange('linear-gradient(135deg, rgb(61, 18, 0), rgb(122, 46, 0), rgb(201, 106, 16))'), true);
  assert.equal(cssHasBrightBrandOrange('rgb(37, 32, 25)'), false);
});
