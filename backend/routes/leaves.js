const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdminOrHr, requireAdmin } = require('../middleware/auth');
const { sendWhatsAppTemplate, normalizeWhatsAppNumber, sendLeaveAlertTemplate } = require('../lib/whatsapp');
const { findBeenaOrPcUsers } = require('../lib/taskListDigest');
const { elapsedWorkingHours } = require('../lib/workingHours');
const {
  workTimerAnchor,
  workTimerBudgetHours,
  verificationOverdueWorkingHours,
  verificationWorkDueDate,
} = require('../lib/taskOverdue');
const { leaveVerificationWindow } = require('../lib/verificationLeaveTimers');
const {
  leaveTaskHoldWindow,
  approvedLeaveTaskHoldWindow,
  approvedLeaveTaskActionWindowIsActive,
  approvedLeaveTaskWindowHasStarted,
  leaveTaskHoldEvents,
} = require('../lib/leaveTaskHold');
const {
  buildOfficeLeaveBalance,
  leaveDayCount,
} = require('../lib/officeLeaveBalance');

const router = express.Router();
router.get('/cron/task-actions', handleLeaveTaskActionCron);
router.use(requireAuth);

const LEAVE_SELECT_BASIC = `
  id, from_date, to_date, is_half_day, half_day_period, reason, status,
  decision_note, created_at, decided_at,
  user:users!leaves_user_id_fkey ( id, full_name ),
  decided_by_user:users!leaves_decided_by_fkey ( id, full_name )
`;

const LEAVE_SELECT = `
  ${LEAVE_SELECT_BASIC.trim()},
  buddy_id, buddy_status, buddy_responded_at, buddy_note,
  cover_needed, cover_resolved_at,
  buddy:users!leaves_buddy_id_fkey ( id, full_name )
`;

function isBuddySchemaError(err) {
  const m = String(err?.message || err?.details || err?.hint || '').toLowerCase();
  return (
    m.includes('buddy_id') ||
    m.includes('buddy_status') ||
    m.includes('buddy_note') ||
    m.includes('buddy_responded') ||
    m.includes('leaves_buddy_id_fkey') ||
    m.includes('leave_cover') ||
    m.includes('cover_needed') ||
    m.includes('cover_resolved') ||
    m.includes('whatsapp_number') ||
    (m.includes('column') && m.includes('buddy')) ||
    (m.includes('column') && m.includes('cover_'))
  );
}

function withBuddyDefaults(rows) {
  return (rows || []).map((row) => ({
    ...row,
    buddy_id: row.buddy_id ?? null,
    buddy_status: row.buddy_status ?? 'None',
    buddy_responded_at: row.buddy_responded_at ?? null,
    buddy_note: row.buddy_note ?? null,
    cover_needed: row.cover_needed ?? false,
    cover_resolved_at: row.cover_resolved_at ?? null,
    buddy: row.buddy ?? null,
  }));
}

async function chiragWhatsAppNumber() {
  const { data: byUser } = await supabase
    .from('users')
    .select('whatsapp_number')
    .eq('username', 'chirag.s')
    .maybeSingle();
  if (byUser?.whatsapp_number) return byUser.whatsapp_number;
  const { data: named } = await supabase
    .from('users')
    .select('whatsapp_number, full_name')
    .eq('is_active', true)
    .ilike('full_name', '%chirag%');
  const hit = (named || []).find((u) => u.whatsapp_number && /shah/i.test(u.full_name || ''));
  const any = (named || []).find((u) => u.whatsapp_number);
  return hit?.whatsapp_number || any?.whatsapp_number || null;
}

async function kishanWhatsAppNumber() {
  const { data: byUser } = await supabase
    .from('users')
    .select('whatsapp_number')
    .eq('username', 'kishan.k')
    .maybeSingle();
  if (byUser?.whatsapp_number) return byUser.whatsapp_number;
  const { data: named } = await supabase
    .from('users')
    .select('whatsapp_number, full_name')
    .eq('is_active', true)
    .ilike('full_name', '%kishan%');
  const hit = (named || []).find((u) => u.whatsapp_number && /kalsariya/i.test(u.full_name || ''));
  const any = (named || []).find((u) => u.whatsapp_number);
  return hit?.whatsapp_number || any?.whatsapp_number || null;
}

/** Run a leaves select with buddy columns; fall back if SQL not migrated yet. */
async function selectLeaves(applyFilters) {
  const full = await applyFilters(supabase.from('leaves').select(LEAVE_SELECT));
  if (!full.error) return withBuddyDefaults(full.data);

  if (!isBuddySchemaError(full.error)) throw full.error;

  console.warn('Leave buddy columns missing — using basic select. Run backend/sql/add_leave_buddy.sql');
  const basic = await applyFilters(supabase.from('leaves').select(LEAVE_SELECT_BASIC));
  if (basic.error) throw basic.error;
  return withBuddyDefaults(basic.data);
}

/** Beena Parmar (PC) WhatsApp numbers — reuse digest finder. */
async function beenaWhatsAppNumbers() {
  try {
    const users = await findBeenaOrPcUsers();
    return (users || [])
      .map((u) => u.whatsapp_number)
      .filter(Boolean);
  } catch (err) {
    console.warn('Leave WA: Beena lookup failed', err.message);
    return [];
  }
}

/**
 * Build leave WA recipients by portal:
 * - office: Kishan + Beena + Chirag
 * - mdo: Beena + Chirag
 * - site: Chirag + extras (site head / uppers) — no Beena
 */
async function collectLeaveRecipients(mode, extraNumbers = []) {
  const byNorm = new Map();
  const add = (raw, label) => {
    const n = normalizeWhatsAppNumber(raw);
    if (!n) return;
    if (!byNorm.has(n)) byNorm.set(n, { raw, label, normalized: n });
  };

  const chiragWa = await chiragWhatsAppNumber();
  if (chiragWa) add(chiragWa, 'Chirag');
  else console.warn('Leave WA: Chirag has no whatsapp_number');

  if (mode === 'office' || mode === 'mdo') {
    for (const wa of await beenaWhatsAppNumbers()) add(wa, 'Beena');
  }
  if (mode === 'office') {
    const kishanWa = await kishanWhatsAppNumber();
    if (kishanWa) add(kishanWa, 'Kishan');
    else console.warn('Leave WA: Kishan has no whatsapp_number');
  }

  for (const item of extraNumbers || []) {
    if (!item) continue;
    if (typeof item === 'string') add(item, 'extra');
    else add(item.number || item.whatsapp_number, item.label || 'extra');
  }

  return [...byNorm.values()];
}

/** @deprecated alias — office-style Chirag+Beena (+extras) */
async function collectLeaveStakeholderNumbers(extraNumbers = []) {
  return collectLeaveRecipients('office', extraNumbers);
}

async function sendLeaveApplicationWa(recipients, { applicantName, from_date, to_date, reason }) {
  const results = [];
  for (const r of recipients) {
    const sent = await sendLeaveAlertTemplate(r.raw || r.normalized, {
      applicantName,
      from_date,
      to_date,
      reason,
    });
    results.push({ to: r.normalized, label: r.label, ok: !!sent?.ok, reason: sent?.reason || null });
  }
  return results;
}

/**
 * Buddy cover ping via UTILITY leave alert (marketing leave template does not deliver reliably).
 */
async function sendLeaveBuddyRequestWa(toNumber, { buddyName, applicantName, from_date, to_date, reason }) {
  return sendLeaveAlertTemplate(toNumber, {
    applicantName: `${applicantName || 'Employee'} (cover for ${buddyName || 'you'})`,
    from_date,
    to_date,
    reason: `Buddy cover please: ${String(reason || '—').slice(0, 160)}`,
  });
}

async function whatsappForUsername(username) {
  if (!username) return null;
  const { data } = await supabase
    .from('users')
    .select('whatsapp_number, full_name, username')
    .eq('username', username)
    .maybeSingle();
  if (data?.whatsapp_number) {
    return { number: data.whatsapp_number, label: data.full_name || username, username: data.username };
  }
  const { data: loose } = await supabase
    .from('users')
    .select('whatsapp_number, full_name, username')
    .ilike('username', username)
    .limit(1)
    .maybeSingle();
  if (loose?.whatsapp_number) {
    return { number: loose.whatsapp_number, label: loose.full_name || username, username: loose.username };
  }
  return null;
}

/** Office leave: Kishan + Beena + Chirag only */
async function notifyOfficeLeaveStakeholders({ applicantName, from_date, to_date, reason, applicantId }) {
  const { data: applicant } = await supabase
    .from('users')
    .select('full_name')
    .eq('id', applicantId)
    .maybeSingle();

  const recipients = await collectLeaveRecipients('office', []);
  if (!recipients.length) {
    console.warn('Office leave WA: nobody to notify');
    return [];
  }
  return sendLeaveApplicationWa(recipients, {
    applicantName: applicantName || applicant?.full_name || 'Employee',
    from_date,
    to_date,
    reason,
  });
}

/** MDO leave: Beena + Chirag only */
async function notifyMdoLeaveStakeholders({ applicantName, from_date, to_date, reason, applicantId }) {
  const { data: applicant } = await supabase
    .from('users')
    .select('full_name')
    .eq('id', applicantId)
    .maybeSingle();

  const recipients = await collectLeaveRecipients('mdo', []);
  if (!recipients.length) {
    console.warn('MDO leave WA: nobody to notify');
    return [];
  }
  return sendLeaveApplicationWa(recipients, {
    applicantName: applicantName || applicant?.full_name || 'Employee',
    from_date,
    to_date,
    reason,
  });
}

/** @deprecated — prefer notifyOfficeLeaveStakeholders / notifyMdoLeaveStakeholders */
async function notifyLeaveStakeholders(opts) {
  return notifyOfficeLeaveStakeholders(opts);
}

/** WhatsApp Chirag + Beena (MDO-style) for buddy/cover follow-ups. */
async function notifyHeadAndChirag(applicantId, reasonText, from_date, to_date) {
  const { data: applicant } = await supabase
    .from('users')
    .select('full_name')
    .eq('id', applicantId)
    .maybeSingle();
  if (!applicant) return [];

  const recipients = await collectLeaveRecipients('mdo', []);
  return sendLeaveApplicationWa(recipients, {
    applicantName: applicant.full_name || 'Employee',
    from_date,
    to_date,
    reason: reasonText,
  });
}

