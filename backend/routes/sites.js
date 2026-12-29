const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { mergeMap, canSee } = require('../lib/navVisibility');
const { createClientAccount } = require('../lib/createClientAccount');
const { getDayInterval, parseWeeklyDayFrequency } = require('../lib/recurringSchedule');
const { normalizeSitePersonIds } = require('../lib/sitePersonnel');
const { normalizeSiteKey, siteNamesMatch } = require('../lib/siteHierarchy');

const router = express.Router();
router.use(requireAuth);

const SITE_SELECT_BASE = `
  id, name, client_name, project_type, location, start_date, expected_end_date,
  status, description, created_at,
  team_leader_id, coordinator_id, site_incharge_id,
  back_office_responsible_id, project_office_head_id,
  parent_site_id, is_active
`;
const SITE_SELECT_PERSONNEL = `${SITE_SELECT_BASE}, team_leader_ids`;
const SITE_SELECT = `${SITE_SELECT_PERSONNEL}, pc_id`;
const SITE_PERSONNEL_MIGRATION_ERROR =
  'Multiple site personnel need a Supabase migration. Run backend/sql/add_multiple_site_personnel.sql, then retry.';

function isMissingPcColumn(err) {
  return /pc_id/i.test(String(err?.message || err?.details || ''));
}

function isMissingSitePersonnelColumns(err) {
  return /team_leader_ids/i.test(String(err?.message || err?.details || ''));
}

async function selectProjectWithFallback(build) {
  const selections = [SITE_SELECT, SITE_SELECT_PERSONNEL, `${SITE_SELECT_BASE}, pc_id`, SITE_SELECT_BASE];
  let result;
  for (const selection of selections) {
    result = await build(selection);
    if (!result.error) return result;
    if (!isMissingPcColumn(result.error) && !isMissingSitePersonnelColumns(result.error)) break;
  }
  return result;
}

async function sitePersonnelIdsExist(ids) {
  const { data, error } = await supabase.from('users').select('id').in('id', ids);
  if (error) throw error;
  const found = new Set((data || []).map((person) => person.id));
  return ids.every((id) => found.has(id));
}

function normalizeDeliverableAssignments(raw) {
  if (!Array.isArray(raw)) return { error: 'Deliverable assignments must be a list' };
  const uuidPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const assignments = [];
  const seen = new Set();
  for (const assignment of raw) {
    const deliverableId = String(assignment?.deliverable_id || '');
    const userId = String(assignment?.user_id || '');
    if (!uuidPattern.test(deliverableId) || !uuidPattern.test(userId)) {
      return { error: 'Each deliverable assignment must include a valid deliverable and username' };
    }
    const frequency = String(assignment?.frequency || '');
    const taskDescription = String(assignment?.task_description || '').trim();
    const startDate = String(assignment?.start_date || '');
    const endDate = assignment?.end_date ? String(assignment.end_date) : null;
    let frequencyDays = assignment?.frequency_days == null
      ? ''
      : String(assignment.frequency_days).trim();
    if (!['Daily', 'Weekly', 'Monthly', 'After every N months', 'Within 1.5 month of project start'].includes(frequency)) {
      return { error: 'Select a supported frequency for each assigned deliverable' };
    }
    if (!taskDescription) return { error: 'Enter a task description for each assigned deliverable' };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) ||
        (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) ||
        (endDate && endDate < startDate)) {
      return { error: 'Enter a valid start date and an end date on or after it' };
    }
    if (frequency === 'Weekly') {
      if (!frequencyDays) {
        return { error: 'Select at least one valid weekday for each weekly deliverable' };
      }
      const weeklySchedule = parseWeeklyDayFrequency(frequencyDays);
      if (weeklySchedule) {
        if (![7, 15].includes(weeklySchedule.intervalDays)) {
          return { error: 'Choose a weekly interval of 7 or 15 days' };
        }
        frequencyDays = `days:${weeklySchedule.days.sort((a, b) => a - b).join(',')};interval:${weeklySchedule.intervalDays}`;
      } else if (frequencyDays.startsWith('every:')) {
        if (!getDayInterval(frequencyDays)) {
          return { error: 'Enter a valid repeat interval of at least one day' };
        }
      } else {
        const days = frequencyDays.split(',').map((day) => Number(day));
        if (!days.length || days.some((day) => !Number.isInteger(day) || day < 0 || day > 6)) {
          return { error: 'Select at least one valid weekday for each weekly deliverable' };
        }
        frequencyDays = [...new Set(days)].join(',');
      }
    } else if (frequency === 'Monthly') {
      const match = frequencyDays.match(/^(\d{1,2})(?:-(\d{1,2}))?$/);
      const from = Number(match?.[1]);
      const to = Number(match?.[2] || match?.[1]);
      if (!match || from < 1 || from > 31 || to < from || to > 31) {
        return { error: 'Choose a valid monthly day range from 1 to 31' };
      }
      frequencyDays = from === to ? String(from) : `${from}-${to}`;
    } else if (frequency === 'After every N months') {
      if (!/^[1-9]\d{0,2}$/.test(frequencyDays) || Number(frequencyDays) > 120) {
        return { error: 'Choose a whole-number repeat interval from 1 to 120 months' };
      }
      frequencyDays = String(Number(frequencyDays));
    } else {
      frequencyDays = '';
    }
    const key = `${deliverableId}:${userId}`;
    if (seen.has(key)) continue;
    seen.add(key);
    assignments.push({
      deliverable_id: deliverableId,
      user_id: userId,
      frequency,
      frequency_days: frequencyDays || null,
      start_date: startDate,
      end_date: endDate,
      task_description: taskDescription,
    });
  }
  return { assignments };
}

