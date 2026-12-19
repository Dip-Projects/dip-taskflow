import test from 'node:test';
import assert from 'node:assert/strict';
import { addWorkingHours, elapsedWorkingHours } from './workingHours.js';

test('employee deadlines use IST office hours regardless of the runtime timezone', () => {
  assert.equal(addWorkingHours('2026-12-08T03:00:00.000Z', 2).toISOString(), '2026-12-08T06:00:00.000Z');
});

test('working-time calculations skip lunch, Sundays, and non-office hours', () => {
  assert.equal(
    elapsedWorkingHours('2026-12-12T11:00:00.000Z', '2026-12-14T05:30:00.000Z'),
    3.5,
  );
  assert.equal(addWorkingHours('2026-12-12T11:00:00.000Z', 3).toISOString(), '2026-12-14T05:00:00.000Z');
});

test('same-day deadline previews begin from now in IST', () => {
  assert.equal(
    addWorkingHours('2026-12-08T03:00:00.000Z', 2, {
      fromNowIfToday: true,
      now: new Date('2026-12-08T05:00:00.000Z'),
    }).toISOString(),
    '2026-12-08T07:00:00.000Z',
  );
});
