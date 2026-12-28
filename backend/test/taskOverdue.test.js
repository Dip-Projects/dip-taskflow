const test = require('node:test');
const assert = require('node:assert/strict');
const {
  employeeWorkDueDate,
  employeeDueDate,
  employeeOverdueWorkingHoursAt,
  resumeWorkDueAt,
  isAssignmentOverdue,
  rescheduledRemainingHours,
} = require('../lib/taskOverdue');

test('active correction deadline overrides an older stored work deadline', () => {
  const task = {
    accepted_at: '2026-12-05T04:00:00.000Z',
    work_due_at: '2026-12-09T04:30:00.000Z',
    task_events: [
      {
        at: '2026-12-09T04:30:00.000Z',
        action: 'correction',
        extra_work_hours: 1,
        planned_work_due_at: '2026-12-09T05:30:00.000Z',
      },
    ],
  };

  assert.equal(employeeWorkDueDate(task).toISOString(), '2026-12-09T05:30:00.000Z');
});

test('overdue extension becomes the latest employee deadline', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    work_due_at: '2026-12-09T06:00:00.000Z',
    verification_status: 'In Progress',
    task_events: [
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'start_task',
        work_due_at: '2026-12-09T06:00:00.000Z',
      },
      {
        at: '2026-12-10T04:00:00.000Z',
        action: 'overdue_extend',
        extended_until: '2026-12-10T08:00:00.000Z',
      },
    ],
  };

  assert.equal(employeeDueDate(task).toISOString(), '2026-12-10T08:00:00.000Z');
});

test('deliverable start deadline uses the employee-entered duration', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    hours_to_complete: 8,
    original_hours_to_complete: 8,
    work_due_at: '2026-12-09T05:30:00.000Z',
    task_events: [
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'start_task',
        hours: 1.5,
        work_duration_minutes: 90,
        work_due_at: '2026-12-09T05:30:00.000Z',
      },
    ],
  };

  assert.equal(employeeWorkDueDate(task).toISOString(), '2026-12-09T05:30:00.000Z');
});

test('resume preserves overdue accumulated before hold and excludes hold time', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    is_on_hold: true,
    held_at: '2026-12-09T05:00:00.000Z',
    hold_remaining_hours: 0,
    work_due_at: '2026-12-09T04:30:00.000Z',
    task_events: [
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'start_task',
        work_due_at: '2026-12-09T04:30:00.000Z',
      },
      {
        at: '2026-12-09T05:00:00.000Z',
        action: 'hold',
        remaining_hours: 0,
        work_due_at_at_hold: '2026-12-09T04:30:00.000Z',
      },
    ],
  };

  assert.equal(
    resumeWorkDueAt(task, '2026-12-09T06:00:00.000Z', 3600).toISOString(),
    '2026-12-09T05:30:00.000Z'
  );
});

test('resume restores remaining work time from the exact hold snapshot', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    is_on_hold: true,
    hold_remaining_hours: 0.6666666666666666,
    work_due_at: '2026-12-09T04:40:00.000Z',
    task_events: [
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'start_task',
        work_due_at: '2026-12-09T04:40:00.000Z',
      },
      {
        at: '2026-12-09T04:20:00.000Z',
        action: 'hold',
        remaining_hours: 0.6666666666666666,
        work_due_at_at_hold: '2026-12-09T04:40:00.000Z',
      },
    ],
  };

  assert.equal(
    resumeWorkDueAt(task, '2026-12-09T05:20:00.000Z', 3600).toISOString(),
    '2026-12-09T05:40:00.000Z'
  );
});

test('overdue hold adds exact hold duration to the due time', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    is_on_hold: true,
    hold_remaining_hours: 0,
    work_due_at: '2026-12-09T04:30:00.000Z',
    task_events: [
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'start_task',
        work_due_at: '2026-12-09T04:30:00.000Z',
      },
      {
        at: '2026-12-09T08:30:00.000Z',
        action: 'hold',
        remaining_hours: 0,
        work_due_at_at_hold: '2026-12-09T04:30:00.000Z',
        overdue_hours_at_hold: 4,
        overdue_hours_at_hold: 4,
      },
    ],
  };

  assert.equal(
    resumeWorkDueAt(task, '2026-12-09T09:30:00.000Z', 3600).toISOString(),
    '2026-12-09T05:30:00.000Z'
  );
});

