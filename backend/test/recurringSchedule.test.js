const test = require('node:test');
const assert = require('node:assert/strict');
const {
  addDateMonths,
  completionDateOnly,
  getAfterCompletionMonthInterval,
  getAfterCompletionOccurrences,
  getMonthlyOccurrencesInRange,
  getDayInterval,
  getProjectStartWindowOccurrence,
  getWeeklyOccurrencesInRange,
  isDayIntervalOccurrence,
  isMonthlyOccurrenceDate,
} = require('../lib/recurringSchedule');

test('weekly schedules keep selected weekdays and repeat every seven days', () => {
  const task = { frequency_days: 'days:1,5;interval:7', start_date: '2026-12-07' };

  assert.deepEqual(
    getWeeklyOccurrencesInRange(task, '2026-12-07', '2026-12-20'),
    ['2026-12-07', '2026-12-11', '2026-12-14', '2026-12-18']
  );
});

test('weekday-only weekly schedules keep their existing behavior', () => {
  const task = { frequency_days: '1,5', start_date: '2026-12-07' };

  assert.deepEqual(
    getWeeklyOccurrencesInRange(task, '2026-12-07', '2026-12-20'),
    ['2026-12-07', '2026-12-11', '2026-12-14', '2026-12-18']
  );
});

test('a 15-day weekly interval repeats on the selected weekday every other week', () => {
  const task = { frequency_days: 'days:1;interval:15', start_date: '2026-11-30' };

  assert.deepEqual(
    getWeeklyOccurrencesInRange(task, '2026-11-30', '2026-12-31'),
    ['2026-11-30', '2026-12-14', '2026-12-28']
  );
});

test('every-other-week schedule anchors to the first selected weekday after its start date', () => {
  const task = { frequency_days: 'days:1;interval:15', start_date: '2026-11-25' };

  assert.deepEqual(
    getWeeklyOccurrencesInRange(task, '2026-11-25', '2026-12-31'),
    ['2026-11-30', '2026-12-14', '2026-12-28']
  );
});

test('every-other-week cadence stays anchored across the schedule range', () => {
  const task = { frequency_days: 'days:1;interval:15', start_date: '2026-12-07' };

  assert.deepEqual(
    getWeeklyOccurrencesInRange(task, '2026-12-07', '2027-01-31'),
    ['2026-12-07', '2026-12-21', '2027-01-04', '2027-01-18']
  );
});

test('weekly day intervals recur from the task start date', () => {
  const task = { frequency_days: 'every:7', start_date: '2026-12-01' };

  assert.equal(getDayInterval(task.frequency_days), 7);
  assert.equal(isDayIntervalOccurrence(task, '2026-12-01'), true);
  assert.equal(isDayIntervalOccurrence(task, '2026-12-08'), true);
  assert.equal(isDayIntervalOccurrence(task, '2026-12-15'), true);
  assert.equal(isDayIntervalOccurrence(task, '2026-12-09'), false);
});

test('weekly intervals support longer cadences and reject invalid values', () => {
  const task = { frequency_days: 'every:15', start_date: '2026-12-01' };

  assert.equal(getDayInterval(task.frequency_days), 15);
  assert.equal(isDayIntervalOccurrence(task, '2026-12-16'), true);
  assert.equal(isDayIntervalOccurrence(task, '2026-12-15'), false);
  assert.equal(getDayInterval('every:0'), null);
  assert.equal(getDayInterval('every:2147483648'), null);
  assert.equal(getDayInterval('0,1'), null);
});

test('a monthly day range creates one occurrence with a deadline at the end of the range', () => {
  const task = {
    frequency_days: '1-5',
    start_date: '2026-12-01',
  };

  const occurrences = getMonthlyOccurrencesInRange(
    task,
    '2026-12-01',
    '2027-01-31',
    '2027-01-03'
  );

  assert.deepEqual(occurrences.map(({ due_date }) => due_date), [
    '2026-12-05',
    '2027-01-05',
  ]);
});

test('a monthly occurrence is not available before its completion window starts', () => {
  const occurrences = getMonthlyOccurrencesInRange(
    { frequency_days: '1-5', start_date: '2026-12-01' },
    '2026-12-01',
    '2026-12-31',
    '2026-11-30'
  );

  assert.deepEqual(occurrences, []);
});

test('a task created during the monthly window becomes available immediately', () => {
  const occurrences = getMonthlyOccurrencesInRange(
    { frequency_days: '1-5', start_date: '2026-12-03' },
    '2026-12-01',
    '2026-12-31',
    '2026-12-03'
  );

  assert.equal(occurrences[0].available_from, '2026-12-03');
  assert.equal(occurrences[0].due_date, '2026-12-05');
});

test('monthly windows respect task start and end dates and short months', () => {
  const occurrences = getMonthlyOccurrencesInRange(
    {
      frequency_days: '28-31',
      start_date: '2026-02-01',
      end_date: '2026-03-29',
    },
    '2026-02-01',
    '2026-03-31',
    '2026-03-31'
  );

  assert.deepEqual(occurrences.map(({ due_date }) => due_date), [
    '2026-02-28',
    '2026-03-29',
  ]);
});

test('only the final day of a monthly range is a recurring occurrence date', () => {
  const task = { frequency_days: '1-5', start_date: '2026-12-01' };

  assert.equal(isMonthlyOccurrenceDate(task, '2026-12-02'), false);
  assert.equal(isMonthlyOccurrenceDate(task, '2026-12-05'), true);
});

test('project-start window creates one occurrence due exactly 45 days after start', () => {
  assert.deepEqual(
    getProjectStartWindowOccurrence({ start_date: '2026-12-01' }),
    {
      available_from: '2026-12-01',
      due_date: '2027-01-15',
    }
  );
  assert.equal(getProjectStartWindowOccurrence({ start_date: null }), null);
});

test('after-every-N-months intervals require a whole number from 1 to 120', () => {
  const task = {
    frequency_days: '2',
    start_date: '2026-12-01',
  };

  assert.equal(getAfterCompletionMonthInterval(task.frequency_days), 2);
  assert.equal(getAfterCompletionMonthInterval('0'), null);
  assert.equal(getAfterCompletionMonthInterval('121'), null);
  assert.equal(getAfterCompletionMonthInterval('after_completion_months:2'), null);
});

test('after-every-N-months tasks start after Budget Preparation and recur every N months', () => {
  const task = {
    frequency_days: '2',
    start_date: '2026-12-01',
  };

  assert.deepEqual(
    getAfterCompletionOccurrences(task, '2027-01-15', '2027-01-01', '2027-06-30'),
    ['2027-03-15', '2027-05-15']
  );
  assert.deepEqual(
    getAfterCompletionOccurrences(
      { ...task, start_date: '2027-04-01' },
      '2027-01-15',
      '2027-01-01',
      '2027-06-30'
    ),
    ['2027-05-15']
  );
});

test('month addition clamps dates to the last day of shorter months', () => {
  assert.equal(addDateMonths('2027-01-31', 1), '2027-02-28');
  assert.equal(addDateMonths('2028-01-31', 1), '2028-02-29');
});

test('completion timestamps use the project timezone calendar date', () => {
  assert.equal(completionDateOnly('2027-02-20T20:00:00.000Z'), '2027-02-21');
});