async function getDeliverableTaskTypeId() {
  const { data, error } = await supabase
    .from('task_types')
    .select('id')
    .eq('name', 'Deliverable')
    .maybeSingle();
  if (error) throw error;
  if (!data) throw new Error('Deliverable task type is missing. Run the site deliverable frequency migration.');
  return data.id;
}

async function saveSiteDeliverableAssignments(projectId, assignedById, taskTypeId, assignments) {
  const { error } = await supabase.rpc('save_project_deliverable_assignments', {
    p_project_id: projectId,
    p_assigned_by: assignedById,
    p_task_type_id: taskTypeId,
    p_assignments: assignments,
  });
  if (error) {
    if (/Weekly deliverables need one or more valid weekdays/i.test(error.message || '')) {
      throw new Error(
        'The database is using an outdated deliverable-assignment function. Run backend/sql/add_weekly_interval_deliverables.sql in Supabase, then retry.'
      );
    }
    throw error;
  }
}

/** Inactive sites are hidden everywhere except the Manage sites page (include_inactive=1). */
async function fetchProjects(order = true, includeInactive = false) {
  const build = (select) => {
    let q = supabase.from('projects').select(select);
    if (!includeInactive) q = q.neq('is_active', false);
    if (order) q = q.order('created_at', { ascending: false });
    return q;
  };
  const { data, error } = await selectProjectWithFallback(build);
  if (error) throw error;
  return data || [];
}

async function fetchProjectById(id) {
  const { data, error } = await selectProjectWithFallback((select) =>
    supabase.from('projects').select(select).eq('id', id).maybeSingle()
  );
  if (error) throw error;
  return data;
}