test('overdue resumes from the saved overdue amount and adds elapsed work after resume', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    work_due_at: '2026-12-09T05:30:00.000Z',
    task_events: [
      {
        at: '2026-12-09T08:30:00.000Z',
        action: 'hold',
        overdue_hours_at_hold: 4,
        work_due_at_at_hold: '2026-12-09T04:30:00.000Z',
      },
      {
        at: '2026-12-09T09:00:00.000Z',
        action: 'resume',
        work_due_at: '2026-12-09T05:30:00.000Z',
      },
    ],
  };

  assert.equal(
    resumeWorkDueAt(task, '2026-12-09T09:00:00.000Z', 1800).toISOString(),
    '2026-12-09T05:00:00.000Z'
  );
});

test('resume deadline is authoritative over an earlier verifier grant', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    work_due_at: '2026-12-09T06:00:00.000Z',
    verification_status: 'In Progress',
    task_events: [
      {
        at: '2026-12-09T05:00:00.000Z',
        action: 'correction',
        planned_work_due_at: '2026-12-09T07:00:00.000Z',
      },
      {
        at: '2026-12-09T06:00:00.000Z',
        action: 'hold',
        work_due_at_at_hold: '2026-12-09T07:00:00.000Z',
        overdue_hours_at_hold: 0,
      },
      {
        at: '2026-12-09T08:00:00.000Z',
        action: 'resume',
        work_due_at: '2026-12-09T09:00:00.000Z',
      },
    ],
  };

  assert.equal(employeeDueDate(task).toISOString(), '2026-12-09T09:00:00.000Z');
});

test('new verifier grant overrides an older overdue extension', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    work_due_at: '2026-12-09T06:00:00.000Z',
    verification_status: 'In Progress',
    task_events: [
      {
        at: '2026-12-09T05:00:00.000Z',
        action: 'overdue_extend',
        extended_until: '2026-12-09T08:00:00.000Z',
      },
      {
        at: '2026-12-09T06:00:00.000Z',
        action: 'updation',
        planned_work_due_at: '2026-12-09T07:00:00.000Z',
      },
    ],
  };

  assert.equal(employeeDueDate(task).toISOString(), '2026-12-09T07:00:00.000Z');
});

test('a later employee submission ends the correction timer phase', () => {
  const task = {
    accepted_at: '2026-12-05T04:00:00.000Z',
    work_due_at: '2026-12-09T06:00:00.000Z',
    task_events: [
      {
        at: '2026-12-09T04:30:00.000Z',
        action: 'correction',
        planned_work_due_at: '2026-12-09T05:30:00.000Z',
      },
      { at: '2026-12-09T05:30:00.000Z', action: 'send_for_verification' },
    ],
  };

  assert.equal(employeeWorkDueDate(task).toISOString(), '2026-12-09T06:00:00.000Z');
});

test('active correction budget recalculates due time when stored deadline is stale', () => {
  const task = {
    accepted_at: '2026-12-05T04:00:00.000Z',
    verification_status: 'Verification Rejected',
    resumed_at: '2026-12-09T04:30:00.000Z',
    hold_remaining_hours: 1,
    work_due_at: '2026-12-09T04:30:00.000Z',
    task_events: [],
  };

  assert.equal(employeeWorkDueDate(task).toISOString(), '2026-12-09T05:30:00.000Z');
});

test('correction hours start a fresh overdue timer after an on-time submission', () => {
  const task = {
    status: 'In Progress',
    accepted_at: '2026-12-09T02:00:00.000Z',
    verification_status: 'Verification Rejected',
    work_due_at: '2026-12-09T04:30:00.000Z',
    task_events: [
      { at: '2026-12-09T03:30:00.000Z', action: 'send_for_verification' },
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'correction',
        extra_work_hours: 1,
        planned_work_due_at: '2026-12-09T05:00:00.000Z',
      },
    ],
  };

  assert.equal(isAssignmentOverdue(task, new Date('2026-12-09T04:59:00.000Z')), false);
  assert.equal(isAssignmentOverdue(task, new Date('2026-12-09T05:01:00.000Z')), true);
});

