import test from 'node:test';
import assert from 'node:assert/strict';
import { isChristmasSeason } from './christmasSeason.js';

test('Christmas season starts on December 21, 2026', () => {
  assert.equal(isChristmasSeason(new Date(2026, 11, 20, 23, 59, 59)), false);
  assert.equal(isChristmasSeason(new Date(2026, 11, 21)), true);
});

test('Christmas season includes all of December 31, 2026 and ends after it', () => {
  assert.equal(isChristmasSeason(new Date(2026, 11, 31, 23, 59, 59)), true);
  assert.equal(isChristmasSeason(new Date(2027, 0, 1)), false);
});

test('Christmas season is inactive in other years', () => {
  assert.equal(isChristmasSeason(new Date(2025, 11, 25)), false);
  assert.equal(isChristmasSeason(new Date(2027, 11, 25)), false);
});
