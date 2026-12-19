const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin } = require('../middleware/auth');
const {
  createClientAccount,
  normalizeClientSites,
  contactsFromPeopleIds,
  upsertSiteContacts,
} = require('../lib/createClientAccount');

const router = express.Router();
router.use(requireAuth);
router.use(requireAdmin);

function isClientRow(u) {
  const role = String(u.role || '').toLowerCase();
  const dept = String(u.department || '').toLowerCase();
  return role === 'client' || dept === 'client';
}

function parseSiteNames(client) {
  const names = [];
  const add = (value) => {
    const name = String(value || '').trim();
    if (name && !names.some((existing) => existing.toLowerCase() === name.toLowerCase())) names.push(name);
  };
  if (Array.isArray(client.site_names)) client.site_names.forEach(add);
  else if (typeof client.site_names === 'string' && client.site_names.trim()) {
    try {
      const parsed = JSON.parse(client.site_names);
      if (Array.isArray(parsed)) parsed.forEach(add);
      else add(client.site_names);
    } catch {
      add(client.site_names);
    }
  }
  add(client.site_name);
  return names;
}

async function loadSiteDetailsForSites(siteNames) {
  const byKey = {};
  if (!(siteNames || []).length) return byKey;
  const { data } = await supabase
    .from('site_details')
    .select('site_name, client_name, head_name, head_contact_no, incharge_name, incharge_contact_no, pc_name, pc_contact_no');
  (data || []).forEach((row) => {
    const key = String(row.site_name || '').trim().toLowerCase();
    if (key) byKey[key] = row;
  });
  return byKey;
}

function matchSiteDetails(byKey, siteName) {
  const key = String(siteName || '').trim().toLowerCase();
  if (!key) return null;
  if (byKey[key]) return byKey[key];
  const hit = Object.entries(byKey).find(([k]) => k.includes(key) || key.includes(k));
  return hit ? hit[1] : null;
}

router.get('/', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id, username, full_name, department, designation, role, is_active, site_name, site_names, created_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    const clients = (data || []).filter(isClientRow);
    const allSiteNames = clients.flatMap(parseSiteNames);
    const detailsBySite = await loadSiteDetailsForSites(allSiteNames);
    res.json(clients.map((client) => {
      const site_contacts_by_site = parseSiteNames(client).map((site_name) => ({
        site_name,
        ...(matchSiteDetails(detailsBySite, site_name) || {}),
      }));
      return {
        ...client,
        site_contacts: matchSiteDetails(detailsBySite, client.site_name),
        site_contacts_by_site,
      };
    }));
  } catch (err) {
    console.error('List clients error:', err.message);
    res.status(500).json({ error: 'Could not load clients' });
  }
});

router.get('/site-contacts', async (req, res) => {
  try {
    const site = String(req.query.site || '').trim();
    if (!site) return res.json(null);
    const { data } = await supabase
      .from('site_details')
      .select('site_name, client_name, head_name, head_contact_no, incharge_name, incharge_contact_no, pc_name, pc_contact_no')
      .ilike('site_name', site)
      .maybeSingle();
    res.json(data || null);
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load contacts' });
  }
});

router.post('/', async (req, res) => {
  try {
    const created = await createClientAccount(req.body || {});
    res.status(201).json({
      ...created.user,
      site_contacts: created.site_contacts,
      generated_password: created.generated_password,
    });
  } catch (err) {
    console.error('Add client error:', err.message);
    res.status(err.statusCode || 500).json({ error: err.message || 'Could not add client' });
  }
});

router.patch('/:id', async (req, res) => {
  try {
    const { id } = req.params;
    const {
      full_name, site_name, is_active,
      head_id, coordinator_id, pc_id,
    } = req.body || {};

    const { data: existing, error: exErr } = await supabase
      .from('users')
      .select('id, username, full_name, department, designation, role, is_active, site_name, site_names')
      .eq('id', id)
      .maybeSingle();
    if (exErr) throw exErr;
    if (!existing || !isClientRow(existing)) {
      return res.status(404).json({ error: 'Client not found' });
    }

    if (Array.isArray(req.body?.sites)) {
      const assignments = normalizeClientSites({ sites: req.body.sites });
      const clientName = full_name === undefined ? existing.full_name : String(full_name).trim();
      if (!clientName) {
        return res.status(400).json({ error: 'Client name is required' });
      }
      const contactsBySite = await Promise.all(assignments.map(async (assignment) => ({
        site_name: assignment.site_name,
        contacts: await contactsFromPeopleIds(assignment),
      })));
      if (contactsBySite.some(({ contacts }) => !contacts.head_name || !contacts.incharge_name || !contacts.pc_name)) {
        return res.status(400).json({ error: 'Selected Head, Coordinator and PC must be valid employees' });
      }
      const { data: updated, error } = await supabase
        .from('users')
        .update({
          full_name: clientName,
          department: 'Client',
          designation: existing.designation || 'Client',
          site_name: assignments[0].site_name,
          site_names: assignments.map((site) => site.site_name),
        })
        .eq('id', id)
        .select('id, username, full_name, department, designation, role, is_active, site_name, site_names')
        .single();
      if (error) throw error;

      for (const { site_name: assignedSite, contacts } of contactsBySite) {
        await upsertSiteContacts(assignedSite, updated.full_name, contacts);
      }
      return res.json({
        ...updated,
        site_contacts: contactsBySite[0].contacts,
        site_contacts_by_site: contactsBySite.map(({ site_name: assignedSite, contacts }) => ({
          site_name: assignedSite,
          ...contacts,
        })),
      });
    }

    const updates = {};
    if (full_name !== undefined) updates.full_name = String(full_name).trim();
    if (is_active !== undefined) updates.is_active = !!is_active;
    if (site_name !== undefined) {
      const site = String(site_name || '').trim();
      if (!site) return res.status(400).json({ error: 'Please select the project / site' });
      updates.site_name = site;
      updates.site_names = [site];
    }
    if (full_name !== undefined || site_name !== undefined) {
      updates.department = 'Client';
      updates.designation = existing.designation || 'Client';
    }

    let data = existing;
    if (Object.keys(updates).length) {
      const { data: updated, error } = await supabase
        .from('users')
        .update(updates)
        .eq('id', id)
        .select('id, username, full_name, department, designation, role, is_active, site_name, site_names')
        .single();
      if (error) throw error;
      data = updated;
    }

    const site = data.site_name;
    const touchingPeople = head_id !== undefined || coordinator_id !== undefined || pc_id !== undefined;
    if (touchingPeople) {
      if (!head_id || !coordinator_id || !pc_id) {
        return res.status(400).json({ error: 'Please select Head, Coordinator and PC' });
      }
      const contacts = await contactsFromPeopleIds({ head_id, coordinator_id, pc_id });
      await upsertSiteContacts(site, data.full_name, contacts);
      return res.json({ ...data, site_contacts: contacts });
    }

    if (full_name !== undefined || site_name !== undefined) {
      const detailsBySite = await loadSiteDetailsForSites([site]);
      const prev = matchSiteDetails(detailsBySite, site) || {};
      await upsertSiteContacts(site, data.full_name, {
        head_name: prev.head_name,
        head_contact_no: prev.head_contact_no,
        incharge_name: prev.incharge_name,
        incharge_contact_no: prev.incharge_contact_no,
        pc_name: prev.pc_name,
        pc_contact_no: prev.pc_contact_no,
      });
    }

    res.json(data);
  } catch (err) {
    console.error('Update client error:', err.message);
    res.status(err.statusCode || 500).json({ error: err.message || 'Could not update client' });
  }
});

module.exports = router;
