const test = require('node:test');
const assert = require('node:assert/strict');
const {
  halfDayTaskHoldWindow,
  leaveTaskHoldWindow,
  approvedLeaveTaskHoldWindow,
  approvedLeaveTaskActionWindowIsActive,
  approvedLeaveTaskWindowHasStarted,
  activeLeaveTaskHold,
} = require('../lib/leaveTaskHold');
const {
  employeeDueDate,
  employeeOverdueWorkingHoursAt,
} = require('../lib/taskOverdue');

test('half-day task hold uses exact first- and second-half IST windows', () => {
  const firstHalf = halfDayTaskHoldWindow({
    from_date: '2026-12-25',
    to_date: '2026-12-25',
    is_half_day: true,
    half_day_period: 'first_half',
  }, new Date('2026-12-24T08:00:00Z'));
  const secondHalf = halfDayTaskHoldWindow({
    from_date: '2026-12-25',
    to_date: '2026-12-25',
    is_half_day: true,
    half_day_period: 'second_half',
  }, new Date('2026-12-24T08:00:00Z'));

  assert.deepEqual(firstHalf, {
    held_at: '2026-12-25T04:00:00.000Z',
    resume_at: '2026-12-25T07:30:00.000Z',
  });
  assert.deepEqual(secondHalf, {
    held_at: '2026-12-25T08:30:00.000Z',
    resume_at: '2026-12-25T13:00:00.000Z',
  });
});

test('half-day hold begins on approval if approval happens during the leave window', () => {
  const window = halfDayTaskHoldWindow({
    from_date: '2026-12-25',
    to_date: '2026-12-25',
    is_half_day: true,
    half_day_period: 'first_half',
  }, new Date('2026-12-25T05:30:00Z'));

  assert.deepEqual(window, {
    held_at: '2026-12-25T05:30:00.000Z',
    resume_at: '2026-12-25T07:30:00.000Z',
  });
});

test('leave task actions require approval and an active leave window', () => {
  const leave = {
    from_date: '2026-12-26',
    to_date: '2026-12-26',
    status: 'Approved',
    is_half_day: false,
  };

  assert.equal(approvedLeaveTaskActionWindowIsActive({ ...leave, status: 'Pending' }, new Date('2026-12-26T04:00:00Z')), false);
  assert.equal(approvedLeaveTaskActionWindowIsActive(leave, new Date('2026-12-26T03:59:59Z')), false);
  assert.equal(approvedLeaveTaskActionWindowIsActive(leave, new Date('2026-12-26T04:00:00Z')), true);
  assert.equal(approvedLeaveTaskActionWindowIsActive(leave, new Date('2026-12-27T04:00:00Z')), false);
});

test('second-half leave task actions start at 14:00 IST and end at 18:30 IST', () => {
  const leave = {
    from_date: '2026-12-26',
    to_date: '2026-12-26',
    status: 'Approved',
    is_half_day: true,
    half_day_period: 'second_half',
  };

  assert.equal(approvedLeaveTaskActionWindowIsActive(leave, new Date('2026-12-26T08:29:59Z')), false);
  assert.equal(approvedLeaveTaskActionWindowIsActive(leave, new Date('2026-12-26T08:30:00Z')), true);
  assert.equal(approvedLeaveTaskActionWindowIsActive(leave, new Date('2026-12-26T13:00:00Z')), false);
});

test('approved leave cannot be cancelled from its leave-window start', () => {
  const leave = {
    from_date: '2026-12-26',
    to_date: '2026-12-26',
    status: 'Approved',
    is_half_day: true,
    half_day_period: 'second_half',
  };

  assert.equal(approvedLeaveTaskWindowHasStarted({ ...leave, status: 'Pending' }, new Date('2026-12-26T09:00:00Z')), false);
  assert.equal(approvedLeaveTaskWindowHasStarted(leave, new Date('2026-12-26T08:29:59Z')), false);
  assert.equal(approvedLeaveTaskWindowHasStarted(leave, new Date('2026-12-26T08:30:00Z')), true);
  assert.equal(approvedLeaveTaskWindowHasStarted(leave, new Date('2026-12-27T00:00:00Z')), true);
});

test('late processing starts a leave task hold when it is actually applied', () => {
  const window = approvedLeaveTaskHoldWindow({
    from_date: '2026-12-25',
    to_date: '2026-12-25',
    is_half_day: true,
    half_day_period: 'first_half',
  }, new Date('2026-12-25T05:30:00Z'));

  assert.deepEqual(window, {
    held_at: '2026-12-25T05:30:00.000Z',
    resume_at: '2026-12-25T07:30:00.000Z',
  });
});

test('full-day task hold is scheduled for leave dates and not activated early', () => {
  const leave = {
    from_date: '2027-01-04',
    to_date: '2027-01-05',
    is_half_day: false,
  };
  assert.deepEqual(leaveTaskHoldWindow(leave), {
    held_at: '2027-01-04T04:00:00.000Z',
    resume_at: '2027-01-06T04:00:00.000Z',
  });
  assert.deepEqual(approvedLeaveTaskHoldWindow(leave, new Date('2027-01-03T08:00:00Z')), {
    held_at: '2027-01-04T04:00:00.000Z',
    resume_at: '2027-01-06T04:00:00.000Z',
  });
});

test('half-day hold is not scheduled after its window ends', () => {
  const window = halfDayTaskHoldWindow({
    from_date: '2026-12-25',
    to_date: '2026-12-25',
    is_half_day: true,
    half_day_period: 'second_half',
  }, new Date('2026-12-25T13:00:00Z'));

  assert.equal(window, null);
});

test('scheduled task hold is active only between its exact boundaries', () => {
  const task = {
    task_events: [{
      action: 'leave_task_hold',
      held_at: '2026-12-25T04:00:00.000Z',
      resume_at: '2026-12-25T07:30:00.000Z',
    }],
  };

  assert.equal(activeLeaveTaskHold(task, new Date('2026-12-25T03:59:59Z')), null);
  assert.ok(activeLeaveTaskHold(task, new Date('2026-12-25T04:00:00Z')));
  assert.equal(activeLeaveTaskHold(task, new Date('2026-12-25T07:30:00Z')), null);
});

test('scheduled half-day hold extends the employee deadline and excludes paused time from overdue hours', () => {
  const task = {
    status: 'In Progress',
    accepted_at: '2026-12-25T04:30:00.000Z',
    work_due_at: '2026-12-25T06:30:00.000Z',
    task_events: [{
      action: 'leave_task_hold',
      held_at: '2026-12-25T04:00:00.000Z',
      resume_at: '2026-12-25T07:30:00.000Z',
    }],
  };

  assert.equal(employeeDueDate(task).toISOString(), '2026-12-25T10:30:00.000Z');
  assert.equal(employeeOverdueWorkingHoursAt(task, '2026-12-25T11:00:00.000Z'), 0.5);
});

test('future scheduled leave does not change the task deadline before leave starts', () => {
  const task = {
    status: 'In Progress',
    accepted_at: '2027-01-03T04:00:00.000Z',
    work_due_at: '2027-01-03T06:00:00.000Z',
    task_events: [{
      action: 'leave_task_hold',
      held_at: '2027-01-04T04:00:00.000Z',
      resume_at: '2027-01-06T04:00:00.000Z',
    }],
  };

  assert.equal(
    employeeDueDate(task, new Date('2027-01-03T08:00:00Z')).toISOString(),
    '2027-01-03T06:00:00.000Z',
  );
});
