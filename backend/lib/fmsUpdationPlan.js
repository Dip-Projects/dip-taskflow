const { addWorkingHours } = require('./workingHours');

function fmsUpdationDueAt(event) {
  const recordedDue = event?.planned_work_due_at ? new Date(event.planned_work_due_at) : null;
  if (recordedDue && !Number.isNaN(recordedDue.getTime())) {
    return recordedDue.toISOString();
  }

  const requestedAt = event?.at ? new Date(event.at) : null;
  if (!requestedAt || Number.isNaN(requestedAt.getTime())) return null;

  const explicitHours = event.extra_work_hours;
  const timerHours = Number(event.timer_hours_after_updation);
  const remainingHours = Number(event.remaining_work_hours_at_submission);
  const inferredHours = Number.isFinite(timerHours) && Number.isFinite(remainingHours)
    ? Math.max(0, timerHours - remainingHours)
    : null;
  const hours = explicitHours != null && explicitHours !== ''
    && Number.isFinite(Number(explicitHours)) && Number(explicitHours) >= 0
    ? Number(explicitHours)
    : inferredHours ?? 0;

  return addWorkingHours(requestedAt, hours).toISOString();
}

module.exports = { fmsUpdationDueAt };
