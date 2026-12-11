const test = require('node:test');
const assert = require('node:assert/strict');
const {
  restartEmployeeTimerAfterVerification,
  restartEmployeeTimerAfterUpdation,
  restartEmployeeTimerAfterCorrection,
} = require('../lib/verificationWorkTimer');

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

test('updation starts only the newly granted hours when the verifier returns the task', () => {
  const result = restartEmployeeTimerAfterUpdation(
    '2026-12-08T03:00:00.000Z',
    2,
  );

  assert.equal(result.hours, 2);
  assert.equal(result.dueAt, '2026-12-08T06:00:00.000Z');
});

test('updation hours that run past office close continue on the next workday', () => {
  const result = restartEmployeeTimerAfterUpdation(
    '2026-12-08T12:00:00.000Z',
    2,
  );

  assert.equal(result.hours, 2);
  assert.equal(result.dueAt, '2026-12-09T05:00:00.000Z');
});

test('correction starts only the newly granted hours at the correction time', () => {
  const result = restartEmployeeTimerAfterCorrection(
    '2026-12-09T04:30:00.000Z',
    1,
  );

  assert.equal(result.hours, 1);
  assert.equal(result.dueAt, '2026-12-09T05:30:00.000Z');
});
