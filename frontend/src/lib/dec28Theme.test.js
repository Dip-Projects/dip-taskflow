import test from 'node:test';
import assert from 'node:assert/strict';
import { isDec28Theme } from './dec28Theme.js';

test('Dec 28 theme is active from December 28 through December 31', () => {
  assert.equal(isDec28Theme(new Date(2026, 11, 27, 23, 59, 59)), false);
  assert.equal(isDec28Theme(new Date(2026, 11, 28, 0, 0, 0)), true);
  assert.equal(isDec28Theme(new Date(2026, 11, 31, 23, 59, 59)), true);
  assert.equal(isDec28Theme(new Date(2027, 0, 1, 0, 0, 0)), false);
  assert.equal(isDec28Theme(new Date(2027, 1, 28, 12, 0, 0)), false);
  assert.equal(isDec28Theme(new Date(2027, 11, 28, 12, 0, 0)), true);
});
