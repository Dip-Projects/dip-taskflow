const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth } = require('../middleware/auth');
const {
  collapseAssignedSiteProjects,
  getSiteScopeProjects,
  normalizeSiteKey,
  siteNamesMatch,
} = require('../lib/siteHierarchy');

const router = express.Router();
const SITE_FILES_BUCKET = 'site-files';
router.use(requireAuth);

function isClientUser(user) {
  const role = String(user?.role || '').toLowerCase().trim();
  const dept = String(user?.department || '').toLowerCase().trim();
  return role === 'client' || dept === 'client';
}

async function requireClient(req, res, next) {
  if (!isClientUser(req.user)) {
    return res.status(403).json({ error: 'This area is for client logins only' });
  }
  try {
    const { data, error } = await supabase
      .from('users')
      .select('id, is_active, role, department')
      .eq('id', req.user.id)
      .maybeSingle();
    if (error) throw error;
    if (!data || data.is_active === false) {
      return res.status(401).json({ error: 'This client account is inactive. Contact office.' });
    }
    if (!isClientUser(data)) {
      return res.status(403).json({ error: 'This area is for client logins only' });
    }
    next();
  } catch (err) {
    console.error('requireClient:', err.message);
    return res.status(500).json({ error: 'Could not verify client access' });
  }
}

router.use(requireClient);

function parseSiteNames(raw) {
  if (!raw) return [];
  if (Array.isArray(raw)) return raw.filter(Boolean);
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      parsed = null;
    }
    if (Array.isArray(parsed)) return parsed.filter(Boolean);

    if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
      return (
        trimmed
          .slice(1, -1)
          .match(/("(?:[^"\\]|\\.)*"|[^,]+)/g)
          ?.map((s) => s.replace(/^"|"$/g, '').trim())
          .filter(Boolean) || []
      );
    }
    return [trimmed].filter(Boolean);
  }
  return [];
}

function uniqueSiteNames(names) {
  const sites = [];
  const seen = new Set();
  for (const raw of names || []) {
    const s = String(raw || '').trim();
    const key = s.toLowerCase();
    if (!key || seen.has(key)) continue;
    seen.add(key);
    sites.push(s);
  }
  return sites;
}

function namesMatch(a, b) {
  return siteNamesMatch(a, b);
}

function rowMatchesSite(value, aliases) {
  return (aliases || []).some((a) => namesMatch(value, a));
}

function isMorningDpr(report) {
  return String(report?.report_type || '').trim().toLowerCase() === 'morning';
}

/** Resolve only the selected project and its explicitly linked child projects. */
async function resolveSiteScope(siteName) {
  const aliases = uniqueSiteNames([
    siteName,
    String(siteName || '').replace(/\s+project\s*$/i, '').trim(),
  ]);
  const projectIds = [];

  const { data: projects, error: projectsError } = await supabase
    .from('projects')
    .select('id, name, parent_site_id');
  if (projectsError) throw projectsError;
  const selectedProject = (projects || []).find((project) =>
    String(project.id) === String(siteName) ||
    aliases.some((alias) => normalizeSiteKey(project.name) === normalizeSiteKey(alias))
  );
  getSiteScopeProjects(projects || [], selectedProject).forEach((project) => {
    aliases.push(project.name);
    if (project.id) {
      aliases.push(project.id);
      projectIds.push(project.id);
    }
  });

  return {
    aliases: uniqueSiteNames(aliases),
    projectIds: [...new Set(projectIds)],
  };
}

function parseJson(value, fallback) {
  if (value == null) return fallback;
  if (typeof value === 'string') {
    try {
      return JSON.parse(value);
    } catch {
      return fallback;
    }
  }
  return value;
}

