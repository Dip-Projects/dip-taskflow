import { useState } from 'react';
import { api } from '../../lib/api';
import { parseEssl } from './esslParse';

export default function EsslUpload({ onDone }) {
  const [data, setData] = useState(null);
  const [map, setMap] = useState(() => {
    try { return JSON.parse(localStorage.getItem('essl_map') || '{}'); } catch { return {}; }
  });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState('');

  const send = (body) => api('/hr/essl', { method: 'POST', body: JSON.stringify(body) });

  const run = async (fn) => {
    setBusy(true);
    setMsg('');
    try { await fn(); } catch (e) { setMsg(e.message || 'Upload failed'); } finally { setBusy(false); }
  };

  const pick = (e) => {
    const file = e.target.files[0];
    e.target.value = '';
    if (!file) return;
    setData(null);
    run(async () => {
      const rows = await parseEssl(file);
      if (!rows.length) throw new Error('No punches found in this file.');
      setData(await send({ rows, map, preview: true }));
    });
  };

  const choose = (code, user) => {
    const next = { ...map, [code]: user };
    setMap(next);
    try { localStorage.setItem('essl_map', JSON.stringify(next)); } catch { /* storage off */ }
  };

  const save = () => run(async () => {
    const r = await send({ rows: data.rows, map: { ...Object.fromEntries(data.rows.filter((x) => x.user_name).map((x) => [x.code, x.user_name])), ...map } });
    setData(null);
    setMsg(`Saved: ${r.saved}, skipped: ${r.skipped}, failed: ${r.failed.length}${r.failed.length ? ` (${r.failed[0]})` : ''}`);
    onDone();
  });

  const people = data ? [...new Map(data.rows.map((r) => [r.code, r])).values()] : [];

  return (
    <div style={{ marginBottom: 16 }}>
      <label className="hr-field">
        <span className="hr-field-label">Upload eSSL Excel</span>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={pick} disabled={busy} />
      </label>
      {busy && <div className="hr-empty">Please wait…</div>}
      {msg && <div className="hr-empty">{msg}</div>}
      {data && (
        <>
          <p>{data.rows.length} day records. Check each employee, then save. Dates: {data.rows.map((r) => r.date).sort()[0]} to {data.rows.map((r) => r.date).sort().at(-1)}</p>
          <div className="hr-table-wrap" style={{ maxHeight: 320, overflow: 'auto' }}>
            <table className="hr-table">
              <thead><tr><th>eSSL code</th><th>eSSL name</th><th>Employee</th><th>First record</th></tr></thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.code}>
                    <td>{p.code}</td>
                    <td>{p.name || '—'}</td>
                    <td>
                      <select value={map[p.code] ?? p.user_name ?? ''} onChange={(e) => choose(p.code, e.target.value)}>
                        <option value="">Skip</option>
                        {data.users.map((u) => <option key={u.username} value={u.username}>{u.full_name} ({u.username})</option>)}
                      </select>
                    </td>
                    <td>{p.date} · {p.in} – {p.out || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <button type="button" className="hr-btn" onClick={save} disabled={busy}>Save attendance</button>
        </>
      )}
    </div>
  );
}
