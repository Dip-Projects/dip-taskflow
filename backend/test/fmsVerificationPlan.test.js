const test = require('node:test');
const assert = require('node:assert/strict');
const { fmsVerificationDueAt, fmsVerificationLeadTimeByStep } = require('../lib/fmsVerificationPlan');

test('verification has no planned deadline before it is started with chosen hours', () => {
  assert.equal(fmsVerificationDueAt(null, 2), null);
  assert.equal(fmsVerificationDueAt('2026-12-01T09:00:00.000Z', null), null);
});

test('verification deadline counts the selected working hours from its start', () => {
  const dueAt = fmsVerificationDueAt('2026-12-05T04:00:00.000Z', 2);

  assert.equal(dueAt.toISOString(), '2026-12-05T06:00:00.000Z');
});

test('verification lead times are kept separately for each verification step', () => {
  const leadTimes = fmsVerificationLeadTimeByStep([
    { action: 'start_verification', allowed_hours: 2 },
    { action: 'start_verification', allowed_hours: 1 },
  ], 4);

  assert.deepEqual(leadTimes, {
    verification_1: 2,
    verification_2: 1,
  });
});
