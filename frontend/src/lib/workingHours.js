const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

function toDate(value) {
  const date = value instanceof Date ? new Date(value.getTime()) : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function toIst(date) {
  return new Date(date.getTime() + IST_OFFSET_MS);
}

function fromIst(date) {
  return new Date(date.getTime() - IST_OFFSET_MS);
}

function atIst(date, hour, minute) {
  const result = new Date(date);
  result.setUTCHours(hour, minute, 0, 0);
  return result;
}

function nextIstMorning(date) {
  const result = new Date(date);
  result.setUTCDate(result.getUTCDate() + 1);
  return atIst(result, 9, 30);
}

function snapIst(value) {
  let date = new Date(value);
  for (let guard = 0; guard < 40; guard += 1) {
    if (date.getUTCDay() === 0) {
      date = nextIstMorning(date);
      continue;
    }

    const dayStart = atIst(date, 9, 30);
    const dayEnd = atIst(date, 18, 30);
    const lunchStart = atIst(date, 13, 0);
    const lunchEnd = atIst(date, 14, 0);
    if (date < dayStart) {
      date = dayStart;
      continue;
    }
    if (date >= dayEnd) {
      date = nextIstMorning(date);
      continue;
    }
    if (date >= lunchStart && date < lunchEnd) {
      date = lunchEnd;
      continue;
    }
    return date;
  }
  return date;
}

export function snapToWorkingMoment(value) {
  const date = toDate(value);
  return date ? fromIst(snapIst(toIst(date))) : new Date(Number.NaN);
}

export function addWorkingHours(startValue, hours, { fromNowIfToday = false, now = new Date() } = {}) {
  const start = toDate(startValue);
  if (!start) return new Date(Number.NaN);

  let current = snapIst(toIst(start));
  if (fromNowIfToday) {
    const nowDate = toDate(now);
    if (nowDate) {
      const startIst = toIst(start);
      const nowIst = toIst(nowDate);
      const sameIstDay = startIst.getUTCFullYear() === nowIst.getUTCFullYear()
        && startIst.getUTCMonth() === nowIst.getUTCMonth()
        && startIst.getUTCDate() === nowIst.getUTCDate();
      const snappedNow = snapIst(nowIst);
      if (sameIstDay && snappedNow > current) current = snappedNow;
    }
  }

  let remainingMs = (Number(hours) || 0) * 3600000;
  if (remainingMs <= 0) return fromIst(current);

  for (let guard = 0; guard < 1000 && remainingMs > 0; guard += 1) {
    const lunchStart = atIst(current, 13, 0);
    const segmentEnd = current < lunchStart ? lunchStart : atIst(current, 18, 30);
    const availableMs = segmentEnd - current;
    if (remainingMs <= availableMs) {
      current = new Date(current.getTime() + remainingMs);
      remainingMs = 0;
    } else {
      remainingMs -= availableMs;
      current = snapIst(segmentEnd);
    }
  }

  return fromIst(current);
}

export function elapsedWorkingHours(startValue, endValue) {
  const startDate = toDate(startValue);
  const endDate = toDate(endValue);
  if (!startDate || !endDate) return 0;

  const start = snapIst(toIst(startDate));
  const end = snapIst(toIst(endDate));
  if (end <= start) return 0;

  let totalMs = 0;
  let current = new Date(start);
  for (let guard = 0; guard < 1000 && current < end; guard += 1) {
    const lunchStart = atIst(current, 13, 0);
    const segmentEnd = current < lunchStart ? lunchStart : atIst(current, 18, 30);
    const effectiveEnd = end < segmentEnd ? end : segmentEnd;
    if (effectiveEnd > current) totalMs += effectiveEnd - current;
    if (end <= segmentEnd) break;
    current = snapIst(segmentEnd);
  }

  return totalMs / 3600000;
}