function todayYmd() {
  const d = new Date();
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function taskDay(iso) {
  return String(iso || '').slice(0, 10);
}

function taskEventsOf(task) {
  if (Array.isArray(task?.task_events)) return task.task_events;
  if (typeof task?.task_events === 'string') {
    try {
      const parsed = JSON.parse(task.task_events);
      if (Array.isArray(parsed)) return parsed;
    } catch (error) {
      throw new Error(`Could not parse task event history: ${error.message}`);
    }
    throw new Error('Task event history is not a JSON array');
  }
  return [];
}

function taskActionRequestForLeave(task, leaveId) {
  const requests = taskEventsOf(task).filter((event) =>
    event?.action === 'leave_task_action_requested'
    && String(event.leave_id) === String(leaveId)
  );
  const latest = requests[requests.length - 1];
  if (latest) return latest;
  const legacyHold = taskEventsOf(task).find((event) =>
    event?.action === 'leave_task_hold_requested'
    && String(event.leave_id) === String(leaveId)
  );
  return legacyHold ? { ...legacyHold, task_action: 'hold' } : null;
}

function taskActionAlreadyApplied(task, leaveId, action) {
  return taskEventsOf(task).some((event) =>
    event?.action === 'leave_task_action_applied'
    && String(event.leave_id) === String(leaveId)
    && event.task_action === action
  );
}

function buildLeaveTaskHoldEvent(task, leave, actorId, approvedAt) {
  const window = approvedLeaveTaskHoldWindow(leave, approvedAt);
  if (!window) return null;

  const anchor = workTimerAnchor(task) || task.accepted_at || task.assigned_at || task.created_at;
  const budget = Number(workTimerBudgetHours(task));
  const remaining = task.accepted_at && anchor && Number.isFinite(budget)
    ? Math.max(0, budget - elapsedWorkingHours(anchor, window.held_at))
    : null;
  return {
    at: approvedAt,
    action: 'leave_task_hold',
    by: actorId,
    leave_id: leave.id,
    held_at: window.held_at,
    resume_at: window.resume_at,
    remaining_hours: remaining == null ? null : Math.round(remaining * 100) / 100,
    timer: 'stopped',
    reason: leave.is_half_day ? 'half_day_leave' : 'leave',
  };
}

function withLeaveTaskActionApplied(events, leave, action, actorId, at) {
  return [...events, {
    at: new Date(at).toISOString(),
    action: 'leave_task_action_applied',
    task_action: action,
    by: actorId,
    leave_id: leave.id,
  }].slice(-80);
}

async function scheduleApprovedLeaveTaskHolds(leave, actorId, approvedAt) {
  if (!approvedLeaveTaskHoldWindow(leave, approvedAt)) return { scheduled: 0, errors: [] };

  const { data: tasks, error } = await supabase
    .from('tasks')
    .select(
      'id, assigned_to, status, accepted_at, assigned_at, created_at, hours_to_complete, original_hours_to_complete, is_on_hold, hold_remaining_hours, verification_status, task_events'
    )
    .eq('assigned_to', leave.user_id)
    .in('status', ['Pending', 'In Progress', 'Ticket Raised']);
  if (error) throw error;

  let scheduled = 0;
  const errors = [];
  for (const task of tasks || []) {
    try {
      const request = taskActionRequestForLeave(task, leave.id);
      if (request?.task_action !== 'hold') continue;
      if (taskActionAlreadyApplied(task, leave.id, 'hold')) continue;
      const events = taskEventsOf(task);
      if (leaveTaskHoldEvents(task).some((event) =>
        String(event.leave_id) === String(leave.id)
      )) {
        const marked = withLeaveTaskActionApplied(events, leave, 'hold', actorId, approvedAt);
        const { error: markError } = await supabase
          .from('tasks')
          .update({ task_events: marked })
          .eq('id', task.id)
          .eq('assigned_to', leave.user_id);
        if (markError) throw markError;
        continue;
      }
      if (task.verification_status === 'Pending Verification' || task.is_on_hold) {
        errors.push({
          task_id: task.id,
          error: 'Task is already on hold or awaiting verification',
        });
        continue;
      }

      const event = buildLeaveTaskHoldEvent(task, leave, actorId, approvedAt);
      if (!event) continue;
      const taskEvents = withLeaveTaskActionApplied([...events, event], leave, 'hold', actorId, approvedAt);
      const { data: updated, error: updateError } = await supabase
        .from('tasks')
        .update({ task_events: taskEvents })
        .eq('id', task.id)
        .eq('assigned_to', leave.user_id)
        .select('id')
        .maybeSingle();
      if (updateError) throw updateError;
      if (updated) scheduled += 1;
    } catch (taskError) {
      errors.push({
        task_id: task.id,
        error: taskError.message || 'Could not schedule leave task hold',
      });
    }
  }
  return { scheduled, errors };
}

async function applyApprovedLeaveTaskActions(leave, actorId, now = new Date()) {
  if (leave?.status !== 'Approved') return { applied: 0, transferred: 0, scheduled: 0, errors: [] };

  if (!approvedLeaveTaskActionWindowIsActive(leave, now)) {
    return { applied: 0, transferred: 0, scheduled: 0, errors: [] };
  }
  const holds = await scheduleApprovedLeaveTaskHolds(leave, actorId, now.toISOString());

  const { data: tasks, error } = await supabase
    .from('tasks')
    .select(
      'id, assigned_to, status, target_date, accepted_at, rescheduling_possible, reschedule_status, reschedule_requested_at, verification_status, task_events'
    )
    .eq('assigned_to', leave.user_id)
    .in('status', ['Pending', 'In Progress', 'Ticket Raised']);
  if (error) throw error;

  let applied = 0;
  let transferred = 0;
  const errors = [...holds.errors];
  for (const task of tasks || []) {
    try {
      const request = taskActionRequestForLeave(task, leave.id);
      const action = request?.task_action;
      if (!['buddy', 'reschedule'].includes(action) || taskActionAlreadyApplied(task, leave.id, action)) continue;
      const events = taskEventsOf(task);
      const appliedEvents = withLeaveTaskActionApplied(events, leave, action, actorId, now);
      if (action === 'buddy') {
        const acceptedLeave = await getAcceptedBuddyLeave(leave.id);
        if (!acceptedLeave) continue;
        let { data: updated, error: updateError } = await supabase
          .from('tasks')
          .update({
            assigned_to: acceptedLeave.buddy_id,
            leave_cover_id: acceptedLeave.id,
            leave_cover_from: acceptedLeave.user_id,
            task_events: appliedEvents,
          })
          .eq('id', task.id)
          .eq('assigned_to', leave.user_id)
          .select('id')
          .maybeSingle();
        if (updateError && isBuddySchemaError(updateError)) {
          const retry = await supabase
            .from('tasks')
            .update({ assigned_to: acceptedLeave.buddy_id, task_events: appliedEvents })
            .eq('id', task.id)
            .eq('assigned_to', leave.user_id)
            .select('id')
            .maybeSingle();
          updated = retry.data;
          updateError = retry.error;
        }
        if (updateError) throw updateError;
        if (updated) {
          applied += 1;
          transferred += 1;
        }
        continue;
      }

      const requestedDate = String(request.requested_date || '').slice(0, 10);
      if (
        !requestedDate
        || !task.rescheduling_possible
        || task.status === 'Ticket Raised'
        || task.verification_status === 'Pending Verification'
        || task.reschedule_status === 'Pending'
        || task.reschedule_requested_at
      ) continue;
      let patch = {
        reschedule_status: 'Pending',
        reschedule_requested_date: requestedDate,
        reschedule_reason: `Leave ${String(leave.from_date).slice(0, 10)} → ${String(leave.to_date).slice(0, 10)}`,
        reschedule_requested_at: new Date(now).toISOString(),
        reschedule_decided_by: null,
        reschedule_decided_at: null,
        leave_cover_id: leave.id,
        leave_cover_from: leave.user_id,
        task_events: appliedEvents,
      };
      let { data: updated, error: updateError } = await supabase
        .from('tasks')
        .update(patch)
        .eq('id', task.id)
        .eq('assigned_to', leave.user_id)
        .select('id')
        .maybeSingle();
      if (updateError && isBuddySchemaError(updateError)) {
        delete patch.leave_cover_id;
        delete patch.leave_cover_from;
        const retry = await supabase
          .from('tasks')
          .update(patch)
          .eq('id', task.id)
          .eq('assigned_to', leave.user_id)
          .select('id')
          .maybeSingle();
        updated = retry.data;
        updateError = retry.error;
      }
      if (updateError) throw updateError;
      if (updated) applied += 1;
    } catch (taskError) {
      errors.push({ task_id: task.id, error: taskError.message || 'Could not apply leave task action' });
    }
  }
  return { applied, transferred, scheduled: holds.scheduled, errors };
}

async function runDueApprovedLeaveTaskActions(now = new Date()) {
  const today = todayYmd();
  let { data: leaves, error } = await supabase
    .from('leaves')
    .select('id, user_id, from_date, to_date, is_half_day, half_day_period, buddy_id, buddy_status, status, decided_at')
    .eq('status', 'Approved')
    .lte('from_date', today)
    .gte('to_date', today);
  if (error && isBuddySchemaError(error)) {
    ({ data: leaves, error } = await supabase
      .from('leaves')
      .select('id, user_id, from_date, to_date, is_half_day, half_day_period, status, decided_at')
      .eq('status', 'Approved')
      .lte('from_date', today)
      .gte('to_date', today));
  }
  if (error) throw error;

  const results = [];
  for (const leave of leaves || []) {
    const result = await applyApprovedLeaveTaskActions(leave, null, now);
    results.push({ leave_id: leave.id, ...result });
  }
  return results;
}

async function cancelScheduledLeaveTaskActions(leave) {
  const { data: tasks, error } = await supabase
    .from('tasks')
    .select('id, task_events, leave_cover_id, reschedule_status')
    .eq('assigned_to', leave.user_id);
  if (error) {
    if (!isBuddySchemaError(error)) throw error;
    const retry = await supabase
      .from('tasks')
      .select('id, task_events')
      .eq('assigned_to', leave.user_id);
    if (retry.error) throw retry.error;
    for (const task of retry.data || []) {
      const events = taskEventsOf(task);
      const remaining = events.filter((event) => !(
        String(event.leave_id) === String(leave.id)
        && [
          'leave_task_hold',
          'leave_task_hold_requested',
          'leave_task_action_requested',
          'leave_task_action_applied',
        ].includes(event.action)
      ));
      if (remaining.length !== events.length) {
        const { error: updateError } = await supabase
          .from('tasks')
          .update({ task_events: remaining.slice(-80) })
          .eq('id', task.id);
        if (updateError) throw updateError;
      }
    }
    return;
  }

  for (const task of tasks || []) {
    const events = taskEventsOf(task);
    const leaveRescheduleApplied = events.some((event) =>
      event?.action === 'leave_task_action_applied'
      && event.task_action === 'reschedule'
      && String(event.leave_id) === String(leave.id)
    );
    const remaining = events.filter((event) => !(
      String(event.leave_id) === String(leave.id)
      && [
        'leave_task_hold',
        'leave_task_hold_requested',
        'leave_task_action_requested',
        'leave_task_action_applied',
      ].includes(event.action)
    ));
    if (remaining.length === events.length && !leaveRescheduleApplied) continue;

    const patch = { task_events: remaining.slice(-80) };
    if (
      leaveRescheduleApplied
      && String(task.leave_cover_id) === String(leave.id)
      && task.reschedule_status === 'Pending'
    ) {
      Object.assign(patch, {
        reschedule_status: null,
        reschedule_requested_date: null,
        reschedule_reason: null,
        reschedule_requested_at: null,
        reschedule_decided_by: null,
        reschedule_decided_at: null,
        leave_cover_id: null,
        leave_cover_from: null,
      });
    }
    const { error: updateError } = await supabase
      .from('tasks')
      .update(patch)
      .eq('id', task.id);
    if (updateError) throw updateError;
  }
}

function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET || '';
  const authorization = req.headers.authorization || '';
  return (secret && authorization === `Bearer ${secret}`)
    || (!secret && process.env.VERCEL !== '1');
}

