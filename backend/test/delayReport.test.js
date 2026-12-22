const test = require('node:test');
const assert = require('node:assert/strict');
const {
  buildDelayReportRows,
  buildEmpReportRows,
  empReportHtml,
  isEmpReportEmployee,
} = require('../lib/delayReport');

test('employee report shows assigned hours and each work-time addition separately', () => {
  const task = {
    id: 'task-1',
    assigned_at: '2026-12-01T04:00:00.000Z',
    accepted_at: '2026-12-01T04:30:00.000Z',
    original_hours_to_complete: 8.5,
    task_events: [
      { at: '2026-12-01T04:30:00.000Z', action: 'start_task', work_due_at: '2026-12-01T09:30:00.000Z' },
      { at: '2026-12-01T05:30:00.000Z', action: 'updation', extra_work_hours: 1, planned_work_due_at: '2026-12-01T11:00:00.000Z' },
      { at: '2026-12-01T06:30:00.000Z', action: 'correction', extra_work_hours: 2, planned_work_due_at: '2026-12-01T13:00:00.000Z' },
      { at: '2026-12-01T07:30:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-02T04:30:00.000Z', action: 'reschedule_approved', additional_hours_approved: 0.5, planned_work_due_at: '2026-12-02T09:00:00.000Z' },
      { at: '2026-12-02T05:30:00.000Z', action: 'overdue_extend', extra_hours: 1, extended_until: '2026-12-02T10:00:00.000Z' },
      { at: '2026-12-02T06:30:00.000Z', action: 'send_for_verification' },
    ],
  };

  const [row] = buildDelayReportRows([task], { now: new Date('2026-12-06T09:00:00.000Z') });

  assert.equal(row.hours_label, '4 + 1u + 2c + 0.5r + 1e');
  assert.equal(row.change_counts_label, 'Reschedule x1 · Updation x1 · Correction x1 · Extended x1');
  assert.equal(row.deadline_at, '2026-12-02T05:00:00.000Z');
  assert.equal(row.submitted_at, '2026-12-02T06:30:00.000Z');
  assert.equal(row.status, 'On Time');
});

test('Emp Report formats hold and resume durations as hours and minutes', () => {
  const task = {
    id: 'task-hold',
    assigned_to_user: { id: 'employee-1', full_name: 'Employee', department: 'Engg. Division' },
    task_events: [
      { at: '2026-12-01T04:30:00.000Z', action: 'hold', remaining_hours: 1.5 },
      { at: '2026-12-01T06:00:00.000Z', action: 'resume', remaining_hours: 1.5, hold_seconds: 5400 },
    ],
  };
  const [row] = buildEmpReportRows([task], { now: new Date('2026-12-01T07:00:00.000Z') });

  assert.match(row.hold_resume_label, /1h 30m left/);
  assert.match(row.hold_resume_label, /for 1h 30m/);
  assert.match(row.hold_resume_label, /Total hold 1h 30m/);
});

test('verification progress describes the allowed review time without SLA jargon', () => {
  const task = {
    id: 'task-verification-progress',
    verification_started_at: '2026-12-09T05:30:00.000Z',
    verification_allowed_hours: 1,
    task_events: [
      { at: '2026-12-09T05:00:00.000Z', action: 'send_for_verification' },
    ],
  };

  const [row] = buildDelayReportRows([task], { now: new Date('2026-12-09T06:00:00.000Z') });

  assert.equal(row.verify_status, 'In progress');
  assert.equal(row.verify_delay_label, 'Verifier has 1 hour to review');
});

test('Task Delay Report pauses verifier timing during approved leave', () => {
  const task = {
    id: 'task-verification-leave',
    status: 'In Progress',
    verification_status: 'Pending Verification',
    sent_for_verification_at: '2026-12-21T03:30:00.000Z',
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
    ],
  };

  const [row] = buildDelayReportRows([task], { now: new Date('2026-12-21T08:00:00.000Z') });

  assert.equal(row.verify_status, 'On Hold');
  assert.match(row.verify_due_label, /22 Dec/);
  assert.match(row.verify_delay_label, /Paused for approved leave until/);
});

