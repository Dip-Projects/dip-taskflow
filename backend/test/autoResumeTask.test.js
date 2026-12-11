const test = require('node:test');
const assert = require('node:assert/strict');
const { chooseHeldTaskToResume } = require('../lib/autoResumeTask');

test('auto-resume chooses the held task with the greatest overdue', () => {
  const now = new Date('2026-12-10T05:00:00.000Z');
  const tasks = [
    {
      id: 'less-overdue',
      is_on_hold: true,
      accepted_at: '2026-12-09T04:00:00.000Z',
      work_due_at: '2026-12-10T04:00:00.000Z',
      status: 'In Progress',
    },
    {
      id: 'most-overdue',
      is_on_hold: true,
      accepted_at: '2026-12-09T04:00:00.000Z',
      work_due_at: '2026-12-09T06:00:00.000Z',
      status: 'In Progress',
    },
  ];

  assert.equal(chooseHeldTaskToResume(tasks, now)?.id, 'most-overdue');
});

test('auto-resume chooses the earliest due held task when none are overdue', () => {
  const now = new Date('2026-12-10T04:00:00.000Z');
  const tasks = [
    {
      id: 'later',
      is_on_hold: true,
      accepted_at: '2026-12-10T03:00:00.000Z',
      work_due_at: '2026-12-10T07:00:00.000Z',
      status: 'In Progress',
    },
    {
      id: 'earliest',
      is_on_hold: true,
      accepted_at: '2026-12-10T03:00:00.000Z',
      work_due_at: '2026-12-10T05:00:00.000Z',
      status: 'In Progress',
    },
  ];

  assert.equal(chooseHeldTaskToResume(tasks, now)?.id, 'earliest');
});
