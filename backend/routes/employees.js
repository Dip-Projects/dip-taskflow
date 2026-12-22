const express = require('express');
const bcrypt = require('bcryptjs');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdminOrHr } = require('../middleware/auth');
const { onboardUserToProjectChats } = require('../lib/projectChat');

const router = express.Router();
router.use(requireAuth);
router.use(requireAdminOrHr); // admin + HR

const ALLOWED_ROLES = ['admin', 'employee', 'head', 'client', 'hr'];

// ----------------------------- helpers -----------------------------

function normalizeSiteNames(site_names, site_name) {
  const out = [];
  const add = (s) => {
    const v = String(s || '').trim();
    if (v && !out.includes(v)) out.push(v);
  };
  if (Array.isArray(site_names)) site_names.forEach(add);
  else if (typeof site_names === 'string' && site_names.trim()) {
    try {
      const parsed = JSON.parse(site_names);
      if (Array.isArray(parsed)) parsed.forEach(add);
      else add(site_names);
    } catch {
      add(site_names);
    }
  }
  add(site_name);
  return out;
}

// Turns "Jignesh Thakorbhai Lad" -> "jignesh.l" (firstname.lastinitial),
// then appends a number if that username is already taken.
function slugifyName(full_name) {
  const parts = full_name.trim().toLowerCase().split(/\s+/);
  const first = parts[0].replace(/[^a-z0-9]/g, '');
  const lastInitial = parts.length > 1 ? parts[parts.length - 1][0] : '';
  return lastInitial ? `${first}.${lastInitial}` : first;
}

async function generateUniqueUsername(full_name) {
  const base = slugifyName(full_name);
  let candidate = base;
  let suffix = 1;

  // Keep trying base, base2, base3... until we find one that's free.
  // (Loop is bounded — there's no realistic scenario with 1000s of clashes.)
  while (true) {
    const { data: existing, error } = await supabase
      .from('users')
      .select('id')
      .eq('username', candidate)
      .maybeSingle();
    if (error) throw error;
    if (!existing) return candidate;
    suffix += 1;
    candidate = `${base}${suffix}`;
  }
}

function generatePassword() {
  // 8 random alphanumeric characters — easy enough to read out/type once,
  // the employee can be asked to change it after first login if you add
  // that flow later.
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  let pwd = '';
  for (let i = 0; i < 8; i++) pwd += chars[Math.floor(Math.random() * chars.length)];
  return pwd;
}

// Attaches `reporting_head: { id, full_name }` to one or more user rows via a
// manual lookup, instead of an embedded Supabase FK-join (`users!fkey(...)`).
// The embedded-join syntax depends on knowing the exact auto-generated FK
// constraint name, which breaks silently ("Could not load employees") if it
// doesn't match — same class of issue we hit before with sites.js, fixed the
// same way there.
async function attachReportingHead(rows) {
  const list = Array.isArray(rows) ? rows : [rows];
  const headIds = [...new Set(list.map(u => u.reporting_head_id).filter(Boolean))];
  let headMap = {};
  if (headIds.length) {
    const { data: heads, error } = await supabase.from('users').select('id, full_name').in('id', headIds);
    if (error) throw error;
    (heads || []).forEach(h => { headMap[h.id] = h; });
  }
  const enriched = list.map(u => ({ ...u, reporting_head: headMap[u.reporting_head_id] || null }));
  return Array.isArray(rows) ? enriched : enriched[0];
}

// ----------------------------- list employees -----------------------------
router.get('/', async (req, res) => {
  try {
    let { data, error } = await supabase
      .from('users')
      .select('id, username, full_name, department, designation, role, is_active, can_verify, is_mis_executive, can_add_site, can_add_employee, can_add_task, can_resolve_tickets, can_upload_files, can_view_all_files, can_access_monthly_report, can_switch_office_site, can_switch_office_mdo, created_at, reporting_head_id, is_head, site_name, site_names, whatsapp_number')
      .order('created_at', { ascending: true });
    if (error && /can_upload_files|can_view_all_files|can_access_monthly_report/i.test(error.message || '')) {
      return res.status(503).json({
        error: 'Run backend/sql/add_file_report_permissions.sql in Supabase before managing file permissions.',
      });
    }
    if (error && /can_switch_office_mdo|can_add_task|can_upload_files|can_view_all_files|can_access_monthly_report/i.test(error.message || '')) {
      ({ data, error } = await supabase
        .from('users')
        .select('id, username, full_name, department, designation, role, is_active, can_verify, is_mis_executive, can_add_site, can_add_employee, can_resolve_tickets, can_upload_files, can_view_all_files, can_access_monthly_report, can_switch_office_site, created_at, reporting_head_id, is_head, site_name, site_names, whatsapp_number')
        .order('created_at', { ascending: true }));
    }
    if (error) throw error;
    res.json(await attachReportingHead(data));
  } catch (err) {
    console.error('List employees error:', err.message);
    res.status(500).json({ error: 'Could not load employees' });
  }
});

