import test from 'node:test';
import assert from 'node:assert/strict';
import { fmsEmployeeWorkOverlapsRange } from './fmsEmployeeHours.js';

const fullRange = {
  rangeStart: Date.parse('2026-12-01T00:00:00.000Z'),
  rangeEnd: Date.parse('2027-01-01T00:00:00.000Z'),
};

test('dashboard range overlap follows FMS employee-active intervals', () => {
  const task = {
    status: 'Pending',
    verification_status: 'Pending Verification',
    accepted_at: '2026-12-09T04:00:00.000Z',
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T04:30:00.000Z', action: 'hold' },
      { at: '2026-12-09T05:00:00.000Z', action: 'resume' },
      { at: '2026-12-09T05:30:00.000Z', action: 'send_for_verification' },
      { at: '2026-12-09T06:30:00.000Z', action: 'correction' },
      { at: '2026-12-09T07:00:00.000Z', action: 'send_for_verification' },
    ],
  };
  assert.equal(fmsEmployeeWorkOverlapsRange(task, {
    ...fullRange,
    now: new Date('2026-12-09T07:30:00.000Z'),
    rangeStart: Date.parse('2026-12-09T05:00:00.000Z'),
    rangeEnd: Date.parse('2026-12-09T05:30:00.000Z'),
  }), true);
});

test('verification wait is not considered active work for dashboard range filtering', () => {
  const task = {
    status: 'Pending',
    verification_status: 'Pending Verification',
    task_events: [
      { at: '2026-12-09T04:00:00.000Z', action: 'start_task' },
      { at: '2026-12-09T05:00:00.000Z', action: 'send_for_verification' },
    ],
  };

  const overlapsRange = fmsEmployeeWorkOverlapsRange(task, {
    ...fullRange,
    now: new Date('2026-12-09T06:00:00.000Z'),
    rangeStart: Date.parse('2026-12-09T05:00:00.000Z'),
    rangeEnd: Date.parse('2026-12-09T06:00:00.000Z'),
  });

  assert.equal(overlapsRange, false);
});