async function handleLeaveTaskActionCron(req, res) {
  try {
    if (!cronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized cron' });
    const results = await runDueApprovedLeaveTaskActions();
    res.json({ ok: true, leaves_processed: results.length, results });
  } catch (err) {
    console.error('Leave task action cron error:', err.message);
    res.status(500).json({ error: err.message || 'Could not apply scheduled leave task actions' });
  }
}

async function pauseVerifierTimersForLeave(leave, actorId) {
  const now = new Date();
  const window = leaveVerificationWindow(leave, now);
  if (!window) return { paused: 0, errors: [] };

  const { data: tasks, error } = await supabase
    .from('tasks')
    .select('id, verification_status, verification_started_at, verification_allowed_hours, task_events')
    .eq('verifier_id', leave.user_id)
    .eq('verification_status', 'Pending Verification')
    .not('verification_started_at', 'is', null);
  if (error) throw error;

  let paused = 0;
  const errors = [];
  for (const task of tasks || []) {
    try {
      const events = taskEventsOf(task);
      if (events.some((event) =>
        event?.action === 'verification_leave_hold'
        && String(event.leave_id) === String(leave.id)
      )) continue;

      const heldAt = new Date(window.held_at);
      if (new Date(task.verification_started_at) > heldAt) continue;
      const holdEvent = {
        at: window.held_at,
        action: 'verification_leave_hold',
        by: actorId,
        leave_id: leave.id,
        resume_at: window.resume_at,
        overdue_hours_at_hold: verificationOverdueWorkingHours(task, heldAt),
        work_due_at_at_hold: verificationWorkDueDate(task, heldAt)?.toISOString() || null,
      };
      const { data: updated, error: updateError } = await supabase
        .from('tasks')
        .update({ task_events: [...events, holdEvent].slice(-80) })
        .eq('id', task.id)
        .eq('verification_status', 'Pending Verification')
        .select('id')
        .maybeSingle();
      if (updateError) {
        errors.push({ task_id: task.id, error: updateError.message || 'Could not pause verification timer' });
      } else if (updated) {
        paused += 1;
      }
    } catch (taskError) {
      errors.push({ task_id: task.id, error: taskError.message || 'Could not pause verification timer' });
    }
  }
  return { paused, errors };
}

async function cancelVerifierTimersForLeave(leave, actorId) {
  const { data: tasks, error } = await supabase
    .from('tasks')
    .select('id, task_events')
    .eq('verifier_id', leave.user_id)
    .eq('verification_status', 'Pending Verification');
  if (error) throw error;

  let resumed = 0;
  const errors = [];
  for (const task of tasks || []) {
    try {
      const events = taskEventsOf(task);
      const hasUncancelledHold = events.some((event) =>
        event?.action === 'verification_leave_hold'
        && String(event.leave_id) === String(leave.id)
        && !events.some((item) =>
          item?.action === 'verification_leave_cancelled'
          && String(item.leave_id) === String(leave.id)
        )
      );
      if (!hasUncancelledHold) continue;

      const { data: updated, error: updateError } = await supabase
        .from('tasks')
        .update({
          task_events: [...events, {
            at: new Date().toISOString(),
            action: 'verification_leave_cancelled',
            by: actorId,
            leave_id: leave.id,
          }].slice(-80),
        })
        .eq('id', task.id)
        .eq('verification_status', 'Pending Verification')
        .select('id')
        .maybeSingle();
      if (updateError) {
        errors.push({ task_id: task.id, error: updateError.message || 'Could not resume verification timer' });
      } else if (updated) {
        resumed += 1;
      }
    } catch (taskError) {
      errors.push({ task_id: task.id, error: taskError.message || 'Could not resume verification timer' });
    }
  }
  return { resumed, errors };
}

async function fetchLeaveWindowTasks(leave) {
  const fromDay = String(leave.from_date).slice(0, 10);
  const toDay = String(leave.to_date).slice(0, 10);
  let tasks = [];
  {
    const withCover = await supabase
      .from('tasks')
      .select('id, description, assigned_to, target_date, status, priority, leave_cover_id')
      .eq('assigned_to', leave.user_id)
      .in('status', ['Pending', 'In Progress']);
    if (withCover.error && isBuddySchemaError(withCover.error)) {
      const retry = await supabase
        .from('tasks')
        .select('id, description, assigned_to, target_date, status, priority')
        .eq('assigned_to', leave.user_id)
        .in('status', ['Pending', 'In Progress']);
      if (retry.error) throw retry.error;
      tasks = retry.data || [];
    } else if (withCover.error) {
      throw withCover.error;
    } else {
      tasks = withCover.data || [];
    }
  }
  return (tasks || []).filter((t) => {
    // Already handled at leave apply (buddy / hold / reschedule) — don't auto-move again
    if (t.leave_cover_id) return false;
    const day = taskDay(t.target_date);
    return day && day >= fromDay && day <= toDay;
  });
}

async function getAcceptedBuddyLeave(leaveId) {
  if (!leaveId) return null;
  const { data: leave, error } = await supabase
    .from('leaves')
    .select('id, user_id, from_date, to_date, buddy_id, buddy_status, status')
    .eq('id', leaveId)
    .maybeSingle();
  if (error) throw error;
  if (
    !leave?.buddy_id ||
    String(leave.buddy_status || '').trim().toLowerCase() !== 'accepted' ||
    String(leave.status || '').trim().toLowerCase() !== 'approved'
  ) {
    return null;
  }
  return leave;
}

async function setCoverNeeded(leaveId, needed) {
  const patch = needed
    ? { cover_needed: true, cover_resolved_at: null }
    : { cover_needed: false, cover_resolved_at: new Date().toISOString() };
  const { error } = await supabase.from('leaves').update(patch).eq('id', leaveId);
  if (error && !isBuddySchemaError(error)) throw error;
  return !error;
}

/** If tasks were moved for this leave, put them back on the original assignee. */
async function revertTasksFromBuddy(leave, opts = {}) {
  if (!leave?.id) return { reverted: 0 };
  const onlyIfOnBuddy = !!opts.onlyIfOnBuddy;
  let rows = [];
  const withCover = await supabase
    .from('tasks')
    .select('id, leave_cover_from, assigned_to')
    .eq('leave_cover_id', leave.id);
  if (!withCover.error) {
    rows = withCover.data || [];
  } else if (!isBuddySchemaError(withCover.error)) {
    throw withCover.error;
  }

  let reverted = 0;
  for (const t of rows) {
    // Hold/reschedule markers stay on the employee — only pull back tasks
    // that were actually reassigned to the buddy too early.
    if (onlyIfOnBuddy && leave.buddy_id && String(t.assigned_to) !== String(leave.buddy_id)) {
      continue;
    }
    const backTo = t.leave_cover_from || leave.user_id;
    if (!backTo) continue;
    const patch = {
      assigned_to: backTo,
      leave_cover_id: null,
      leave_cover_from: null,
    };
    const { error } = await supabase.from('tasks').update(patch).eq('id', t.id);
    if (error && isBuddySchemaError(error)) {
      const { error: e2 } = await supabase
        .from('tasks')
        .update({ assigned_to: backTo })
        .eq('id', t.id);
      if (!e2) reverted += 1;
    } else if (!error) {
      reverted += 1;
    }
  }
  if (!onlyIfOnBuddy) await setCoverNeeded(leave.id, false);
  return { reverted };
}

/** Undo early buddy assigns until buddy has Accepted. */
async function revertPrematureBuddyTransfers(leave) {
  if (!leave?.id) return { reverted: 0 };
  if (
    String(leave.buddy_status || '').toLowerCase() === 'accepted'
    && leave.status === 'Approved'
    && approvedLeaveTaskActionWindowIsActive(leave)
  ) {
    return { reverted: 0 };
  }
  return revertTasksFromBuddy(leave, { onlyIfOnBuddy: true });
}

function normDept(d) {
  return String(d || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}

/** Process Controller / admin: may apply leave and plan task actions for employees (same rule as proxy-apply). */
function isProxyPcUser(u) {
  const pcBlob = [u?.role, u?.designation, u?.department]
    .map((value) => String(value || '').toLowerCase())
    .join(' ');
  return (
    u?.role === 'admin' ||
    /process controller|\bpc\b|\bbeena\b|mdo office|engineer office/.test(pcBlob)
  );
}

// ----------------------------- buddy picker (any logged-in user) -----------------------------
router.get('/buddies', async (req, res) => {
  try {
    // Fresh department from DB (JWT may be stale)
    const { data: me, error: meErr } = await supabase
      .from('users')
      .select('id, department, department_id')
      .eq('id', req.user.id)
      .maybeSingle();
    if (meErr) throw meErr;

    const myDept = normDept(me?.department || req.user.department);
    const myDeptId = me?.department_id || req.user.department_id || null;

    if (!myDept && !myDeptId) {
      return res.json([]);
    }

    const { data, error } = await supabase
      .from('users')
      .select('id, full_name, department, department_id, designation, role, is_active')
      .eq('is_active', true)
      .order('full_name', { ascending: true });
    if (error) throw error;

    // Strict same-department only (MDO OFFICE → MDO OFFICE only, Engg → Engg only)
    const rows = (data || []).filter((u) => {
      if (String(u.id) === String(req.user.id)) return false;
      if (String(u.role || '').toLowerCase() === 'client') return false;
      if (myDeptId && u.department_id && String(u.department_id) === String(myDeptId)) {
        return true;
      }
      return myDept && normDept(u.department) === myDept;
    });

    res.json(rows);
  } catch (err) {
    console.error('Buddy list error:', err.message);
    res.status(500).json({ error: 'Could not load buddy list' });
  }
});

router.get('/proxy-buddies', async (req, res) => {
  try {
    const pcBlob = [
      req.user.role,
      req.user.designation,
      req.user.department,
    ].map((value) => String(value || '').toLowerCase()).join(' ');
    const isPc =
      req.user.role === 'admin' ||
      /process controller|\bpc\b|\bbeena\b|mdo office|engineer office/.test(pcBlob);
    if (!isPc) {
      return res.status(403).json({ error: 'Only the Process Controller can load employee buddies' });
    }

    const applicantId = String(req.query.applicant_id || '').trim();
    if (!applicantId) return res.status(400).json({ error: 'Please select an employee' });

    const { data: applicant, error: applicantErr } = await supabase
      .from('users')
      .select('id, department, department_id, is_active, role')
      .eq('id', applicantId)
      .maybeSingle();
    if (applicantErr) throw applicantErr;
    if (!applicant || applicant.is_active === false) {
      return res.status(404).json({ error: 'Selected employee is not available' });
    }
    if (
      String(applicant.role || '').toLowerCase() === 'client' ||
      normDept(applicant.department) === 'client'
    ) {
      return res.status(400).json({ error: 'Client users cannot apply for employee leave' });
    }

    const { data: users, error } = await supabase
      .from('users')
      .select('id, username, full_name, department, department_id, role, is_active')
      .eq('is_active', true)
      .order('full_name', { ascending: true });
    if (error) throw error;

    const applicantDept = normDept(applicant.department);
    const buddies = (users || [])
      .filter((row) =>
        String(row.id) !== String(applicant.id) &&
        String(row.role || '').toLowerCase() !== 'client' &&
        normDept(row.department) !== 'client'
      )
      .filter((row) => {
        const sameById =
          applicant.department_id &&
          row.department_id &&
          String(applicant.department_id) === String(row.department_id);
        const sameByName =
          applicantDept && normDept(row.department) === applicantDept;
        return sameById || sameByName;
      })
      .map((row) => ({
        id: row.id,
        username: row.username,
        name: row.full_name || row.username,
      }));

    res.json(buddies);
  } catch (err) {
    console.error('Proxy buddy list error:', err.message);
    res.status(500).json({ error: 'Could not load buddy list' });
  }
});

router.get('/proxy-balance', async (req, res) => {
  try {
    const pcBlob = [
      req.user.role,
      req.user.designation,
      req.user.department,
    ].map((value) => String(value || '').toLowerCase()).join(' ');
    const isPc =
      req.user.role === 'admin' ||
      /process controller|\bpc\b|\bbeena\b|mdo office|engineer office/.test(pcBlob);
    if (!isPc) {
      return res.status(403).json({ error: 'Only the Process Controller can view employee leave balances' });
    }

    const applicantId = String(req.query.applicant_id || '').trim();
    if (!applicantId) return res.status(400).json({ error: 'Please select an employee' });
    const { data: applicant, error: applicantErr } = await supabase
      .from('users')
      .select('id, username, full_name, department, designation, role, is_active')
      .eq('id', applicantId)
      .maybeSingle();
    if (applicantErr) throw applicantErr;
    if (!applicant || applicant.is_active === false) {
      return res.status(404).json({ error: 'Selected employee is not available' });
    }

    const department = normDept(applicant.department);
    const role = String(applicant.designation || applicant.role || '').trim().toLowerCase();
    const isSiteEmployee =
      department.includes('site') ||
      /jr\.?\s*site engineer|junior site engineer|site engineer|site in-?charge|site co-?ordinator|project head|team leader/.test(role);
    if (!isSiteEmployee) {
      const leaves = await selectLeaves((query) => query.eq('user_id', applicant.id));
      res.json({
        type: 'office',
        applicable: true,
        ...buildOfficeLeaveBalance(leaves || []),
      });
      return;
    }

    const isMonthlyRole =
      /(jr\.?|junior).*(engineer)|engineer|in-?charge|co-?ordinator/.test(role);
    if (!isMonthlyRole) {
      res.json({ type: 'site', applicable: false });
      return;
    }

    const nowParts = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
    }).formatToParts(new Date());
    const year = Number(nowParts.find((part) => part.type === 'year')?.value);
    const month = Number(nowParts.find((part) => part.type === 'month')?.value);
    const targetMonth = `${year}-${String(month).padStart(2, '0')}`;
    const targetDate = new Date(year, month - 1, 1);
    const { data: siteUser } = await supabase
      .from('site_user_details')
      .select('created_at')
      .eq('username', applicant.username)
      .maybeSingle();
    let startDate = siteUser?.created_at
      ? new Date(new Date(siteUser.created_at).getFullYear(), new Date(siteUser.created_at).getMonth(), 1)
      : new Date(targetDate);
    const capDate = new Date(targetDate);
    capDate.setMonth(capDate.getMonth() - 36);
    if (startDate < capDate) startDate = capDate;
    if (startDate > targetDate) startDate = new Date(targetDate);
    const fromDate = `${startDate.getFullYear()}-${String(startDate.getMonth() + 1).padStart(2, '0')}-01`;

    const { data: siteLeaves, error: siteLeavesErr } = await supabase
      .from('site_leaves')
      .select('from_date, to_date, is_half_day, level_approved, head_approved')
      .eq('user_name', applicant.username)
      .gte('to_date', fromDate);
    if (siteLeavesErr) throw siteLeavesErr;

    const usedByMonth = {};
    (siteLeaves || [])
      .filter((leave) => leave.level_approved === true && leave.head_approved === true)
      .forEach((leave) => {
        if (!leave.from_date || !leave.to_date) return;
        if (leave.is_half_day) {
          const date = new Date(`${leave.from_date}T00:00:00Z`);
          const key = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, '0')}`;
          usedByMonth[key] = (usedByMonth[key] || 0) + 0.5;
          return;
        }
        const cursor = new Date(`${leave.from_date}T00:00:00Z`);
        const end = new Date(`${leave.to_date}T00:00:00Z`);
        while (cursor <= end) {
          const key = `${cursor.getUTCFullYear()}-${String(cursor.getUTCMonth() + 1).padStart(2, '0')}`;
          usedByMonth[key] = (usedByMonth[key] || 0) + 1;
          cursor.setUTCDate(cursor.getUTCDate() + 1);
        }
      });

    let remaining = 0;
    let broughtForward = 0;
    const cursor = new Date(startDate);
    while (cursor <= targetDate) {
      const key = `${cursor.getFullYear()}-${String(cursor.getMonth() + 1).padStart(2, '0')}`;
      if (key === targetMonth) broughtForward = remaining;
      remaining += 4 - (usedByMonth[key] || 0);
      cursor.setMonth(cursor.getMonth() + 1);
    }
    res.json({
      type: 'site',
      applicable: true,
      remaining: Math.max(0, remaining),
      broughtForward: Math.max(0, broughtForward),
      thisMonthUsed: usedByMonth[targetMonth] || 0,
      quotaPerMonth: 4,
    });
  } catch (err) {
    console.error('Proxy leave balance error:', err.message);
    res.status(500).json({ error: 'Could not load employee leave balance' });
  }
});

/**
 * Office / MDO leave balance — FY April→March, +1 leave/month, carry within FY.
 */
router.get('/balance', async (req, res) => {
  try {
    const data = await selectLeaves((q) =>
      q.eq('user_id', req.user.id).order('from_date', { ascending: true })
    );
    const balance = buildOfficeLeaveBalance(data || []);
    res.json(balance);
  } catch (err) {
    console.error('Leave balance error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load leave balance' });
  }
});

/**
 * Site leave apply → WhatsApp to site uppers (level/head) + Chirag only.
 * Called from Site portal after site_leaves insert (best-effort).
 */
router.post('/site-notify', async (req, res) => {
  try {
    const {
      applicant_name,
      from_date,
      to_date,
      reason,
      site_name,
      level_approver_username,
      head_approver_username,
    } = req.body || {};

    if (!from_date || !to_date) {
      return res.status(400).json({ error: 'from_date and to_date required' });
    }

    const extras = [];
    const level = await whatsappForUsername(level_approver_username);
    if (level) extras.push({ number: level.number, label: `Level: ${level.label}` });
    else if (level_approver_username) {
      console.warn('Site leave WA: level approver has no whatsapp', level_approver_username);
    }

    const head = await whatsappForUsername(head_approver_username);
    if (head) extras.push({ number: head.number, label: `Head: ${head.label}` });
    else if (head_approver_username) {
      console.warn('Site leave WA: head approver has no whatsapp', head_approver_username);
    }

    const name =
      applicant_name ||
      req.user.full_name ||
      req.user.username ||
      'Site employee';
    const siteBit = site_name ? ` [Site: ${site_name}]` : '';
    const reasonText = `${String(reason || 'Leave').slice(0, 400)}${siteBit}`;

    const recipients = await collectLeaveRecipients('site', extras);
    const results = await sendLeaveApplicationWa(recipients, {
      applicantName: name,
      from_date,
      to_date,
      reason: reasonText,
    });

    res.json({
      ok: results.some((r) => r.ok),
      sent: results.filter((r) => r.ok).length,
      recipients: results,
    });
  } catch (err) {
    console.error('Site leave WA error:', err.message);
    res.status(500).json({ error: err.message || 'Could not send site leave WhatsApp' });
  }
});

/**
 * Admin demo: send leave_application_notification to Chirag + Beena (deduped).
 * Does not create a leave row.
 */
router.post('/wa-demo', requireAdmin, async (req, res) => {
  try {
    const today = new Date().toISOString().slice(0, 10);
    const applicantName = req.body?.applicant_name || 'DEMO — TaskFlow Leave WA';
    const reason =
      req.body?.reason ||
      'DEMO: Office/MDO leave alert test (Chirag + Beena). Safe to ignore.';
    const from_date = req.body?.from_date || today;
    const to_date = req.body?.to_date || today;

    const recipients = await collectLeaveRecipients('office', []);
    const results = await sendLeaveApplicationWa(recipients, {
      applicantName,
      from_date,
      to_date,
      reason,
    });

    res.json({
      ok: results.some((r) => r.ok),
      template: 'task_notification_v2',
      recipients: results,
      note: 'Office demo: Kishan + Beena + Chirag (deduped).',
    });
  } catch (err) {
    console.error('Leave WA demo error:', err.message);
    res.status(500).json({ error: err.message || 'Demo WhatsApp failed' });
  }
});

/**
 * MDO (and similar) leave is inserted client-side into Supabase — this endpoint
 * sends the same Chirag + Beena + reporting-head WhatsApp as Office apply.
 * Also pings the proxy (buddy) when a username is provided.
 */
router.post('/mdo-notify', async (req, res) => {
  try {
    const {
      applicant_name,
      from_date,
      to_date,
      reason,
      proxy_username,
      proxy_name,
    } = req.body || {};

    if (!from_date || !to_date) {
      return res.status(400).json({ error: 'from_date and to_date required' });
    }

    const applicantName = applicant_name || req.user.full_name || req.user.username || 'Employee';
    const reasonText = String(reason || 'Leave').trim() || 'Leave';

    let stakeholderResults = [];
    try {
      stakeholderResults = await notifyMdoLeaveStakeholders({
        applicantName,
        from_date,
        to_date,
        reason: reasonText,
        applicantId: req.user.id,
      });
    } catch (waErr) {
      console.warn('MDO leave WA (stakeholders) skip:', waErr.message);
    }

    let proxyResult = null;
    if (proxy_username) {
      try {
        const proxy = await whatsappForUsername(proxy_username);
        if (proxy?.number) {
          const sent = await sendLeaveBuddyRequestWa(proxy.number, {
            buddyName: proxy_name || proxy.label || proxy_username,
            applicantName,
            from_date,
            to_date,
            reason: reasonText,
          });
          proxyResult = { to: proxy.number, label: proxy.label, ok: !!sent?.ok, reason: sent?.reason || null };
        } else {
          console.warn('MDO leave WA: proxy has no whatsapp', proxy_username);
          proxyResult = { label: proxy_username, ok: false, reason: 'no_number' };
        }
      } catch (proxyErr) {
        console.warn('MDO leave WA (proxy) skip:', proxyErr.message);
        proxyResult = { ok: false, reason: proxyErr.message };
      }
    }

    const ok =
      (stakeholderResults || []).some((r) => r.ok) || !!(proxyResult && proxyResult.ok);

    res.json({
      ok,
      template: 'task_notification_v2',
      recipients: stakeholderResults,
      proxy: proxyResult,
    });
  } catch (err) {
    console.error('MDO leave WA error:', err.message);
    res.status(500).json({ error: err.message || 'Could not send MDO leave WhatsApp' });
  }
});

// ----------------------------- apply for leave -----------------------------
router.post('/proxy-apply', async (req, res) => {
  try {
    const pcBlob = [
      req.user.role,
      req.user.designation,
      req.user.department,
    ].map((value) => String(value || '').toLowerCase()).join(' ');
    const isPc =
      req.user.role === 'admin' ||
      /process controller|\bpc\b|\bbeena\b|mdo office|engineer office/.test(pcBlob);
    if (!isPc) {
      return res.status(403).json({ error: 'Only the Process Controller can apply leave for employees' });
    }

    const {
      applicant_id,
      from_date,
      to_date,
      is_half_day,
      half_day_period,
      reason,
      buddy_id,
      acknowledge_negative,
    } = req.body || {};

    if (!applicant_id) return res.status(400).json({ error: 'Please select an employee' });
    if (!from_date || !to_date) return res.status(400).json({ error: 'Please select both from and to dates' });
    if (!reason || !reason.trim()) return res.status(400).json({ error: 'Please give a reason for the leave' });
    if (new Date(to_date) < new Date(from_date)) return res.status(400).json({ error: 'To date cannot be before from date' });
    if (half_day_period && !['first_half', 'second_half'].includes(half_day_period)) {
      return res.status(400).json({ error: 'Half-day period must be first_half or second_half' });
    }
    if (!buddy_id) return res.status(400).json({ error: 'Please choose a buddy to cover the employee tasks' });

    const { data: applicant, error: applicantErr } = await supabase
      .from('users')
      .select('id, full_name, username, department, department_id, is_active')
      .eq('id', applicant_id)
      .maybeSingle();
    if (applicantErr) throw applicantErr;
    if (!applicant || applicant.is_active === false) {
      return res.status(400).json({ error: 'Selected employee is not available' });
    }

    if (String(applicant.id) === String(buddy_id)) {
      return res.status(400).json({ error: 'The employee cannot select themselves as buddy' });
    }

    const { data: buddy, error: buddyErr } = await supabase
      .from('users')
      .select('id, full_name, whatsapp_number, is_active, role, department, department_id')
      .eq('id', buddy_id)
      .maybeSingle();
    if (buddyErr) throw buddyErr;
    if (!buddy || buddy.is_active === false) {
      return res.status(400).json({ error: 'Selected buddy is not available' });
    }
    if (String(buddy.role || '').toLowerCase() === 'client') {
      return res.status(400).json({ error: 'Client users cannot be leave buddies' });
    }

    const applicantDept = normDept(applicant.department);
    const buddyDept = normDept(buddy.department);
    const sameById =
      applicant.department_id &&
      buddy.department_id &&
      String(applicant.department_id) === String(buddy.department_id);
    const sameByName = applicantDept && buddyDept && applicantDept === buddyDept;
    if (!sameById && !sameByName) {
      return res.status(400).json({
        error: 'Buddy must be from the employee own department',
      });
    }

    const requestedDays = leaveDayCount({ from_date, to_date, is_half_day: !!is_half_day });
    try {
      const existing = await selectLeaves((q) => q.eq('user_id', applicant.id));
      const bal = buildOfficeLeaveBalance(existing || []);
      const after = Math.round((bal.available - requestedDays) * 10) / 10;
      if ((bal.available < requestedDays || bal.in_deficit) && !acknowledge_negative) {
        return res.status(409).json({
          error: 'insufficient_leave_balance',
          message:
            bal.in_deficit || bal.available < 0
              ? `This employee's leave balance is ${bal.available} (in minus). Still want to apply for ${requestedDays} day(s)?`
              : `This employee has ${bal.available} leave day(s) left but this request is ${requestedDays} day(s). Still want to apply?`,
          balance: bal,
          requested_days: requestedDays,
          balance_after: after,
          needs_confirm: true,
        });
      }
    } catch (balanceError) {
      console.warn('Proxy leave balance check skip:', balanceError.message);
    }

    const insertPayload = {
      user_id: applicant.id,
      from_date,
      to_date,
      is_half_day: !!is_half_day,
      half_day_period: is_half_day ? (half_day_period || null) : null,
      reason: reason.trim(),
      status: 'Pending',
      buddy_id: buddy.id,
      buddy_status: 'Pending',
    };
    let { data, error } = await supabase
      .from('leaves')
      .insert(insertPayload)
      .select(LEAVE_SELECT)
      .single();

    if (error && isBuddySchemaError(error)) {
      return res.status(503).json({
        error: 'Leave buddy setup is not ready in the database yet. Run add_leave_buddy.sql in Supabase, then try again.',
      });
    }
    if (error) throw error;

    const applicantName = applicant.full_name || applicant.username;
    let waStakeholders = [];
    let waBuddy = null;
    try {
      waStakeholders = await notifyOfficeLeaveStakeholders({
        applicantName,
        from_date,
        to_date,
        reason: reason.trim(),
        applicantId: applicant.id,
      });
    } catch (waError) {
      console.warn('Proxy leave stakeholder WA skip:', waError.message);
    }
    try {
      if (buddy.whatsapp_number) {
        const sent = await sendLeaveBuddyRequestWa(buddy.whatsapp_number, {
          buddyName: buddy.full_name,
          applicantName,
          from_date,
          to_date,
          reason: reason.trim(),
        });
        waBuddy = { label: buddy.full_name, ok: !!sent?.ok, reason: sent?.reason || null };
      } else {
        waBuddy = { label: buddy.full_name, ok: false, reason: 'no_number' };
      }
    } catch (waError) {
      waBuddy = { label: buddy.full_name, ok: false, reason: waError.message };
    }

    res.status(201).json({
      ...data,
      _whatsapp: {
        stakeholders: waStakeholders,
        buddy: waBuddy,
        ok: (waStakeholders || []).some((row) => row.ok) || !!(waBuddy && waBuddy.ok),
      },
    });
  } catch (err) {
    console.error('Proxy apply leave error:', err.message);
    res.status(500).json({ error: err.message || 'Could not submit employee leave' });
  }
});