test('Task Delay and Emp Reports compare FMS work time taken to total assigned hours', () => {
  const task = {
    id: 'task-performance',
    assigned_to_user: { id: 'employee-1', full_name: 'Employee', department: 'Engg. Division' },
    accepted_at: '2026-12-09T04:00:00.000Z',
    original_hours_to_complete: 1,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task', work_due_at: '2026-12-09T06:30:00.000Z' },
      { at: '2026-12-09T05:30:00.000Z', action: 'send_for_verification' },
    ],
  };

  const options = { now: new Date('2026-12-09T06:00:00.000Z') };
  const [delayRow] = buildDelayReportRows([task], options);
  const [empRow] = buildEmpReportRows([task], options);

  assert.equal(delayRow.total_hours_to_complete, 1);
  assert.equal(delayRow.deadline_at, '2026-12-09T05:00:00.000Z');
  assert.equal(delayRow.employee_hours_taken, 1.5);
  assert.equal(delayRow.status, 'Delayed');
  assert.equal(delayRow.delay_label, '30m');
  assert.equal(empRow.status, 'Delayed');
  assert.equal(empRow.timing_label, 'Delayed by 30m');
});

test('pending task becomes delayed only after employee work exceeds its assigned hours', () => {
  const task = {
    id: 'task-pending-performance',
    accepted_at: '2026-12-09T04:00:00.000Z',
    original_hours_to_complete: 1,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
    ],
  };

  const [row] = buildDelayReportRows([task], { now: new Date('2026-12-09T05:30:00.000Z') });

  assert.equal(row.employee_hours_taken, 1.5);
  assert.equal(row.status, 'Delayed');
  assert.equal(row.delay_label, '30m');
});

test('Emp Report early/delay matches the FMS employee-step total with extra hours', () => {
  const task = {
    id: 'task-extra-hours',
    assigned_to_user: { id: 'employee-1', full_name: 'Employee', department: 'MDO Office' },
    accepted_at: '2026-12-09T04:00:00.000Z',
    original_hours_to_complete: 2,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T04:30:00.000Z', action: 'updation', extra_work_hours: 1 },
      { at: '2026-12-09T05:30:00.000Z', action: 'send_for_verification' },
    ],
  };

  const [row] = buildEmpReportRows([task], { now: new Date('2026-12-09T06:00:00.000Z') });

  assert.equal(row.total_hours_to_complete, 2);
  assert.equal(row.hours_label, '1 + 1u');
  assert.equal(row.employee_hours_taken, 1.5);
  assert.equal(row.performance_delta_hours, 0.5);
  assert.equal(row.status, 'Delayed');
  assert.equal(row.timing_label, 'Delayed by 30m');
});

test('Emp Report keeps acceptance-plus-assigned-hours Due and uses FMS step timing', () => {
  const task = {
    id: 'task-emp-due',
    assigned_to_user: { id: 'employee-1', full_name: 'Employee', department: 'Engg. Division' },
    accepted_at: '2026-12-09T04:00:00.000Z',
    original_hours_to_complete: 3,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T04:30:00.000Z', action: 'updation', extra_work_hours: 1 },
      { at: '2026-12-09T05:00:00.000Z', action: 'correction', extra_work_hours: 1 },
      { at: '2026-12-09T06:30:00.000Z', action: 'send_for_verification' },
    ],
  };

  const [empRow] = buildEmpReportRows([task], { now: new Date('2026-12-09T08:00:00.000Z') });
  const [delayRow] = buildDelayReportRows([task], { now: new Date('2026-12-09T08:00:00.000Z') });

  assert.equal(empRow.hours_label, '1 + 1u + 1c');
  assert.equal(empRow.deadline_at, '2026-12-09T07:00:00.000Z');
  assert.equal(empRow.deadline_label, '09 Dec 12:30');
  assert.equal(empRow.employee_hours_taken, 2.5);
  assert.equal(empRow.submitted_at, '2026-12-09T06:30:00.000Z');
  assert.equal(empRow.status, 'Delayed');
  assert.equal(empRow.performance_delta_hours, 3.5);
  assert.equal(empRow.timing_label, 'Delayed by 3h 30m');
  const reportHtml = empReportHtml([empRow], { showEmployee: false });
  assert.match(reportHtml, /<th>Hours Taken<\/th>/);
  assert.match(reportHtml, />2h 30m<\/td>/);
  assert.equal(delayRow.deadline_at, '2026-12-09T07:00:00.000Z');
});

test('Emp Report Due uses the final employee-step deadline after correction', () => {
  const task = {
    id: 'task-final-step-due',
    assigned_to_user: { id: 'employee-1', full_name: 'Employee', department: 'Engg. Division' },
    accepted_at: '2026-12-09T04:00:00.000Z',
    original_hours_to_complete: 3,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task', work_due_at: '2026-12-09T07:00:00.000Z' },
      { at: '2026-12-09T06:00:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-09T06:30:00.000Z', action: 'correction', extra_work_hours: 1, planned_work_due_at: '2026-12-09T08:00:00.000Z' },
    ],
  };

  const [row] = buildEmpReportRows([task], { now: new Date('2026-12-09T07:00:00.000Z') });

  assert.equal(row.deadline_at, '2026-12-09T08:00:00.000Z');
  assert.equal(row.deadline_label, '09 Dec 13:30');
});