async function withPeople(row) {
  if (!row) return row;
  const teamLeaderIds = [...new Set([...(Array.isArray(row.team_leader_ids) ? row.team_leader_ids : []), row.team_leader_id].filter(Boolean))];
  const ids = [
    ...teamLeaderIds,
    row.site_incharge_id,
    row.coordinator_id,
    row.back_office_responsible_id,
    row.project_office_head_id,
    row.pc_id,
  ].filter(Boolean);
  const userMap = {};
  if (ids.length) {
    const { data: users } = await supabase.from('users').select('id, full_name').in('id', ids);
    (users || []).forEach((u) => { userMap[u.id] = u; });
  }
  return {
    ...row,
    team_leader_ids: teamLeaderIds,
    team_leaders: teamLeaderIds.map((id) => userMap[id]).filter(Boolean),
    site_engineer_id: row.team_leader_id,
    site_engineer: userMap[row.team_leader_id] || null,
    team_leader: userMap[row.team_leader_id] || null,
    coordinator: userMap[row.coordinator_id] || null,
    site_incharge: userMap[row.site_incharge_id] || null,
    back_office_responsible: userMap[row.back_office_responsible_id] || null,
    project_office_head: userMap[row.project_office_head_id] || null,
    pc: userMap[row.pc_id] || null,
  };
}

async function countLinked(table, column, id) {
  const { count, error } = await supabase
    .from(table)
    .select('id', { count: 'exact', head: true })
    .eq(column, id);
  if (error) return 0;
  return count || 0;
}

async function fetchProjectDeliverableAssignments(projectIds) {
  const rows = [];
  for (let projectOffset = 0; projectOffset < projectIds.length; projectOffset += 100) {
    const projectBatch = projectIds.slice(projectOffset, projectOffset + 100);
    for (let offset = 0; ; offset += 1000) {
      const { data, error } = await supabase
        .from('project_deliverable_assignments')
        .select('project_id, deliverable_id, user_id, frequency, frequency_days, recurring_task_id, deliverable:project_deliverables(id, name)')
        .in('project_id', projectBatch)
        .range(offset, offset + 999);
      if (error) throw error;
      const page = data || [];
      rows.push(...page);
      if (page.length < 1000) break;
    }
  }
  return rows;
}

async function fetchDeliverableInstances(recurringTaskIds, period = null) {
  const instancesByTask = new Map();
  const today = new Date().toISOString().slice(0, 10);
  const uniqueIds = [...new Set(recurringTaskIds.filter(Boolean))];
  for (let idOffset = 0; idOffset < uniqueIds.length; idOffset += 100) {
    const idBatch = uniqueIds.slice(idOffset, idOffset + 100);
    for (let offset = 0; ; offset += 1000) {
      let query = supabase
        .from('recurring_task_instances')
        .select('recurring_task_id, due_date, status, completed_at')
        .in('recurring_task_id', idBatch)
        .lte('due_date', today);
      if (period) {
        query = query
          .gte('due_date', period.startDate)
          .lt('due_date', period.endDate);
      }
      const { data, error } = await query
        .order('due_date', { ascending: !!period })
        .range(offset, offset + 999);
      if (error) throw error;
      const page = data || [];
      page.forEach((instance) => {
        const instances = instancesByTask.get(instance.recurring_task_id) || [];
        if (period || !instances.length) instances.push(instance);
        instancesByTask.set(instance.recurring_task_id, instances);
      });
      if (page.length < 1000) break;
    }
  }
  return instancesByTask;
}

