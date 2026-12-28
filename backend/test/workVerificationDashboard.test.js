const test = require('node:test');
const assert = require('node:assert/strict');
const { buildWorkVerificationDashboard } = require('../lib/workVerificationDashboard');

test('Work by employee project and task hours use FMS employee hours taken', () => {
  const task = {
    id: 'task-1',
    created_at: '2026-12-09T04:00:00.000Z',
    assigned_at: '2026-12-09T04:00:00.000Z',
    accepted_at: '2026-12-09T04:00:00.000Z',
    sent_for_verification_at: '2026-12-09T07:00:00.000Z',
    total_hold_seconds: 1800,
    status: 'Completed',
    verification_status: 'Verified',
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T04:30:00.000Z', action: 'hold' },
      { at: '2026-12-09T05:00:00.000Z', action: 'resume' },
      { at: '2026-12-09T05:30:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-09T06:30:00.000Z', action: 'correction' },
      { at: '2026-12-09T07:00:00.000Z', action: 'send_for_verification' },
    ],
    assigned_to_user: { id: 'employee-1', full_name: 'Employee One' },
    project: { id: 'project-1', name: 'Site One' },
    task_type: { name: 'Task Type' },
  };

  const dashboard = buildWorkVerificationDashboard([task], {
    srMap: { 'task-1': 1 },
  });
  const project = dashboard.by_employee[0].projects[0];

  assert.equal(project.hours, 1.5);
  assert.equal(project.completed_tasks[0].hours, 1.5);
});

test('Work & Verification dashboard omits rejected status tasks', () => {
  const dashboard = buildWorkVerificationDashboard([
    {
      id: 'rejected-task',
      status: 'Rejected',
      assigned_to_user: { id: 'employee-1', full_name: 'Employee One' },
      project: { id: 'project-1', name: 'Site One' },
    },
    {
      id: 'active-task',
      status: 'In Progress',
      assigned_to_user: { id: 'employee-1', full_name: 'Employee One' },
      project: { id: 'project-1', name: 'Site One' },
    },
  ]);

  assert.equal(dashboard.summary.total_tasks, 1);
  assert.deepEqual(dashboard.by_employee.map((employee) => employee.total), [1]);
  assert.equal(dashboard.project_employee_matrix.grand_total, 1);
});
