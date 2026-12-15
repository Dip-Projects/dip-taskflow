import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatFmsDelay,
  formatFmsHoursAndMinutes,
  formatFmsLeadTime,
} from './fmsTimeFormat.js';

test('formats decimal hours as whole hours and minutes', () => {
  assert.equal(formatFmsHoursAndMinutes(1.5), '1h 30m');
  assert.equal(formatFmsHoursAndMinutes(0.25), '0h 15m');
  assert.equal(formatFmsHoursAndMinutes(7 / 60), '0h 7m');
  assert.equal(formatFmsHoursAndMinutes(27.5), '27h 30m');
  assert.equal(formatFmsHoursAndMinutes(0.999999999999), '1h 0m');
  assert.equal(formatFmsHoursAndMinutes(0.9903588888888889), '0h 59m');
});

test('formats FMS delay with its sign and preserves on-time display', () => {
  assert.equal(formatFmsDelay(1.25), '+1h 15m');
  assert.equal(formatFmsDelay(-0.5), '-0h 30m');
  assert.equal(formatFmsDelay(0), 'on time');
});

test('shows no lead time for missing or zero-hour values', () => {
  assert.equal(formatFmsLeadTime(0.75), '0h 45m');
  assert.equal(formatFmsLeadTime(0), '—');
  assert.equal(formatFmsLeadTime(null), '—');
});