async function fetchSiteReportCounts(projects, peopleById, period) {
  const dprCounts = new Map();
  const wprCounts = new Map();
  const reportQueries = [
    {
      table: 'dpr_reports',
      select: 'site, engineer, report_type, date',
      siteField: 'site',
      engineerField: 'engineer',
      dateField: 'date',
      counts: dprCounts,
      skipMorning: true,
    },
    {
      table: 'wpr_reports',
      select: 'site_name, engineer_name, created_at',
      siteField: 'site_name',
      engineerField: 'engineer_name',
      dateField: 'created_at',
      counts: wprCounts,
      skipMorning: false,
    },
  ];

  for (const reportQuery of reportQueries) {
    for (let offset = 0; ; offset += 1000) {
      let query = supabase
        .from(reportQuery.table)
        .select(reportQuery.select)
        .range(offset, offset + 999);
      if (period) {
        query = reportQuery.dateField === 'date'
          ? query.gte('date', period.startDate).lt('date', period.endDate)
          : query.gte('created_at', `${period.startDate}T00:00:00.000Z`)
            .lt('created_at', `${period.endDate}T00:00:00.000Z`);
      }
      const { data, error } = await query;
      if (error) throw error;
      const rows = data || [];
      rows.forEach((report) => {
        if (reportQuery.skipMorning && String(report.report_type || '').trim().toLowerCase() === 'morning') {
          return;
        }
        const engineerKey = normalizeSiteKey(report[reportQuery.engineerField]);
        if (!engineerKey) return;
        projects.forEach((project) => {
          if (!siteNamesMatch(project.name, report[reportQuery.siteField])) return;
          const siteEngineerIds = [...new Set([
            ...(Array.isArray(project.team_leader_ids) ? project.team_leader_ids : []),
            project.team_leader_id,
          ].filter(Boolean))];
          const isSiteEngineer = siteEngineerIds.some((id) =>
            normalizeSiteKey(peopleById.get(id)) === engineerKey
          );
          if (!isSiteEngineer) return;
          reportQuery.counts.set(project.id, (reportQuery.counts.get(project.id) || 0) + 1);
        });
      });
      if (rows.length < 1000) break;
    }
  }
  return { dprCounts, wprCounts };
}

async function requireTaskDeliverablesAccess(req, res, next) {
  try {
    const [settings, me] = await Promise.all([
      supabase.from('app_settings').select('value').eq('key', 'nav_visibility').maybeSingle(),
      supabase.from('users').select('*').eq('id', req.user.id).maybeSingle(),
    ]);
    const map = mergeMap(settings?.data?.value || null);
    if (canSee('task-deliverables', { ...req.user, ...(me?.data || {}) }, map)) return next();
  } catch (err) {
    console.error('Task deliverables access check failed:', err.message);
  }
  return res.status(403).json({
    error: 'You do not have access to Task Deliverables. Ask MIS to enable it in "Who sees what".',
  });
}

