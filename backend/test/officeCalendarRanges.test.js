const test = require('node:test');
const assert = require('node:assert/strict');
const { intersectDateRange, subtractDateRange } = require('../lib/officeCalendarRanges');

test('removes one middle date while preserving both sides', () => {
  assert.deepEqual(
    subtractDateRange('2027-01-01', '2027-01-10', '2027-01-05', '2027-01-05'),
    [
      { from: '2027-01-01', to: '2027-01-04' },
      { from: '2027-01-06', to: '2027-01-10' },
    ],
  );
});

test('subtracts ranges at either boundary and removes a fully covered range', () => {
  assert.deepEqual(
    subtractDateRange('2027-01-01', '2027-01-10', '2027-01-01', '2027-01-03'),
    [{ from: '2027-01-04', to: '2027-01-10' }],
  );
  assert.deepEqual(
    subtractDateRange('2027-01-01', '2027-01-10', '2027-01-08', '2027-01-10'),
    [{ from: '2027-01-01', to: '2027-01-07' }],
  );
  assert.deepEqual(
    subtractDateRange('2027-01-01', '2027-01-10', '2026-12-30', '2027-01-15'),
    [],
  );
});

test('leaves a non-overlapping range unchanged', () => {
  assert.equal(intersectDateRange('2027-01-01', '2027-01-03', '2027-01-04', '2027-01-05'), null);
  assert.deepEqual(
    subtractDateRange('2027-01-01', '2027-01-03', '2027-01-04', '2027-01-05'),
    [{ from: '2027-01-01', to: '2027-01-03' }],
  );
});
