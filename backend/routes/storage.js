const express = require('express');
const multer = require('multer');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdmin } = require('../middleware/auth');

const router = express.Router();
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 50 * 1024 * 1024 } });

const SHARED_BUCKET = 'site-files';
const STORAGE_LIST_PAGE_SIZE = 1000;
const STORAGE_REMOVE_BATCH_SIZE = 100;
/** Preferred per-file limit (requires project global Storage limit ≥ this). */
const BUCKET_FILE_SIZE_LIMIT = 5 * 1024 * 1024 * 1024; // 5 GiB
/** Fall back to the largest limit accepted by the project-wide Storage cap. */
const BUCKET_FILE_SIZE_LIMITS = [
  BUCKET_FILE_SIZE_LIMIT,
  1024 * 1024 * 1024,
  500 * 1024 * 1024,
  100 * 1024 * 1024,
  50 * 1024 * 1024,
];

/** Match Supabase Storage isValidKey (ASCII / S3-safe). */
function sanitizeStorageKey(path) {
  return String(path || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\\/g, '/')
    .replace(/^\/+/, '')
    .split('/')
    .filter((p) => p && p !== '.' && p !== '..')
    .map((seg) => {
      const cleaned = seg
        .replace(/[^\w!.\-*'() &$@=;:+,?]/g, '_')
        .replace(/_+/g, '_')
        .replace(/^[_ .]+|[_ .]+$/g, '');
      return cleaned || 'file';
    })
    .join('/');
}

async function applyBucketFileSizeLimit(bucketName) {
  for (const limit of BUCKET_FILE_SIZE_LIMITS) {
    const { error } = await supabase.storage.updateBucket(bucketName, {
      public: true,
      fileSizeLimit: limit,
    });
    if (!error) {
      if (limit < BUCKET_FILE_SIZE_LIMIT) {
        console.warn(
          `[storage] ${bucketName}: fileSizeLimit set to ${limit} bytes (project global cap blocks 5GB). Raise Storage → Global file size limit in Supabase Dashboard, then re-run ensure-bucket.`
        );
      }
      return limit;
    }
  }
  console.warn(
    `[storage] ${bucketName}: could not configure a bucket file-size limit; check the project-wide Storage limit.`,
  );
  return null;
}

async function ensurePublicBucket(bucketName) {
  const { data: existing } = await supabase.storage.getBucket(bucketName);
  if (existing) {
    await applyBucketFileSizeLimit(bucketName);
    return { bucket: bucketName, created: false };
  }

  const { error: createErr } = await supabase.storage.createBucket(bucketName, {
    public: true,
    fileSizeLimit: BUCKET_FILE_SIZE_LIMITS[BUCKET_FILE_SIZE_LIMITS.length - 1],
  });

  if (createErr && !/already exists/i.test(createErr.message || '')) {
    throw new Error(createErr.message);
  }

  await applyBucketFileSizeLimit(bucketName);
  return { bucket: bucketName, created: true };
}

function validateMonthlyReportFolderPath(value) {
  const path = String(value || '').replace(/^\/+|\/+$/g, '');
  const parts = path.split('/');
  if (
    parts.length !== 6
    || parts[1] !== 'monthly'
    || !/^[a-z0-9-]+$/.test(parts[0])
    || !/^\d{4}$/.test(parts[2])
    || !/^\d{2}$/.test(parts[3])
    || !/^[a-z0-9-]+$/.test(parts[4])
    || !/^\d+$/.test(parts[5])
  ) {
    throw new Error('Monthly report folder path is invalid');
  }
  return path;
}

async function listMonthlyReportFiles(folderPath) {
  const folders = [folderPath];
  const files = [];
  let visitedFolders = 0;

  while (folders.length) {
    const current = folders.pop();
    visitedFolders += 1;
    if (visitedFolders > 10000) throw new Error('Monthly report folder has too many nested folders');

    let offset = 0;
    for (;;) {
      const { data, error } = await supabase.storage.from(SHARED_BUCKET).list(current, {
        limit: STORAGE_LIST_PAGE_SIZE,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) throw new Error(`Could not list monthly report files: ${error.message}`);

      const items = data || [];
      items.forEach((item) => {
        if (!item?.name || item.name === '.emptyFolderPlaceholder') return;
        const path = `${current}/${item.name}`;
        if (item.id) files.push(path);
        else folders.push(path);
      });

      if (items.length < STORAGE_LIST_PAGE_SIZE) break;
      offset += STORAGE_LIST_PAGE_SIZE;
      if (offset >= STORAGE_LIST_PAGE_SIZE * 100) {
        throw new Error('Monthly report folder contains too many files to delete safely');
      }
    }
  }

  return files;
}

router.delete('/monthly-reports/:id', requireAuth, requireAdmin, async (req, res) => {
  try {
    const { data: report, error: findError } = await supabase
      .from('monthly_reports')
      .select('id, folder_path')
      .eq('id', req.params.id)
      .maybeSingle();
    if (findError) throw findError;
    if (!report) return res.status(404).json({ error: 'Monthly report not found' });

    if (report.folder_path) {
      const folderPath = validateMonthlyReportFolderPath(report.folder_path);
      const files = await listMonthlyReportFiles(folderPath);
      for (let i = 0; i < files.length; i += STORAGE_REMOVE_BATCH_SIZE) {
        const { error } = await supabase.storage
          .from(SHARED_BUCKET)
          .remove(files.slice(i, i + STORAGE_REMOVE_BATCH_SIZE));
        if (error) throw new Error(`Could not delete monthly report files: ${error.message}`);
      }
    }

    const { error: deleteError } = await supabase
      .from('monthly_reports')
      .delete()
      .eq('id', report.id);
    if (deleteError) throw deleteError;

    res.json({ ok: true });
  } catch (err) {
    console.error('Delete monthly report error:', err.message);
    res.status(500).json({ error: err.message || 'Could not delete monthly report' });
  }
});

router.get('/list', requireAuth, async (req, res) => {
  try {
    const prefix = String(req.query.path || '').replace(/^\/+|\/+$/g, '');
    if (!prefix) return res.status(400).json({ error: 'Missing path' });
    const bucket = req.query.bucket || SHARED_BUCKET;
    const rows = [];
    for (let offset = 0; offset < 8000; offset += 1000) {
      const { data, error } = await supabase.storage.from(bucket).list(prefix, {
        limit: 1000,
        offset,
        sortBy: { column: 'name', order: 'asc' },
      });
      if (error) return res.status(500).json({ error: error.message });
      rows.push(...(data || []));
      if (!data || data.length < 1000) break;
    }
    const items = rows
      .filter((it) => it.name && it.name !== '.emptyFolderPlaceholder')
      .map((it) => {
        const isFolder = !it.id;
        const fullPath = `${prefix}/${it.name}`;
        const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(fullPath);
        return {
          name: it.name,
          path: fullPath,
          isFolder,
          size: it.metadata?.size || 0,
          updatedAt: it.updated_at || it.created_at || null,
          publicUrl: isFolder ? null : urlData.publicUrl,
        };
      });
    res.json({ path: prefix, items });
  } catch (err) {
    console.error('storage list error:', err.message);
    res.status(500).json({ error: err.message || 'Could not list folder' });
  }
});

router.post('/ensure-bucket', requireAuth, async (req, res) => {
  try {
    const result = await ensurePublicBucket(SHARED_BUCKET);
    await ensurePublicBucket('attendance-photos').catch(() => null);
    await ensurePublicBucket('documents').catch(() => null);
    const { data: bucketMeta } = await supabase.storage.getBucket(SHARED_BUCKET);
    res.json({
      ...result,
      fileSizeLimit: bucketMeta?.file_size_limit ?? null,
      fileSizeLimitHint:
        bucketMeta?.file_size_limit && bucketMeta.file_size_limit < BUCKET_FILE_SIZE_LIMIT
          ? 'Project global Storage file size limit is below 5GB. Set it in Supabase → Project Settings → Storage, then upload again.'
          : null,
    });
  } catch (err) {
    console.error('ensure-bucket error:', err.message);
    res.status(500).json({ error: err.message || 'Could not provision bucket' });
  }
});

/**
 * Signed upload URL so the browser can PUT straight to Supabase. The /upload
 * proxy below runs as a serverless function with a ~4.5 MB body cap, so
 * anything bigger has to skip it (it came back as 413 Content Too Large).
 */
router.post('/signed-upload', requireAuth, async (req, res) => {
  try {
    const path = sanitizeStorageKey(req.body.path || '');
    if (!path) return res.status(400).json({ error: 'Missing path' });

    const bucket = req.body.bucket || SHARED_BUCKET;
    await ensurePublicBucket(bucket);

    const { data, error } = await supabase.storage
      .from(bucket)
      .createSignedUploadUrl(path, { upsert: true });

    if (error) {
      console.error('signed-upload error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(path);
    res.json({
      bucket,
      path: data.path,
      token: data.token,
      signedUrl: data.signedUrl,
      publicUrl: urlData.publicUrl,
    });
  } catch (err) {
    console.error('signed-upload error:', err.message);
    res.status(500).json({ error: err.message || 'Could not prepare upload' });
  }
});

/**
 * Upload file via service_role — bypasses Storage RLS that blocks anon key.
 * Body JSON: { path, contentType?, dataUrl } OR multipart field "file" + path
 */
router.post('/upload', requireAuth, upload.single('file'), async (req, res) => {
  try {
    await ensurePublicBucket(SHARED_BUCKET);

    let buffer;
    let contentType = req.body.contentType || 'application/octet-stream';
    let path = sanitizeStorageKey(req.body.path || '');

    if (!path) {
      return res.status(400).json({ error: 'Missing path' });
    }

    if (req.file) {
      buffer = req.file.buffer;
      contentType = req.file.mimetype || contentType;
    } else if (req.body.dataUrl) {
      const m = String(req.body.dataUrl).match(/^data:([^;]+);base64,(.+)$/);
      if (!m) return res.status(400).json({ error: 'Invalid dataUrl' });
      contentType = m[1] || contentType;
      buffer = Buffer.from(m[2], 'base64');
    } else if (req.body.base64) {
      buffer = Buffer.from(req.body.base64, 'base64');
    } else {
      return res.status(400).json({ error: 'Missing file or dataUrl' });
    }

    const bucket = req.body.bucket || SHARED_BUCKET;
    if (bucket !== SHARED_BUCKET && bucket !== 'attendance-photos' && bucket !== 'documents') {
      await ensurePublicBucket(bucket);
    }

    const { error } = await supabase.storage.from(bucket).upload(path, buffer, {
      contentType,
      upsert: true,
    });

    if (error) {
      console.error('storage upload error:', error.message);
      return res.status(500).json({ error: error.message });
    }

    const { data: urlData } = supabase.storage.from(bucket).getPublicUrl(path);
    res.json({ publicUrl: urlData.publicUrl, path, bucket });
  } catch (err) {
    console.error('upload error:', err.message);
    res.status(500).json({ error: err.message || 'Upload failed' });
  }
});

module.exports = router;