router.get('/task-deliverables', requireTaskDeliverablesAccess, async (req, res) => {
  try {
    let period = null;
    const rawMonth = String(req.query.month || '').trim();
    const rawYear = String(req.query.year || '').trim();
    if (rawMonth || rawYear) {
      if (!/^(?:[1-9]|1[0-2])$/.test(rawMonth) || !/^\d{4}$/.test(rawYear)) {
        return res.status(400).json({ error: 'Select a valid report month and year.' });
      }
      const month = Number(rawMonth);
      const year = Number(rawYear);
      if (year < 2000 || year > 9999) {
        return res.status(400).json({ error: 'Select a valid report month and year.' });
      }
      const startDate = `${year}-${String(month).padStart(2, '0')}-01`;
      const endDate = new Date(Date.UTC(year, month, 1)).toISOString().slice(0, 10);
      period = { startDate, endDate };
    }

    const projects = await fetchProjects(true);
    if (!projects.length) return res.json([]);

    const assignments = await fetchProjectDeliverableAssignments(projects.map((project) => project.id));
    const peopleIds = [...new Set([
      ...projects.flatMap((project) => [
        ...(Array.isArray(project.team_leader_ids) ? project.team_leader_ids : []),
        project.team_leader_id,
        project.coordinator_id,
        project.site_incharge_id,
        project.pc_id,
        project.back_office_responsible_id,
        project.project_office_head_id,
      ]),
      ...assignments.map((assignment) => assignment.user_id),
    ].filter(Boolean))];
    const { data: people, error: peopleError } = peopleIds.length
      ? await supabase.from('users').select('id, full_name').in('id', peopleIds)
      : { data: [], error: null };
    if (peopleError) throw peopleError;
    const peopleById = new Map((people || []).map((person) => [person.id, person.full_name]));
    const { dprCounts, wprCounts } = period
      ? await fetchSiteReportCounts(projects, peopleById, period)
      : { dprCounts: new Map(), wprCounts: new Map() };
    const instancesByTask = await fetchDeliverableInstances(
      assignments.map((assignment) => assignment.recurring_task_id),
      period
    );

    const roleFields = [
      ['team_leader', null, 'site_incharge_id'],
      ['coordinator', null, 'coordinator_id'],
      ['site_engineer', 'team_leader_ids', 'team_leader_id'],
      ['pc', null, 'pc_id'],
      ['back_office_responsible', null, 'back_office_responsible_id'],
      ['project_office_head', null, 'project_office_head_id'],
    ];
    const assignmentsByProject = new Map();
    assignments.forEach((assignment) => {
      const projectAssignments = assignmentsByProject.get(assignment.project_id) || [];
      projectAssignments.push(assignment);
      assignmentsByProject.set(assignment.project_id, projectAssignments);
    });

    const result = projects.map((project) => {
      const roles = Object.fromEntries(roleFields.map(([key, listField, legacyField]) => {
        const ids = [...new Set([
          ...(listField && Array.isArray(project[listField]) ? project[listField] : []),
          project[legacyField],
        ].filter(Boolean))];
        const names = ids.map((id) => peopleById.get(id) || 'Not specified');
        return [key, { ids, name: names.length ? names.join(', ') : 'Not assigned' }];
      }));
      const roleKeysByUserId = new Map();
      roleFields.forEach(([key]) => {
        roles[key].ids.forEach((id) => {
          const keys = roleKeysByUserId.get(id) || [];
          keys.push(key);
          roleKeysByUserId.set(id, keys);
        });
      });
      const deliverablesById = new Map();
      (assignmentsByProject.get(project.id) || []).forEach((assignment) => {
        const deliverable = assignment.deliverable;
        if (!deliverable) return;
        const deliverableNameKey = String(deliverable.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        const isDpr = deliverableNameKey === 'dpr';
        const isWpr = ['weeklyreportchecksavedata', 'weeklyreportcheckandsavedata'].includes(deliverableNameKey);
        const submittedReportCount = isDpr
          ? dprCounts.get(project.id) || 0
          : isWpr
            ? wprCounts.get(project.id) || 0
            : 0;
        const row = deliverablesById.get(assignment.deliverable_id) || {
          id: assignment.deliverable_id,
          name: deliverable.name,
          frequency: assignment.frequency || '',
          frequency_days: assignment.frequency_days || '',
          dpr_report_count: dprCounts.get(project.id) || 0,
          wpr_report_count: wprCounts.get(project.id) || 0,
          assignments: [],
        };
        const instances = instancesByTask.get(assignment.recurring_task_id) || [];
        row.assignments.push({
          user_id: assignment.user_id,
          user_name: peopleById.get(assignment.user_id) || 'Not specified',
          role_keys: roleKeysByUserId.get(assignment.user_id) || [],
          status: submittedReportCount > 0 ||
            (instances.length && instances.every((instance) => instance.status === 'Completed'))
            ? 'Completed'
            : 'Pending',
          due_date: instances.length ? instances[instances.length - 1].due_date : null,
        });
        deliverablesById.set(assignment.deliverable_id, row);
      });
      return {
        id: project.id,
        name: project.name,
        roles,
        deliverables: [...deliverablesById.values()].sort((a, b) => a.name.localeCompare(b.name)),
      };
    });
    result.sort((a, b) => a.name.localeCompare(b.name));
    res.json(result);
  } catch (err) {
    console.error('Task deliverables report error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load task deliverables' });
  }
});

router.get('/', async (req, res) => {
  try {
    const includeInactive = ['1', 'true', 'yes'].includes(
      String(req.query.include_inactive || '').toLowerCase()
    );
    const data = await fetchProjects(true, includeInactive);
    const enriched = await Promise.all(data.map(withPeople));
    res.json(enriched);
  } catch (err) {
    console.error('List sites error:', err.message);
    res.status(500).json({ error: 'Could not load sites' });
  }
});

