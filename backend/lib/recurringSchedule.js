function dateOnly(value) {
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString().slice(0, 10);
  }
  const date = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(date) ? date : null;
}

function completionDateOnly(value) {
  const raw = String(value || '');
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const parsed = new Date(raw);
  if (Number.isNaN(parsed.getTime())) return null;
  return parsed.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}

function getDayInterval(frequencyDays) {
  const match = String(frequencyDays || '').match(/^every:([1-9]\d*)$/);
  if (!match) return null;
  const interval = Number(match[1]);
  return Number.isSafeInteger(interval) && interval > 0 && interval <= 2147483647
    ? interval
    : null;
}

function getAfterCompletionMonthInterval(frequencyDays) {
  const match = String(frequencyDays || '').match(/^([1-9]\d{0,2})$/);
  if (!match) return null;
  const interval = Number(match[1]);
  return Number.isSafeInteger(interval) && interval <= 120 ? interval : null;
}

function addDateMonths(ymd, months) {
  const date = dateOnly(ymd);
  if (!date || !Number.isSafeInteger(months) || months < 1 || months > 120000) return null;
  const [year, month, day] = date.split('-').map(Number);
  const targetMonthIndex = year * 12 + month - 1 + months;
  const targetYear = Math.floor(targetMonthIndex / 12);
  const targetMonth = (targetMonthIndex % 12) + 1;
  const lastDay = new Date(Date.UTC(targetYear, targetMonth, 0)).getUTCDate();
  const pad = (value) => String(value).padStart(2, '0');
  return `${targetYear}-${pad(targetMonth)}-${pad(Math.min(day, lastDay))}`;
}

function getAfterCompletionOccurrences(task, completionDate, fromDate, throughDate) {
  const interval = getAfterCompletionMonthInterval(task?.frequency_days);
  const anchor = completionDateOnly(completionDate);
  const rangeStart = dateOnly(fromDate);
  const rangeEnd = dateOnly(throughDate);
  const taskStart = dateOnly(task?.start_date);
  const taskEnd = task?.end_date ? dateOnly(task.end_date) : null;
  if (!interval || !anchor || !rangeStart || !rangeEnd || !taskStart || rangeStart > rangeEnd) return [];

  const firstAllowedDate = rangeStart < taskStart ? taskStart : rangeStart;
  const lastAllowedDate = taskEnd && taskEnd < rangeEnd ? taskEnd : rangeEnd;
  if (firstAllowedDate > lastAllowedDate) return [];

  const [anchorYear, anchorMonth] = anchor.split('-').map(Number);
  const [firstYear, firstMonth] = firstAllowedDate.split('-').map(Number);
  const elapsedMonths = (firstYear - anchorYear) * 12 + firstMonth - anchorMonth;
  let intervalCount = Math.max(1, Math.floor(elapsedMonths / interval));
  let dueDate = addDateMonths(anchor, intervalCount * interval);
  while (dueDate && dueDate < firstAllowedDate) {
    intervalCount += 1;
    dueDate = addDateMonths(anchor, intervalCount * interval);
  }

  const occurrences = [];
  while (dueDate && dueDate <= lastAllowedDate) {
    occurrences.push(dueDate);
    intervalCount += 1;
    dueDate = addDateMonths(anchor, intervalCount * interval);
  }
  return occurrences;
}

function isDayIntervalOccurrence(task, date) {
  const interval = getDayInterval(task?.frequency_days);
  const startDate = dateOnly(task?.start_date);
  const occurrenceDate = dateOnly(date);
  if (!interval || !startDate || !occurrenceDate || occurrenceDate < startDate) return false;
  const elapsedDays = (Date.parse(`${occurrenceDate}T00:00:00Z`) - Date.parse(`${startDate}T00:00:00Z`)) / 86400000;
  return Number.isInteger(elapsedDays) && elapsedDays % interval === 0;
}

function parseWeeklyDayFrequency(frequencyDays) {
  const match = String(frequencyDays || '').match(/^days:([0-6](?:,[0-6])*)[;]interval:(\d+)$/);
  if (!match) return null;
  const intervalDays = Number(match[2]);
  if (!Number.isSafeInteger(intervalDays) || intervalDays < 1 || intervalDays > 2147483647) {
    return null;
  }
  return {
    days: [...new Set(match[1].split(',').map(Number))],
    intervalDays,
  };
}

