const express = require('express');
const multer = require('multer');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const {
  getRecurringCompletionTimingFields,
  normalizeCompletionDurationMinutes,
} = require('../lib/recurringCompletion');
const {
  getAfterNMonthsInterval,
  getAfterNMonthsOccurrences,
  getMonthlyOccurrencesInRange,
  getProjectStartWindowOccurrence,
  getDayInterval,
  getWeeklyOccurrencesInRange,
  isDayIntervalOccurrence,
  parseWeeklyDayFrequency,
  parseMonthlyDayRange,
} = require('../lib/recurringSchedule');

const router = express.Router();
router.use(requireAuth);

const BUCKET = 'task-files';
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 5 * 1024 * 1024 },
});

async function uploadRecurringPhoto(file) {
  if (!file) return null;
  const safeName = String(file.originalname || 'photo.jpg').replace(/[^a-zA-Z0-9_.-]/g, '_');
  const path = `recurring-photos/${Date.now()}_${safeName}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file.buffer, {
    contentType: file.mimetype || 'image/jpeg',
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return data.publicUrl;
}

function parseCheckpointIds(body) {
  if (!body) return [];
  let raw = body.checkpoint_ids;
  if (raw == null) return [];
  if (typeof raw === 'string') {
    try {
      raw = JSON.parse(raw);
    } catch (_) {
      raw = raw.split(',').map((s) => s.trim()).filter(Boolean);
    }
  }
  if (!Array.isArray(raw)) return [];
  return raw.map(String);
}

// ─── helpers ────────────────────────────────────────────────────────────────

const RT_SELECT = `
  id, project_id, description, priority, frequency, frequency_days, completion_duration_minutes,
  start_date, end_date, is_active, created_at, department_id,
  department:departments ( id, name ),
  project:projects ( id, name ),
  task_type:task_types ( id, name ),
  assigned_to_user:users!recurring_tasks_assigned_to_fkey ( id, full_name ),
  assigned_by_user:users!recurring_tasks_assigned_by_fkey ( id, full_name ),
  checkpoints:recurring_task_checkpoints ( id, label, sort_order )
`;

// How far back we're willing to dig up missed days. An employee who hasn't
// opened the app in ages shouldn't suddenly get a 400-row backlog — 30 days
// is plenty to catch a genuinely missed day or two without going overboard.
const BACKFILL_DAYS = 30;

function isInstanceClosed(status) {
  return status === 'Completed' || status === 'NotApplicable';
}

function isDeliverableRecurringTask(task) {
  return String(task?.task_type?.name || '').trim().toLowerCase() === 'deliverable';
}

function getCompletionTimingPatch(task, instance, completedAt) {
  if (isDeliverableRecurringTask(task)) return {};
  if (!completedAt) {
    return {
      started_at: null,
      duration_minutes: null,
      work_due_at: null,
    };
  }
  return {
    started_at: null,
    duration_minutes: null,
    work_due_at: null,
    ...getRecurringCompletionTimingFields(task, instance, completedAt),
  };
}

function isRecurringTimingSchemaError(err) {
  return /completion_duration_minutes|started_at|duration_minutes|work_due_at/i.test(err?.message || '');
}

function sendRecurringTimingSchemaError(res) {
  return res.status(503).json({
    error: 'Recurring completion timing needs a Supabase migration. Run backend/sql/add_recurring_task_instance_work_timer.sql, then retry.',
  });
}

const MDO_OFFICE_DEPT_ID = '3dce1637-bbec-4081-9b7d-01e2e890e2ae';

function ymdParts(date) {
  if (date instanceof Date && !Number.isNaN(date.getTime())) {
    // Prefer calendar Y-M-D from ISO when the Date was built from a date-only
    // string (UTC midnight); otherwise use local Y-M-D.
    const iso = date.toISOString().slice(0, 10);
    const [iy, im, id] = iso.split('-').map(Number);
    const localY = date.getFullYear();
    const localM = date.getMonth() + 1;
    const localD = date.getDate();
    // If UTC and local calendar days differ, trust local (server TZ); for
    // date-only UTC midnights they match on UTC hosts (Vercel).
    if (date.getUTCHours() === 0 && date.getUTCMinutes() === 0 && date.getUTCSeconds() === 0) {
      return { y: iy, m: im, d: id };
    }
    return { y: localY, m: localM, d: localD };
  }
  const [y, m, d] = String(date).slice(0, 10).split('-').map(Number);
  return { y, m, d };
}

function localYmd(date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/** Weekday of a calendar date (0=Sun … 6=Sat), timezone-safe. */
function calendarWeekday(date) {
  const { y, m, d } = ymdParts(date);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function isMdoOfficeDept(task) {
  if (task?.department_id === MDO_OFFICE_DEPT_ID || task?.department?.id === MDO_OFFICE_DEPT_ID) {
    return true;
  }
  const name = String(
    task?.department?.name ||
      task?.departments?.name ||
      task?.assignee_department ||
      ''
  )
    .toLowerCase()
    .trim();
  return name === 'mdo office' || name === 'mdo';
}

/** Daily MDO tasks never fire on Sunday — belt-and-suspenders. */
function shouldFireOn(task, date) {
  const start = new Date(task.start_date);
  const end = task.end_date ? new Date(task.end_date) : null;
  const d = new Date(date.toISOString().slice(0, 10));

  if (d < start) return false;
  if (end && d > end) return false;

  const dow = calendarWeekday(date);
  // MDO OFFICE: Mon–Sat only (no Sunday instances).
  if (isMdoOfficeDept(task) && dow === 0) return false;
  // Extra safety: any Daily task under MDO dept id string match
  if (dow === 0 && String(task?.department_id || '') === MDO_OFFICE_DEPT_ID) return false;

  const freq = task.frequency;
  if (freq === 'Daily') return true;
  if (freq === 'Weekly') {
    if (parseWeeklyDayFrequency(task.frequency_days)) {
      return getWeeklyOccurrencesInRange(task, date, date).length > 0;
    }
    if (getDayInterval(task.frequency_days)) return isDayIntervalOccurrence(task, date);
    const days = (task.frequency_days || '').split(',').map(Number);
    return days.includes(dow);
  }
  if (freq === 'Monthly') {
    return false;
  }
  if (freq === 'Yearly') {
    const parts = ymdParts(date);
    return parts.d === start.getDate() && parts.m - 1 === start.getMonth();
  }
  return false;
}

// Is today a valid fire date for this task? (kept as a thin wrapper — some
// call sites just want today's answer)
function shouldFireToday(task, today) {
  return shouldFireOn(task, today);
}

function isSundayYmd(ymdStr) {
  const [y, m, d] = String(ymdStr).slice(0, 10).split('-').map(Number);
  if (!y || !m || !d) return false;
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay() === 0;
}

// Monthly windows create one deadline instance once their first day arrives.
function getFireDates(task, today) {
  const todayStr = localYmd(today);
  const todayOnly = new Date(`${todayStr}T00:00:00.000Z`);
  let cursor = new Date(todayOnly);
  cursor.setDate(cursor.getDate() - BACKFILL_DAYS);

  if (task.frequency === 'After every N months') {
    const interval = getAfterNMonthsInterval(task.frequency_days);
    if (!interval) throw new Error(`Recurring task ${task.id} needs a valid month interval`);
    return getAfterNMonthsOccurrences(
      task,
      cursor.toISOString().slice(0, 10),
      todayStr
    ).map((date) => new Date(`${date}T00:00:00.000Z`));
  }

  if (task.frequency === 'Monthly') {
    const monthlyCursor = new Date(`${todayStr}T00:00:00.000Z`);
    monthlyCursor.setUTCDate(monthlyCursor.getUTCDate() - BACKFILL_DAYS);
    const monthEnd = new Date(Date.UTC(todayOnly.getUTCFullYear(), todayOnly.getUTCMonth() + 1, 0))
      .toISOString()
      .slice(0, 10);
    return getMonthlyOccurrencesInRange(
      task,
      monthlyCursor.toISOString().slice(0, 10),
      monthEnd,
      todayStr
    ).map(({ due_date }) => new Date(`${due_date}T00:00:00.000Z`));
  }

  if (task.frequency === 'Within 1.5 month of project start') {
    const occurrence = getProjectStartWindowOccurrence(task);
    if (!occurrence || todayStr < occurrence.available_from) return [];
    return [new Date(`${occurrence.due_date}T00:00:00.000Z`)];
  }

  if (task.frequency === 'Weekly' && parseWeeklyDayFrequency(task.frequency_days)) {
    return getWeeklyOccurrencesInRange(task, cursor, todayOnly)
      .map((date) => new Date(`${date}T00:00:00.000Z`));
  }

  const dates = [];
  const start = new Date(task.start_date);
  if (cursor < start) cursor = new Date(start);

  while (cursor <= todayOnly) {
    if (shouldFireOn(task, cursor)) dates.push(new Date(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

async function reconcileMonthlyInstances(recurringTaskId, task, dueDateStrs) {
  const occurrences = getMonthlyOccurrencesInRange(
    task,
    dueDateStrs[0],
    dueDateStrs[dueDateStrs.length - 1],
    dueDateStrs[dueDateStrs.length - 1]
  ).filter((occurrence) => dueDateStrs.includes(occurrence.due_date));
  if (!occurrences.length) return;

  const windowStart = occurrences[0].window_start;
  const windowEnd = occurrences[occurrences.length - 1].window_end;
  const { data: existing, error } = await supabase
    .from('recurring_task_instances')
    .select('id, due_date, status, completed_at')
    .eq('recurring_task_id', recurringTaskId)
    .gte('due_date', windowStart)
    .lte('due_date', windowEnd);
  if (error) throw error;

  for (const occurrence of occurrences) {
    const periodRows = (existing || []).filter(
      (row) => row.due_date >= occurrence.window_start && row.due_date <= occurrence.window_end
    );
    const canonical = periodRows.find((row) => row.due_date === occurrence.due_date);
    const closedRows = periodRows.filter((row) => isInstanceClosed(row.status));
    const completed = closedRows.find((row) => row.status === 'Completed') || closedRows[0];
    const rowToUpdate = canonical || completed || periodRows[0];
    if (!rowToUpdate) continue;

    const updates = {};
    if (rowToUpdate.due_date !== occurrence.due_date) updates.due_date = occurrence.due_date;
    if (completed && (!canonical || !isInstanceClosed(canonical.status) ||
        (completed.status === 'Completed' && canonical.status !== 'Completed'))) {
      updates.status = completed.status;
      updates.completed_at = completed.completed_at || new Date().toISOString();
    }
    if (!Object.keys(updates).length) continue;

    const { error: updateError } = await supabase
      .from('recurring_task_instances')
      .update(updates)
      .eq('id', rowToUpdate.id);
    if (updateError) throw updateError;
  }
}

// Fetches existing instances for a batch of due dates in one query, then
// creates whichever ones are still missing (e.g. a day the employee never
// opened the app on so no instance was ever created for it). Returns them
// all, in the same oldest→newest order as dueDates.
async function getOrCreateInstances(recurringTaskId, dueDates, task = null) {
  if (!dueDates.length) return [];
  const skipSunday = task ? isMdoOfficeDept(task) : false;
  const dueDateStrs = dueDates
    .map(d => d.toISOString().slice(0, 10))
    .filter(d => !(skipSunday && isSundayYmd(d)));
  if (!dueDateStrs.length) return [];
  if (task?.frequency === 'Monthly') {
    await reconcileMonthlyInstances(recurringTaskId, task, dueDateStrs);
  }

  // Hard cleanup: never keep MDO Sunday instances around (even if not in fireDates).
  if (skipSunday) {
    const windowStart = dueDates.length
      ? dueDates.map((d) => d.toISOString().slice(0, 10)).sort()[0]
      : null;
    let q = supabase
      .from('recurring_task_instances')
      .select('id, due_date')
      .eq('recurring_task_id', recurringTaskId);
    if (windowStart) q = q.gte('due_date', windowStart);
    const { data: sunRows } = await q;
    const sunIds = (sunRows || []).filter((r) => isSundayYmd(r.due_date)).map((r) => r.id);
    if (sunIds.length) {
      await supabase.from('recurring_task_instances').delete().in('id', sunIds);
    }
  }

  const selectWithTimerAndPhoto = 'id, due_date, status, completed_at, photo_url, started_at, duration_minutes, work_due_at, recurring_task_checkpoint_completions ( checkpoint_id )';
  const selectWithTimer = 'id, due_date, status, completed_at, started_at, duration_minutes, work_due_at, recurring_task_checkpoint_completions ( checkpoint_id )';

  let { data: existing, error } = await supabase
    .from('recurring_task_instances')
    .select(selectWithTimerAndPhoto)
    .eq('recurring_task_id', recurringTaskId)
    .in('due_date', dueDateStrs);
  let instanceSelect = selectWithTimerAndPhoto;
  if (error && /photo_url|schema cache|column/i.test(error.message || '')) {
    instanceSelect = selectWithTimer;
    const retry = await supabase
      .from('recurring_task_instances')
      .select(selectWithTimer)
      .eq('recurring_task_id', recurringTaskId)
      .in('due_date', dueDateStrs);
    existing = retry.data;
    error = retry.error;
  }
  if (error && /started_at|duration_minutes|work_due_at/i.test(error.message || '')) {
    throw new Error('Recurring task timers need a Supabase migration. Run backend/sql/add_recurring_task_instance_work_timer.sql, then retry.');
  }
  if (error) throw error;

  const byDate = {};
  (existing || []).forEach(i => {
    if (skipSunday && isSundayYmd(i.due_date)) return;
    byDate[i.due_date] = i;
  });

  const missing = dueDateStrs.filter(d => !byDate[d]);
  if (missing.length) {
    const rows = missing.map(due_date => ({ recurring_task_id: recurringTaskId, due_date, status: 'Pending' }));
    const { data: created, error: createErr } = await supabase
      .from('recurring_task_instances')
      .insert(rows)
      .select(instanceSelect);
    if (createErr) throw createErr;
    (created || []).forEach(i => { byDate[i.due_date] = i; });
  }

  return dueDateStrs.map(d => byDate[d]).filter(Boolean);
}

// ─── Admin: get saved checkpoint template for a task type ─────────────────
// GET /recurring-tasks/checkpoint-templates/:taskTypeId
// Returns the most recently saved set of checkpoint labels for that task
// type, so the create/edit modal can pre-fill them when the type is picked.
router.get('/checkpoint-templates/:taskTypeId', requireAdmin, async (req, res) => {
  try {
    const { taskTypeId } = req.params;
    const { data, error } = await supabase
      .from('task_type_checkpoint_templates')
      .select('id, label, sort_order')
      .eq('task_type_id', taskTypeId)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    console.error('Get checkpoint template error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load checkpoint template' });
  }
});

// ─── Admin: create recurring task ──────────────────────────────────────────
router.post('/', requireAdmin, async (req, res) => {
  try {
    const {
      department_id, project_id, task_type_id,
      assigned_to, description, priority,
      frequency, frequency_days, start_date, end_date,
      completion_duration_minutes, checkpoints = []
    } = req.body || {};

    if (!assigned_to || !description || !frequency || !start_date) {
      return res.status(400).json({ error: 'Please fill in all required fields' });
    }
    if (frequency === 'Weekly' && (!frequency_days || frequency_days.length === 0)) {
      return res.status(400).json({ error: 'Please select at least one day for weekly tasks' });
    }
    let completionDurationMinutes;
    try {
      completionDurationMinutes = normalizeCompletionDurationMinutes(completion_duration_minutes);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    let storedFrequencyDays = null;
    if (frequency === 'Weekly') {
      storedFrequencyDays = Array.isArray(frequency_days)
        ? frequency_days.join(',')
        : frequency_days;
      if (typeof storedFrequencyDays === 'string' && storedFrequencyDays.startsWith('every:')) {
        const interval = getDayInterval(storedFrequencyDays);
        if (!interval) {
          return res.status(400).json({ error: 'Please enter a valid repeat interval of at least one day' });
        }
      }
    }
    if (frequency === 'Monthly') {
      let raw = '';
      if (Array.isArray(frequency_days) && frequency_days.length >= 2) {
        raw = `${frequency_days[0]}-${frequency_days[1]}`;
      } else if (Array.isArray(frequency_days) && frequency_days.length === 1) {
        raw = String(frequency_days[0]);
      } else {
        raw = String(frequency_days || '');
      }
      const { from, to } = parseMonthlyDayRange(raw, new Date(start_date));
      if (!Number.isFinite(from) || from < 1 || from > 31 || !Number.isFinite(to) || to < 1 || to > 31) {
        return res.status(400).json({ error: 'Please select a valid monthly duration (from/to days 1–31)' });
      }
      storedFrequencyDays = from === to ? String(from) : `${from}-${to}`;
    }

    const { data: rt, error } = await supabase
      .from('recurring_tasks')
      .insert({
        department_id: department_id || null,
        project_id: project_id || null,
        task_type_id: task_type_id || null,
        assigned_to,
        assigned_by: req.user.id,
        description,
        priority: priority || 'Medium',
        frequency,
        frequency_days: storedFrequencyDays,
        completion_duration_minutes: completionDurationMinutes,
        start_date,
        end_date: end_date || null,
        is_active: true
      })
      .select('id')
      .single();

    if (error) throw error;

    // Insert checkpoints
    if (checkpoints.length > 0) {
      const cpRows = checkpoints
        .map((label, i) => ({
          recurring_task_id: rt.id,
          label: typeof label === 'string' ? label.trim() : '',
          sort_order: i
        }))
        .filter(r => r.label);

      if (cpRows.length) {
        const { error: cpErr } = await supabase
          .from('recurring_task_checkpoints')
          .insert(cpRows);
        if (cpErr) throw cpErr;
      }
    }

    // Return full task
    const { data: full, error: fullErr } = await supabase
      .from('recurring_tasks')
      .select(RT_SELECT)
      .eq('id', rt.id)
      .single();
    if (fullErr) throw fullErr;

    res.status(201).json(full);
  } catch (err) {
    const detail = err.message || err.details || err.hint || JSON.stringify(err);
    console.error('Create recurring task error:', detail, err);
    if (isRecurringTimingSchemaError(err)) return sendRecurringTimingSchemaError(res);
    res.status(500).json({ error: detail || 'Could not create recurring task' });
  }
});

// ─── Admin: list all recurring tasks (with overdue status per task) ───────
router.get('/all', requireAdmin, async (req, res) => {
  try {
    const today = new Date();
    const todayStr = localYmd(today);
    const todayOnly = new Date(`${todayStr}T00:00:00.000Z`);

    const { data: tasks, error } = await supabase
      .from('recurring_tasks')
      .select(RT_SELECT)
      .order('created_at', { ascending: false });
    if (error) throw error;

    // For each task, figure out if the assigned employee has any pending
    // instance from before today (i.e. a missed day still not done) and,
    // if so, how many days overdue the oldest one is — so the admin can
    // see at a glance which recurring tasks have fallen behind.
    const result = [];
    for (const task of tasks) {
      let overdue_days = 0;
      let oldest_overdue_date = null;

      if (task.is_active) {
        const fireDates = getFireDates(task, today);
        const instances = await getOrCreateInstances(task.id, fireDates, task);
        const overdueInstances = instances.filter(
          i => !isInstanceClosed(i.status) && i.due_date < todayStr
        );
        if (overdueInstances.length) {
          // instances come back oldest → newest already
          oldest_overdue_date = overdueInstances[0].due_date;
          const diffMs = todayOnly - new Date(oldest_overdue_date);
          overdue_days = Math.round(diffMs / 86400000);
        }
      }

      result.push({
        ...task,
        is_overdue: overdue_days > 0,
        overdue_days,
        oldest_overdue_date
      });
    }

    res.json(result);
  } catch (err) {
    console.error('List recurring tasks error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load recurring tasks' });
  }
});

// ─── Employee: my recurring tasks (one row per pending due date — a missed
// day like the 6th keeps its own row instead of vanishing when the 7th's
// instance is created) ───────────────────────────────────────────────────
router.get('/my', async (req, res) => {
  try {
    const today = new Date();
    const todayStr = localYmd(today);

    const { data: tasks, error } = await supabase
      .from('recurring_tasks')
      .select(RT_SELECT)
      .eq('assigned_to', req.user.id)
      .eq('is_active', true);
    if (error) throw error;

    const result = [];
    for (const task of tasks) {
      const fireDates = getFireDates(task, today);
      const instances = await getOrCreateInstances(task.id, fireDates, task);

      for (const inst of instances) {
        // MDO OFFICE: never show Sunday rows (even if stale rows linger).
        if (isMdoOfficeDept(task) && isSundayYmd(inst.due_date)) continue;
        const completedToday = isInstanceClosed(inst.status) &&
          inst.completed_at &&
          localYmd(new Date(inst.completed_at)) === todayStr;
        // Keep a completion visible for the rest of the day it was submitted,
        // including instances whose scheduled due date has passed.
        // N/A only clears THIS due date — next weekly fire still appears.
        if (isInstanceClosed(inst.status) && inst.due_date !== todayStr && !completedToday) continue;
        const isOverdue = inst.due_date < todayStr;
        const overdueDays = isOverdue
          ? Math.round((new Date(`${todayStr}T00:00:00.000Z`) - new Date(`${inst.due_date}T00:00:00.000Z`)) / 86400000)
          : 0;

        result.push({
          ...task,
          due_date: inst.due_date,
          is_today: inst.due_date === todayStr,
          is_completed_today: !!completedToday,
          is_overdue: isOverdue,
          overdue_days: overdueDays,
          instance: inst,
          // kept for backward compatibility with older frontend code
          fires_today: inst.due_date === todayStr,
          today_instance: inst
        });
      }
    }

    // Oldest pending day first, so the backlog clears in order.
    result.sort((a, b) => a.due_date.localeCompare(b.due_date));

    res.json(result);
  } catch (err) {
    console.error('My recurring tasks error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load recurring tasks' });
  }
});

// ─── Admin/Employee: update recurring task (admin only: details; anyone: toggle checkpoint) ──

// Admin: edit recurring task
router.patch('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const allowed = [
      'department_id', 'project_id', 'task_type_id', 'assigned_to',
      'description', 'priority', 'frequency', 'frequency_days',
      'completion_duration_minutes', 'start_date', 'end_date', 'is_active'
    ];
    const updates = {};
    for (const f of allowed) {
      if (req.body[f] !== undefined) updates[f] = req.body[f];
    }
    if (updates.completion_duration_minutes !== undefined) {
      try {
        updates.completion_duration_minutes =
          normalizeCompletionDurationMinutes(updates.completion_duration_minutes);
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }
    }
    if (updates.frequency_days !== undefined) {
      if (Array.isArray(updates.frequency_days)) {
        const isMonthly =
          updates.frequency === 'Monthly' ||
          (!updates.frequency && req.body.frequency === 'Monthly');
        if (isMonthly && updates.frequency_days.length >= 2) {
          updates.frequency_days = `${updates.frequency_days[0]}-${updates.frequency_days[1]}`;
        } else {
          updates.frequency_days = updates.frequency_days.join(',');
        }
      }
    }
    // When switching away from Weekly/Monthly, clear day list unless provided
    if (updates.frequency && updates.frequency !== 'Weekly' && updates.frequency !== 'Monthly') {
      if (updates.frequency_days === undefined) updates.frequency_days = null;
    }
    const effectiveFreq = updates.frequency || req.body.frequency;
    if (effectiveFreq === 'Monthly' && updates.frequency_days !== undefined) {
      const startHint = updates.start_date || req.body.start_date || null;
      const { from, to } = parseMonthlyDayRange(
        updates.frequency_days,
        startHint ? new Date(startHint) : new Date()
      );
      if (!Number.isFinite(from) || from < 1 || from > 31 || !Number.isFinite(to) || to < 1 || to > 31) {
        return res.status(400).json({ error: 'Please select a valid monthly duration (from/to days 1–31)' });
      }
      updates.frequency_days = from === to ? String(from) : `${from}-${to}`;
    }

    const { data, error } = await supabase
      .from('recurring_tasks')
      .update(updates)
      .eq('id', id)
      .select(RT_SELECT)
      .single();
    if (error) throw error;

    // If checkpoints are provided, replace them
    if (req.body.checkpoints !== undefined) {
      await supabase.from('recurring_task_checkpoints').delete().eq('recurring_task_id', id);
      if (req.body.checkpoints.length > 0) {
        const cpRows = req.body.checkpoints.map((label, i) => ({
          recurring_task_id: id,
          label: typeof label === 'string' ? label.trim() : label.label?.trim(),
          sort_order: i
        })).filter(r => r.label);
        if (cpRows.length) {
          await supabase.from('recurring_task_checkpoints').insert(cpRows);
        }
      }
    }

    // Return updated full
    const { data: full } = await supabase
      .from('recurring_tasks').select(RT_SELECT).eq('id', id).single();
    res.json(full);
  } catch (err) {
    const detail = err.message || err.details || err.hint || JSON.stringify(err);
    console.error('Update recurring task error:', detail, err);
    if (isRecurringTimingSchemaError(err)) return sendRecurringTimingSchemaError(res);
    res.status(500).json({ error: detail || 'Could not update recurring task' });
  }
});

// Admin: stop future instances of a recurring task
router.post('/:id/stop', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const { data, error } = await supabase
      .from('recurring_tasks')
      .update({ is_active: false })
      .eq('id', id)
      .select(RT_SELECT)
      .single();
    if (error) throw error;
    res.json(data);
  } catch (err) {
    console.error('Stop recurring task error:', err.message);
    res.status(500).json({ error: err.message || 'Could not stop recurring task' });
  }
});

// Admin: continue a stopped recurring task starting from the next day
// (sets start_date to tomorrow so instances between stop and continue are never generated)
router.post('/:id/continue', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const today = new Date();
    const tomorrow = new Date(today.getFullYear(), today.getMonth(), today.getDate() + 1);
    const tomorrowStr = localYmd(tomorrow);

    const { data: existing, error: fetchErr } = await supabase
      .from('recurring_tasks')
      .select('id, end_date')
      .eq('id', id)
      .single();
    if (fetchErr) throw fetchErr;
    if (existing?.end_date && existing.end_date < tomorrowStr) {
      return res.status(400).json({
        error: 'End date is already in the past. Please update the end date to continue.',
      });
    }

    const { data, error } = await supabase
      .from('recurring_tasks')
      .update({ is_active: true, start_date: tomorrowStr })
      .eq('id', id)
      .select(RT_SELECT)
      .single();
    if (error) throw error;
    res.json(data);
  } catch (err) {
    console.error('Continue recurring task error:', err.message);
    res.status(500).json({ error: err.message || 'Could not continue recurring task' });
  }
});

// Admin: delete multiple recurring tasks
router.post('/bulk-delete', requireAdmin, async (req, res) => {
  const rawIds = req.body?.ids;
  if (!Array.isArray(rawIds) || rawIds.length === 0) {
    return res.status(400).json({ error: 'Select at least one recurring task to delete.' });
  }
  const ids = [...new Set(rawIds.map((id) => String(id || '').trim()))];
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  if (ids.some((id) => !uuidPattern.test(id))) {
    return res.status(400).json({ error: 'Every selected recurring task must have a valid ID.' });
  }

  const deletedIds = [];
  for (let offset = 0; offset < ids.length; offset += 100) {
    const batch = ids.slice(offset, offset + 100);
    try {
      const { data, error } = await supabase
        .from('recurring_tasks')
        .delete()
        .in('id', batch)
        .select('id');
      if (error) throw error;
      deletedIds.push(...(data || []).map((row) => row.id));
    } catch (err) {
      console.error('Bulk delete recurring tasks error:', err.message);
      return res.status(500).json({
        error: `Could not delete all selected recurring tasks. ${deletedIds.length} deleted before failure. ${err.message}`,
      });
    }
  }
  res.json({ ok: true, deleted_ids: deletedIds });
});

// Admin: delete recurring task
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const { error } = await supabase
      .from('recurring_tasks').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete recurring task error:', err.message);
    res.status(500).json({ error: err.message || 'Could not delete recurring task' });
  }
});

// ─── Employee: start a Deliverable instance timer ────────────────────────────
// POST /recurring-tasks/instances/:instanceId/start
router.post('/instances/:instanceId/start', async (req, res) => {
  try {
    const { instanceId } = req.params;
    const durationMinutes = Number(req.body?.duration_minutes);
    if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0) {
      return res.status(400).json({ error: 'Enter a positive duration in hours or minutes' });
    }

    const { data: inst, error: instErr } = await supabase
      .from('recurring_task_instances')
      .select('id, status, recurring_task_id, due_date, started_at')
      .eq('id', instanceId)
      .single();
    if (instErr) throw instErr;
    if (isInstanceClosed(inst.status)) {
      return res.status(400).json({ error: 'This due date is already closed' });
    }
    if (inst.started_at) {
      return res.status(409).json({ error: 'This deliverable task has already started' });
    }

    const { data: task, error: taskErr } = await supabase
      .from('recurring_tasks')
      .select('assigned_to, task_type:task_types(name)')
      .eq('id', inst.recurring_task_id)
      .single();
    if (taskErr) throw taskErr;
    if (task.assigned_to !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not your task' });
    }
    if (!isDeliverableRecurringTask(task)) {
      return res.status(400).json({ error: 'Start timers are only available for Deliverable tasks' });
    }

    const startedAt = new Date();
    const dueAt = new Date(startedAt.getTime() + durationMinutes * 60000);
    if (Number.isNaN(dueAt.getTime())) {
      return res.status(400).json({ error: 'The selected duration is too large' });
    }
    const { data: updated, error: updateErr } = await supabase
      .from('recurring_task_instances')
      .update({
        started_at: startedAt.toISOString(),
        duration_minutes: durationMinutes,
        work_due_at: dueAt.toISOString(),
      })
      .eq('id', instanceId)
      .eq('status', 'Pending')
      .is('started_at', null)
      .select('id, status, started_at, duration_minutes, work_due_at')
      .maybeSingle();
    if (updateErr) throw updateErr;
    if (!updated) {
      return res.status(409).json({ error: 'This task has already started or is no longer pending' });
    }
    res.json(updated);
  } catch (err) {
    console.error('Start recurring deliverable error:', err.message);
    if (/started_at|duration_minutes|work_due_at/i.test(err.message || '')) {
      return res.status(503).json({
        error: 'Recurring task timers need a Supabase migration. Run backend/sql/add_recurring_task_instance_work_timer.sql, then retry.',
      });
    }
    res.status(500).json({ error: err.message || 'Could not start deliverable task' });
  }
});

// ─── Employee: mark an instance done directly (only for tasks with no checkpoints) ──
// POST /recurring-tasks/instances/:instanceId/complete
// multipart optional field: "photo"
router.post('/instances/:instanceId/complete', upload.single('photo'), async (req, res) => {
  try {
    const { instanceId } = req.params;

    const { data: inst, error: instErr } = await supabase
      .from('recurring_task_instances')
      .select('id, status, recurring_task_id, due_date, started_at')
      .eq('id', instanceId)
      .single();
    if (instErr) throw instErr;

    // Check ownership
    const { data: rt, error: rtErr } = await supabase
      .from('recurring_tasks')
      .select('assigned_to, completion_duration_minutes, task_type:task_types(name)')
      .eq('id', inst.recurring_task_id)
      .single();
    if (rtErr) throw rtErr;
    if (rt.assigned_to !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not your task' });
    }
    if (isDeliverableRecurringTask(rt) && !inst.started_at) {
      return res.status(400).json({ error: 'Start this deliverable task before marking it done' });
    }

    // Only allow direct completion when the task has no checkpoints —
    // tasks with checkpoints must be completed by ticking all of them
    // (see the /checkpoints/:checkpointId/toggle route above).
    const { data: checkpoints, error: cpErr } = await supabase
      .from('recurring_task_checkpoints')
      .select('id')
      .eq('recurring_task_id', inst.recurring_task_id);
    if (cpErr) throw cpErr;
    if (checkpoints.length > 0) {
      return res.status(400).json({ error: 'This task has checkpoints — tick them to complete it' });
    }

    const photo_url = await uploadRecurringPhoto(req.file);
    const completedAt = new Date().toISOString();
    const patch = {
      status: 'Completed',
      completed_at: completedAt,
      ...getCompletionTimingPatch(rt, inst, completedAt),
    };
    if (photo_url) patch.photo_url = photo_url;

    let { data: updated, error: updateErr } = await supabase
      .from('recurring_task_instances')
      .update(patch)
      .eq('id', instanceId)
      .select('id, status, completed_at, photo_url, started_at, duration_minutes, work_due_at, recurring_task_checkpoint_completions ( checkpoint_id )')
      .single();

    // Older DBs without photo_url column — still complete the instance.
    if (updateErr && /photo_url/i.test(updateErr.message || '')) {
      const patchWithoutPhoto = { ...patch };
      delete patchWithoutPhoto.photo_url;
      const retry = await supabase
        .from('recurring_task_instances')
        .update(patchWithoutPhoto)
        .eq('id', instanceId)
        .select('id, status, completed_at, started_at, duration_minutes, work_due_at, recurring_task_checkpoint_completions ( checkpoint_id )')
        .single();
      updated = retry.data;
      updateErr = retry.error;
      if (!updateErr && photo_url) {
        console.warn('recurring photo_url column missing — run backend/sql/add_recurring_instance_photo.sql');
      }
    }
    if (updateErr) throw updateErr;

    res.json(updated);
  } catch (err) {
    console.error('Complete instance error:', err.message);
    if (isRecurringTimingSchemaError(err)) return sendRecurringTimingSchemaError(res);
    res.status(500).json({ error: err.message || 'Could not mark task as done' });
  }
});

// ─── Employee: mark this due date Not Applicable (does NOT stop next week) ──
// POST /recurring-tasks/instances/:instanceId/not-applicable
router.post('/instances/:instanceId/not-applicable', async (req, res) => {
  try {
    const { instanceId } = req.params;

    const { data: inst, error: instErr } = await supabase
      .from('recurring_task_instances')
      .select('id, status, recurring_task_id, due_date')
      .eq('id', instanceId)
      .single();
    if (instErr) throw instErr;

    if (isInstanceClosed(inst.status)) {
      return res.status(400).json({ error: 'This day is already closed' });
    }

    const { data: rt, error: rtErr } = await supabase
      .from('recurring_tasks')
      .select('assigned_to')
      .eq('id', inst.recurring_task_id)
      .single();
    if (rtErr) throw rtErr;
    if (rt.assigned_to !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not your task' });
    }

    const { data: updated, error: updateErr } = await supabase
      .from('recurring_task_instances')
      .update({ status: 'NotApplicable', completed_at: new Date().toISOString() })
      .eq('id', instanceId)
      .select('id, status, completed_at, due_date')
      .single();
    if (updateErr) throw updateErr;

    res.json(updated);
  } catch (err) {
    console.error('Not applicable error:', err.message);
    res.status(500).json({ error: err.message || 'Could not mark as not applicable' });
  }
});

// ─── Employee: submit checked checkpoints for an instance, all at once ─────
// POST /recurring-tasks/instances/:instanceId/submit
// JSON or multipart: checkpoint_ids + optional photo
// Replaces the full completion set for this instance with exactly the ids
// sent, then recalculates status (Completed only if every checkpoint for
// the task is included).
router.post('/instances/:instanceId/submit', upload.single('photo'), async (req, res) => {
  try {
    const { instanceId } = req.params;
    const checkpoint_ids = parseCheckpointIds(req.body);

    const { data: inst, error: instErr } = await supabase
      .from('recurring_task_instances')
      .select('id, status, recurring_task_id, due_date, started_at')
      .eq('id', instanceId)
      .single();
    if (instErr) throw instErr;

    // Ownership check
    const { data: rt, error: rtErr } = await supabase
      .from('recurring_tasks')
      .select('assigned_to, completion_duration_minutes, task_type:task_types(name)')
      .eq('id', inst.recurring_task_id)
      .single();
    if (rtErr) throw rtErr;
    if (rt.assigned_to !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not your task' });
    }
    if (isDeliverableRecurringTask(rt) && !inst.started_at) {
      return res.status(400).json({ error: 'Start this deliverable task before submitting checkpoints' });
    }

    // All valid checkpoint ids for this task — used to ignore anything
    // bogus sent from the client and to know the full set for "all done".
    const { data: allCheckpoints, error: cpListErr } = await supabase
      .from('recurring_task_checkpoints')
      .select('id')
      .eq('recurring_task_id', inst.recurring_task_id);
    if (cpListErr) throw cpListErr;
    const validIds = new Set(allCheckpoints.map(c => c.id));
    const submittedIds = [...new Set((checkpoint_ids || []).filter(id => validIds.has(id)))];

    // Replace completion rows wholesale with whatever was submitted
    await supabase
      .from('recurring_task_checkpoint_completions')
      .delete()
      .eq('instance_id', instanceId);

    if (submittedIds.length) {
      const rows = submittedIds.map(checkpoint_id => ({ instance_id: instanceId, checkpoint_id }));
      const { error: insErr } = await supabase.from('recurring_task_checkpoint_completions').insert(rows);
      if (insErr) throw insErr;
    }

    const allDone = allCheckpoints.length > 0 && submittedIds.length === allCheckpoints.length;
    const newStatus = allDone ? 'Completed' : 'Pending';
    const photo_url = allDone ? await uploadRecurringPhoto(req.file) : null;
    const completedAt = allDone ? new Date().toISOString() : null;

    const patch = {
      status: newStatus,
      completed_at: completedAt,
      ...getCompletionTimingPatch(rt, inst, completedAt),
    };
    if (photo_url) patch.photo_url = photo_url;

    let { data: updated, error: updateErr } = await supabase
      .from('recurring_task_instances')
      .update(patch)
      .eq('id', instanceId)
      .select('id, status, completed_at, photo_url, started_at, duration_minutes, work_due_at, recurring_task_checkpoint_completions ( checkpoint_id )')
      .single();

    if (updateErr && /photo_url/i.test(updateErr.message || '')) {
      const patchWithoutPhoto = { ...patch };
      delete patchWithoutPhoto.photo_url;
      const retry = await supabase
        .from('recurring_task_instances')
        .update(patchWithoutPhoto)
        .eq('id', instanceId)
        .select('id, status, completed_at, started_at, duration_minutes, work_due_at, recurring_task_checkpoint_completions ( checkpoint_id )')
        .single();
      updated = retry.data;
      updateErr = retry.error;
      if (!updateErr && photo_url) {
        console.warn('recurring photo_url column missing — run backend/sql/add_recurring_instance_photo.sql');
      }
    }
    if (updateErr) throw updateErr;

    res.json(updated);
  } catch (err) {
    console.error('Submit checkpoints error:', err.message);
    if (isRecurringTimingSchemaError(err)) return sendRecurringTimingSchemaError(res);
    res.status(500).json({ error: err.message || 'Could not submit checkpoints' });
  }
});

// ─── Employee: toggle a checkpoint on today's instance ─────────────────────
// POST /recurring-tasks/instances/:instanceId/checkpoints/:checkpointId/toggle
router.post('/instances/:instanceId/checkpoints/:checkpointId/toggle', async (req, res) => {
  try {
    const { instanceId, checkpointId } = req.params;

    // Verify the instance belongs to this user's task
    const { data: inst, error: instErr } = await supabase
      .from('recurring_task_instances')
      .select('id, status, recurring_task_id, due_date, started_at, recurring_task_checkpoint_completions ( checkpoint_id )')
      .eq('id', instanceId)
      .single();
    if (instErr) throw instErr;

    // Check ownership
    const { data: rt, error: rtErr } = await supabase
      .from('recurring_tasks')
      .select('assigned_to, completion_duration_minutes, task_type:task_types(name)')
      .eq('id', inst.recurring_task_id)
      .single();
    if (rtErr) throw rtErr;
    if (rt.assigned_to !== req.user.id && req.user.role !== 'admin') {
      return res.status(403).json({ error: 'Not your task' });
    }
    if (isDeliverableRecurringTask(rt) && !inst.started_at) {
      return res.status(400).json({ error: 'Start this deliverable task before completing checkpoints' });
    }

    const completedIds = (inst.recurring_task_checkpoint_completions || []).map(c => c.checkpoint_id);
    const alreadyDone = completedIds.includes(checkpointId);

    if (alreadyDone) {
      // Uncheck
      await supabase.from('recurring_task_checkpoint_completions')
        .delete()
        .eq('instance_id', instanceId)
        .eq('checkpoint_id', checkpointId);
    } else {
      // Check
      await supabase.from('recurring_task_checkpoint_completions')
        .insert({ instance_id: instanceId, checkpoint_id: checkpointId });
    }

    // Now check if ALL checkpoints are done — if so, mark instance complete
    const { data: allCheckpoints } = await supabase
      .from('recurring_task_checkpoints')
      .select('id')
      .eq('recurring_task_id', inst.recurring_task_id);

    const { data: doneList } = await supabase
      .from('recurring_task_checkpoint_completions')
      .select('checkpoint_id')
      .eq('instance_id', instanceId);

    const allDone = allCheckpoints.length > 0 &&
      doneList.length === allCheckpoints.length;

    const newStatus = allDone ? 'Completed' : 'Pending';
    const completedAt = allDone ? new Date().toISOString() : null;
    const { data: updated, error: updateErr } = await supabase
      .from('recurring_task_instances')
      .update({
        status: newStatus,
        completed_at: completedAt,
        ...getCompletionTimingPatch(rt, inst, completedAt),
      })
      .eq('id', instanceId)
      .select('id, status, completed_at, started_at, duration_minutes, work_due_at, recurring_task_checkpoint_completions ( checkpoint_id )')
      .single();
    if (updateErr) throw updateErr;

    res.json(updated);
  } catch (err) {
    console.error('Toggle checkpoint error:', err.message);
    if (isRecurringTimingSchemaError(err)) return sendRecurringTimingSchemaError(res);
    res.status(500).json({ error: err.message || 'Could not toggle checkpoint' });
  }
});

module.exports = router;
