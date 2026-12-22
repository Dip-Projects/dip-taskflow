const test = require('node:test');
const assert = require('node:assert/strict');
const { fmsVerificationDueAt, fmsVerificationLeadTimeByStep } = require('../lib/fmsVerificationPlan');
const { fmsTaskHistorySteps } = require('../lib/fmsEmployeeSteps');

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

test('FMS verification deadline includes approved leave hold time', () => {
  const task = {
    verification_status: 'Verified',
    verification_started_at: '2026-12-21T03:30:00.000Z',
    verification_allowed_hours: 1,
    task_events: [
      { at: '2026-12-21T03:30:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-21T03:30:00.000Z', action: 'start_verification', allowed_hours: 1 },
      {
        at: '2026-12-21T05:00:00.000Z',
        action: 'verification_leave_hold',
        leave_id: 'leave-1',
        resume_at: '2026-12-22T04:00:00.000Z',
        overdue_hours_at_hold: 0,
      },
      { at: '2026-12-22T04:30:00.000Z', action: 'verified' },
    ],
  };

  const steps = fmsTaskHistorySteps(task, new Date('2026-12-22T05:00:00.000Z'));

  assert.equal(steps.verification_1.planned, '2026-12-22T04:00:00.000Z');
  assert.equal(steps.verification_1.delayHrs, 0.5);
});

test('FMS keeps pre-leave verification overdue time and resumes counting after leave', () => {
  const task = {
    verification_status: 'Verified',
    verification_started_at: '2026-12-21T03:30:00.000Z',
    verification_allowed_hours: 0.5,
    task_events: [
      { at: '2026-12-21T03:30:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-21T03:30:00.000Z', action: 'start_verification', allowed_hours: 0.5 },
      {
        at: '2026-12-21T05:30:00.000Z',
        action: 'verification_leave_hold',
        leave_id: 'leave-1',
        resume_at: '2026-12-22T04:00:00.000Z',
        overdue_hours_at_hold: 1,
      },
      { at: '2026-12-22T04:30:00.000Z', action: 'verified' },
    ],
  };

  const steps = fmsTaskHistorySteps(task, new Date('2026-12-22T05:00:00.000Z'));

  assert.equal(steps.verification_1.status, 'Delayed');
  assert.equal(steps.verification_1.delayHrs, 1.5);
});
