const test = require('node:test');
const assert = require('node:assert/strict');
const {
  hasActiveVerifierGrant,
  verifierGrantWorkDueDate,
} = require('../../frontend/src/pages/taskflow/employeeOverdueHistory.js');

test('an active updation timer does not include overdue from before the verifier grant', () => {
  const task = {
    status: 'In Progress',
    verification_status: 'Updation Required',
    task_events: [
      { at: '2026-12-05T10:00:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-09T04:43:43.288Z', action: 'updation' },
    ],
  };

  assert.equal(hasActiveVerifierGrant(task, new Date('2026-12-09T05:00:00.000Z')), true);
});

test('active correction deadline overrides an older stored employee deadline', () => {
  const task = {
    status: 'In Progress',
    verification_status: 'Verification Rejected',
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

  assert.equal(
    verifierGrantWorkDueDate(task, new Date('2026-12-09T05:00:00.000Z')).toISOString(),
    '2026-12-09T05:30:00.000Z',
  );
});

test('a later employee submission ends the active verifier-grant timer', () => {
  const task = {
    status: 'Pending',
    verification_status: 'Pending Verification',
    task_events: [
      { at: '2026-12-09T04:43:43.288Z', action: 'updation' },
      { at: '2026-12-09T05:00:00.000Z', action: 'send_for_verification' },
    ],
  };

  assert.equal(hasActiveVerifierGrant(task, new Date('2026-12-09T05:30:00.000Z')), false);
});
