const test = require('node:test');
const assert = require('node:assert/strict');
const {
  leaveVerificationWindow,
  approvedVerificationLeaveWindow,
  isVerificationOnLeave,
} = require('../lib/verificationLeaveTimers');
const {
  verificationWorkDueDate,
  verificationOverdueWorkingHours,
} = require('../lib/taskOverdue');

const taskWithLeaveHold = {
  verification_status: 'Pending Verification',
  verification_started_at: '2026-12-21T03:30:00.000Z',
  verification_allowed_hours: 0.5,
  task_events: [
    {
      at: '2026-12-21T05:30:00.000Z',
      action: 'verification_leave_hold',
      leave_id: 'leave-1',
      resume_at: '2026-12-22T04:00:00.000Z',
      overdue_hours_at_hold: 1,
    },
  ],
};

test('approved full-day leave holds verification timers from the leave start through the next workday start', () => {
  const window = leaveVerificationWindow({
    from_date: '2026-12-21',
    to_date: '2026-12-21',
  }, new Date('2026-12-19T08:00:00.000Z'));

  assert.deepEqual(window, {
    held_at: '2026-12-21T04:00:00.000Z',
    resume_at: '2026-12-22T04:00:00.000Z',
  });
});

test('half-day leave pauses the verification timer only for its leave period', () => {
  const firstHalf = leaveVerificationWindow({
    from_date: '2026-12-21',
    to_date: '2026-12-21',
    is_half_day: true,
    half_day_period: 'first_half',
  }, new Date('2026-12-19T08:00:00.000Z'));
  const secondHalf = leaveVerificationWindow({
    from_date: '2026-12-21',
    to_date: '2026-12-21',
    is_half_day: true,
    half_day_period: 'second_half',
  }, new Date('2026-12-19T08:00:00.000Z'));

  assert.deepEqual(firstHalf, {
    held_at: '2026-12-21T04:00:00.000Z',
    resume_at: '2026-12-21T08:30:00.000Z',
  });
  assert.deepEqual(secondHalf, {
    held_at: '2026-12-21T08:30:00.000Z',
    resume_at: '2026-12-22T04:00:00.000Z',
  });
});

test('leave approved after its start pauses verification from approval time, not retroactively', () => {
  const window = leaveVerificationWindow({
    from_date: '2026-12-21',
    to_date: '2026-12-21',
  }, new Date('2026-12-21T06:30:00.000Z'));

  assert.deepEqual(window, {
    held_at: '2026-12-21T06:30:00.000Z',
    resume_at: '2026-12-22T04:00:00.000Z',
  });
});

test('approved leaves from before timer holds were added are reconstructed from approval time', () => {
  const window = approvedVerificationLeaveWindow({
    from_date: '2026-12-19',
    to_date: '2026-12-19',
  }, '2026-12-18T10:00:00.000Z', '2026-12-18T11:00:00.000Z');

  assert.deepEqual(window, {
    held_at: '2026-12-19T04:00:00.000Z',
    resume_at: '2026-12-20T04:00:00.000Z',
  });
});

test('reconstructed leave hold begins when approval occurs during leave', () => {
  const window = approvedVerificationLeaveWindow({
    from_date: '2026-12-19',
    to_date: '2026-12-19',
  }, '2026-12-19T03:30:00.000Z', '2026-12-19T06:00:00.000Z');

  assert.deepEqual(window, {
    held_at: '2026-12-19T06:00:00.000Z',
    resume_at: '2026-12-20T04:00:00.000Z',
  });
});

test('reconstructed leave hold starts no earlier than the verifier timer', () => {
  const window = approvedVerificationLeaveWindow({
    from_date: '2026-12-19',
    to_date: '2026-12-19',
  }, '2026-12-19T05:30:00.000Z', '2026-12-18T11:00:00.000Z');

  assert.deepEqual(window, {
    held_at: '2026-12-19T05:30:00.000Z',
    resume_at: '2026-12-20T04:00:00.000Z',
  });
});

test('verification due time extends by the leave pause and overdue time stays frozen until resume', () => {
  const beforeLeave = new Date('2026-12-21T05:00:00.000Z');
  const duringLeave = new Date('2026-12-21T08:00:00.000Z');
  const afterResume = new Date('2026-12-22T04:30:00.000Z');

  assert.equal(
    verificationWorkDueDate(taskWithLeaveHold, beforeLeave).toISOString(),
    '2026-12-21T04:30:00.000Z'
  );
  assert.equal(
    verificationWorkDueDate(taskWithLeaveHold, duringLeave).toISOString(),
    '2026-12-22T04:00:00.000Z'
  );
  assert.equal(isVerificationOnLeave(taskWithLeaveHold, duringLeave), true);
  assert.equal(verificationOverdueWorkingHours(taskWithLeaveHold, duringLeave), 1);
  assert.equal(isVerificationOnLeave(taskWithLeaveHold, afterResume), false);
  assert.equal(verificationOverdueWorkingHours(taskWithLeaveHold, afterResume), 1.5);
});

test('cancelling an approved leave before it starts removes its planned verification pause', () => {
  const task = {
    ...taskWithLeaveHold,
    task_events: [
      ...taskWithLeaveHold.task_events,
      {
        at: '2026-12-20T08:00:00.000Z',
        action: 'verification_leave_cancelled',
        leave_id: 'leave-1',
      },
    ],
  };

  assert.equal(
    verificationWorkDueDate(task, new Date('2026-12-21T08:00:00.000Z')).toISOString(),
    '2026-12-21T04:30:00.000Z'
  );
  assert.equal(isVerificationOnLeave(task, new Date('2026-12-21T08:00:00.000Z')), false);
});

test('verification completed before the leave starts is not extended by the leave', () => {
  const task = {
    ...taskWithLeaveHold,
    verification_status: 'Verified',
    task_events: [
      ...taskWithLeaveHold.task_events,
      { at: '2026-12-21T05:00:00.000Z', action: 'verified' },
    ],
  };

  assert.equal(
    verificationWorkDueDate(task, new Date('2026-12-21T08:00:00.000Z')).toISOString(),
    '2026-12-21T04:30:00.000Z'
  );
});
