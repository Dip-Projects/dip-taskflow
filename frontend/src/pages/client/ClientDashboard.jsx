import { useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";

const iconPaths = {
  report: <><path d="M7 3h7l5 5v13H7z" /><path d="M14 3v6h6M10 13h6M10 17h6" /></>,
  weekly: <><path d="M4 19V5M4 19h17" /><path d="m7 15 3-4 3 2 5-7" /></>,
  drawing: <><path d="M4 20 20 4M7 4h13v13M4 7v13h13" /><path d="m8 16 3-3 2 2 3-4" /></>,
  photo: <><rect x="3" y="5" width="18" height="15" rx="2" /><circle cx="8.5" cy="10" r="1.5" /><path d="m21 15-5-5L5 20" /></>,
  monthly: <><rect x="3" y="4" width="18" height="17" rx="2" /><path d="M16 2v4M8 2v4M3 9h18M8 13h3M8 17h8" /></>,
  files: <><path d="M3 6a2 2 0 0 1 2-2h5l2 2h7a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" /></>,
  materials: <><path d="m12 3 9 5-9 5-9-5 9-5z" /><path d="m3 12 9 5 9-5M3 16l9 5 9-5" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4 21a8 8 0 0 1 16 0" /></>,
  arrow: <><path d="M5 12h14M13 6l6 6-6 6" /></>,
};

function DashboardIcon({ name }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {iconPaths[name]}
    </svg>
  );
}

function dayKey(value) {
  return String(value || "").slice(0, 10);
}

function formatDate(value, options = {}) {
  if (!value) return "—";
  const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(value));
  const date = dateOnly
    ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]), 12)
    : new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-IN", {
    day: "2-digit",
    month: "short",
    ...options,
  });
}

function formatClock(value) {
  const raw = String(value || "");
  if (/^\d{2}:\d{2}/.test(raw)) return raw.slice(0, 5);
  const date = new Date(raw);
  return Number.isNaN(date.getTime())
    ? "—"
    : date.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" });
}

function initials(value) {
  return String(value || "?")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0] || "")
    .join("")
    .toUpperCase() || "?";
}

function buildRecentActivity(data) {
  const events = [];
  const add = (rows, getDate, type, title, getDetail = () => "") => {
    (rows || []).forEach((row, index) => {
      const date = getDate(row);
      if (!date) return;
      events.push({
        id: `${type}-${row.id || index}`,
        type,
        title,
        detail: getDetail(row),
        date,
      });
    });
  };
  const media = data?.media || {};
  add((media.dprs || []).filter((row) => String(row.report_type || "").toLowerCase() !== "morning"),
    (row) => row.date || row.created_at, "dpr", "Daily progress report", (row) => row.engineer || "");
  add(media.wprs, (row) => row.report_date || row.created_at, "wpr", "Weekly progress report", (row) => row.engineer_name || "");
  add(media.drawings, (row) => row.drawing_date || row.created_at, "drawing", "Drawing uploaded", (row) => row.category || "Site drawing");
  add(media.monthlies, (row) => row.created_at, "monthly", "Monthly report added", (row) => row.submitted_by_name || "");
  add(media.siteDocuments, (row) => row.document_date || row.created_at, "document", "Site document uploaded", (row) => row.folder_type || row.info || "");
  add((media.photos || []).filter((row) => row.source !== "drawing" && row.image_type !== "graphical"),
    (row) => row.actual_created_at || row.created_at, "photo", "Site photo added", (row) => row.caption || "");
  return events
    .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
    .slice(0, 6);
}