test('Emp Report timing follows FMS OVERDUE / EARLY rather than total hours taken', () => {
  const task = {
    id: 'task-emp-hold',
    assigned_to_user: { id: 'employee-1', full_name: 'Employee', department: 'Engg. Division' },
    accepted_at: '2026-12-09T04:00:00.000Z',
    original_hours_to_complete: 3,
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T05:00:00.000Z', action: 'hold' },
      { at: '2026-12-09T08:30:00.000Z', action: 'resume' },
      { at: '2026-12-09T10:30:00.000Z', action: 'send_for_verification' },
    ],
  };

  const [row] = buildEmpReportRows([task], { now: new Date('2026-12-09T10:00:00.000Z') });

  assert.equal(row.employee_hours_taken, 3);
  assert.equal(row.deadline_at, '2026-12-09T07:00:00.000Z');
  assert.equal(row.status, 'Delayed');
  assert.equal(row.performance_delta_hours, 2.5);
  assert.equal(row.timing_label, 'Delayed by 2h 30m');
});

test('Task Delay and Emp Reports reset active overdue timing to reschedule-granted hours', () => {
  const task = {
    id: 'task-reschedule-reset',
    status: 'In Progress',
    assigned_at: '2026-12-09T02:00:00.000Z',
    accepted_at: '2026-12-09T02:00:00.000Z',
    original_hours_to_complete: 6,
    hours_to_complete: 2,
    assigned_to_user: { id: 'employee-1', full_name: 'Employee', department: 'MDO Office' },
    task_events: [
      { at: '2026-12-09T02:00:00.000Z', action: 'start_task', work_due_at: '2026-12-09T04:00:00.000Z' },
      { at: '2026-12-09T03:00:00.000Z', action: 'resume', work_due_at: '2026-12-09T04:30:00.000Z' },
      {
        at: '2026-12-09T04:00:00.000Z',
        action: 'reschedule_approved',
        assigned_hours: 8,
        hours_done: 6,
        hours_remaining: 2,
        additional_hours_approved: 2,
        planned_work_due_at: '2026-12-09T06:00:00.000Z',
      },
    ],
  };

  const beforeDue = new Date('2026-12-09T05:30:00.000Z');
  const [delayBefore] = buildDelayReportRows([task], { now: beforeDue });
  const [empBefore] = buildEmpReportRows([task], { now: beforeDue });
  assert.equal(delayBefore.deadline_at, '2026-12-09T06:00:00.000Z');
  assert.equal(delayBefore.status, 'On Time');
  assert.equal(delayBefore.delay_label, 'Within assigned hours');
  assert.equal(empBefore.status, 'On Time');
  assert.equal(empBefore.timing_label, 'Within assigned hours');

  const [delayAfter] = buildDelayReportRows([task], { now: new Date('2026-12-09T06:30:00.000Z') });
  const [empAfter] = buildEmpReportRows([task], { now: new Date('2026-12-09T06:30:00.000Z') });
  assert.equal(delayAfter.status, 'Delayed');
  assert.equal(delayAfter.delay_label, '30m');
  assert.equal(empAfter.status, 'Delayed');
  assert.equal(empAfter.timing_label, 'Delayed by 30m');
});

test('employee report keeps tasks without hour additions as a single assigned-hours value', () => {
  const task = {
    id: 'task-2',
    original_hours_to_complete: 4,
    task_events: [{ at: '2026-12-01T04:30:00.000Z', action: 'start_task', work_due_at: '2026-12-01T09:30:00.000Z' }],
  };

  const [row] = buildDelayReportRows([task], { now: new Date('2026-12-01T08:00:00.000Z') });

  assert.equal(row.hours_label, '4');
});

test('Emp Report includes Engineering Division and MDO Office employees only', () => {
  const taskFor = (id, name, department, role = 'employee') => ({
    id,
    assigned_to_user: { id, full_name: name, department, role },
    original_hours_to_complete: 4,
  });
  const tasks = [
    taskFor('engineering', 'Engineering User', 'Engg. Division'),
    taskFor('mdo', 'MDO User', 'MDO Office'),
    taskFor('site', 'Site User', 'Site Engineer'),
    taskFor('hr', 'HR User', 'HR', 'hr'),
  ];

  const rows = buildEmpReportRows(tasks);

  assert.deepEqual(rows.map((row) => row.employee), ['Engineering User', 'MDO User']);
  assert.equal(isEmpReportEmployee({ department: 'Engineering', role: 'site_head' }), false);
});