router.post('/', async (req, res) => {
  try {
    const {
      from_date,
      to_date,
      is_half_day,
      half_day_period,
      reason,
      buddy_id,
      acknowledge_negative,
    } = req.body || {};

    if (!from_date || !to_date) {
      return res.status(400).json({ error: 'Please select both from and to dates' });
    }
    if (!reason || !reason.trim()) {
      return res.status(400).json({ error: 'Please give a reason for the leave' });
    }
    if (half_day_period && !['first_half', 'second_half'].includes(half_day_period)) {
      return res.status(400).json({ error: 'Half-day period must be first_half or second_half' });
    }
    if (new Date(to_date) < new Date(from_date)) {
      return res.status(400).json({ error: 'To date cannot be before from date' });
    }
    if (!buddy_id) {
      return res.status(400).json({ error: 'Please choose a buddy to cover your tasks' });
    }
    if (String(buddy_id) === String(req.user.id)) {
      return res.status(400).json({ error: 'You cannot select yourself as buddy' });
    }

    const requestedDays = leaveDayCount({ from_date, to_date, is_half_day: !!is_half_day });
    try {
      const existing = await selectLeaves((q) => q.eq('user_id', req.user.id));
      const bal = buildOfficeLeaveBalance(existing || []);
      const after = Math.round((bal.available - requestedDays) * 10) / 10;
      if ((bal.available < requestedDays || bal.in_deficit) && !acknowledge_negative) {
        return res.status(409).json({
          error: 'insufficient_leave_balance',
          message:
            bal.in_deficit || bal.available < 0
              ? `Your leave balance is ${bal.available} (in minus). Still want to apply for ${requestedDays} day(s)?`
              : `You have ${bal.available} leave day(s) left but this request is ${requestedDays} day(s). Still want to apply?`,
          balance: bal,
          requested_days: requestedDays,
          balance_after: after,
          needs_confirm: true,
        });
      }
    } catch (balErr) {
      console.warn('Leave balance check skip:', balErr.message);
    }

    let buddy = null;
    {
      const { data: buddyUser, error: buddyErr } = await supabase
        .from('users')
        .select('id, full_name, whatsapp_number, is_active, role, department, department_id')
        .eq('id', buddy_id)
        .maybeSingle();
      if (buddyErr && isBuddySchemaError(buddyErr)) {
        const retry = await supabase
          .from('users')
          .select('id, full_name, is_active, role, department, department_id')
          .eq('id', buddy_id)
          .maybeSingle();
        if (retry.error) throw retry.error;
        buddy = retry.data ? { ...retry.data, whatsapp_number: null } : null;
      } else if (buddyErr) {
        throw buddyErr;
      } else {
        buddy = buddyUser;
      }
    }
    if (!buddy || buddy.is_active === false) {
      return res.status(400).json({ error: 'Selected buddy is not available' });
    }
    if ((buddy.role || '').toLowerCase() === 'client') {
      return res.status(400).json({ error: 'Client users cannot be leave buddies' });
    }

    // Buddy must be same department (MDO with MDO, Engg with Engg, …)
    {
      const { data: me } = await supabase
        .from('users')
        .select('department, department_id')
        .eq('id', req.user.id)
        .maybeSingle();
      const myDept = normDept(me?.department || req.user.department);
      const myDeptId = me?.department_id || req.user.department_id || null;
      const buddyDept = normDept(buddy.department);
      const sameById = myDeptId && buddy.department_id && String(myDeptId) === String(buddy.department_id);
      const sameByName = myDept && buddyDept && myDept === buddyDept;
      if (!sameById && !sameByName) {
        return res.status(400).json({
          error: 'Buddy must be from your own department (e.g. MDO OFFICE → MDO OFFICE only)',
        });
      }
    }

    const insertPayload = {
        user_id: req.user.id,
        from_date,
        to_date,
        is_half_day: !!is_half_day,
        half_day_period: is_half_day ? (half_day_period || null) : null,
        reason: reason.trim(),
      status: 'Pending',
      buddy_id,
      buddy_status: 'Pending',
    };

    let { data, error } = await supabase
      .from('leaves')
      .insert(insertPayload)
      .select(LEAVE_SELECT)
      .single();

    if (error && isBuddySchemaError(error)) {
      return res.status(503).json({
        error:
          'Leave buddy setup is not ready in the database yet. Ask admin to run add_leave_buddy.sql in Supabase, then try again.',
      });
    }
if (error) throw error;

    let waStakeholders = [];
    let waBuddy = null;
    try {
      waStakeholders = await notifyOfficeLeaveStakeholders({
        applicantName: req.user.full_name,
        from_date,
        to_date,
        reason: reason.trim(),
        applicantId: req.user.id,
      });
      console.log(
        'Leave WA stakeholders:',
        (waStakeholders || []).map((r) => `${r.label}:${r.ok ? 'ok' : r.reason || 'fail'}`).join(', ') || 'none'
      );
    } catch (waErr) {
      console.warn('Leave WA (head/Chirag) skip:', waErr.message);
      waStakeholders = [{ ok: false, reason: waErr.message, label: 'stakeholders' }];
    }

    try {
      if (buddy.whatsapp_number) {
        const buddySent = await sendLeaveBuddyRequestWa(buddy.whatsapp_number, {
          buddyName: buddy.full_name,
          applicantName: req.user.full_name,
          from_date,
          to_date,
          reason: reason.trim(),
        });
        waBuddy = {
          label: buddy.full_name,
          ok: !!buddySent?.ok,
          reason: buddySent?.reason || null,
        };
        console.log('Leave WA buddy:', buddy.full_name, buddySent?.ok ? 'ok' : buddySent?.reason || 'fail');
      } else {
        waBuddy = { label: buddy.full_name, ok: false, reason: 'no_number' };
        console.warn('Leave WA buddy: no whatsapp_number', buddy.id, buddy.full_name);
      }
    } catch (buddyWaErr) {
      console.warn('Leave WA (buddy) skip:', buddyWaErr.message);
      waBuddy = { ok: false, reason: buddyWaErr.message, label: buddy?.full_name };
    }

    res.status(201).json({
      ...data,
      _whatsapp: {
        stakeholders: waStakeholders,
        buddy: waBuddy,
        ok:
          (waStakeholders || []).some((r) => r.ok) || !!(waBuddy && waBuddy.ok),
      },
    });
  } catch (err) {
    console.error('Apply leave error:', err.message);
    res.status(500).json({ error: err.message || 'Could not submit leave request' });
  }
});

