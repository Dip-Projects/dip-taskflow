import { lazy, Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { supabase, fromMaybe } from "../../lib/supabase";
import { api } from "../../lib/api";
import { fetchActiveSiteNames, filterActiveSiteNames } from "../../lib/siteVisibility";
import { addDays, wprCycle } from "../../lib/wprDates";
import { deriveLeaveStatus } from "./leaveUtils.js";
import { HeadSearchBar, HeadSearchPanel } from "./HeadSearch.jsx";
import xmasGifts from "../../assets/xmas-gifts.png";
import xmasSanta from "../../assets/xmas-santa.png";
import xmasSnowman from "../../assets/xmas-snowman.png";
import "./HeadDashboard.css";

const EngineerExcelReport = lazy(() => import("../mdo/MDOPortal.jsx").then((m) => ({ default: m.EngineerExcelReport })));
const EmployeeAttendanceSummary = lazy(() => import("../mdo/MDOPortal.jsx").then((m) => ({ default: m.EmployeeAttendanceSummary })));
const DprSheetReport = lazy(() => import("../mdo/MDOPortal.jsx").then((m) => ({ default: m.DprSheetReport })));
const WprReport = lazy(() => import("../mdo/WprReport.jsx"));

const pad = (n) => String(n).padStart(2, "0");
const norm = (v) => String(v || "").trim().toLowerCase();
const isSiteEngineerDepartment = (user) =>
  norm(user?.department) === "site engineer";
const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
const istDate = (ts) => {
  if (!ts) return "";
  const date = new Date(ts);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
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
const isoDaysBetween = (a, b) => {
  const out = [];
  const start = new Date(`${a}T00:00:00Z`);
  const end = new Date(`${b}T00:00:00Z`);
  if (Number.isNaN(start.getTime()) || Number.isNaN(end.getTime())) return out;
  for (let d = new Date(start); d <= end; d.setUTCDate(d.getUTCDate() + 1)) out.push(d.toISOString().slice(0, 10));
  return out;
};
const sitesOf = (u) => {
  const out = [];
  const seen = new Set();
  const add = (v) => {
    const s = String(v || "").trim();
    const k = norm(s);
    if (!k || seen.has(k)) return;
    seen.add(k);
    out.push(s);
  };
  add(u?.site_name);
  const raw = u?.site_names;
  if (Array.isArray(raw)) raw.forEach(add);
  else if (typeof raw === "string" && raw.trim()) {
    try {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) parsed.forEach(add);
      else raw.split(",").forEach(add);
    } catch {
      raw.split(",").forEach(add);
    }
  }
  return out;
};

const STATUS = {
  ontime: { label: "On time", pill: "hd-pill-ok" },
  late: { label: "Late", pill: "hd-pill-late" },
  leave: { label: "On leave", pill: "hd-pill-leave" },
  absent: { label: "Not clocked in", pill: "hd-pill-absent" },
};
const countsAsSiteLeave = (status) => status === "leave" || status === "absent";

function DetailModal({ kind, rows, onClose }) {
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);
  const titles = {
    total: "All engineers",
    present: "Present engineers",
    ontime: "On time / early",
    late: "Late engineers",
    leave: "Engineers on leave",
  };
  const title = titles[kind] || "Engineers";
  return createPortal(
    <div className="hd-modal-back" onClick={onClose}>
      <div className="hd-modal" role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}>
        <div className="hd-modal-head">
          <div>
            <h3 className="hd-modal-title">{title}</h3>
            <div className="hd-modal-sub">{fmtDay(istToday())} ? {rows.length} engineer{rows.length === 1 ? "" : "s"}</div>
          </div>
          <button type="button" className="hd-modal-close" onClick={onClose} aria-label="Close"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg></button>
        </div>
        <div className="hd-modal-body">
          <table className="hd-table">
            <thead><tr><th>Engineer</th><th>Site</th><th>Clock in</th><th>Clock out</th><th>Status</th></tr></thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.username}>
                  <td data-label="Engineer">{r.name}</td>
                  <td data-label="Site">{(r.sites || []).join(", ") || "?"}</td>
                  <td data-label="Clock in">{fmtIST(r.clockIn)}</td>
                  <td data-label="Clock out">{fmtIST(r.clockOut)}</td>
                  <td data-label="Status"><span className={`hd-pill ${STATUS[r.status]?.pill || "hd-pill-absent"}`}>{STATUS[r.status]?.label || r.status}</span></td>
                </tr>
              ))}
              {!rows.length ? <tr><td colSpan={5} style={{ padding: 16, color: "var(--muted,#64748b)" }}>No engineers.</td></tr> : null}
            </tbody>
          </table>
        </div>
      </div>
    </div>,
    document.body
  );
}

function HdCollapsible({ title, children, defaultOpen = true }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="hd-collapse">
      <button type="button" className="hd-collapse-head" onClick={() => setOpen((v) => !v)}>
        <span className="hd-collapse-title">{title}</span>
        <span className={`hd-chevron ${open ? "open" : ""}`} aria-hidden="true"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="6 9 12 15 18 9"/></svg></span>
      </button>
      {open ? <div className="hd-collapse-body">{children}</div> : null}
    </div>
  );
}