router.post('/', requireAdmin, async (req, res) => {
  try {
    const normalizedAssignments = normalizeDeliverableAssignments(req.body?.deliverable_assignments ?? []);
    if (normalizedAssignments.error) {
      return res.status(400).json({ error: normalizedAssignments.error });
    }
    const {
      name, client_name, project_type, location,
      start_date, expected_end_date,
      site_engineer_id: requestedSiteEngineerId, team_leader_id,
      team_leader_ids, coordinator_id, site_incharge_id,
      back_office_responsible_id, project_office_head_id, pc_id,
      description
    } = req.body || {};
    if (Array.isArray(site_incharge_id)) {
      return res.status(400).json({ error: 'Select one team leader / project head.' });
    }
    const teamLeaderResult = normalizeSitePersonIds(
      team_leader_ids,
      requestedSiteEngineerId ?? team_leader_id,
      'site engineer'
    );
    const siteInchargeResult = normalizeSitePersonIds(site_incharge_id, null, 'head name');
    if (teamLeaderResult.error || siteInchargeResult.error) {
      return res.status(400).json({ error: teamLeaderResult.error || siteInchargeResult.error });
    }
    const teamLeaderIds = teamLeaderResult.ids;
    const siteInchargeId = siteInchargeResult.ids[0];
    const assignedSiteEngineerId = teamLeaderIds[0];

    if (!name || !client_name || !project_type || !location || !start_date ||
        !project_office_head_id || !pc_id) {
      return res.status(400).json({ error: 'Please select a site engineer and head, and fill in all other required fields' });
    }
    if (!await sitePersonnelIdsExist([...teamLeaderIds, siteInchargeId])) {
      return res.status(400).json({ error: 'Select valid site personnel from the employee list.' });
    }

    const payload = {
      name, client_name, project_type, location,
      start_date, expected_end_date: expected_end_date || null,
      team_leader_id: assignedSiteEngineerId,
      team_leader_ids: teamLeaderIds,
      coordinator_id: coordinator_id || null,
      site_incharge_id: siteInchargeId,
      back_office_responsible_id: back_office_responsible_id || null,
      project_office_head_id, pc_id,
      description: description || null,
      status: 'Planning'
    };

    let { data, error } = await supabase.from('projects').insert(payload).select(SITE_SELECT).single();
    if (error && isMissingPcColumn(error) && !isMissingSitePersonnelColumns(error)) {
      const { pc_id: _drop, ...withoutPc } = payload;
      ({ data, error } = await supabase.from('projects').insert(withoutPc).select(SITE_SELECT_PERSONNEL).single());
    }
    if (error) {
      if (/projects_name_key|duplicate key|unique/i.test(error.message || '')) {
        return res.status(409).json({
          error: `Site name "${name}" already exists. Choose a different site name, or edit the existing site.`,
        });
      }
      throw error;
    }

    try {
      const taskTypeId = normalizedAssignments.assignments.length
        ? await getDeliverableTaskTypeId()
        : null;
      await saveSiteDeliverableAssignments(
        data.id,
        req.user.id,
        taskTypeId,
        normalizedAssignments.assignments
      );
    } catch (assignmentError) {
      const { error: rollbackError } = await supabase.from('projects').delete().eq('id', data.id);
      if (rollbackError) {
        console.error('Could not roll back site after deliverable assignment save failed:', rollbackError.message);
      }
      throw new Error(`Could not save deliverable assignments: ${assignmentError.message}`);
    }

    const siteRow = await withPeople(data);
    let clientLogin = null;
    try {
      const created = await createClientAccount({
        full_name: client_name,
        site_name: name,
        // Manage site people → client My Profile contacts
        head_id: assignedSiteEngineerId,
        coordinator_id: coordinator_id,
        pc_id: pc_id,
      });
      clientLogin = {
        id: created.user.id,
        username: created.user.username,
        full_name: created.user.full_name,
        generated_password: created.generated_password,
        site_name: created.user.site_name,
      };
    } catch (clientErr) {
      console.error('Auto-create client for site failed:', clientErr.message);
    }

    res.status(201).json({
      ...siteRow,
      client_login: clientLogin,
    });
  } catch (err) {
    console.error('Add site error:', err.message);
    if (isMissingSitePersonnelColumns(err)) {
      return res.status(503).json({ error: SITE_PERSONNEL_MIGRATION_ERROR });
    }
    res.status(500).json({ error: err.message || 'Could not add site' });
  }
});