// ----------------------------- open tasks for leave planning popup -----------------------------
router.get('/:id/open-tasks', async (req, res) => {
  try {
    const { data: leave, error } = await supabase
      .from('leaves')
      .select('id, user_id, from_date, to_date, is_half_day, half_day_period, buddy_id, status')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!leave) return res.status(404).json({ error: 'Leave request not found' });
    if (String(leave.user_id) !== String(req.user.id) && !isProxyPcUser(req.user)) {
      return res.status(403).json({ error: 'Not your leave request' });
    }

    const fromDay = String(leave.from_date).slice(0, 10);
    const toDay = String(leave.to_date).slice(0, 10);
    const { data: tasks, error: tErr } = await supabase
      .from('tasks')
      .select(
        'id, description, status, priority, target_date, hours_to_complete, accepted_at, is_on_hold, rescheduling_possible, reschedule_status, reschedule_requested_at, verification_status, project:projects(id, name)'
      )
      .eq('assigned_to', leave.user_id)
      .in('status', ['Pending', 'In Progress', 'Ticket Raised'])
      .order('target_date', { ascending: true });
    if (tErr) throw tErr;

    const rows = (tasks || []).map((t) => {
      const day = taskDay(t.target_date);
      const inWindow = !!(day && day >= fromDay && day <= toDay);
      return { ...t, in_leave_window: inWindow };
    });
    // Prefer window tasks first, then other open work
    rows.sort((a, b) => Number(b.in_leave_window) - Number(a.in_leave_window));
    res.json({ leave, tasks: rows });
  } catch (err) {
    console.error('Leave open-tasks error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load tasks' });
  }
});

