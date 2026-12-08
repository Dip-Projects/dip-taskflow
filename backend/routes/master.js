const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin, requireCanAddTask, isHrUser } = require('../middleware/auth');
const { MODULES, ROLES, mergeMap, canSee, isMisExecutive } = require('../lib/navVisibility');
const {
  getReminderSettings,
  saveReminderSettings,
  DEFAULTS: REMINDER_DEFAULTS,
} = require('../lib/reminderSettings');
const { topLevelSiteProjects } = require('../lib/siteHierarchy');

const router = express.Router();

// Every master-data endpoint just needs the user to be logged in.
router.use(requireAuth);

router.get('/departments', async (req, res) => {
  const { data, error } = await supabase.from('departments').select('id, name').order('name');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Admin, HR, or anyone with Add task — the employee form can add departments/designations.
function requireDirectoryEditor(req, res, next) {
  if (req.user?.role === 'admin' || isHrUser(req.user)) return next();
  return requireCanAddTask(req, res, next);
}

// Adds a name to a master table, or returns the existing row (case-insensitive match).
async function findOrAddName(table, rawName) {
  const name = String(rawName || '').trim().replace(/\s+/g, ' ');
  if (!name) return { status: 400, error: 'Name is required' };
  const pattern = name.replace(/[\\%_]/g, '\\$&');
  const { data: existing, error: findErr } = await supabase
    .from(table).select('id, name').ilike('name', pattern).limit(1).maybeSingle();
  if (findErr) return { status: 500, error: findErr.message };
  if (existing) return { status: 200, row: existing };
  const { data, error } = await supabase.from(table).insert({ name }).select('id, name').single();
  if (error) return { status: 500, error: error.message };
  return { status: 201, row: data };
}

router.post('/departments', requireDirectoryEditor, async (req, res) => {
  const result = await findOrAddName('departments', req.body?.name);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.status(result.status).json(result.row);
});

router.get('/designations', async (req, res) => {
  const { data, error } = await supabase.from('designations').select('id, name').order('name');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/designations', requireDirectoryEditor, async (req, res) => {
  const result = await findOrAddName('designations', req.body?.name);
  if (result.error) return res.status(result.status).json({ error: result.error });
  res.status(result.status).json(result.row);
});

router.get('/projects', async (req, res) => {
  const taskAssignableOnly = ['1', 'true', 'yes'].includes(
    String(req.query.task_assignable_only || '').toLowerCase()
  );
  const { data, error } = await supabase
    .from('projects')
    .select('id, name, parent_site_id')
    .neq('is_active', false)
    .order('name');
  if (error) return res.status(500).json({ error: error.message });
  res.json(taskAssignableOnly ? topLevelSiteProjects(data || []) : data);
});

router.post('/projects', requireCanAddTask, async (req, res) => {
  const name = String((req.body || {}).name || '').trim();
  if (!name) return res.status(400).json({ error: 'Project name is required' });
  let { data, error } = await supabase.from('projects').insert({ name }).select('id, name').single();
  if (error && /null value|not-null|violates/i.test(error.message || '')) {
    const today = new Date().toISOString().slice(0, 10);
    const retry = await supabase
      .from('projects')
      .insert({
        name,
        client_name: name,
        project_type: 'Other',
        location: '—',
        start_date: today,
        team_leader_id: req.user.id,
        coordinator_id: req.user.id,
        site_incharge_id: req.user.id,
        status: 'Planning',
      })
      .select('id, name')
      .single();
    data = retry.data;
    error = retry.error;
  }
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

router.get('/task-types', async (req, res) => {
  const { data, error } = await supabase.from('task_types').select('id, name, is_default').order('name');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

router.post('/task-types', requireCanAddTask, async (req, res) => {
  const name = String((req.body || {}).name || '').trim();
  if (!name) return res.status(400).json({ error: 'Task type name is required' });
  const { data, error } = await supabase.from('task_types').insert({ name, is_default: false }).select('id, name, is_default').single();
  if (error) return res.status(500).json({ error: error.message });
  res.status(201).json(data);
});

// Any logged-in user can READ templates (needed when assigning a task).
// Saving requires Add-task permission; default task types can only be changed by admins.
router.get('/task-types/:id/checkpoints', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('task_type_checkpoint_templates')
      .select('id, label, sort_order')
      .eq('task_type_id', req.params.id)
      .order('sort_order', { ascending: true });
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load checkpoints' });
  }
});

router.put('/task-types/:id/checkpoints', requireCanAddTask, async (req, res) => {
  try {
    const taskTypeId = req.params.id;
    const { data: taskType, error: taskTypeError } = await supabase
      .from('task_types')
      .select('id, is_default')
      .eq('id', taskTypeId)
      .maybeSingle();
    if (taskTypeError) throw taskTypeError;
    if (!taskType) return res.status(404).json({ error: 'Task type not found' });
    if (taskType.is_default !== false && req.user?.role !== 'admin') {
      return res.status(403).json({ error: 'Default task type checkpoints can only be changed by an admin' });
    }

    if (!Array.isArray(req.body?.labels)) {
      return res.status(400).json({ error: 'Checkpoint labels must be an array' });
    }
    const labels = req.body.labels
      .map((x) => String(typeof x === 'string' ? x : x?.label || '').trim())
      .filter(Boolean);
    const { error: deleteError } = await supabase
      .from('task_type_checkpoint_templates')
      .delete()
      .eq('task_type_id', taskTypeId);
    if (deleteError) throw deleteError;
    if (labels.length) {
      const { error } = await supabase.from('task_type_checkpoint_templates').insert(
        labels.map((label, i) => ({ task_type_id: taskTypeId, label, sort_order: i }))
      );
      if (error) throw error;
    }
    res.json({ ok: true, count: labels.length });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not save checkpoints' });
  }
});

// Used to populate the "Assign to" dropdown and the employee filter.
// Only active users — matches what the frontend should offer.
router.get('/employees', async (req, res) => {
  let { data, error } = await supabase
    .from('users')
    .select('id, username, full_name, role, department, designation, is_head, site_name, site_names, reporting_head_id')
    .eq('is_active', true)
    .order('full_name');
  if (error && /is_head|site_name|site_names/i.test(error.message || '')) {
    ({ data, error } = await supabase
      .from('users')
      .select('id, username, full_name, role, department, designation, reporting_head_id')
      .eq('is_active', true)
      .order('full_name'));
  }
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

function parseSiteList(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.map((s) => String(s || '').trim()).filter(Boolean);
  if (typeof raw === 'string') {
    const t = raw.trim();
    if (t.startsWith('{') && t.endsWith('}')) {
      return (
        t
          .slice(1, -1)
          .match(/("(?:[^"\\]|\\.)*"|[^,]+)/g)
          ?.map((s) => s.replace(/^"|"$/g, '').trim())
          .filter(Boolean) || []
      );
    }
    if (t.startsWith('[')) {
      try {
        const parsed = JSON.parse(t);
        if (Array.isArray(parsed)) return parsed.map((s) => String(s || '').trim()).filter(Boolean);
      } catch { /* ignore */ }
    }
    return t ? [t] : [];
  }
  return [];
}

function uniqueSites(...lists) {
  const seen = new Set();
  const out = [];
  lists.flat().forEach((s) => {
    const v = String(s || '').trim();
    const key = v.toLowerCase();
    if (!key || seen.has(key)) return;
    seen.add(key);
    out.push(v);
  });
  return out;
}

function isSiteDeptUser(u) {
  const blob = [u.department, u.designation, u.role].map((s) => String(s || '').toLowerCase()).join(' ');
  return /site engineer|site incharge|site coordinator/.test(blob);
}

async function loadHeadTeam(headId, jwtUser) {
  const { data: head, error: headError } = await supabase
    .from('users')
    .select('id, username, full_name, site_name, site_names')
    .eq('id', headId)
    .maybeSingle();
  if (headError) throw headError;

  const { data: all, error: usersError } = await supabase
    .from('users')
    .select('id, username, full_name, department, designation, role, site_name, site_names, reporting_head_id')
    .eq('is_active', true);
  if (usersError) throw usersError;

  const users = all || [];
  const direct = users.filter((u) => String(u.reporting_head_id || '') === String(headId));
  const idSet = new Set(direct.map((u) => u.id));
  users.forEach((u) => {
    if (u.reporting_head_id && idSet.has(u.reporting_head_id) && !idSet.has(u.id)) {
      direct.push(u);
      idSet.add(u.id);
    }
  });

  let team = direct;
  const headSites = uniqueSites(head?.site_name, parseSiteList(head?.site_names), jwtUser?.site_name, parseSiteList(jwtUser?.site_names));
  if (!team.length && headSites.length) {
    team = users.filter((u) => {
      if (!isSiteDeptUser(u)) return false;
      const theirs = uniqueSites(u.site_name, parseSiteList(u.site_names)).map((s) => s.toLowerCase());
      return headSites.some((s) => theirs.includes(s.toLowerCase()));
    });
  }

  const teamSites = uniqueSites(
    ...team.map((u) => u.site_name),
    ...team.flatMap((u) => parseSiteList(u.site_names)),
    ...headSites,
  );
  const names = [];
  team.forEach((u) => {
    if (u.full_name) names.push(String(u.full_name).trim());
    if (u.username) names.push(String(u.username).trim());
  });

  return { team, sites: teamSites, names: uniqueSites(names), head };
}

async function fetchAllPages(makeQuery) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await makeQuery().range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = data || [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

async function fetchTeamReportRows({
  table, select, siteColumn, dateColumn, monthStart, nextMonthStart, authorColumns, sites, names,
}) {
  const queries = [];
  const addQuery = (filter) => queries.push(fetchAllPages(() => {
    let query = supabase.from(table).select(select);
    query = filter(query);
    if (dateColumn) {
      query = query.gte(dateColumn, monthStart).lt(dateColumn, nextMonthStart);
    }
    return query.order('created_at', { ascending: false }).order('id', { ascending: true });
  }));

  if (sites.length) {
    addQuery((query) => query.in(siteColumn, sites));
  }
  if (names.length) {
    if (sites.length) {
      addQuery((query) => query.is(siteColumn, null));
      addQuery((query) => query.eq(siteColumn, ''));
    } else {
      authorColumns.forEach((column) => {
        addQuery((query) => query.in(column, names));
      });
    }
  }

  const groups = await Promise.all(queries);
  return [...new Map(groups.flat().map((row) => [String(row.id), row])).values()];
}

function currentIstMonth() {
  const now = new Date(Date.now() + 330 * 60 * 1000);
  return `${now.getUTCFullYear()}-${String(now.getUTCMonth() + 1).padStart(2, '0')}`;
}

function monthRange(month) {
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    start: `${month}-01`,
    end: new Date(Date.UTC(year, monthNumber, 1)).toISOString().slice(0, 10),
  };
}

function normalizeReportDate(value) {
  const date = String(value || '').trim();
  const isoDate = date.match(/^(\d{4}-\d{2}-\d{2})(?:$|T)/);
  if (isoDate) return isoDate[1];
  const localizedDate = date.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/i);
  if (localizedDate) {
    const months = [
      'january', 'february', 'march', 'april', 'may', 'june',
      'july', 'august', 'september', 'october', 'november', 'december',
    ];
    const monthIndex = months.findIndex((month) =>
      month === localizedDate[2].toLowerCase() || month.slice(0, 3) === localizedDate[2].toLowerCase()
    );
    const day = Number(localizedDate[1]);
    const year = Number(localizedDate[3]);
    const daysInMonth = monthIndex >= 0 ? new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate() : 0;
    if (day > 0 && day <= daysInMonth) {
      return `${String(year).padStart(4, '0')}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }
  const parsed = new Date(date);
  return Number.isNaN(parsed.getTime()) ? '' : parsed.toISOString().slice(0, 10);
}

/** People who report to the logged-in head — used for Site team submissions. */
router.get('/my-team', async (req, res) => {
  try {
    const headId = req.user?.id;
    if (!headId) return res.json({ team: [], sites: [], names: [] });
    const packed = await loadHeadTeam(headId, req.user);
    res.json(packed);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load team' });
  }
});

router.get('/head-reports', async (req, res) => {
  try {
    const headId = req.user?.id;
    if (!headId) return res.json([]);
    const requestedMonth = String(req.query.month || '').trim();
    if (requestedMonth && !/^\d{4}-(0[1-9]|1[0-2])$/.test(requestedMonth)) {
      return res.status(400).json({ error: 'Month must be in YYYY-MM format' });
    }
    const { start: monthStart, end: nextMonthStart } = monthRange(requestedMonth || currentIstMonth());
    const { sites, names, head } = await loadHeadTeam(headId, req.user);
    const sitesLc = new Set(sites.map((s) => s.toLowerCase()));
    const namesLc = new Set(names.map((s) => s.toLowerCase()));
    const selfLc = new Set(
      [req.user.full_name, req.user.username, req.user.name, head?.full_name, head?.username]
        .map((s) => String(s || '').toLowerCase().trim())
        .filter(Boolean)
    );
    const isHeadOwnSvr = (r) => {
      const vals = [r.reporter_name, r.submitted_by_name, r.submitted_by, r.engineer]
        .map((s) => String(s || '').toLowerCase().trim())
        .filter(Boolean);
      return vals.some((v) => selfLc.has(v));
    };

    const match = (engineers, site) => {
      const st = String(site || '').toLowerCase().trim();
      if (st && sitesLc.size) return sitesLc.has(st);
      return engineers.some((engineer) => {
        const eng = String(engineer || '').toLowerCase().trim();
        if (eng && namesLc.has(eng)) return true;
        if (eng) {
          for (const n of namesLc) {
            if (n.length >= 4 && (eng.includes(n) || n.includes(eng))) return true;
          }
        }
        return false;
      });
    };

    // No team and no sites mapped → show nothing (never fall back to every site's reports).
    if (sitesLc.size === 0 && namesLc.size === 0) return res.json([]);
    const keep = (engineer, site) => match(engineer, site);
    const [dprData, svrData, wprData] = await Promise.all([
      fetchTeamReportRows({
        table: 'dpr_reports',
        select: 'id, site, engineer, report_type, date, pdf_url, payload, created_at',
        siteColumn: 'site',
        dateColumn: 'date',
        monthStart,
        nextMonthStart,
        authorColumns: ['engineer'],
        sites,
        names,
      }),
      fetchTeamReportRows({
        table: 'site_reports',
        select: 'id, site_name, reporter_name, visit_date, progress_of_work, submitted_by, submitted_by_name, pdf_url, created_at',
        siteColumn: 'site_name',
        dateColumn: 'visit_date',
        monthStart,
        nextMonthStart,
        authorColumns: ['reporter_name', 'submitted_by_name', 'submitted_by'],
        sites,
        names,
      }),
      fetchTeamReportRows({
        table: 'wpr_reports',
        select: 'id, site_name, engineer_name, report_date, report_number, presentation_url, status, submitted_by, created_at',
        siteColumn: 'site_name',
        authorColumns: ['engineer_name', 'submitted_by'],
        sites,
        names,
      }),
    ]);

    const rows = [
      ...(dprData || [])
        .filter((r) => r.report_type !== 'morning' && keep([r.engineer], r.site))
        .map((r) => ({ ...r, source: 'dpr' })),
      ...(svrData || [])
        .filter((r) => !isHeadOwnSvr(r) && keep([r.reporter_name, r.submitted_by_name, r.submitted_by], r.site_name))
        .map((r) => ({
          id: r.id,
          site: r.site_name,
          engineer: r.reporter_name || r.submitted_by_name,
          report_type: 'site_visit',
          date: r.visit_date,
          pdf_url: r.pdf_url,
          created_at: r.created_at,
          source: 'svr',
          progress_of_work: r.progress_of_work,
        })),
      ...(wprData || [])
        .filter((r) => {
          const date = normalizeReportDate(r.report_date);
          return date.startsWith(requestedMonth || currentIstMonth())
            && keep([r.engineer_name, r.submitted_by], r.site_name);
        })
        .map((r) => ({
          id: r.id,
          site: r.site_name,
          engineer: r.engineer_name || r.submitted_by,
          report_type: 'wpr',
          date: normalizeReportDate(r.report_date),
          pdf_url: r.presentation_url,
          created_at: r.created_at,
          source: 'wpr',
          report_number: r.report_number,
        })),
    ].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));

    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load reports' });
  }
});

// Who can verify a completed task: admins always can, plus anyone the
// admin has explicitly flagged with can_verify (e.g. a Senior Estimator).
router.get('/verifiers', async (req, res) => {
  const { data, error } = await supabase
    .from('users')
    .select('id, full_name, role, designation')
    .eq('is_active', true)
    .or('can_verify.eq.true,role.eq.admin')
    .order('full_name');
  if (error) return res.status(500).json({ error: error.message });
  res.json(data);
});

// Reminder switches (daily overdue WhatsApp, accept nudge). MIS owns these so
// a reminder can be turned off without a deploy.
router.get('/reminder-settings', async (req, res) => {
  try {
    res.json({ settings: await getReminderSettings(), defaults: REMINDER_DEFAULTS });
  } catch (err) {
    res.json({ settings: REMINDER_DEFAULTS, defaults: REMINDER_DEFAULTS });
  }
});

router.put('/reminder-settings', async (req, res) => {
  try {
    if (!(await callerIsMis(req))) {
      return res.status(403).json({ error: 'Only MIS Support / MIS executive can change reminder settings' });
    }
    const settings = await saveReminderSettings(req.body?.settings || req.body, req.user.id);
    res.json({ ok: true, settings });
  } catch (err) {
    if (err.settings) return res.status(503).json({ error: err.message, settings: err.settings });
    res.status(500).json({ error: err.message });
  }
});

async function callerIsMis(req) {
  if (isMisExecutive(req.user)) return true;
  if (req.user?.is_mis_executive && req.user?.role !== 'admin') return true;
  const { data: me } = await supabase
    .from('users')
    .select('is_mis_executive, department, designation, role')
    .eq('id', req.user.id)
    .maybeSingle();
  return isMisExecutive(me);
}

router.get('/nav-visibility', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('app_settings')
      .select('value')
      .eq('key', 'nav_visibility')
      .maybeSingle();
    const map = mergeMap(!error && data?.value ? data.value : null);
    res.json({ modules: MODULES, roles: ROLES, map });
  } catch (err) {
    res.json({ modules: MODULES, roles: ROLES, map: mergeMap(null) });
  }
});

router.put('/nav-visibility', async (req, res) => {
  try {
    const isMis = isMisExecutive(req.user) || (!!req.user?.is_mis_executive && req.user?.role !== 'admin');
    if (!isMis) {
      const { data: me } = await supabase
        .from('users')
        .select('is_mis_executive, department, designation, role')
        .eq('id', req.user.id)
        .maybeSingle();
      if (!isMisExecutive(me)) {
        return res.status(403).json({ error: 'Only MIS Support / MIS executive can change who sees what' });
      }
    }
    const map = mergeMap(req.body?.map);
    const { error } = await supabase.from('app_settings').upsert({
      key: 'nav_visibility',
      value: map,
      updated_at: new Date().toISOString(),
      updated_by: req.user.id,
    });
    if (error) {
      return res.status(503).json({
        error: 'Run backend/sql/add_nav_visibility.sql in Supabase, then save again.',
        map,
        modules: MODULES,
        roles: ROLES,
      });
    }
    res.json({ ok: true, map, modules: MODULES, roles: ROLES });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.canSeeNav = canSee;
