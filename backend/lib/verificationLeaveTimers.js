const { addWorkingHours, elapsedWorkingHours, addCalendarDays } = require('./workingHours');

function dateOnly(value) {
  const day = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function atIst(day, hour, minute) {
  if (!dateOnly(day)) return null;
  return new Date(`${day}T${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}:00+05:30`);
}

function leaveVerificationWindow(leave, now = new Date()) {
  const from = dateOnly(leave?.from_date);
  const to = dateOnly(leave?.to_date);
  if (!from || !to) return null;

  let startAt;
  let resumeAt;
  if (leave.is_half_day && from === to) {
    if (leave.half_day_period === 'first_half') {
      startAt = atIst(from, 9, 30);
      resumeAt = atIst(from, 14, 0);
    } else if (leave.half_day_period === 'second_half') {
      startAt = atIst(from, 14, 0);
      resumeAt = addCalendarDays(atIst(from, 9, 30), 1);
    } else {
      return null;
    }
  } else {
    startAt = atIst(from, 9, 30);
    resumeAt = addCalendarDays(atIst(to, 9, 30), 1);
  }

  const current = new Date(now);
  if (!startAt || !resumeAt || Number.isNaN(current.getTime()) || current >= resumeAt) return null;
  const heldAt = current > startAt ? current : startAt;
  return heldAt < resumeAt
    ? { held_at: heldAt.toISOString(), resume_at: resumeAt.toISOString() }
    : null;
}

function approvedVerificationLeaveWindow(leave, startedAt, approvedAt) {
  const started = new Date(startedAt);
  const approved = new Date(approvedAt || Date.now());
  if (Number.isNaN(started.getTime()) || Number.isNaN(approved.getTime())) return null;

  const window = leaveVerificationWindow(leave, approved);
  if (!window) return null;

  const heldAt = new Date(window.held_at);
  const resumeAt = new Date(window.resume_at);
  if (started > heldAt) heldAt.setTime(started.getTime());
  if (heldAt >= resumeAt) return null;
  return { held_at: heldAt.toISOString(), resume_at: resumeAt.toISOString() };
}

function eventList(task) {
  if (Array.isArray(task?.task_events)) return task.task_events;
  if (typeof task?.task_events === 'string') {
    try {
      const parsed = JSON.parse(task.task_events);
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  }
  return [];
}

function verificationLeaveIntervals(task, startedAt) {
  const start = new Date(startedAt);
  if (Number.isNaN(start.getTime())) return [];
  const events = eventList(task);
  const cancellations = events
    .filter((event) => event?.action === 'verification_leave_cancelled' && event.leave_id && event.at)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  const verificationEnds = events
    .filter((event) =>
      ['verified', 'verification_rejected'].includes(event?.action)
      && event.at
      && new Date(event.at) >= start
    )
    .sort((a, b) => new Date(a.at) - new Date(b.at));

  const raw = events
    .filter((event) => event?.action === 'verification_leave_hold' && event.at && event.resume_at)
    .map((event) => {
      const heldAt = new Date(event.at);
      let resumeAt = new Date(event.resume_at);
      if (
        Number.isNaN(heldAt.getTime())
        || Number.isNaN(resumeAt.getTime())
        || resumeAt <= heldAt
        || heldAt < start
      ) return null;

      const cancellation = cancellations.find((item) => String(item.leave_id) === String(event.leave_id));
      if (cancellation) {
        const cancelledAt = new Date(cancellation.at);
        if (cancelledAt <= heldAt) return null;
        if (cancelledAt < resumeAt) resumeAt = cancelledAt;
      }
      const verificationEnd = verificationEnds.find((item) => new Date(item.at) > start);
      if (verificationEnd) {
        const endedAt = new Date(verificationEnd.at);
        if (endedAt <= heldAt) return null;
        if (endedAt < resumeAt) resumeAt = endedAt;
      }
      if (resumeAt <= heldAt) return null;
      return { heldAt, resumeAt, event };
    })
    .filter(Boolean)
    .sort((a, b) => a.heldAt - b.heldAt);

  const merged = [];
  for (const interval of raw) {
    const previous = merged[merged.length - 1];
    if (previous && interval.heldAt <= previous.resumeAt) {
      if (interval.resumeAt > previous.resumeAt) previous.resumeAt = interval.resumeAt;
      previous.events.push(interval.event);
    } else {
      merged.push({
        heldAt: interval.heldAt,
        resumeAt: interval.resumeAt,
        events: [interval.event],
      });
    }
  }
  return merged;
}

function workingHoursInIntervals(intervals) {
  return intervals.reduce((total, interval) => (
    total + elapsedWorkingHours(interval.heldAt, interval.resumeAt)
  ), 0);
}

function verificationDueAfterLeave(task, baseDue, now = new Date()) {
  if (!baseDue) return null;
  const current = new Date(now);
  if (Number.isNaN(current.getTime())) return baseDue;
  const startedAt = task?.verification_started_at;
  if (!startedAt) return baseDue;
  const intervals = verificationLeaveIntervals(task, startedAt)
    .filter((interval) => interval.heldAt <= current);
  const heldHours = workingHoursInIntervals(intervals);
  if (heldHours <= 0) return baseDue;
  const shiftedDue = addWorkingHours(baseDue, heldHours);
  const lastResume = intervals[intervals.length - 1]?.resumeAt;
  return lastResume && shiftedDue < lastResume ? lastResume : shiftedDue;
}

function verificationLeaveOverdueAt(task, baseDue, now = new Date()) {
  if (!baseDue || !task?.verification_started_at) return null;
  const current = new Date(now);
  if (Number.isNaN(current.getTime())) return null;
  const intervals = verificationLeaveIntervals(task, task.verification_started_at);
  const active = intervals.find((interval) => interval.heldAt <= current && current < interval.resumeAt);
  const interval = active || intervals
    .filter((item) => item.resumeAt <= current)
    .slice(-1)[0];
  if (!interval) return null;
  const snapshot = Number(interval.events[0]?.overdue_hours_at_hold);
  let overdueAtHold = Number.isFinite(snapshot) && snapshot >= 0 ? snapshot : null;
  if (overdueAtHold == null) {
    const previous = intervals.filter((item) => item.resumeAt <= interval.heldAt);
    const dueBeforeHold = addWorkingHours(baseDue, workingHoursInIntervals(previous));
    overdueAtHold = Math.max(0, elapsedWorkingHours(dueBeforeHold, interval.heldAt));
  }
  if (active) return overdueAtHold;
  if (overdueAtHold <= 0) return null;
  return overdueAtHold + elapsedWorkingHours(interval.resumeAt, current);
}

function isVerificationOnLeave(task, now = new Date()) {
  if (String(task?.verification_status || '') !== 'Pending Verification') return false;
  if (!task?.verification_started_at) return false;
  const current = new Date(now);
  return verificationLeaveIntervals(task, task.verification_started_at)
    .some((interval) => interval.heldAt <= current && current < interval.resumeAt);
}

module.exports = {
  leaveVerificationWindow,
  approvedVerificationLeaveWindow,
  verificationLeaveIntervals,
  verificationDueAfterLeave,
  verificationLeaveOverdueAt,
  isVerificationOnLeave,
};