// ----------------------------- queue task actions for the approved leave window -----------------------------
router.post('/:id/task-actions', async (req, res) => {
  try {
    const { data: leave, error } = await supabase
      .from('leaves')
      .select('id, user_id, from_date, to_date, is_half_day, half_day_period, buddy_id, buddy_status, status')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!leave) return res.status(404).json({ error: 'Leave request not found' });
    if (String(leave.user_id) !== String(req.user.id) && !isProxyPcUser(req.user)) {
      return res.status(403).json({ error: 'Only the applicant or Process Controller can plan leave task actions' });
    }
    if (String(leave.status) !== 'Pending' && String(leave.status) !== 'Approved') {
      return res.status(400).json({ error: 'Leave is no longer open for task planning' });
    }
    if (
      leave.status === 'Approved'
      && new Date(leaveTaskHoldWindow(leave)?.resume_at || 0) <= new Date()
    ) {
      return res.status(400).json({ error: 'The approved leave window has already ended' });
    }
    await revertPrematureBuddyTransfers(leave);

    const actions = Array.isArray(req.body?.actions) ? req.body.actions : [];
    if (!actions.length) {
      return res.json({ ok: true, results: [] });
    }

    const results = [];
    for (const raw of actions) {
      const taskId = raw?.task_id;
      const action = String(raw?.action || '').toLowerCase();
      if (!taskId || !['buddy', 'hold', 'reschedule'].includes(action)) {
        results.push({ task_id: taskId || null, action, ok: false, error: 'Invalid action' });
        continue;
      }
      try {
        const { data: task, error: tErr } = await supabase
          .from('tasks')
          .select(
            'id, assigned_to, status, description, target_date, accepted_at, hours_to_complete, original_hours_to_complete, is_on_hold, hold_remaining_hours, held_at, hold_count, verification_status, reschedule_status, reschedule_requested_at, rescheduling_possible, task_events, leave_cover_id'
          )
          .eq('id', taskId)
          .maybeSingle();
        if (tErr) throw tErr;
        if (!task) {
          results.push({ task_id: taskId, action, ok: false, error: 'Task not found' });
          continue;
        }
        // Tasks belong to the applicant; the PC may act on them for that employee
        if (String(task.assigned_to) !== String(leave.user_id)) {
          results.push({ task_id: taskId, action, ok: false, error: 'Not your task' });
          continue;
        }
        if (task.status === 'Completed' || String(task.status).toLowerCase() === 'rejected') {
          results.push({ task_id: taskId, action, ok: false, error: 'Task already closed' });
          continue;
        }

        if (!approvedLeaveTaskActionWindowIsActive(leave)) {
          if (action === 'buddy' && !leave.buddy_id) {
            results.push({ task_id: taskId, action, ok: false, error: 'No buddy on this leave' });
            continue;
          }
          if (action === 'hold' && (
            task.verification_status === 'Pending Verification'
            || !['Pending', 'In Progress'].includes(task.status)
            || task.is_on_hold
          )) {
            results.push({ task_id: taskId, action, ok: false, error: 'Task cannot be held during this leave' });
            continue;
          }
          if (action === 'reschedule') {
            const requestedDate = String(raw?.requested_date || '').slice(0, 10);
            if (!requestedDate) {
              results.push({ task_id: taskId, action, ok: false, error: 'Pick a new date' });
              continue;
            }
            if (!task.rescheduling_possible) {
              results.push({ task_id: taskId, action, ok: false, error: 'Reschedule not allowed on this task' });
              continue;
            }
            if (
              task.status === 'Ticket Raised'
              || task.verification_status === 'Pending Verification'
              || task.reschedule_status === 'Pending'
              || task.reschedule_requested_at
            ) {
              results.push({ task_id: taskId, action, ok: false, error: 'Task cannot be rescheduled right now' });
              continue;
            }
          }

          const now = new Date();
          const events = taskEventsOf(task).filter((event) => {
            if (String(event.leave_id) !== String(leave.id)) return true;
            if (
              event.action === 'leave_task_action_requested'
              || event.action === 'leave_task_action_applied'
            ) return false;
            return !(
              event.action === 'leave_task_hold'
              && new Date(event.held_at) > now
            );
          });
          const request = {
            at: new Date().toISOString(),
            action: 'leave_task_action_requested',
            task_action: action,
            requested_date: action === 'reschedule'
              ? String(raw.requested_date).slice(0, 10)
              : null,
            by: req.user.id,
            leave_id: leave.id,
          };
          const { error: queueError } = await supabase
            .from('tasks')
            .update({ task_events: [...events, request].slice(-80) })
            .eq('id', taskId)
            .eq('assigned_to', leave.user_id);
          if (queueError) throw queueError;
          results.push({
            task_id: taskId,
            action,
            ok: true,
            queued: true,
            message: 'Will apply only after leave approval, when the leave window starts',
          });
          continue;
        }

        if (action === 'buddy') {
          if (!leave.buddy_id) {
            results.push({ task_id: taskId, action, ok: false, error: 'No buddy on this leave' });
            continue;
          }
          // Recheck the persisted request so a stale leave object cannot transfer tasks.
          const acceptedLeave = await getAcceptedBuddyLeave(leave.id);
          if (!acceptedLeave) {
            const events = taskEventsOf(task).filter((event) => !(
              event?.action === 'leave_task_action_requested'
              && String(event.leave_id) === String(leave.id)
            ));
            const { error: queueError } = await supabase
              .from('tasks')
              .update({
                task_events: [...events, {
                  at: new Date().toISOString(),
                  action: 'leave_task_action_requested',
                  task_action: 'buddy',
                  requested_date: null,
                  by: req.user.id,
                  leave_id: leave.id,
                }].slice(-80),
              })
              .eq('id', taskId)
              .eq('assigned_to', leave.user_id);
            if (queueError) throw queueError;
            results.push({
              task_id: taskId,
              action,
              ok: true,
              queued: true,
              message: 'Queued until the buddy accepts the approved leave',
            });
            continue;
          }
          const patch = {
            assigned_to: acceptedLeave.buddy_id,
            leave_cover_id: acceptedLeave.id,
            leave_cover_from: acceptedLeave.user_id,
            is_on_hold: false,
            hold_remaining_hours: null,
            held_at: null,
            task_events: withLeaveTaskActionApplied(
              taskEventsOf(task),
              leave,
              'buddy',
              req.user.id,
              new Date(),
            ),
          };
          let { data: updatedTask, error: upErr } = await supabase
            .from('tasks')
            .update(patch)
            .eq('id', taskId)
            .eq('assigned_to', acceptedLeave.user_id)
            .select('id')
            .maybeSingle();
          if (upErr && isBuddySchemaError(upErr)) {
            const retry = await supabase
              .from('tasks')
              .update({
                assigned_to: acceptedLeave.buddy_id,
                task_events: patch.task_events,
              })
              .eq('id', taskId)
              .eq('assigned_to', acceptedLeave.user_id)
              .select('id')
              .maybeSingle();
            updatedTask = retry.data;
            upErr = retry.error;
          }
          if (upErr) throw upErr;
          if (!updatedTask) {
            results.push({ task_id: taskId, action, ok: false, error: 'Task is no longer assigned to the applicant' });
            continue;
          }
          results.push({ task_id: taskId, action, ok: true });
          continue;
        }

        if (action === 'hold') {
          if (task.verification_status === 'Pending Verification') {
            results.push({ task_id: taskId, action, ok: false, error: 'Cannot hold while verifying' });
            continue;
          }
          const events = taskEventsOf(task);
          if (leaveTaskHoldEvents(task).some((event) =>
            String(event.leave_id) === String(leave.id)
          )) {
            results.push({ task_id: taskId, action, ok: true, scheduled: true });
            continue;
          }
          const at = new Date().toISOString();
          const holdEvent = buildLeaveTaskHoldEvent(task, leave, req.user.id, at);
          if (!holdEvent) {
            results.push({ task_id: taskId, action, ok: false, error: 'The leave window has already ended' });
            continue;
          }
          const nextEvents = withLeaveTaskActionApplied(
            [...events, holdEvent],
            leave,
            'hold',
            req.user.id,
            at,
          );
          const { error: updateError } = await supabase
            .from('tasks')
            .update({ task_events: nextEvents })
            .eq('id', taskId)
            .eq('assigned_to', leave.user_id);
          if (updateError) throw updateError;
          results.push({ task_id: taskId, action, ok: true, scheduled: true });
          continue;
        }

        if (action === 'reschedule') {
          const requested_date = String(raw?.requested_date || '').slice(0, 10);
          if (!requested_date) {
            results.push({ task_id: taskId, action, ok: false, error: 'Pick a new date' });
            continue;
          }
          if (!task.rescheduling_possible) {
            results.push({ task_id: taskId, action, ok: false, error: 'Reschedule not allowed on this task' });
            continue;
          }
          if (task.status === 'Ticket Raised') {
            results.push({ task_id: taskId, action, ok: false, error: 'Ticket raised — cannot reschedule' });
            continue;
          }
          if (task.verification_status === 'Pending Verification') {
            results.push({ task_id: taskId, action, ok: false, error: 'Pending verification' });
            continue;
          }
          if (task.reschedule_status === 'Pending') {
            results.push({ task_id: taskId, action, ok: false, error: 'Reschedule already pending' });
            continue;
          }
          if (task.reschedule_requested_at) {
            results.push({ task_id: taskId, action, ok: false, error: 'Reschedule already requested for this task' });
            continue;
          }
          const reason =
            (raw?.reason && String(raw.reason).trim()) ||
            `Leave ${String(leave.from_date).slice(0, 10)} → ${String(leave.to_date).slice(0, 10)}`;
          const patch = {
            reschedule_status: 'Pending',
            reschedule_requested_date: requested_date,
            reschedule_reason: reason,
            reschedule_requested_at: new Date().toISOString(),
            reschedule_decided_by: null,
            reschedule_decided_at: null,
            leave_cover_id: leave.id,
            leave_cover_from: leave.user_id,
            task_events: withLeaveTaskActionApplied(
              taskEventsOf(task),
              leave,
              'reschedule',
              req.user.id,
              new Date(),
            ),
          };
          let { error: upErr } = await supabase.from('tasks').update(patch).eq('id', taskId);
          if (upErr && isBuddySchemaError(upErr)) {
            delete patch.leave_cover_id;
            delete patch.leave_cover_from;
            const retry = await supabase.from('tasks').update(patch).eq('id', taskId);
            upErr = retry.error;
          }
          if (upErr) throw upErr;
          results.push({ task_id: taskId, action, ok: true });
        }
      } catch (inner) {
        results.push({ task_id: taskId, action, ok: false, error: inner.message || 'Failed' });
      }
    }

    const { data: currentLeave, error: currentLeaveError } = await supabase
      .from('leaves')
      .select('id, user_id, from_date, to_date, is_half_day, half_day_period, buddy_id, buddy_status, status, decided_at')
      .eq('id', leave.id)
      .maybeSingle();
    if (currentLeaveError) throw currentLeaveError;
    if (currentLeave?.status === 'Approved') {
      const appliedActions = await applyApprovedLeaveTaskActions(currentLeave, req.user.id);
      appliedActions.errors.forEach((actionError) => {
        results.push({
          task_id: actionError.task_id || null,
          action: 'scheduled',
          ok: false,
          error: actionError.error,
        });
      });
    }

    const okCount = results.filter((r) => r.ok).length;
    res.json({ ok: true, applied: okCount, results });
  } catch (err) {
    console.error('Leave task-actions error:', err.message);
    res.status(500).json({ error: err.message || 'Could not apply task actions' });
  }
});

// ----------------------------- my leave requests -----------------------------
router.get('/my', async (req, res) => {
  try {
    const data = await selectLeaves((q) =>
      q.eq('user_id', req.user.id).order('created_at', { ascending: false })
    );
    res.json(data);
  } catch (err) {
    console.error('List my leaves error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load your leave requests' });
  }
});

// ----------------------------- buddy requests for me -----------------------------
router.get('/buddy-requests', async (req, res) => {
  try {
    // If buddy columns are missing, there are no buddy requests yet
    const probe = await supabase.from('leaves').select('buddy_id').limit(1);
    if (probe.error && isBuddySchemaError(probe.error)) {
      return res.json([]);
    }

    const data = await selectLeaves((q) =>
      q
        .eq('buddy_id', req.user.id)
        .in('buddy_status', ['Pending', 'pending'])
        .order('created_at', { ascending: false })
    );
    res.json(data);
  } catch (err) {
    console.error('Buddy requests error:', err.message);
    if (isBuddySchemaError(err)) return res.json([]);
    res.status(500).json({ error: 'Could not load buddy requests' });
  }
});

