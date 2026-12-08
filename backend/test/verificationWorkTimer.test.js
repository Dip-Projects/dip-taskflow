const test = require('node:test');
const assert = require('node:assert/strict');
const { restartEmployeeTimerAfterVerification } = require('../lib/verificationWorkTimer');

test('restarts the employee timer at the verifier return time using remaining plus added work hours', () => {
  const result = restartEmployeeTimerAfterVerification(
    '2026-12-07T04:00:00.000Z',
    2,
    1,
  );

  assert.equal(result.hours, 3);
  assert.equal(result.dueAt, '2026-12-07T07:00:00.000Z');
});

test('an already-overdue submission gets no carried-over negative budget', () => {
  const returnedAt = '2026-12-07T04:00:00.000Z';
  const result = restartEmployeeTimerAfterVerification(returnedAt, -2.3);

  assert.equal(result.hours, 0);
  assert.equal(result.dueAt, returnedAt);
});
