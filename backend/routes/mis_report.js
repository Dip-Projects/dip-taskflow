const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin, requireAdminOrMis } = require('../middleware/auth');
const { getBudgetPreparationCompletionDate } = require('../lib/budgetPreparationSchedule');
const {
  getAfterCompletionMonthInterval,
  getAfterCompletionOccurrences,
  getMonthlyOccurrencesInRange,
  getProjectStartWindowOccurrence,
  getDayInterval,
  getWeeklyOccurrencesInRange,
  isDayIntervalOccurrence,
  parseWeeklyDayFrequency,
} = require('../lib/recurringSchedule');

const router = express.Router();
router.use(requireAuth);
router.use(requireAdminOrMis);

function ymd(d) {
  const x = new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, '0');
  const day = String(x.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function parseYmd(s) {
  const [y, m, d] = String(s).slice(0, 10).split('-').map(Number);
  return new Date(y, m - 1, d);
}

function startOfWeekMonday(d) {
  const x = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  const day = x.getDay();
  const diff = day === 0 ? -6 : 1 - day;
  x.setDate(x.getDate() + diff);
  return x;
}

function fmtShort(d) {
  return d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
}

/**
 * Weeks for a calendar month. Week 1 may start in the previous month
 * (e.g. Aug 2026 Sat 1st → Week 1 = Mon 27 Jul – Sun 2 Aug).
 */
function weeksForMonth(year, month) {
  const first = new Date(year, month - 1, 1);
  const last = new Date(year, month, 0);
  let cursor = startOfWeekMonday(first);
  const weeks = [];
  while (cursor <= last) {
    const from = new Date(cursor);
    const to = new Date(cursor);
    to.setDate(to.getDate() + 6);
    if (to >= first && from <= last) {
      weeks.push({ from: ymd(from), to: ymd(to) });
    }
    cursor.setDate(cursor.getDate() + 7);
  }
  return weeks.map((w, i) => ({
    week: i + 1,
    from: w.from,
    to: w.to,
    label: `Week ${i + 1} (${fmtShort(parseYmd(w.from))} – ${fmtShort(parseYmd(w.to))})`,
    spans_prev_month: parseYmd(w.from).getMonth() !== month - 1,
    spans_next_month: parseYmd(w.to).getMonth() !== month - 1,
  }));
}

function emptyStats() {
  return {
    total: 0,
    done: 0,
    on_time: 0,
    delayed_done: 0,
    delayed_not_done: 0,
    pending: 0,
    na: 0,
    regular_total: 0,
    recurring_total: 0,
  };
}

function addStats(target, row) {
  Object.keys(row).forEach((k) => {
    target[k] = (target[k] || 0) + (row[k] || 0);
  });
}

function enrichStats(s) {
  const denom = Math.max(0, (s.total || 0) - (s.na || 0));
  const open = Math.max(0, denom - (s.done || 0));
  // 0 when all done; else % still open (e.g. 2/6 open → 33.33)
  const open_pct = denom ? Math.round((open / denom) * 10000) / 100 : 0;
  return {
    ...s,
    delayed: s.delayed_not_done || 0,
    on_time_pct: s.done ? Math.round((s.on_time / s.done) * 10000) / 100 : 0,
    // Kept for UI: "Completion %" column now shows open/incomplete % (0 = all done)
    completion_pct: open_pct,
    open_pct,
    open,
  };
}

function classifyRegular(task, asOfYmd) {
  const due = task.target_date ? String(task.target_date).slice(0, 10) : null;
  const doneAt = task.verified_at || task.sent_for_verification_at || null;
  const doneDay = doneAt ? String(doneAt).slice(0, 10) : null;
  const isDone =
    task.status === 'Completed' ||
    task.verification_status === 'Verified' ||
    !!task.verified_at;

  const s = emptyStats();
  s.total = 1;
  s.regular_total = 1;

  if (isDone) {
    s.done = 1;
    if (due && doneDay && doneDay <= due) s.on_time = 1;
    else if (due && doneDay && doneDay > due) s.delayed_done = 1;
    else s.on_time = 1;
    return s;
  }

  // Still open but already sent for verification → treat as pending (awaiting verify)
  if (due && due < asOfYmd) s.delayed_not_done = 1;
  else s.pending = 1;
  return s;
}

function classifyRecurring(inst, asOfYmd) {
  const due = String(inst.due_date).slice(0, 10);
  const doneDay = inst.completed_at ? String(inst.completed_at).slice(0, 10) : null;
  const s = emptyStats();
  s.total = 1;
  s.recurring_total = 1;

  if (inst.status === 'NotApplicable') {
    s.na = 1;
    return s;
  }
  if (inst.status === 'Completed') {
    s.done = 1;
    if (doneDay && doneDay <= due) s.on_time = 1;
    else if (doneDay && doneDay > due) s.delayed_done = 1;
    else s.on_time = 1;
    return s;
  }
  if (due < asOfYmd) s.delayed_not_done = 1;
  else s.pending = 1;
  return s;
}

const MDO_OFFICE_DEPT_ID = '3dce1637-bbec-4081-9b7d-01e2e890e2ae';

function isMdoOfficeDept(task) {
  if (task?.department_id === MDO_OFFICE_DEPT_ID || task?.department?.id === MDO_OFFICE_DEPT_ID) {
    return true;
  }
  const name = String(task?.department?.name || task?.departments?.name || '').toLowerCase().trim();
  return name === 'mdo office' || name === 'mdo';
}

function calendarWeekday(date) {
  const s = ymd(date);
  const [y, m, d] = s.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

function shouldFireOn(task, date) {
  const start = new Date(task.start_date);
  const end = task.end_date ? new Date(task.end_date) : null;
  const d = new Date(ymd(date));
  if (d < new Date(ymd(start))) return false;
  if (end && d > new Date(ymd(end))) return false;
  // MDO OFFICE: Mon–Sat only — never create/count Sunday instances.
  if (isMdoOfficeDept(task) && calendarWeekday(date) === 0) return false;
  const freq = task.frequency;
  const dow = calendarWeekday(date);
  if (freq === 'Daily') return true;
  if (freq === 'Weekly') {
    if (parseWeeklyDayFrequency(task.frequency_days)) {
      return getWeeklyOccurrencesInRange(task, date, date).length > 0;
    }
    if (getDayInterval(task.frequency_days)) return isDayIntervalOccurrence(task, date);
    const days = (task.frequency_days || '').split(',').map(Number);
    return days.includes(dow);
  }
  if (freq === 'Monthly') return false;
  if (freq === 'Yearly') {
    return date.getDate() === start.getDate() && date.getMonth() === start.getMonth();
  }
  return false;
}

async function fireDatesInRange(task, fromYmd, toYmd, scheduleCache = new Map()) {
  if (task.frequency === 'After every N months') {
    if (!getAfterCompletionMonthInterval(task.frequency_days)) {
      throw new Error(`Recurring task ${task.id} needs a valid month interval`);
    }
    const completionDate = await getBudgetPreparationCompletionDate(
      task.project_id,
      task.assigned_to,
      scheduleCache
    );
    if (!completionDate) return [];
    return getAfterCompletionOccurrences(task, completionDate, fromYmd, toYmd);
  }

  if (task.frequency === 'Weekly' && parseWeeklyDayFrequency(task.frequency_days)) {
    return getWeeklyOccurrencesInRange(task, fromYmd, toYmd);
  }
  if (task.frequency === 'Monthly') {
    return getMonthlyOccurrencesInRange(task, fromYmd, toYmd, toYmd)
      .map(({ due_date }) => due_date);
  }
  if (task.frequency === 'Within 1.5 month of project start') {
    const occurrence = getProjectStartWindowOccurrence(task);
    return occurrence &&
      occurrence.available_from <= toYmd &&
      occurrence.due_date >= fromYmd &&
      occurrence.due_date <= toYmd
      ? [occurrence.due_date]
      : [];
  }

  const dates = [];
  let cursor = parseYmd(fromYmd);
  const end = parseYmd(toYmd);
  const start = new Date(task.start_date);
  if (cursor < start) cursor = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  while (cursor <= end) {
    if (shouldFireOn(task, cursor)) dates.push(ymd(cursor));
    cursor.setDate(cursor.getDate() + 1);
  }
  return dates;
}

async function ensureInstances(recurringTaskId, dueDateStrs) {
  if (!dueDateStrs.length) return [];
  const { data: existing, error } = await supabase
    .from('recurring_task_instances')
    .select('id, due_date, status, completed_at, recurring_task_id')
    .eq('recurring_task_id', recurringTaskId)
    .in('due_date', dueDateStrs);
  if (error) throw error;
  const byDate = {};
  (existing || []).forEach((i) => {
    byDate[i.due_date] = i;
  });
  const missing = dueDateStrs.filter((d) => !byDate[d]);
  if (missing.length) {
    const rows = missing.map((due_date) => ({
      recurring_task_id: recurringTaskId,
      due_date,
      status: 'Pending',
    }));
    const { data: created, error: createErr } = await supabase
      .from('recurring_task_instances')
      .insert(rows)
      .select('id, due_date, status, completed_at, recurring_task_id');
    if (createErr) throw createErr;
    (created || []).forEach((i) => {
      byDate[i.due_date] = i;
    });
  }
  return dueDateStrs.map((d) => byDate[d]).filter(Boolean);
}

function normDept(d) {
  return String(d || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

// GET /mis-report?year=2026&month=8&week=1&department=MDO%20OFFICE&sort=completion&task_type=all|normal|recurring
router.get('/', async (req, res) => {
  try {
    const now = new Date();
    const year = Number(req.query.year) || now.getFullYear();
    const month = Number(req.query.month) || now.getMonth() + 1;
    const weekFilter = req.query.week ? Number(req.query.week) : null;
    const deptFilter = (req.query.department || '').trim();
    const sort = (req.query.sort || 'name').toLowerCase();
    // all = both; normal/regular = delegated only; recurring = recurring instances only
    const taskTypeRaw = String(req.query.task_type || 'all').toLowerCase().trim();
    const taskType =
      taskTypeRaw === 'normal' || taskTypeRaw === 'regular' || taskTypeRaw === 'delegated'
        ? 'normal'
        : taskTypeRaw === 'recurring'
          ? 'recurring'
          : 'all';
    const includeNormal = taskType === 'all' || taskType === 'normal';
    const includeRecurring = taskType === 'all' || taskType === 'recurring';

    const allWeeks = weeksForMonth(year, month);
    const weeks = allWeeks.filter((w) => (weekFilter ? w.week === weekFilter : true));
    if (!weeks.length) {
      return res.json({
        year,
        month,
        month_label: new Date(year, month - 1, 1).toLocaleDateString('en-GB', {
          month: 'long',
          year: 'numeric',
        }),
        as_of: ymd(now),
        departments: [],
        week_options: allWeeks.map((w) => ({ week: w.week, label: w.label })),
        filters: {
          department: deptFilter || null,
          week: weekFilter,
          sort,
          task_type: taskType,
        },
        weeks: [],
        summary: enrichStats(emptyStats()),
      });
    }

    const rangeFrom = weeks[0].from;
    const rangeTo = weeks[weeks.length - 1].to;
    const asOf = ymd(now);

    let empQuery = supabase
      .from('users')
      .select('id, full_name, username, department, role, is_active')
      .eq('is_active', true)
      .neq('role', 'client')
      .order('full_name');
    const { data: employees, error: empErr } = await empQuery;
    if (empErr) throw empErr;

    const departments = [
      ...new Set(
        (employees || [])
          .map((e) => (e.department || '').trim())
          .filter(Boolean)
      ),
    ].sort((a, b) => a.localeCompare(b));

    const empList = deptFilter
      ? (employees || []).filter((e) => normDept(e.department) === normDept(deptFilter))
      : employees || [];
    const empIds = new Set(empList.map((e) => e.id));

    let tasks = [];
    if (includeNormal) {
      // Date-only compare works for both date and timestamptz columns
      const { data, error: taskErr } = await supabase
        .from('tasks')
        .select(
          'id, assigned_to, status, target_date, verified_at, sent_for_verification_at, verification_status'
        )
        .gte('target_date', rangeFrom)
        .lte('target_date', `${rangeTo}T23:59:59.999Z`);
      if (taskErr) throw taskErr;
      tasks = data || [];
    }

    const recurringInstances = [];
    if (includeRecurring) {
      const { data: recurring, error: rtErr } = await supabase
        .from('recurring_tasks')
        .select(
          'id, project_id, assigned_to, department_id, frequency, frequency_days, start_date, end_date, is_active, department:departments(id,name)'
        )
        .eq('is_active', true);
      if (rtErr) throw rtErr;

      const scheduleCache = new Map();
      for (const rt of recurring || []) {
        if (!empIds.has(rt.assigned_to)) continue;
        const dates = await fireDatesInRange(rt, rangeFrom, rangeTo, scheduleCache);
        const insts = await ensureInstances(rt.id, dates);
        insts.forEach((inst) => {
          recurringInstances.push({ ...inst, assigned_to: rt.assigned_to });
        });
      }
    }

    const weekPayload = weeks.map((w) => {
      const byEmp = {};
      empList.forEach((e) => {
        byEmp[e.id] = {
          id: e.id,
          name: e.full_name,
          username: e.username,
          department: e.department,
          ...emptyStats(),
        };
      });

      const inWeek = (day) => day >= w.from && day <= w.to;

      if (includeNormal) {
        for (const t of tasks) {
          if (!empIds.has(t.assigned_to)) continue;
          const due = t.target_date ? String(t.target_date).slice(0, 10) : null;
          if (!due || !inWeek(due)) continue;
          const emp = byEmp[t.assigned_to];
          if (!emp) continue;
          addStats(emp, classifyRegular(t, asOf));
        }
      }

      if (includeRecurring) {
        for (const inst of recurringInstances) {
          const due = String(inst.due_date).slice(0, 10);
          if (!inWeek(due)) continue;
          const emp = byEmp[inst.assigned_to];
          if (!emp) continue;
          addStats(emp, classifyRecurring(inst, asOf));
        }
      }

      let rows = Object.values(byEmp)
        .filter((e) => e.total > 0)
        .map((e) => enrichStats(e));

      if (sort === 'completion') {
        // Higher open % first (more still open = worse)
        rows.sort((a, b) => b.completion_pct - a.completion_pct || a.name.localeCompare(b.name));
      } else if (sort === 'delayed') {
        rows.sort(
          (a, b) =>
            b.delayed_not_done - a.delayed_not_done || a.name.localeCompare(b.name)
        );
      } else {
        rows.sort((a, b) => a.name.localeCompare(b.name));
      }

      const totals = emptyStats();
      rows.forEach((r) => addStats(totals, r));

      return {
        ...w,
        employees: rows,
        totals: enrichStats(totals),
        employee_count: rows.length,
      };
    });

    const summary = emptyStats();
    weekPayload.forEach((w) => addStats(summary, w.totals));

    res.json({
      year,
      month,
      month_label: new Date(year, month - 1, 1).toLocaleDateString('en-GB', {
        month: 'long',
        year: 'numeric',
      }),
      as_of: asOf,
      departments,
      week_options: allWeeks.map((w) => ({
        week: w.week,
        label: w.label,
        spans_prev_month: w.spans_prev_month,
      })),
      filters: {
        department: deptFilter || null,
        week: weekFilter,
        sort,
        task_type: taskType,
      },
      summary: enrichStats(summary),
      weeks: weekPayload,
    });
  } catch (err) {
    console.error('MIS report error:', err.message);
    res.status(500).json({ error: err.message || 'Could not build MIS report' });
  }
});

module.exports = router;
