const WORK_START_ACTIONS = new Set([
  'start_task',
  'reaccept_task',
  'resume',
  'correction',
  'updation',
  'verification_rejected',
]);
const WORK_STOP_ACTIONS = new Set([
  'send_for_verification',
  'hold',
  'rescheduled_by_admin',
]);

function eventsOf(task) {
  if (Array.isArray(task?.task_events)) return task.task_events;
  if (typeof task?.task_events !== 'string') return [];
  try {
    const parsed = JSON.parse(task.task_events);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function timestamp(value) {
  if (!value) return null;
  const parsed = Date.parse(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function fmsEmployeeWorkOverlapsRange(task, {
  now,
  rangeStart,
  rangeEnd,
}) {
  const events = eventsOf(task)
    .filter((event) => event?.at && timestamp(event.at) != null)
    .sort((a, b) => timestamp(a.at) - timestamp(b.at));
  const submissions = events.filter((event) => event.action === 'send_for_verification');
  const firstWorkStart = events.find((event) => WORK_START_ACTIONS.has(event.action));
  const firstSubmission = submissions[0];
  const acceptedAt = timestamp(task?.accepted_at);
  const firstWorkStartAt = timestamp(firstWorkStart?.at);
  const firstSubmissionAt = timestamp(firstSubmission?.at);
  let activeStart = null;
  if (
    acceptedAt != null
    && (
      firstWorkStartAt == null
      || (firstSubmissionAt != null && firstSubmissionAt < firstWorkStartAt)
      || firstWorkStart?.action === 'resume'
    )
  ) {
    activeStart = acceptedAt;
  }

  let overlapsRange = false;
  const activeIntervalOverlapsRange = (endAt) => {
    const end = timestamp(endAt);
    if (activeStart != null && end != null && end > activeStart) {
      overlapsRange = overlapsRange || Math.max(activeStart, rangeStart) < Math.min(end, rangeEnd);
    }
    activeStart = null;
  };

  for (const event of events) {
    if (WORK_START_ACTIONS.has(event.action)) {
      if (activeStart != null) activeIntervalOverlapsRange(event.at);
      activeStart = timestamp(event.at);
    } else if (event.action === 'reschedule_approved' && !event.planned_work_due_at) {
      activeIntervalOverlapsRange(event.at);
    } else if (WORK_STOP_ACTIONS.has(event.action)) {
      activeIntervalOverlapsRange(event.at);
    }
  }

  const status = String(task?.status || '').toLowerCase();
  const verificationStatus = String(task?.verification_status || '').toLowerCase();
  const isFinished = ['completed', 'rejected'].includes(status) || verificationStatus === 'verified';
  if (activeStart != null && !task?.is_on_hold && !isFinished && verificationStatus !== 'pending verification') {
    activeIntervalOverlapsRange(now);
  }

  return overlapsRange;
}