function siteFilePublicUrl(siteName, storagePath) {
  const rawPath = String(storagePath || '').trim().replace(/^\/+/, '');
  if (!rawPath) return null;
  if (/^https?:\/\//i.test(rawPath)) return rawPath;

  const sitePrefix = String(siteName || 'site')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63) || 'site';
  const alreadyPrefixed = rawPath === sitePrefix ||
    rawPath.startsWith(`${sitePrefix}/`) ||
    /^[a-z0-9-]+\/(?:19|20)\d{2}\//i.test(rawPath);
  const objectPath = alreadyPrefixed
    ? rawPath
    : `${sitePrefix}/${rawPath}`;
  return supabase.storage.from(SITE_FILES_BUCKET).getPublicUrl(objectPath).data?.publicUrl || null;
}

async function fetchAllQueryRows(createQuery) {
  const rows = [];
  const pageSize = 1000;
  for (let offset = 0; ; offset += pageSize) {
    const { data, error } = await createQuery().range(offset, offset + pageSize - 1);
    if (error) throw error;
    const page = Array.isArray(data) ? data : [];
    rows.push(...page);
    if (page.length < pageSize) return rows;
  }
}

function extractDprPhotos(payload) {
  const p = parseJson(payload, null);
  if (!p || typeof p !== 'object') return [];
  const bags = [
    p.photos,
    p.checklistPhotos,
    p.checklist_photos,
    p.workProgressPhotos,
    p.visitPhotos,
    p.visit_photos,
  ];
  const out = [];
  for (const bag of bags) {
    if (!Array.isArray(bag)) continue;
    for (const photo of bag) {
      if (!photo) continue;
      if (typeof photo === 'string') out.push({ url: photo });
      else out.push(photo);
    }
  }
  return out;
}

function isWprDrawingImage(type) {
  return String(type || '').toLowerCase() === 'graphical';
}

async function loadDrawingsForScope(projectIds, aliases) {
  try {
    const { data, error } = await supabase
      .from('drawings')
      .select('id, project_id, drawing_date, file_urls, file_paths, created_at, category, sub_cat_1, sub_cat_2, sub_cat_3, remarks, revision')
      .order('created_at', { ascending: false });
    if (error) throw error;
    const idSet = new Set((projectIds || []).map(String));
    const rows = (data || []).filter((d) => idSet.has(String(d.project_id)));
    if (idSet.size) return rows;

    const { data: withProj } = await supabase
      .from('drawings')
      .select('id, project_id, drawing_date, file_urls, file_paths, created_at, category, sub_cat_1, sub_cat_2, sub_cat_3, remarks, revision, project:projects!drawings_project_id_fkey(id, name)')
      .order('created_at', { ascending: false });
    return (withProj || []).filter(
      (d) => rowMatchesSite(d.project?.name, aliases)
    );
  } catch (err) {
    console.error('client drawings:', err.message);
    if (!(projectIds || []).length) return [];
    const { data } = await supabase
      .from('drawings')
      .select('id, project_id, drawing_date, file_urls, created_at, category, sub_cat_1, sub_cat_2, sub_cat_3, remarks, revision')
      .in('project_id', projectIds)
      .order('created_at', { ascending: false });
    return data || [];
  }
}

function drawingFileUrl(file) {
  if (!file) return null;
  if (typeof file === 'string') return file;
  return file.url || file.publicUrl || file.public_url || null;
}

/** Only sites assigned on the client login — never every project. */
async function loadClientSites(userId, jwtUser) {
  const { data: dbUser } = await supabase
    .from('users')
    .select('id, username, full_name, role, department, designation, site_name, site_names')
    .eq('id', userId)
    .maybeSingle();

  const u = dbUser || jwtUser || {};
  const assignedSites = uniqueSiteNames([
    u.site_name,
    ...parseSiteNames(u.site_names),
  ]);

  let sites = assignedSites;
  let projects = [];
  if (assignedSites.length) {
    const { data, error } = await supabase
      .from('projects')
      .select('id, name, parent_site_id, client_name, location, status')
      .neq('is_active', false)
      .order('name');
    if (error) throw error;
    const allowed = new Set(assignedSites.map(normalizeSiteKey));
    const assignedProjects = (data || []).filter((project) =>
      allowed.has(normalizeSiteKey(project.name))
    );
    projects = collapseAssignedSiteProjects(assignedProjects);
    sites = uniqueSiteNames(assignedProjects.map((project) => project.name));
  }

  return { user: u, sites, projects };
}

