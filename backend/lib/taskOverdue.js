/**
 * Shared task timer + overdue rules (Office UI, DIP Bot, reports, WhatsApp cron).
 *
 * Office hours: 9:30–18:30, lunch 13:00–14:00, Mon–Sat (Sunday off).
 *
 * Work timer
 *   - Pre-accept:  deadline = assigned_at + hours_to_complete (display only)
 *   - Post-accept: due      = accepted_at + hours_to_complete
 *   - After resume: due     = resumed_at + hold_remaining_hours
 *   - target_date / plan dates NEVER feed the employee work timer.
 *
 * Reschedule
 *   - Direct admin reschedules wait for a fresh Accept. Approved employee
 *     requests keep the timer active and start from the granted hours.
 *
 * Verification: the verifier's chosen hours (verification_allowed_hours) from
 *   verification_started_at; 2 working hours only for legacy rows without a value.
 */
const { addWorkingHours, elapsedWorkingHours } = require('./workingHours');
const {
  verificationDueAfterLeave,
  verificationLeaveOverdueAt,
  isVerificationOnLeave,
} = require('./verificationLeaveTimers');

const VERIFICATION_SLA_HOURS = 2;

/** Minutes an employee gets to accept a short same-day task before a nudge. */
const ACCEPT_NUDGE_MINUTES = 20;
/** A task at or below this many hours is treated as "finish it today". */
const SAME_DAY_MAX_HOURS = 4;