router.patch('/:id/buddy-respond', async (req, res) => {
  try {
    const { id } = req.params;
    const accept = !!(req.body || {}).accept;
    const note = ((req.body || {}).note || '').trim() || null;

    const { data: existing, error: fetchErr } = await supabase
      .from('leaves')
      .select('id, buddy_id, buddy_status, status, user_id, from_date, to_date, reason')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) {
      if (isBuddySchemaError(fetchErr)) {
        return res.status(503).json({
          error: 'Leave buddy setup is not ready. Run add_leave_buddy.sql in Supabase.',
        });
      }
      throw fetchErr;
    }
    if (!existing) return res.status(404).json({ error: 'Leave request not found' });
    if (String(existing.buddy_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'Only the selected buddy can respond' });
    }
    if (existing.buddy_status !== 'Pending') {
      return res.status(400).json({ error: 'This buddy request was already decided' });
    }
    if (existing.status === 'Rejected' || existing.status === 'Cancelled') {
      return res.status(400).json({ error: 'This leave is no longer active' });
    }

    // Repair older transfers that happened before approval or the leave date.
    await revertPrematureBuddyTransfers(existing);

    const buddy_status = accept ? 'Accepted' : 'Declined';
    const { data, error } = await supabase
      .from('leaves')
      .update({
        buddy_status,
        buddy_responded_at: new Date().toISOString(),
        buddy_note: note,
      })
      .eq('id', id)
      .select(LEAVE_SELECT)
      .single();
    if (error) throw error;

    let tasksMoved = 0;
    const acceptDay = todayYmd();
    if (accept && existing.status === 'Approved') {
      const taskActions = await applyApprovedLeaveTaskActions(
        { ...data, status: 'Approved', buddy_id: req.user.id, buddy_status: 'Accepted' },
        req.user.id,
      );
      tasksMoved = taskActions.transferred || 0;
      if (tasksMoved > 0) {
        try {
          await notifyHeadAndChirag(
            existing.user_id,
            `${tasksMoved} task(s) moved to buddy ${req.user.full_name}. Target dates stay as they were.`,
            existing.from_date,
            existing.to_date
          );
        } catch (waErr) {
          console.warn('Leave WA (accept) skip:', waErr.message);
        }
      }
    } else {
      // Cover needed only after leave is Approved + buddy Declined (not while Pending)
      if (String(existing.status || '') === 'Approved') {
        await setCoverNeeded(id, true);
        try {
          await notifyHeadAndChirag(
            existing.user_id,
            `Buddy ${req.user.full_name} declined cover. Admin: reassign the leave-window tasks or change their target date in TaskFlow.`,
            existing.from_date,
            existing.to_date
          );
        } catch (waErr) {
          console.warn('Leave WA (decline) skip:', waErr.message);
        }
      }
    }

    try {
      const { data: applicant } = await supabase
        .from('users')
        .select('whatsapp_number, full_name')
        .eq('id', existing.user_id)
        .maybeSingle();
      if (applicant?.whatsapp_number) {
        await sendLeaveAlertTemplate(applicant.whatsapp_number, {
          applicantName: applicant.full_name || 'Employee',
          from_date: existing.from_date,
          to_date: existing.to_date,
          reason: `Buddy ${req.user.full_name || 'colleague'} ${accept ? 'accepted' : 'declined'} your cover request`,
        });
      }
    } catch (buddyWaErr) {
      console.warn('Leave WA (applicant buddy response) skip:', buddyWaErr.message);
    }

    res.json({
      ...data,
      tasks_moved: tasksMoved,
      cover_needed: !accept && String(existing.status || '') === 'Approved',
      accept_date: accept ? acceptDay : null,
    });
  } catch (err) {
    console.error('Buddy respond error:', err.message);
    res.status(500).json({ error: err.message || 'Could not save buddy response' });
  }
});

// ----------------------------- unresolved leave covers (head / admin) -----------------------------
router.get('/unresolved-covers', async (req, res) => {
  try {
    const probe = await supabase.from('leaves').select('cover_needed').eq('cover_needed', true).limit(1);
    if (probe.error && isBuddySchemaError(probe.error)) {
      return res.json([]);
    }

    let query = supabase
      .from('leaves')
      .select(
        `id, from_date, to_date, reason, status, buddy_status, cover_needed, user_id,
         user:users!leaves_user_id_fkey ( id, full_name, reporting_head_id ),
         buddy:users!leaves_buddy_id_fkey ( id, full_name )`
      )
      .eq('cover_needed', true)
      .in('status', ['Approved', 'Pending'])
      .order('from_date', { ascending: true });

    const { data: leaves, error } = await query;
    if (error) {
      if (isBuddySchemaError(error)) return res.json([]);
      throw error;
    }

    const isAdmin = req.user.role === 'admin';
    const filtered = (leaves || []).filter((lv) => {
      if (isAdmin) return true;
      return String(lv.user?.reporting_head_id || '') === String(req.user.id);
    });

    const { data: assignees } = await supabase
      .from('users')
      .select('id, full_name')
      .eq('is_active', true)
      .order('full_name', { ascending: true });

    const out = [];
    for (const lv of filtered) {
      const tasks = await fetchLeaveWindowTasks({
        user_id: lv.user_id,
        from_date: lv.from_date,
        to_date: lv.to_date,
      });
      out.push({
        leave: withBuddyDefaults([lv])[0],
        applicant: lv.user,
        buddy: lv.buddy,
        tasks,
        assignees: assignees || [],
      });
    }
    res.json(out);
  } catch (err) {
    console.error('Unresolved covers error:', err.message);
    res.status(500).json({ error: 'Could not load unresolved leave covers' });
  }
});

router.post('/:id/resolve-cover', async (req, res) => {
  try {
    const { id } = req.params;
    const { action, assignee_id, target_date, task_ids } = req.body || {};
    if (!['reassign', 'reschedule'].includes(action)) {
      return res.status(400).json({ error: 'Choose reassign or reschedule' });
    }
    if (action === 'reassign' && !assignee_id) {
      return res.status(400).json({ error: 'Pick who should take the tasks' });
    }
    if (action === 'reschedule' && !target_date) {
      return res.status(400).json({ error: 'Pick the new target date' });
    }

    const { data: leave, error: fetchErr } = await supabase
      .from('leaves')
      .select('id, user_id, from_date, to_date, status, cover_needed')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) {
      if (isBuddySchemaError(fetchErr)) {
        return res.status(503).json({ error: 'Run add_leave_cover_needed.sql in Supabase first' });
      }
      throw fetchErr;
    }
    if (!leave) return res.status(404).json({ error: 'Leave not found' });
    if (leave.status === 'Rejected' || leave.status === 'Cancelled') {
      return res.status(400).json({ error: 'This leave is no longer active' });
    }

    const { data: applicant } = await supabase
      .from('users')
      .select('id, full_name, reporting_head_id')
      .eq('id', leave.user_id)
      .maybeSingle();

    const isAdmin = req.user.role === 'admin';
    const isHead = applicant && String(applicant.reporting_head_id) === String(req.user.id);
    if (!isAdmin && !isHead) {
      return res.status(403).json({ error: 'Only the reporting head or admin can resolve cover' });
    }

    let tasks = await fetchLeaveWindowTasks(leave);
    if (Array.isArray(task_ids) && task_ids.length) {
      const want = new Set(task_ids.map(String));
      tasks = tasks.filter((t) => want.has(String(t.id)));
    }
    if (!tasks.length) {
      await setCoverNeeded(id, false);
      return res.json({ ok: true, updated: 0, message: 'No open tasks left — cover cleared' });
    }

    let updated = 0;
    for (const t of tasks) {
      const patch =
        action === 'reassign'
          ? {
              assigned_to: assignee_id,
              leave_cover_id: leave.id,
              leave_cover_from: leave.user_id,
            }
          : { target_date };
      let { error: upErr } = await supabase.from('tasks').update(patch).eq('id', t.id);
      if (upErr && isBuddySchemaError(upErr) && action === 'reassign') {
        ({ error: upErr } = await supabase
          .from('tasks')
          .update({ assigned_to: assignee_id })
          .eq('id', t.id));
      }
      if (!upErr) updated += 1;
    }

    await setCoverNeeded(id, false);
    const note =
      action === 'reassign'
        ? `${updated} leave-window task(s) reassigned by ${req.user.full_name}`
        : `${updated} leave-window task(s) rescheduled to ${String(target_date).slice(0, 10)} by ${req.user.full_name}`;
    await notifyHeadAndChirag(leave.user_id, note, leave.from_date, leave.to_date);

    res.json({ ok: true, updated, action });
  } catch (err) {
    console.error('Resolve cover error:', err.message);
    res.status(500).json({ error: err.message || 'Could not resolve leave cover' });
  }
});

// ----------------------------- HR: site + MDO + office leave status -----------------------------
router.get('/hr-status', requireAdminOrHr, async (req, res) => {
  try {
    const officeQuery = await supabase
      .from('leaves')
      .select(
        `id, user_id, from_date, to_date, is_half_day, half_day_period, reason, status, buddy_status, created_at,
         user:users!leaves_user_id_fkey ( id, full_name, username, department )`
      )
      .order('created_at', { ascending: false })
      .limit(500);

    let officeRows = officeQuery.data || [];
    if (officeQuery.error) {
      // Fallback without buddy_status / nested dept
      const basic = await selectLeaves((q) =>
        q.order('created_at', { ascending: false }).limit(500)
      );
      officeRows = (basic || []).map((r) => ({
        ...r,
        user_id: r.user_id || r.user?.id,
      }));
    }

    const [siteRes, usersRes] = await Promise.all([
      supabase
        .from('site_leaves')
        .select(
          'id, user_name, name, leave_type, from_date, to_date, is_half_day, half_day_period, reason, site_name, status, level_approved, head_approved, level_approver_name, head_approver_name, rejection_reason, created_at'
        )
        .order('created_at', { ascending: false })
        .limit(500),
      supabase
        .from('users')
        .select('id, full_name, username, department')
        .limit(3000),
    ]);

    if (siteRes.error) throw siteRes.error;
    if (usersRes.error) throw usersRes.error;

    const usersById = new Map((usersRes.data || []).map((u) => [u.id, u]));
    const isMdoDept = (dept) => {
      const d = String(dept || '').toLowerCase();
      return d.includes('mdo');
    };

    const office = [];
    const mdo = [];
    for (const row of officeRows || []) {
      const u = usersById.get(row.user_id) || row.user || null;
      const dept = u?.department || row.user?.department || '';
      const item = {
        id: row.id,
        channel: isMdoDept(dept) ? 'mdo' : 'office',
        employee_name: u?.full_name || row.user?.full_name || '—',
        username: u?.username || row.user?.username || '',
        department: dept || '',
        from_date: row.from_date,
        to_date: row.to_date,
        is_half_day: !!row.is_half_day,
        half_day_period: row.half_day_period || null,
        reason: row.reason || '',
        status: row.status || 'Pending',
        buddy_status: row.buddy_status || null,
        site_name: null,
        leave_type: null,
        created_at: row.created_at,
        can_decide: String(row.status || '').toLowerCase() === 'pending',
      };
      if (item.channel === 'mdo') mdo.push(item);
      else office.push(item);
    }

    const site = (siteRes.data || []).map((row) => {
      const level =
        row.level_approved === true
          ? 'Approved'
          : row.level_approved === false
            ? 'Rejected'
            : 'Pending';
      const head =
        row.head_approved === true
          ? 'Approved'
          : row.head_approved === false
            ? 'Rejected'
            : row.head_approver_name
              ? 'Pending'
              : '—';
      return {
        id: row.id,
        channel: 'site',
        employee_name: row.name || row.user_name || '—',
        username: row.user_name || '',
        department: 'Site',
        from_date: row.from_date,
        to_date: row.to_date,
        is_half_day: !!row.is_half_day,
        half_day_period: row.half_day_period || null,
        reason: row.reason || '',
        status: row.status || 'Pending',
        buddy_status: null,
        site_name: row.site_name || '',
        leave_type: row.leave_type || null,
        level_status: level,
        head_status: head,
        level_approver: row.level_approver_name || null,
        head_approver: row.head_approver_name || null,
        rejection_reason: row.rejection_reason || null,
        created_at: row.created_at,
        can_decide: false,
      };
    });

    res.json({
      site,
      mdo,
      office,
      counts: {
        site: site.length,
        mdo: mdo.length,
        office: office.length,
        site_pending: site.filter((r) => String(r.status).toLowerCase() === 'pending').length,
        mdo_pending: mdo.filter((r) => String(r.status).toLowerCase() === 'pending').length,
        office_pending: office.filter((r) => String(r.status).toLowerCase() === 'pending').length,
      },
    });
  } catch (err) {
    console.error('HR leave status error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load leave status' });
  }
});