// ----------------------------- add employee -----------------------------
router.post('/', async (req, res) => {
  try {
    const {
      full_name, department, designation, role, reporting_head_id,
      is_head, site_name, site_names, whatsapp_number, password: customPassword
    } = req.body || {};

    if (!full_name || !department || !designation || !role) {
      return res.status(400).json({ error: 'Please fill in all required fields' });
    }
    if (!ALLOWED_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Role must be admin, employee, head, client, or hr' });
    }

    const username = await generateUniqueUsername(full_name);
    const password = customPassword && String(customPassword).trim()
      ? String(customPassword).trim()
      : generatePassword();
    const password_hash = await bcrypt.hash(password, 10);

    // Head = employee-level TaskFlow access + Office/Site toggle (is_head)
    // Client = portal login only (no is_head)
    const headFlag = role === 'head' ? true : !!is_head;
    const departmentFinal =
      role === 'client' && !(department || '').trim()
        ? 'Client'
        : department;
    const siteList = normalizeSiteNames(site_names, site_name);
    const primarySite = siteList[0] || null;

    let insertRole = role;
    let { data, error } = await supabase
      .from('users')
      .insert({
        username, password_hash, full_name, department: departmentFinal, designation, role: insertRole, is_active: true,
        reporting_head_id: reporting_head_id || null,
        is_head: headFlag,
        site_name: primarySite,
        site_names: siteList.length ? siteList : null,
        whatsapp_number: whatsapp_number ? String(whatsapp_number).trim() : null
      })
      .select('id, username, full_name, department, designation, role, is_active, reporting_head_id, is_head, site_name, site_names, whatsapp_number')
      .single();

    if (error && role === 'client' && /users_role_check|role/i.test(error.message || '')) {
      insertRole = 'employee';
      ({ data, error } = await supabase
        .from('users')
        .insert({
          username, password_hash, full_name, department: 'Client', designation: designation || 'Client',
          role: insertRole, is_active: true,
          reporting_head_id: reporting_head_id || null,
          is_head: false,
          site_name: primarySite,
          site_names: siteList.length ? siteList : null,
          whatsapp_number: whatsapp_number ? String(whatsapp_number).trim() : null
        })
        .select('id, username, full_name, department, designation, role, is_active, reporting_head_id, is_head, site_name, site_names, whatsapp_number')
        .single());
    }

    if (error) throw error;
    const withHead = await attachReportingHead(data);

    // Site people → auto project group chat + WhatsApp
    if (data.site_name || data.site_names) {
      await onboardUserToProjectChats(data, {
        notifyWa: true,
        assignedBy: req.user?.id || null,
      });
    }

    // Plaintext password is only ever returned here, right after creation —
    // it is not retrievable again afterwards (only the hash is stored).
    res.status(201).json({ ...withHead, generated_password: password });
  } catch (err) {
    console.error('Add employee error:', err.message);
    res.status(500).json({ error: err.message || 'Could not add employee' });
  }
});