async function assertSite(req, siteName) {
  const { sites } = await loadClientSites(req.user.id, req.user);
  const ok = sites.some((s) => namesMatch(s, siteName) || String(s).toLowerCase() === String(siteName || '').toLowerCase());
  if (!ok) {
    const err = new Error('This site is not assigned to your login');
    err.status = 403;
    throw err;
  }
  return sites;
}

router.get('/portal', async (req, res) => {
  try {
    const { user, sites, projects } = await loadClientSites(req.user.id, req.user);
    res.json({
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: 'client',
        department: user.department || 'Client',
        designation: user.designation || 'Client',
        site_name: sites[0] || '',
        site_names: sites,
      },
      sites,
      projects,
    });
  } catch (err) {
    console.error('client portal:', err.message);
    res.status(500).json({ error: err.message || 'Could not load client portal' });
  }
});

router.get('/overview', async (req, res) => {
  try {
    const siteName = String(req.query.site || '').trim();
    if (!siteName) return res.json({ dpr: 0, wpr: 0, photos: 0 });
    await assertSite(req, siteName);
    const { aliases } = await resolveSiteScope(siteName);

    const { data: dprAll, error: dprErr } = await supabase
      .from('dpr_reports')
      .select('id, site, report_type');
    if (dprErr) throw dprErr;
    const dprRows = (dprAll || []).filter(
      (r) => rowMatchesSite(r.site, aliases) && !isMorningDpr(r)
    );
    let dprPhotoCount = 0;
    if (dprRows.length) {
      const { data: dprPayloads, error: dprPayloadErr } = await supabase
        .from('dpr_reports')
        .select('id, payload')
        .in('id', dprRows.map((r) => r.id));
      if (dprPayloadErr) throw dprPayloadErr;
      const payloadById = Object.fromEntries(
        (dprPayloads || []).map((r) => [r.id, r.payload]),
      );
      dprPhotoCount = dprRows.reduce(
        (count, row) => count + extractDprPhotos(payloadById[row.id]).length,
        0,
      );
    }

    const { data: wprAll, error: wprErr } = await supabase
      .from('wpr_reports')
      .select('id, site_name');
    if (wprErr) throw wprErr;
    const wprRows = (wprAll || []).filter((r) => rowMatchesSite(r.site_name, aliases));
    const wprIds = (wprRows || []).map((w) => w.id);
    let wprPhotoCount = 0;
    if (wprIds.length) {
      const { data: wprImages, error: wprImagesErr } = await supabase
        .from('wpr_images')
        .select('image_type, public_url, storage_path')
        .in('wpr_report_id', wprIds);
      if (wprImagesErr) throw wprImagesErr;
      wprPhotoCount = (wprImages || []).filter(
        (image) =>
          !isWprDrawingImage(image.image_type) &&
          (image.public_url || image.storage_path),
      ).length;
    }

    res.json({
      dpr: dprRows.length,
      wpr: wprIds.length,
      photos: dprPhotoCount + wprPhotoCount,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get('/media-tree', async (req, res) => {
  try {
    const siteName = String(req.query.site || '').trim();
    if (!siteName) return res.json({ dates: [] });
    await assertSite(req, siteName);
    const { aliases, projectIds } = await resolveSiteScope(siteName);

    const [{ data: dprAll }, { data: wprAll }] = await Promise.all([
      supabase.from('dpr_reports').select('id, date, payload, site, report_type, created_at'),
      supabase.from('wpr_reports').select('id, report_date, created_at, site_name'),
    ]);
    const dprRows = (dprAll || []).filter(
      (r) => rowMatchesSite(r.site, aliases) && !isMorningDpr(r)
    );
    const wprRows = (wprAll || []).filter((r) => rowMatchesSite(r.site_name, aliases));
    let monthlyRows = [];
    try {
      const { data: monthlyAll } = await supabase
        .from('monthly_reports')
        .select('id, created_at, project_name, site_name');
      monthlyRows = (monthlyAll || []).filter(
        (r) => rowMatchesSite(r.project_name, aliases) || rowMatchesSite(r.site_name, aliases)
      );
    } catch (_) {
      monthlyRows = [];
    }
    const drawingRows = await loadDrawingsForScope(projectIds, aliases);
    const wprIds = (wprRows || []).map((w) => w.id);
    let imgDates = [];
    if (wprIds.length) {
      const { data } = await supabase
        .from('wpr_images')
        .select('created_at, image_type')
        .in('wpr_report_id', wprIds);
      imgDates = (data || []).map((r) => r.created_at);
    }
    const dprPhotoDates = (dprRows || []).flatMap((r) => {
      const photos = extractDprPhotos(r.payload);
      return photos.length ? photos.map(() => r.created_at || r.date) : [];
    });
    const { data: siteDocuments, error: siteDocumentsError } = await supabase
      .from('site_documents')
      .select('site_name, document_date, created_at');
    if (siteDocumentsError) throw siteDocumentsError;
    const siteDocumentRows = (siteDocuments || []).filter((r) => rowMatchesSite(r.site_name, aliases));
    const dates = [
      ...(dprRows || []).map((r) => r.date),
      ...(wprRows || []).map((r) => r.created_at || r.report_date),
      ...imgDates,
      ...dprPhotoDates,
      ...(drawingRows || []).map((d) => d.created_at),
      ...(monthlyRows || []).map((r) => r.created_at),
      ...siteDocumentRows.map((r) => r.document_date || r.created_at),
    ].filter(Boolean);
    res.json({ dates });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get('/media', async (req, res) => {
  try {
    const siteName = String(req.query.site || '').trim();
    if (!siteName) return res.json({ dprs: [], wprs: [], photos: [], drawings: [], monthlies: [], siteDocuments: [] });
    await assertSite(req, siteName);
    const { aliases, projectIds } = await resolveSiteScope(siteName);

    const dprLite = await fetchAllQueryRows(() =>
      supabase
        .from('dpr_reports')
        .select('id, site, engineer, report_type, date, pdf_url, created_at')
        .order('date', { ascending: false })
        .order('id', { ascending: false })
    );
    const dprMatched = (dprLite || []).filter(
      (r) => rowMatchesSite(r.site, aliases) && !isMorningDpr(r)
    );
    const dprPayloadRows = [];
    for (let offset = 0; offset < dprMatched.length; offset += 100) {
      const ids = dprMatched.slice(offset, offset + 100).map((report) => report.id);
      const { data, error } = await supabase
        .from('dpr_reports')
        .select('id, payload')
        .in('id', ids);
      if (error) throw error;
      dprPayloadRows.push(...(data || []));
    }
    const payloadById = Object.fromEntries(dprPayloadRows.map((row) => [row.id, row.payload]));
    const dprData = dprMatched.map((report) => ({
      ...report,
      payload: payloadById[report.id],
    }));

    const wprAll = await fetchAllQueryRows(() =>
      supabase
        .from('wpr_reports')
        .select('id, site_name, engineer_name, report_date, report_number, presentation_url, created_at')
        .order('report_date', { ascending: false })
        .order('id', { ascending: false })
    );
    const wprData = (wprAll || []).filter((r) => rowMatchesSite(r.site_name, aliases));

    const wprIds = (wprData || []).map((w) => w.id);
    let wprPhotoRows = [];
    for (let offset = 0; offset < wprIds.length; offset += 100) {
      const ids = wprIds.slice(offset, offset + 100);
      const imgData = await fetchAllQueryRows(() =>
        supabase
          .from('wpr_images')
          .select('id, wpr_report_id, image_type, public_url, storage_path, caption, created_at')
          .in('wpr_report_id', ids)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
      );
      const wprById = Object.fromEntries((wprData || []).map((w) => [w.id, w]));
      wprPhotoRows.push(...(imgData || [])
        .filter((p) => p.public_url || p.storage_path)
        .map((p) => {
          const parent = wprById[p.wpr_report_id];
          return {
            ...p,
            source: 'wpr',
            public_url: p.public_url || siteFilePublicUrl(parent?.site_name, p.storage_path),
            fallback_url: siteFilePublicUrl(parent?.site_name, p.storage_path),
            created_at: p.created_at || parent?.created_at || parent?.report_date,
            actual_created_at: p.created_at,
            image_type: isWprDrawingImage(p.image_type) ? 'graphical' : 'photos',
          };
        }));
    }

    const dprPhotoRows = (dprData || []).flatMap((report) => {
      const payload = parseJson(report?.payload, {});
      const reportDate = payload?.date || report.date || report.created_at;
      return extractDprPhotos(payload).map((photo, photoIndex) => {
        const storagePath = photo.storagePath || photo.storage_path || null;
        return {
          id: `${report.id}-${photoIndex}`,
          dpr_report_id: report.id,
          public_url: photo.supabaseUrl || photo.publicUrl || photo.public_url || photo.url ||
            siteFilePublicUrl(report.site, storagePath),
          fallback_url: siteFilePublicUrl(report.site, storagePath),
          storage_path: storagePath,
          caption: photo.caption || '',
          created_at: reportDate,
          actual_created_at: reportDate,
          source: 'dpr',
          image_type: 'photos',
        };
      });
    });

    const drawingData = await loadDrawingsForScope(projectIds, aliases);

    const { data: siteDocumentRows, error: siteDocumentsError } = await supabase
      .from('site_documents')
      .select('id, site_name, folder_type_id, folder_type, document_date, info, file_urls, uploaded_by, created_at')
      .order('created_at', { ascending: false });
    if (siteDocumentsError) throw siteDocumentsError;
    const siteDocuments = (siteDocumentRows || []).filter((r) => rowMatchesSite(r.site_name, aliases));

    let monthlies = [];
    try {
      const { data: monthlyAll, error: monthlyErr } = await supabase
        .from('monthly_reports')
        .select('id, month, year, project_name, site_name, folder_url, folder_path, file_count, created_at, submitted_by_name')
        .order('created_at', { ascending: false });
      if (monthlyErr) throw monthlyErr;
      monthlies = (monthlyAll || []).filter(
        (r) => rowMatchesSite(r.project_name, aliases) || rowMatchesSite(r.site_name, aliases)
      );
    } catch (err) {
      console.error('client monthlies:', err.message);
      monthlies = [];
    }

    res.json({
      dprs: dprData || [],
      wprs: wprData || [],
      photos: [...wprPhotoRows, ...dprPhotoRows],
      drawings: drawingData || [],
      monthlies,
      siteDocuments,
    });
  } catch (err) {
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get('/site-profile', async (req, res) => {
  try {
    const siteName = String(req.query.site || '').trim();
    if (!siteName) return res.json(null);
    await assertSite(req, siteName);
    const { data: details, error: detailsError } = await supabase
      .from('site_details')
      .select(
        'site_name, client_name, head_name, head_contact_no, incharge_name, incharge_contact_no, pc_name, pc_contact_no, status, site_image_url, job_no'
      )
      .ilike('site_name', siteName)
      .maybeSingle();

    if (detailsError) throw detailsError;

    const projectColumns =
      'name, client_name, location, status, team_leader_id, coordinator_id, site_incharge_id, pc_id';
    let { data: project, error: projectError } = await supabase
      .from('projects')
      .select(projectColumns)
      .neq('is_active', false)
      .ilike('name', siteName)
      .maybeSingle();
    if (projectError && /pc_id/i.test(projectError.message || '')) {
      ({ data: project, error: projectError } = await supabase
        .from('projects')
        .select('name, client_name, location, status, team_leader_id, coordinator_id, site_incharge_id')
        .neq('is_active', false)
        .ilike('name', siteName)
        .maybeSingle());
    }
    if (projectError) throw projectError;

    if (!details && !project) return res.json(null);

    let contacts = {};
    if (project) {
      const ids = [...new Set([
        project.site_incharge_id,
        project.team_leader_id,
        project.coordinator_id,
        project.pc_id,
      ].filter(Boolean))];
      let usersById = new Map();
      let siteUsersById = new Map();
      if (ids.length) {
        const [
          { data: people, error: peopleError },
          { data: sitePeople, error: sitePeopleError },
        ] = await Promise.all([
          supabase
            .from('users')
            .select('id, full_name, username, designation, whatsapp_number')
            .in('id', ids),
          supabase
            .from('site_user_details')
            .select('id, username, name, role')
            .in('id', ids),
        ]);
        if (peopleError) throw peopleError;
        if (sitePeopleError) throw sitePeopleError;
        usersById = new Map((people || []).map((person) => [person.id, person]));
        siteUsersById = new Map((sitePeople || []).map((person) => [person.id, person]));
      }

      const personFor = (id) => {
        if (!id) return null;
        const user = usersById.get(id);
        const siteUser = siteUsersById.get(id);
        if (!user && !siteUser) return null;
        return {
          name: siteUser?.name || user?.full_name || user?.username || siteUser?.username || null,
          designation: siteUser?.role || user?.designation || null,
          phone: user?.whatsapp_number || null,
        };
      };
      const siteEngineer  = personFor(project.team_leader_id);
      const siteIncharge  = personFor(project.site_incharge_id);
      const coordinator   = personFor(project.coordinator_id);
      const processController = personFor(project.pc_id);

      // Deduplicate: if the same person holds multiple roles, keep only the
      // first occurrence in priority order (Head → Site Incharge → Coordinator → PC).
      const usedIds = new Set();
      const pickPerson = (id, person) => {
        if (!id || !person || usedIds.has(id)) return null;
        usedIds.add(id);
        return person;
      };
      const pickedHead       = pickPerson(project.team_leader_id, siteEngineer);
      const pickedIncharge   = pickPerson(project.site_incharge_id, siteIncharge);
      const pickedCoord      = pickPerson(project.coordinator_id,   coordinator);
      const pickedPc         = pickPerson(project.pc_id,            processController);

      contacts = {
        // Head (team leader)
        head_name:        pickedHead?.name        || details?.head_name        || null,
        head_contact_no:  pickedHead?.phone       || details?.head_contact_no  || null,
        head_designation: pickedHead?.designation || null,
        // Site Incharge
        incharge_name:        pickedIncharge?.name        || details?.incharge_name        || null,
        incharge_contact_no:  pickedIncharge?.phone       || details?.incharge_contact_no  || null,
        incharge_designation: pickedIncharge?.designation || null,
        // Coordinator
        coordinator_name:        pickedCoord?.name        || null,
        coordinator_contact_no:  pickedCoord?.phone       || null,
        coordinator_designation: pickedCoord?.designation || null,
        // PC
        pc_name:        pickedPc?.name        || details?.pc_name        || null,
        pc_contact_no:  pickedPc?.phone       || details?.pc_contact_no  || null,
        pc_designation: pickedPc?.designation || null,
      };
    }

    res.json({
      ...(details || {}),
      ...(project
        ? {
            site_name: details?.site_name || project.name,
            client_name: details?.client_name || project.client_name,
            location: project.location,
            status: project.status || details?.status,
          }
        : {}),
      ...contacts,
    });
  } catch (err) {
    console.error('client site profile:', err.message);
    res.status(err.status || 500).json({ error: err.message });
  }
});

router.get('/site-team', async (req, res) => {
  try {
    const siteName = String(req.query.site || '').trim();
    if (!siteName) return res.json({ date: null, engineers: [] });
    await assertSite(req, siteName);
    const { aliases } = await resolveSiteScope(siteName);
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('team_leader_id, site_incharge_id')
      .neq('is_active', false)
      .ilike('name', siteName)
      .maybeSingle();
    if (projectError) throw projectError;
    const headId = project?.site_incharge_id || project?.team_leader_id || null;

    const { data: users, error: usersError } = await supabase
      .from('users')
      .select('id, username, full_name, role, department, designation, is_head, site_name, site_names, is_active, whatsapp_number')
      .eq('is_active', true);
    if (usersError) throw usersError;

    const team = (users || []).filter((user) => {
      const department = String(user.department || '').trim().toLowerCase();
      if (
        isClientUser(user)
        || user.is_head
        || (headId && user.id === headId)
        || department !== 'site engineer'
      ) return false;
      const assignedSites = uniqueSiteNames([
        user.site_name,
        ...parseSiteNames(user.site_names),
      ]);
      return assignedSites.some((assignedSite) => rowMatchesSite(assignedSite, aliases));
    });

    const today = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Kolkata',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date());
    const fromDate = new Date(`${today}T00:00:00.000Z`);
    fromDate.setUTCDate(fromDate.getUTCDate() - 6);
    const from = fromDate.toISOString().slice(0, 10);
    const usernames = [...new Set(team.map((user) => user.username).filter(Boolean))];

    let attendance = [];
    if (usernames.length) {
      const { data, error } = await supabase
        .from('attendance')
        .select('user_name, date, clock_in, clock_out, status, clock_in_status')
        .in('user_name', usernames)
        .gte('date', from)
        .lte('date', today)
        .order('date', { ascending: false });
      if (error) throw error;
      attendance = data || [];
    }

    const attendanceByUser = new Map();
    attendance.forEach((row) => {
      const key = String(row.user_name || '').trim().toLowerCase();
      if (!key) return;
      if (!attendanceByUser.has(key)) attendanceByUser.set(key, []);
      attendanceByUser.get(key).push(row);
    });

    const engineers = team.map((user) => {
      const rows = attendanceByUser.get(String(user.username || '').trim().toLowerCase()) || [];
      const todayRow = rows.find((row) => String(row.date).slice(0, 10) === today);
      const checkedInDays = new Set(rows.filter((row) => !!row.clock_in).map((row) => String(row.date).slice(0, 10)));
      const lateDays = new Set(rows.filter(
        (row) => !!row.clock_in && String(row.clock_in_status || '').toLowerCase() === 'late'
      ).map((row) => String(row.date).slice(0, 10)));
      return {
        name: user.full_name || user.username || 'Site staff',
        designation: user.designation || user.role || user.department || 'Site staff',
        phone: user.whatsapp_number || null,
        is_head: !!user.is_head,
        attendance_status: !todayRow
          ? 'not_checked_in'
          : !todayRow.clock_in
            ? 'no_check_in'
            : String(todayRow.clock_in_status || '').toLowerCase() === 'late'
              ? 'late'
              : 'present',
        clock_in: todayRow?.clock_in || null,
        checked_in_days: checkedInDays.size,
        late_days: lateDays.size,
      };
    }).sort((a, b) => Number(b.is_head) - Number(a.is_head) || a.name.localeCompare(b.name));

    res.json({ date: today, from, engineers });
  } catch (err) {
    console.error('client site team:', err.message);
    res.status(err.status || 500).json({ error: err.message || 'Could not load site team' });
  }
});


module.exports = router;
