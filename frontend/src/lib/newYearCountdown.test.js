import test from 'node:test';
import assert from 'node:assert/strict';
import { getNewYearCountdown, isNewYearCountdownActive, isNewYearDay } from './newYearCountdown.js';

test('New Year countdown is active from Dec 28 through Dec 31 and stops on Jan 1', () => {
  assert.equal(isNewYearCountdownActive(new Date(2026, 11, 27, 23, 59, 59)), false);
  assert.equal(isNewYearCountdownActive(new Date(2026, 11, 28, 0, 0, 0)), true);
  assert.equal(isNewYearCountdownActive(new Date(2026, 11, 31, 23, 59, 59)), true);
  assert.equal(isNewYearCountdownActive(new Date(2027, 0, 1, 0, 0, 0)), false);
});

test('isNewYearDay is active throughout January 1 only', () => {
  assert.equal(isNewYearDay(new Date(2026, 11, 31, 23, 59, 59)), false);
  assert.equal(isNewYearDay(new Date(2027, 0, 1, 0, 0, 0)), true);
  assert.equal(isNewYearDay(new Date(2027, 0, 1, 23, 59, 59)), true);
  assert.equal(isNewYearDay(new Date(2027, 0, 2, 0, 0, 0)), false);
});

test('getNewYearCountdown formats day:hours:minutes:seconds and progress accurately', () => {
  const start = getNewYearCountdown(new Date(2026, 11, 28, 0, 0, 0));
  assert.equal(start?.formatted, '04:00:00:00');
  assert.equal(start?.progress, 0);

  const mid = getNewYearCountdown(new Date(2026, 11, 30, 0, 0, 0));
  assert.equal(mid?.formatted, '02:00:00:00');
  assert.equal(mid?.progress, 0.5);

  const c1 = getNewYearCountdown(new Date(2026, 11, 28, 11, 33, 59));
  assert.equal(c1?.targetYear, 2027);
  assert.equal(c1?.days, '03');
  assert.equal(c1?.hours, '12');
  assert.equal(c1?.minutes, '26');
  assert.equal(c1?.seconds, '01');
  assert.equal(c1?.formatted, '03:12:26:01');

  const c2 = getNewYearCountdown(new Date(2026, 11, 31, 23, 59, 50));
  assert.equal(c2?.formatted, '00:00:00:10');
  assert.ok(c2 && c2.progress > 0.999);

  assert.equal(getNewYearCountdown(new Date(2027, 0, 1, 0, 0, 0)), null);
});