export default function HeadDashboard({ approvalsPendingCount = 0, onOpenLeaveApprovals, christmasSeason = false }) {
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [err, setErr] = useState("");
  const [engineers, setEngineers] = useState([]);
  const [updatedAt, setUpdatedAt] = useState(null);
  const [clock, setClock] = useState(new Date());
  const [mobilePane, setMobilePane] = useState("overview");
  const [modalKind, setModalKind] = useState("");
  const [selection, setSelection] = useState(null);
  const [reportView, setReportView] = useState("report");
  const today = istToday();
  const nowIst = new Date();
  const [cursor, setCursor] = useState(() => ({ y: Number(nowIst.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata", year: "numeric" })), m: Number(nowIst.toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata", month: "2-digit" })) - 1 }));
  const [monthLeaves, setMonthLeaves] = useState(new Map());
  const [selectedCalendarDate, setSelectedCalendarDate] = useState("");
  const [calendarMarkerRows, setCalendarMarkerRows] = useState({ holidays: [], calendar_images: [] });
  const [calendarMarkerError, setCalendarMarkerError] = useState("");
  const [clockFrom, setClockFrom] = useState(() => istToday());
  const [clockTo, setClockTo] = useState(() => istToday());
  const [clockSearch, setClockSearch] = useState("");
  const [clockRows, setClockRows] = useState([]);
  const [clockRowsLoading, setClockRowsLoading] = useState(false);
  const [clockRowsError, setClockRowsError] = useState("");

  useEffect(() => { const t = setInterval(() => setClock(new Date()), 30000); return () => clearInterval(t); }, []);

  useEffect(() => {
    let alive = true;
    api("/hr/office-holidays")
      .then((data) => {
        if (!alive) return;
        setCalendarMarkerRows({
          holidays: Array.isArray(data?.holidays) ? data.holidays : (Array.isArray(data) ? data : []),
          calendar_images: Array.isArray(data?.calendar_images) ? data.calendar_images : [],
        });
        setCalendarMarkerError("");
      })
      .catch((error) => {
        if (!alive) return;
        setCalendarMarkerRows({ holidays: [], calendar_images: [] });
        setCalendarMarkerError(error?.message || "Could not load calendar images.");
      });
    return () => { alive = false; };
  }, []);

  const load = useCallback(async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true); else setLoading(true);
    setErr("");
    try {
      const [packed, activeSites] = await Promise.all([
        api("/master/my-team"),
        fetchActiveSiteNames(),
      ]);
      const team = (packed?.team || []).filter((u) =>
        u?.username && isSiteEngineerDepartment(u)
      );
      const usernames = [...new Set(team.map((u) => u.username).filter(Boolean))];
      let attRows = [];
      let leaveRows = [];
      if (usernames.length) {
        const [attRes, leaveRes] = await Promise.all([
          supabase.from("attendance").select("user_name, clock_in, clock_out, clock_in_status, status").eq("date", today).in("user_name", usernames),
          fromMaybe("site_leaves", (q) => q.select("user_name, from_date, to_date, level_approved, head_approved").lte("from_date", today).gte("to_date", today).in("user_name", usernames)),
        ]);
        attRows = attRes.data || [];
        leaveRows = (leaveRes && leaveRes.data) || [];
      }
      const attBy = new Map();
      attRows.forEach((r) => attBy.set(norm(r.user_name), r));
      const onLeave = new Set();
      leaveRows.forEach((l) => {
        if (deriveLeaveStatus(l.level_approved, l.head_approved) === "approved") onLeave.add(norm(l.user_name));
      });
      const rows = team.map((u) => {
        const att = attBy.get(norm(u.username));
        const clockedIn = !!att?.clock_in;
        const late = clockedIn && norm(att?.clock_in_status) === "late";
        const isLeave = !clockedIn && onLeave.has(norm(u.username));
        return {
          username: u.username,
          name: u.full_name || u.username,
          designation: u.designation || u.role || "",
          sites: filterActiveSiteNames(sitesOf(u), activeSites),
          clockIn: att?.clock_in || null,
          clockOut: att?.clock_out || null,
          early: clockedIn && norm(att?.clock_in_status) === "early",
          status: clockedIn ? (late ? "late" : "ontime") : isLeave ? "leave" : "absent",
        };
      });
      setEngineers(rows);
      setUpdatedAt(new Date());
    } catch (e) {
      setErr(e?.message || "Failed to load dashboard.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [today]);

  useEffect(() => { load(false); }, [load]);

  useEffect(() => {
    let alive = true;
    const usernames = engineers.map((engineer) => engineer.username).filter(Boolean);
    if (!usernames.length || !clockFrom || !clockTo || clockFrom > clockTo) {
      setClockRows([]);
      setClockRowsLoading(false);
      setClockRowsError("");
      return () => { alive = false; };
    }

    setClockRowsLoading(true);
    setClockRowsError("");
    setClockRows([]);
    (async () => {
      const attendanceRows = [];
      const pageSize = 1000;
      for (let offset = 0; ; offset += pageSize) {
        const { data, error } = await supabase
          .from("attendance")
          .select("date, user_name, clock_in, clock_out, clock_in_status, status")
          .in("user_name", usernames)
          .gte("date", clockFrom)
          .lte("date", clockTo)
          .order("date", { ascending: false })
          .range(offset, offset + pageSize - 1);
        if (error) throw error;
        const page = data || [];
        attendanceRows.push(...page);
        if (page.length < pageSize) break;
      }

      const { data: leaveRows, error: leaveError } = await fromMaybe("site_leaves", (q) =>
        q
          .select("user_name, from_date, to_date, level_approved, head_approved")
          .in("user_name", usernames)
          .lte("from_date", clockTo)
          .gte("to_date", clockFrom)
      );
      if (leaveError) throw leaveError;

      const reportNameMap = new Map();
      engineers.forEach((engineer) => {
        [engineer.username, engineer.name].forEach((value) => {
          const key = norm(value);
          if (key && !reportNameMap.has(key)) reportNameMap.set(key, value);
        });
      });
      const reportNames = [...reportNameMap.values()];
      const pageReports = async (makeQuery) => {
        const rows = [];
        const pageSize = 1000;
        for (let offset = 0; ; offset += pageSize) {
          const { data, error } = await makeQuery(offset, offset + pageSize - 1);
          if (error) throw error;
          const page = data || [];
          rows.push(...page);
          if (page.length < pageSize) break;
        }
        return rows;
      };
      const firstWprCycle = wprCycle(clockFrom);
      const lastWprCycle = wprCycle(clockTo);
      const wprFrom = `${addDays(firstWprCycle.windowStart, -1)}T00:00:00`;
      const wprTo = `${addDays(lastWprCycle.windowEnd, 1)}T00:00:00`;
      const [dprRows, wprRows] = reportNames.length ? await Promise.all([
        pageReports((from, to) => supabase
          .from("dpr_reports")
          .select("id, engineer, site, report_type, date")
          .in("engineer", reportNames)
          .gte("date", clockFrom)
          .lte("date", clockTo)
          .order("id", { ascending: true })
          .range(from, to)),
        pageReports((from, to) => supabase
          .from("wpr_reports")
          .select("id, engineer_name, site_name, created_at")
          .in("engineer_name", reportNames)
          .gte("created_at", wprFrom)
          .lte("created_at", wprTo)
          .order("id", { ascending: true })
          .range(from, to)),
      ]) : [[], []];

      const dprByKey = new Map();
      dprRows.forEach((report) => {
        const date = String(report.date || "").slice(0, 10);
        const key = `${date}:${norm(report.engineer)}:${norm(report.site)}`;
        const current = dprByKey.get(key) || { morning: false, evening: false };
        const type = norm(report.report_type);
        if (type.includes("morning")) current.morning = true;
        if (type.includes("evening")) current.evening = true;
        dprByKey.set(key, current);
      });
      const wprByKey = new Set();
      wprRows.forEach((report) => {
        const reportDate = istDate(report.created_at);
        if (!reportDate) return;
        const cycle = wprCycle(reportDate);
        if (reportDate < cycle.windowStart || reportDate > cycle.windowEnd) return;
        wprByKey.add(`${cycle.windowStart}:${norm(report.engineer_name)}:${norm(report.site_name)}`);
      });

      const engineerByUsername = new Map(engineers.map((engineer) => [norm(engineer.username), engineer]));
      const approvedLeaveDates = new Set();
      (leaveRows || []).forEach((leave) => {
        if (deriveLeaveStatus(leave.level_approved, leave.head_approved) !== "approved") return;
        const start = leave.from_date < clockFrom ? clockFrom : leave.from_date;
        const end = leave.to_date > clockTo ? clockTo : leave.to_date;
        isoDaysBetween(start, end).forEach((date) => approvedLeaveDates.add(`${date}:${norm(leave.user_name)}`));
      });

      const rows = [];
      const attendanceKeys = new Set();
      const appendRow = (engineer, date, attendance) => {
        const key = `${date}:${norm(engineer.username)}`;
        attendanceKeys.add(key);
        const clockedIn = Boolean(attendance?.clock_in);
        const status = clockedIn
          ? (norm(attendance.clock_in_status) === "late" ? "late" : "ontime")
          : approvedLeaveDates.has(key) ? "leave" : "absent";
        const sites = engineer.sites.length ? engineer.sites : ["No site assigned"];
        const identities = [norm(engineer.username), norm(engineer.name)].filter(Boolean);
        const cycleKey = wprCycle(date).windowStart;
        sites.forEach((site) => {
          const siteKey = norm(site);
          const dprForSite = (identity) => dprByKey.get(`${date}:${identity}:${siteKey}`);
          rows.push({
            key: `${key}:${siteKey}`,
            site,
            date,
            name: engineer.name,
            username: engineer.username,
            designation: engineer.designation,
            clockIn: attendance?.clock_in || null,
            clockOut: attendance?.clock_out || null,
            status,
            dprMorning: identities.some((identity) => dprForSite(identity)?.morning),
            dprEvening: identities.some((identity) => dprForSite(identity)?.evening),
            wprDone: identities.some((identity) => wprByKey.has(`${cycleKey}:${identity}:${siteKey}`)),
          });
        });
      };

      attendanceRows.forEach((attendance) => {
        const engineer = engineerByUsername.get(norm(attendance.user_name));
        if (!engineer || !attendance.date) return;
        appendRow(engineer, String(attendance.date).slice(0, 10), attendance);
      });

      if (clockFrom <= today && today <= clockTo) {
        engineers.forEach((engineer) => {
          const key = `${today}:${norm(engineer.username)}`;
          if (!attendanceKeys.has(key)) appendRow(engineer, today, null);
        });
      }

      rows.sort((a, b) => b.date.localeCompare(a.date) || a.site.localeCompare(b.site) || a.name.localeCompare(b.name));
      if (alive) setClockRows(rows);
    })()
      .catch((error) => {
        if (alive) {
          setClockRowsError(error?.message || "Could not load attendance and DPR/WPR statuses.");
          setClockRows([]);
        }
      })
      .finally(() => {
        if (alive) setClockRowsLoading(false);
      });

    return () => { alive = false; };
  }, [engineers, clockFrom, clockTo, today]);

  const monthStart = `${cursor.y}-${pad(cursor.m + 1)}-01`;
  const monthEnd = `${cursor.y}-${pad(cursor.m + 1)}-${pad(new Date(cursor.y, cursor.m + 1, 0).getDate())}`;
  useEffect(() => {
    let alive = true;
    const usernames = engineers.map((e) => e.username).filter(Boolean);
    if (!usernames.length) { setMonthLeaves(new Map()); return undefined; }
    (async () => {
      const { data } = await fromMaybe("site_leaves", (q) => q.select("user_name, from_date, to_date, level_approved, head_approved").in("user_name", usernames).lte("from_date", monthEnd).gte("to_date", monthStart));
      if (!alive) return;
      const byUser = new Map(engineers.map((e) => [norm(e.username), e]));
      const map = new Map();
      (data || []).forEach((l) => {
        if (deriveLeaveStatus(l.level_approved, l.head_approved) !== "approved") return;
        const eng = byUser.get(norm(l.user_name));
        if (!eng) return;
        const from = l.from_date < monthStart ? monthStart : l.from_date;
        const to = l.to_date > monthEnd ? monthEnd : l.to_date;
        isoDaysBetween(from, to).forEach((day) => {
          const arr = map.get(day) || [];
          if (!arr.some((x) => norm(x.username) === norm(eng.username))) arr.push({ username: eng.username, name: eng.name });
          map.set(day, arr);
        });
      });
      setMonthLeaves(map);
    })();
    return () => { alive = false; };
  }, [engineers, monthStart, monthEnd]);

  const calendarImagesByDate = useMemo(() => {
    const map = new Map();
    const holidayNamesByDate = new Map();
    calendarMarkerRows.holidays.forEach((row) => {
      const from = String(row.from || row.from_date || row.date || "").slice(0, 10);
      const to = String(row.to || row.to_date || row.from || row.from_date || row.date || from).slice(0, 10);
      const name = row.name || row.title || row.holiday_name || "";
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !name) return;
      let day = new Date(`${from}T00:00:00Z`);
      for (let guard = 0; guard < 366; guard += 1) {
        const iso = day.toISOString().slice(0, 10);
        if (iso > to) break;
        holidayNamesByDate.set(iso, String(name));
        day.setUTCDate(day.getUTCDate() + 1);
      }
    });
    const addRange = (row) => {
      const from = String(row.from || row.from_date || row.date || "").slice(0, 10);
      const to = String(row.to || row.to_date || row.from || row.from_date || row.date || from).slice(0, 10);
      const imageUrl = String(row.image_url || row.url || "").trim();
      if (!/^\d{4}-\d{2}-\d{2}$/.test(from) || !imageUrl) return;
      const festivalName = row.name || row.title || row.holiday_name || "";
      let day = new Date(`${from}T00:00:00Z`);
      for (let guard = 0; guard < 366; guard += 1) {
        const iso = day.toISOString().slice(0, 10);
        if (iso > to) break;
        const images = map.get(iso) || [];
        const title = String(festivalName || holidayNamesByDate.get(iso) || "Calendar image");
        const existing = images.find((image) => image.image_url === imageUrl);
        if (existing) {
          if (existing.title === "Calendar image" && title !== "Calendar image") existing.title = title;
        } else {
          images.push({ id: row.id || `${from}-${imageUrl}`, image_url: imageUrl, title });
        }
        map.set(iso, images);
        day.setUTCDate(day.getUTCDate() + 1);
      }
    };
    calendarMarkerRows.holidays.forEach(addRange);
    calendarMarkerRows.calendar_images.forEach(addRange);
    return map;
  }, [calendarMarkerRows]);

  const selectedCalendarLeaves = selectedCalendarDate ? monthLeaves.get(selectedCalendarDate) || [] : [];

  const teamKeys = useMemo(() => {
    const s = new Set();
    engineers.forEach((e) => { if (e.username) s.add(norm(e.username)); if (e.name) s.add(norm(e.name)); });
    return s;
  }, [engineers]);
  const teamSites = useMemo(() => {
    const sitesByKey = new Map();
    engineers.forEach((engineer) => {
      engineer.sites.forEach((site) => {
        const key = norm(site);
        if (key && !sitesByKey.has(key)) sitesByKey.set(key, site);
      });
    });
    return [...sitesByKey.values()].sort((a, b) => a.localeCompare(b));
  }, [engineers]);

  const presentCount = engineers.filter((e) => !!e.clockIn).length;
  const ontimeCount = engineers.filter((e) => e.status === "ontime").length;
  const lateCount = engineers.filter((e) => e.status === "late").length;
  const leaveCount = engineers.filter((e) => e.status === "leave").length;

  const cards = [
    { key: "total", label: "Total Engineers", value: engineers.length, sub: "Click to view", onClick: () => setModalKind("total"), tone: "slate" },
    { key: "present", label: "Attendance Present", value: presentCount, sub: "Click to view", onClick: () => setModalKind("present"), tone: "green" },
    { key: "ontime", label: "On Time / Early", value: ontimeCount, sub: "Click to view", onClick: () => setModalKind("ontime"), tone: "teal" },
    { key: "late", label: "Late Engineers", value: lateCount, sub: "Click to view", onClick: () => setModalKind("late"), tone: "amber" },
    { key: "leave", label: "On Leave", value: leaveCount, sub: "Click to view", onClick: () => setModalKind("leave"), tone: "violet" },
    { key: "pending", label: "Pending Leave Approvals", value: approvalsPendingCount, sub: "Needs your action", onClick: onOpenLeaveApprovals, tone: "rose" },
  ];

  const popupRows = (kind) => {
    const rows = engineers.filter((e) => {
      if (kind === "total") return true;
      if (kind === "present") return Boolean(e.clockIn);
      if (kind === "leave") return e.status === "leave";
      if (kind === "late") return e.status === "late";
      return e.status === "ontime";
    });
    return rows.sort((a, b) => String(a.clockIn || "").localeCompare(String(b.clockIn || "")));
  };

  const attendanceSegments = [
    { key: "ontime", label: "On time / early", value: ontimeCount, color: "#0f9f8f" },
    { key: "late", label: "Late", value: lateCount, color: "#f59e0b" },
    { key: "leave", label: "On leave", value: leaveCount, color: "#7c3aed" },
    { key: "absent", label: "Not clocked in", value: engineers.filter((e) => e.status === "absent").length, color: "#cbd5e1" },
  ];
  const attendanceTotal = attendanceSegments.reduce((sum, item) => sum + item.value, 0);
  const attendanceRate = attendanceTotal ? Math.round((presentCount / attendanceTotal) * 100) : 0;
  let attendanceOffset = 0;
  const attendanceGradient = attendanceTotal
    ? `conic-gradient(${attendanceSegments.map((item) => {
      const start = attendanceOffset;
      attendanceOffset += (item.value / attendanceTotal) * 100;
      return `${item.color} ${start}% ${attendanceOffset}%`;
    }).join(", ")})`
    : "conic-gradient(#e2e8f0 0% 100%)";
  const siteChartGroups = useMemo(() => {
    const groups = new Map();
    engineers.forEach((engineer) => {
      const site = engineer.sites[0] || "No site assigned";
      const key = norm(site) || "no site assigned";
      if (!groups.has(key)) groups.set(key, { site, engineers: [] });
      groups.get(key).engineers.push(engineer);
    });
    return [...groups.values()]
      .map((group) => ({
        ...group,
        present: group.engineers.filter((engineer) => Boolean(engineer.clockIn)).length,
        onLeave: group.engineers.filter((engineer) => countsAsSiteLeave(engineer.status)).length,
        notClocked: group.engineers.filter((engineer) => engineer.status === "absent").length,
      }))
      .sort((a, b) => b.engineers.length - a.engineers.length || a.site.localeCompare(b.site));
  }, [engineers]);
  const maxSiteCount = Math.max(1, ...siteChartGroups.map((site) => site.engineers.length));
  const normalizedClockSearch = norm(clockSearch);
  const visibleClockRows = clockRows.filter((row) =>
    !normalizedClockSearch ||
    norm(row.site).includes(normalizedClockSearch) ||
    norm(row.name).includes(normalizedClockSearch) ||
    norm(row.username).includes(normalizedClockSearch)
  );

  const firstDow = new Date(cursor.y, cursor.m, 1).getDay();
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const calendar = [];
  for (let i = 0; i < firstDow; i++) calendar.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    const iso = `${cursor.y}-${pad(cursor.m + 1)}-${pad(d)}`;
    calendar.push({ iso, day: d, people: monthLeaves.get(iso) || [], images: calendarImagesByDate.get(iso) || [] });
  }
  const monthTitle = new Date(cursor.y, cursor.m, 1).toLocaleDateString("en-IN", { month: "long", year: "numeric" });

  const clockText = clock.toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit", hour12: true });
  const dateText = clock.toLocaleDateString("en-IN", { timeZone: "Asia/Kolkata", weekday: "long", day: "2-digit", month: "short", year: "numeric" });

  const overviewPane = (
    <div className="hd-pane" data-pane="overview" data-active={mobilePane === "overview"}>
      <div className="hd-cards">
        {cards.map((c) => {
          const Tag = c.onClick ? "button" : "div";
          return (
            <Tag key={c.key} type={c.onClick ? "button" : undefined} className={`hd-card ${c.onClick ? "hd-card-click" : ""} ${c.tone ? `hd-card-tone-${c.tone}` : ""}`} onClick={c.onClick}>
              <div className="hd-card-label">{c.label}</div>
              <div className="hd-card-value">{c.value}</div>
              <div className="hd-card-sub">{c.sub}</div>
            </Tag>
          );
        })}
      </div>
      <div className="hd-insights-grid">
        <section className="hd-section hd-chart-card">
          {christmasSeason ? <img className="hd-xmas-art hd-xmas-gifts" src={xmasGifts} alt="" aria-hidden="true" draggable={false} /> : null}
          <div className="hd-section-head">
            <div>
              <h3 className="hd-section-title">Attendance overview</h3>
              <div className="hd-section-sub">Team status for today</div>
            </div>
            <span className="hd-chart-date">TODAY</span>
          </div>
          <div className="hd-attendance-chart">
            <div className="hd-donut" role="img" aria-label={`${attendanceTotal} team members by attendance status`} style={{ background: attendanceGradient }}>
              <div className="hd-donut-center">
                <strong>{attendanceTotal}</strong>
                <span>TEAM</span>
              </div>
            </div>
            <div className="hd-chart-legend">
              {attendanceSegments.map((item) => (
                <div className="hd-legend-row" key={item.key}>
                  <span className="hd-legend-label"><i style={{ background: item.color }} />{item.label}</span>
                  <strong>{item.value}</strong>
                </div>
              ))}
            </div>
          </div>
          <div className="hd-chart-foot">
            <span>Present today</span>
            <strong>{presentCount} <small>/ {engineers.length}</small></strong>
          </div>
          <div className="hd-attendance-summary">
            <div className="hd-attendance-summary-head">
              <span>Team check-in progress</span>
              <strong>{attendanceRate}%</strong>
            </div>
            <div className="hd-attendance-progress" role="progressbar" aria-label="Team check-in progress" aria-valuenow={attendanceRate} aria-valuemin="0" aria-valuemax="100">
              <span style={{ width: `${attendanceRate}%` }} />
            </div>
            <div className="hd-attendance-summary-foot">
              <span><i className="hd-status-dot late" />{lateCount} late</span>
              <span><i className="hd-status-dot absent" />{attendanceSegments.find((item) => item.key === "absent")?.value || 0} not clocked in</span>
            </div>
          </div>
        </section>

        <section className="hd-section hd-calendar-card">
        <div className="hd-section-head">
          <div>
            <h3 className="hd-section-title">Leave calendar</h3>
            <div className="hd-section-sub">{monthTitle}</div>
          </div>
          <div className="hd-cal-nav">
            <button type="button" onClick={() => { setSelectedCalendarDate(""); setCursor((c) => { const d = new Date(c.y, c.m - 1, 1); return { y: d.getFullYear(), m: d.getMonth() }; }); }} aria-label="Previous month">&lt;</button>
            <div className="hd-cal-month">{monthTitle}</div>
            <button type="button" onClick={() => { setSelectedCalendarDate(""); setCursor((c) => { const d = new Date(c.y, c.m + 1, 1); return { y: d.getFullYear(), m: d.getMonth() }; }); }} aria-label="Next month">&gt;</button>
          </div>
        </div>
        <div className="hd-cal-grid">
          {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="hd-cal-dow">{d}</div>)}
          {calendar.map((cell, idx) => {
            if (!cell) return <div key={`e-${idx}`} className="hd-cal-cell empty" />;
            const hasLeave = cell.people.length > 0;
            const hasImage = cell.images.length > 0;
            const festivalNames = [...new Set(cell.images
              .map((image) => image.title)
              .filter((name) => name && name !== "Calendar image"))];
            const tipLeft = (idx % 7) >= 5;
            return (
              <div
                key={cell.iso}
                className={`hd-cal-cell ${cell.iso === today ? "today" : ""} ${hasLeave ? "has-leave" : ""} ${hasImage ? "has-image" : ""} ${tipLeft ? "tip-left" : ""}`}
                role="button"
                tabIndex={0}
                aria-label={`${cell.iso}${festivalNames.length ? `, ${festivalNames.join(", ")}` : ""}${hasLeave ? `, ${cell.people.length} on leave` : ""}`}
                onClick={() => setSelectedCalendarDate(cell.iso)}
                onKeyDown={(event) => {
                  if (event.key === "Enter" || event.key === " ") {
                    event.preventDefault();
                    setSelectedCalendarDate(cell.iso);
                  }
                }}
              >
                <div className="hd-cal-day">{cell.day}</div>
                {hasLeave ? <div className="hd-cal-count">{cell.people.length} on leave</div> : null}
                {cell.images.map((image) => (
                  <img
                    key={image.id}
                    className="hd-cal-image"
                    src={image.image_url}
                    alt={image.title}
                    title={image.title}
                    loading="lazy"
                  />
                ))}
                {festivalNames.length ? (
                  <div className="hd-cal-tip">{festivalNames.map((name) => <div key={name}>Festival: {name}</div>)}</div>
                ) : null}
              </div>
            );
          })}
        </div>
        {selectedCalendarDate ? (
          <div className="hd-cal-detail" aria-live="polite">
            <strong>{fmtDay(selectedCalendarDate)}</strong>
            {selectedCalendarLeaves.length
              ? <span>On leave: {selectedCalendarLeaves.map((person) => person.name).join(", ")}</span>
              : <span>No leave on this date.</span>}
          </div>
        ) : null}
        {calendarMarkerError ? <div className="hd-cal-error">{calendarMarkerError}</div> : null}
        {christmasSeason ? <img className="hd-xmas-art hd-xmas-snowman" src={xmasSnowman} alt="" aria-hidden="true" draggable={false} /> : null}
        </section>
      </div>
      <section className="hd-section hd-chart-card hd-site-chart">
        <div className="hd-section-head">
          <div>
            <h3 className="hd-section-title">Site staffing</h3>
            <div className="hd-section-sub">Primary site allocation - unclocked staff are included in leave count</div>
          </div>
          <span className="hd-site-count">{siteChartGroups.length} SITES</span>
        </div>
        {siteChartGroups.length ? (
          <div className="hd-site-bars">
            {siteChartGroups.map((site, index) => (
              <div className="hd-site-bar-row" key={site.site}>
                <div className="hd-site-bar-meta">
                  <span title={site.site}>{site.site}</span>
                  <strong className={`hd-site-bar-count hd-site-bar-count-${index % 5}`}>{site.engineers.length}</strong>
                </div>
                <div className="hd-site-bar-track">
                  <span className={`hd-site-bar-fill hd-site-bar-${index % 5}`} style={{ width: `${Math.max(4, (site.engineers.length / maxSiteCount) * 100)}%` }} />
                </div>
                <div className="hd-site-bar-sub">{site.present} present <span>|</span> {site.onLeave} on leave <span>|</span> {site.notClocked} not clocked in</div>
              </div>
            ))}
          </div>
        ) : <div className="hd-chart-empty">No site assignments available.</div>}
      </section>
    </div>
  );

  const reportsPane = (
    <div className="hd-pane" data-pane="reports" data-active={mobilePane === "reports"}>
      <HdCollapsible title="DPR report" defaultOpen={false}>
        {engineers.length ? (
          <Suspense fallback={<div className="hd-loading">Loading report?</div>}>
            <DprSheetReport sites={teamSites} scopeKeys={teamKeys} autoToday />
          </Suspense>
        ) : <div className="hd-empty">No team members yet.</div>}
      </HdCollapsible>
      <HdCollapsible title="WPR report" defaultOpen={false}>
        {engineers.length ? (
          <Suspense fallback={<div className="hd-loading">Loading report?</div>}>
            <WprReport scopeKeys={teamKeys} autoToday />
          </Suspense>
        ) : <div className="hd-empty">No team members yet.</div>}
      </HdCollapsible>
      <HdCollapsible title="Employee Report / Employee Summary">
        <div className="hd-report-switch">
          <button type="button" className={reportView === "report" ? "active" : ""} onClick={() => setReportView("report")}>Employee Report</button>
          <button type="button" className={reportView === "summary" ? "active" : ""} onClick={() => setReportView("summary")}>Employee Summary</button>
        </div>
        {engineers.length ? (
          <Suspense fallback={<div className="hd-loading">Loading report?</div>}>
            {reportView === "report" ? <EngineerExcelReport sites={null} scopeKeys={teamKeys} /> : <EmployeeAttendanceSummary scopeKeys={teamKeys} />}
          </Suspense>
        ) : <div className="hd-empty">No team members yet.</div>}
      </HdCollapsible>
    </div>
  );

  const sitesPane = (
    <div className="hd-pane" data-pane="sites" data-active={mobilePane === "sites"}>
      <section className="hd-clock-records">
        <div className="hd-clock-records-heading">
          <h3>Attendance &amp; DPR/WPR status</h3>
          <span>{visibleClockRows.length} record{visibleClockRows.length === 1 ? "" : "s"}</span>
        </div>
        <div className="hd-clock-records-toolbar">
          <label className="hd-date-filter">
            <span>From</span>
            <input type="date" value={clockFrom} max={clockTo || undefined} onChange={(event) => setClockFrom(event.target.value)} />
          </label>
          <label className="hd-date-filter">
            <span>To</span>
            <input type="date" value={clockTo} min={clockFrom || undefined} max={today} onChange={(event) => setClockTo(event.target.value)} />
          </label>
          <label className="hd-clock-search">
            <span className="hd-visually-hidden">Search site or employee</span>
            <input type="search" value={clockSearch} onChange={(event) => setClockSearch(event.target.value)} placeholder="Search site or employee" />
          </label>
        </div>
        {clockRowsError ? <div className="hd-clock-error" role="alert">{clockRowsError}</div> : null}
        <div className="hd-table-wrap">
          <table className="hd-table">
            <thead><tr><th>Site name</th><th>Date</th><th>Employee</th><th className="hd-col-desig">Designation</th><th>Clock in</th><th>Clock out</th><th>Status</th><th>DPR</th><th>WPR</th></tr></thead>
            <tbody>
              {visibleClockRows.map((row) => (
                <tr key={row.key}>
                  <td data-label="Site name">{row.site}</td>
                  <td data-label="Date">{fmtDay(row.date)}</td>
                  <td data-label="Employee">{row.name}</td>
                  <td data-label="Designation" className="hd-col-desig">{row.designation || "-"}</td>
                  <td data-label="Clock in">{fmtIST(row.clockIn)}</td>
                  <td data-label="Clock out">{fmtIST(row.clockOut)}</td>
                  <td data-label="Status"><span className={`hd-pill ${STATUS[row.status]?.pill || "hd-pill-absent"}`}>{STATUS[row.status]?.label || row.status}</span></td>
                  <td data-label="DPR">
                    <div className="hd-dpr-badges">
                      <span className={`hd-dpr-badge ${row.dprMorning ? "ok" : "no"}`}>M {row.dprMorning ? "Done" : "Pending"}</span>
                      <span className={`hd-dpr-badge ${row.dprEvening ? "ok" : "no"}`}>E {row.dprEvening ? "Done" : "Pending"}</span>
                    </div>
                  </td>
                  <td data-label="WPR"><span className={`hd-pill ${row.wprDone ? "hd-pill-ok" : "hd-pill-absent"}`}>{row.wprDone ? "Done" : "Pending"}</span></td>
                </tr>
              ))}
              {!clockRowsLoading && !visibleClockRows.length ? (
                <tr><td colSpan={9} className="hd-clock-empty">{clockRowsError ? "Attendance and report statuses could not be loaded." : "No attendance and report records found for these filters."}</td></tr>
              ) : null}
              {clockRowsLoading ? <tr><td colSpan={9} className="hd-clock-empty">Loading attendance and report statuses...</td></tr> : null}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );

  return (
    <div className="hd">
      <div className="hd-hero">
        {christmasSeason ? <img className="hd-xmas-art hd-xmas-santa" src={xmasSanta} alt="" aria-hidden="true" draggable={false} /> : null}
        <div className="hd-top">
          <div className="hd-hero-copy">
            <div className="hd-eyebrow">SITE OPERATIONS</div>
            <h1 className="hd-page-title">Head Dashboard</h1>
          <div className="hd-date">{dateText}</div>
          <div className="hd-clock">{clockText}</div>
          <div className="hd-updated">{updatedAt ? `Data updated ${fmtIST(updatedAt.toISOString())}` : "Loading data?"}</div>
          </div>
          <div className="hd-top-right">
            <HeadSearchBar engineers={engineers} onPick={setSelection} />
            <button type="button" className="hd-refresh" onClick={() => load(true)} disabled={refreshing || loading}>
              <span className={refreshing ? "hd-spin" : ""} aria-hidden="true"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><polyline points="21 3 15 3 15 9"/></svg></span> {refreshing ? "Refreshing..." : "Refresh"}
            </button>
          </div>
        </div>
      </div>

      {selection ? <HeadSearchPanel key={selection.type === "engineer" ? `e:${selection.engineer?.username}` : `s:${selection.site}`} selection={selection} engineers={engineers} today={today} onClose={() => setSelection(null)} /> : null}
      {err ? <div className="hd-error">{err}</div> : null}
      {loading ? <div className="hd-loading">Loading dashboard?</div> : null}

      {!loading ? (
        <>
          <div className="hd-tabs">
            {[["overview", "Overview"], ["sites", "Sites"], ["reports", "Reports"]].map(([k, label]) => (
              <button key={k} type="button" className={`hd-tab ${mobilePane === k ? "active" : ""}`} onClick={() => setMobilePane(k)}>{label}</button>
            ))}
          </div>
          {overviewPane}
          {sitesPane}
          {reportsPane}
        </>
      ) : null}

      {modalKind ? <DetailModal kind={modalKind} rows={popupRows(modalKind)} onClose={() => setModalKind("")} /> : null}
    </div>
  );
}