function buildActivityDays(media) {
  const days = [];
  for (let offset = 6; offset >= 0; offset -= 1) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() - offset);
    days.push({
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`,
      label: date.toLocaleDateString("en-IN", { weekday: "short" }),
      dpr: 0,
      wpr: 0,
      files: 0,
    });
  }
  if (!media) return days;
  const byDate = new Map(days.map((day) => [day.key, day]));
  const add = (rows, dateOf, key) => (rows || []).forEach((row) => {
    const day = byDate.get(dayKey(dateOf(row)));
    if (day) day[key] += 1;
  });
  add((media.dprs || []).filter((row) => String(row.report_type || "").toLowerCase() !== "morning"),
    (row) => row.date || row.created_at, "dpr");
  add(media.wprs, (row) => row.report_date || row.created_at, "wpr");
  add(media.photos, (row) => row.actual_created_at || row.created_at, "files");
  add(media.drawings, (row) => row.drawing_date || row.created_at, "files");
  add(media.monthlies, (row) => row.created_at, "files");
  add(media.siteDocuments, (row) => row.document_date || row.created_at, "files");
  return days;
}

function Metric({ label, value, icon, tone, loading }) {
  return (
    <article className={`cp-dashboard-metric ${tone}`}>
      <div className="cp-dashboard-metric-icon"><DashboardIcon name={icon} /></div>
      <div className="cp-dashboard-metric-value">
        {loading ? <span className="cp-dashboard-skeleton" /> : value == null ? "—" : Number(value).toLocaleString("en-IN")}
      </div>
      <div className="cp-dashboard-metric-label">{label}</div>
    </article>
  );
}

export default function ClientDashboard({ siteName, clientName, onNavigate }) {
  const [loading, setLoading] = useState(true);
  const [dashboard, setDashboard] = useState(null);
  const [errors, setErrors] = useState([]);

  useEffect(() => {
    let cancelled = false;
    if (!siteName) {
      setLoading(false);
      setDashboard(null);
      return () => { cancelled = true; };
    }

    setLoading(true);
    const site = encodeURIComponent(siteName);
    Promise.allSettled([
      api(`/client/media?site=${site}`),
      api(`/client/site-profile?site=${site}`),
      api(`/client/site-team?site=${site}`),
    ]).then((results) => {
      if (cancelled) return;
      const labels = ["site files", "site profile", "attendance"];
      setErrors(results.flatMap((result, index) =>
        result.status === "rejected"
          ? [`Could not load ${labels[index]}: ${result.reason?.message || "Please try again."}`]
          : [],
      ));
      const media = results[0].status === "fulfilled" ? results[0].value : null;
      setDashboard({
        media,
        profile: results[1].status === "fulfilled" ? results[1].value : null,
        team: results[2].status === "fulfilled" ? results[2].value : null,
      });
      setLoading(false);
    });
    return () => { cancelled = true; };
  }, [siteName]);

  const media = dashboard?.media;
  const activityDays = useMemo(() => buildActivityDays(media), [media]);
  const recent = useMemo(() => buildRecentActivity(dashboard), [dashboard]);
  const team = dashboard?.team?.engineers || [];
  const checkedIn = team.filter((person) => ["present", "late"].includes(person.attendance_status)).length;
  const lateCount = team.filter((person) => person.attendance_status === "late").length;
  const maxActivity = Math.max(1, ...activityDays.map((day) => day.dpr + day.wpr + day.files));
  const profile = dashboard?.profile;

  // Site contacts: Head, then ONE middle contact (first present of: Incharge → Coordinator → Engineer), then PC.
  // No duplicates — once a name is used it's skipped.
  const seenNames = new Set();
  const pickContact = (role, name, phone) => {
    if (!name && !phone) return null;
    const key = String(name || "").trim().toLowerCase();
    if (key && seenNames.has(key)) return null;
    if (key) seenNames.add(key);
    return { role, name, phone };
  };

  // Head (always first if present)
  const headContact = pickContact(
    profile?.head_designation || "Head",
    profile?.head_name,
    profile?.head_contact_no,
  );

  // Middle: first available of Site Incharge → Coordinator → Engineer from site-team
  const topEngineer = team[0];
  const middleContact =
    pickContact(profile?.incharge_designation || "Site Incharge", profile?.incharge_name, profile?.incharge_contact_no) ||
    pickContact(profile?.coordinator_designation || "Coordinator", profile?.coordinator_name, profile?.coordinator_contact_no) ||
    (topEngineer ? pickContact(topEngineer.designation || "Site Engineer", topEngineer.name, topEngineer.phone || null) : null);

  // PC (always last if present)
  const pcContact = pickContact(
    profile?.pc_designation || "PC",
    profile?.pc_name,
    profile?.pc_contact_no,
  );

  const contacts = [headContact, middleContact, pcContact].filter(Boolean);
  const metrics = [
    { label: "Daily reports", value: media ? (media.dprs || []).filter((row) => String(row.report_type || "").toLowerCase() !== "morning").length : null, icon: "report", tone: "blue" },
    { label: "Weekly reports", value: media ? (media.wprs || []).length : null, icon: "weekly", tone: "purple" },
    { label: "Drawings", value: media ? (media.drawings || []).length : null, icon: "drawing", tone: "indigo" },
    { label: "Site photos", value: media ? (media.photos || []).filter((row) => row.source !== "drawing" && row.image_type !== "graphical").length : null, icon: "photo", tone: "green" },
    { label: "Monthly reports", value: media ? (media.monthlies || []).length : null, icon: "monthly", tone: "teal" },
    { label: "Site documents", value: media ? (media.siteDocuments || []).length : null, icon: "files", tone: "amber" },
  ];
  const greetingName = String(clientName || "there").trim().split(/\s+/)[0];
  const hour = new Date().getHours();
  const greeting = hour < 12 ? "Good morning" : hour < 17 ? "Good afternoon" : "Good evening";
  const status = String(profile?.status || "Active").replace(/_/g, " ");
  const presentDate = dashboard?.team?.date
    ? formatDate(dashboard.team.date)
    : "Today";

  return (
    <div className="cp-dashboard">
      <header className="cp-dashboard-header">
        <div>
          <div className="cp-dashboard-kicker">{greeting}, {greetingName}</div>
          <h1>{siteName}</h1>
          <p>{profile?.location || (profile?.job_no ? `Project reference · ${profile.job_no}` : "Your site activity, team and project updates at a glance.")}</p>
        </div>
        <div className="cp-dashboard-header-side">
          <span className={`cp-dashboard-site-status ${status.toLowerCase() === "completed" ? "complete" : ""}`}>
            <span />{status}
          </span>
          {profile?.job_no && <span className="cp-dashboard-job">Job {profile.job_no}</span>}
          <button type="button" className="cp-dashboard-files-btn" onClick={() => onNavigate("media")}>
            <DashboardIcon name="files" /> Browse site files <DashboardIcon name="arrow" />
          </button>
        </div>
      </header>

      {errors.length > 0 && (
        <div className="cp-dashboard-warning" role="status">
          {errors.map((message) => <div key={message}>{message}</div>)}
        </div>
      )}

      <section className="cp-dashboard-metrics" aria-label="Site overview">
        {metrics.map((metric) => <Metric key={metric.label} {...metric} loading={loading} />)}
      </section>

      <div className="cp-dashboard-grid">
        <main className="cp-dashboard-main">
          <section className="cp-dashboard-card">
            <div className="cp-dashboard-card-head">
              <div><h2>Site activity</h2><p>Reports and uploads over the last 7 days</p></div>
              <button type="button" className="cp-dashboard-link" onClick={() => onNavigate("media")}>
                View files <DashboardIcon name="arrow" />
              </button>
            </div>
            <div className="cp-dashboard-chart-legend">
              <span><i className="dpr" />DPR</span>
              <span><i className="wpr" />WPR</span>
              <span><i className="files" />Other uploads</span>
            </div>
            <div className="cp-dashboard-chart" role="img" aria-label="Daily reports, weekly reports and file uploads for the last seven days">
              {activityDays.map((day) => (
                <div className="cp-dashboard-chart-day" key={day.key}>
                  <span className="cp-dashboard-chart-total">{day.dpr + day.wpr + day.files || ""}</span>
                  <div className="cp-dashboard-chart-bars">
                    {["dpr", "wpr", "files"].map((key) => (
                      <span key={key} className={`cp-dashboard-chart-bar ${key}`}
                        style={{ height: day[key] ? `${Math.max(5, (day[key] / maxActivity) * 100)}%` : "2px" }}
                        title={`${day[key]} ${key === "files" ? "uploads" : key.toUpperCase()}`} />
                    ))}
                  </div>
                  <span className="cp-dashboard-chart-label">{day.label}</span>
                </div>
              ))}
            </div>
          </section>

          <section className="cp-dashboard-card">
            <div className="cp-dashboard-card-head">
              <div><h2>Recent site activity</h2><p>Latest reports and documents</p></div>
              <button type="button" className="cp-dashboard-link" onClick={() => onNavigate("media")}>
                See all <DashboardIcon name="arrow" />
              </button>
            </div>
            {loading ? <div className="cp-dashboard-empty">Loading recent activity…</div> : recent.length ? (
              <div className="cp-dashboard-events">
                {recent.map((event) => (
                  <div className="cp-dashboard-event" key={event.id}>
                    <span className={`cp-dashboard-event-mark ${event.type}`} />
                    <div className="cp-dashboard-event-copy">
                      <strong>{event.title}</strong><span>{event.detail || siteName}</span>
                    </div>
                    <time>{formatDate(event.date)}</time>
                  </div>
                ))}
              </div>
            ) : <div className="cp-dashboard-empty">No recent site activity to show.</div>}
          </section>
        </main>

        <aside className="cp-dashboard-side">
          <section className="cp-dashboard-card">
            <div className="cp-dashboard-card-head">
              <div><h2>Site team</h2><p>Attendance · {presentDate}</p></div>
              <div className="cp-dashboard-team-count">{checkedIn}<span>/{team.length}</span></div>
            </div>
            <div className="cp-dashboard-attendance-summary">
              <span><i className="present" />Checked in</span><strong>{loading ? "—" : `${checkedIn} of ${team.length}`}</strong>
              <span><i className="late" />Late today</span><strong>{loading ? "—" : lateCount}</strong>
            </div>
            {loading ? <div className="cp-dashboard-empty">Loading site team…</div> : dashboard?.team ? team.length ? (
              <div className="cp-dashboard-team-list">
                {team.slice(0, 5).map((person, index) => {
                  const state = person.attendance_status || "not_checked_in";
                  const label = state === "present" ? "On site" : state === "late" ? "Late" : state === "no_check_in" ? "No check-in" : "No record";
                  return (
                    <div className="cp-dashboard-team-person" key={`${person.name}-${index}`}>
                      <span className="cp-dashboard-avatar">{initials(person.name)}</span>
                      <div className="cp-dashboard-team-meta">
                        <strong>{person.name}</strong>
                        <span>{person.designation}</span>
                        <span className="cp-dashboard-team-week">{person.checked_in_days || 0} check-in days · 7d</span>
                      </div>
                      <span className={`cp-dashboard-attendance-status ${state}`}>
                        {label}{person.clock_in ? ` · ${formatClock(person.clock_in)}` : ""}
                      </span>
                    </div>
                  );
                })}
              </div>
            ) : <div className="cp-dashboard-empty">No active team members are assigned to this site.</div> : (
              <div className="cp-dashboard-empty">Attendance information is currently unavailable.</div>
            )}
            {team.length > 5 && <div className="cp-dashboard-footnote">Showing 5 of {team.length} active team members</div>}
          </section>

          <section className="cp-dashboard-card">
            <div className="cp-dashboard-card-head">
              <div><h2>Site contacts</h2><p>People to contact for coordination</p></div>
              <span className="cp-dashboard-contact-icon"><DashboardIcon name="person" /></span>
            </div>
            {contacts.length ? (
              <div className="cp-dashboard-contact-list">
                {contacts.map((contact) => (
                  <div className="cp-dashboard-contact" key={contact.role}>
                    <span className="cp-dashboard-avatar contact">{initials(contact.name || contact.role)}</span>
                    <div className="cp-dashboard-team-meta"><strong>{contact.name || "Contact"}</strong><span>{contact.role}</span></div>
                    {contact.phone ? <a href={`tel:${String(contact.phone).replace(/[^\d+]/g, "")}`} className="cp-dashboard-call">Call</a> : <span className="cp-dashboard-no-phone">—</span>}
                  </div>
                ))}
              </div>
            ) : <div className="cp-dashboard-empty">{profile ? "No site contacts have been added yet." : "Site contact information is unavailable."}</div>}
          </section>
        </aside>
      </div>
    </div>
  );
}
