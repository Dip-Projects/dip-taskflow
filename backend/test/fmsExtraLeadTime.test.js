const test = require('node:test');
const assert = require('node:assert/strict');
const { fmsExtraLeadTimeByAction } = require('../lib/fmsExtraLeadTime');

test('FMS lead time is totaled separately for updation and correction', () => {
  const total = fmsExtraLeadTimeByAction([
    { action: 'updation', extra_work_hours: 1.5 },
    { action: 'correction', extra_work_hours: '2.25' },
    { action: 'verification_rejected', extra_work_hours: 0.5 },
    { action: 'start_verification', extra_work_hours: 8 },
    { action: 'updation', extra_work_hours: -1 },
  ]);

  assert.deepEqual(total, {
    updation: 1.5,
    correction: 2.75,
    verification_1: 0,
    verification_2: 0,
  });
});

test('overdue extension hours are added to the active FMS lead-time state', () => {
  const total = fmsExtraLeadTimeByAction([
    { action: 'start_verification', allowed_hours: 2 },
    { action: 'overdue_extend', extra_hours: 1.5 },
    { action: 'updation', extra_work_hours: 2 },
    { action: 'overdue_extend', extra_hours: 0.5 },
  ]);

  assert.deepEqual(total, {
    updation: 2.5,
    correction: 0,
    verification_1: 1.5,
    verification_2: 0,
  });
});

test('overdue extension derives added work hours from the previous due time', () => {
  const total = fmsExtraLeadTimeByAction([
    { action: 'start_task', work_due_at: '2026-12-09T04:00:00.000Z' },
    { action: 'correction', planned_work_due_at: '2026-12-09T06:00:00.000Z' },
    {
      action: 'overdue_extend',
      at: '2026-12-09T06:00:00.000Z',
      extended_until: '2026-12-09T08:00:00.000Z',
    },
  ]);

  assert.deepEqual(total, {
    updation: 0,
    correction: 1.5,
    verification_1: 0,
    verification_2: 0,
  });
});