// ----------------------------- update employee (details, status) -----------------------------
router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const body = req.body || {};
    const {
      full_name, department, designation, role, is_active, can_verify,
      is_mis_executive, can_add_site, can_add_employee, can_add_task, can_resolve_tickets,
      can_upload_files, can_view_all_files, can_access_monthly_report,
      can_switch_office_site, can_switch_office_mdo, reporting_head_id,
      is_head, site_name, site_names, whatsapp_number
    } = body;

    const asBool = (v) => {
      if (v === true || v === false) return v;
      if (v === 'true' || v === 1 || v === '1') return true;
      if (v === 'false' || v === 0 || v === '0') return false;
      return !!v;
    };

    const updates = {};
    if (full_name !== undefined) updates.full_name = full_name;
    if (department !== undefined) updates.department = department;
    if (designation !== undefined) updates.designation = designation;
    if (whatsapp_number !== undefined) {
      updates.whatsapp_number = whatsapp_number ? String(whatsapp_number).trim() : null;
    }
    if (role !== undefined) {
      if (!ALLOWED_ROLES.includes(role)) {
        return res.status(400).json({ error: 'Role must be admin, employee, head, client, or hr' });
      }
      updates.role = role;
      // Keep is_head in sync with Head role unless explicitly overridden below
      if (is_head === undefined) {
        updates.is_head = role === 'head';
      }
      if (role === 'client' && department === undefined && updates.department === undefined) {
        updates.department = 'Client';
      }
    }
    if (is_head !== undefined) updates.is_head = !!is_head;
    if (site_name !== undefined || site_names !== undefined) {
      const siteList = normalizeSiteNames(site_names, site_name);
      updates.site_name = siteList[0] || null;
      updates.site_names = siteList.length ? siteList : null;
    }
    if (is_active !== undefined) updates.is_active = asBool(is_active);
    if (can_verify !== undefined) updates.can_verify = asBool(can_verify);
    if (is_mis_executive !== undefined) updates.is_mis_executive = asBool(is_mis_executive);
    if (can_add_site !== undefined) updates.can_add_site = asBool(can_add_site);
    if (can_add_employee !== undefined) updates.can_add_employee = asBool(can_add_employee);
    if (can_add_task !== undefined) updates.can_add_task = asBool(can_add_task);
    if (can_resolve_tickets !== undefined) updates.can_resolve_tickets = asBool(can_resolve_tickets);
    if (can_upload_files !== undefined) updates.can_upload_files = asBool(can_upload_files);
    if (can_view_all_files !== undefined) updates.can_view_all_files = asBool(can_view_all_files);
    if (can_access_monthly_report !== undefined) updates.can_access_monthly_report = asBool(can_access_monthly_report);
    if (can_switch_office_site !== undefined) updates.can_switch_office_site = asBool(can_switch_office_site);
    if (can_switch_office_mdo !== undefined) updates.can_switch_office_mdo = asBool(can_switch_office_mdo);
    // reporting_head_id is optional — '' / null clears it back to "no head / top level".
    // Can't be your own reporting head — guard against that here too (frontend already excludes it).
    if (reporting_head_id !== undefined) {
      if (reporting_head_id && String(reporting_head_id) === String(id)) {
        return res.status(400).json({ error: 'An employee cannot be their own reporting head' });
      }
      updates.reporting_head_id = reporting_head_id || null;
    }

    if (Object.keys(updates).length === 0) {
      console.warn('Employee PATCH empty body keys:', Object.keys(body));
      return res.status(400).json({
        error: 'Nothing to update',
        hint: 'No recognized fields in request. Try again or hard-refresh the Permissions page.',
        received: Object.keys(body),
      });
    }

    const selectFull =
      'id, username, full_name, department, designation, role, is_active, can_verify, is_mis_executive, can_add_site, can_add_employee, can_add_task, can_resolve_tickets, can_upload_files, can_view_all_files, can_access_monthly_report, can_switch_office_site, can_switch_office_mdo, reporting_head_id, is_head, site_name, site_names, whatsapp_number';
    const selectNoMdo =
      'id, username, full_name, department, designation, role, is_active, can_verify, is_mis_executive, can_add_site, can_add_employee, can_add_task, can_resolve_tickets, can_upload_files, can_view_all_files, can_access_monthly_report, can_switch_office_site, reporting_head_id, is_head, site_name, site_names, whatsapp_number';

    let { data, error } = await supabase
      .from('users')
      .update(updates)
      .eq('id', id)
      .select(selectFull)
      .single();

    if (error && /can_add_task/i.test(error.message || '')) {
      return res.status(400).json({
        error: 'Run backend/sql/add_can_add_task.sql in Supabase, then try again.',
        hint: 'Missing users.can_add_task column',
      });
    }

    if (error && /can_upload_files|can_view_all_files|can_access_monthly_report/i.test(error.message || '')) {
      return res.status(400).json({
        error: 'Run backend/sql/add_file_report_permissions.sql in Supabase, then try again.',
      });
    }

    if (error && /can_switch_office_mdo/i.test(error.message || '')) {
      const { can_switch_office_mdo: _drop, ...withoutMdo } = updates;
      if (!Object.keys(withoutMdo).length) {
        return res.status(400).json({
          error: 'Column can_switch_office_mdo missing in database. Run the Office↔MDO SQL migration, or toggle another permission.',
        });
      }
      ({ data, error } = await supabase
        .from('users')
        .update(withoutMdo)
        .eq('id', id)
        .select(selectNoMdo)
        .single());
    }

    if (error) throw error;

    if (site_name !== undefined || site_names !== undefined) {
      await onboardUserToProjectChats(data, {
        notifyWa: true,
        assignedBy: req.user?.id || null,
      });
    }

    res.json(await attachReportingHead(data));
  } catch (err) {
    console.error('Update employee error:', err.message);
    res.status(500).json({ error: err.message || 'Could not update employee' });
  }
});

