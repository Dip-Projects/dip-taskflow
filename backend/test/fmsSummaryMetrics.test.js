const test = require('node:test');
const assert = require('node:assert/strict');
const {
  fmsTotalHoursAssigned,
  fmsAssignedHoursBreakdown,
  fmsInitialEmployeeDeadline,
  fmsEmployeeHoursTaken,
  fmsEmployeeDeadline,
  fmsOverdueOrEarlyHours,
  fmsHistoricalEmployeeOverdueHours,
  fmsOriginalTargetDate,
  fmsCompletedOn,
} = require('../lib/fmsSummaryMetrics');

test('total assigned hours do not double count approved work grants', () => {
  const task = {
    original_hours_to_complete: 10,
    extra_hours: 4,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task', hours: 2 },
      { at: '2026-12-09T05:00:00.000Z', action: 'updation', extra_work_hours: 2 },
      { at: '2026-12-09T06:00:00.000Z', action: 'start_verification', allowed_hours: 2 },
      { at: '2026-12-09T07:00:00.000Z', action: 'correction', extra_work_hours: 2 },
      { at: '2026-12-09T08:00:00.000Z', action: 'start_verification', allowed_hours: 1 },
    ],
  };

  assert.equal(fmsTotalHoursAssigned(task), 10);
  assert.equal(fmsAssignedHoursBreakdown(task).label, '6 + 2u + 2c');
});

test('FMS assigned-hour breakdown includes each categorized addition and matching total', () => {
  const task = {
    original_hours_to_complete: 12,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task', work_due_at: '2026-12-09T12:00:00.000Z' },
      { at: '2026-12-09T05:00:00.000Z', action: 'updation', extra_work_hours: 1 },
      { at: '2026-12-09T06:00:00.000Z', action: 'correction', extra_work_hours: 2 },
      { at: '2026-12-09T07:00:00.000Z', action: 'reschedule_approved', additional_hours_approved: 0.5 },
      { at: '2026-12-09T08:00:00.000Z', action: 'overdue_extend', extra_hours: 1 },
    ],
  };

  const breakdown = fmsAssignedHoursBreakdown(task);

  assert.equal(breakdown.totalHours, 12);
  assert.equal(breakdown.label, '7.5 + 1u + 2c + 0.5r + 1e');
});

test('reschedule approvals retain approved extra hours if the task total is stale', () => {
  for (const action of ['reschedule_approved', 'rescheduled_by_admin']) {
    const task = {
      hours_to_complete: 3,
      task_events: [
        {
          at: '2026-12-09T07:00:00.000Z',
          action,
          assigned_hours: 5,
          additional_hours_approved: 2,
        },
      ],
    };

    const breakdown = fmsAssignedHoursBreakdown(task);

    assert.equal(breakdown.totalHours, 5);
    assert.equal(breakdown.label, '3 + 2r');
  }
});

test('initial send deadline uses initial hours, not the total after additions', () => {
  const task = {
    accepted_at: '2026-12-09T04:00:00.000Z',
    original_hours_to_complete: 3,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T04:30:00.000Z', action: 'updation', extra_work_hours: 2 },
    ],
  };

  assert.equal(fmsAssignedHoursBreakdown(task).label, '1 + 2u');
  assert.equal(fmsInitialEmployeeDeadline(task), '2026-12-09T05:00:00.000Z');
});

test('employee hours taken excludes verifier wait and uses employee work time', () => {
  const task = {
    status: 'Pending',
    verification_status: 'Pending Verification',
    accepted_at: '2026-12-09T04:00:00.000Z',
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T04:30:00.000Z', action: 'hold' },
      { at: '2026-12-09T05:00:00.000Z', action: 'resume' },
      { at: '2026-12-09T05:30:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-09T05:30:00.000Z', action: 'start_verification', allowed_hours: 2 },
      { at: '2026-12-09T06:30:00.000Z', action: 'correction' },
      { at: '2026-12-09T07:00:00.000Z', action: 'send_for_verification' },
    ],
  };

  assert.equal(fmsEmployeeHoursTaken(task, new Date('2026-12-09T07:30:00.000Z')), 1.5);
});

test('overdue or early sums signed employee-step delays and excludes verifier steps', () => {
  const steps = {
    accept: { delayHrs: 9 },
    submit: { delayHrs: 5.27 },
    updation: { delayHrs: -1 },
    correction_1: { delayHrs: -2 },
    verification_1: { delayHrs: 8 },
    verification_2: { delayHrs: 4 },
  };

  assert.equal(fmsOverdueOrEarlyHours(steps), 2.2666666666666666);
});

test('employee overdue sums each submission and reconstructs missing snapshots', () => {
  const task = {
    task_events: [
      {
        at: '2026-12-09T04:15:00.000Z',
        action: 'send_for_verification',
        employee_overdue_work_hours: 0.25,
      },
      {
        at: '2026-12-09T04:30:00.000Z',
        action: 'updation',
        planned_work_due_at: '2026-12-09T04:45:00.000Z',
      },
      { at: '2026-12-09T05:00:00.000Z', action: 'send_for_verification' },
    ],
  };

  assert.equal(fmsHistoricalEmployeeOverdueHours(task), 0.5);
});

test('original target and completion timestamps use task history as fallback', () => {
  const task = {
    target_date: '2026-12-20T00:00:00.000Z',
    task_events: [
      {
        at: '2026-12-10T00:00:00.000Z',
        action: 'reschedule_approved',
        from_target_date: '2026-12-15T00:00:00.000Z',
      },
      { at: '2026-12-18T05:00:00.000Z', action: 'verified' },
    ],
  };

  assert.equal(fmsOriginalTargetDate(task), '2026-12-15T00:00:00.000Z');
  assert.equal(fmsCompletedOn(task), '2026-12-18T05:00:00.000Z');
});

test('FMS employee deadline uses the latest resume due time', () => {
  const task = {
    task_events: [
      {
        at: '2026-12-09T05:00:00.000Z',
        action: 'overdue_extend',
        extended_until: '2026-12-09T06:00:00.000Z',
      },
      {
        at: '2026-12-09T06:00:00.000Z',
        action: 'updation',
        planned_work_due_at: '2026-12-09T07:00:00.000Z',
      },
      {
        at: '2026-12-09T08:00:00.000Z',
        action: 'resume',
        work_due_at: '2026-12-09T09:30:00.000Z',
      },
    ],
  };

  assert.equal(fmsEmployeeDeadline(task), '2026-12-09T09:30:00.000Z');
});

test('a later reschedule approval replaces an earlier resume deadline', () => {
  const task = {
    task_events: [
      {
        at: '2026-12-09T03:00:00.000Z',
        action: 'resume',
        work_due_at: '2026-12-09T03:30:00.000Z',
      },
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'reschedule_approved',
        hours_remaining: 2,
        planned_work_due_at: '2026-12-09T06:00:00.000Z',
      },
    ],
  };

  assert.equal(fmsEmployeeDeadline(task), '2026-12-09T06:00:00.000Z');
});