router.get('/deliverables', requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_deliverables')
      .select('id, name, created_at')
      .order('name', { ascending: true });
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    console.error('List project deliverables error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load deliverables' });
  }
});

router.post('/deliverables', requireAdmin, async (req, res) => {
  try {
    const rawNames = Array.isArray(req.body?.names) ? req.body.names : [];
    const names = [...new Set(rawNames
      .map((name) => String(name || '').trim())
      .filter(Boolean))];
    if (!names.length) {
      return res.status(400).json({ error: 'Enter at least one deliverable name' });
    }

    const { data, error } = await supabase
      .from('project_deliverables')
      .insert(names.map((name) => ({ name })))
      .select('id, name, created_at');
    if (error) throw error;
    res.status(201).json(data || []);
  } catch (err) {
    console.error('Add project deliverables error:', err.message);
    res.status(500).json({ error: err.message || 'Could not add deliverables' });
  }
});

router.patch('/deliverables/:id', requireAdmin, async (req, res) => {
  try {
    const name = String(req.body?.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Enter a deliverable name' });

    const { data, error } = await supabase
      .from('project_deliverables')
      .update({ name })
      .eq('id', req.params.id)
      .select('id, name, created_at')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Deliverable not found' });
    res.json(data);
  } catch (err) {
    console.error('Update project deliverable error:', err.message);
    res.status(500).json({ error: err.message || 'Could not update deliverable' });
  }
});

router.delete('/deliverables/:id', requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_deliverables')
      .delete()
      .eq('id', req.params.id)
      .select('id')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Deliverable not found' });
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete project deliverable error:', err.message);
    res.status(500).json({ error: err.message || 'Could not delete deliverable' });
  }
});

router.get('/:id/deliverable-assignments', requireAdmin, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('project_deliverable_assignments')
      .select('deliverable_id, user_id, frequency, frequency_days, start_date, end_date, task_description, recurring_task_id')
      .eq('project_id', req.params.id);
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    console.error('List site deliverable assignments error:', err.message);
    res.status(500).json({ error: err.message || 'Could not load deliverable assignments' });
  }
});

