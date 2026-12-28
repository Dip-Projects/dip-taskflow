const test = require('node:test');
const assert = require('node:assert/strict');
const {
  getRecurringCompletionTimingFields,
  normalizeCompletionDurationMinutes,
} = require('../lib/recurringCompletion');

test('completion timing stores the assigned duration and the scheduled due date', () => {
  const completedAt = '2026-12-23T12:15:00.000Z';

  assert.deepEqual(
    getRecurringCompletionTimingFields(
      { task_type: { name: 'Safety Check' }, completion_duration_minutes: 90 },
      { due_date: '2026-12-23' },
      completedAt
    ),
    {
      started_at: completedAt,
      duration_minutes: 90,
      work_due_at: '2026-12-23T18:29:59.999Z',
    }
  );
});

test('Deliverables keep their employee-start timer instead of admin completion timing', () => {
  assert.deepEqual(
    getRecurringCompletionTimingFields(
      { task_type: { name: 'Deliverable' }, completion_duration_minutes: 90 },
      { due_date: '2026-12-23' },
      '2026-12-23T12:15:00.000Z'
    ),
    {}
  );
});

test('completion duration is optional but must be a positive whole number', () => {
  assert.equal(normalizeCompletionDurationMinutes(null), null);
  assert.equal(normalizeCompletionDurationMinutes(''), null);
  assert.equal(normalizeCompletionDurationMinutes('90'), 90);
  assert.throws(() => normalizeCompletionDurationMinutes(0), RangeError);
  assert.throws(() => normalizeCompletionDurationMinutes(1.5), RangeError);
  assert.throws(() => normalizeCompletionDurationMinutes(2147483648), RangeError);
});
