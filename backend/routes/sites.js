const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const { createClientAccount } = require('../lib/createClientAccount');
const { getDayInterval, parseWeeklyDayFrequency } = require('../lib/recurringSchedule');

const router = express.Router();
router.use(requireAuth);

const SITE_SELECT_BASE = `
  id, name, client_name, project_type, location, start_date, expected_end_date,
  status, description, created_at,
  team_leader_id, coordinator_id, site_incharge_id,
  back_office_responsible_id, project_office_head_id,
  parent_site_id, is_active
`;
const SITE_SELECT = `${SITE_SELECT_BASE}, pc_id`;

function isMissingPcColumn(err) {
  return /pc_id/i.test(String(err?.message || err?.details || ''));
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
  let { data, error } = await build(SITE_SELECT);
  if (error && isMissingPcColumn(error)) {
    ({ data, error } = await build(SITE_SELECT_BASE));
  }
  if (error) throw error;
  return data || [];
}

async function fetchProjectById(id) {
  let { data, error } = await supabase.from('projects').select(SITE_SELECT).eq('id', id).maybeSingle();
  if (error && isMissingPcColumn(error)) {
    ({ data, error } = await supabase.from('projects').select(SITE_SELECT_BASE).eq('id', id).maybeSingle());
  }
  if (error) throw error;
  return data;
}

async function withPeople(row) {
  if (!row) return row;
  const ids = [
    row.team_leader_id,
    row.coordinator_id,
    row.site_incharge_id,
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
      coordinator_id, site_incharge_id,
      back_office_responsible_id, project_office_head_id, pc_id,
      description
    } = req.body || {};
    const assignedSiteEngineerId = requestedSiteEngineerId ?? team_leader_id;

    if (!name || !client_name || !project_type || !location || !start_date ||
        !assignedSiteEngineerId || !site_incharge_id ||
        !project_office_head_id || !pc_id) {
      return res.status(400).json({ error: 'Please select a site engineer and head, and fill in all other required fields' });
    }

    const payload = {
      name, client_name, project_type, location,
      start_date, expected_end_date: expected_end_date || null,
      team_leader_id: assignedSiteEngineerId, coordinator_id: coordinator_id || null, site_incharge_id,
      back_office_responsible_id: back_office_responsible_id || null,
      project_office_head_id, pc_id,
      description: description || null,
      status: 'Planning'
    };

    let { data, error } = await supabase.from('projects').insert(payload).select(SITE_SELECT).single();
    if (error && isMissingPcColumn(error)) {
      const { pc_id: _drop, ...withoutPc } = payload;
      ({ data, error } = await supabase.from('projects').insert(withoutPc).select(SITE_SELECT_BASE).single());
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
    if (body.site_engineer_id !== undefined && body.team_leader_id === undefined) {
      updates.team_leader_id = body.site_engineer_id;
    }
    if ((body.site_engineer_id !== undefined || body.team_leader_id !== undefined) &&
        !updates.team_leader_id) {
      return res.status(400).json({ error: 'Site engineer is required' });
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
      if (error && isMissingPcColumn(error)) {
        const { pc_id: _drop, ...withoutPc } = updates;
        if (!Object.keys(withoutPc).length) {
          updated = await fetchProjectById(id);
          error = null;
        } else {
          ({ data: updated, error } = await supabase.from('projects').update(withoutPc).eq('id', id).select(SITE_SELECT_BASE).single());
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
