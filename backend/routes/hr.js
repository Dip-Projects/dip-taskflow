const express = require('express');
const multer = require('multer');
const crypto = require('crypto');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin, requireAdminOrHr, isHrUser } = require('../middleware/auth');
const { addDaysISO, intersectDateRange, subtractDateRange } = require('../lib/officeCalendarRanges');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024 } });

const BUCKET = 'documents';
const RECRUIT_PATH = 'hr/_meta/recruitments.json';
const DOCS_META_PATH = 'hr/_meta/employee_documents.json';
const INSURANCE_PATH = 'hr/_meta/insurances.json';
const PROFILES_PATH = 'hr/_meta/employee_profiles.json';
const REMINDER_LOG_PATH = 'hr/_meta/reminder_log.json';
const HR_STAFF_PATH = 'hr/_meta/hr_employees.json';
const JOINING_FORMS_PATH = 'hr/_meta/joining_forms.json';
const CVS_PATH = 'hr/_meta/cvs.json';
const CANDIDATES_PATH = 'hr/_meta/candidate_applications.json';
const CV_ROLES = [
  'Site Engineer',
  'Coordinator',
  'Head',
  'Site Incharge',
  'Jr Site Engineer',
  'Senior Site Engineer',
  'Jr Interior',
  'Sr Interior',
  'MIS',
  'PC',
  'EA',
  'Estimator',
  'Senior Estimator',
  'Jr Estimator',
  'Sales Executive',
  'QC Engineer',
];

const CV_LOCATIONS = ['Surat', 'Out of Surat', 'Out of State'];
const CV_EXPERIENCE = ['Fresher', 'Experience'];

const DOC_FIELD_NAMES = [
  'cv',
  'aadhaar_file',
  'pan_file',
  'photo',
  'bank_details',
  'salary_slip',
  'education_certs',
];

const publicDocsUpload = upload.fields([
  { name: 'cv', maxCount: 1 },
  { name: 'aadhaar_file', maxCount: 1 },
  { name: 'pan_file', maxCount: 1 },
  { name: 'photo', maxCount: 1 },
  { name: 'bank_details', maxCount: 1 },
  { name: 'salary_slip', maxCount: 1 },
  { name: 'education_certs', maxCount: 8 },
]);

/** HR-only master lists (not TaskFlow users) */
const HR_DEPARTMENTS = [
  'Engg. Division',
  'MDO OFFICE',
  'PMC',
  'Sales',
  'Accounts',
  'HR',
  'Admin',
  'General',
];

const HR_DESIGNATIONS = [
  'Site Engineer',
  'Site Incharge',
  'Site Head',
  'SITE HEAD',
  'Team lead',
  'Coordinator',
  'Site Co-ordinater',
  'Office Head',
  'Estimator',
  'Sr Estimator',
  'JR.ESTIMATOR',
  'Jr. Estimator',
  'MIS',
  'EA',
  'Sales Executive',
  'Process Controller',
  'Staff',
];

const RECRUIT_STATUSES = [
  'Request Received',
  'Post Create',
  'Post Live',
  'Shortlist',
  'Interview Lined Up',
  'Interview Done',
  'Offer Extended',
  'Approved',
  'Hired',
  'Rejected',
];

function isWalkInCandidate(row) {
  if (!row || typeof row !== 'object') return false;
  if (row.kind === 'requirement' || row.source === 'office_requirement') return false;
  if (row.source === 'public_qr' || row.application) return true;
  return false;
}

/** Move legacy walk-in rows out of recruitments.json into candidate_applications.json. */
async function migrateWalkInCandidates() {
  const recruitRaw = await readJson(RECRUIT_PATH, []);
  const recruitList = Array.isArray(recruitRaw) ? recruitRaw : [];
  const walkIns = recruitList.filter(isWalkInCandidate);
  if (!walkIns.length) {
    const existing = await readJson(CANDIDATES_PATH, []);
    return Array.isArray(existing) ? existing : [];
  }

  const candRaw = await readJson(CANDIDATES_PATH, []);
  const candidates = Array.isArray(candRaw) ? candRaw : [];
  const ids = new Set(candidates.map((c) => c.id));
  for (const row of walkIns) {
    if (!ids.has(row.id)) {
      candidates.push(row);
      ids.add(row.id);
    }
  }
  candidates.sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || '')));
  await writeJson(CANDIDATES_PATH, candidates);

  const requirements = recruitList.filter((r) => !isWalkInCandidate(r));
  await writeJson(RECRUIT_PATH, requirements);
  return candidates;
}

function isHead(user) {
  if (!user) return false;
  if (user.role === 'admin' || user.role === 'head' || user.is_head) return true;
  const blob = `${user.role || ''} ${user.designation || ''} ${user.department || ''}`.toLowerCase();
  return /\bhead\b|project head|team lead/.test(blob);
}

function canHrOrAdmin(user) {
  return user?.role === 'admin' || isHrUser(user);
}

/** Timeline entry when recruitment status is set / changed */
function statusHistoryEntry({ from = null, to, by = null, by_name = 'System', note = '' } = {}) {
  return {
    from: from || null,
    to: String(to || '').trim() || 'Request Received',
    at: new Date().toISOString(),
    by,
    by_name: by_name || 'System',
    note: String(note || '').trim(),
  };
}

function ensureStatusHistory(row, actor) {
  if (Array.isArray(row.status_history) && row.status_history.length) return row.status_history;
  return [
    statusHistoryEntry({
      from: null,
      to: row.status || 'Request Received',
      by: row.submitted_by || actor?.id || null,
      by_name: row.submitted_by_name || actor?.full_name || actor?.username || 'System',
      note: 'Created',
    }),
  ];
}

async function ensureBucket() {
  const { data: existing } = await supabase.storage.getBucket(BUCKET);
  if (existing) return;
  const { error } = await supabase.storage.createBucket(BUCKET, {
    public: true,
    fileSizeLimit: '50MB',
  });
  if (error && !/already exists/i.test(error.message || '')) throw error;
}

