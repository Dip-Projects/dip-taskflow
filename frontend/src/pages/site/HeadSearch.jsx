import { useEffect, useMemo, useRef, useState } from "react";
import { supabase, fromMaybe } from "../../lib/supabase";
import { deriveLeaveStatus } from "./leaveUtils.js";
import { fetchActiveSiteNames, isActiveSiteName } from "../../lib/siteVisibility";
import { addDays, wprCycle } from "../../lib/wprDates";

const norm = (v) => String(v || "").trim().toLowerCase();
const istDate = (ts) => {
  if (!ts) return "";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
};
const fmtIST = (ts) => {
  if (!ts) return "-";
  const d = new Date(ts);
  if (Number.isNaN(d.getTime())) return "-";
  return d.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
};
const fmtDay = (iso) => {
  if (!iso) return "-";
  const d = new Date(`${iso}T00:00:00+05:30`);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric", timeZone: "Asia/Kolkata" });
};

const STATUS = {
  ontime: { label: "On time", pill: "hd-pill-ok" },
  late: { label: "Late", pill: "hd-pill-late" },
  leave: { label: "On leave", pill: "hd-pill-leave" },
  absent: { label: "Not clocked in", pill: "hd-pill-absent" },
};

async function fetchPeopleDetails(people, today) {
  const usernames = [...new Set(people.map((p) => p.username).filter(Boolean))];
  const keys = new Set(people.flatMap((p) => [norm(p.username), norm(p.name)]).filter(Boolean));
  if (!usernames.length) return new Map();
  const cycle = wprCycle(today);
  const wprFromTs = `${addDays(cycle.windowStart, -1)}T00:00:00`;
  const [attRes, dprRes, wprRes, leaveRes, activeSites] = await Promise.all([
    supabase.from("attendance").select("user_name, clock_in, clock_out, clock_in_status, status").eq("date", today).in("user_name", usernames),
    supabase.from("dpr_reports").select("engineer, site, report_type, date").eq("date", today),
    supabase.from("wpr_reports").select("engineer_name, site_name, report_date, created_at").gte("created_at", wprFromTs),
    fromMaybe("site_leaves", (q) => q.select("id, user_name, from_date, to_date, reason, leave_type, type, level_approved, head_approved").in("user_name", usernames).gte("to_date", today).order("from_date", { ascending: true }).limit(300)),
    fetchActiveSiteNames(),
  ]);
  const attBy = new Map();
  (attRes.data || []).forEach((r) => attBy.set(norm(r.user_name), r));
  const dprBy = new Map();
  (dprRes.data || []).forEach((r) => {
    const k = norm(r.engineer);
    if (!k || !keys.has(k) || !isActiveSiteName(r.site, activeSites)) return;
    const cur = dprBy.get(k) || { morning: false, evening: false, sites: new Set() };
    const rt = norm(r.report_type);
    if (rt.includes("morning")) cur.morning = true;
    if (rt.includes("evening")) cur.evening = true;
    if (r.site) cur.sites.add(r.site);
    dprBy.set(k, cur);
  });
  const wprBy = new Map();
  (wprRes.data || []).forEach((r) => {
    const k = norm(r.engineer_name);
    if (!k || !keys.has(k) || !isActiveSiteName(r.site_name, activeSites)) return;
    const d = istDate(r.created_at);
    if (!d || d < cycle.windowStart || d > cycle.windowEnd) return;
    const cur = wprBy.get(k) || [];
    cur.push({ date: d, site: r.site_name || "" });
    wprBy.set(k, cur);
  });
  const leaveBy = new Map();
  ((leaveRes && leaveRes.data) || []).forEach((r) => {
    const k = norm(r.user_name);
    if (!k) return;
    const cur = leaveBy.get(k) || [];
    cur.push(r);
    leaveBy.set(k, cur);
  });

  const out = new Map();
  for (const p of people) {
    const k = norm(p.username);
    const att = attBy.get(k);
    const clockedIn = !!att?.clock_in;
    const late = clockedIn && norm(att?.clock_in_status) === "late";
    const leaves = leaveBy.get(k) || [];
    const onLeaveToday = leaves.some((l) => deriveLeaveStatus(l.level_approved, l.head_approved) === "approved" && String(l.from_date) <= today && String(l.to_date) >= today);
    const status = clockedIn ? (late ? "late" : "ontime") : onLeaveToday ? "leave" : "absent";
    const dpr = dprBy.get(k) || { morning: false, evening: false, sites: new Set() };
    const wpr = wprBy.get(k) || [];
    out.set(k, {
      status, att, dpr: { morning: dpr.morning, evening: dpr.evening, sites: [...dpr.sites] },
      wpr, cycle, leaves, onLeaveToday,
    });
  }
  return out;
}