// ----------------------------- all leave requests (admin) -----------------------------
router.get('/all', requireAdminOrHr, async (req, res) => {
  try {
    const data = await selectLeaves((q) => {
      let filtered = q;
      if (req.query.status) filtered = filtered.eq('status', req.query.status);
      return filtered.order('created_at', { ascending: false });
    });
    res.json(data);
  } catch (err) {
    console.error('List all leaves error:', err.message);
    res.status(500).json({ error: 'Could not load leave requests' });
  }
});

// ----------------------------- approve (admin) -----------------------------
router.patch('/:id/approve', requireAdminOrHr, async (req, res) => {
  try {
    const { id } = req.params;

    const { data: existing, error: fetchErr } = await supabase
      .from('leaves')
      .select('id, status, user_id, buddy_id, buddy_status, from_date, to_date, is_half_day, half_day_period')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) {
      if (isBuddySchemaError(fetchErr)) {
        // Approve without buddy checks if schema not ready
        const { data: basic, error: bErr } = await supabase
          .from('leaves')
          .select('id, status, user_id, from_date, to_date, is_half_day, half_day_period')
          .eq('id', id)
          .maybeSingle();
        if (bErr) throw bErr;
        if (!basic) return res.status(404).json({ error: 'Leave request not found' });
        if (basic.status !== 'Pending') {
          return res.status(400).json({ error: 'This request has already been decided' });
        }
        await revertPrematureBuddyTransfers(basic);
        const approvedAt = new Date().toISOString();
        const { data, error } = await supabase
          .from('leaves')
          .update({
            status: 'Approved',
            decided_by: req.user.id,
            decided_at: approvedAt,
            decision_note: null,
          })
          .eq('id', id)
          .select(LEAVE_SELECT_BASIC)
          .single();
        if (error) throw error;
        let verificationTimers = { paused: 0, errors: [] };
        try {
          verificationTimers = await pauseVerifierTimersForLeave(basic, req.user.id);
        } catch (pauseErr) {
          verificationTimers.errors.push({ error: pauseErr.message || 'Could not pause verification timers' });
        }
        let leaveTaskActions = { applied: 0, transferred: 0, scheduled: 0, errors: [] };
        try {
          leaveTaskActions = await applyApprovedLeaveTaskActions(
            { ...basic, status: 'Approved', decided_at: approvedAt },
            req.user.id,
            new Date(approvedAt),
          );
        } catch (holdErr) {
          leaveTaskActions.errors.push({
            error: holdErr.message || 'Could not schedule leave task actions',
          });
        }
        if (verificationTimers.errors.length) {
          console.error('Leave approved but verification timers were not all paused:', verificationTimers.errors);
        }
        return res.json({
          ...withBuddyDefaults([data])[0],
          tasks_transferred: leaveTaskActions.transferred,
          verification_timers_paused: verificationTimers.paused,
          verification_timer_errors: verificationTimers.errors,
          leave_task_actions_scheduled: leaveTaskActions.scheduled,
          leave_task_action_errors: leaveTaskActions.errors,
        });
      }
      throw fetchErr;
    }
    if (!existing) return res.status(404).json({ error: 'Leave request not found' });
    if (existing.status !== 'Pending') {
      return res.status(400).json({ error: 'This request has already been decided' });
    }
    await revertPrematureBuddyTransfers(existing);
    const approvedAt = new Date().toISOString();
    // Head/admin may approve even if buddy has not answered yet. Task plans
    // remain queued until the leave window starts, and buddy moves require acceptance.

    const coverNeeded = !!(existing.buddy_id && existing.buddy_status === 'Declined');
    const updatePayload = {
        status: 'Approved',
        decided_by: req.user.id,
        decided_at: approvedAt,
      decision_note: null,
    };
    // Prefer writing cover flags when column exists
    if (coverNeeded) {
      updatePayload.cover_needed = true;
      updatePayload.cover_resolved_at = null;
    } else if (existing.buddy_status === 'Accepted') {
      updatePayload.cover_needed = false;
    }

    let { data, error } = await supabase
      .from('leaves')
      .update(updatePayload)
      .eq('id', id)
      .select(LEAVE_SELECT)
      .single();

    if (error && isBuddySchemaError(error) && (coverNeeded || existing.buddy_status === 'Accepted')) {
      // cover_* columns may be missing — approve without them
      ({ data, error } = await supabase
        .from('leaves')
        .update({
          status: 'Approved',
          decided_by: req.user.id,
          decided_at: approvedAt,
          decision_note: null,
        })
        .eq('id', id)
        .select(LEAVE_SELECT_BASIC)
        .single());
      if (!error) data = withBuddyDefaults([data])[0];
    }

    if (error) throw error;

    let verificationTimers = { paused: 0, errors: [] };
    try {
      verificationTimers = await pauseVerifierTimersForLeave(existing, req.user.id);
    } catch (pauseErr) {
      verificationTimers.errors.push({ error: pauseErr.message || 'Could not pause verification timers' });
    }
    if (verificationTimers.errors.length) {
      console.error('Leave approved but verification timers were not all paused:', verificationTimers.errors);
    }

    let leaveTaskActions = { applied: 0, transferred: 0, scheduled: 0, errors: [] };
    try {
      leaveTaskActions = await applyApprovedLeaveTaskActions(
        { ...existing, status: 'Approved', decided_at: approvedAt },
        req.user.id,
        new Date(approvedAt),
      );
    } catch (holdErr) {
      leaveTaskActions.errors.push({
        error: holdErr.message || 'Could not schedule leave task actions',
      });
    }

    const transferred = leaveTaskActions.transferred;
    if (existing.buddy_status === 'Accepted') {
      if (transferred > 0) {
        const { data: buddy } = await supabase
          .from('users')
          .select('full_name')
          .eq('id', existing.buddy_id)
          .maybeSingle();
        await notifyHeadAndChirag(
          existing.user_id,
          `${transferred} task(s) transferred to buddy ${buddy?.full_name || 'cover'} for leave dates`,
          existing.from_date,
          existing.to_date
        );
      }
    } else if (coverNeeded) {
      await setCoverNeeded(id, true);
      const openTasks = await fetchLeaveWindowTasks(existing);
      await notifyHeadAndChirag(
        existing.user_id,
        `Leave approved but buddy declined. ${openTasks.length} open task(s) need reschedule or reassign in TaskFlow.`,
        existing.from_date,
        existing.to_date
      );
    }

    res.json({
      ...data,
      tasks_transferred: transferred,
      cover_needed: coverNeeded,
      verification_timers_paused: verificationTimers.paused,
      verification_timer_errors: verificationTimers.errors,
      leave_task_actions_scheduled: leaveTaskActions.scheduled,
      leave_task_action_errors: leaveTaskActions.errors,
    });
  } catch (err) {
    console.error('Approve leave error:', err.message);
    res.status(500).json({ error: err.message || 'Could not approve leave request' });
  }
});

// ----------------------------- reject (admin) -----------------------------
router.patch('/:id/reject', requireAdminOrHr, async (req, res) => {
  try {
    const { id } = req.params;
    const { reason } = req.body || {};

    const { data: existing, error: fetchErr } = await supabase
      .from('leaves')
      .select('id, status, user_id, buddy_id, buddy_status')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!existing) return res.status(404).json({ error: 'Leave request not found' });
    if (existing.status !== 'Pending') {
      return res.status(400).json({ error: 'This request has already been decided' });
    }

    let { data, error } = await supabase
      .from('leaves')
      .update({
        status: 'Rejected',
        decided_by: req.user.id,
        decided_at: new Date().toISOString(),
        decision_note: reason && reason.trim() ? reason.trim() : null,
        cover_needed: false,
        cover_resolved_at: new Date().toISOString(),
      })
      .eq('id', id)
      .select(LEAVE_SELECT)
      .single();

    if (error && isBuddySchemaError(error)) {
      const retry = await supabase
        .from('leaves')
        .update({
          status: 'Rejected',
          decided_by: req.user.id,
          decided_at: new Date().toISOString(),
          decision_note: reason && reason.trim() ? reason.trim() : null,
        })
        .eq('id', id)
        .select(LEAVE_SELECT_BASIC)
        .single();
      if (retry.error) throw retry.error;
      data = withBuddyDefaults([retry.data])[0];
      error = null;
    }
    if (error) throw error;

    // Rejected leave: never keep tasks on buddy — revert any earlier transfer
    let reverted = 0;
    try {
      const rev = await revertTasksFromBuddy(existing);
      reverted = rev.reverted || 0;
    } catch (revErr) {
      console.warn('Leave reject revert tasks skip:', revErr.message);
    }

    res.json({ ...data, tasks_reverted: reverted });
  } catch (err) {
    console.error('Reject leave error:', err.message);
    res.status(500).json({ error: err.message || 'Could not reject leave request' });
  }
});

// ----------------------------- cancel a leave request -----------------------------
router.delete('/:id', async (req, res) => {
  try {
    const { id } = req.params;

    const { data: existing, error: fetchErr } = await supabase
      .from('leaves')
      .select('id, user_id, buddy_id, status, from_date, to_date, is_half_day, half_day_period')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!existing) return res.status(404).json({ error: 'Leave request not found' });

    const isOwn = existing.user_id === req.user.id;
    if (!isOwn && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You can only cancel your own leave requests' });
    }
    if (!['Pending', 'Approved'].includes(existing.status)) {
      return res.status(400).json({ error: 'Only pending or approved requests can be cancelled' });
    }
    if (approvedLeaveTaskWindowHasStarted(existing)) {
      return res.status(400).json({ error: 'Approved leave cannot be cancelled after its leave window starts' });
    }

    await revertTasksFromBuddy(existing);
    await cancelScheduledLeaveTaskActions(existing);

    let verificationTimers = { resumed: 0, errors: [] };
    try {
      verificationTimers = await cancelVerifierTimersForLeave(existing, req.user.id);
    } catch (resumeErr) {
      verificationTimers.errors.push({ error: resumeErr.message || 'Could not resume verification timers' });
    }
    if (verificationTimers.errors.length) {
      console.error('Leave cancelled but verification timers were not all resumed:', verificationTimers.errors);
    }

    const { error } = await supabase.from('leaves').delete().eq('id', id);
    if (error) throw error;
    res.json({
      ok: true,
      verification_timers_resumed: verificationTimers.resumed,
      verification_timer_errors: verificationTimers.errors,
    });
  } catch (err) {
    console.error('Cancel leave error:', err.message);
    res.status(500).json({ error: err.message || 'Could not cancel leave request' });
  }
});

router.delete('/site/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const { data: existing, error: fetchErr } = await supabase
      .from('site_leaves')
      .select('id, user_name, status, level_approved, head_approved, from_date, to_date, is_half_day, half_day_period')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!existing) return res.status(404).json({ error: 'Leave request not found' });

    const ownUsername = [req.user.username, req.user.full_name, req.user.name]
      .filter(Boolean)
      .some((value) => String(value).toLowerCase() === String(existing.user_name || '').toLowerCase());
    if (!ownUsername && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'You can only cancel your own leave requests' });
    }

    const status = String(existing.status || '').toLowerCase();
    const approved = status === 'approved' || (
      existing.level_approved === true && existing.head_approved === true
    );
    if (!approved && status !== 'pending') {
      return res.status(400).json({ error: 'Only pending or approved requests can be cancelled' });
    }
    if (approved && approvedLeaveTaskWindowHasStarted({ ...existing, status: 'Approved' })) {
      return res.status(400).json({ error: 'Approved leave cannot be cancelled after its leave window starts' });
    }

    const { error } = await supabase.from('site_leaves').delete().eq('id', id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('Cancel site leave error:', err.message);
    res.status(500).json({ error: err.message || 'Could not cancel site leave request' });
  }
});

module.exports = router;