function addDateDays(ymd, days) {
  const date = new Date(`${ymd}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function getWeekday(ymd) {
  const [year, month, day] = ymd.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay();
}

function getWeeklyOccurrencesInRange(task, fromDate, toDate) {
  const rangeStart = dateOnly(fromDate);
  const rangeEnd = dateOnly(toDate);
  const taskStart = dateOnly(task?.start_date);
  const taskEnd = task?.end_date ? dateOnly(task.end_date) : null;
  if (!rangeStart || !rangeEnd || !taskStart || rangeStart > rangeEnd) return [];

  const interval = getDayInterval(task?.frequency_days);
  if (interval) {
    const start = rangeStart < taskStart ? taskStart : rangeStart;
    const occurrences = [];
    for (let date = start; date <= rangeEnd && (!taskEnd || date <= taskEnd); date = addDateDays(date, 1)) {
      if (isDayIntervalOccurrence(task, date)) occurrences.push(date);
    }
    return occurrences;
  }

  const schedule = parseWeeklyDayFrequency(task?.frequency_days);
  const selectedDays = schedule?.days ||
    String(task?.frequency_days || '').split(',').map(Number).filter((day) => Number.isInteger(day) && day >= 0 && day <= 6);
  if (!selectedDays.length) return [];

  // The 15-day choice is a fortnight cadence: keep the selected weekday and skip one week.
  const weeksBetweenOccurrences = schedule?.intervalDays === 15 ? 2 : 1;
  let firstSelectedDate = taskStart;
  for (let offset = 0; offset < 7; offset += 1) {
    const candidate = addDateDays(taskStart, offset);
    if (selectedDays.includes(getWeekday(candidate))) {
      firstSelectedDate = candidate;
      break;
    }
  }
  const [startYear, startMonth, startDay] = firstSelectedDate.split('-').map(Number);
  const startWeek = new Date(Date.UTC(startYear, startMonth - 1, startDay));
  startWeek.setUTCDate(startWeek.getUTCDate() - startWeek.getUTCDay());
  const startWeekYmd = startWeek.toISOString().slice(0, 10);
  const start = rangeStart < taskStart ? taskStart : rangeStart;
  const occurrences = [];
  for (let date = start; date <= rangeEnd && (!taskEnd || date <= taskEnd); date = addDateDays(date, 1)) {
    if (!selectedDays.includes(getWeekday(date))) continue;
    const elapsedDays = (
      Date.parse(`${date}T00:00:00Z`) - Date.parse(`${startWeekYmd}T00:00:00Z`)
    ) / 86400000;
    const elapsedWeeks = Math.floor(elapsedDays / 7);
    if (elapsedWeeks % weeksBetweenOccurrences === 0) occurrences.push(date);
  }
  return occurrences;
}

function parseMonthlyDayRange(frequencyDays, startDate) {
  const fallbackDay = Number(dateOnly(startDate)?.slice(8, 10)) || 1;
  const raw = String(frequencyDays || '').trim();
  const rangeMatch = raw.match(/^(\d{1,2})\s*-\s*(\d{1,2})$/);
  let from;
  let to;

  if (rangeMatch) {
    from = Number(rangeMatch[1]);
    to = Number(rangeMatch[2]);
  } else {
    from = Number(raw.split(',')[0].trim());
    to = from;
  }

  if (!Number.isFinite(from) || from < 1 || from > 31) from = fallbackDay;
  if (!Number.isFinite(to) || to < 1 || to > 31) to = from;
  from = Math.min(31, Math.max(1, Math.floor(from)));
  to = Math.min(31, Math.max(1, Math.floor(to)));
  if (to < from) [from, to] = [to, from];

  return { from, to };
}

function getMonthlyOccurrencesInRange(task, fromDate, toDate, availableThrough = toDate) {
  const rangeStart = dateOnly(fromDate);
  const rangeEnd = dateOnly(toDate);
  const availableThroughDate = dateOnly(availableThrough);
  const taskStart = dateOnly(task?.start_date);
  const taskEnd = task?.end_date ? dateOnly(task.end_date) : null;
  if (!rangeStart || !rangeEnd || !availableThroughDate || !taskStart || rangeStart > rangeEnd) {
    return [];
  }

  const { from, to } = parseMonthlyDayRange(task.frequency_days, task.start_date);
  const [firstYear, firstMonth] = rangeStart.slice(0, 7).split('-').map(Number);
  const [lastYear, lastMonth] = rangeEnd.slice(0, 7).split('-').map(Number);
  const occurrences = [];

  for (let year = firstYear, month = firstMonth; year < lastYear || (year === lastYear && month <= lastMonth);) {
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    const pad = (value) => String(value).padStart(2, '0');
    const monthStart = `${year}-${pad(month)}-${pad(Math.min(from, lastDay))}`;
    const monthEnd = `${year}-${pad(month)}-${pad(Math.min(to, lastDay))}`;
    const availableFrom = monthStart < taskStart ? taskStart : monthStart;
    const dueDate = taskEnd && taskEnd < monthEnd ? taskEnd : monthEnd;

    if (
      (!taskEnd || taskEnd >= monthStart) &&
      availableFrom <= dueDate &&
      availableFrom <= availableThroughDate &&
      dueDate >= rangeStart &&
      dueDate <= rangeEnd
    ) {
      occurrences.push({
        window_start: monthStart,
        available_from: availableFrom,
        window_end: monthEnd,
        due_date: dueDate,
      });
    }

    if (month === 12) {
      year += 1;
      month = 1;
    } else {
      month += 1;
    }
  }

  return occurrences;
}

function isMonthlyOccurrenceDate(task, dueDate) {
  const date = dateOnly(dueDate);
  return !!date && getMonthlyOccurrencesInRange(task, date, date, date)
    .some((occurrence) => occurrence.due_date === date);
}

function getProjectStartWindowOccurrence(task) {
  const startDate = dateOnly(task?.start_date);
  if (!startDate) return null;

  const dueDate = new Date(`${startDate}T00:00:00.000Z`);
  dueDate.setUTCDate(dueDate.getUTCDate() + 45);
  return {
    available_from: startDate,
    due_date: dueDate.toISOString().slice(0, 10),
  };
}

module.exports = {
  addDateMonths,
  completionDateOnly,
  getAfterCompletionMonthInterval,
  getAfterCompletionOccurrences,
  getDayInterval,
  getMonthlyOccurrencesInRange,
  getProjectStartWindowOccurrence,
  getWeeklyOccurrencesInRange,
  isDayIntervalOccurrence,
  isMonthlyOccurrenceDate,
  parseWeeklyDayFrequency,
  parseMonthlyDayRange,
};
