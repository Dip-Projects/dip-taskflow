function dateOnly(value) {
  const day = String(value || '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : null;
}

function halfDayTaskHoldWindow(leave, approvedAt = new Date()) {
  const day = dateOnly(leave?.from_date);
  if (
    !leave?.is_half_day
    || !day
    || day !== dateOnly(leave?.to_date)
  ) return null;

  let startAt;
  let resumeAt;
  if (leave.half_day_period === 'first_half') {
    startAt = new Date(`${day}T09:30:00+05:30`);
    resumeAt = new Date(`${day}T13:00:00+05:30`);
  } else if (leave.half_day_period === 'second_half') {
    startAt = new Date(`${day}T14:00:00+05:30`);
    resumeAt = new Date(`${day}T18:30:00+05:30`);
  } else {
    return null;
  }

  const now = new Date(approvedAt);
  if (Number.isNaN(now.getTime()) || now >= resumeAt) return null;
  const heldAt = now > startAt ? now : startAt;
  return heldAt < resumeAt
    ? { held_at: heldAt.toISOString(), resume_at: resumeAt.toISOString() }
    : null;
}

function leaveTaskHoldWindow(leave) {
  const from = dateOnly(leave?.from_date);
  const to = dateOnly(leave?.to_date);
  if (!from || !to || to < from) return null;

  if (leave.is_half_day) {
    if (from !== to) return null;
    if (leave.half_day_period === 'first_half') {
      return {
        held_at: new Date(`${from}T09:30:00+05:30`).toISOString(),
        resume_at: new Date(`${from}T13:00:00+05:30`).toISOString(),
      };
    }
    if (leave.half_day_period === 'second_half') {
      return {
        held_at: new Date(`${from}T14:00:00+05:30`).toISOString(),
        resume_at: new Date(`${from}T18:30:00+05:30`).toISOString(),
      };
    }
    return null;
  }

  const startAt = new Date(`${from}T09:30:00+05:30`);
  const resumeAt = new Date(new Date(`${to}T09:30:00+05:30`).getTime() + 24 * 60 * 60 * 1000);
  return {
    held_at: startAt.toISOString(),
    resume_at: resumeAt.toISOString(),
  };
}

function approvedLeaveTaskHoldWindow(leave, approvedAt = new Date()) {
  const window = leaveTaskHoldWindow(leave);
  const now = new Date(approvedAt);
  if (!window || Number.isNaN(now.getTime())) return null;

  const startAt = new Date(window.held_at);
  const resumeAt = new Date(window.resume_at);
  if (now >= resumeAt) return null;
  const heldAt = now > startAt ? now : startAt;
  return heldAt < resumeAt
    ? { held_at: heldAt.toISOString(), resume_at: resumeAt.toISOString() }
    : null;
}

function approvedLeaveTaskActionWindowIsActive(leave, now = new Date()) {
  if (leave?.status !== 'Approved') return false;
  const window = leaveTaskHoldWindow(leave);
  const at = new Date(now);
  return !!window
    && !Number.isNaN(at.getTime())
    && new Date(window.held_at) <= at
    && at < new Date(window.resume_at);
}

function approvedLeaveTaskWindowHasStarted(leave, now = new Date()) {
  if (leave?.status !== 'Approved') return false;
  const window = leaveTaskHoldWindow(leave);
  const at = new Date(now);
  return !!window
    && !Number.isNaN(at.getTime())
    && new Date(window.held_at) <= at;
}

function leaveTaskHoldEvents(task) {
  const events = Array.isArray(task?.task_events) ? task.task_events : [];
  return events.filter((event) => (
    event?.action === 'leave_task_hold'
    && event.held_at
    && event.resume_at
    && !Number.isNaN(new Date(event.held_at).getTime())
    && !Number.isNaN(new Date(event.resume_at).getTime())
    && new Date(event.resume_at) > new Date(event.held_at)
  ));
}

function activeLeaveTaskHold(task, now = new Date()) {
  const at = new Date(now);
  if (Number.isNaN(at.getTime())) return null;
  return leaveTaskHoldEvents(task).find((event) => (
    new Date(event.held_at) <= at && at < new Date(event.resume_at)
  )) || null;
}

module.exports = {
  halfDayTaskHoldWindow,
  leaveTaskHoldWindow,
  approvedLeaveTaskHoldWindow,
  approvedLeaveTaskActionWindowIsActive,
  approvedLeaveTaskWindowHasStarted,
  leaveTaskHoldEvents,
  activeLeaveTaskHold,
};
