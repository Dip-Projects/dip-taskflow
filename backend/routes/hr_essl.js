// HR: import eSSL attendance (parsed from Excel in the browser) into public.attendance.
const express = require('express');
const supabase = require('../lib/supabaseClient');
const { requireAuth, requireAdminOrHr } = require('../middleware/auth');

const router = express.Router();
const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Office PC sync program logs in with a secret key instead of an HR session
function requireSyncKey(req, res, next) {
  const key = process.env.ESSL_SYNC_KEY;
  if (!key || req.get('x-essl-key') !== key) return res.status(401).json({ error: 'Wrong or missing eSSL sync key' });
  next();
}

async function importRows(req, res) {
  try {
    const rows = Array.isArray(req.body.rows) ? req.body.rows : [];
    const map = req.body.map || {};
    if (!rows.length || rows.length > 5000) return res.status(400).json({ error: 'Send 1 to 5000 rows' });

    const { data: users, error } = await supabase.from('users').select('username, full_name').neq('role', 'client');
    if (error) throw error;
    const byName = new Map();
    const usernames = new Set(users.map((u) => u.username));
    // A name shared by two users is left unmatched, so HR picks the right one
    users.forEach((u) => {
      const k = norm(u.full_name);
      byName.set(k, byName.has(k) ? null : u.username);
    });
    const match = (r) => (usernames.has(map[r.code]) ? map[r.code] : byName.get(norm(r.name)) || null);
    const matched = rows.map((r) => ({ ...r, user_name: match(r) }));

    const unmatched = [...new Set(matched.filter((r) => !r.user_name).map((r) => `${r.code} ${r.name}`))];
    if (req.body.preview) return res.json({ users, rows: matched, unmatched });

    let saved = 0, skipped = 0;
    const failed = [];
    for (const r of matched) {
      if (!r.user_name || !/^\d{4}-\d{2}-\d{2}$/.test(r.date)) { skipped++; continue; }
      const at = (t) => (t ? new Date(`${r.date}T${t}:00+05:30`).toISOString() : null);
      try {
        const { data: old, error: e1 } = await supabase.from('attendance')
          .select('id, clock_in, clock_out, clock_out_image, clock_out_location').eq('user_name', r.user_name).eq('date', r.date).maybeSingle();
        if (e1) throw e1;
        // Only fill blanks: app clock-ins (photo/location) are never overwritten
        const patch = {};
        if (r.in && !old?.clock_in) patch.clock_in = at(r.in);
        // A later machine punch replaces an earlier machine clock-out, never an app one
        const start = old?.clock_in || at(r.in);
        const fromApp = old?.clock_out_image || old?.clock_out_location;
        if (r.out && !fromApp && new Date(at(r.out)) - new Date(start) >= 10 * 60000 &&
            (!old?.clock_out || new Date(at(r.out)) > new Date(old.clock_out))) patch.clock_out = at(r.out);
        if (!Object.keys(patch).length) { skipped++; continue; }
        const q = old
          ? supabase.from('attendance').update(patch).eq('id', old.id)
          : supabase.from('attendance').insert({ user_name: r.user_name, date: r.date, status: 'present', ...patch });
        const { error: e2 } = await q;
        if (e2) throw e2;
        saved++;
      } catch (e) {
        failed.push(`${r.user_name} ${r.date}: ${e.message}`);
      }
    }
    res.json({ saved, skipped, failed, unmatched });
  } catch (err) {
    console.error('essl import:', err.message);
    res.status(500).json({ error: err.message || 'Import failed' });
  }
}

router.post('/', requireAuth, requireAdminOrHr, importRows);
router.post('/sync', requireSyncKey, importRows);

module.exports = router;
