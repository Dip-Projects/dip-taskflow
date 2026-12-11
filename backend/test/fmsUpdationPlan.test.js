const test = require('node:test');
const assert = require('node:assert/strict');
const { fmsUpdationDueAt } = require('../lib/fmsUpdationPlan');

test('FMS updation deadline uses the same recorded deadline as the employee timer', () => {
  const dueAt = fmsUpdationDueAt({
    at: '2026-12-07T05:51:38.000Z',
    extra_work_hours: 1,
    planned_work_due_at: '2026-12-03T05:34:39.000Z',
  });

  assert.equal(dueAt, '2026-12-03T05:34:39.000Z');
});

test('FMS updation deadline carries remaining work into the next workday', () => {
  const dueAt = fmsUpdationDueAt({
    at: '2026-12-07T12:00:00.000Z',
    extra_work_hours: 2,
  });

  assert.equal(dueAt, '2026-12-08T05:00:00.000Z');
});