router.patch('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const hasAssignments = Object.prototype.hasOwnProperty.call(body, 'deliverable_assignments');
    const normalizedAssignments = hasAssignments
      ? normalizeDeliverableAssignments(body.deliverable_assignments)
      : { assignments: [] };
    if (normalizedAssignments.error) {
      return res.status(400).json({ error: normalizedAssignments.error });
    }
    const allowedFields = [
      'name', 'client_name', 'project_type', 'location', 'start_date',
      'expected_end_date', 'team_leader_id', 'coordinator_id',
      'site_incharge_id', 'back_office_responsible_id',
      'project_office_head_id', 'pc_id', 'description', 'status', 'is_active'
    ];

    const updates = {};
    for (const field of allowedFields) {
      if (body[field] !== undefined) updates[field] = body[field];
    }
    if (body.back_office_responsible_id !== undefined) {
      updates.back_office_responsible_id = body.back_office_responsible_id || null;
    }
    if (body.team_leader_ids !== undefined) {
      const personnel = normalizeSitePersonIds(body.team_leader_ids, null, 'site engineer');
      if (personnel.error) return res.status(400).json({ error: personnel.error });
      updates.team_leader_ids = personnel.ids;
      updates.team_leader_id = personnel.ids[0];
    } else if (body.site_engineer_id !== undefined || body.team_leader_id !== undefined) {
      const personnel = normalizeSitePersonIds(
        undefined,
        body.site_engineer_id ?? body.team_leader_id,
        'site engineer'
      );
      if (personnel.error) return res.status(400).json({ error: personnel.error });
      updates.team_leader_ids = personnel.ids;
      updates.team_leader_id = personnel.ids[0];
    }
    if (body.site_incharge_id !== undefined) {
      if (Array.isArray(body.site_incharge_id)) {
        return res.status(400).json({ error: 'Select one team leader / project head.' });
      }
      const personnel = normalizeSitePersonIds(body.site_incharge_id, null, 'head name');
      if (personnel.error) return res.status(400).json({ error: personnel.error });
      updates.site_incharge_id = personnel.ids[0];
    }
    const changedPersonnelIds = [
      ...(updates.team_leader_ids || []),
      ...(updates.site_incharge_id ? [updates.site_incharge_id] : []),
    ];
    if (changedPersonnelIds.length && !await sitePersonnelIdsExist(changedPersonnelIds)) {
      return res.status(400).json({ error: 'Select valid site personnel from the employee list.' });
    }
    if (body.coordinator_id !== undefined) {
      updates.coordinator_id = body.coordinator_id || null;
    }
    if (updates.is_active !== undefined) {
      updates.is_active = updates.is_active === true || updates.is_active === 'true';
    }

    if (Object.keys(updates).length === 0 && !hasAssignments) {
      return res.status(400).json({ error: 'Nothing to update' });
    }

    let data;
    if (Object.keys(updates).length) {
      let { data: updated, error } = await supabase.from('projects').update(updates).eq('id', id).select(SITE_SELECT).single();
      if (error && isMissingPcColumn(error) && !isMissingSitePersonnelColumns(error)) {
        const { pc_id: _drop, ...withoutPc } = updates;
        if (!Object.keys(withoutPc).length) {
          updated = await fetchProjectById(id);
          error = null;
        } else {
          ({ data: updated, error } = await supabase.from('projects').update(withoutPc).eq('id', id).select(SITE_SELECT_PERSONNEL).single());
        }
      }
      if (error) throw error;
      data = updated;
    } else {
      data = await fetchProjectById(id);
    }
    if (!data) return res.status(404).json({ error: 'Site not found' });
    if (hasAssignments) {
      const taskTypeId = normalizedAssignments.assignments.length
        ? await getDeliverableTaskTypeId()
        : null;
      await saveSiteDeliverableAssignments(
        id,
        req.user.id,
        taskTypeId,
        normalizedAssignments.assignments
      );
    }

    res.json(await withPeople(data));
  } catch (err) {
    console.error('Update site error:', err.message);
    if (isMissingSitePersonnelColumns(err)) {
      return res.status(503).json({ error: SITE_PERSONNEL_MIGRATION_ERROR });
    }
    res.status(500).json({ error: err.message || 'Could not update site' });
  }
});

router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    const taskCount = await countLinked('tasks', 'project_id', id);
    if (taskCount > 0) {
      return res.status(409).json({
        error: `Cannot delete this site — ${taskCount} task(s) are still linked to it. Use Edit to update the site, or reassign those tasks first.`,
      });
    }

    const recCount = await countLinked('recurring_tasks', 'project_id', id);
    if (recCount > 0) {
      return res.status(409).json({
        error: `Cannot delete this site — ${recCount} recurring task(s) are still linked to it. Use Edit instead.`,
      });
    }

    const drawingCount = await countLinked('drawings', 'project_id', id);
    if (drawingCount > 0) {
      return res.status(409).json({
        error: `Cannot delete this site — ${drawingCount} drawing(s) are still linked to it. Use Edit instead.`,
      });
    }

    const { error } = await supabase.from('projects').delete().eq('id', id);
    if (error) {
      if (/foreign key|violates/i.test(error.message || '')) {
        return res.status(409).json({
          error: 'Cannot delete this site because other records still use it. Use Edit instead.',
        });
      }
      throw error;
    }
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete site error:', err.message);
    res.status(500).json({ error: err.message || 'Could not delete site' });
  }
});

module.exports = router;
