const express = require('express');
const multer  = require('multer');
const supabase = require('../lib/supabaseClient');
const {
  requireAuth,
  requireAdmin,
  requireUserPermission,
} = require('../middleware/auth');

const router = express.Router();
router.use(requireAuth);

// 50 MB total limit (drawings can be large DWG/PDF files)
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 50 * 1024 * 1024 }
});

const SITE_FILES_BUCKET = 'site-files';
const LEGACY_BUCKET = 'task-files';
const requireCanUploadFiles = requireUserPermission('can_upload_files');
const requireCanViewAllFiles = requireUserPermission('can_view_all_files');

function safePathSegment(value) {
  return String(value || '')
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '') || 'files';
}

function sitePathSegment(value, fallback) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 63) || fallback;
}

function isValidDateOnly(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

function siteUploadFolder(siteName, folderType, dateValue) {
  const date = new Date(`${dateValue}T00:00:00`);
  if (Number.isNaN(date.getTime())) throw new Error('Invalid upload date');
  const site = sitePathSegment(siteName, 'site');
  const type = sitePathSegment(folderType, 'files');
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${site}/${type}/${year}/${month}/${day}`;
}

function siteDocumentUploadFolder(siteName, folderType, dateValue) {
  return `site-documents/${siteUploadFolder(siteName, folderType, dateValue)}`;
}

async function uploadToSiteFiles(file, path) {
  const { error } = await supabase.storage.from(SITE_FILES_BUCKET).upload(path, file.buffer, {
    contentType: file.mimetype || 'application/octet-stream',
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(SITE_FILES_BUCKET).getPublicUrl(path);
  return { name: file.originalname, url: data.publicUrl, path };
}

async function uploadSiteDocumentFile(file, siteName, folderType, uploadDate) {
  const safeName = String(file.originalname || 'file').replace(/[^a-zA-Z0-9_.-]/g, '_');
  const folder = siteDocumentUploadFolder(siteName, folderType, uploadDate);
  return uploadToSiteFiles(file, `${folder}/${safeName}`);
}

async function uploadDrawingFile(file, siteName, drawingDate, category) {
  const safeName = String(file.originalname || 'file').replace(/[^a-zA-Z0-9_.-]/g, '_');
  const folder = siteUploadFolder(siteName, 'Drawings', drawingDate);
  const safeCategory = safePathSegment(category || 'Uncategorised');
  return uploadToSiteFiles(file, `${folder}/${safeCategory}/${safeName}`);
}

function bucketFromPublicUrl(url) {
  const match = String(url || '').match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)/);
  return match ? decodeURIComponent(match[1]) : null;
}

async function removeStoredFiles(files, legacyPathPrefix) {
  const byBucket = new Map();
  for (const file of files) {
    if (!file?.path) continue;
    const bucket = bucketFromPublicUrl(file.url)
      || (file.path.startsWith(legacyPathPrefix) ? LEGACY_BUCKET : SITE_FILES_BUCKET);
    if (!byBucket.has(bucket)) byBucket.set(bucket, []);
    byBucket.get(bucket).push(file.path);
  }

  const errors = [];
  for (const [bucket, paths] of byBucket) {
    const { error } = await supabase.storage.from(bucket).remove(paths);
    if (error) errors.push(`${bucket}: ${error.message}`);
  }
  return errors;
}

// ─── Full select shape ──────────────────────────────────────────────────────────
const DRAWING_SELECT = `
  id, category, sub_cat_1, sub_cat_2, sub_cat_3,
  drawing_date, revision, remarks, file_urls, file_paths, created_at,
  project:projects!drawings_project_id_fkey ( id, name ),
  head_user:users!drawings_head_id_fkey ( id, full_name ),
  added_by_user:users!drawings_added_by_fkey ( id, full_name )
`;

router.get('/folder-types', requireCanUploadFiles, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('site_folder_types')
      .select('id, name')
      .order('name');
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    console.error('List site folder types error:', err.message);
    res.status(500).json({ error: 'Could not load folder types' });
  }
});

router.post('/folder-types', requireAdmin, async (req, res) => {
  const name = String(req.body?.name || '').trim();
  if (!name || name.length > 60) {
    return res.status(400).json({ error: 'Folder type name must be between 1 and 60 characters' });
  }
  try {
    const { data, error } = await supabase
      .from('site_folder_types')
      .insert({ name })
      .select('id, name')
      .single();
    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'That folder type already exists' });
      }
      throw error;
    }
    res.status(201).json(data);
  } catch (err) {
    console.error('Add site folder type error:', err.message);
    res.status(500).json({ error: 'Could not add folder type' });
  }
});

// ─── List all drawings ─────────────────────────────────────────────────────────
router.get('/', requireCanViewAllFiles, async (req, res) => {
  try {
    let query = supabase
      .from('drawings')
      .select(DRAWING_SELECT)
      .order('created_at', { ascending: false });

    if (req.query.project_id) query = query.eq('project_id', req.query.project_id);
    if (req.query.category)   query = query.eq('category', req.query.category);

    const { data, error } = await query;
    if (error) throw error;
    res.json(data);
  } catch (err) {
    console.error('List drawings error:', err.message);
    res.status(500).json({ error: 'Could not load drawings' });
  }
});

// ─── Add drawing (multipart) ──────────────────────────────────────────────────
router.post('/', requireCanUploadFiles, upload.array('files', 20), async (req, res) => {
  try {
    const { project_id, category, sub_cat_1, sub_cat_2, sub_cat_3,
            drawing_date, head_id, revision, remarks } = req.body || {};

    if (!project_id || !category || !drawing_date || !head_id) {
      return res.status(400).json({ error: 'Please fill in all required fields' });
    }
    if (!Array.isArray(req.files) || req.files.length === 0) {
      return res.status(400).json({ error: 'Please attach at least one drawing file' });
    }

    // Upload all attached files to Supabase Storage
    const fileUrls  = [];
    const filePaths = [];
    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('name')
      .eq('id', project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project?.name) return res.status(400).json({ error: 'Selected site was not found' });

    for (const file of req.files) {
      const { url, path } = await uploadDrawingFile(
        file, project.name, drawing_date, category,
      );
      fileUrls.push(url);
      filePaths.push(path);
    }

    const { data, error } = await supabase
      .from('drawings')
      .insert({
        project_id,
        category,
        sub_cat_1: sub_cat_1 || null,
        sub_cat_2: sub_cat_2 || null,
        sub_cat_3: sub_cat_3 || null,
        drawing_date,
        head_id,
        revision: revision || 'R0',
        remarks: remarks || null,
        file_urls: fileUrls,
        file_paths: filePaths,
        added_by: req.user.id
      })
      .select(DRAWING_SELECT)
      .single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (err) {
    console.error('Add drawing error:', err.message);
    res.status(500).json({ error: err.message || 'Could not save drawing' });
  }
});

router.post('/commit', requireCanUploadFiles, async (req, res) => {
  try {
    const {
      project_id,
      category,
      sub_cat_1,
      sub_cat_2,
      sub_cat_3,
      drawing_date,
      head_id,
      revision,
      remarks,
      file_paths,
    } = req.body || {};

    if (!project_id || !category || !isValidDateOnly(drawing_date) || !head_id) {
      return res.status(400).json({ error: 'Please fill in all required fields with a valid drawing date' });
    }
    if (!Array.isArray(file_paths) || file_paths.length === 0) {
      return res.status(400).json({ error: 'Please upload at least one drawing file' });
    }

    const { data: project, error: projectError } = await supabase
      .from('projects')
      .select('name')
      .eq('id', project_id)
      .maybeSingle();
    if (projectError) throw projectError;
    if (!project?.name) return res.status(400).json({ error: 'Selected site was not found' });

    const expectedPrefix = `${siteUploadFolder(project.name, 'Drawings', drawing_date)}/${safePathSegment(category)}/`;
    const paths = file_paths.map((path) => String(path || ''));
    const uniquePaths = new Set(paths);
    if (
      uniquePaths.size !== paths.length ||
      paths.some((path) => {
        const fileName = path.slice(expectedPrefix.length);
        return !path.startsWith(expectedPrefix) || !/^[a-zA-Z0-9_.-]+$/.test(fileName);
      })
    ) {
      return res.status(400).json({ error: 'Drawing file paths are invalid for the selected site and date' });
    }

    const fileUrls = paths.map((path) =>
      supabase.storage.from(SITE_FILES_BUCKET).getPublicUrl(path).data.publicUrl,
    );
    const { data, error } = await supabase
      .from('drawings')
      .insert({
        project_id,
        category,
        sub_cat_1: sub_cat_1 || null,
        sub_cat_2: sub_cat_2 || null,
        sub_cat_3: sub_cat_3 || null,
        drawing_date,
        head_id,
        revision: revision || 'R0',
        remarks: remarks || null,
        file_urls: fileUrls,
        file_paths: paths,
        added_by: req.user.id,
      })
      .select(DRAWING_SELECT)
      .single();

    if (error) throw error;
    res.status(201).json(data);
  } catch (err) {
    console.error('Commit drawing error:', err.message);
    res.status(500).json({ error: err.message || 'Could not save drawing' });
  }
});

router.get('/site-documents', requireCanViewAllFiles, async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('site_documents')
      .select('id, site_name, folder_type_id, folder_type, document_date, info, file_urls, uploaded_by, created_at')
      .order('created_at', { ascending: false });
    if (error) throw error;
    res.json(data || []);
  } catch (err) {
    console.error('List site documents error:', err.message);
    res.status(500).json({ error: 'Could not load site documents' });
  }
});

router.post('/site-documents', requireCanUploadFiles, upload.array('files', 20), async (req, res) => {
  const siteName = String(req.body?.site_name || '').trim();
  const folderTypeId = String(req.body?.folder_type_id || '').trim();
  const documentDate = String(req.body?.document_date || '').trim();
  const info = String(req.body?.info || '').trim();
  if (!siteName || !folderTypeId || !isValidDateOnly(documentDate)) {
    return res.status(400).json({ error: 'Please select a site, folder type, and valid received date' });
  }
  if (!req.files?.length) {
    return res.status(400).json({ error: 'Please attach at least one file' });
  }

  const uploaded = [];
  try {
    const { data: folderType, error: typeError } = await supabase
      .from('site_folder_types')
      .select('id, name')
      .eq('id', folderTypeId)
      .maybeSingle();
    if (typeError) throw typeError;
    if (!folderType) return res.status(400).json({ error: 'Selected folder type was not found' });

    for (const file of req.files) {
      uploaded.push(await uploadSiteDocumentFile(file, siteName, folderType.name, documentDate));
    }

    const { data, error } = await supabase
      .from('site_documents')
      .insert({
        site_name: siteName,
        folder_type_id: folderType.id,
        folder_type: folderType.name,
        document_date: documentDate,
        info,
        file_urls: uploaded,
        uploaded_by: req.user.full_name || req.user.username || '',
      })
      .select('id, site_name, folder_type_id, folder_type, document_date, info, file_urls, created_at')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) {
    if (uploaded.length) {
      const cleanupErrors = await removeStoredFiles(uploaded, 'site-documents/');
      if (cleanupErrors.length) {
        console.error('Site document upload cleanup error:', cleanupErrors.join('; '));
      }
    }
    console.error('Add site document error:', err.message);
    res.status(500).json({ error: err.message || 'Could not upload site documents' });
  }
});

// Files are already in Storage (uploaded by the browser), so only the record is
// saved here. This avoids the ~4.5 MB request body limit on Vercel.
router.post('/site-documents/commit', requireCanUploadFiles, async (req, res) => {
  const siteName = String(req.body?.site_name || '').trim();
  const folderTypeId = String(req.body?.folder_type_id || '').trim();
  const documentDate = String(req.body?.document_date || '').trim();
  const info = String(req.body?.info || '').trim();
  const files = Array.isArray(req.body?.files) ? req.body.files : [];
  if (!siteName || !folderTypeId || !isValidDateOnly(documentDate)) {
    return res.status(400).json({ error: 'Please select a site, folder type, and valid received date' });
  }
  if (!files.length || files.length > 20) {
    return res.status(400).json({ error: 'Please attach between 1 and 20 files' });
  }

  try {
    const { data: folderType, error: typeError } = await supabase
      .from('site_folder_types')
      .select('id, name')
      .eq('id', folderTypeId)
      .maybeSingle();
    if (typeError) throw typeError;
    if (!folderType) return res.status(400).json({ error: 'Selected folder type was not found' });

    const prefix = `${siteDocumentUploadFolder(siteName, folderType.name, documentDate)}/`;
    const invalid = files.some((file) => {
      const path = String(file?.path || '');
      return !path.startsWith(prefix) || !/^[a-zA-Z0-9_.-]+$/.test(path.slice(prefix.length));
    });
    if (invalid) return res.status(400).json({ error: 'Uploaded file paths are invalid' });

    const stored = files.map((file) => ({
      name: String(file.name || 'file'),
      url: supabase.storage.from(SITE_FILES_BUCKET).getPublicUrl(file.path).data.publicUrl,
      path: file.path,
    }));

    const { data, error } = await supabase
      .from('site_documents')
      .insert({
        site_name: siteName,
        folder_type_id: folderType.id,
        folder_type: folderType.name,
        document_date: documentDate,
        info,
        file_urls: stored,
        uploaded_by: req.user.full_name || req.user.username || '',
      })
      .select('id, site_name, folder_type_id, folder_type, document_date, info, file_urls, created_at')
      .single();
    if (error) throw error;
    res.status(201).json(data);
  } catch (err) {
    console.error('Commit site document error:', err.message);
    res.status(500).json({ error: err.message || 'Could not save site documents' });
  }
});

router.delete('/site-documents/:id', requireAdmin, async (req, res) => {
  try {
    const { data: document, error: fetchError } = await supabase
      .from('site_documents')
      .select('id, file_urls')
      .eq('id', req.params.id)
      .maybeSingle();
    if (fetchError) throw fetchError;
    if (!document) return res.status(404).json({ error: 'File record not found' });

    const { error: deleteError } = await supabase
      .from('site_documents')
      .delete()
      .eq('id', document.id);
    if (deleteError) throw deleteError;

    const fileUrls = Array.isArray(document.file_urls) ? document.file_urls : [];
    const files = fileUrls
      .filter((file) => typeof file !== 'string')
      .map((file) => ({ path: file?.path, url: file?.url }))
      .filter((file) => file.path);
    let cleanupWarning = null;
    if (files.length) {
      const cleanupErrors = await removeStoredFiles(files, 'site-documents/');
      if (cleanupErrors.length) {
        cleanupWarning = 'The record was deleted, but one or more stored files could not be removed.';
        console.error('Delete site document storage cleanup error:', cleanupErrors.join('; '));
      }
    }

    res.json({ ok: true, cleanupWarning });
  } catch (err) {
    console.error('Delete site document error:', err.message);
    res.status(500).json({ error: err.message || 'Could not delete file record' });
  }
});

// ─── Delete drawing (admin only) — removes files from storage too ──────────────
router.delete('/:id', requireAdmin, async (req, res) => {
  try {
    const { id } = req.params;

    // Fetch file_paths first so we can remove them from storage
    const { data: drawing, error: fetchErr } = await supabase
      .from('drawings')
      .select('id, file_paths, file_urls')
      .eq('id', id)
      .maybeSingle();
    if (fetchErr) throw fetchErr;
    if (!drawing) return res.status(404).json({ error: 'Drawing not found' });

    // Remove files from Supabase Storage (non-critical — don't fail if files missing)
    if (drawing.file_paths && drawing.file_paths.length > 0) {
      const urls = Array.isArray(drawing.file_urls) ? drawing.file_urls : [];
      const cleanupErrors = await removeStoredFiles(
        drawing.file_paths.map((path, index) => ({ path, url: urls[index] })),
        'drawings/',
      );
      if (cleanupErrors.length) {
        console.error('Delete drawing storage cleanup error:', cleanupErrors.join('; '));
      }
    }

    const { error } = await supabase.from('drawings').delete().eq('id', id);
    if (error) throw error;
    res.json({ ok: true });
  } catch (err) {
    console.error('Delete drawing error:', err.message);
    res.status(500).json({ error: err.message || 'Could not delete drawing' });
  }
});

module.exports = router;