export function HeadSearchBar({ engineers, onPick }) {
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const ref = useRef(null);
  const sites = useMemo(() => {
    const m = new Map();
    (engineers || []).forEach((e) => (e.sites || []).forEach((s) => { const k = norm(s); if (k && !m.has(k)) m.set(k, s); }));
    return [...m.values()].sort((a, b) => a.localeCompare(b));
  }, [engineers]);
  const results = useMemo(() => {
    const nq = norm(q);
    if (!nq) return [];
    const eng = (engineers || []).filter((e) => norm(e.name).includes(nq) || norm(e.username).includes(nq)).slice(0, 6).map((e) => ({ type: "engineer", label: e.name, sub: (e.sites || []).join(", ") || e.designation || "Engineer", engineer: e }));
    const site = sites.filter((s) => norm(s).includes(nq)).slice(0, 4).map((s) => ({ type: "site", label: s, sub: `${(engineers || []).filter((e) => (e.sites || []).some((x) => norm(x) === norm(s))).length} engineers`, site: s }));
    return [...eng, ...site];
  }, [q, engineers, sites]);
  useEffect(() => {
    const onDoc = (e) => { if (ref.current && !ref.current.contains(e.target)) setOpen(false); };
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);
  const pick = (r) => {
    onPick(r.type === "engineer" ? { type: "engineer", engineer: r.engineer } : { type: "site", site: r.site });
    setQ(r.label);
    setOpen(false);
  };
  return (
    <div className="hd-search" ref={ref}>
      <span className="hd-search-icon" aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/></svg></span>
      <input className="hd-search-input" value={q} placeholder="Search engineer or site" onChange={(e) => { setQ(e.target.value); setOpen(true); }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => { if (e.key === "Escape") setOpen(false); if (e.key === "Enter" && results[0]) pick(results[0]); }} />
      {open && results.length ? (
        <div className="hd-search-list">
          {results.map((r, i) => (
            <button type="button" key={`${r.type}-${r.label}-${i}`} className="hd-search-item" onClick={() => pick(r)}>
              <div><div className="hd-search-label">{r.label}</div><div className="hd-search-sub">{r.sub}</div></div>
              <span className="hd-search-type">{r.type === "engineer" ? "Engineer" : "Site"}</span>
            </button>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export function HeadSearchPanel({ selection, engineers, today, onClose }) {
  const [details, setDetails] = useState(new Map());
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const people = useMemo(() => {
    if (!selection) return [];
    if (selection.type === "engineer") return [selection.engineer].filter(Boolean);
    if (selection.type === "site") return (engineers || []).filter((e) => (e.sites || []).some((s) => norm(s) === norm(selection.site)));
    return [];
  }, [selection, engineers]);

  useEffect(() => {
    let alive = true;
    if (!people.length) { setDetails(new Map()); return undefined; }
    setLoading(true);
    setError("");
    fetchPeopleDetails(people, today)
      .then((m) => { if (alive) setDetails(m); })
      .catch((loadError) => {
        if (alive) {
          setDetails(new Map());
          setError(loadError.message || "Could not load report details.");
        }
      })
      .finally(() => { if (alive) setLoading(false); });
    return () => { alive = false; };
  }, [people, today]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose?.(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!selection) return null;
  const title = selection.type === "engineer" ? (selection.engineer?.name || "Engineer") : (selection.site || "Site");
  const subtitle = selection.type === "engineer"
    ? [selection.engineer?.designation, (selection.engineer?.sites || []).join(", ")].filter(Boolean).join(" ? ")
    : `${people.length} engineers ? WPR ${fmtDay(wprCycle(today).labelStart)} - ${fmtDay(wprCycle(today).labelEnd)}`;

  const renderChips = (p) => {
    const d = details.get(norm(p.username));
    const st = STATUS[d?.status || "absent"];
    return (
      <div className="hd-chips">
        <div className="hd-chip"><div className="hd-chip-label">Clock in</div><div className="hd-chip-value">{fmtIST(d?.att?.clock_in)} <span className={`hd-pill ${st.pill}`}>{st.label}</span></div></div>
        <div className="hd-chip"><div className="hd-chip-label">Clock out</div><div className="hd-chip-value">{fmtIST(d?.att?.clock_out)}</div></div>
        <div className="hd-chip"><div className="hd-chip-label">DPR today</div><div className="hd-chip-value"><span className={`hd-tick ${d?.dpr?.morning ? "ok" : "no"}`}>Morning {d?.dpr?.morning ? "-" : "-"}</span> <span className={`hd-tick ${d?.dpr?.evening ? "ok" : "no"}`}>Evening {d?.dpr?.evening ? "-" : "-"}</span></div></div>
        <div className="hd-chip"><div className="hd-chip-label">WPR week</div><div className="hd-chip-value">{d?.wpr?.length || 0} submission{(d?.wpr?.length || 0) === 1 ? "" : "s"}</div></div>
        <div className="hd-chip"><div className="hd-chip-label">On leave today</div><div className="hd-chip-value">{d?.onLeaveToday ? "Yes" : "No"}</div></div>
      </div>
    );
  };

  return (
    <div className="hd-detail">
      <div className="hd-detail-head">
        <div>
          <h3 className="hd-detail-title">{title}</h3>
          <div className="hd-detail-sub">{subtitle}</div>
        </div>
        <button type="button" className="hd-detail-close" onClick={onClose} aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
      </div>
      {loading ? <div className="hd-loading">Loading details?</div> : null}
      {error ? <div role="alert" style={{ color: "#b91c1c", padding: 10 }}>{error}</div> : null}
      {!loading && selection.type === "engineer" && people[0] ? (
        <>
          {renderChips(people[0])}
          <div className="hd-detail-block">
            <h4>WPR submissions in window</h4>
            <div className="hd-detail-list">
              {(details.get(norm(people[0].username))?.wpr || []).length ? details.get(norm(people[0].username)).wpr.map((w, i) => (
                <div key={i} className="hd-detail-row">{fmtDay(w.date)}{w.site ? ` ? ${w.site}` : ""}</div>
              )) : <div className="hd-detail-row">No WPR submissions in this cycle window.</div>}
            </div>
          </div>
          <div className="hd-detail-block">
            <h4>Current / upcoming leaves</h4>
            <div className="hd-detail-list">
              {(details.get(norm(people[0].username))?.leaves || []).length ? details.get(norm(people[0].username)).leaves.map((l) => {
                const st = deriveLeaveStatus(l.level_approved, l.head_approved);
                return <div key={l.id || `${l.from_date}-${l.to_date}`} className="hd-detail-row">{fmtDay(l.from_date)} - {fmtDay(l.to_date)} ? {st}{l.reason ? ` ? ${l.reason}` : ""}</div>;
              }) : <div className="hd-detail-row">No current or upcoming leaves.</div>}
            </div>
          </div>
        </>
      ) : null}
      {!loading && selection.type === "site" ? (
        <div className="hd-table-wrap">
          <table className="hd-table">
            <thead><tr><th>Engineer</th><th>Clock in</th><th>Clock out</th><th>Status</th><th>DPR</th><th>WPR</th><th>Leave today</th></tr></thead>
            <tbody>
              {people.map((p) => {
                const d = details.get(norm(p.username));
                const st = STATUS[d?.status || "absent"];
                return (
                  <tr key={p.username}>
                    <td data-label="Engineer">{p.name}</td>
                    <td data-label="Clock in">{fmtIST(d?.att?.clock_in)}</td>
                    <td data-label="Clock out">{fmtIST(d?.att?.clock_out)}</td>
                    <td data-label="Status"><span className={`hd-pill ${st.pill}`}>{st.label}</span></td>
                    <td data-label="DPR"><div className="hd-dpr-badges"><span className={`hd-dpr-badge ${d?.dpr?.morning ? "ok" : "no"}`}>M {d?.dpr?.morning ? "-" : "-"}</span><span className={`hd-dpr-badge ${d?.dpr?.evening ? "ok" : "no"}`}>E {d?.dpr?.evening ? "-" : "-"}</span></div></td>
                    <td data-label="WPR">{d?.wpr?.length || 0}</td>
                    <td data-label="Leave today">{d?.onLeaveToday ? "Yes" : "No"}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : null}
    </div>
  );
}
