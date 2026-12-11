const test = require('node:test');
const assert = require('node:assert/strict');
const { roundHoursToMinute } = require('../lib/fmsTime');

test('rounds FMS durations to the nearest minute, not tenth of an hour', () => {
  assert.equal(Math.round(roundHoursToMinute(0.12) * 60), 7);
  assert.equal(Math.round(roundHoursToMinute(-0.12) * 60), -7);
});