const DATE_ONLY_RE = /^\d{4}-\d{2}-\d{2}$/;
const PLAN_MIDNIGHT_RE = /^(\d{4}-\d{2}-\d{2})T00:00(?::00(?:\.0+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i;

/** Parse a date-only value as midnight in the server's local zone. */
function toDate(v) {
  if (!v) return null;
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? null : v;
  if (typeof v === 'string' && DATE_ONLY_RE.test(v.trim())) {
    const [y, m, d] = v.trim().split('-').map(Number);
    return new Date(y, m - 1, d, 0, 0, 0, 0);
  }
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? null : d;
}

function toPlanDate(value) {
  if (typeof value !== 'string') return toDate(value);
  const raw = value.trim();
  const midnight = PLAN_MIDNIGHT_RE.exec(raw);
  const day = DATE_ONLY_RE.test(raw) ? raw : midnight?.[1];
  if (!day) return toDate(value);
  const date = new Date(`${day}T18:30:00+05:30`);
  return Number.isNaN(date.getTime()) ? null : date;
}

function num(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

function isFinishedTask(t) {
  const st = String(t?.status || '').trim().toLowerCase();
  const vs = String(t?.verification_status || '').trim().toLowerCase();
  return (
    st === 'completed'
    || st === 'rejected'
    || vs === 'verified'
  );
}

// ── verification SLA ─────────────────────────────────────────────────────────

/** Hours the verifier chose when starting; falls back to 2h only for legacy rows without it. */
function verificationAllowedHours(t) {
  const h = num(t?.verification_allowed_hours);
  return h && h > 0 ? h : VERIFICATION_SLA_HOURS;
}

function verificationWorkDueDate(t, now = new Date()) {
  const started = toDate(t?.verification_started_at);
  if (!started) return null;
  const due = addWorkingHours(started, verificationAllowedHours(t));
  return verificationDueAfterLeave(t, due, now);
}

/** @deprecated alias — botData and legacy callers */
function verificationDueAt(t) {
  return verificationWorkDueDate(t);
}

function isVerificationOverdue(t, now = new Date()) {
  if (String(t?.verification_status || '') !== 'Pending Verification') return false;
  return verificationOverdueWorkingHours(t, now) > 0;
}

function verificationOverdueWorkingHours(t, now = new Date()) {
  const started = toDate(t?.verification_started_at);
  if (!started) return 0;
  const baseDue = addWorkingHours(started, verificationAllowedHours(t));
  const pausedOverdue = verificationLeaveOverdueAt(t, baseDue, now);
  if (pausedOverdue != null) return Math.max(0, Math.round(pausedOverdue * 10) / 10);
  const due = verificationDueAfterLeave(t, baseDue, now);
  if (!due || now <= due) return 0;
  return Math.max(0, Math.round(elapsedWorkingHours(due, now) * 10) / 10);
}

// ── plan dates (admin side) ──────────────────────────────────────────────────

/**
 * The plan date the admin first set. Uses original_target_date when it exists,
 * otherwise recovers it from the first reschedule entry in the event log.
 */
function originalPlanDate(t) {
  const stored = toPlanDate(t?.original_target_date);
  if (stored) return stored;
  const firstMove = eventsOf(t)
    .filter((e) => e && RESCHEDULE_ACTIONS.includes(e.action) && e.from_target_date)
    .sort((a, b) => new Date(a.at) - new Date(b.at))[0];
  return toPlanDate(firstMove?.from_target_date) || toPlanDate(t?.target_date);
}

/** The plan date in force right now (after any approved reschedule). */
function activePlanDate(t) {
  return (
    toPlanDate(t?.reschedule_approved_target_date)
    || toPlanDate(t?.target_date)
    || toPlanDate(t?.original_target_date)
  );
}

/** True when an approved reschedule moved this task off its original plan. */
function wasRescheduled(t) {
  if (String(t?.reschedule_status || '') === 'Approved') return true;
  if (t?.reschedule_approved_target_date) return true;
  return !!lastEventAt(t, RESCHEDULE_ACTIONS);
}

// ── work timer ───────────────────────────────────────────────────────────────

/** Active work-timer anchor (last resume, else the accept that started it). */
function workTimerAnchor(t) {
  if (t?.is_on_hold) return t.resumed_at || t.accepted_at || null;
  if (t?.resumed_at) return t.resumed_at;
  return t?.accepted_at || null;
}

/** Remaining work-hour budget for the active segment. */
function workTimerBudgetHours(t) {
  if (t?.is_on_hold) {
    const rem = num(t.hold_remaining_hours);
    if (rem != null) return Math.max(0, rem);
    return num(t.hours_to_complete) || 0;
  }
  if (t?.resumed_at && t.hold_remaining_hours != null) {
    return num(t.hold_remaining_hours) || 0;
  }
  return num(t.hours_to_complete) || 0;
}

/** Hours the task was assigned with, before any hold trimmed the live budget. */
function assignedHours(t) {
  const orig = num(t?.original_hours_to_complete);
  if (orig != null) return orig;
  return num(t?.hours_to_complete);
}

/**
 * Pre-accept deadline: assigned_at + assigned hours (office time).
 * This is what the employee sees in Due before they press Accept.
 */
function assignedWorkDeadline(t) {
  const start = toDate(t?.assigned_at) || toDate(t?.created_at);
  const hours = assignedHours(t);
  if (!start || !hours || hours <= 0) return null;
  return addWorkingHours(start, hours);
}

/** Live work deadline once the task has been accepted (and not re-accept-pending). */
function baseEmployeeWorkDueDate(t) {
  if (needsReaccept(t)) return null;
  if (!t?.accepted_at) return null;
  const events = eventsOf(t)
    .filter((event) => event?.at)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  const latestGrant = events
    .filter((event) => ['reschedule_approved', 'updation', 'correction', 'verification_rejected'].includes(event.action))
    .slice(-1)[0];
  const latestSubmission = events
    .filter((event) => event.action === 'send_for_verification')
    .slice(-1)[0];
  const activeGrant = latestGrant
    && (!latestSubmission || new Date(latestGrant.at) > new Date(latestSubmission.at))
    ? latestGrant
    : null;
  const latestExtension = events
    .filter((event) => event.action === 'overdue_extend' && event.extended_until)
    .slice(-1)[0];
  const latestResume = events
    .filter((event) => event.action === 'resume' && event.work_due_at)
    .slice(-1)[0];
  const latestAcceptance = events
    .filter((event) => ['start_task', 'reaccept_task'].includes(event.action) && event.work_due_at)
    .slice(-1)[0];
  const latestDeadlineEvent = [activeGrant, latestExtension, latestResume, latestAcceptance]
    .filter(Boolean)
    .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
  if (latestDeadlineEvent) {
    const due = latestDeadlineEvent.action === 'overdue_extend'
      ? latestDeadlineEvent.extended_until
      : latestDeadlineEvent.planned_work_due_at || latestDeadlineEvent.work_due_at;
    if (due) return toDate(due);
    if (latestDeadlineEvent.action === 'reschedule_approved') return null;
  }
  if (
    activeGrant
  ) {
    const plannedDue = toDate(activeGrant.planned_work_due_at);
    if (plannedDue) return plannedDue;
  }
  if (['Updation Required', 'Verification Rejected'].includes(t.verification_status)) {
    const grantStart = toDate(t.resumed_at);
    const grantHours = num(t.hold_remaining_hours);
    if (grantStart && grantHours != null && grantHours >= 0) {
      return grantHours > 0 ? addWorkingHours(grantStart, grantHours) : grantStart;
    }
  }
  const stored = toDate(t.work_due_at);
  if (stored) return stored;
  const anchor = toDate(workTimerAnchor(t));
  if (!t.is_on_hold) {
    const timerEvent = eventsOf(t)
      .map((event) => {
        if (!event?.at) return null;
        const eventAt = toDate(event.at);
        let dueAt = null;
        if (['start_task', 'reaccept_task', 'resume'].includes(event.action)) {
          dueAt = toDate(event.work_due_at);
        } else if (event.action === 'overdue_extend') {
          dueAt = toDate(event.extended_until);
        } else if (['reschedule_approved', 'updation', 'correction'].includes(event.action)) {
          dueAt = toDate(event.planned_work_due_at);
        }
        return eventAt && dueAt ? { eventAt, dueAt } : null;
      })
      .filter((event) => event && (!anchor || event.eventAt >= anchor))
      .sort((a, b) => b.eventAt - a.eventAt)[0];
    if (timerEvent) return timerEvent.dueAt;
  }
  const hours = workTimerBudgetHours(t);
  if (!anchor || !hours || hours <= 0) return null;
  return addWorkingHours(anchor, hours);
}

function leaveTaskHoldIntervals(t) {
  const intervals = eventsOf(t)
    .filter((event) => event?.action === 'leave_task_hold' && event.held_at && event.resume_at)
    .map((event) => ({
      start: toDate(event.held_at),
      end: toDate(event.resume_at),
    }))
    .filter((interval) => interval.start && interval.end && interval.end > interval.start)
    .sort((a, b) => a.start - b.start);

  return intervals.reduce((merged, interval) => {
    const previous = merged[merged.length - 1];
    if (previous && interval.start <= previous.end) {
      if (interval.end > previous.end) previous.end = interval.end;
    } else {
      merged.push({ ...interval });
    }
    return merged;
  }, []);
}

function extendDueForLeaveTaskHolds(t, dueValue, anchorValue, nowValue = new Date()) {
  let due = toDate(dueValue);
  const anchor = toDate(anchorValue);
  const now = toDate(nowValue);
  if (!due || !anchor || !now || t?.is_on_hold) return due;

  for (const interval of leaveTaskHoldIntervals(t)) {
    if (interval.start > now || due <= interval.start || anchor >= interval.end) continue;
    const overlapStart = anchor > interval.start ? anchor : interval.start;
    if (interval.end <= overlapStart) continue;
    const pausedHours = elapsedWorkingHours(overlapStart, interval.end);
    if (pausedHours > 0) due = addWorkingHours(due, pausedHours);
  }
  return due;
}

function employeeWorkDueDate(t, now = new Date()) {
  return extendDueForLeaveTaskHolds(
    t,
    baseEmployeeWorkDueDate(t),
    workTimerAnchor(t),
    now,
  );
}

/**
 * The single date the employee should see in the Due column.
 * Never a plan / target date — always a real work deadline.
 */
function employeeDueDate(t, now = new Date()) {
  const workDue = employeeWorkDueDate(t, now);
  if (workDue) return workDue;
  return extendDueForLeaveTaskHolds(
    t,
    assignedWorkDeadline(t),
    toDate(t?.assigned_at) || toDate(t?.created_at),
    now,
  );
}

function resumeWorkDueAt(t, resumedAt, heldSeconds = 0) {
  const resumed = toDate(resumedAt);
  if (!resumed) return null;
  const latestHoldAt = eventsOf(t)
    .filter((event) => event?.action === 'hold' && event?.at)
    .sort((a, b) => new Date(b.at) - new Date(a.at))[0]?.at;
  const rescheduleWhileHeld = eventsOf(t)
    .filter((event) => (
      event?.action === 'reschedule_approved'
      && event?.at
      && (!latestHoldAt || new Date(event.at) > new Date(latestHoldAt))
    ))
    .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
  const grantedHours = num(rescheduleWhileHeld?.hours_remaining);
  if (grantedHours != null) return addWorkingHours(resumed, Math.max(0, grantedHours));

  const latestHold = eventsOf(t)
    .filter((event) => event?.action === 'hold' && event?.at)
    .sort((a, b) => new Date(b.at) - new Date(a.at))[0];
  const heldDue = toDate(latestHold?.work_due_at_at_hold);
  const due = heldDue || toDate(t?.work_due_at) || employeeDueDate(t);
  const heldHours = Math.max(0, num(heldSeconds) || 0) / 3600;
  if (due && heldHours > 0) return addWorkingHours(due, heldHours);
  return due || resumed;
}

function rescheduledRemainingHours(currentRemaining, grantedHours) {
  const current = Math.max(0, num(currentRemaining) || 0);
  const granted = Math.max(0, num(grantedHours) || 0);
  return granted > 0 ? granted : current;
}

const RESCHEDULE_ACTIONS = ['reschedule_approved', 'rescheduled_by_admin'];
const ACCEPT_ACTIONS = ['start_task', 'reaccept_task'];

function eventsOf(t) {
  return Array.isArray(t?.task_events) ? t.task_events : [];
}

function lastEventAt(t, actions) {
  let at = null;
  eventsOf(t).forEach((e) => {
    if (e && actions.includes(e.action) && e.at) {
      if (!at || new Date(e.at) > new Date(at)) at = e.at;
    }
  });
  return at;
}

/**
 * True when an approved reschedule is waiting for the employee to accept again.
 *
 * Prefers the reaccept_required column, and falls back to the event log so the
 * reschedule flow still behaves correctly before that migration is run.
 */
function needsReaccept(t) {
  if (isFinishedTask(t)) return false;
  if (t?.reaccept_required !== undefined && t?.reaccept_required !== null) {
    return !!t.reaccept_required;
  }
  if (t?.accepted_at) return false;
  const movedAt = lastEventAt(t, RESCHEDULE_ACTIONS);
  if (!movedAt) return false;
  const acceptedAt = lastEventAt(t, ACCEPT_ACTIONS);
  return !acceptedAt || new Date(acceptedAt) < new Date(movedAt);
}

/** True once this task has already had its accept nudge sent. */
function acceptNudgeAlreadySent(t) {
  if (t?.accept_reminder_sent_at) return true;
  return eventsOf(t).some((e) => e && e.action === 'accept_nudge_sent');
}

// ── overdue ──────────────────────────────────────────────────────────────────

/**
 * Work (assignment) overdue. Two ways a task gets here:
 *   1. Timer running and the work deadline passed.
 *   2. An approved reschedule date passed and the employee never accepted again.
 */
function isAssignmentOverdue(t, now = new Date()) {
  if (isFinishedTask(t)) return false;
  if (t?.is_on_hold) return false;
  if (String(t?.verification_status || '') === 'Pending Verification') return false;

  if (needsReaccept(t)) {
    const plan = activePlanDate(t);
    return !!plan && now > endOfPlanDay(plan);
  }

  if (!t?.accepted_at) return false;
  const due = employeeWorkDueDate(t, now);
  if (!due) return false;
  return now > due;
}

function employeeOverdueWorkingHoursAt(t, now = new Date()) {
  const due = employeeDueDate(t, now);
  const end = toDate(now);
  if (!due || !end || end <= due) return 0;
  let overdue = elapsedWorkingHours(due, end);
  for (const interval of leaveTaskHoldIntervals(t)) {
    const overlapStart = due > interval.start ? due : interval.start;
    const overlapEnd = end < interval.end ? end : interval.end;
    if (overlapEnd > overlapStart) {
      overdue -= elapsedWorkingHours(overlapStart, overlapEnd);
    }
  }
  return Math.max(0, overdue);
}

/** A plan date with no time means "by close of business" on that day. */
function endOfPlanDay(planDate) {
  const d = toPlanDate(planDate);
  if (!d) return null;
  const ist = new Date(d.getTime() + 5.5 * 60 * 60 * 1000);
  const midnightish = ist.getUTCHours() === 0
    && ist.getUTCMinutes() === 0
    && ist.getUTCSeconds() === 0;
  if (!midnightish) return d;
  ist.setUTCHours(18, 30, 0, 0);
  return new Date(ist.getTime() - 5.5 * 60 * 60 * 1000);
}

function isDelegatedOverdue(t, now = new Date()) {
  if (isFinishedTask(t)) return false;
  return isVerificationOverdue(t, now) || isAssignmentOverdue(t, now);
}

function overdueSource(t, now = new Date()) {
  if (isVerificationOverdue(t, now)) return 'verification';
  if (isAssignmentOverdue(t, now)) return 'assignment';
  return 'assignment';
}

/** The moment this task became overdue (used for "X days overdue"). */
function overdueSince(t) {
  const stored = toDate(t?.overdue_since_at);
  if (stored) return stored;
  if (needsReaccept(t)) return endOfPlanDay(activePlanDate(t));
  return employeeWorkDueDate(t) || verificationWorkDueDate(t);
}

/** Whole calendar days a task has been overdue (0 = became overdue today). */
function overdueCalendarDays(t, now = new Date()) {
  const since = overdueSince(t);
  if (!since || now <= since) return 0;
  const a = new Date(since.getFullYear(), since.getMonth(), since.getDate());
  const b = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((b - a) / 86400000));
}

/** Office hours a task has been overdue. */
function overdueWorkingHours(t, now = new Date()) {
  const since = overdueSince(t);
  if (!since || now <= since) return 0;
  return Math.max(0, Math.round(elapsedWorkingHours(since, now) * 10) / 10);
}

// ── accept nudge ─────────────────────────────────────────────────────────────

/**
 * Short same-day task sitting unaccepted for more than ACCEPT_NUDGE_MINUTES.
 * Used by the reminder cron: "accept it, or ask for a reschedule".
 */
function needsAcceptNudge(t, now = new Date()) {
  if (isFinishedTask(t)) return false;
  if (acceptNudgeAlreadySent(t)) return false;
  if (t?.accepted_at && !needsReaccept(t)) return false;
  if (String(t?.status || '') === 'Rejected') return false;
  if (String(t?.reschedule_status || '') === 'Pending') return false;

  const hours = assignedHours(t);
  if (!hours || hours <= 0 || hours > SAME_DAY_MAX_HOURS) return false;

  const start = toDate(t?.assigned_at) || toDate(t?.created_at);
  if (!start) return false;
  const waitedMin = (now - start) / 60000;
  return waitedMin >= ACCEPT_NUDGE_MINUTES;
}

// ── hold / resume ────────────────────────────────────────────────────────────

function fmtDuration(seconds) {
  const totalMin = Math.round(Math.max(0, Number(seconds) || 0) / 60);
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return `${h}h ${m}m`;
}

/** Office-hour seconds between two instants (hold time only counts work time). */
function holdSecondsBetween(from, to) {
  const a = toDate(from);
  const b = toDate(to);
  if (!a || !b || b <= a) return 0;
  return Math.round(elapsedWorkingHours(a, b) * 3600);
}

/**
 * Everything a report needs about this task's hold history:
 * when it paused, how long it stayed paused, when the timer restarted.
 */
function holdResumeSummary(t, now = new Date()) {
  const events = Array.isArray(t?.task_events) ? t.task_events : [];
  const timeline = [];
  let openHold = null;

  events.forEach((e) => {
    if (!e) return;
    if (e.action === 'hold') {
      openHold = { at: e.at, remaining_hours: num(e.remaining_hours) };
      timeline.push({
        action: 'hold',
        at: e.at,
        remaining_hours: num(e.remaining_hours),
        hold_seconds: null,
      });
    } else if (e.action === 'resume') {
      // The resume handler measured the pause at the time and recorded it, so
      // that value wins over re-deriving it from the two event timestamps.
      const recorded = num(e.hold_seconds);
      const seconds = recorded != null
        ? recorded
        : (openHold ? holdSecondsBetween(openHold.at, e.at) : null);
      timeline.push({
        action: 'resume',
        at: e.at,
        remaining_hours: num(e.remaining_hours),
        hold_seconds: seconds,
        held_from: openHold?.at || null,
      });
      if (openHold) {
        const holdRow = timeline.find((r) => r.action === 'hold' && r.at === openHold.at);
        if (holdRow) holdRow.hold_seconds = seconds;
      }
      openHold = null;
    }
  });

  const currentHoldSeconds = t?.is_on_hold
    ? holdSecondsBetween(t.held_at || openHold?.at, now)
    : 0;

  const storedTotal = num(t?.total_hold_seconds) || 0;
  const derivedTotal = timeline
    .filter((r) => r.action === 'resume')
    .reduce((sum, r) => sum + (r.hold_seconds || 0), 0);

  return {
    assigned_hours: assignedHours(t),
    timer_hours: workTimerBudgetHours(t),
    is_on_hold: !!t?.is_on_hold,
    held_at: t?.held_at || null,
    resumed_at: t?.resumed_at || null,
    remaining_hours: t?.is_on_hold
      ? (num(t.hold_remaining_hours) ?? num(t.hours_to_complete))
      : num(t?.hold_remaining_hours),
    hold_count: num(t?.hold_count) ?? timeline.filter((r) => r.action === 'hold').length,
    resume_count: timeline.filter((r) => r.action === 'resume').length,
    current_hold_seconds: currentHoldSeconds,
    last_hold_seconds: num(t?.last_hold_seconds),
    total_hold_seconds: Math.max(storedTotal, derivedTotal) + currentHoldSeconds,
    timeline,
  };
}

/** Human-readable hold/resume trail for report cells. */
function holdResumeLabel(t, fmtStamp, now = new Date()) {
  const stamp = typeof fmtStamp === 'function'
    ? fmtStamp
    : (iso) => (iso ? new Date(iso).toISOString().slice(0, 16).replace('T', ' ') : '—');
  const s = holdResumeSummary(t, now);
  const bits = [];

  s.timeline.forEach((row) => {
    const remBit = row.remaining_hours != null
      ? ` · ${fmtDuration(Number(row.remaining_hours) * 3600)} left`
      : '';
    if (row.action === 'hold') {
      const forBit = row.hold_seconds ? ` for ${fmtDuration(row.hold_seconds)}` : '';
      bits.push(`Hold ${stamp(row.at)}${remBit} (timer stopped${forBit})`);
    } else {
      bits.push(`Resume ${stamp(row.at)}${remBit} (timer restarted)`);
    }
  });

  if (s.is_on_hold) {
    const remBit = s.remaining_hours != null
      ? ` · ${fmtDuration(Number(s.remaining_hours) * 3600)} left`
      : '';
    const forBit = s.current_hold_seconds ? ` for ${fmtDuration(s.current_hold_seconds)}` : '';
    bits.push(`On hold since ${stamp(s.held_at)}${remBit} (timer stopped${forBit})`);
  }

  if (!bits.length) return '—';
  if (s.total_hold_seconds > 0) {
    bits.push(`Total hold ${fmtDuration(s.total_hold_seconds)}`);
  }
  return bits.join(' → ');
}

module.exports = {
  VERIFICATION_SLA_HOURS,
  verificationAllowedHours,
  /** @deprecated use VERIFICATION_SLA_HOURS + addWorkingHours */
  VERIFICATION_SLA_MS: VERIFICATION_SLA_HOURS * 60 * 60 * 1000,
  ACCEPT_NUDGE_MINUTES,
  SAME_DAY_MAX_HOURS,
  isFinishedTask,
  isVerificationOverdue,
  isVerificationOnLeave,
  verificationWorkDueDate,
  verificationDueAt,
  verificationOverdueWorkingHours,
  isAssignmentOverdue,
  isDelegatedOverdue,
  overdueSource,
  overdueSince,
  overdueCalendarDays,
  overdueWorkingHours,
  employeeOverdueWorkingHoursAt,
  originalPlanDate,
  activePlanDate,
  wasRescheduled,
  endOfPlanDay,
  needsReaccept,
  needsAcceptNudge,
  acceptNudgeAlreadySent,
  assignedHours,
  assignedWorkDeadline,
  employeeWorkDueDate,
  employeeDueDate,
  resumeWorkDueAt,
  workTimerAnchor,
  workTimerBudgetHours,
  rescheduledRemainingHours,
  holdSecondsBetween,
  holdResumeSummary,
  holdResumeLabel,
  fmtDuration,
};