// ----------------------------- reset password -----------------------------
router.post('/:id/reset-password', async (req, res) => {
  try {
    const { id } = req.params;
    const password = generatePassword();
    const password_hash = await bcrypt.hash(password, 10);

    const { error } = await supabase.from('users').update({ password_hash }).eq('id', id);
    if (error) throw error;

    res.json({ generated_password: password });
  } catch (err) {
    console.error('Reset password error:', err.message);
    res.status(500).json({ error: 'Could not reset password' });
  }
});

// ─── Employee availability / free status ──────────────────────────────────────
// GET /api/employees/free-status
// Returns active employees from Engg. Division with their current
// task load and when they will be free. Used by the dashboard availability card.
router.get('/free-status', async (req, res) => {
  try {
    const { addWorkingHours } = require('../lib/workingHours');
    const { verificationWorkDueDate } = require('../lib/taskOverdue');

    // 1. All active, non-client employees
    const { data: employees, error: empErr } = await supabase
      .from('users')
      .select('id, full_name, department, designation, role')
      .eq('is_active', true);
    if (empErr) throw empErr;

    const teamEmps = (employees || []).filter((employee) => {
      const role = String(employee.role || '').trim().toLowerCase();
      const department = String(employee.department || '').trim().toLowerCase();
      return role !== 'client' && department === 'engg. division';
    });

    if (!teamEmps.length) return res.json([]);

    const empIds = teamEmps.map((e) => e.id);

    // 2. All open tasks assigned to those employees
    // Exclude Completed, Rejected, Verified statuses
    const [assignedResult, verificationResult] = await Promise.all([
      supabase
        .from('tasks')
        .select('id, assigned_to, status, verification_status, accepted_at, assigned_at, hours_to_complete, original_hours_to_complete, created_at, target_date, work_due_at')
        .in('assigned_to', empIds),
      supabase
        .from('tasks')
        .select('id, verifier_id, status, verification_status, verification_started_at, verification_allowed_hours, task_events')
        .in('verifier_id', empIds)
        .eq('verification_status', 'Pending Verification'),
    ]);
    const { data: tasks, error: taskErr } = assignedResult;
    if (taskErr) throw taskErr;
    const { data: verificationTasks, error: verificationErr } = verificationResult;
    if (verificationErr) throw verificationErr;

    const now = new Date();
    const ONE_HOUR_MS = 60 * 60 * 1000;

    // Group open tasks by employee — skip tasks where the employee's work is
    // already done (sent for verification or verified).
    const tasksByEmp = new Map();
    (tasks || []).forEach((t) => {
      const uid = t.assigned_to;
      const status = String(t.status || '').trim().toLowerCase();
      const verificationStatus = String(t.verification_status || '').trim().toLowerCase();
      if (['completed', 'rejected', 'verified'].includes(status)) return;
      if (['pending verification', 'verified'].includes(verificationStatus)) return;
      if (!tasksByEmp.has(uid)) tasksByEmp.set(uid, []);
      tasksByEmp.get(uid).push(t);
    });

    // Include assigned verification work. Started verifications use their
    // chosen work-hours deadline, including any leave pauses.
    const verificationsByEmp = new Map();
    (verificationTasks || []).forEach((task) => {
      if (['completed', 'rejected', 'verified'].includes(String(task.status || '').trim().toLowerCase())) return;
      const due = verificationWorkDueDate(task, now);
      if (!verificationsByEmp.has(task.verifier_id)) verificationsByEmp.set(task.verifier_id, []);
      verificationsByEmp.get(task.verifier_id).push({
        due,
      });
    });

    // Compute the real employee deadline for a single task, mirroring employeeDueDate():
    //   1. work_due_at   — stored computed deadline (most accurate)
    //   2. accepted_at + hours_to_complete (working hours)
    //   3. assigned_at  + hours_to_complete (pre-accept estimate)
    //   4. target_date   — admin-set plan date (last resort)
    //   5. end of today
    function taskDeadline(t) {
      if (t.work_due_at) {
        const d = new Date(t.work_due_at);
        if (!isNaN(d.getTime())) return d;
      }
      const hrs = Number(t.hours_to_complete) || Number(t.original_hours_to_complete) || 0;
      const start = t.accepted_at || t.assigned_at || t.created_at;
      if (hrs > 0 && start) {
        return addWorkingHours(start, hrs);
      }
      if (t.target_date) {
        const targetDate = String(t.target_date);
        const d = /^\d{4}-\d{2}-\d{2}$/.test(targetDate)
          ? new Date(`${targetDate}T18:30:00+05:30`)
          : new Date(targetDate);
        if (!isNaN(d.getTime())) return d;
      }
      // Default: end of today (IST 18:30)
      const todayParts = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).formatToParts(now);
      const part = (type) => todayParts.find((item) => item.type === type)?.value;
      const todayIst = `${part('year')}-${part('month')}-${part('day')}`;
      return new Date(`${todayIst}T18:30:00+05:30`);
    }

    const result = teamEmps.map((emp) => {
      const openTasks = tasksByEmp.get(emp.id) || [];
      const verificationWork = verificationsByEmp.get(emp.id) || [];
      const activeVerifications = verificationWork.filter((verification) => verification.due);
      const hasUnstartedVerification = verificationWork.some((verification) => !verification.due);

      if (openTasks.length === 0 && verificationWork.length === 0) {
        return {
          id: emp.id,
          full_name: emp.full_name,
          department: emp.department || '',
          designation: emp.designation || '',
          status: 'free',
          free_at: null,
          open_task_count: 0,
          next_free_label: 'Free now',
        };
      }

      // Latest deadline across all open tasks = when the employee will finally be free
      let latestFreeMs = Number.NEGATIVE_INFINITY;
      openTasks.forEach((t) => {
        const due = taskDeadline(t);
        if (due.getTime() > latestFreeMs) latestFreeMs = due.getTime();
      });
      activeVerifications.forEach((verification) => {
        if (verification.due.getTime() > latestFreeMs) latestFreeMs = verification.due.getTime();
      });

      const freeAt = Number.isFinite(latestFreeMs) ? new Date(latestFreeMs) : null;
      const msUntilFree = freeAt ? freeAt.getTime() - now.getTime() : null;

      let status, next_free_label;

      if (hasUnstartedVerification) {
        status = 'busy';
        next_free_label = 'Verification pending';
      } else if (msUntilFree <= 0) {
        // An unresolved task remains active after its deadline; do not report
        // the employee as free just because the planned deadline has passed.
        status = 'busy';
        next_free_label = 'Overdue task';
      } else if (msUntilFree <= ONE_HOUR_MS) {
        status = 'soon';
        const minLeft = Math.round(msUntilFree / 60000);
        next_free_label = minLeft <= 5 ? 'Almost free' : `~${minLeft} min`;
      } else {
        status = 'busy';
        const minLeft = Math.round(msUntilFree / 60000);
        const hLeft = Math.floor(minLeft / 60);
        const mLeft = minLeft % 60;
        next_free_label = mLeft > 0 ? `~${hLeft}h ${mLeft}m` : `~${hLeft}h`;
      }

      return {
        id: emp.id,
        full_name: emp.full_name,
        department: emp.department || '',
        designation: emp.designation || '',
        status,
        free_at: freeAt?.toISOString() || null,
        open_task_count: openTasks.length + verificationWork.length,
        next_free_label,
      };
    });

    // Sort: free → soon → busy, then alphabetically
    result.sort((a, b) => {
      const order = { free: 0, soon: 1, busy: 2 };
      const diff = (order[a.status] ?? 3) - (order[b.status] ?? 3);
      return diff !== 0 ? diff : a.full_name.localeCompare(b.full_name);
    });

    res.json(result);
  } catch (err) {
    console.error('GET /employees/free-status error:', err);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
