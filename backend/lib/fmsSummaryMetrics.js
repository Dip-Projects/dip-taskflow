const { addWorkingHours, elapsedWorkingHours } = require('./workingHours');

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
const WORK_GRANT_ACTIONS = new Set(['correction', 'updation', 'verification_rejected']);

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
  const parsed = new Date(value).getTime();
  return Number.isFinite(parsed) ? parsed : null;
}

function numberOrNull(value) {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function roundHoursToMinute(hours) {
  return Math.round(hours * 60) / 60;
}

function formatAssignedHours(value) {
  return String(Number((Math.max(0, Number(value) || 0)).toFixed(2)));
}

function fmsAssignedHoursBreakdown(task) {
  const events = eventsOf(task)
    .filter((event) => event?.at && timestamp(event.at) != null)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  const additions = { updation: 0, correction: 0, reschedule: 0, extended: 0 };
  let currentDue = null;

  events.forEach((event) => {
    const previousDue = currentDue;
    const dueValue = event.extended_until || event.planned_work_due_at || event.work_due_at;
    const eventDue = dueValue ? new Date(dueValue) : null;
    if (eventDue && !Number.isNaN(eventDue.getTime())) currentDue = eventDue;

    if (event.action === 'updation' || event.action === 'correction' || event.action === 'verification_rejected') {
      const amount = numberOrNull(event.extra_work_hours ?? event.extra_hours);
      if (amount > 0) additions[event.action === 'updation' ? 'updation' : 'correction'] += amount;
    } else if (['reschedule_approved', 'rescheduled_by_admin'].includes(event.action)) {
      const amount = numberOrNull(event.additional_hours_approved ?? event.additional_hours);
      if (amount > 0) additions.reschedule += amount;
    } else if (event.action === 'overdue_extend') {
      const amount = numberOrNull(event.extra_hours ?? event.extra_work_hours);
      const derived = previousDue && currentDue && currentDue > previousDue
        ? elapsedWorkingHours(previousDue, currentDue)
        : 0;
      additions.extended += amount > 0 ? amount : derived;
    }
  });

  const recordedValues = [
    numberOrNull(task?.original_hours_to_complete),
    numberOrNull(task?.hours_to_complete),
    ...events.map((event) => numberOrNull(event?.assigned_hours)),
  ].filter((hours) => hours != null);
  const recordedValue = recordedValues.length ? Math.max(...recordedValues) : null;
  const recordedHours = Math.max(0, recordedValue || 0);
  const additionalHours = Object.values(additions).reduce((sum, hours) => sum + hours, 0);
  const totalHours = recordedValue == null && additionalHours === 0
    ? null
    : roundHoursToMinute(Math.max(recordedHours, additionalHours));
  const initialHours = totalHours == null ? null : Math.max(0, totalHours - additionalHours);
  if (totalHours == null) {
    return { initialHours, totalHours, additions, label: '—' };
  }
  const parts = [formatAssignedHours(initialHours)];
  [
    ['updation', 'u'],
    ['correction', 'c'],
    ['reschedule', 'r'],
    ['extended', 'e'],
  ].forEach(([key, suffix]) => {
    if (additions[key] > 0) parts.push(`${formatAssignedHours(additions[key])}${suffix}`);
  });

  return {
    initialHours,
    totalHours,
    additions,
    label: parts.join(' + '),
  };
}

function fmsTotalHoursAssigned(task) {
  return fmsAssignedHoursBreakdown(task).totalHours ?? 0;
}

function fmsInitialEmployeeDeadline(task) {
  const acceptedAt = timestamp(task?.accepted_at);
  const initialHours = fmsAssignedHoursBreakdown(task).initialHours;
  if (acceptedAt == null || initialHours == null || initialHours <= 0) return null;
  return addWorkingHours(new Date(acceptedAt), initialHours).toISOString();
}

function fmsEmployeeHoursTaken(task, now = new Date()) {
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

  let total = 0;
  const addActiveDuration = (endAt) => {
    const end = timestamp(endAt);
    if (activeStart != null && end != null && end > activeStart) {
      total += elapsedWorkingHours(new Date(activeStart), new Date(end));
    }
    activeStart = null;
  };

  for (const event of events) {
    if (WORK_START_ACTIONS.has(event.action)) {
      if (activeStart != null) addActiveDuration(event.at);
      activeStart = timestamp(event.at);
    } else if (event.action === 'reschedule_approved' && !event.planned_work_due_at) {
      addActiveDuration(event.at);
    } else if (WORK_STOP_ACTIONS.has(event.action)) {
      addActiveDuration(event.at);
    }
  }

  const status = String(task?.status || '').toLowerCase();
  const verificationStatus = String(task?.verification_status || '').toLowerCase();
  const isFinished = ['completed', 'rejected'].includes(status) || verificationStatus === 'verified';
  if (activeStart != null && !task?.is_on_hold && !isFinished && verificationStatus !== 'pending verification') {
    total += elapsedWorkingHours(new Date(activeStart), now);
  }

  return roundHoursToMinute(total);
}

function fmsOverdueOrEarlyHours(steps) {
  const employeeStepKeys = ['submit', 'updation', 'correction_1'];
  const total = employeeStepKeys.reduce((sum, key) => {
    const delay = numberOrNull(steps?.[key]?.delayHrs);
    return sum + (delay == null ? 0 : delay);
  }, 0);
  return roundHoursToMinute(total);
}

function fmsHistoricalEmployeeOverdueHours(task) {
  const events = eventsOf(task)
    .filter((event) => event?.at && timestamp(event.at) != null)
    .sort((a, b) => timestamp(a.at) - timestamp(b.at));
  let total = 0;
  let currentDue = null;

  for (const event of events) {
    if (['start_task', 'reaccept_task', 'resume'].includes(event.action)) {
      currentDue = event.work_due_at || null;
    } else if (WORK_GRANT_ACTIONS.has(event.action)) {
      currentDue = event.planned_work_due_at || currentDue;
    } else if (event.action === 'reschedule_approved') {
      currentDue = event.planned_work_due_at || currentDue;
    } else if (event.action === 'rescheduled_by_admin') {
      currentDue = null;
    } else if (event.action === 'overdue_extend') {
      currentDue = event.extended_until || currentDue;
    } else if (event.action === 'send_for_verification') {
      const recorded = numberOrNull(event.employee_overdue_work_hours);
      if (recorded != null) {
        total += Math.max(0, recorded);
      } else {
        const due = timestamp(currentDue);
        const sent = timestamp(event.at);
        if (due != null && sent != null && sent > due) {
          total += elapsedWorkingHours(new Date(due), new Date(sent));
        }

      }
    }
  }
  return roundHoursToMinute(total);
}

function fmsEmployeeDeadline(task) {
  const events = eventsOf(task)
    .filter((event) => event?.at)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  const latest = events
    .filter((event) =>
      ['start_task', 'reaccept_task', 'resume', 'reschedule_approved', 'updation', 'correction', 'overdue_extend'].includes(event.action)
    )
    .slice(-1)[0];
  if (!latest) return null;
  return latest.action === 'overdue_extend'
    ? latest.extended_until || null
    : latest.work_due_at || latest.planned_work_due_at || null;
}

function fmsOriginalTargetDate(task) {
  if (task?.original_target_date) return task.original_target_date;
  const firstReschedule = eventsOf(task)
    .filter((event) => (
      event?.from_target_date
      && ['reschedule_approved', 'rescheduled_by_admin'].includes(event.action)
    ))
    .sort((a, b) => timestamp(a.at) - timestamp(b.at))[0];
  return firstReschedule?.from_target_date || task?.target_date || null;
}

function fmsCompletedOn(task) {
  if (task?.verified_at || task?.first_verified_at) {
    return task.verified_at || task.first_verified_at;
  }
  const verifiedEvent = eventsOf(task)
    .filter((event) => event?.action === 'verified' && timestamp(event.at) != null)
    .sort((a, b) => timestamp(b.at) - timestamp(a.at))[0];
  return verifiedEvent?.at || null;
}

module.exports = {
  fmsTotalHoursAssigned,
  fmsAssignedHoursBreakdown,
  fmsInitialEmployeeDeadline,
  fmsEmployeeHoursTaken,
  fmsEmployeeDeadline,
  fmsOverdueOrEarlyHours,
  fmsHistoricalEmployeeOverdueHours,
  fmsOriginalTargetDate,
  fmsCompletedOn,
};