test('correction hours also restart the timer after an overdue submission', () => {
  const task = {
    status: 'In Progress',
    accepted_at: '2026-12-09T02:00:00.000Z',
    verification_status: 'Verification Rejected',
    work_due_at: '2026-12-09T03:00:00.000Z',
    task_events: [
      { at: '2026-12-09T03:30:00.000Z', action: 'send_for_verification' },
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'correction',
        extra_work_hours: 1,
        planned_work_due_at: '2026-12-09T05:00:00.000Z',
      },
    ],
  };

  assert.equal(isAssignmentOverdue(task, new Date('2026-12-09T04:59:00.000Z')), false);
  assert.equal(isAssignmentOverdue(task, new Date('2026-12-09T05:01:00.000Z')), true);
});

test('approved reschedule replaces old remaining and overdue time with the granted timer', () => {
  const task = {
    status: 'In Progress',
    accepted_at: '2026-12-09T02:00:00.000Z',
    work_due_at: '2026-12-09T03:30:00.000Z',
    task_events: [
      { at: '2026-12-09T02:00:00.000Z', action: 'start_task', work_due_at: '2026-12-09T02:30:00.000Z' },
      { at: '2026-12-09T03:00:00.000Z', action: 'resume', work_due_at: '2026-12-09T03:30:00.000Z' },
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'reschedule_approved',
        additional_hours_approved: 2,
        hours_remaining: 2,
        planned_work_due_at: '2026-12-09T06:00:00.000Z',
      },
    ],
  };

  assert.equal(employeeWorkDueDate(task).toISOString(), '2026-12-09T06:00:00.000Z');
  assert.equal(isAssignmentOverdue(task, new Date('2026-12-09T05:59:00.000Z')), false);
  assert.equal(isAssignmentOverdue(task, new Date('2026-12-09T06:01:00.000Z')), true);
  assert.equal(employeeOverdueWorkingHoursAt(task, new Date('2026-12-09T06:30:00.000Z')), 0.5);
});

test('reaccept after direct reschedule replaces the previous resume deadline', () => {
  const task = {
    status: 'In Progress',
    accepted_at: '2026-12-09T05:00:00.000Z',
    work_due_at: '2026-12-09T07:00:00.000Z',
    task_events: [
      { at: '2026-12-09T03:00:00.000Z', action: 'resume', work_due_at: '2026-12-09T04:00:00.000Z' },
      { at: '2026-12-09T04:30:00.000Z', action: 'rescheduled_by_admin', additional_hours_approved: 2 },
      { at: '2026-12-09T05:00:00.000Z', action: 'reaccept_task', hours: 2, work_due_at: '2026-12-09T07:00:00.000Z' },
    ],
  };

  assert.equal(employeeWorkDueDate(task).toISOString(), '2026-12-09T07:00:00.000Z');
});

test('reschedule timer uses granted hours instead of the previous balance', () => {
  assert.equal(rescheduledRemainingHours(0.5, 2), 2);
  assert.equal(rescheduledRemainingHours(0, 2), 2);
  assert.equal(rescheduledRemainingHours(0.5, 0), 0.5);
});

test('reschedule granted while held starts its timer when the task resumes', () => {
  const task = {
    is_on_hold: true,
    hold_remaining_hours: 2,
    work_due_at: null,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'hold', work_due_at_at_hold: '2026-12-09T04:30:00.000Z' },
      {
        at: '2026-12-09T04:10:00.000Z',
        action: 'reschedule_approved',
        hours_remaining: 2,
        planned_work_due_at: null,
      },
    ],
  };

  assert.equal(
    resumeWorkDueAt(task, '2026-12-09T04:30:00.000Z', 1800).toISOString(),
    '2026-12-09T06:30:00.000Z'
  );
});