async function readJson(path, fallback, opts = {}) {
  const strict = !!opts.strict;
  await ensureBucket();
  // Authenticated fetch with no-store — public CDN was serving a stale empty cvs.json.
  let sawMissing = false;
  try {
    const base = String(process.env.SUPABASE_URL || '').replace(/\/$/, '');
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_KEY || '';
    if (base && key) {
      const url = `${base}/storage/v1/object/${BUCKET}/${path.split('/').map(encodeURIComponent).join('/')}?t=${Date.now()}`;
      const res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${key}`,
          apikey: key,
          'Cache-Control': 'no-cache',
        },
        cache: 'no-store',
      });
      if (res.status === 404) sawMissing = true;
      else if (res.ok) {
        const text = await res.text();
        try {
          return JSON.parse(text);
        } catch (err) {
          if (strict) throw err;
        }
      } else if (strict && res.status >= 500) {
        throw new Error(`Storage read failed (${res.status}) for ${path}`);
      }
    }
  } catch (err) {
    if (strict && !sawMissing) throw err;
  }
  if (sawMissing) return fallback;
  const { data, error } = await supabase.storage.from(BUCKET).download(path);
  if (error) {
    if (/not found|404/i.test(error.message || '')) return fallback;
    if (strict) throw error;
    return fallback;
  }
  const text = await data.text();
  try {
    return JSON.parse(text);
  } catch (err) {
    if (strict) throw err;
    return fallback;
  }
}

function joiningFormFilePath(id) {
  return `hr/_meta/joining_forms/${id}.json`;
}

/**
 * Each submission is its own file first, then merged into the index.
 * A failed index read must not rewrite the index as [] and wipe older forms.
 */
async function saveJoiningForm(form) {
  await writeJson(joiningFormFilePath(form.id), form);
  let lastErr = null;
  for (let attempt = 0; attempt < 5; attempt += 1) {
    let forms;
    try {
      forms = await readJson(JOINING_FORMS_PATH, [], { strict: true });
    } catch (err) {
      lastErr = err;
      continue;
    }
    if (!Array.isArray(forms)) {
      lastErr = new Error('joining forms index is not a list');
      continue;
    }
    if (!forms.some((f) => f && f.id === form.id)) forms.unshift(form);
    try {
      await writeJson(JOINING_FORMS_PATH, forms);
      const check = await readJson(JOINING_FORMS_PATH, null, { strict: true });
      if (Array.isArray(check) && check.some((f) => f && f.id === form.id)) {
        return { indexed: true };
      }
    } catch (err) {
      lastErr = err;
    }
  }
  console.error('joining form index merge failed:', lastErr && lastErr.message);
  return { indexed: false, error: lastErr };
}

async function loadJoiningFormRecord(id) {
  if (!id) return null;
  const forms = await readJson(JOINING_FORMS_PATH, []);
  const hit = (forms || []).find((f) => f && f.id === id);
  if (hit) return hit;
  const single = await readJson(joiningFormFilePath(id), null);
  return single && single.id ? single : null;
}

async function writeJson(path, value) {
  await ensureBucket();
  const body = Buffer.from(JSON.stringify(value, null, 2), 'utf8');
  const { error } = await supabase.storage.from(BUCKET).upload(path, body, {
    contentType: 'application/json',
    upsert: true,
    cacheControl: '0',
  });
  if (error) throw error;
}

function uid() {
  return `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function safeSeg(s) {
  return String(s || 'unknown')
    .trim()
    .replace(/[^\w\s.-]/g, '')
    .replace(/\s+/g, '_')
    .slice(0, 80) || 'unknown';
}

function makeToken() {
  return crypto.randomBytes(24).toString('hex');
}

function isClientStaff(row) {
  const blob = `${row?.department || ''} ${row?.designation || ''} ${row?.role || ''} ${row?.username || ''}`.toLowerCase();
  return /\bclient\b/.test(blob);
}

function tokenKey(raw) {
  return String(raw || '').trim().replace(/[^a-f0-9]/gi, '').toLowerCase();
}

async function findOnboardTarget(token) {
  const clean = tokenKey(token);
  if (!clean || clean.length < 16) return null;
  const staff = await readJson(HR_STAFF_PATH, []);
  const hrIdx = staff.findIndex((r) => tokenKey(r.onboard_token) === clean);
  if (hrIdx >= 0) {
    return { kind: 'hr_only', staff, hrIdx, profiles: null, profileIdx: -1 };
  }
  const profiles = await readJson(PROFILES_PATH, []);
  const profileIdx = profiles.findIndex((r) => tokenKey(r.onboard_token) === clean);
  if (profileIdx >= 0) {
    return { kind: 'system', staff: null, hrIdx: -1, profiles, profileIdx };
  }
  return null;
}

function parseMaybeJson(v, fallback) {
  if (v == null || v === '') return fallback;
  if (typeof v === 'object') return v;
  try {
    return JSON.parse(String(v));
  } catch {
    return fallback;
  }
}

async function uploadOneFile(file, folder) {
  if (!file) return null;
  await ensureBucket();
  const path = `${folder}/${uid()}_${safeSeg(file.originalname)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, file.buffer, {
    contentType: file.mimetype || 'application/octet-stream',
    upsert: true,
  });
  if (error) throw error;
  const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path);
  return {
    path,
    url: urlData.publicUrl,
    name: file.originalname,
    mime: file.mimetype,
    size: file.size,
  };
}

async function collectUploadedDocs(files, folder) {
  const out = {};
  if (!files) return out;
  for (const key of DOC_FIELD_NAMES) {
    const arr = files[key];
    if (!arr?.length) continue;
    if (key === 'education_certs') {
      out[key] = [];
      for (const f of arr) {
        out[key].push(await uploadOneFile(f, folder));
      }
    } else {
      out[key] = await uploadOneFile(arr[0], folder);
    }
  }
  return out;
}

/** Case/spacing/middle-name tolerant name key */
function normNameKey(s) {
  return String(s || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
}

function nameTokens(s) {
  return String(s || '')
    .toUpperCase()
    .replace(/[^A-Z\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length > 1);
}

function editDist(a, b) {
  const m = a.length;
  const n = b.length;
  if (Math.abs(m - n) > 3) return 99;
  const dp = Array.from({ length: m + 1 }, () => new Array(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;
  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      dp[i][j] =
        a[i - 1] === b[j - 1]
          ? dp[i - 1][j - 1]
          : 1 + Math.min(dp[i - 1][j], dp[i][j - 1], dp[i - 1][j - 1]);
    }
  }
  return dp[m][n];
}

function softTokenEqual(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  if (a.startsWith(b) || b.startsWith(a) || a.includes(b) || b.includes(a)) return true;
  if (a.length >= 4 && b.length >= 4 && editDist(a, b) <= 2) return true;
  return false;
}

/** Fuzzy score 0–100 for DOB / staff matching */
function nameMatchScore(a, b) {
  const na = normNameKey(a);
  const nb = normNameKey(b);
  if (!na || !nb) return 0;
  if (na === nb) return 100;
  if (na.includes(nb) || nb.includes(na)) return 92;
  const ta = nameTokens(a);
  const tb = nameTokens(b);
  if (!ta.length || !tb.length) return 0;
  const firstClose = softTokenEqual(ta[0], tb[0]);
  const lastClose = softTokenEqual(ta[ta.length - 1], tb[tb.length - 1]);
  if (firstClose && lastClose) return 88;
  if (lastClose && firstClose === false && softTokenEqual(ta[0].slice(0, 4), tb[0].slice(0, 4))) return 82;
  let hit = 0;
  ta.forEach((t) => {
    if (tb.some((u) => softTokenEqual(t, u))) hit += 1;
  });
  return Math.round((hit / Math.max(ta.length, tb.length)) * 85);
}

function findBestProfile(name, userId, profiles) {
  let best = null;
  let score = 0;
  for (const p of profiles) {
    if (!p.dob && !p.whatsapp_number) continue;
    if (userId && p.employee_id && p.employee_id === userId) return { profile: p, score: 100 };
    const s = nameMatchScore(name, p.employee_name);
    if (s > score) {
      score = s;
      best = p;
    }
  }
  if (score >= 70) return { profile: best, score };
  return { profile: null, score: 0 };
}

/** Cron auth (no JWT) — before requireAuth */
function cronAuthorized(req) {
  const secret = process.env.CRON_SECRET || '';
  const hdr = req.headers.authorization || '';
  return (
    (secret && hdr === `Bearer ${secret}`) ||
    (secret && req.query.secret === secret) ||
    (secret && req.headers['x-cron-secret'] === secret) ||
    (!secret && process.env.VERCEL !== '1')
  );
}

async function handleInsuranceCron(req, res) {
  try {
    if (!cronAuthorized(req)) return res.status(401).json({ error: 'Unauthorized cron' });
    const { runHrAlertReminders } = require('../lib/insuranceReminders');
    // Daily auto: birthday + insurance → HR WhatsApp (no button click)
    const result = await runHrAlertReminders({ force: false });
    res.json(result);
  } catch (err) {
    console.error('HR alerts WA cron:', err.message);
    res.status(500).json({ error: err.message || 'Cron failed' });
  }
}

/** Cron auth (no JWT) — before requireAuth */
router.post('/cron/insurance-whatsapp', handleInsuranceCron);
router.get('/cron/insurance-whatsapp', handleInsuranceCron);

/**
 * Public signed upload (apply / onboard) — browser PUTs file to Supabase,
 * so Vercel body limit does not block CVs / scans.
 * Only paths under hr/applications/, hr/joining/, or hr/cvs/ are allowed.
 */
router.post('/public/signed-upload', async (req, res) => {
  try {
    const path = String(req.body?.path || '').replace(/^\/+/, '');
    if (!path || !/^hr\/(applications|joining|cvs)\//.test(path)) {
      return res.status(400).json({ error: 'Invalid upload path' });
    }
    if (path.includes('..') || path.includes('\\')) {
      return res.status(400).json({ error: 'Invalid upload path' });
    }
    await ensureBucket();
    const { data, error } = await supabase.storage
      .from(BUCKET)
      .createSignedUploadUrl(path, { upsert: true });
    if (error) {
      console.error('public signed-upload:', error.message);
      return res.status(500).json({ error: error.message });
    }
    const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(path);
    res.json({
      bucket: BUCKET,
      path: data.path || path,
      token: data.token,
      signedUrl: data.signedUrl,
      publicUrl: urlData.publicUrl,
    });
  } catch (err) {
    console.error('public signed-upload:', err.message);
    res.status(500).json({ error: err.message || 'Could not prepare upload' });
  }
});

function publicDocsUploadMaybe(req, res, next) {
  const ct = String(req.headers['content-type'] || '');
  if (ct.includes('multipart/form-data')) {
    return publicDocsUpload(req, res, (err) => {
      if (err) {
        const msg =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'File too large (max 25MB). Try a smaller PDF/image.'
            : err.message || 'Upload parse failed';
        return res.status(400).json({ error: msg });
      }
      next();
    });
  }
  next();
}

function docsFromBodyMeta(raw) {
  const src = typeof raw === 'string' ? parseMaybeJson(raw, {}) : raw || {};
  const out = {};
  for (const key of DOC_FIELD_NAMES) {
    const v = src[key];
    if (!v) continue;
    if (key === 'education_certs' && Array.isArray(v)) {
      out[key] = v
        .filter((f) => f && f.path && f.url)
        .map((f) => ({
          path: String(f.path),
          url: String(f.url),
          name: String(f.name || 'file'),
          mime: f.mime || null,
          size: f.size || null,
        }));
    } else if (v.path && v.url) {
      out[key] = {
        path: String(v.path),
        url: String(v.url),
        name: String(v.name || 'file'),
        mime: v.mime || null,
        size: v.size || null,
      };
    }
  }
  return out;
}

async function mirrorJoiningDocs({ docs, empKey, name, department, designation, now }) {
  const docMeta = await readJson(DOCS_META_PATH, []);
  const docEntries = [];
  const pushDoc = (docType, file) => {
    if (!file?.url) return;
    docEntries.push({
      id: uid(),
      employee_id: empKey,
      employee_name: name,
      department: department || 'General',
      designation: designation || 'Staff',
      doc_type: docType,
      title: file.name || docType,
      category: docType,
      file_name: file.name,
      file_path: file.path,
      file_url: file.url,
      uploaded_by: null,
      uploaded_by_name: 'Employee QR form',
      source: 'joining_qr',
      created_at: now,
    });
  };
  pushDoc('CV', docs.cv);
  pushDoc('Aadhaar', docs.aadhaar_file);
  pushDoc('PAN', docs.pan_file);
  pushDoc('Photo', docs.photo);
  pushDoc('Bank details', docs.bank_details);
  pushDoc('Salary slip', docs.salary_slip);
  (docs.education_certs || []).forEach((f) => pushDoc('Education certificate', f));
  if (docEntries.length) {
    await writeJson(DOCS_META_PATH, [...docEntries, ...docMeta]);
  }
  return docEntries.length;
}

/**
 * Public candidate application (QR / interview walk-in) — no login.
 * Required: name, mobile. Rest optional + file uploads.
 * Prefer JSON + pre-uploaded docs (signed URL); multipart still works for small files.
 */
router.post('/public/apply', publicDocsUploadMaybe, async (req, res) => {
  try {
    const body = req.body || {};
    const name = String(body.full_name || body.candidate_name || '').trim();
    const phone = String(body.mobile || body.phone || '').replace(/\D/g, '');
    const aadhaar = String(body.aadhaar || body.aadhaar_id || '').replace(/\D/g, '');
    if (!name) return res.status(400).json({ error: 'Full name is required' });
    if (phone.length < 10) return res.status(400).json({ error: 'Valid mobile number is required' });

    let docs = docsFromBodyMeta(body.documents);
    if (!docs.cv && req.files?.cv?.length) {
      docs = await collectUploadedDocs(req.files, `hr/applications/${uid()}`);
    }
    if (!docs.cv) return res.status(400).json({ error: 'Updated CV is required' });
    const education = parseMaybeJson(body.education, []);
    const sources = parseMaybeJson(body.sources, []);
    if (typeof body.sources === 'string' && !body.sources.trim().startsWith('[')) {
      sources.length = 0;
      String(body.sources)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
        .forEach((s) => sources.push(s));
    }

    const application = {
      form_date: String(body.form_date || '').trim(),
      full_name: name,
      father_name: String(body.father_name || '').trim(),
      position_applied: String(body.position_applied || body.role_applied || '').trim(),
      dob: String(body.dob || '').trim(),
      gender: String(body.gender || '').trim(),
      marital_status: String(body.marital_status || '').trim(),
      native_place: String(body.native_place || '').trim(),
      mobile: phone,
      alternate_number: String(body.alternate_number || '').trim(),
      current_address: String(body.current_address || '').trim(),
      permanent_address: String(body.permanent_address || '').trim(),
      email: String(body.email || '').trim(),
      aadhaar,
      pan: String(body.pan || '').trim(),
      sources,
      source_other: String(body.source_other || '').trim(),
      education,
      current_organization: String(body.current_organization || '').trim(),
      current_designation: String(body.current_designation || '').trim(),
      total_experience: String(body.total_experience || '').trim(),
      current_ctc: String(body.current_ctc || '').trim(),
      expected_ctc: String(body.expected_ctc || '').trim(),
      notice_period: String(body.notice_period || '').trim(),
      reason_for_change: String(body.reason_for_change || '').trim(),
      documents: docs,
      declaration: body.declaration === 'true' || body.declaration === true,
    };

    const row = {
      id: uid(),
      candidate_name: name,
      role_applied: application.position_applied,
      phone,
      email: application.email,
      aadhaar,
      notes: '',
      status: 'Request Received',
      pipeline_step: 'Request Received',
      interview_at: null,
      interview_notes: '',
      cv_url: docs.cv?.url || null,
      cv_path: docs.cv?.path || null,
      application,
      source: 'public_qr',
      submitted_by: null,
      submitted_by_name: 'Walk-in / QR Apply',
      status_history: [
        statusHistoryEntry({
          from: null,
          to: 'Request Received',
          by: null,
          by_name: 'Walk-in / QR Apply',
          note: 'Application submitted',
        }),
      ],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const list = await readJson(CANDIDATES_PATH, []);
    const candidates = Array.isArray(list) ? list : [];
    candidates.unshift(row);
    await writeJson(CANDIDATES_PATH, candidates);

    // Also strip any legacy copy from recruitments if id somehow overlaps
    try {
      await migrateWalkInCandidates();
    } catch (_) {
      /* non-fatal */
    }

    // Mirror all apply-form docs into HR Documents vault:
    // Recruitment → Role → Candidate name
    const now = row.created_at;
    const roleLabel = application.position_applied || 'Applicant';
    const docMeta = await readJson(DOCS_META_PATH, []);
    const docEntries = [];
    const pushDoc = (docType, file) => {
      if (!file?.url) return;
      docEntries.push({
        id: uid(),
        employee_id: row.id,
        employee_name: name,
        department: 'Recruitment',
        designation: roleLabel,
        doc_type: docType,
        title: file.name || docType,
        category: docType,
        file_name: file.name,
        file_path: file.path,
        file_url: file.url,
        uploaded_by: null,
        uploaded_by_name: 'Recruitment QR apply',
        source: 'recruitment_apply',
        recruitment_id: row.id,
        created_at: now,
      });
    };
    pushDoc('CV', docs.cv);
    pushDoc('Aadhaar', docs.aadhaar_file);
    pushDoc('PAN', docs.pan_file);
    pushDoc('Photo', docs.photo);
    pushDoc('Bank details', docs.bank_details);
    pushDoc('Salary slip', docs.salary_slip);
    (docs.education_certs || []).forEach((f) => pushDoc('Education certificate', f));
    if (docEntries.length) {
      await writeJson(DOCS_META_PATH, [...docEntries, ...docMeta]);
    }

    res.status(201).json({
      ok: true,
      id: row.id,
      message: 'Application submitted successfully',
      documents_saved: docEntries.length,
    });
  } catch (err) {
    console.error('public apply:', err.message);
    res.status(500).json({ error: err.message || 'Could not submit application' });
  }
});

/** Prefill name for employee joining form (token from HR Employees QR) */
router.get('/public/onboard/:token', async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    if (!token) return res.status(400).json({ error: 'Invalid link' });
    const hit = await findOnboardTarget(token);
    if (!hit) return res.status(404).json({ error: 'Link expired or invalid' });

    if (hit.kind === 'hr_only') {
      const row = hit.staff[hit.hrIdx];
      if (row.joining_form_submitted_at) {
        return res.json({
          ok: true,
          already_submitted: true,
          full_name: row.full_name,
          designation: row.designation,
          department: row.department,
        });
      }
      return res.json({
        ok: true,
        already_submitted: false,
        full_name: row.full_name,
        designation: row.designation || '',
        department: row.department || '',
        email: row.email || '',
        phone: row.whatsapp_number || '',
        departments: HR_DEPARTMENTS,
      });
    }

    const row = hit.profiles[hit.profileIdx];
    if (row.joining_form_submitted_at) {
      return res.json({
        ok: true,
        already_submitted: true,
        full_name: row.employee_name,
        designation: row.designation,
        department: row.department,
      });
    }
    res.json({
      ok: true,
      already_submitted: false,
      full_name: row.employee_name || '',
      designation: row.designation || '',
      department: row.department || '',
      email: row.email || '',
      phone: row.whatsapp_number || '',
      departments: HR_DEPARTMENTS,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load form' });
  }
});

/** Employee joining details + docs (no login). PDF is for HR only — not returned here. */
router.post('/public/onboard/:token', publicDocsUploadMaybe, async (req, res) => {
  try {
    const token = String(req.params.token || '').trim();
    const hit = await findOnboardTarget(token);
    if (!hit) return res.status(404).json({ error: 'Link expired or invalid' });

    const target =
      hit.kind === 'hr_only' ? hit.staff[hit.hrIdx] : hit.profiles[hit.profileIdx];
    const body = req.body || {};
    if (target.joining_form_submitted_at) {
      const extraDocs = docsFromBodyMeta(body.documents);
      const existing = await loadJoiningFormRecord(target.joining_form_id);
      let documentsSaved = 0;
      if (existing && Object.keys(extraDocs).length) {
        const prevCerts = (existing.documents && existing.documents.education_certs) || [];
        const nextCerts = extraDocs.education_certs || [];
        const seen = new Set(prevCerts.map((f) => f && f.path).filter(Boolean));
        existing.documents = {
          ...(existing.documents || {}),
          ...extraDocs,
          education_certs: [
            ...prevCerts,
            ...nextCerts.filter((f) => f && f.path && !seen.has(f.path)),
          ],
        };
        await saveJoiningForm(existing);
        documentsSaved = await mirrorJoiningDocs({
          docs: extraDocs,
          empKey:
            hit.kind === 'hr_only' ? hit.staff[hit.hrIdx].id : target.employee_id || target.id,
          name: existing.employee_name || target.full_name || target.employee_name || 'Employee',
          department: existing.department || target.department || 'General',
          designation: existing.designation || target.designation || 'Staff',
          now: new Date().toISOString(),
        });
      }
      return res.json({
        ok: true,
        already_submitted: true,
        message: 'Form already submitted. Thank you.',
        documents_saved: documentsSaved,
      });
    }

    const name = String(
      body.employee_name ||
        body.full_name ||
        target.full_name ||
        target.employee_name ||
        ''
    ).trim();
    const phone = String(body.contact_number || body.mobile || body.phone || '').replace(/\D/g, '');
    const aadhaar = String(body.aadhaar || body.aadhaar_id || '').replace(/\D/g, '');
    if (!name) return res.status(400).json({ error: 'Employee name is required' });
    if (phone.length < 10) return res.status(400).json({ error: 'Valid mobile / contact number is required' });
    if (aadhaar.length < 12) return res.status(400).json({ error: 'Valid Aadhaar (12 digits) is required' });

    const empKey =
      hit.kind === 'hr_only' ? hit.staff[hit.hrIdx].id : target.employee_id || target.id;
    let docs = docsFromBodyMeta(body.documents);
    if (!Object.keys(docs).length && req.files) {
      docs = await collectUploadedDocs(req.files, `hr/joining/${empKey}`);
    }
    const now = new Date().toISOString();
    const designation = String(body.designation || target.designation || '').trim() || 'Staff';
    const department =
      String(body.department || target.department || '').trim() || 'General';

    const form = {
      id: uid(),
      staff_id: hit.kind === 'hr_only' ? hit.staff[hit.hrIdx].id : null,
      employee_id: hit.kind === 'system' ? target.employee_id || null : null,
      employee_name: name,
      full_address: String(body.full_address || '').trim(),
      contact_number: phone,
      email: String(body.email || body.emailid || '').trim(),
      aadhaar,
      pan: String(body.pan || '').trim(),
      birth_date: String(body.birth_date || body.dob || '').trim(),
      education_institute: String(body.education_institute || body.education || '').trim(),
      total_experience: String(body.total_experience || '').trim(),
      experience_in_dip: String(body.experience_in_dip || '').trim(),
      marital_status: String(body.marital_status || '').trim(),
      health_conditions: String(body.health_conditions || '').trim(),
      emergency_address: String(body.emergency_address || '').trim(),
      emergency_contact: String(body.emergency_contact || '').trim(),
      emergency_relationship: String(body.emergency_relationship || '').trim(),
      designation,
      department,
      documents: docs,
      submitted_at: now,
    };

    const savedForm = await saveJoiningForm(form);
    if (!savedForm.indexed) {
      console.warn('Joining form stored as its own file; index merge pending', form.id);
    }

    if (hit.kind === 'hr_only') {
      const row = hit.staff[hit.hrIdx];
      row.full_name = name;
      row.whatsapp_number = phone;
      row.email = form.email || row.email;
      row.dob = form.birth_date || row.dob;
      row.department = department;
      row.designation = designation || row.designation;
      row.joining_form_id = form.id;
      row.joining_form_submitted_at = now;
      row.updated_at = now;
      await writeJson(HR_STAFF_PATH, hit.staff);

      const profiles = await readJson(PROFILES_PATH, []);
      const pIdx = profiles.findIndex((p) => p.hr_staff_id === row.id);
      const prof = {
        id: pIdx >= 0 ? profiles[pIdx].id : uid(),
        hr_staff_id: row.id,
        employee_id: profiles[pIdx]?.employee_id || null,
        employee_name: name,
        dob: form.birth_date || null,
        whatsapp_number: phone,
        aadhaar,
        pan: form.pan,
        designation,
        department,
        joining_form_id: form.id,
        joining_form_submitted_at: now,
        updated_at: now,
      };
      if (pIdx >= 0) profiles[pIdx] = { ...profiles[pIdx], ...prof };
      else profiles.push(prof);
      await writeJson(PROFILES_PATH, profiles);
    } else {
      const row = hit.profiles[hit.profileIdx];
      row.employee_name = name;
      row.whatsapp_number = phone;
      row.email = form.email || row.email || '';
      row.dob = form.birth_date || row.dob || null;
      row.aadhaar = aadhaar;
      row.pan = form.pan;
      row.department = department;
      row.designation = designation || row.designation || '';
      row.joining_form_id = form.id;
      row.joining_form_submitted_at = now;
      row.updated_at = now;
      await writeJson(PROFILES_PATH, hit.profiles);
    }

    // Mirror into HR Documents vault (same shape as POST /documents)
    const docMeta = await readJson(DOCS_META_PATH, []);
    const docEntries = [];
    const pushDoc = (docType, file) => {
      if (!file?.url) return;
      docEntries.push({
        id: uid(),
        employee_id: empKey,
        employee_name: name,
        department: department || 'General',
        designation: designation || 'Staff',
        doc_type: docType,
        title: file.name || docType,
        category: docType,
        file_name: file.name,
        file_path: file.path,
        file_url: file.url,
        uploaded_by: null,
        uploaded_by_name: 'Employee QR form',
        source: 'joining_qr',
        created_at: now,
      });
    };
    pushDoc('CV', docs.cv);
    pushDoc('Aadhaar', docs.aadhaar_file);
    pushDoc('PAN', docs.pan_file);
    pushDoc('Photo', docs.photo);
    pushDoc('Bank details', docs.bank_details);
    pushDoc('Salary slip', docs.salary_slip);
    (docs.education_certs || []).forEach((f) => pushDoc('Education certificate', f));
    if (docEntries.length) {
      await writeJson(DOCS_META_PATH, [...docEntries, ...docMeta]);
    }

    res.status(201).json({
      ok: true,
      message: 'Details submitted successfully. HR will process your records.',
      documents_saved: docEntries.length,
    });
  } catch (err) {
    console.error('public onboard:', err.message);
    res.status(500).json({ error: err.message || 'Could not submit form' });
  }
});

/** Public: roles list for CV upload form (no auth). */
router.get('/public/cv-roles', (_req, res) => {
  res.json({ roles: CV_ROLES });
});

/**
 * Public CV drop (QR form) — name + role + CV PDF/file meta from signed upload.
 */
router.post('/public/cv-submit', async (req, res) => {
  try {
    const body = req.body || {};
    const full_name = String(body.full_name || '').trim();
    const mobile = String(body.mobile || '').replace(/\D/g, '');
    const role = String(body.role || '').trim();
    const location = String(body.location || '').trim();
    const experience = String(body.experience || '').trim();
    const cv = body.cv && typeof body.cv === 'object' ? body.cv : null;
    const photos = Array.isArray(body.photos)
      ? body.photos.filter((p) => p && p.url && p.path)
      : [];

    if (!role || !CV_ROLES.includes(role)) {
      return res.status(400).json({ error: 'Please select a valid role' });
    }
    if (!location || !CV_LOCATIONS.includes(location)) {
      return res.status(400).json({ error: 'Please select Surat, Out of Surat, or Out of State' });
    }
    if (!experience || !CV_EXPERIENCE.includes(experience)) {
      return res.status(400).json({ error: 'Please select Fresher or Experience' });
    }
    if (!cv?.url || !cv?.path) {
      return res.status(400).json({ error: 'CV file is required (PDF or photos converted to PDF)' });
    }
    if (!String(cv.path).startsWith('hr/cvs/')) {
      return res.status(400).json({ error: 'Invalid CV path' });
    }

    const now = new Date().toISOString();
    const row = {
      id: crypto.randomUUID(),
      full_name: full_name || '—',
      mobile: mobile || null,
      role,
      location,
      experience,
      cv_url: String(cv.url),
      cv_path: String(cv.path),
      cv_name: String(cv.name || 'CV.pdf'),
      photos: photos.map((p) => ({
        path: String(p.path),
        url: String(p.url),
        name: String(p.name || 'photo'),
      })),
      source: 'qr',
      created_at: now,
    };

    const raw = await readJson(CVS_PATH, []);
    const list = Array.isArray(raw) ? raw : [];
    list.unshift(row);
    await writeJson(CVS_PATH, list);

    res.status(201).json({ ok: true, id: row.id, message: 'CV submitted successfully' });
  } catch (err) {
    console.error('public cv-submit:', err.message);
    res.status(500).json({ error: err.message || 'Could not submit CV' });
  }
});

router.use(requireAuth);

/**
 * Read-only: existing Site/MDO `attendance` table only.
 * No inserts/updates/schema changes — SELECT only.
 */
async function fetchAttendanceRows({ from, to, dateEq } = {}) {
  const pageSize = 1000;
  const selectCols = 'id, date, user_name, clock_in, clock_out, status, clock_in_status';
  const all = [];
  for (let page = 0; page < 30; page++) {
    let q = supabase.from('attendance').select(selectCols);
    if (dateEq) q = q.eq('date', dateEq);
    if (from) q = q.gte('date', from);
    if (to) q = q.lte('date', to);
    q = q.order('date', { ascending: false }).range(page * pageSize, page * pageSize + pageSize - 1);
    const { data, error } = await q;
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return all;
}

/** HR/admin: list attendance from existing public.attendance (Site clock-in data). */
router.get('/attendance-groups', requireAdminOrHr, async (req, res) => {
  try {
    res.json({ groups: await readJson('hr/_meta/office_groups.json', {}) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// Saves one employee's timing group: girl, boy or blank
router.put('/attendance-groups', requireAdminOrHr, async (req, res) => {
  try {
    const user = String(req.body.user_name || '').trim();
    const group = ['girl', 'boy'].includes(req.body.group) ? req.body.group : '';
    if (!user) return res.status(400).json({ error: 'user_name required' });
    const groups = await readJson('hr/_meta/office_groups.json', {}, { strict: true });
    groups[user] = group;
    await writeJson('hr/_meta/office_groups.json', groups);
    res.json({ groups });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// HR fills an Out time that the employee forgot to punch
router.put('/attendance/:id/clock-out', requireAdminOrHr, async (req, res) => {
  try {
    const time = String(req.body.time || '');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) return res.status(400).json({ error: 'Enter time as HH:MM, for example 16:00' });
    const { data: row, error } = await supabase.from('attendance')
      .select('id, date, clock_in, clock_out').eq('id', req.params.id).maybeSingle();
    if (error) throw error;
    if (!row || !row.clock_in) return res.status(404).json({ error: 'No clock-in found for this day' });
    if (row.clock_out) return res.status(409).json({ error: 'Out time is already filled' });
    const out = new Date(`${row.date}T${time}:00+05:30`);
    if (out <= new Date(row.clock_in)) return res.status(400).json({ error: 'Out time must be after In time' });
    const { error: e2 } = await supabase.from('attendance').update({ clock_out: out.toISOString() }).eq('id', row.id);
    if (e2) throw e2;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/attendance', requireAdminOrHr, async (req, res) => {
  try {
    const from = String(req.query.from || '').trim() || null;
    const to = String(req.query.to || '').trim() || null;
    const date = String(req.query.date || '').trim() || null;
    if (!date && !from && !to) {
      return res.status(400).json({ error: 'Provide date=YYYY-MM-DD or from & to' });
    }
    if ((from && !/^\d{4}-\d{2}-\d{2}$/.test(from)) || (to && !/^\d{4}-\d{2}-\d{2}$/.test(to)) || (date && !/^\d{4}-\d{2}-\d{2}$/.test(date))) {
      return res.status(400).json({ error: 'Dates must be YYYY-MM-DD' });
    }

    const rows = await fetchAttendanceRows(
      date ? { dateEq: date } : { from, to }
    );

    // Optional display names from users (read-only). Never writes.
    const usernames = [...new Set(rows.map((r) => r.user_name).filter(Boolean))];
    const nameByUser = {};
    if (usernames.length) {
      const { data: users } = await supabase
        .from('users')
        .select('username, full_name')
        .in('username', usernames.slice(0, 500));
      (users || []).forEach((u) => {
        if (u.username) nameByUser[u.username] = u.full_name || u.username;
      });
    }

    // App clock-ins carry a photo or location; rows without either came from the eSSL machine
    const appIds = new Set();
    for (let page = 0; page < 30; page++) {
      let aq = supabase.from('attendance').select('id')
        .or('clock_in_image.not.is.null,clock_in_location.not.is.null');
      if (date) aq = aq.eq('date', date);
      if (from) aq = aq.gte('date', from);
      if (to) aq = aq.lte('date', to);
      const { data, error } = await aq.order('id').range(page * 1000, page * 1000 + 999);
      if (error) throw error;
      (data || []).forEach((a) => appIds.add(a.id));
      if (!data || data.length < 1000) break;
    }

    const attendance = rows.map((r) => ({
      id: r.id,
      source: appIds.has(r.id) ? 'site' : 'office',
      date: r.date,
      user_name: r.user_name,
      name: nameByUser[r.user_name] || r.user_name || null,
      status: r.status || (r.clock_in ? 'present' : null),
      clock_in: r.clock_in,
      clock_out: r.clock_out,
      clock_in_status: r.clock_in_status || null,
    }));

    res.json({ attendance, count: attendance.length });
  } catch (err) {
    console.error('hr attendance:', err.message);
    res.status(500).json({ error: err.message || 'Could not load attendance' });
  }
});

/** Heads see own submissions; admin + HR see hiring requirements.
 * Also returns `applications` (walk-in forms). For older cached UIs, walk-ins
 * are included in `recruitments` so the Candidates tab is not empty.
 */
router.get('/recruitments', async (req, res) => {
  try {
    const apps = await migrateWalkInCandidates();
    const raw = await readJson(RECRUIT_PATH, []);
    const requirements = (Array.isArray(raw) ? raw : []).filter((r) => !isWalkInCandidate(r));
    if (canHrOrAdmin(req.user)) {
      return res.json({
        recruitments: [...requirements, ...apps],
        applications: apps,
        requirements,
        count_requirements: requirements.length,
        count_applications: apps.length,
      });
    }
    if (!isHead(req.user)) {
      return res.status(403).json({ error: 'Only admin or HR can view all recruitments' });
    }
    const uid = String(req.user.id || '');
    const mine = requirements.filter((r) => String(r.submitted_by || '') === uid);
    res.json({
      recruitments: mine,
      applications: [],
      requirements: mine,
      count_requirements: mine.length,
      count_applications: 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load recruitments' });
  }
});

/** Walk-in / QR candidate application forms — separate from hiring requirements. */
router.get('/candidate-applications', requireAdminOrHr, async (_req, res) => {
  try {
    const apps = await migrateWalkInCandidates();
    res.json({ applications: apps, count: apps.length });
  } catch (err) {
    console.error('candidate-applications list:', err.message || err);
    res.status(500).json({ error: err.message || 'Could not load applications' });
  }
});

async function ensureHiredCandidateEmployee(candidate, actor) {
  const application = candidate.application || {};
  const fullName = String(candidate.candidate_name || application.full_name || '').trim();
  if (!fullName) throw new Error('Candidate name is required to add an employee');

  const linkedSystemId = candidate.hired_employee_source === 'system'
    ? candidate.hired_employee_id
    : null;
  let user = null;
  if (linkedSystemId) {
    const result = await supabase
      .from('users')
      .select('id, full_name, department, designation, role, is_active, whatsapp_number')
      .eq('id', linkedSystemId)
      .maybeSingle();
    if (result.error) throw result.error;
    user = result.data;
  }
  if (!user) {
    const result = await supabase
      .from('users')
      .select('id, full_name, department, designation, role, is_active, whatsapp_number')
      .ilike('full_name', fullName)
      .limit(1)
      .maybeSingle();
    if (result.error) throw result.error;
    if (String(result.data?.full_name || '').trim().toLowerCase() === fullName.toLowerCase()) {
      user = result.data;
    }
  }

  if (user && !isClientStaff(user)) {
    const profiles = await readJson(PROFILES_PATH, []);
    const profileIndex = profiles.findIndex((profile) => profile.employee_id === user.id);
    const previous = profileIndex >= 0 ? profiles[profileIndex] : null;
    const onboardToken = previous?.onboard_token || makeToken();
    const profile = {
      ...(previous || {}),
      id: previous?.id || uid(),
      employee_id: user.id,
      employee_name: user.full_name,
      department: user.department || previous?.department || '',
      designation: user.designation || previous?.designation || '',
      whatsapp_number: user.whatsapp_number || previous?.whatsapp_number || candidate.phone || application.mobile || '',
      dob: previous?.dob || application.dob || null,
      onboard_token: onboardToken,
      joining_form_submitted_at: previous?.joining_form_submitted_at || null,
      joining_form_id: previous?.joining_form_id || null,
      updated_at: new Date().toISOString(),
    };
    if (profileIndex >= 0) profiles[profileIndex] = profile;
    else profiles.push(profile);
    await writeJson(PROFILES_PATH, profiles);
    return {
      id: user.id,
      full_name: user.full_name,
      source: 'system',
      onboard_token: onboardToken,
      onboard_path: `/onboard/${onboardToken}`,
    };
  }

  const staff = await readJson(HR_STAFF_PATH, []);
  const linkedHrId = candidate.hired_employee_source === 'hr_only'
    ? candidate.hired_employee_id
    : null;
  let staffIndex = staff.findIndex(
    (row) => row.source_candidate_application_id === candidate.id || (linkedHrId && row.id === linkedHrId)
  );
  if (staffIndex < 0) {
    staffIndex = staff.findIndex(
      (row) => String(row.full_name || '').trim().toLowerCase() === fullName.toLowerCase()
    );
  }

  const now = new Date().toISOString();
  const row = staffIndex >= 0
    ? staff[staffIndex]
    : {
        id: uid(),
        full_name: fullName,
        department: 'General',
        designation: String(application.current_designation || application.position_applied || candidate.role_applied || 'Staff').trim(),
        whatsapp_number: String(candidate.phone || application.mobile || '').trim(),
        dob: application.dob || null,
        joining_date: null,
        email: String(application.email || '').trim(),
        notes: '',
        is_active: true,
        source: 'hr_only',
        onboard_token: makeToken(),
        joining_form_submitted_at: null,
        joining_form_id: null,
        created_at: now,
        created_by: actor?.id || null,
      };
  row.source_candidate_application_id = candidate.id;
  row.onboard_token = row.onboard_token || makeToken();
  row.updated_at = now;
  if (staffIndex >= 0) staff[staffIndex] = row;
  else staff.unshift(row);
  await writeJson(HR_STAFF_PATH, staff);

  if (row.dob || row.whatsapp_number) {
    const profiles = await readJson(PROFILES_PATH, []);
    const profileIndex = profiles.findIndex((profile) => profile.hr_staff_id === row.id);
    const previous = profileIndex >= 0 ? profiles[profileIndex] : null;
    const profile = {
      ...(previous || {}),
      id: previous?.id || uid(),
      hr_staff_id: row.id,
      employee_id: null,
      employee_name: row.full_name,
      dob: row.dob,
      whatsapp_number: row.whatsapp_number,
      designation: row.designation,
      department: row.department,
      updated_at: now,
    };
    if (profileIndex >= 0) profiles[profileIndex] = profile;
    else profiles.push(profile);
    await writeJson(PROFILES_PATH, profiles);
  }

  return {
    id: row.id,
    full_name: row.full_name,
    source: 'hr_only',
    onboard_token: row.onboard_token,
    onboard_path: `/onboard/${row.onboard_token}`,
  };
}

router.patch('/candidate-applications/:id', requireAdminOrHr, async (req, res) => {
  try {
    await migrateWalkInCandidates();
    const raw = await readJson(CANDIDATES_PATH, []);
    const fresh = Array.isArray(raw) ? [...raw] : [];
    const idx = fresh.findIndex((r) => r.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Not found' });

    const prev = fresh[idx];
    const history = ensureStatusHistory({ ...prev }, req.user);
    const prevStatus = String(prev.status || 'Request Received');
    const allowed = ['status', 'interview_at', 'interview_notes', 'notes', 'role_applied'];
    allowed.forEach((k) => {
      if (req.body[k] !== undefined) fresh[idx][k] = req.body[k];
    });
    const nextStatus = String(fresh[idx].status || prevStatus);
    if (req.body.status !== undefined && nextStatus !== prevStatus) {
      history.push(
        statusHistoryEntry({
          from: prevStatus,
          to: nextStatus,
          by: req.user.id,
          by_name: req.user.full_name || req.user.username || 'HR',
          note: String(req.body.status_note || '').trim(),
        })
      );
    }
    fresh[idx].status_history = history;
    fresh[idx].pipeline_step = nextStatus;
    fresh[idx].updated_at = new Date().toISOString();
    let employee = null;
    if (nextStatus === 'Hired') {
      employee = await ensureHiredCandidateEmployee(fresh[idx], req.user);
      fresh[idx].hired_employee_id = employee.id;
      fresh[idx].hired_employee_source = employee.source;
    }
    await writeJson(CANDIDATES_PATH, fresh);
    res.json({ application: fresh[idx], employee });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Update failed' });
  }
});

router.delete('/candidate-applications/:id', requireAdminOrHr, async (req, res) => {
  try {
    await migrateWalkInCandidates();
    const raw = await readJson(CANDIDATES_PATH, []);
    const list = Array.isArray(raw) ? raw : [];
    const next = list.filter((r) => r.id !== req.params.id);
    await writeJson(CANDIDATES_PATH, next);
    res.json({ ok: true, count: next.length });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Delete failed' });
  }
});

/** HR/admin: list walk-in / QR CV drops. */
router.get('/cvs', async (req, res) => {
  try {
    if (!canHrOrAdmin(req.user)) {
      return res.status(403).json({ error: 'Only admin or HR can view CVs' });
    }
    const raw = await readJson(CVS_PATH, []);
    const cvs = Array.isArray(raw) ? raw : [];
    res.json({
      cvs,
      roles: CV_ROLES,
      locations: CV_LOCATIONS,
      experience_levels: CV_EXPERIENCE,
      count: cvs.length,
    });
  } catch (err) {
    console.error('hr cvs list:', err.message || err);
    res.status(500).json({ error: err.message || 'Could not load CVs' });
  }
});

router.delete('/cvs/:id', requireAdminOrHr, async (req, res) => {
  try {
    const raw = await readJson(CVS_PATH, []);
    const list = Array.isArray(raw) ? raw : [];
    const next = list.filter((r) => r.id !== req.params.id);
    await writeJson(CVS_PATH, next);
    res.json({ ok: true, count: next.length });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not delete CV' });
  }
});

/** Accept JSON (preferred for requirements) or multipart (legacy CV upload). */
function parseRecruitmentBody(req, res, next) {
  const ct = String(req.headers['content-type'] || '');
  if (ct.includes('multipart/form-data')) {
    return upload.single('cv')(req, res, next);
  }
  return next();
}

/** Head / admin submits hiring requirement (not candidate details) → HR */
router.post('/recruitments', parseRecruitmentBody, async (req, res) => {
  try {
    if (!isHead(req.user) && !canHrOrAdmin(req.user)) {
      return res.status(403).json({ error: 'Only Head or HR can submit recruitment' });
    }
    const body = req.body || {};
    const kindRaw = String(body.kind || '').trim().toLowerCase();
    const looksLikeRequirement =
      kindRaw === 'requirement' ||
      !!(body.designation || body.experience_required || body.experience);
    const kind = looksLikeRequirement ? 'requirement' : 'candidate';

    // Manpower / hiring requirement from Office (no candidate name/mobile)
    if (kind === 'requirement') {
      const designation = String(body.designation || body.role_applied || body.role || '').trim();
      const experience_required = String(body.experience_required || body.experience || '').trim();
      if (!designation) return res.status(400).json({ error: 'Designation needed is required' });
      if (!experience_required) return res.status(400).json({ error: 'Experience required is required' });
      const openings = Math.max(1, Math.min(50, parseInt(body.openings, 10) || 1));
      const row = {
        id: uid(),
        kind: 'requirement',
        designation,
        role_applied: designation,
        experience_required,
        openings,
        department: String(body.department || '').trim(),
        location: String(body.location || '').trim(),
        skills: String(body.skills || '').trim(),
        urgency: String(body.urgency || 'Normal').trim() || 'Normal',
        notes: String(body.notes || '').trim(),
        candidate_name: `Hiring: ${designation}`,
        phone: '',
        email: '',
        status: 'Request Received',
        pipeline_step: 'Request Received',
        interview_at: null,
        interview_notes: '',
        cv_url: null,
        cv_path: null,
        source: 'office_requirement',
        submitted_by: req.user.id,
        submitted_by_name: req.user.full_name || req.user.username,
        status_history: [
          statusHistoryEntry({
            from: null,
            to: 'Request Received',
            by: req.user.id,
            by_name: req.user.full_name || req.user.username,
            note: 'Hiring requirement submitted',
          }),
        ],
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
      };
      const list = await readJson(RECRUIT_PATH, []);
      list.unshift(row);
      await writeJson(RECRUIT_PATH, list);
      return res.status(201).json({ recruitment: row });
    }

    // Legacy / rare: candidate-style submit (CV attach) — still supported
    const name = String(body.candidate_name || body.name || '').trim();
    if (!name) return res.status(400).json({ error: 'Candidate name is required' });

    let cv_url = null;
    let cv_path = null;
    if (req.file) {
      await ensureBucket();
      cv_path = `hr/cvs/${uid()}_${safeSeg(req.file.originalname)}`;
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(cv_path, req.file.buffer, {
        contentType: req.file.mimetype || 'application/octet-stream',
        upsert: true,
      });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(cv_path);
      cv_url = urlData.publicUrl;
    }

    const row = {
      id: uid(),
      kind: 'candidate',
      candidate_name: name,
      role_applied: String(body.role_applied || body.role || '').trim(),
      phone: String(body.phone || '').trim(),
      email: String(body.email || '').trim(),
      notes: String(body.notes || '').trim(),
      status: 'Request Received',
      pipeline_step: 'Request Received',
      interview_at: null,
      interview_notes: '',
      cv_url,
      cv_path,
      source: 'office_candidate',
      submitted_by: req.user.id,
      submitted_by_name: req.user.full_name || req.user.username,
      status_history: [
        statusHistoryEntry({
          from: null,
          to: 'Request Received',
          by: req.user.id,
          by_name: req.user.full_name || req.user.username,
          note: 'Candidate submitted',
        }),
      ],
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };

    const list = await readJson(RECRUIT_PATH, []);
    list.unshift(row);
    await writeJson(RECRUIT_PATH, list);
    res.status(201).json({ recruitment: row });
  } catch (err) {
    console.error('hr recruit create:', err.message);
    res.status(500).json({ error: err.message || 'Could not submit recruitment' });
  }
});

/** Admin / HR updates pipeline status / interview — status changes are logged */
router.patch('/recruitments/:id', requireAdminOrHr, async (req, res) => {
  try {
    const list = await readJson(RECRUIT_PATH, []);
    const idx = list.findIndex((r) => r.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Not found' });

    const prev = list[idx];
    const history = ensureStatusHistory({ ...prev }, req.user);
    const prevStatus = String(prev.status || 'Request Received');

    const allowed = ['status', 'interview_at', 'interview_notes', 'notes', 'role_applied'];
    allowed.forEach((k) => {
      if (req.body[k] !== undefined) list[idx][k] = req.body[k];
    });

    const nextStatus = String(list[idx].status || prevStatus);
    if (req.body.status !== undefined && nextStatus !== prevStatus) {
      history.push(
        statusHistoryEntry({
          from: prevStatus,
          to: nextStatus,
          by: req.user.id,
          by_name: req.user.full_name || req.user.username || 'HR',
          note: String(req.body.status_note || '').trim(),
        })
      );
    }

    list[idx].status_history = history;
    list[idx].pipeline_step = nextStatus;
    list[idx].updated_at = new Date().toISOString();
    await writeJson(RECRUIT_PATH, list);
    res.json({ recruitment: list[idx] });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Update failed' });
  }
});

/** Employee / HR: list documents (HR sees all; emp sees own) */
router.get('/documents', async (req, res) => {
  try {
    const list = await readJson(DOCS_META_PATH, []);
    if (canHrOrAdmin(req.user)) {
      const dept = req.query.department;
      const desig = req.query.designation;
      let out = list;
      if (dept) out = out.filter((d) => String(d.department).toLowerCase() === String(dept).toLowerCase());
      if (desig) out = out.filter((d) => String(d.designation).toLowerCase() === String(desig).toLowerCase());
      return res.json({ documents: out });
    }
    const mine = list.filter(
      (d) => d.employee_id === req.user.id || d.uploaded_by === req.user.id
    );
    res.json({ documents: mine });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load documents' });
  }
});

/** Folder tree for HR: department → designation → docs */
router.get('/documents/tree', requireAdminOrHr, async (req, res) => {
  try {
    const list = await readJson(DOCS_META_PATH, []);
    const tree = {};
    list.forEach((d) => {
      const dept = d.department || 'General';
      const desig = d.designation || 'Staff';
      const person = d.employee_name || 'Unknown';
      if (!tree[dept]) tree[dept] = {};
      if (!tree[dept][desig]) tree[dept][desig] = {};
      if (!tree[dept][desig][person]) tree[dept][desig][person] = [];
      tree[dept][desig][person].push(d);
    });
    res.json({ tree });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not build folder tree' });
  }
});

/**
 * Register a document after the browser uploaded bytes via signed URL
 * (avoids Vercel ~4.5 MB body cap). Still accepts multipart for tiny files / local.
 */
function documentsUploadMaybe(req, res, next) {
  const ct = String(req.headers['content-type'] || '');
  if (ct.includes('multipart/form-data')) {
    return upload.single('file')(req, res, (err) => {
      if (err) {
        const msg =
          err.code === 'LIMIT_FILE_SIZE'
            ? 'File too large (max 25MB)'
            : err.message || 'Upload parse failed';
        return res.status(400).json({ error: msg });
      }
      next();
    });
  }
  next();
}

/** Employee uploads own doc OR HR registers for employee */
router.post('/documents', documentsUploadMaybe, async (req, res) => {
  try {
    const body = req.body || {};
    const employee_id = body.employee_id || req.user.id;
    const employee_name = String(body.employee_name || req.user.full_name || req.user.username).trim();
    const department = String(body.department || req.user.department || 'General').trim() || 'General';
    const designation = String(body.designation || req.user.designation || 'Staff').trim() || 'Staff';
    const doc_type = String(body.doc_type || 'Other').trim();
    const title = String(body.title || req.file?.originalname || body.file_name || 'Document').trim();

    if (!canHrOrAdmin(req.user) && String(employee_id) !== String(req.user.id)) {
      return res.status(403).json({ error: 'You can only upload your own documents' });
    }

    await ensureBucket();
    let file_path = String(body.file_path || '').replace(/^\/+/, '');
    let file_url = String(body.file_url || '').trim();
    let file_name = String(body.file_name || req.file?.originalname || 'document').trim();

    if (req.file) {
      file_path = `hr/employees/${safeSeg(department)}/${safeSeg(designation)}/${safeSeg(employee_name)}/${uid()}_${safeSeg(req.file.originalname)}`;
      const { error: upErr } = await supabase.storage.from(BUCKET).upload(file_path, req.file.buffer, {
        contentType: req.file.mimetype || 'application/octet-stream',
        upsert: true,
      });
      if (upErr) throw upErr;
      const { data: urlData } = supabase.storage.from(BUCKET).getPublicUrl(file_path);
      file_url = urlData.publicUrl;
      file_name = req.file.originalname;
    } else if (file_path && file_url) {
      if (!file_path.startsWith('hr/employees/')) {
        return res.status(400).json({ error: 'Invalid document path' });
      }
    } else {
      return res.status(400).json({ error: 'File is required' });
    }

    const row = {
      id: uid(),
      employee_id,
      employee_name,
      department,
      designation,
      doc_type,
      title,
      file_path,
      file_url,
      file_name,
      uploaded_by: req.user.id,
      uploaded_by_name: req.user.full_name || req.user.username,
      created_at: new Date().toISOString(),
    };

    const list = await readJson(DOCS_META_PATH, []);
    list.unshift(row);
    await writeJson(DOCS_META_PATH, list);
    res.status(201).json({ document: row });
  } catch (err) {
    console.error('hr doc upload:', err.message);
    res.status(500).json({ error: err.message || 'Upload failed' });
  }
});

router.delete('/documents/:id', async (req, res) => {
  try {
    const list = await readJson(DOCS_META_PATH, []);
    const row = list.find((d) => d.id === req.params.id);
    if (!row) return res.status(404).json({ error: 'Not found' });
    if (!canHrOrAdmin(req.user) && row.uploaded_by !== req.user.id && row.employee_id !== req.user.id) {
      return res.status(403).json({ error: 'Not allowed' });
    }
    const next = list.filter((d) => d.id !== req.params.id);
    await writeJson(DOCS_META_PATH, next);
    if (row.file_path) {
      await supabase.storage.from(BUCKET).remove([row.file_path]).catch(() => null);
    }
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Delete failed' });
  }
});

router.get('/recruit-statuses', (_req, res) => {
  res.json({ statuses: RECRUIT_STATUSES });
});

function daysUntilNextBirthday(dobStr, today = new Date()) {
  if (!dobStr) return null;
  const dob = new Date(dobStr);
  if (Number.isNaN(dob.getTime())) return null;
  const y = today.getFullYear();
  let next = new Date(y, dob.getMonth(), dob.getDate());
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  if (next < start) next = new Date(y + 1, dob.getMonth(), dob.getDate());
  return Math.round((next - start) / 86400000);
}

function daysUntilDate(dateStr, today = new Date()) {
  if (!dateStr) return null;
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return null;
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const target = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  return Math.round((target - start) / 86400000);
}

/** HR alerts: birthdays in 7 days + insurance renew within 4 days / overdue */
router.get('/alerts', requireAdminOrHr, async (req, res) => {
  try {
    const { daysUntilDate: daysUntil, RENEW_WINDOW_DAYS } = require('../lib/insuranceReminders');
    const profiles = await readJson(PROFILES_PATH, []);
    const insurances = await readJson(INSURANCE_PATH, []);
    const birthdays = [];
    profiles.forEach((p) => {
      const days = daysUntilNextBirthday(p.dob);
      if (days != null && days >= 0 && days <= 7) {
        birthdays.push({ ...p, days_until: days });
      }
    });
    birthdays.sort((a, b) => a.days_until - b.days_until);

    const insuranceDue = [];
    insurances.forEach((row) => {
      const days = daysUntil(row.renew_date);
      if (days == null) return;
      if (days <= RENEW_WINDOW_DAYS) {
        insuranceDue.push({ ...row, days_until: days });
      }
    });
    insuranceDue.sort((a, b) => a.days_until - b.days_until);

    res.json({ birthdays, insuranceDue });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load alerts' });
  }
});

/** Send WhatsApp for birthday (7d) + insurance renew (≤4d) — ONLY to fixed HR number.
 * Manual button can force-resend; cron/auto uses force:false (once per day).
 */
router.post('/alerts/send-whatsapp', requireAdminOrHr, async (req, res) => {
  try {
    const { runHrAlertReminders } = require('../lib/insuranceReminders');
    const force = req.body?.force === true;
    const result = await runHrAlertReminders({ force });
    const allSent = result.sent || [];
    const allFailed = (result.skipped || []).filter(
      (s) => s.reason && s.reason !== 'already_sent_today'
    );

    if (!allSent.length && allFailed.length) {
      return res.status(502).json({
        ok: false,
        error: allFailed[0]?.error || allFailed[0]?.reason || 'WhatsApp send failed',
        failed: allFailed,
        hr_whatsapp: result.hr_whatsapp,
      });
    }

    res.json({
      ok: true,
      hr_whatsapp: result.hr_whatsapp,
      sent: allSent,
      failed: allFailed,
      skipped: result.skipped || [],
      insurance: result.insurance,
      birthday: result.birthday,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'WhatsApp send failed' });
  }
});

router.get('/profiles', requireAdminOrHr, async (_req, res) => {
  try {
    res.json({ profiles: await readJson(PROFILES_PATH, []) });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/profiles', requireAdminOrHr, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.employee_id && !body.employee_name) {
      return res.status(400).json({ error: 'employee_id or employee_name required' });
    }
    const list = await readJson(PROFILES_PATH, []);
    const idx = list.findIndex(
      (p) =>
        (body.employee_id && p.employee_id === body.employee_id) ||
        (body.employee_name && p.employee_name === body.employee_name)
    );
    const row = {
      id: idx >= 0 ? list[idx].id : uid(),
      employee_id: body.employee_id || list[idx]?.employee_id || null,
      employee_name: body.employee_name || list[idx]?.employee_name || '',
      dob: body.dob || list[idx]?.dob || null,
      whatsapp_number: body.whatsapp_number || list[idx]?.whatsapp_number || '',
      updated_at: new Date().toISOString(),
    };
    if (idx >= 0) list[idx] = { ...list[idx], ...row };
    else list.push(row);
    await writeJson(PROFILES_PATH, list);
    res.json({ profile: row });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/**
 * Directory for HR UI:
 *  - Main users table (system) — read-only here; shows everyone already in TaskFlow
 *  - hr/_meta/hr_employees.json (hr_only) — NEW people added from HR; NEVER written to users
 * Dedupes by name: system user wins if same name exists in both.
 */
router.get('/staff-options', requireAdminOrHr, (_req, res) => {
  res.json({ departments: HR_DEPARTMENTS, designations: HR_DESIGNATIONS });
});

router.get('/staff', requireAdminOrHr, async (req, res) => {
  try {
    const q = String(req.query.q || '').toLowerCase().trim();
    const hrOnly = await readJson(HR_STAFF_PATH, []);

    const { data: users, error: uErr } = await supabase
      .from('users')
      .select(
        'id, username, full_name, department, designation, role, is_active, site_name, site_names, whatsapp_number'
      )
      .order('full_name', { ascending: true })
      .limit(3000);
    if (uErr) throw uErr;

    const profiles = await readJson(PROFILES_PATH, []);
    const forms = await readJson(JOINING_FORMS_PATH, []);
    const formByEmployeeId = new Map();
    const formByStaffId = new Map();
    for (const f of forms || []) {
      if (f?.employee_id) formByEmployeeId.set(String(f.employee_id), f);
      if (f?.staff_id) formByStaffId.set(String(f.staff_id), f);
    }

    const system = (users || [])
      .filter((u) => !isClientStaff(u))
      .map((u) => {
      const name = String(u.full_name || '').trim();
      const { profile: prof } = findBestProfile(name, u.id, profiles);
      // Token / joining form ONLY from exact employee_id match — never fuzzy (avoids shared Adbhi QR)
      const byId = profiles.find((p) => p.employee_id === u.id);
      const form = formByEmployeeId.get(String(u.id));
      return {
        id: u.id,
        full_name: name,
        username: u.username || '',
        department: u.department || '',
        designation: u.designation || '',
        role: u.role || 'employee',
        is_active: u.is_active !== false,
        site_name: u.site_name || null,
        site_names: u.site_names || [],
        whatsapp_number: u.whatsapp_number || byId?.whatsapp_number || prof?.whatsapp_number || '',
        dob: byId?.dob || prof?.dob || null,
        joining_date: null,
        source: 'system',
        onboard_token: byId?.onboard_token || null,
        joining_form_submitted_at:
          byId?.joining_form_submitted_at || form?.submitted_at || null,
        joining_form_id: byId?.joining_form_id || form?.id || null,
      };
    });

    // HR-only adds — skip if same name already exists in main users.
    // A hidden row that already has a joining form must still show on that system user.
    const hiddenJoining = [];
    const extras = (hrOnly || [])
      .filter((r) => {
        const hiredFromCandidate = !!r.source_candidate_application_id;
        if (!hiredFromCandidate && isClientStaff(r)) return false;
        const n = String(r.full_name || '').trim();
        if (!n) return false;
        if (!hiredFromCandidate) {
          const match = system.find((s) => nameMatchScore(n, s.full_name) >= 88);
          if (match) {
            const form = formByStaffId.get(String(r.id));
            if (r.joining_form_submitted_at || form) {
              hiddenJoining.push({ systemId: match.id, row: r, form });
            }
            return false;
          }
        }
        return true;
      })
      .map((r) => {
        const { profile: prof } = findBestProfile(r.full_name, null, profiles);
        const form = formByStaffId.get(String(r.id));
        return {
          id: r.id,
          full_name: r.full_name,
          username: '',
          department: r.department || '',
          designation: r.designation || '',
          role: 'hr_only',
          is_active: r.is_active !== false,
          site_name: null,
          site_names: [],
          whatsapp_number: r.whatsapp_number || prof?.whatsapp_number || '',
          dob: r.dob || prof?.dob || null,
          joining_date: r.joining_date || null,
          email: r.email || '',
          source: 'hr_only',
          hired_from_candidate: !!r.source_candidate_application_id,
          onboard_token: r.onboard_token || null,
          joining_form_submitted_at:
            r.joining_form_submitted_at || form?.submitted_at || null,
          joining_form_id: r.joining_form_id || form?.id || null,
        };
      });

    for (const hidden of hiddenJoining) {
      const row = system.find((s) => s.id === hidden.systemId);
      if (!row || row.joining_form_submitted_at) continue;
      row.joining_form_submitted_at =
        hidden.row.joining_form_submitted_at || hidden.form?.submitted_at || null;
      row.joining_form_id = hidden.row.joining_form_id || hidden.form?.id || null;
    }

    let list = [...system, ...extras].filter((r) => !isClientStaff(r));
    if (q) {
      list = list.filter(
        (r) =>
          String(r.full_name || '').toLowerCase().includes(q) ||
          String(r.department || '').toLowerCase().includes(q) ||
          String(r.designation || '').toLowerCase().includes(q) ||
          String(r.username || '').toLowerCase().includes(q) ||
          String(r.whatsapp_number || '').includes(q)
      );
    }
    list.sort((a, b) => String(a.full_name || '').localeCompare(String(b.full_name || '')));

    res.json({
      staff: list,
      system_count: system.length,
      hr_only_count: extras.length,
      departments: HR_DEPARTMENTS,
      designations: HR_DESIGNATIONS,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not load HR staff' });
  }
});

router.post('/staff', requireAdminOrHr, async (req, res) => {
  try {
    const body = req.body || {};
    const full_name = String(body.full_name || '').trim();
    if (!full_name) return res.status(400).json({ error: 'full_name required' });

    // Block accidental duplicate of an existing system user name
    const { data: existingUser } = await supabase
      .from('users')
      .select('id, full_name')
      .ilike('full_name', full_name)
      .limit(1)
      .maybeSingle();
    if (existingUser) {
      return res.status(409).json({
        error: `“${full_name}” already exists in main users. Use that record — do not add again in HR-only table.`,
      });
    }

    const list = await readJson(HR_STAFF_PATH, []);
    const dup = list.find(
      (r) => String(r.full_name || '').trim().toLowerCase() === full_name.toLowerCase()
    );
    if (dup) {
      return res.status(409).json({ error: 'Already in HR-only register' });
    }

    const now = new Date().toISOString();
    const onboard_token = makeToken();
    const row = {
      id: uid(),
      full_name,
      department: String(body.department || 'General').trim() || 'General',
      designation: String(body.designation || 'Staff').trim() || 'Staff',
      whatsapp_number: String(body.whatsapp_number || '').trim(),
      dob: body.dob || null,
      joining_date: body.joining_date || null,
      email: String(body.email || '').trim(),
      notes: String(body.notes || '').trim(),
      is_active: body.is_active !== false,
      // Never written to users / TaskFlow login
      source: 'hr_only',
      onboard_token,
      joining_form_submitted_at: null,
      joining_form_id: null,
      created_at: now,
      updated_at: now,
      created_by: req.user?.id || null,
    };
    list.unshift(row);
    await writeJson(HR_STAFF_PATH, list);

    if (row.dob || row.whatsapp_number) {
      const profiles = await readJson(PROFILES_PATH, []);
      const pIdx = profiles.findIndex(
        (p) =>
          p.hr_staff_id === row.id ||
          String(p.employee_name || '').toLowerCase() === full_name.toLowerCase()
      );
      const prof = {
        id: pIdx >= 0 ? profiles[pIdx].id : uid(),
        hr_staff_id: row.id,
        employee_id: null,
        employee_name: full_name,
        dob: row.dob,
        whatsapp_number: row.whatsapp_number,
        designation: row.designation,
        department: row.department,
        updated_at: now,
      };
      if (pIdx >= 0) profiles[pIdx] = { ...profiles[pIdx], ...prof };
      else profiles.push(prof);
      await writeJson(PROFILES_PATH, profiles);
    }

    res.status(201).json({
      staff: { ...row, source: 'hr_only' },
      onboard_path: `/onboard/${onboard_token}`,
    });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Could not add HR staff' });
  }
});
router.patch('/staff/:id', requireAdminOrHr, async (req, res) => {
  try {
    const list = await readJson(HR_STAFF_PATH, []);
    const idx = list.findIndex((r) => r.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Not found' });
    const allowed = [
      'full_name', 'department', 'designation', 'whatsapp_number', 'dob',
      'joining_date', 'email', 'notes', 'is_active',
    ];
    allowed.forEach((k) => {
      if (req.body[k] !== undefined) list[idx][k] = req.body[k];
    });
    list[idx].updated_at = new Date().toISOString();
    await writeJson(HR_STAFF_PATH, list);

    const row = list[idx];
    if (row.dob || row.whatsapp_number) {
      const profiles = await readJson(PROFILES_PATH, []);
      const pIdx = profiles.findIndex(
        (p) =>
          p.hr_staff_id === row.id ||
          String(p.employee_name || '').toLowerCase() === String(row.full_name || '').toLowerCase()
      );
      const prof = {
        id: pIdx >= 0 ? profiles[pIdx].id : uid(),
        hr_staff_id: row.id,
        employee_id: profiles[pIdx]?.employee_id || null,
        employee_name: row.full_name,
        dob: row.dob || profiles[pIdx]?.dob || null,
        whatsapp_number: row.whatsapp_number || profiles[pIdx]?.whatsapp_number || '',
        designation: row.designation,
        department: row.department,
        updated_at: new Date().toISOString(),
      };
      if (pIdx >= 0) profiles[pIdx] = { ...profiles[pIdx], ...prof };
      else profiles.push(prof);
      await writeJson(PROFILES_PATH, profiles);
    }

    res.json({ staff: row });
  } catch (err) {
    res.status(500).json({ error: err.message || 'Update failed' });
  }
});

router.delete('/staff/:id', requireAdminOrHr, async (req, res) => {
  try {
    const list = await readJson(HR_STAFF_PATH, []);
    await writeJson(
      HR_STAFF_PATH,
      list.filter((r) => r.id !== req.params.id)
    );
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

/** Create / regenerate joining-form QR token (system users + HR-only).
 * Reuses existing token by default so previous QR / copied links keep working.
 * Pass { force_new: true } to mint a fresh token (invalidates old links).
 */
router.post('/staff/:id/onboard-token', requireAdminOrHr, async (req, res) => {
  try {
    const id = req.params.id;
    const source = String(req.body?.source || '').toLowerCase();
    const forceNew = !!(req.body?.force_new || req.body?.regenerate);
    const now = new Date().toISOString();
    const reset = !!req.body?.reset_submit;

    // Prefer HR-only row unless caller explicitly says system
    const list = await readJson(HR_STAFF_PATH, []);
    const hrIdx = list.findIndex((r) => r.id === id);
    if (hrIdx >= 0 && source !== 'system') {
      let token = String(list[hrIdx].onboard_token || '').trim();
      const reused = !!token && !forceNew;
      if (!token || forceNew) {
        token = makeToken();
        list[hrIdx].onboard_token = token;
      }
      if (reset) {
        list[hrIdx].joining_form_submitted_at = null;
        list[hrIdx].joining_form_id = null;
      }
      list[hrIdx].updated_at = now;
      await writeJson(HR_STAFF_PATH, list);
      return res.json({
        ok: true,
        staff: { ...list[hrIdx], source: 'hr_only' },
        onboard_path: `/onboard/${token}`,
        reused,
      });
    }

    // System user → store token on THAT user's profile only (never reuse another name's profile)
    let user = null;
    {
      const sel = await supabase
        .from('users')
        .select('id, full_name, department, designation, whatsapp_number, role')
        .eq('id', id)
        .maybeSingle();
      if (sel.error) throw sel.error;
      user = sel.data;
    }
    if (!user) {
      if (hrIdx >= 0) {
        let token = String(list[hrIdx].onboard_token || '').trim();
        const reused = !!token && !forceNew;
        if (!token || forceNew) {
          token = makeToken();
          list[hrIdx].onboard_token = token;
        }
        if (reset) {
          list[hrIdx].joining_form_submitted_at = null;
          list[hrIdx].joining_form_id = null;
        }
        list[hrIdx].updated_at = now;
        await writeJson(HR_STAFF_PATH, list);
        return res.json({
          ok: true,
          staff: { ...list[hrIdx], source: 'hr_only' },
          onboard_path: `/onboard/${token}`,
          reused,
        });
      }
      return res.status(404).json({ error: 'Employee not found' });
    }
    if (isClientStaff(user)) {
      return res.status(400).json({ error: 'Client accounts do not get joining QR' });
    }

    const profiles = await readJson(PROFILES_PATH, []);
    let pIdx = profiles.findIndex((p) => p.employee_id === user.id);
    // Only bind orphan profile (no employee_id / hr_staff_id) by exact name — never steal another emp's row
    if (pIdx < 0) {
      pIdx = profiles.findIndex(
        (p) =>
          !p.employee_id &&
          !p.hr_staff_id &&
          String(p.employee_name || '').trim().toLowerCase() ===
            String(user.full_name || '').trim().toLowerCase()
      );
    }
    const prev = pIdx >= 0 ? profiles[pIdx] : null;
    let token = String(prev?.onboard_token || '').trim();
    const reused = !!token && !forceNew;
    if (!token || forceNew) token = makeToken();
    const prof = {
      id: prev?.id || uid(),
      employee_id: user.id,
      hr_staff_id: prev?.hr_staff_id || null,
      employee_name: user.full_name || '',
      department: user.department || prev?.department || '',
      designation: user.designation || prev?.designation || '',
      whatsapp_number: user.whatsapp_number || prev?.whatsapp_number || '',
      email: prev?.email || '',
      dob: prev?.dob || null,
      onboard_token: token,
      joining_form_submitted_at: reset ? null : prev?.joining_form_submitted_at || null,
      joining_form_id: reset ? null : prev?.joining_form_id || null,
      updated_at: now,
    };
    if (pIdx >= 0) profiles[pIdx] = { ...prev, ...prof };
    else profiles.push(prof);
    await writeJson(PROFILES_PATH, profiles);

    res.json({
      ok: true,
      staff: {
        id: user.id,
        full_name: user.full_name,
        source: 'system',
        onboard_token: token,
        joining_form_submitted_at: prof.joining_form_submitted_at,
      },
      onboard_path: `/onboard/${token}`,
      reused,
    });
  } catch (err) {
    console.error('onboard-token:', err.message);
    res.status(500).json({ error: err.message || 'Could not create QR token' });
  }
});

/** HR: fetch submitted joining form (for PDF download) */
router.get('/joining-forms/:staffId', requireAdminOrHr, async (req, res) => {
  try {
    const id = req.params.staffId;
    const forms = await readJson(JOINING_FORMS_PATH, []);
    const staff = await readJson(HR_STAFF_PATH, []);
    const profiles = await readJson(PROFILES_PATH, []);
    const emp = staff.find((r) => r.id === id) || null;
    const prof = profiles.find((p) => p.employee_id === id || p.id === id) || null;
    let form =
      forms.find((f) => f.staff_id === id || f.employee_id === id) ||
      (await loadJoiningFormRecord(emp?.joining_form_id)) ||
      (await loadJoiningFormRecord(prof?.joining_form_id));
    if (!form) {
      let personName = emp?.full_name || prof?.employee_name || '';
      if (!personName) {
        const { data: user } = await supabase
          .from('users')
          .select('full_name')
          .eq('id', id)
          .maybeSingle();
        personName = user?.full_name || '';
      }
      const named = staff.find(
        (r) =>
          r.id !== id &&
          (r.joining_form_id || r.joining_form_submitted_at) &&
          nameMatchScore(r.full_name, personName) >= 88
      );
      form = await loadJoiningFormRecord(named?.joining_form_id);
      if (!form && named) {
        form = forms.find((f) => f.staff_id === named.id) || null;
      }
    }
    if (!form) return res.status(404).json({ error: 'No joining form submitted yet' });
    res.json({ form, staff: emp || prof || null });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/insurances', requireAdminOrHr, async (req, res) => {
  try {
    let list = await readJson(INSURANCE_PATH, []);
    const status = String(req.query.status || '').toLowerCase();
    const q = String(req.query.q || '').toLowerCase();
    const filter = String(req.query.filter || '').toLowerCase(); // due | overdue | all
    if (status) list = list.filter((r) => String(r.status || '').toLowerCase() === status);
    if (q) {
      list = list.filter(
        (r) =>
          String(r.employee_name || '').toLowerCase().includes(q) ||
          String(r.policy_no || '').toLowerCase().includes(q) ||
          String(r.policy_type || '').toLowerCase().includes(q)
      );
    }
    list = list.map((r) => ({ ...r, days_until: daysUntilDate(r.renew_date) }));
    if (filter === 'due') list = list.filter((r) => r.days_until != null && r.days_until >= 0 && r.days_until <= 4);
    if (filter === 'overdue') list = list.filter((r) => r.days_until != null && r.days_until < 0);
    if (filter === 'upcoming') list = list.filter((r) => r.days_until != null && r.days_until >= 0 && r.days_until <= 30);
    res.json({ insurances: list });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.post('/insurances', requireAdminOrHr, async (req, res) => {
  try {
    const body = req.body || {};
    if (!body.employee_name) return res.status(400).json({ error: 'employee_name required' });
    const list = await readJson(INSURANCE_PATH, []);
    const row = {
      id: uid(),
      employee_id: body.employee_id || null,
      employee_name: body.employee_name,
      policy_type: body.policy_type || 'Accidental',
      policy_no: body.policy_no || '',
      start_date: body.start_date || null,
      renew_date: body.renew_date || null,
      insurance_period: body.insurance_period || '',
      joining_date: body.joining_date || null,
      amount: body.amount ?? null,
      salary: body.salary ?? null,
      status: body.status || 'Active',
      whatsapp_number: body.whatsapp_number || '',
      designation: body.designation || '',
      aadhaar: body.aadhaar || '',
      pan: body.pan || '',
      height: body.height || '',
      weight: body.weight || '',
      medical_condition: body.medical_condition || '',
      nominee_details: body.nominee_details || '',
      notes: body.notes || '',
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    list.unshift(row);
    await writeJson(INSURANCE_PATH, list);
    res.status(201).json({ insurance: row });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.patch('/insurances/:id', requireAdminOrHr, async (req, res) => {
  try {
    const list = await readJson(INSURANCE_PATH, []);
    const idx = list.findIndex((r) => r.id === req.params.id);
    if (idx < 0) return res.status(404).json({ error: 'Not found' });
    const allowed = [
      'employee_name', 'employee_id', 'policy_type', 'policy_no', 'start_date',
      'renew_date', 'status', 'whatsapp_number', 'notes', 'hr_whatsapp',
      'aadhaar', 'pan', 'height', 'weight', 'medical_condition', 'nominee_details',
      'designation', 'joining_date', 'amount', 'salary', 'insurance_period',
      'assigned_to', 'remark',
    ];
    allowed.forEach((k) => {
      if (req.body[k] !== undefined) list[idx][k] = req.body[k];
    });
    list[idx].updated_at = new Date().toISOString();
    await writeJson(INSURANCE_PATH, list);
    res.json({ insurance: list[idx] });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/insurances/:id', requireAdminOrHr, async (req, res) => {
  try {
    const list = await readJson(INSURANCE_PATH, []);
    await writeJson(INSURANCE_PATH, list.filter((r) => r.id !== req.params.id));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ----------------------------- Official office holidays (public.office_holidays) -----------------------------
// Table (see sql/office_holidays_ranges.sql): id, from_date, to_date, title, image_url.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
// Table: id uuid, from_date date, to_date date, title text, created_at. One row per holiday range.
const toHolidayDto = (r) => ({
  id: r.id,
  from: r.from_date,
  to: r.to_date,
  name: r.title,
  image_url: r.image_url || null,
});
const toCalendarImageDto = (r) => ({
  id: r.id,
  from: r.from_date,
  to: r.to_date,
  image_url: r.image_url,
});
const normalizeHolidayImageUrl = (value) => {
  if (value == null || value === '') return null;
  const imageUrl = String(value).trim();
  if (imageUrl.length > 2048) throw new RangeError('Holiday image URL is too long');
  const parsed = new URL(imageUrl);
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new RangeError('Holiday image URL must use HTTP or HTTPS');
  }
  return imageUrl;
};
const isMissingCalendarImageSchema = (err) => /image_url|office_calendar_images/i.test(err?.message || '');
const sendCalendarImageMigrationError = (res) => res.status(503).json({
  error: 'Calendar images need a Supabase migration. Run backend/sql/add_office_holiday_image.sql, then retry.',
});

const rangeSegmentPayload = (table, row, segment) => ({
  from_date: segment.from,
  to_date: segment.to,
  ...(table === 'office_holidays' ? { title: row.title } : {}),
  image_url: row.image_url || null,
  ...(row.created_at ? { created_at: row.created_at } : {}),
});

const insertRangeSegments = async (table, row, segments) => {
  if (!segments.length) return;
  const { error } = await supabase.from(table).insert(
    segments.map((segment) => rangeSegmentPayload(table, row, segment)),
  );
  if (error) throw error;
};

const preserveRangeOutside = async (table, row, cutFrom, cutTo) => {
  const remaining = subtractDateRange(row.from_date, row.to_date, cutFrom, cutTo);
  if (!remaining.length) {
    const { error } = await supabase.from(table).delete().eq('id', row.id);
    if (error) throw error;
    return;
  }
  const [first, ...rest] = remaining;
  const { error } = await supabase.from(table).update({
    from_date: first.from,
    to_date: first.to,
  }).eq('id', row.id);
  if (error) throw error;
  await insertRangeSegments(table, row, rest);
};

const clearHolidayImagesInRange = async (row, cutFrom, cutTo) => {
  const overlap = intersectDateRange(row.from_date, row.to_date, cutFrom, cutTo);
  if (!overlap) return;
  const outside = subtractDateRange(row.from_date, row.to_date, overlap.from, overlap.to);
  const { error } = await supabase.from('office_holidays').update({
    from_date: overlap.from,
    to_date: overlap.to,
    image_url: null,
  }).eq('id', row.id);
  if (error) throw error;
  await insertRangeSegments('office_holidays', row, outside);
};

const replaceCalendarImagesInRange = async (from, to, { excludeImageId, excludeHolidayId } = {}) => {
  let imageQuery = supabase.from('office_calendar_images')
    .select('id, from_date, to_date, image_url, created_at')
    .lte('from_date', to)
    .gte('to_date', from)
    .limit(1000);
  if (excludeImageId) imageQuery = imageQuery.neq('id', excludeImageId);
  const { data: imageRows, error: imageError } = await imageQuery;
  if (imageError) throw imageError;
  for (const row of imageRows || []) {
    await preserveRangeOutside('office_calendar_images', row, from, to);
  }

  let holidayQuery = supabase.from('office_holidays')
    .select('id, from_date, to_date, title, image_url, created_at')
    .not('image_url', 'is', null)
    .lte('from_date', to)
    .gte('to_date', from)
    .limit(1000);
  if (excludeHolidayId) holidayQuery = holidayQuery.neq('id', excludeHolidayId);
  const { data: holidayRows, error: holidayError } = await holidayQuery;
  if (holidayError) throw holidayError;
  for (const row of holidayRows || []) {
    await clearHolidayImagesInRange(row, from, to);
  }
};

// Authenticated dashboards can read holiday/image markers; HR/admin-only routes still control edits.
router.get('/office-holidays', async (_req, res) => {
  try {
    const { data, error } = await supabase
      .from('office_holidays')
      .select('id, from_date, to_date, title, image_url')
      .order('from_date', { ascending: true })
      .limit(1000);
    if (error) throw error;
    const { data: imageRows, error: imageError } = await supabase
      .from('office_calendar_images')
      .select('id, from_date, to_date, image_url')
      .order('from_date', { ascending: true })
      .limit(1000);
    if (imageError) throw imageError;
    res.json({
      holidays: (data || []).map(toHolidayDto),
      calendar_images: (imageRows || []).map(toCalendarImageDto),
    });
  } catch (err) {
    if (isMissingCalendarImageSchema(err)) return sendCalendarImageMigrationError(res);
    res.status(500).json({ error: err.message });
  }
});

router.post('/office-calendar-images', requireAdminOrHr, async (req, res) => {
  try {
    const from = String(req.body?.from || '').trim();
    const to = String(req.body?.to || from).trim();
    if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to)) {
      return res.status(400).json({ error: 'from and to must be YYYY-MM-DD' });
    }
    if (to < from) return res.status(400).json({ error: '"to" must be on or after "from"' });
    let imageUrl;
    try {
      imageUrl = normalizeHolidayImageUrl(req.body?.image_url);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }
    if (!imageUrl) return res.status(400).json({ error: 'image_url required' });

    const { data, error } = await supabase
      .from('office_calendar_images')
      .insert({ from_date: from, to_date: to, image_url: imageUrl })
      .select('id, from_date, to_date, image_url')
      .single();
    if (error) throw error;
    await replaceCalendarImagesInRange(from, to, { excludeImageId: data.id });
    res.status(201).json({ image: toCalendarImageDto(data) });
  } catch (err) {
    if (isMissingCalendarImageSchema(err)) return sendCalendarImageMigrationError(res);
    res.status(500).json({ error: err.message });
  }
});

router.patch('/office-calendar-images/:id', requireAdminOrHr, async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const body = req.body || {};
    const { data: current, error: readError } = await supabase
      .from('office_calendar_images')
      .select('id, from_date, to_date, image_url')
      .eq('id', req.params.id)
      .maybeSingle();
    if (readError) throw readError;
    if (!current) return res.status(404).json({ error: 'Calendar image not found' });

    const from = body.from !== undefined ? String(body.from).trim() : current.from_date;
    const to = body.to !== undefined ? String(body.to).trim() : current.to_date;
    if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to)) {
      return res.status(400).json({ error: 'from and to must be YYYY-MM-DD' });
    }
    if (to < from) return res.status(400).json({ error: '"to" must be on or after "from"' });
    const updates = { from_date: from, to_date: to };
    if (body.image_url !== undefined) {
      try {
        updates.image_url = normalizeHolidayImageUrl(body.image_url);
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }
      if (!updates.image_url) return res.status(400).json({ error: 'image_url required' });
    }

    const { data, error } = await supabase
      .from('office_calendar_images')
      .update(updates)
      .eq('id', req.params.id)
      .select('id, from_date, to_date, image_url')
      .single();
    if (error) throw error;
    if (updates.image_url || current.image_url) {
      await replaceCalendarImagesInRange(from, to, { excludeImageId: current.id });
    }
    res.json({ image: toCalendarImageDto(data) });
  } catch (err) {
    if (isMissingCalendarImageSchema(err)) return sendCalendarImageMigrationError(res);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/office-calendar-images/:id', requireAdminOrHr, async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const date = String(req.query.date || '').trim();
    if (date) {
      if (!ISO_DATE_RE.test(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
      const { data: current, error: readError } = await supabase
        .from('office_calendar_images')
        .select('id, from_date, to_date, image_url, created_at')
        .eq('id', req.params.id)
        .maybeSingle();
      if (readError) throw readError;
      if (!current) return res.status(404).json({ error: 'Calendar image not found' });
      if (date < current.from_date || date > current.to_date) {
        return res.status(400).json({ error: 'date is outside the calendar image range' });
      }
      await preserveRangeOutside('office_calendar_images', current, date, date);
      return res.json({ ok: true });
    }
    const { error } = await supabase
      .from('office_calendar_images')
      .delete()
      .eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    if (isMissingCalendarImageSchema(err)) return sendCalendarImageMigrationError(res);
    res.status(500).json({ error: err.message });
  }
});

// Body: { from, to, name, image_url? }. "to" defaults to "from"; one row stores the full range.
router.post('/office-holidays', requireAdminOrHr, async (req, res) => {
  try {
    const from = String(req.body?.from || req.body?.date || '').trim();
    const to = String(req.body?.to || from).trim();
    const name = String(req.body?.name || '').trim();
    if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to)) {
      return res.status(400).json({ error: 'from and to must be YYYY-MM-DD' });
    }
    if (to < from) return res.status(400).json({ error: '"to" must be on or after "from"' });
    if (!name) return res.status(400).json({ error: 'name required' });
    let imageUrl;
    try {
      imageUrl = normalizeHolidayImageUrl(req.body?.image_url);
    } catch (err) {
      return res.status(400).json({ error: err.message });
    }

    const { data, error } = await supabase
      .from('office_holidays')
      .insert({ from_date: from, to_date: to, title: name, image_url: imageUrl })
      .select('id, from_date, to_date, title, image_url')
      .single();
    if (error) throw error;
    if (imageUrl) {
      await replaceCalendarImagesInRange(from, to, { excludeHolidayId: data.id });
    }
    res.status(201).json({ holiday: toHolidayDto(data) });
  } catch (err) {
    if (isMissingCalendarImageSchema(err)) return sendCalendarImageMigrationError(res);
    res.status(500).json({ error: err.message });
  }
});

router.delete('/office-holidays/:id', requireAdminOrHr, async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const date = String(req.query.date || '').trim();
    if (date) {
      if (!ISO_DATE_RE.test(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
      const { data: current, error: readError } = await supabase
        .from('office_holidays')
        .select('id, from_date, to_date, title, image_url, created_at')
        .eq('id', req.params.id)
        .maybeSingle();
      if (readError) throw readError;
      if (!current) return res.status(404).json({ error: 'Holiday not found' });
      if (date < current.from_date || date > current.to_date) {
        return res.status(400).json({ error: 'date is outside the holiday range' });
      }
      await preserveRangeOutside('office_holidays', current, date, date);
      return res.json({ ok: true });
    }
    const { error } = await supabase.from('office_holidays').delete().eq('id', req.params.id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.delete('/office-holidays/:id/image', requireAdminOrHr, async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const date = String(req.query.date || '').trim();
    if (!ISO_DATE_RE.test(date)) return res.status(400).json({ error: 'date must be YYYY-MM-DD' });
    const { data: current, error: readError } = await supabase
      .from('office_holidays')
      .select('id, from_date, to_date, title, image_url, created_at')
      .eq('id', req.params.id)
      .maybeSingle();
    if (readError) throw readError;
    if (!current) return res.status(404).json({ error: 'Holiday not found' });
    if (date < current.from_date || date > current.to_date) {
      return res.status(400).json({ error: 'date is outside the holiday range' });
    }
    if (!current.image_url) return res.json({ ok: true });
    await clearHolidayImagesInRange(current, date, date);
    res.json({ ok: true });
  } catch (err) {
    if (isMissingCalendarImageSchema(err)) return sendCalendarImageMigrationError(res);
    res.status(500).json({ error: err.message });
  }
});

// Edits an existing holiday range in place (no new row). Body may contain from, to and/or name.
router.patch('/office-holidays/:id', requireAdminOrHr, async (req, res) => {
  try {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ error: 'Invalid id' });
    const body = req.body || {};
    const { data: current, error: readErr } = await supabase
      .from('office_holidays')
      .select('id, from_date, to_date, title, image_url')
      .eq('id', req.params.id)
      .maybeSingle();
    if (readErr) throw readErr;
    if (!current) return res.status(404).json({ error: 'Holiday not found' });

    const from = body.from !== undefined ? String(body.from).trim() : current.from_date;
    const to = body.to !== undefined ? String(body.to).trim() : current.to_date;
    const name = body.name !== undefined ? String(body.name).trim() : current.title;
    if (!ISO_DATE_RE.test(from) || !ISO_DATE_RE.test(to)) {
      return res.status(400).json({ error: 'from and to must be YYYY-MM-DD' });
    }
    if (to < from) return res.status(400).json({ error: '"to" must be on or after "from"' });
    if (!name) return res.status(400).json({ error: 'name required' });

    const updates = { from_date: from, to_date: to, title: name };
    if (body.image_url !== undefined) {
      try {
        updates.image_url = normalizeHolidayImageUrl(body.image_url);
      } catch (err) {
        return res.status(400).json({ error: err.message });
      }
    }
    const { data, error } = await supabase
      .from('office_holidays')
      .update(updates)
      .eq('id', req.params.id)
      .select('id, from_date, to_date, title, image_url')
      .single();
    if (error) throw error;
    const resultingImageUrl = updates.image_url !== undefined ? updates.image_url : current.image_url;
    if (resultingImageUrl) {
      await replaceCalendarImagesInRange(from, to, { excludeHolidayId: current.id });
    }
    res.json({ holiday: toHolidayDto(data) });
  } catch (err) {
    if (isMissingCalendarImageSchema(err)) return sendCalendarImageMigrationError(res);
    res.status(500).json({ error: err.message });
  }
});

module.exports = router;
module.exports.RECRUIT_STATUSES = RECRUIT_STATUSES;
