import { Fragment, useEffect, useState, useCallback, useMemo } from "react";
import { useNavigate } from "react-router-dom";
import Navbar from "../../components/Navbar";
import { supabase, fromMaybe } from "../../lib/supabase";
import { api } from "../../lib/api";
import { leaveTaskWindowHasStarted } from "../../lib/leaveWindow";
import { ensureSiteBucket, sanitizeBucketName, sanitizeStorageKey, SITE_FILES_BUCKET } from "../../lib/ensureBucket";
import { filterActiveSiteNames } from "../../lib/siteVisibility";
import LeaveTaskPlanModal from "./LeaveTaskPlanModal";
import { WeeklyPlanAttachmentPreview } from "../../components/WeeklyPlanAttachmentPreview";
import { formatWeekDate } from "../../lib/weeklyPlanPreview";
import SiteReport from "../site/Sitereport";
import MyReports from "../site/MyReports";
import WprReport from "./WprReport";
import { reportDateToISO } from "../../lib/wprDates";
import { buildEngineerDprRows, buildSiteDprRows } from "./dprSiteStatus";
import SvrReport from "../site/SvrReport";
import {
  resolveApprovalChain,
  getInitialSiteLeaveApproval,
} from "../site/leaveUtils";
import "../site/SitePortal.css";
import "../site/SiteMyTasks.css";

import jsPDF from "jspdf";
import autoTable from "jspdf-autotable";
import * as XLSX from "xlsx-js-style";

// \u2500\u2500\u2500 Config \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500

const LATE_CUTOFF_HOUR = 9;
const LATE_CUTOFF_MIN = 30;

const MONTHS_SHORT = [
  "Jan", "Feb", "Mar", "Apr", "May", "Jun",
  "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
];

// \u2500\u2500\u2500 Helpers \u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500\u2500
const pad = (n) => String(n).padStart(2, "0");
const todayISO = () => toISODateLocal(new Date());

function normKey(value) {
  return String(value || "").trim().toLowerCase();
}

/** Prefer mixed/title case over ALL CAPS so "Proposed Cafe" wins over "PROPOSED CAFE". */
function preferDisplayName(a, b) {
  const x = String(a || "").trim();
  const y = String(b || "").trim();
  if (!x) return y;
  if (!y) return x;
  const xAll = x === x.toUpperCase() && /[A-Z]/.test(x);
  const yAll = y === y.toUpperCase() && /[A-Z]/.test(y);
  if (xAll && !yAll) return y;
  if (yAll && !xAll) return x;
  const xU = (x.match(/[A-Z]/g) || []).length;
  const yU = (y.match(/[A-Z]/g) || []).length;
  if (xU !== yU) return xU > yU ? x : y;
  return x.length >= y.length ? x : y;
}

function uniqueNamesCaseInsensitive(names) {
  const map = new Map();
  (names || []).forEach((n) => {
    const trimmed = String(n || "").trim();
    if (!trimmed) return;
    const k = normKey(trimmed);
    map.set(k, map.has(k) ? preferDisplayName(map.get(k), trimmed) : trimmed);
  });
  return [...map.values()];
}

function sitesOfRow(row) {
  const out = [];
  if (row?.site_name) out.push(String(row.site_name).trim());
  let arr = row?.site_names;
  if (typeof arr === "string") {
    try {
      arr = JSON.parse(arr);
    } catch {
      arr = arr ? [arr] : [];
    }
  }
  if (!Array.isArray(arr)) arr = [];
  arr.forEach((s) => s && out.push(String(s).trim()));
  return [...new Set(out.filter(Boolean))];
}

function rowTouchesSites(row, sites) {
  if (!sites?.length) return true;
  const have = new Set(sitesOfRow(row).map((s) => s.toLowerCase()));
  return sites.some((s) => have.has(String(s).toLowerCase()));
}

/** Process Controller is office-wide \u2014 pull sites from TaskFlow tables, not only user_details. */
async function collectAllSiteNames() {
  const projects = await api("/sites");
  return uniqueNamesCaseInsensitive(
    (projects || []).filter((site) => site?.is_active !== false).map((site) => site.name)
  ).sort((a, b) => a.localeCompare(b));
}

async function resolvePeopleForSites(sites) {
  const people = new Map();
  const { data: users } = await fromMaybe("users", (q) =>
    q.select("username, full_name, site_name, site_names, is_active")
  );
  (users || []).forEach((u) => {
    if (!u?.username || u.is_active === false) return;
    if (rowTouchesSites(u, sites)) people.set(u.username, u.full_name || u.username);
  });
  const { data: assigns } = await fromMaybe("user_site_assignments", (q) =>
    q.select("user_name, full_name, site_name")
  );
  (assigns || []).forEach((a) => {
    if (!a?.user_name) return;
    const hit =
      !sites?.length ||
      sites.some((s) => s.toLowerCase() === String(a.site_name || "").toLowerCase());
    if (hit) people.set(a.user_name, a.full_name || people.get(a.user_name) || a.user_name);
  });
  const { data: details } = await fromMaybe("user_details", (q) =>
    q.select("username, name, site_name, site_names")
  );
  (details || []).forEach((u) => {
    if (!u?.username) return;
    if (rowTouchesSites(u, sites)) people.set(u.username, u.name || people.get(u.username) || u.username);
  });
  return people;
}

function fmtDDMMYYYY(iso) {
  if (!iso) return "\u2014";
  const d = new Date(iso + "T00:00:00");
  return `${pad(d.getDate())}-${pad(d.getMonth() + 1)}-${d.getFullYear()}`;
}
function fmtDMonYYYY(iso) {
  if (!iso) return "\u2014";
  const d = new Date(iso + "T00:00:00");
  return `${pad(d.getDate())}-${MONTHS_SHORT[d.getMonth()]}-${d.getFullYear()}`;
}
// any timezone ahead of UTC (like IST).
function toISODateLocal(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}
function fmtTimeIST(ts) {
  if (!ts) return "\u2014";
  return new Date(ts).toLocaleTimeString("en-IN", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });
}
function fmtTimeIST24(ts) {
  if (!ts) return "";
  return new Date(ts).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });
}
function fmtDMonYY(iso) {
  if (!iso) return "";
  const d = new Date(iso + "T00:00:00");
  return `${pad(d.getDate())}-${MONTHS_SHORT[d.getMonth()]}-${String(d.getFullYear()).slice(-2)}`;
}
function lateMinutesFromClockIn(ts) {
  if (!ts) return 0;
  const parts = new Date(ts).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).split(":");
  const mins = Number(parts[0]) * 60 + Number(parts[1]);
  return Math.max(0, mins - 9 * 60);
}
function pendText(value) {
  const s = String(value ?? "").trim();
  return s || "Pend";
}
function employeeOptionKey(person) {
  return normKey(person?.username) || normKey(person?.name);
}
function employeeMatches(person, key) {
  if (!key || key === "all") return true;
  return normKey(person?.username) === key || normKey(person?.name) === key;
}
function locationCell(label, url) {
  const text = pendText(label);
  if (isOnLeaveValue(text)) {
    return (
      <span style={{ fontWeight: 700, color: "#7c3aed" }}>
        On Leave
      </span>
    );
  }
  if (text === "Pend" || !url) {
    return (
      <span style={{ fontWeight: text === "Pend" ? 700 : undefined, color: text === "Pend" ? "var(--amber2, #d97706)" : undefined }}>
        {text}
      </span>
    );
  }
  return (
    <a href={url} target="_blank" rel="noopener noreferrer" style={{ color: "#0563c1", fontWeight: 600, textDecoration: "underline" }}>
      {text}
    </a>
  );
}
function looksLikeLoginId(value) {
  const s = String(value || "").trim();
  if (!s) return true;
  if (s.includes("@")) return true;
  if (!/\s/.test(s) && (s.includes(".") || s.includes("_") || s === s.toLowerCase())) return true;
  return false;
}
function parseLatLng(raw) {
  if (raw == null) return null;
  const text = String(raw).trim();
  if (!text) return null;
  if (text.startsWith("{")) {
    try {
      const obj = JSON.parse(text);
      const lat = Number(obj.lat ?? obj.latitude);
      const lng = Number(obj.lng ?? obj.lon ?? obj.longitude);
      if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
        return { lat, lng };
      }
    } catch {
      /* ignore invalid json */
    }
  }
  const m = text.match(/(-?\d+(?:\.\d+)?)\s*[,/;\s]\s*(-?\d+(?:\.\d+)?)/);
  if (!m) return null;
  const lat = Number(m[1]);
  const lng = Number(m[2]);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) return null;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180) return null;
  return { lat, lng };
}
function mapsUrlFromCoords(lat, lng) {
  return `https://www.google.com/maps?q=${lat},${lng}`;
}

/** Must match backend/routes/geocode.js cacheKey (~1km buckets). */
function coordCacheKey(lat, lng) {
  return `${Number(lat).toFixed(3)},${Number(lng).toFixed(3)}`;
}

function cloneEngineerSheets(sheets) {
  return (sheets || []).map((sheet) => ({
    ...sheet,
    rows: (sheet.rows || []).map((row) => ({ ...row })),
  }));
}

/**
 * Resolve lat/lng \u2192 city/area name (e.g. Kotputli, Surat) via backend.
 * BigDataCloud client API is banned/broken on this network (HTTP 400/402),
 * so we only use our /geocode/reverse-batch (Photon + Nominatim).
 */
async function attachResolvedLocations(sheets, onProgress) {
  // Coordinates are sent in chunks: one request for a whole multi-employee report
  // ran past the timeout, and no names were filled in.
  const GEOCODE_CHUNK_SIZE = 40;
  const points = [];
  const rowRefs = [];

  (sheets || []).forEach((sheet) => {
    (sheet.rows || []).forEach((row) => {
      [["clockInLocation", "clockInMaps"], ["clockOutLocation", "clockOutMaps"]].forEach(
        ([locKey, mapsKey]) => {
          const raw = row[locKey];
          const coords = parseLatLng(raw);
          rowRefs.push({ row, locKey, mapsKey, coords, raw });
          if (coords) points.push({ lat: coords.lat, lng: coords.lng });
        }
      );
    });
  });

  // pending: names may still be on their way ("\u2026"); once finished, a missing name shows the map link.
  const applyLabels = (labels, pending = true) => {
    rowRefs.forEach(({ row, locKey, mapsKey, coords, raw }) => {
      const text = String(raw || "").trim();
      if (!text) {
        row[locKey] = "Pend";
        row[mapsKey] = "";
        return;
      }
      if (!coords) {
        row[locKey] = text;
        row[mapsKey] = "";
        return;
      }
      const key = coordCacheKey(coords.lat, coords.lng);
      const place = labels?.[key] || "";
      row[mapsKey] = mapsUrlFromCoords(coords.lat, coords.lng);
      row[locKey] = place || (pending ? "\u2026" : "Map");
    });
    if (typeof onProgress === "function") onProgress(cloneEngineerSheets(sheets));
  };

  // Show placeholders + maps links immediately.
  applyLabels({});

  if (!points.length) {
    rowRefs.forEach(({ row, locKey, coords }) => {
      if (coords && row[locKey] === "\u2026") row[locKey] = "Map";
    });
    return sheets;
  }

  const unique = [...new Map(points.map((p) => [coordCacheKey(p.lat, p.lng), p])).values()];
  const labels = {};
  for (let start = 0; start < unique.length; start += GEOCODE_CHUNK_SIZE) {
    const chunk = unique.slice(start, start + GEOCODE_CHUNK_SIZE);
    try {
      const data = await Promise.race([
        api("/geocode/reverse-batch", {
          method: "POST",
          body: JSON.stringify({ points: chunk }),
        }),
        new Promise((_, reject) =>
          setTimeout(() => reject(new Error("geocode timeout")), 60000)
        ),
      ]);
      Object.assign(labels, data?.labels || {});
    } catch (err) {
      console.warn("[employee-report] geocode batch failed", err?.message || err);
    }
    applyLabels(labels, true);
  }
  applyLabels(labels, false);

  return sheets;
}
function excelSheetName(name, used) {
  let base = String(name || "Engineer").replace(/[:\\/?*\[\]]/g, " ").replace(/\s+/g, " ").trim();
  if (!base) base = "Engineer";
  base = base.slice(0, 31);
  let out = base;
  let n = 2;
  while (used.has(out.toLowerCase())) {
    const suffix = ` (${n})`;
    out = `${base.slice(0, 31 - suffix.length)}${suffix}`;
    n += 1;
  }
  used.add(out.toLowerCase());
  return out;
}
function isImageFile(url) {
  if (!url) return false;
  const clean = url.split("?")[0].split("#")[0];
  const ext = clean.split(".").pop().toLowerCase();
  return ["jpg", "jpeg", "png", "gif", "webp", "bmp", "svg"].includes(ext);
}

function isOfficeDoc(url) {
  return /\.(pptx|ppt|docx|doc|xlsx|xls)(\?|$)/i.test(url || "");
}

function getViewUrl(url) {
  if (!url) return url;
  if (isOfficeDoc(url)) {
    return `https://view.officeapps.live.com/op/view.aspx?src=${encodeURIComponent(url)}`;
  }
  return url;
}

async function uploadSiteFiles(supabaseClient, siteName, dateStr, files, folderType) {
  const { prefix } = await ensureSiteBucket(siteName);

  const d = new Date(dateStr + "T00:00:00");
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");

  const uploaded = [];
  for (const file of files) {
    const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_");
    const folder = String(folderType || "").trim().toLowerCase() === "drawing"
      ? "drawings"
      : sanitizeBucketName(folderType || "files");
    const path = sanitizeStorageKey(`${prefix}/${folder}/${year}/${month}/${day}/${safeName}`);
    const { error: uploadError } = await supabaseClient.storage.from(SITE_FILES_BUCKET).upload(path, file, {
      contentType: file.type || "application/octet-stream",
      upsert: false,
    });
    if (uploadError) throw new Error(`Failed to upload ${file.name}: ${uploadError.message}`);
    const { data: urlData } = supabaseClient.storage.from(SITE_FILES_BUCKET).getPublicUrl(path);
    const url = urlData.publicUrl;
    uploaded.push({ name: file.name, url, path });
  }
  return uploaded;
}
// Inclusive list of ISO date strings between from and to
function dateRange(from, to) {
  const out = [];
  if (!from || !to) return out;
  let cur = new Date(from + "T00:00:00");
  const end = new Date(to + "T00:00:00");
  while (cur <= end) {
    out.push(toISODateLocal(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

function Loading() {
  return (
    <div className="loading">
      <div className="spinner" />
      <span>Loading&#8230;</span>
    </div>
  );
}

const Ico = {
  attendance: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </svg>
  ),
  log: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#2563eb" strokeWidth="2" strokeLinecap="round">
      <line x1="8" y1="6" x2="21" y2="6" />
      <line x1="8" y1="12" x2="21" y2="12" />
      <line x1="8" y1="18" x2="21" y2="18" />
      <line x1="3" y1="6" x2="3.01" y2="6" />
      <line x1="3" y1="12" x2="3.01" y2="12" />
      <line x1="3" y1="18" x2="3.01" y2="18" />
    </svg>
  ),
  dpr: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#16a34a" strokeWidth="2" strokeLinecap="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  ),
  taskReport: (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <path d="M14 2v6h6" /><path d="M9 15h6" /><path d="M9 11h6" />
    </svg>
  ),
  weeklyPlan: (
    <svg
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="#16a34a"
      strokeWidth="2"
      strokeLinecap="round"
    >
      <rect x="2" y="2" width="20" height="20" rx="2" />
      <path d="M7 12h2l2-4 2 8 2-4h2" />
    </svg>
  ),
  excel: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#0f766e" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="3" width="18" height="18" rx="2" />
      <path d="M3 9h18M9 3v18" />
    </svg>
  ),
  addDrawing: (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="5" width="12" height="14" rx="1" />
    <path d="M6 9h6M6 12h6M6 15h4" />
    <path d="M16 16l5-5 2 2-5 5-3 1z" />
  </svg>
),
allDrawings: (
  <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
    <rect x="3" y="3" width="18" height="18" rx="1" />
    <path d="M3 9h18" /><path d="M9 3v18" /><path d="M15 3v18" /><path d="M3 15h18" />
  </svg>
),
  navUsers: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="9" cy="7" r="4" />
      <path d="M3 21v-2a6 6 0 0 1 12 0v2" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
      <path d="M21 21v-2a6 6 0 0 0-4-5.65" />
    </svg>
  ),
  navPie: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21.21 15.89A10 10 0 1 1 8 2.83" />
      <path d="M22 12A10 10 0 0 0 12 2v10z" />
    </svg>
  ),
  navAward: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="8" r="6" />
      <path d="M15.47 13.89L17 22l-5-3-5 3 1.53-8.11" />
    </svg>
  ),
  navBars: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <line x1="6" y1="20" x2="6" y2="14" />
      <line x1="12" y1="20" x2="12" y2="6" />
      <line x1="18" y1="20" x2="18" y2="10" />
    </svg>
  ),
  navPin: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 10c0 7-9 13-9 13S3 17 3 10a9 9 0 0 1 18 0z" />
      <circle cx="12" cy="10" r="3" />
    </svg>
  ),
  navBuilding: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <rect x="4" y="2" width="16" height="20" rx="1" />
      <path d="M9 22v-4h6v4" />
      <path d="M8 6h.01M12 6h.01M16 6h.01M8 10h.01M12 10h.01M16 10h.01M8 14h.01M12 14h.01M16 14h.01" />
    </svg>
  ),
  navFolder: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  ),
  navListCheck: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M9 11l3 3L22 4" />
      <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
    </svg>
  ),
  navUmbrella: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M23 12a11.05 11.05 0 0 0-22 0z" />
      <path d="M12 12v7a3 3 0 0 1-6 0" />
    </svg>
  ),
  navAlert: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z" />
      <line x1="12" y1="9" x2="12" y2="13" />
      <line x1="12" y1="17" x2="12.01" y2="17" />
    </svg>
  ),
  dl: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round">
      <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
      <polyline points="7 10 12 15 17 10" />
      <line x1="12" y1="15" x2="12" y2="3" />
    </svg>
  ),
apply: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round">
      <rect x="3" y="4" width="18" height="18" rx="2" />
      <line x1="12" y1="14" x2="12" y2="18" />
      <line x1="10" y1="16" x2="14" y2="16" />
    </svg>
  ),
  leave: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#7c3aed" strokeWidth="2" strokeLinecap="round">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="9" y1="13" x2="15" y2="13" />
      <line x1="9" y1="17" x2="13" y2="17" />
    </svg>
  ),
  proxy:(
   <svg
    width="16"
    height="16"
    viewBox="0 0 24 24"
    fill="none"
    stroke="#eb2727"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    <circle cx="12" cy="8" r="4" />
    <path d="M5 21c0-3.5 3-6 7-6s7 2.5 7 6" />
    <path d="M18 10l2 2 3-3" />
  </svg>
  ),
  theme: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="5" />
      <line x1="12" y1="1" x2="12" y2="3" />
      <line x1="12" y1="21" x2="12" y2="23" />
      <line x1="4.22" y1="4.22" x2="5.64" y2="5.64" />
      <line x1="18.36" y1="18.36" x2="19.78" y2="19.78" />
      <line x1="1" y1="12" x2="3" y2="12" />
      <line x1="21" y1="12" x2="23" y2="12" />
      <line x1="4.22" y1="19.78" x2="5.64" y2="18.36" />
      <line x1="18.36" y1="5.64" x2="19.78" y2="4.22" />
    </svg>
  ),
  moon: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  ),
  check: (
    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M20 6L9 17l-5-5" />
    </svg>
  ),
  send: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <path d="M22 2L11 13" /><path d="M22 2L15 22l-4-9-9-4 20-7z" />
    </svg>
  ),
  info: (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round">
      <circle cx="12" cy="12" r="10" />
      <line x1="12" y1="8" x2="12" y2="12" />
      <line x1="12" y1="16" x2="12.01" y2="16" />
    </svg>
  ),
  plus: (
    <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
      <line x1="12" y1="5" x2="12" y2="19" /><line x1="5" y1="12" x2="19" y2="12" />
    </svg>
  ),
};

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// DATA FETCHERS
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

function isLateAttendance(row) {
  const mark = String(row?.clock_in_status || row?.status || "").toLowerCase();
  return mark === "late";
}

async function fetchAttendanceSummary(sites, from, to) {
  if (!from || !to) return [];

  const people = await resolvePeopleForSites(sites);
  const { data, error } = await supabase
    .from("attendance")
    .select("user_name, date, clock_in, clock_out, status, clock_in_status")
    .gte("date", from)
    .lte("date", to);
  if (error) throw error;
  const nameByUsername = Object.fromEntries(people);

  const byUser = new Map();
  (data || []).forEach((r) => {
    const key = r.user_name;
    if (!byUser.has(key)) {
      byUser.set(key, {
        name: nameByUsername[key] || key,
        clockIn: 0,
        clockOut: 0,
        late: 0,
      });
    }
    const bucket = byUser.get(key);
    if (r.clock_in) bucket.clockIn += 1;
    if (r.clock_out) bucket.clockOut += 1;
    if (isLateAttendance(r)) bucket.late += 1;
  });

return [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name));
}

// Per-date, per-employee attendance rows: Date \u00b7 Name \u00b7 Clock In \u00b7 Clock Out
// async function fetchAttendanceLog(sites, from, to) {
//   if (!from || !to) return [];

//   const people = await resolvePeopleForSites(sites);
//   const nameByUsername = Object.fromEntries(people);
//   const { data, error } = await supabase
//     .from("attendance")
//     .select("user_name, date, clock_in, clock_out, status, clock_in_status")
//     .gte("date", from)
//     .lte("date", to);
//   if (error) throw error;

//   return (data || [])
//     .map((r) => ({
//       date: r.date,
//       name: nameByUsername[r.user_name] || r.user_name,
//       clockIn: r.clock_in,
//       clockOut: r.clock_out,
//       late: isLateAttendance(r),
//     }))
//     .sort((a, b) =>
//       a.date === b.date ? a.name.localeCompare(b.name) : a.date.localeCompare(b.date)
//     );
// }

// Same idea as resolveEngineers, but returns a username -> name map
// instead of a per-site joined string. Only site-department roles included.
function isSiteEngineerRole(role) {
  const r = String(role || "");
  return ENGINEER_ROLES.some((er) => r.toLowerCase().includes(er.toLowerCase())) ||
    /engineer|incharge|coordinator/i.test(r);
}

async function resolveSiteEngineersForSites(sites) {
  const people = new Map();

  // users table \u2014 must actually be a site-role by designation/role
  const { data: users } = await fromMaybe("users", (q) =>
    q.select("username, full_name, site_name, site_names, is_active, designation, role, department")
  );
  (users || []).forEach((u) => {
    if (!u?.username || u.is_active === false) return;
    if (!rowTouchesSites(u, sites)) return;
    const role = u.designation || u.role || u.department || "";
    if (!isSiteEngineerRole(role)) return;
    people.set(u.username, u.full_name || u.username);
  });

  // user_site_assignments \u2014 this table is specifically for site engineers,
  // so entries here are treated as Site Engineer by default (matches resolveEngineers)
  const { data: assigns } = await fromMaybe("user_site_assignments", (q) =>
    q.select("user_name, full_name, site_name")
  );
  (assigns || []).forEach((a) => {
    if (!a?.user_name) return;
    const hit =
      !sites?.length ||
      sites.some((s) => s.toLowerCase() === String(a.site_name || "").toLowerCase());
    if (!hit) return;
    people.set(a.user_name, a.full_name || people.get(a.user_name) || a.user_name);
  });

  // user_details fallback \u2014 same role filter
  const { data: details } = await fromMaybe("user_details", (q) =>
    q.select("username, name, site_name, site_names, role")
  );
  (details || []).forEach((u) => {
    if (!u?.username) return;
    if (!rowTouchesSites(u, sites)) return;
    if (!isSiteEngineerRole(u.role)) return;
    people.set(u.username, u.name || people.get(u.username) || u.username);
  });

  return people;
}

async function fetchAttendanceLog(sites, from, to) {
  if (!from || !to) return [];

  // Same roster as the other MDO reports (department-aware, case-insensitive)
  const engineers = await resolveAllSiteEngineers(sites);
  const dates = dateRange(from, to);

  const { data, error } = await supabase
    .from("attendance")
    .select("user_name, date, clock_in, clock_out, status, clock_in_status")
    .gte("date", from)
    .lte("date", to);
  if (error) throw error;

  const byKey = new Map();
  (data || []).forEach((r) => {
    byKey.set(`${normKey(r.user_name)}__${r.date}`, r);
  });

  // Approved leave marks missing clock entries as "On Leave".
  const leaveDays = await fetchApprovedLeaveDays(from, to);

  const rows = [];
  engineers.forEach((e) => {
    dates.forEach((d) => {
      const rec = byKey.get(`${normKey(e.username)}__${d}`);
      const approvedLeave = leaveDays.has(`${normKey(e.username)}__${d}`)
        || leaveDays.has(`${normKey(e.name || "")}__${d}`);
      const onLeave = approvedLeave;
      rows.push({
        date: d,
        name: e.name || e.username,
        clockIn: rec?.clock_in || null,
        clockOut: rec?.clock_out || null,
        late: !onLeave && rec ? isLateAttendance(rec) : false,
        onLeave,
      });
    });
  });

  return rows.sort((a, b) =>
    a.date === b.date ? a.name.localeCompare(b.name) : a.date.localeCompare(b.date)
  );
}

const ENGINEER_ROLES = ["Site Engineer", "Site Incharge", "Site Coordinator"];

function isEngineerRole(role) {
  const r = String(role || "");
  return ENGINEER_ROLES.some((x) => r.toLowerCase().includes(x.toLowerCase())) || /engineer|incharge|coordinator/i.test(r);
}

async function fetchPagedRows(table, select, apply) {
  const pageSize = 1000;
  const all = [];
  for (let page = 0; page < 20; page++) {
    let q = supabase.from(table).select(select);
    q = apply(q);
    const { data, error } = await q.range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < pageSize) break;
  }
  return all;
}

/** Anyone in the "Site Engineer" department counts as an engineer, whatever their designation says. */
function roleOfDepartmentOrDesignation(department, fallback) {
  return normKey(department) === "site engineer" ? "Site Engineer" : fallback;
}

async function resolveAllSiteEngineers(sites) {
  const byUser = new Map();
  const add = (username, name, role, row) => {
    const uname = String(username || "").trim();
    if (!uname) return;
    if (sites?.length && row && !rowTouchesSites(row, sites)) return;
    if (role != null && !isEngineerRole(role)) return;
    const display = String(name || uname).trim();
    const prev = byUser.get(normKey(uname));
    byUser.set(normKey(uname), {
      username: uname,
      name: prev ? preferDisplayName(prev.name, display) : display,
    });
  };

  const { data: users } = await fromMaybe("users", (q) =>
    q.select("username, full_name, designation, role, department, site_name, site_names, is_active")
  );
  (users || []).forEach((u) => {
    if (u.is_active === false) return;
    add(u.username, u.full_name, roleOfDepartmentOrDesignation(u.department, u.designation || u.role || u.department), u);
  });

  const { data: assigns } = await fromMaybe("user_site_assignments", (q) =>
    q.select("user_name, full_name, site_name")
  );
  (assigns || []).forEach((a) => {
    add(a.user_name, a.full_name || a.user_name, "Site Engineer", { site_name: a.site_name });
  });

  const { data: details } = await fromMaybe("user_details", (q) =>
    q.select("username, name, role, department, site_name, site_names")
  );
  (details || []).forEach((u) => {
    add(u.username, u.name, roleOfDepartmentOrDesignation(u.department, u.role || u.department), u);
  });

  return [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name));
}

async function resolveNameByUsername() {
  const names = new Map();
  const add = (username, name) => {
    const key = normKey(username);
    const display = String(name || "").trim();
    if (!key || !display) return;
    const prev = names.get(key);
    names.set(key, prev ? preferDisplayName(prev, display) : display);
  };
  const { data: users } = await fromMaybe("users", (q) =>
    q.select("username, full_name")
  );
  (users || []).forEach((u) => add(u.username, u.full_name));
  const { data: assigns } = await fromMaybe("user_site_assignments", (q) =>
    q.select("user_name, full_name")
  );
  (assigns || []).forEach((a) => add(a.user_name, a.full_name));
  const { data: details } = await fromMaybe("user_details", (q) =>
    q.select("username, name")
  );
  (details || []).forEach((u) => add(u.username, u.name));
  return names;
}

function applyOfficialName(person, nameByUser) {
  if (!person) return person;
  const official = nameByUser.get(normKey(person.username)) || nameByUser.get(normKey(person.name));
  if (!official) return person;
  if (looksLikeLoginId(person.name) || normKey(person.name) === normKey(person.username)) {
    person.name = official;
  } else {
    person.name = preferDisplayName(person.name, official);
  }
  return person;
}

function isApprovedLeaveRow(leave) {
  const st = String(leave?.status || "").toLowerCase();
  if (st === "rejected") return false;
  if (st === "approved") return true;
  if (leave?.level_approved === false || leave?.head_approved === false) return false;
  if (leave?.admin_approved === true) return true;
  return isLeaveFullyApproved(leave);
}

async function fetchApprovedLeaveDays(from, to) {
  const onLeave = new Set();
  const addLeaves = (rows) => {
    (rows || []).forEach((l) => {
      if (!isApprovedLeaveRow(l) || !l.from_date || !l.to_date) return;
      const start = l.from_date > from ? l.from_date : from;
      const end = l.to_date < to ? l.to_date : to;
      dateRange(start, end).forEach((d) => {
        if (l.user_name) onLeave.add(`${normKey(l.user_name)}__${d}`);
        if (l.name) onLeave.add(`${normKey(l.name)}__${d}`);
      });
    });
  };
  const { data: siteLeaves } = await fromMaybe("site_leaves", (q) =>
    q.select("user_name, name, from_date, to_date, status, level_approved, head_approved")
      .lte("from_date", to)
      .gte("to_date", from)
  );
  addLeaves(siteLeaves);
  const { data: officeLeaves } = await fromMaybe("leaves", (q) =>
    q.select("user_name, name, from_date, to_date, status, admin_approved, proxy_approved, proxy_user_name, level_approved, head_approved, level_approver_user_name, head_approver_user_name")
      .lte("from_date", to)
      .gte("to_date", from)
  );
  addLeaves(officeLeaves);
  return onLeave;
}

function engineerDayStatus({ onLeave, clockIn, clockOut, lateMins, att }) {
  if (onLeave) return "On Leave";
  if (!clockIn || !clockOut) return "Pend";
  if (lateMins > 0 || isLateAttendance(att)) return "Late";
  return "On Time";
}

function engineerReportMark(onLeave, done) {
  if (onLeave) return "On Leave";
  return done ? "Done" : "Pend";
}

// Percentages for one employee's Employee Report rows, over the days that are not approved leave.
function engineerSheetPercents(rows) {
  const days = (rows || []).filter((r) => !r.onLeave);
  const n = days.length;
  const morningDone = days.filter((r) => r.morning === "Done").length;
  const eveningDone = days.filter((r) => r.evening === "Done").length;
  return {
    days: n,
    clockIn: summaryPct(days.filter((r) => r.clockIn).length, n),
    clockOut: summaryPct(days.filter((r) => r.clockOut).length, n),
    morning: summaryPct(morningDone, n),
    evening: summaryPct(eveningDone, n),
    dpr: summaryPct(morningDone + eveningDone, n * 2),
  };
}

function engineerSheetPercentText(rows) {
  const p = engineerSheetPercents(rows);
  const fmt = (v) => (v == null ? "\u2014" : `${v}%`);
  return `Clock-In ${fmt(p.clockIn)} \u00b7 Clock-Out ${fmt(p.clockOut)} \u00b7 Morning DPR ${fmt(p.morning)} \u00b7 Evening DPR ${fmt(p.evening)} \u00b7 DPR overall ${fmt(p.dpr)} (${p.days} day${p.days !== 1 ? "s" : ""})`;
}

function isOnLeaveValue(value) {
  return String(value || "").trim().toLowerCase() === "on leave";
}

function clockDisplay(value) {
  if (isOnLeaveValue(value)) return "On Leave";
  return pendText(fmtTimeIST24(value));
}

async function fetchEngineerExcelReport(sites, from, to, employeeKey = "all", additionalEmployees = []) {
  if (!from || !to) return [];
  const dates = dateRange(from, to);
  if (!dates.length) return [];

  const [engineers, nameByUser, leaveDays] = await Promise.all([
    resolveAllSiteEngineers(sites),
    resolveNameByUsername(),
    fetchApprovedLeaveDays(from, to),
  ]);
  const byUser = new Map();
  const byName = new Map();
  [...engineers, ...(additionalEmployees || [])].forEach((e) => {
    applyOfficialName(e, nameByUser);
    byUser.set(normKey(e.username), e);
    byName.set(normKey(e.name), e);
  });

  let attendance;
  try {
    attendance = await fetchPagedRows(
      "attendance",
      "user_name, date, clock_in, clock_out, clock_in_location, clock_out_location, status, clock_in_status",
      (q) => q.gte("date", from).lte("date", to)
    );
  } catch (e) {
    if (!/clock_in_location|clock_out_location/i.test(String(e.message || ""))) throw e;
    attendance = await fetchPagedRows(
      "attendance",
      "user_name, date, clock_in, clock_out, status, clock_in_status",
      (q) => q.gte("date", from).lte("date", to)
    );
  }
  const dprs = await fetchPagedRows(
    "dpr_reports",
    "engineer, date, report_type",
    (q) => q.gte("date", from).lte("date", to)
  );

  attendance.forEach((r) => {
    const key = normKey(r.user_name);
    if (!key) return;
    if (byUser.has(key)) {
      applyOfficialName(byUser.get(key), nameByUser);
      return;
    }
    const name = nameByUser.get(key) || r.user_name;
    const eng = applyOfficialName({ username: r.user_name, name }, nameByUser);
    byUser.set(key, eng);
    byName.set(normKey(eng.name), eng);
  });
  dprs.forEach((r) => {
    const name = String(r.engineer || "").trim();
    if (!name || byName.has(normKey(name))) return;
    const key = normKey(name);
    if (byUser.has(key)) {
      applyOfficialName(byUser.get(key), nameByUser);
      return;
    }
    const eng = applyOfficialName({ username: name, name }, nameByUser);
    byName.set(normKey(eng.name), eng);
    byUser.set(normKey(eng.username), eng);
  });

  const attByUserDate = new Map();
  attendance.forEach((r) => {
    attByUserDate.set(`${normKey(r.user_name)}__${r.date}`, r);
  });

  const dprByNameDate = new Map();
  dprs.forEach((r) => {
    const key = `${normKey(r.engineer)}__${r.date}`;
    if (!dprByNameDate.has(key)) dprByNameDate.set(key, { morning: false, evening: false });
    const bucket = dprByNameDate.get(key);
    const type = String(r.report_type || "").toLowerCase();
    if (type === "morning") bucket.morning = true;
    if (type === "evening") bucket.evening = true;
  });

  let list = [...byUser.values()].sort((a, b) => a.name.localeCompare(b.name));
  if (employeeKey && employeeKey !== "all") {
    list = list.filter((eng) => employeeMatches(eng, employeeKey));
  }
  const sheets = list.map((eng) => {
    const rows = dates.map((date) => {
      const att = attByUserDate.get(`${normKey(eng.username)}__${date}`)
        || attByUserDate.get(`${normKey(eng.name)}__${date}`);
      const dpr = dprByNameDate.get(`${normKey(eng.name)}__${date}`)
        || dprByNameDate.get(`${normKey(eng.username)}__${date}`)
        || { morning: false, evening: false };
      const clockIn = att?.clock_in || "";
      const clockOut = att?.clock_out || "";
      const lateMins = lateMinutesFromClockIn(clockIn);
      const onLeave = leaveDays.has(`${normKey(eng.username)}__${date}`)
        || leaveDays.has(`${normKey(eng.name)}__${date}`);
      const hasIncompleteAttendance = !clockIn || !clockOut;
      return {
        date,
        name: eng.name,
        clockIn: clockIn || (onLeave ? "On Leave" : ""),
        clockInLocation: att?.clock_in_location || (!clockIn && onLeave ? "On Leave" : ""),
        clockOut: clockOut || (onLeave ? "On Leave" : ""),
        clockOutLocation: att?.clock_out_location || (!clockOut && onLeave ? "On Leave" : ""),
        status: onLeave && hasIncompleteAttendance
          ? "On Leave"
          : engineerDayStatus({ onLeave: false, clockIn, clockOut, lateMins, att }),
        lateMinutes: clockIn ? lateMins : onLeave ? "On Leave" : 0,
        morning: engineerReportMark(onLeave && !dpr.morning, dpr.morning),
        evening: engineerReportMark(onLeave && !dpr.evening, dpr.evening),
        onLeave,
      };
    });
    return { name: eng.name, username: eng.username, rows };
  });
  // Return attendance data immediately \u2014 city names resolve in the UI after.
  return sheets;
}

// \u2500\u2500\u2500 Employee summary: one row per employee, counts/totals for the period \u2500\u2500\u2500
// Shift rules mirror Clockinout.jsx (SHIFT_START 09:00, SHIFT_END 19:00, IST).
const SUMMARY_SHIFT_START_MIN = 9 * 60;
const SUMMARY_SHIFT_END_MIN = 19 * 60;

function istMinutesOfDay(ts) {
  const parts = new Date(ts).toLocaleTimeString("en-GB", {
    timeZone: "Asia/Kolkata",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).split(":");
  return Number(parts[0]) * 60 + Number(parts[1]);
}

// Prefer the status the site app stored; fall back to the clock time for older rows.
function summaryClockInCategory(att) {
  const stored = String(att?.clock_in_status || "").toLowerCase();
  if (stored === "ontime" || stored === "early" || stored === "late") return stored;
  const diff = istMinutesOfDay(att.clock_in) - SUMMARY_SHIFT_START_MIN;
  if (diff < 0) return "early";
  if (diff === 0) return "ontime";
  return "late";
}

function summaryClockOutCategory(att) {
  const stored = String(att?.clock_out_status || "").toLowerCase();
  if (stored === "ontime" || stored === "early" || stored === "overtime") return stored;
  const diff = istMinutesOfDay(att.clock_out) - SUMMARY_SHIFT_END_MIN;
  if (diff > 0) return "overtime";
  if (diff === 0) return "ontime";
  return "early";
}

// Percent of `whole`, or null when there is nothing to measure against (e.g. all days on leave).
function summaryPct(part, whole) {
  return whole > 0 ? Math.round((part / whole) * 100) : null;
}

/** Usernames and names of co-ordinators. Their DPR and WPR cells show N/A. */
async function resolveCoordinatorKeys() {
  const keys = new Set();
  const { data: users } = await fromMaybe("users", (q) =>
    q.select("username, full_name, role, designation, department")
  );
  (users || []).forEach((u) => {
    const blob = `${u.role || ""} ${u.designation || ""} ${u.department || ""}`;
    if (!/co-?ordinator/i.test(blob)) return;
    if (u.username) keys.add(normKey(u.username));
    if (u.full_name) keys.add(normKey(u.full_name));
  });
  return keys;
}

/**
 * WPR engineer_name is typed by the engineer, so it is not always the directory name.
 * Match on login, full name, or a close name (one contains the other, both 4+ chars).
 */
function wprMatchesEmployee(engineerName, person) {
  const n = normKey(engineerName);
  if (!n) return false;
  const nSquash = n.replace(/[^a-z0-9]/g, "");
  const nTokens = n.split(/[^a-z0-9]+/).filter(Boolean);
  return [person?.username, person?.name].some((raw) => {
    const a = normKey(raw);
    if (!a) return false;
    if (n === a) return true;
    // "roshan.patel" and "Roshan Patel" are the same person.
    if (a.replace(/[^a-z0-9]/g, "") === nSquash) return true;
    if (a.length >= 4 && n.length >= 4 && (n.includes(a) || a.includes(n))) return true;
    const aTokens = a.split(/[^a-z0-9]+/).filter(Boolean);
    return nTokens.length >= 2 && aTokens.length >= 2
      && nTokens[0] === aTokens[0]
      && nTokens[nTokens.length - 1] === aTokens[aTokens.length - 1];
  });
}

/** Adds WPR count, WPR % and the co-ordinator flag. WPR is weekly, so WPR % = WPRs \u00f7 weeks in the duration. */
function withWprAndRole(rows, { dayCount, wprRows, coordKeys }) {
  const weeks = Math.max(1, Math.ceil(dayCount / 7));
  return rows.map((r) => {
    const count = wprRows.filter((w) => wprMatchesEmployee(w.engineer_name, r)).length;
    return {
      ...r,
      coordinator: coordKeys.has(normKey(r.username)) || coordKeys.has(normKey(r.name)),
      wprCount: count,
      wprPct: Math.min(100, Math.round((count / weeks) * 100)),
    };
  });
}

async function fetchEmployeeAttendanceSummary(sites, from, to) {
  const dates = dateRange(from, to);
  if (!dates.length) return { dayCount: 0, rows: [] };

  const [engineers, nameByUser, leaveDays] = await Promise.all([
    resolveAllSiteEngineers(sites),
    resolveNameByUsername(),
    fetchApprovedLeaveDays(from, to),
  ]);

  const byUser = new Map();
  engineers.forEach((e) => {
    applyOfficialName(e, nameByUser);
    byUser.set(normKey(e.username), e);
  });

  const baseCols = "user_name, date, clock_in, clock_out, clock_in_status";
  const applyRange = (q) => q.gte("date", from).lte("date", to);
  let attendance;
  try {
    attendance = await fetchPagedRows("attendance", `${baseCols}, clock_out_status`, applyRange);
  } catch (e) {
    if (!/clock_out_status/i.test(String(e.message || ""))) throw e;
    attendance = await fetchPagedRows("attendance", baseCols, applyRange);
  }
  const dprs = await fetchPagedRows("dpr_reports", "engineer, date, report_type", applyRange);
  const dprByNameDate = new Map();
  dprs.forEach((r) => {
    const key = `${normKey(r.engineer)}__${r.date}`;
    if (!dprByNameDate.has(key)) dprByNameDate.set(key, { morning: false, evening: false });
    const bucket = dprByNameDate.get(key);
    const type = String(r.report_type || "").toLowerCase();
    if (type === "morning") bucket.morning = true;
    if (type === "evening") bucket.evening = true;
  });

  // People who clocked in but are not in the engineer list still get a row (same as Employee Report).
  attendance.forEach((r) => {
    const key = normKey(r.user_name);
    if (!key || byUser.has(key)) return;
    const name = nameByUser.get(key) || r.user_name;
    byUser.set(key, applyOfficialName({ username: r.user_name, name }, nameByUser));
  });

  const attByUserDate = new Map();
  attendance.forEach((r) => {
    attByUserDate.set(`${normKey(r.user_name)}__${r.date}`, r);
  });

  const rows = [...byUser.values()]
    .map((eng) => {
      const s = {
        name: eng.name,
        username: eng.username,
        onTimeIn: 0,
        lateIn: 0,
        earlyIn: 0,
        pendingIn: 0,
        pendingOut: 0,
        onTimeOut: 0,
        overtimeOut: 0,
        earlyOut: 0,
        morningReport: 0,
        eveningDpr: 0,
        leaveDays: 0,
      };
      dates.forEach((date) => {
        const att = attByUserDate.get(`${normKey(eng.username)}__${date}`)
          || attByUserDate.get(`${normKey(eng.name)}__${date}`);
        const approvedLeave = leaveDays.has(`${normKey(eng.username)}__${date}`)
          || leaveDays.has(`${normKey(eng.name)}__${date}`);
        if (approvedLeave) {
          s.leaveDays += 1;
          return;
        }

        const dpr = dprByNameDate.get(`${normKey(eng.name)}__${date}`)
          || dprByNameDate.get(`${normKey(eng.username)}__${date}`);
        if (dpr?.morning) s.morningReport += 1;
        if (dpr?.evening) s.eveningDpr += 1;

        if (!att?.clock_in) {
          s.pendingIn += 1;
          return;
        }
        const inCat = summaryClockInCategory(att);
        if (inCat === "ontime") s.onTimeIn += 1;
        else if (inCat === "late") s.lateIn += 1;
        else s.earlyIn += 1;

        if (!att.clock_out) {
          s.pendingOut += 1;
          return;
        }
        const outCat = summaryClockOutCategory(att);
        if (outCat === "overtime") s.overtimeOut += 1;
        else if (outCat === "ontime") s.onTimeOut += 1;
        else s.earlyOut += 1;
      });
      // Percentages are over non-leave days, so approved leave does not count against the employee.
      s.eligibleDays = dates.length - s.leaveDays;
      s.attendancePct = summaryPct(s.onTimeIn + s.lateIn + s.earlyIn, s.eligibleDays);
      s.morningPct = summaryPct(s.morningReport, s.eligibleDays);
      s.eveningPct = summaryPct(s.eveningDpr, s.eligibleDays);
      s.dprPct = summaryPct(s.morningReport + s.eveningDpr, s.eligibleDays * 2);
      return s;
    })
    .sort((a, b) => a.name.localeCompare(b.name));

  return { dayCount: dates.length, rows };
}

const EMP_SUMMARY_TONE = {
  good: { ui: "#16a34a", excel: "FF16A34A" },
  bad: { ui: "#dc2626", excel: "FFDC2626" },
};

const EMP_SUMMARY_COLUMNS = [
  { key: "name", label: "Employee Name", align: "left" },
  { key: "earlyIn", label: "Early Clock In (count)" },
  { key: "onTimeIn", label: "On Time Clock In (count)", tone: "good" },
  { key: "lateIn", label: "Late Clock In (count)" },
  { key: "pendingIn", label: "Pending Clock In (count)", tone: "bad" },
  { key: "overtimeOut", label: "Overtime Clock Out (count)" },
  { key: "onTimeOut", label: "On Time Clock Out (count)", tone: "good" },
  { key: "earlyOut", label: "Early Clock Out (count)" },
  { key: "pendingOut", label: "Pending Clock Out (count)", tone: "bad" },
  { key: "morningReport", label: "Morning Report (count)", coordNa: true },
  { key: "eveningDpr", label: "Evening DPR (count)", coordNa: true },
  { key: "wprCount", label: "WPR (count)", coordNa: true },
  { key: "wprPct", label: "WPR %", pct: true, coordNa: true },
];

function employeeSummaryCellText(row, col) {
  if (col.coordNa && row.coordinator) return "N/A";
  if (col.pct) return row[col.key] == null ? "\u2014" : `${row[col.key]}%`;
  return row[col.key];
}

function downloadEmployeeSummaryExcel(result) {
  const cols = EMP_SUMMARY_COLUMNS;
  
  const { from, to, dayCount, rows } = result;
  const thin = { style: "thin", color: { rgb: "FFB0B7C3" } };
  const border = { top: thin, bottom: thin, left: thin, right: thin };
  const titleStyle = {
    font: { bold: true, sz: 14, name: "Calibri", color: { rgb: "FF1A3A5C" } },
    fill: { patternType: "solid", fgColor: { rgb: "FFBDD7EE" } },
    alignment: { horizontal: "center", vertical: "center" },
    border,
  };
  const headStyle = {
    font: { bold: true, sz: 11, name: "Calibri", color: { rgb: "FFFFFFFF" } },
    fill: { patternType: "solid", fgColor: { rgb: "FF1F4E79" } },
    alignment: { horizontal: "center", vertical: "center", wrapText: true },
    border,
  };
  const bodyStyle = (align) => ({
    font: { sz: 10, name: "Calibri", color: { rgb: "FF1A2E42" } },
    alignment: { horizontal: align, vertical: "center" },
    border,
  });

  const aoa = [
    ["EMPLOYEE ATTENDANCE SUMMARY"],
    [`Duration: ${fmtDMonYYYY(from)} to ${fmtDMonYYYY(to)} (${dayCount} day${dayCount !== 1 ? "s" : ""})`],
    cols.map((c) => c.label),
    ...rows.map((r) => cols.map((c) => employeeSummaryCellText(r, c))),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastCol = cols.length - 1;
  ws["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
  ];

  for (let c = 0; c <= lastCol; c++) {
    const t = XLSX.utils.encode_cell({ r: 0, c });
    ws[t] = { ...ws[t], s: titleStyle };
    const d = XLSX.utils.encode_cell({ r: 1, c });
    ws[d] = { ...ws[d], s: { ...titleStyle, font: { ...titleStyle.font, sz: 11, bold: false } } };
    const h = XLSX.utils.encode_cell({ r: 2, c });
    ws[h] = { ...ws[h], s: headStyle };
  }
  rows.forEach((_, i) => {
    cols.forEach((col, c) => {
      const addr = XLSX.utils.encode_cell({ r: 3 + i, c });
      if (!ws[addr]) return;
      ws[addr].s = bodyStyle(col.align || "center");
      if (col.tone) {
        ws[addr].s.font = { ...ws[addr].s.font, bold: true, color: { rgb: EMP_SUMMARY_TONE[col.tone].excel } };
      }
    });
  });

  ws["!cols"] = [
    { wch: 28 }, { wch: 14 }, { wch: 14 }, { wch: 14 }, { wch: 16 },
    { wch: 18 }, { wch: 18 }, { wch: 20 }, { wch: 20 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 },
  ];
  ws["!rows"] = [{ hpt: 24 }, { hpt: 20 }, { hpt: 34 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Employee Summary");
  XLSX.writeFile(wb, `EMP_ATT_SUMMARY_${fmtDDMMYYYY(from)} TO ${fmtDDMMYYYY(to)}.xlsx`);
}

export function EmployeeAttendanceSummary({ scopeKeys = null } = {}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [employeeKey, setEmployeeKey] = useState("all");
  const [employees, setEmployees] = useState([]);

  useEffect(() => {
    let live = true;
    Promise.all([resolveAllSiteEngineers(null), resolveNameByUsername()])
      .then(([list, names]) => {
        if (!live) return;
        const normK = (v) => String(v || "").trim().toLowerCase();
        const inScope = (e) => !scopeKeys || scopeKeys.size === 0 || [e.username, e.user_name, e.full_name, e.name].some((v) => scopeKeys.has(normK(v)));
        setEmployees((list || []).map((e) => applyOfficialName({ ...e }, names)).filter(inScope));
      })
      .catch(() => {
        if (live) setEmployees([]);
      });
    return () => { live = false; };
  }, []);

  const employeeOptions = useMemo(() => {
    const byKey = new Map();
    (employees || []).forEach((e) => {
      const key = employeeOptionKey(e);
      if (key) byKey.set(key, e);
    });
    return [...byKey.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [employees]);

  const visibleRows = result ? result.rows.filter((r) => employeeMatches(r, employeeKey)) : [];

  const generate = async () => {
    setBusy(true);
    setErr("");
    try {
      const [data, wprRows, coordKeys] = await Promise.all([
        fetchEmployeeAttendanceSummary(null, from, to),
        fetchWprRowsInRange(from, to),
        resolveCoordinatorKeys(),
      ]);
      setResult({
        ...data,
        rows: withWprAndRole(data.rows, { dayCount: data.dayCount, wprRows, coordKeys }),
        from,
        to,
      });
    } catch (e) {
      setErr(e.message || "Failed to build employee summary.");
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <RangeFilter
        from={from}
        to={to}
        setFrom={setFrom}
        setTo={setTo}
        onGenerate={generate}
        busy={busy}
        extra={(
          <div className="fgroup col2">
            <label className="flabel">Employee</label>
            <select
              className="finput"
              value={employeeKey}
              onChange={(e) => setEmployeeKey(e.target.value)}
            >
              <option value="all">All Employees</option>
              {employeeOptions.map((e) => {
                const key = employeeOptionKey(e);
                return (
                  <option key={key} value={key}>{e.name}</option>
                );
              })}
            </select>
          </div>
        )}
      />
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{err}</div>}

      {result && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
              Duration: {fmtDMonYYYY(result.from)} to {fmtDMonYYYY(result.to)} &#183; {result.dayCount} day{result.dayCount !== 1 ? "s" : ""}
            </div>
            <button
              className="btn btn-out"
              onClick={() => downloadEmployeeSummaryExcel({ ...result, rows: visibleRows })}
              disabled={!visibleRows.length}
              title="All employees on one sheet"
            >
              {Ico.dl} Download Excel (single sheet)
            </button>
          </div>
          <div style={{ fontSize: 12, color: "var(--ink2)", marginBottom: 12 }}>
            Shift 09:00&#8211;19:00 IST. Pending = no clock-in / clock-out record on a day that is not approved leave.
            WPR % = WPR reports &#247; weeks in the duration. N/A = co-ordinator (DPR and WPR not applicable).
          </div>

          {visibleRows.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">No employees found</div>
              <div className="empty-sub">No employee data for the selected dates or employee.</div>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: "#1f4e79", color: "#fff" }}>
                    {EMP_SUMMARY_COLUMNS.map((c) => (
                      <th key={c.key} style={{ padding: "8px 8px", textAlign: c.align || "center" }}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => (
                    <tr key={r.username} style={{ borderBottom: "1px solid var(--line)" }}>
                      {EMP_SUMMARY_COLUMNS.map((c) => (
                        <td key={c.key} style={{
                          padding: "7px 8px",
                          textAlign: c.align || "center",
                          fontWeight: c.key === "name" ? 600 : c.tone ? 700 : undefined,
                          color: c.tone ? EMP_SUMMARY_TONE[c.tone].ui : undefined,
                        }}>
                          {employeeSummaryCellText(r, c)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// EMPLOYEE OVERALL REPORT \u2014 one employee, full date range, overall performance %
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

// Co-ordinators have no DPR/WPR duty, so their score uses the applicable
// attendance and punctuality weights, re-scaled to 100%.
const OVERALL_WEIGHTS = { attendance: 20, punctuality: 20, dpr: 30, wpr: 30 };

async function resolveAllOverallReportEmployees() {
  const [{ data: users, error }, siteEngineers, nameByUser] = await Promise.all([
    fromMaybe("users", (q) =>
      q.select("username, full_name, role, is_active")
    ),
    resolveAllSiteEngineers(null),
    resolveNameByUsername(),
  ]);
  if (error) throw error;

  const byUsername = new Map();
  const add = (person) => {
    const username = String(person?.username || "").trim();
    const key = normKey(username);
    if (!key) return;
    const name = String(person?.name || person?.full_name || username).trim();
    const existing = byUsername.get(key);
    byUsername.set(key, {
      username,
      name: existing ? preferDisplayName(existing.name, name) : name,
    });
  };

  (users || []).forEach((user) => {
    const role = normKey(user.role);
    if (role.includes("client") || role.includes("admin")) return;
    add({ username: user.username, name: user.full_name });
  });
  siteEngineers.forEach(add);

  return [...byUsername.values()]
    .map((person) => applyOfficialName(person, nameByUser))
    .sort((a, b) => a.name.localeCompare(b.name));
}

function overallGrade(score) {
  if (score == null) return "No data";
  if (score >= 90) return "Excellent";
  if (score >= 75) return "Good";
  if (score >= 60) return "Average";
  return "Needs improvement";
}

function overallColor(score) {
  if (score == null) return "var(--ink2)";
  if (score >= 75) return "#16a34a";
  if (score >= 60) return "#d97706";
  return "#dc2626";
}

/**
 * WPR rows in the range. report_date is text (e.g. "14 September 2026"), so the range
 * is applied here in the browser, the same way the WPR report does it.
 */
async function fetchWprRowsInRange(from, to) {
  const [rows, activeSites] = await Promise.all([
    fetchPagedRows(
      "wpr_reports",
      "engineer_name, report_number, report_date, site_name, presentation_url",
      (q) => q
    ),
    collectAllSiteNames(),
  ]);
  const activeSiteKeys = new Set(activeSites.map(normKey));
  return rows
    .map((r) => ({ ...r, iso: reportDateToISO(r.report_date) }))
    .filter((r) =>
      activeSiteKeys.has(normKey(r.site_name)) &&
      r.iso &&
      (!from || r.iso >= from) &&
      (!to || r.iso <= to)
    );
}

function buildEmployeeOverall({ days, wprRows, dayCount, isCoordinator }) {
  const working = days.filter((d) => !d.onLeave);
  const eligibleDays = working.length;
  const clockedIn = working.filter((d) => d.clockIn).length;
  const onTime = working.filter((d) => d.status === "On Time").length;
  const late = working.filter((d) => d.status === "Late").length;
  const incomplete = working.filter((d) => d.status === "Pend").length;
  const morningDone = working.filter((d) => d.morning === "Done").length;
  const eveningDone = working.filter((d) => d.evening === "Done").length;
  const leaveDays = days.length - eligibleDays;
  const weeks = Math.max(1, Math.ceil(dayCount / 7));
  const wprCount = wprRows.length;

  const breakdown = [
    {
      key: "attendance",
      label: "Attendance",
      detail: `${clockedIn} of ${eligibleDays} working day${eligibleDays !== 1 ? "s" : ""} clocked in`,
      score: summaryPct(clockedIn, eligibleDays),
    },
    {
      key: "punctuality",
      label: "Punctuality",
      detail: `${onTime} on time of ${clockedIn} clock-in${clockedIn !== 1 ? "s" : ""} (${late} late)`,
      score: summaryPct(onTime, clockedIn),
    },
    {
      key: "dpr",
      label: "DPR submission",
      detail: `${morningDone} morning + ${eveningDone} evening of ${eligibleDays * 2} expected`,
      score: isCoordinator ? null : summaryPct(morningDone + eveningDone, eligibleDays * 2),
    },
    {
      key: "wpr",
      label: "WPR submission",
      detail: `${wprCount} WPR in ${weeks} week${weeks !== 1 ? "s" : ""}`,
      score: isCoordinator ? null : Math.min(100, Math.round((wprCount / weeks) * 100)),
    },
  ].map((b) => ({ ...b, weight: OVERALL_WEIGHTS[b.key] }));

  const applicable = breakdown.filter((b) => b.score != null);
  const weightSum = applicable.reduce((sum, b) => sum + b.weight, 0);
  const withEffective = breakdown.map((b) => ({
    ...b,
    effectiveWeight: b.score == null || !weightSum ? null : Math.round((b.weight / weightSum) * 100),
  }));
  const overall = weightSum
    ? Math.round(applicable.reduce((sum, b) => sum + b.score * b.weight, 0) / weightSum)
    : null;

  return {
    eligibleDays,
    clockedIn,
    onTime,
    late,
    incomplete,
    leaveDays,
    morningDone,
    eveningDone,
    wprCount,
    weeks,
    breakdown: withEffective,
    overall,
    grade: overallGrade(overall),
  };
}

function downloadEmployeeOverallExcel(results) {
  const wb = XLSX.utils.book_new();
  const resultList = Array.isArray(results) ? results : [results];
  const usedSheetNames = new Set();
  const colors = {
    navy: "FF1F4E79",
    ink: "FF1A2E42",
    muted: "FF64748B",
    line: "FFDFE5EC",
    lightBlue: "FFEAF2F8",
    lightBlueAlt: "FFF4F8FC",
    green: "FF16A34A",
    lightGreen: "FFE8F5E9",
    amber: "FFD97706",
    lightAmber: "FFFFF4E5",
    red: "FFDC2626",
    lightRed: "FFFDECEC",
    purple: "FF7C3AED",
    lightPurple: "FFF3E8FF",
  };
  const thinBorder = { style: "thin", color: { rgb: colors.line } };
  const border = { top: thinBorder, bottom: thinBorder, left: thinBorder, right: thinBorder };
  const solidFill = (rgb) => ({ patternType: "solid", fgColor: { rgb } });
  const setCellStyle = (worksheet, row, column, style) => {
    const address = XLSX.utils.encode_cell({ r: row, c: column });
    const cell = worksheet[address] || { t: "s", v: "" };
    worksheet[address] = {
      ...cell,
      s: {
        ...(cell.s || {}),
        ...style,
        ...(style.font ? { font: { ...(cell.s?.font || {}), ...style.font } } : {}),
      },
    };
  };
  const styleRange = (worksheet, row, startColumn, endColumn, style) => {
    for (let column = startColumn; column <= endColumn; column++) {
      setCellStyle(worksheet, row, column, style);
    }
  };
  const titleStyle = {
    font: { name: "Calibri", sz: 15, bold: true, color: { rgb: "FFFFFFFF" } },
    fill: solidFill(colors.navy),
    alignment: { horizontal: "left", vertical: "center" },
    border,
  };
  const metaStyle = {
    font: { name: "Calibri", sz: 10, color: { rgb: colors.ink } },
    fill: solidFill(colors.lightBlue),
    alignment: { horizontal: "left", vertical: "center" },
    border,
  };
  const sectionStyle = {
    font: { name: "Calibri", sz: 11, bold: true, color: { rgb: "FFFFFFFF" } },
    fill: solidFill(colors.navy),
    alignment: { horizontal: "left", vertical: "center", wrapText: true },
    border,
  };
  const bodyStyle = (row, horizontal = "left") => ({
    font: { name: "Calibri", sz: 10, color: { rgb: colors.ink } },
    fill: solidFill(row % 2 === 0 ? "FFFFFFFF" : colors.lightBlueAlt),
    alignment: { horizontal, vertical: "center", wrapText: true },
    border,
  });
  const styleTitleAndMeta = (worksheet, lastColumn) => {
    worksheet["!merges"] = [
      { s: { r: 0, c: 0 }, e: { r: 0, c: lastColumn } },
      { s: { r: 1, c: 0 }, e: { r: 1, c: lastColumn } },
      { s: { r: 2, c: 0 }, e: { r: 2, c: lastColumn } },
    ];
    styleRange(worksheet, 0, 0, lastColumn, titleStyle);
    styleRange(worksheet, 1, 0, lastColumn, metaStyle);
    styleRange(worksheet, 2, 0, lastColumn, metaStyle);
    worksheet["!rows"] = [{ hpt: 30 }, { hpt: 21 }, { hpt: 21 }];
  };
  const scoreColor = (score) => score == null
    ? colors.muted
    : `FF${overallColor(score).slice(1).toUpperCase()}`;
  const styleStatusCell = (worksheet, row, column, status, onLeave = false) => {
    const normalized = String(status || "").toLowerCase();
    let color;
    let fill;
    if (onLeave || normalized === "on leave") {
      color = colors.purple;
      fill = colors.lightPurple;
    } else if (normalized === "done" || normalized === "on time") {
      color = colors.green;
      fill = colors.lightGreen;
    } else if (normalized === "pend") {
      color = colors.red;
      fill = colors.lightRed;
    } else if (normalized === "late") {
      color = colors.amber;
      fill = colors.lightAmber;
    }
    if (color) {
      setCellStyle(worksheet, row, column, {
        font: { bold: true, color: { rgb: color } },
        fill: solidFill(fill),
      });
    }
  };

  resultList.forEach((result) => {
  const summary = [
    ["EMPLOYEE OVERALL PERFORMANCE REPORT", "", "", ""],
    [`Employee: ${result.name}${result.username ? ` (${result.username})` : ""}`, "", "", ""],
    [`Duration: ${fmtDMonYYYY(result.from)} to ${fmtDMonYYYY(result.to)} (${result.dayCount} day${result.dayCount !== 1 ? "s" : ""})`, "", "", ""],
    [],
    ["Overall performance", result.overall == null ? "\u2014" : `${result.overall}%`, result.grade, ""],
    [],
    ["Metric", "Detail", "Score", "Weight"],
    ...result.breakdown.map((b) => [
      b.label,
      b.detail,
      b.score == null ? "N/A" : `${b.score}%`,
      b.effectiveWeight == null ? "\u2014" : `${b.effectiveWeight}%`,
    ]),
  ];
  const wsSummary = XLSX.utils.aoa_to_sheet(summary);
  styleTitleAndMeta(wsSummary, 3);
  wsSummary["!merges"].push({ s: { r: 4, c: 2 }, e: { r: 4, c: 3 } });
  styleRange(wsSummary, 4, 0, 3, {
    font: { name: "Calibri", sz: 11, bold: true, color: { rgb: colors.ink } },
    fill: solidFill(colors.lightBlue),
    alignment: { vertical: "center", wrapText: true },
    border,
  });
  setCellStyle(wsSummary, 4, 1, {
    font: { name: "Calibri", sz: 18, bold: true, color: { rgb: scoreColor(result.overall) } },
    alignment: { horizontal: "center", vertical: "center" },
  });
  setCellStyle(wsSummary, 4, 2, {
    font: { name: "Calibri", sz: 12, bold: true, color: { rgb: scoreColor(result.overall) } },
    alignment: { horizontal: "center", vertical: "center" },
  });
  styleRange(wsSummary, 6, 0, 3, sectionStyle);
  setCellStyle(wsSummary, 6, 2, { alignment: { horizontal: "center", vertical: "center", wrapText: true } });
  setCellStyle(wsSummary, 6, 3, { alignment: { horizontal: "center", vertical: "center", wrapText: true } });
  result.breakdown.forEach((metric, index) => {
    const row = 7 + index;
    for (let column = 0; column < 4; column++) {
      setCellStyle(wsSummary, row, column, bodyStyle(row, column < 2 ? "left" : "center"));
    }
    setCellStyle(wsSummary, row, 0, { font: { bold: true } });
    setCellStyle(wsSummary, row, 2, { font: { bold: true, color: { rgb: scoreColor(metric.score) } } });
  });
  wsSummary["!rows"][4] = { hpt: 38 };
  wsSummary["!rows"][6] = { hpt: 25 };
  wsSummary["!cols"] = [{ wch: 28 }, { wch: 52 }, { wch: 16 }, { wch: 16 }];

  const dayStats = `On time ${result.onTime}  |  Late ${result.late}  |  Incomplete ${result.incomplete}  |  Leave ${result.leaveDays} day${result.leaveDays !== 1 ? "s" : ""}  |  Morning DPR ${result.morningDone}  |  Evening DPR ${result.eveningDone}`;
  const daily = [
    ["DAY-WISE ATTENDANCE AND REPORTS", "", "", "", "", "", ""],
    [`Employee: ${result.name}${result.username ? ` (${result.username})` : ""}`, "", "", "", "", "", ""],
    [`Duration: ${fmtDMonYYYY(result.from)} to ${fmtDMonYYYY(result.to)} (${result.dayCount} day${result.dayCount !== 1 ? "s" : ""})`, "", "", "", "", "", ""],
    [dayStats, "", "", "", "", "", ""],
    [],
    ["Date", "Day", "Clock In", "Clock Out", "Status", "Morning DPR", "Evening DPR"],
    ...result.days.map((d) => [
      fmtDMonYYYY(d.date),
      new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" }),
      clockDisplay(d.clockIn),
      clockDisplay(d.clockOut),
      d.status,
      result.isCoordinator && !d.onLeave ? "N/A" : d.morning,
      result.isCoordinator && !d.onLeave ? "N/A" : d.evening,
    ]),
  ];
  const wsDaily = XLSX.utils.aoa_to_sheet(daily);
  styleTitleAndMeta(wsDaily, 6);
  wsDaily["!merges"].push({ s: { r: 3, c: 0 }, e: { r: 3, c: 6 } });
  styleRange(wsDaily, 3, 0, 6, {
    font: { name: "Calibri", sz: 10, bold: true, color: { rgb: colors.ink } },
    fill: solidFill(colors.lightBlue),
    alignment: { vertical: "center", wrapText: true },
    border,
  });
  styleRange(wsDaily, 5, 0, 6, sectionStyle);
  for (let column = 2; column < 7; column++) {
    setCellStyle(wsDaily, 5, column, {
      alignment: { horizontal: "center", vertical: "center", wrapText: true },
    });
  }
  wsDaily["!rows"][3] = { hpt: 24 };
  wsDaily["!rows"][5] = { hpt: 27 };
  result.days.forEach((day, index) => {
    const row = 6 + index;
    for (let column = 0; column < 7; column++) {
      setCellStyle(wsDaily, row, column, bodyStyle(row, column < 2 ? "left" : "center"));
    }
    styleStatusCell(wsDaily, row, 4, day.status, day.onLeave);
    styleStatusCell(wsDaily, row, 5, result.isCoordinator && !day.onLeave ? "N/A" : day.morning, day.onLeave);
    styleStatusCell(wsDaily, row, 6, result.isCoordinator && !day.onLeave ? "N/A" : day.evening, day.onLeave);
    wsDaily["!rows"][row] = { hpt: 21 };
  });
  wsDaily["!cols"] = [{ wch: 14 }, { wch: 8 }, { wch: 12 }, { wch: 12 }, { wch: 14 }, { wch: 14 }, { wch: 14 }];

  const wpr = [
    ["WPR SUBMISSIONS", "", "", ""],
    [`Employee: ${result.name}${result.username ? ` (${result.username})` : ""}`, "", "", ""],
    [`Duration: ${fmtDMonYYYY(result.from)} to ${fmtDMonYYYY(result.to)}`, "", "", ""],
    ...(result.isCoordinator || result.wprRows.length === 0 ? [] : [["Report Date", "WPR No.", "Site", "Link"]]),
    ...(result.isCoordinator
      ? [["WPR is not applicable for co-ordinators.", "", "", ""]]
      : result.wprRows.length === 0
        ? [["No WPR submitted for this employee in the selected dates.", "", "", ""]]
        : result.wprRows.map((r) => [fmtDMonYYYY(r.iso), r.report_number || "\u2014", r.site_name || "\u2014", r.presentation_url ? "Open" : "\u2014"])),
  ];
  const wsWpr = XLSX.utils.aoa_to_sheet(wpr);
  styleTitleAndMeta(wsWpr, 3);
  if (result.isCoordinator || result.wprRows.length === 0) {
    wsWpr["!merges"].push({ s: { r: 3, c: 0 }, e: { r: 3, c: 3 } });
    styleRange(wsWpr, 3, 0, 3, {
      font: { name: "Calibri", sz: 10, color: { rgb: colors.muted } },
      fill: solidFill(colors.lightBlueAlt),
      alignment: { vertical: "center", wrapText: true },
      border,
    });
    wsWpr["!rows"][3] = { hpt: 24 };
  } else {
    styleRange(wsWpr, 3, 0, 3, sectionStyle);
    setCellStyle(wsWpr, 3, 3, { alignment: { horizontal: "center", vertical: "center", wrapText: true } });
    result.wprRows.forEach((report, index) => {
      const row = 4 + index;
      for (let column = 0; column < 4; column++) {
        setCellStyle(wsWpr, row, column, bodyStyle(row, column === 3 ? "center" : "left"));
      }
      if (report.presentation_url) {
        const address = XLSX.utils.encode_cell({ r: row, c: 3 });
        wsWpr[address].l = { Target: report.presentation_url, Tooltip: "Open WPR" };
        setCellStyle(wsWpr, row, 3, {
          font: { bold: true, color: { rgb: "FF0563C1" }, underline: true },
        });
      }
    });
  }
  wsWpr["!cols"] = [{ wch: 14 }, { wch: 14 }, { wch: 28 }, { wch: 60 }];
  const appendRows = (target, source, startRow) => {
    const sourceRange = XLSX.utils.decode_range(source["!ref"] || "A1");
    const targetRange = XLSX.utils.decode_range(target["!ref"] || "A1");
    for (let row = sourceRange.s.r; row <= sourceRange.e.r; row++) {
      for (let column = sourceRange.s.c; column <= sourceRange.e.c; column++) {
        const sourceCell = source[XLSX.utils.encode_cell({ r: row, c: column })];
        if (sourceCell) {
          target[XLSX.utils.encode_cell({ r: startRow + row, c: column })] = { ...sourceCell };
        }
      }
      if (source["!rows"]?.[row]) {
        target["!rows"][startRow + row] = { ...source["!rows"][row] };
      }
    }
    (source["!merges"] || []).forEach((merge) => {
      target["!merges"].push({
        s: { r: merge.s.r + startRow, c: merge.s.c },
        e: { r: merge.e.r + startRow, c: merge.e.c },
      });
    });
    target["!ref"] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: {
        r: Math.max(targetRange.e.r, startRow + sourceRange.e.r),
        c: Math.max(targetRange.e.c, sourceRange.e.c),
      },
    });
  };
  const summaryEnd = XLSX.utils.decode_range(wsSummary["!ref"]).e.r;
  const dailyStart = summaryEnd + 2;
  appendRows(wsSummary, wsDaily, dailyStart);
  const dailyEnd = XLSX.utils.decode_range(wsDaily["!ref"]).e.r;
  appendRows(wsSummary, wsWpr, dailyStart + dailyEnd + 2);
  wsSummary["!cols"] = [{ wch: 28 }, { wch: 24 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }, { wch: 18 }];

  const sheetName = excelSheetName(result.name, usedSheetNames);
  XLSX.utils.book_append_sheet(wb, wsSummary, sheetName);
  });

  const firstResult = resultList[0];
  if (!firstResult) return;
  const fileLabel = resultList.length === 1
    ? String(firstResult.name || "employee").replace(/[^\w-]+/g, "_")
    : "ALL_EMPLOYEES";
  XLSX.writeFile(wb, `EMP_OVERALL_${fileLabel}_${fmtDDMMYYYY(firstResult.from)}_TO_${fmtDDMMYYYY(firstResult.to)}.xlsx`);
}

function EmployeeOverallReport() {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [employeeKey, setEmployeeKey] = useState("");
  const [employees, setEmployees] = useState([]);
  const [results, setResults] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  useEffect(() => {
    let live = true;
    resolveAllOverallReportEmployees()
      .then((list) => {
        if (!live) return;
        setEmployees(list || []);
      })
      .catch((error) => {
        if (live) {
          setEmployees([]);
          setErr(error.message || "Could not load employees.");
        }
      });
    return () => { live = false; };
  }, []);

  const employeeOptions = useMemo(() => {
    const byKey = new Map();
    (employees || []).forEach((e) => {
      const key = employeeOptionKey(e);
      if (key) byKey.set(key, e);
    });
    return [...byKey.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [employees]);

  const generate = async () => {
    if (!employeeKey || !from || !to) return;
    if (from > to) {
      setErr("'From' date must be on or before 'To' date.");
      return;
    }
    setBusy(true);
    setErr("");
    try {
      const [sheets, wprAll, coordKeys] = await Promise.all([
        fetchEngineerExcelReport(null, from, to, employeeKey, employees),
        fetchWprRowsInRange(from, to),
        resolveCoordinatorKeys(),
      ]);
      const selectedSheets = sheets.filter((sheet) => employeeMatches(sheet, employeeKey));
      if (!selectedSheets.length) throw new Error("No data found for the selected employee(s) and dates.");

      const reports = selectedSheets.map((sheet) => {
        const wprRows = wprAll.filter((r) => wprMatchesEmployee(r.engineer_name, sheet));
        const isCoordinator = coordKeys.has(normKey(sheet.username)) || coordKeys.has(normKey(sheet.name));
        const dayCount = sheet.rows.length;
        const reportDays = sheet.rows;
        const metrics = buildEmployeeOverall({ days: reportDays, wprRows, dayCount, isCoordinator });
        return {
          from,
          to,
          name: sheet.name,
          username: sheet.username,
          isCoordinator,
          dayCount,
          wprNamesInRange: [...new Set(wprAll.map((r) => String(r.engineer_name || "").trim()).filter(Boolean))].sort(),
          days: reportDays,
          wprRows: [...wprRows].sort((a, b) => b.iso.localeCompare(a.iso)),
          ...metrics,
        };
      });
      setResults(reports);
    } catch (e) {
      setErr(e.message || "Failed to build the employee report.");
      setResults(null);
    } finally {
      setBusy(false);
    }
  };

  const statusColor = (status) => {
    const normalized = String(status || "").toLowerCase();
    if (normalized === "on time" || normalized === "done") return "#16a34a";
    if (normalized === "late") return "#d97706";
    if (normalized === "pend") return "#dc2626";
    if (normalized === "on leave") return "#7c3aed";
    return undefined;
  };
  const reportStatusColor = (status, onLeave) => {
    if (onLeave) return "#7c3aed";
    if (String(status || "").toLowerCase() === "done") return "#16a34a";
    if (String(status || "").toLowerCase() === "pend") return "#dc2626";
    return undefined;
  };

  const cardStyle = {
    border: "1px solid var(--line)",
    borderRadius: 10,
    padding: 16,
    background: "var(--card)",
  };

  return (
    <div>
      <form
        onSubmit={(e) => { e.preventDefault(); generate(); }}
        className="grid2"
        style={{ marginBottom: 20 }}
      >
        <div className="fgroup">
          <label className="flabel">From Date <span className="req">*</span></label>
          <input
            type="date"
            className="finput"
            value={from}
            max={to || undefined}
            onChange={(e) => setFrom(e.target.value)}
          />
        </div>
        <div className="fgroup">
          <label className="flabel">To Date <span className="req">*</span></label>
          <input
            type="date"
            className="finput"
            value={to}
            min={from || undefined}
            onChange={(e) => setTo(e.target.value)}
          />
        </div>
        <div className="fgroup col2">
          <label className="flabel">Employee <span className="req">*</span></label>
          <select className="finput" value={employeeKey} onChange={(e) => setEmployeeKey(e.target.value)}>
            <option value="">Select employee</option>
            <option value="all">All Employees</option>
            {employeeOptions.map((e) => (
              <option key={employeeOptionKey(e)} value={employeeOptionKey(e)}>{e.name}</option>
            ))}
          </select>
        </div>
        <div className="col2 act-row" style={{ marginTop: 0 }}>
          <button type="submit" className="btn btn-pri" disabled={!employeeKey || !from || !to || busy}>
            {busy ? "Generating\u2026" : "Generate Report"}
          </button>
        </div>
      </form>

      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{err}</div>}

      {!results?.length && !busy && (
        <div className="empty-state">
          <div className="empty-title">No report generated yet</div>
          <div className="empty-sub">Select an employee and a date range, then click Generate Report.</div>
        </div>
      )}

      {results?.length > 0 && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 14, gap: 12, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 16, fontWeight: 700, color: "var(--ink)" }}>
                {results.length === 1 ? results[0].name : `${results.length} employee reports`}
              </div>
              <div style={{ fontSize: 13, color: "var(--ink2)" }}>
                {fmtDMonYYYY(results[0].from)} to {fmtDMonYYYY(results[0].to)}
              </div>
            </div>
            <button type="button" className="btn btn-out" onClick={() => downloadEmployeeOverallExcel(results)}>
              {Ico.dl} Download Excel
            </button>
          </div>

          {results.map((result) => (
          <details
            key={employeeOptionKey(result)}
            open={employeeKey === "all" ? undefined : true}
            style={{ ...cardStyle, marginBottom: 8 }}
          >
            <summary style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, cursor: "pointer", fontWeight: 700 }}>
              <span>{result.name}</span>
              <span style={{ color: overallColor(result.overall) }}>
                {result.overall == null ? "\u2014" : `${result.overall}%`} · {result.grade}
              </span>
            </summary>
            <div style={{ paddingTop: 16 }}>
          <div style={{ marginBottom: 14 }}>
            <div style={{ fontSize: 13, color: "var(--ink2)" }}>
              {fmtDMonYYYY(result.from)} to {fmtDMonYYYY(result.to)} &#183; {result.dayCount} day{result.dayCount !== 1 ? "s" : ""}
              {result.isCoordinator ? " \u00b7 Co-ordinator (DPR and WPR not applicable)" : ""}
            </div>
          </div>
          <div style={{ display: "flex", gap: 14, flexWrap: "wrap", marginBottom: 18 }}>
            <div style={{ ...cardStyle, minWidth: 220, textAlign: "center", display: "flex", flexDirection: "column", justifyContent: "center" }}>
              <div style={{ fontSize: 12, fontWeight: 700, color: "var(--ink2)", textTransform: "uppercase", letterSpacing: "0.04em" }}>
                Overall performance
              </div>
              <div style={{ fontSize: 44, fontWeight: 800, color: overallColor(result.overall), lineHeight: 1.1, marginTop: 6 }}>
                {result.overall == null ? "\u2014" : `${result.overall}%`}
              </div>
              <div style={{ fontSize: 14, fontWeight: 700, color: overallColor(result.overall), marginTop: 4 }}>
                {result.grade}
              </div>
            </div>

            <div style={{ ...cardStyle, flex: 1, minWidth: 320, overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: "#1f4e79", color: "#fff" }}>
                    <th style={{ padding: "8px 8px", textAlign: "left" }}>Metric</th>
                    <th style={{ padding: "8px 8px", textAlign: "left" }}>Detail</th>
                    <th style={{ padding: "8px 8px", textAlign: "center" }}>Score</th>
                    <th style={{ padding: "8px 8px", textAlign: "center" }}>Weight</th>
                  </tr>
                </thead>
                <tbody>
                  {result.breakdown.map((b) => (
                    <tr key={b.key} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "7px 8px", fontWeight: 600 }}>{b.label}</td>
                      <td style={{ padding: "7px 8px", color: "var(--ink2)" }}>{b.detail}</td>
                      <td style={{ padding: "7px 8px", textAlign: "center", fontWeight: 700, color: b.score == null ? "var(--ink2)" : overallColor(b.score) }}>
                        {b.score == null ? "N/A" : `${b.score}%`}
                      </td>
                      <td style={{ padding: "7px 8px", textAlign: "center" }}>
                        {b.effectiveWeight == null ? "\u2014" : `${b.effectiveWeight}%`}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              <div style={{ fontSize: 11.5, color: "var(--ink2)", marginTop: 10, lineHeight: 1.5 }}>
                Overall = weighted average of the applicable metrics (DPR 30%, WPR 30%, Attendance 20%, Punctuality 20%).
                Approved leave days are not counted. WPR % = WPR reports &#247; weeks in the duration.
              </div>
            </div>
          </div>

          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)", marginBottom: 8 }}>
            Day-wise attendance and reports
          </div>
          <div style={{ fontSize: 12, color: "var(--ink2)", marginBottom: 10 }}>
            On time {result.onTime} &#183; Late {result.late} &#183; Incomplete {result.incomplete} &#183; Leave {result.leaveDays} day{result.leaveDays !== 1 ? "s" : ""} &#183; Morning DPR {result.morningDone} &#183; Evening DPR {result.eveningDone}
          </div>
          <div style={{ overflowX: "auto", marginBottom: 22 }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
              <thead>
                <tr style={{ background: "#1f4e79", color: "#fff" }}>
                  <th style={{ padding: "8px 8px", textAlign: "left" }}>Date</th>
                  <th style={{ padding: "8px 8px", textAlign: "left" }}>Day</th>
                  <th style={{ padding: "8px 8px", textAlign: "center" }}>Clock In</th>
                  <th style={{ padding: "8px 8px", textAlign: "center" }}>Clock Out</th>
                  <th style={{ padding: "8px 8px", textAlign: "center" }}>Status</th>
                  <th style={{ padding: "8px 8px", textAlign: "center" }}>Morning DPR</th>
                  <th style={{ padding: "8px 8px", textAlign: "center" }}>Evening DPR</th>
                </tr>
              </thead>
              <tbody>
                {result.days.map((d) => (
                  <tr key={d.date} style={{ borderBottom: "1px solid var(--line)" }}>
                    <td style={{ padding: "7px 8px" }}>{fmtDMonYYYY(d.date)}</td>
                    <td style={{ padding: "7px 8px" }}>
                      {new Date(`${d.date}T00:00:00`).toLocaleDateString("en-IN", { weekday: "short" })}
                    </td>
                    <td style={{ padding: "7px 8px", textAlign: "center" }}>{clockDisplay(d.clockIn)}</td>
                    <td style={{ padding: "7px 8px", textAlign: "center" }}>{clockDisplay(d.clockOut)}</td>
                    <td style={{ padding: "7px 8px", textAlign: "center", fontWeight: 700, color: statusColor(d.status) }}>{d.status}</td>
                    <td style={{ padding: "7px 8px", textAlign: "center", fontWeight: 700, color: reportStatusColor(d.morning, d.onLeave) }}>
                      {result.isCoordinator && !d.onLeave ? "N/A" : d.morning}
                    </td>
                    <td style={{ padding: "7px 8px", textAlign: "center", fontWeight: 700, color: reportStatusColor(d.evening, d.onLeave) }}>
                      {result.isCoordinator && !d.onLeave ? "N/A" : d.evening}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--ink)", marginBottom: 8 }}>
            WPR submissions
          </div>
          {result.isCoordinator ? (
            <div className="empty-state">
              <div className="empty-title">N/A</div>
              <div className="empty-sub">WPR is not applicable for co-ordinators.</div>
            </div>
          ) : result.wprRows.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">No WPR submitted</div>
              <div className="empty-sub">No WPR reports found for this employee in the selected dates.</div>
              {result.wprNamesInRange.length > 0 && (
                <div className="empty-sub" style={{ marginTop: 8 }}>
                  WPR engineer names in this range: {result.wprNamesInRange.slice(0, 20).join(", ")}
                </div>
              )}
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: "#1f4e79", color: "#fff" }}>
                    <th style={{ padding: "8px 8px", textAlign: "left" }}>Report Date</th>
                    <th style={{ padding: "8px 8px", textAlign: "left" }}>WPR No.</th>
                    <th style={{ padding: "8px 8px", textAlign: "left" }}>Site</th>
                    <th style={{ padding: "8px 8px", textAlign: "center" }}>Link</th>
                  </tr>
                </thead>
                <tbody>
                  {result.wprRows.map((r, i) => (
                    <tr key={`${r.iso}-${r.report_number || i}`} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "7px 8px" }}>{fmtDMonYYYY(r.iso)}</td>
                      <td style={{ padding: "7px 8px" }}>{r.report_number || "\u2014"}</td>
                      <td style={{ padding: "7px 8px" }}>{r.site_name || "\u2014"}</td>
                      <td style={{ padding: "7px 8px", textAlign: "center" }}>
                        {r.presentation_url ? (
                          <a href={r.presentation_url} target="_blank" rel="noreferrer" style={{ color: "var(--blue, #0563c1)", fontWeight: 600 }}>
                            Open
                          </a>
                        ) : "\u2014"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
            </div>
          </details>
          ))}
        </>
      )}
    </div>
  );
}

const EMP_PCT_COLUMNS = [
  { key: "clockIn", label: "Clock-In %", pct: true },
  { key: "clockOut", label: "Clock-Out %", pct: true },
  { key: "morning", label: "Morning DPR %", pct: true, coordNa: true },
  { key: "evening", label: "Evening DPR %", pct: true, coordNa: true },
  { key: "dpr", label: "DPR % (overall)", pct: true, coordNa: true },
  { key: "wprCount", label: "WPR (count)", coordNa: true },
  { key: "wprPct", label: "WPR %", pct: true, coordNa: true },
];

function employeePctCellText(row, col) {
  if (col.coordNa && row.coordinator) return "N/A";
  const v = row[col.key];
  if (!col.pct) return v ?? "\u2014";
  return v == null ? "\u2014" : `${v}%`;
}

function downloadEmployeePercentageExcel(result, rows) {
  const thin = { style: "thin", color: { rgb: "FFB0B7C3" } };
  const border = { top: thin, bottom: thin, left: thin, right: thin };
  const titleStyle = {
    font: { bold: true, sz: 14, name: "Calibri", color: { rgb: "FF1A3A5C" } },
    fill: { patternType: "solid", fgColor: { rgb: "FFBDD7EE" } },
    alignment: { horizontal: "center", vertical: "center" },
    border,
  };
  const headStyle = {
    font: { bold: true, sz: 11, name: "Calibri", color: { rgb: "FFFFFFFF" } },
    fill: { patternType: "solid", fgColor: { rgb: "FF1F4E79" } },
    alignment: { horizontal: "center", vertical: "center", wrapText: true },
    border,
  };
  const bodyStyle = (align) => ({
    font: { sz: 10, name: "Calibri", color: { rgb: "FF1A2E42" } },
    alignment: { horizontal: align, vertical: "center" },
    border,
  });
  const headers = ["Employee Name", "Days", ...EMP_PCT_COLUMNS.map((c) => c.label)];
  const aoa = [
    ["EMPLOYEE PERCENTAGE REPORT"],
    [`Duration: ${fmtDMonYYYY(result.from)} to ${fmtDMonYYYY(result.to)}`],
    headers,
    ...rows.map((r) => [r.name, r.days, ...EMP_PCT_COLUMNS.map((c) => employeePctCellText(r, c))]),
  ];
  const ws = XLSX.utils.aoa_to_sheet(aoa);
  const lastCol = headers.length - 1;
  ws["!merges"] = [
    { s: { r: 0, c: 0 }, e: { r: 0, c: lastCol } },
    { s: { r: 1, c: 0 }, e: { r: 1, c: lastCol } },
  ];

  for (let c = 0; c <= lastCol; c++) {
    ws[XLSX.utils.encode_cell({ r: 0, c })] = { ...ws[XLSX.utils.encode_cell({ r: 0, c })], s: titleStyle };
    ws[XLSX.utils.encode_cell({ r: 1, c })] = {
      ...ws[XLSX.utils.encode_cell({ r: 1, c })],
      s: { ...titleStyle, font: { ...titleStyle.font, sz: 11, bold: false } },
    };
    ws[XLSX.utils.encode_cell({ r: 2, c })] = { ...ws[XLSX.utils.encode_cell({ r: 2, c })], s: headStyle };
  }
  rows.forEach((_, i) => {
    headers.forEach((_h, c) => {
      const addr = XLSX.utils.encode_cell({ r: 3 + i, c });
      if (!ws[addr]) return;
      ws[addr].s = bodyStyle(c === 0 ? "left" : "center");
      if (c > 0) ws[addr].s.font = { ...ws[addr].s.font, bold: true };
    });
  });

  ws["!cols"] = [{ wch: 28 }, { wch: 10 }, ...EMP_PCT_COLUMNS.map(() => ({ wch: 16 }))];
  ws["!rows"] = [{ hpt: 24 }, { hpt: 20 }, { hpt: 34 }];

  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, "Employee Percentage");
  XLSX.writeFile(wb, `EMP_PERCENTAGE_${fmtDDMMYYYY(result.from)} TO ${fmtDDMMYYYY(result.to)}.xlsx`);
}

// Percentage-only view: pick a date range, get each employee's clock-in / clock-out / DPR %.
function EmployeePercentageReport({ sites }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [employeeKey, setEmployeeKey] = useState("all");
  const [employees, setEmployees] = useState([]);

  useEffect(() => {
    let live = true;
    Promise.all([resolveAllSiteEngineers(null), resolveNameByUsername()])
      .then(([list, names]) => {
        if (!live) return;
        setEmployees((list || []).map((e) => applyOfficialName({ ...e }, names)));
      })
      .catch(() => {
        if (live) setEmployees([]);
      });
    return () => { live = false; };
  }, []);

  const employeeOptions = useMemo(() => {
    const byKey = new Map();
    (employees || []).forEach((e) => {
      const key = employeeOptionKey(e);
      if (key) byKey.set(key, e);
    });
    return [...byKey.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [employees]);

  const visibleRows = result ? result.rows.filter((r) => employeeMatches(r, employeeKey)) : [];

  const generate = async () => {
    setBusy(true);
    setErr("");
    try {
      const [data, wprRows, coordKeys] = await Promise.all([
        fetchEngineerExcelReport(null, from, to, "all"),
        fetchWprRowsInRange(from, to),
        resolveCoordinatorKeys(),
      ]);
      const base = data.map((s) => ({ name: s.name, username: s.username, ...engineerSheetPercents(s.rows) }));
      setResult({
        from,
        to,
        rows: withWprAndRole(base, { dayCount: dateRange(from, to).length, wprRows, coordKeys }),
      });
    } catch (e) {
      setErr(e.message || "Failed to build employee percentages.");
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <RangeFilter
        from={from}
        to={to}
        setFrom={setFrom}
        setTo={setTo}
        onGenerate={generate}
        busy={busy}
        extra={(
          <div className="fgroup col2">
            <label className="flabel">Employee</label>
            <select
              className="finput"
              value={employeeKey}
              onChange={(e) => setEmployeeKey(e.target.value)}
            >
              <option value="all">All Employees</option>
              {employeeOptions.map((e) => (
                <option key={employeeOptionKey(e)} value={employeeOptionKey(e)}>{e.name}</option>
              ))}
            </select>
          </div>
        )}
      />
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{err}</div>}

      {result && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 6, gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 14, fontWeight: 700, color: "var(--ink)" }}>
              Duration: {fmtDMonYYYY(result.from)} to {fmtDMonYYYY(result.to)}
            </div>
            <button
              className="btn btn-out"
              onClick={() => downloadEmployeePercentageExcel(result, visibleRows)}
              disabled={!visibleRows.length}
              title="Percentages for the employees shown"
            >
              {Ico.dl} Download Excel
            </button>
          </div>
          <div style={{ fontSize: 12, color: "var(--ink2)", marginBottom: 12 }}>
            % = share of days in the duration, excluding each employee's approved leave days. WPR % = WPR reports &#247; weeks in the duration. N/A = co-ordinator.
          </div>

          {visibleRows.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">No employees found</div>
              <div className="empty-sub">No employee data for the selected dates or employee.</div>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ background: "#1f4e79", color: "#fff" }}>
                    <th style={{ padding: "8px 8px", textAlign: "left" }}>Employee Name</th>
                    <th style={{ padding: "8px 8px" }}>Days</th>
                    {EMP_PCT_COLUMNS.map((c) => (
                      <th key={c.key} style={{ padding: "8px 8px" }}>{c.label}</th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {visibleRows.map((r) => (
                    <tr key={r.username || r.name} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "7px 8px", fontWeight: 600 }}>{r.name}</td>
                      <td style={{ padding: "7px 8px", textAlign: "center" }}>{r.days}</td>
                      {EMP_PCT_COLUMNS.map((c) => (
                        <td key={c.key} style={{ padding: "7px 8px", textAlign: "center", fontWeight: 700 }}>
                          {employeePctCellText(r, c)}
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

function engineerExcelTableStyles() {
  const thin = { style: "thin", color: { rgb: "FFB0B7C3" } };
  const border = { top: thin, bottom: thin, left: thin, right: thin };
  return {
    border,
    titleStyle: {
      font: { bold: true, sz: 14, name: "Calibri", color: { rgb: "FF1A3A5C" } },
      fill: { patternType: "solid", fgColor: { rgb: "FFBDD7EE" } },
      alignment: { horizontal: "center", vertical: "center" },
      border,
    },
    headStyle: {
      font: { bold: true, sz: 11, name: "Calibri", color: { rgb: "FFFFFFFF" } },
      fill: { patternType: "solid", fgColor: { rgb: "FF1F4E79" } },
      alignment: { horizontal: "center", vertical: "center", wrapText: true },
      border,
    },
    pctStyle: {
      font: { bold: true, sz: 10, name: "Calibri", color: { rgb: "FF1F4E79" } },
      fill: { patternType: "solid", fgColor: { rgb: "FFEAF1FA" } },
      alignment: { horizontal: "center", vertical: "center" },
      border,
    },
    bodyStyle: (align = "center") => ({
      font: { sz: 10, name: "Calibri", color: { rgb: "FF1A2E42" } },
      alignment: { horizontal: align, vertical: "center" },
      border,
    }),
    headers: [
      "Date", "Employee Name", "Check In Time", "Check In Location",
      "Check Out Time", "Check Out Location", "Status", "Late Minutes",
      "Morning Report", "Evening DPR",
    ],
    colWidths: [
      { wch: 12 }, { wch: 28 }, { wch: 16 }, { wch: 32 },
      { wch: 16 }, { wch: 32 }, { wch: 12 }, { wch: 14 },
      { wch: 16 }, { wch: 14 },
    ],
  };
}

/** Write one employee attendance table into `ws` at (startR, startC). Returns row height used. */
function writeEngineerExcelTable(ws, sheet, startR, startC, merges, styles) {
  const { titleStyle, headStyle, pctStyle, bodyStyle, headers } = styles;
  const name = String(sheet.name || "ENGINEER").toUpperCase();
  const pctText = engineerSheetPercentText(sheet.rows);
  const lastCol = startC + 9;

  for (let c = startC; c <= lastCol; c++) {
    ws[XLSX.utils.encode_cell({ r: startR, c })] = {
      v: c === startC ? name : "",
      t: "s",
      s: titleStyle,
    };
  }
  merges.push({ s: { r: startR, c: startC }, e: { r: startR, c: lastCol } });

  for (let c = startC; c <= lastCol; c++) {
    ws[XLSX.utils.encode_cell({ r: startR + 1, c })] = {
      v: c === startC ? pctText : "",
      t: "s",
      s: pctStyle,
    };
  }
  merges.push({ s: { r: startR + 1, c: startC }, e: { r: startR + 1, c: lastCol } });

  headers.forEach((h, i) => {
    ws[XLSX.utils.encode_cell({ r: startR + 2, c: startC + i })] = {
      v: h,
      t: "s",
      s: headStyle,
    };
  });

  (sheet.rows || []).forEach((row, i) => {
    const r = startR + 3 + i;
    const vals = [
      fmtDMonYY(row.date),
      row.name,
      clockDisplay(row.clockIn),
      isOnLeaveValue(row.clockInLocation) ? "On Leave" : pendText(row.clockInLocation),
      clockDisplay(row.clockOut),
      isOnLeaveValue(row.clockOutLocation) ? "On Leave" : pendText(row.clockOutLocation),
      row.status,
      isOnLeaveValue(row.lateMinutes) ? "On Leave" : (row.lateMinutes || 0),
      row.morning,
      row.evening,
    ];
    vals.forEach((v, iCol) => {
      const c = startC + iCol;
      const st = bodyStyle(iCol === 1 ? "left" : "center");
      const mapsUrl = iCol === 3 ? row.clockInMaps : iCol === 5 ? row.clockOutMaps : "";
      const onLeaveCell = isOnLeaveValue(v) || row.onLeave || row.status === "On Leave";
      if (onLeaveCell && iCol >= 2) {
        st.font = { ...st.font, bold: true, color: { rgb: "FF7C3AED" } };
      } else if (iCol === 6) {
        if (v === "Late") st.font = { ...st.font, bold: true, color: { rgb: "FFB45309" } };
        else if (v === "Pend") st.font = { ...st.font, bold: true, color: { rgb: "FFD97706" } };
        else if (v === "On Time") st.font = { ...st.font, bold: true, color: { rgb: "FF16A34A" } };
      }
      if ((iCol === 2 || iCol === 3 || iCol === 4 || iCol === 5) && v === "Pend") {
        st.font = { ...st.font, bold: true, color: { rgb: "FFD97706" } };
      }
      if ((iCol === 8 || iCol === 9) && v === "Pend") {
        st.font = { ...st.font, bold: true, color: { rgb: "FFD97706" } };
      }
      if ((iCol === 8 || iCol === 9) && v === "Done") {
        st.font = { ...st.font, bold: true, color: { rgb: "FF16A34A" } };
      }
      if (mapsUrl && v !== "Pend" && !isOnLeaveValue(v)) {
        st.font = { ...st.font, color: { rgb: "FF0563C1" }, underline: true };
      }
      const cell = {
        v,
        t: typeof v === "number" ? "n" : "s",
        s: st,
      };
      if (mapsUrl && v !== "Pend" && !isOnLeaveValue(v)) cell.l = { Target: mapsUrl };
      ws[XLSX.utils.encode_cell({ r, c })] = cell;
    });
  });

  return 3 + (sheet.rows?.length || 0);
}

function downloadEngineerExcel(sheets, from, to) {
  const wb = XLSX.utils.book_new();
  const usedNames = new Set();
  const styles = engineerExcelTableStyles();

  (sheets || []).forEach((sheet) => {
    const ws = {};
    const merges = [];
    const height = writeEngineerExcelTable(ws, sheet, 0, 0, merges, styles);
    ws["!merges"] = merges;
    ws["!ref"] = XLSX.utils.encode_range({
      s: { r: 0, c: 0 },
      e: { r: Math.max(height - 1, 1), c: 9 },
    });
    ws["!cols"] = styles.colWidths;
    ws["!rows"] = [{ hpt: 24 }, { hpt: 20 }, { hpt: 22 }];
    XLSX.utils.book_append_sheet(wb, ws, excelSheetName(sheet.name, usedNames));
  });

  if (!wb.SheetNames.length) {
    const ws = XLSX.utils.aoa_to_sheet([["No site engineers found"]]);
    XLSX.utils.book_append_sheet(wb, ws, "Report");
  }
  XLSX.writeFile(wb, `SITE_ATT_REPORT_${fmtDDMMYYYY(from)} TO ${fmtDDMMYYYY(to)}.xlsx`);
}

/** All employee tables on one sheet: 4 side-by-side, then next 4 below, etc. */
function downloadEngineerExcelCombined(sheets, from, to) {
  const wb = XLSX.utils.book_new();
  const list = sheets || [];
  if (!list.length) {
    const empty = XLSX.utils.aoa_to_sheet([["No site engineers found"]]);
    XLSX.utils.book_append_sheet(wb, empty, "All Employees");
    XLSX.writeFile(wb, `SITE_ATT_REPORT_COMBINED_${fmtDDMMYYYY(from)} TO ${fmtDDMMYYYY(to)}.xlsx`);
    return;
  }

  const TABLES_PER_ROW = 4;
  const TABLE_COLS = 10;
  const COL_GAP = 1;
  const ROW_GAP = 2;
  const BLOCK_WIDTH = TABLE_COLS + COL_GAP;
  const styles = engineerExcelTableStyles();
  const ws = {};
  const merges = [];
  let bandStartRow = 0;
  let maxCol = 0;
  let maxRow = 0;

  for (let i = 0; i < list.length; i += TABLES_PER_ROW) {
    const band = list.slice(i, i + TABLES_PER_ROW);
    let bandHeight = 0;
    band.forEach((sheet, colIdx) => {
      const startCol = colIdx * BLOCK_WIDTH;
      const height = writeEngineerExcelTable(ws, sheet, bandStartRow, startCol, merges, styles);
      bandHeight = Math.max(bandHeight, height);
      maxCol = Math.max(maxCol, startCol + TABLE_COLS - 1);
    });
    maxRow = Math.max(maxRow, bandStartRow + bandHeight - 1);
    bandStartRow += bandHeight + ROW_GAP;
  }

  ws["!merges"] = merges;
  ws["!ref"] = XLSX.utils.encode_range({
    s: { r: 0, c: 0 },
    e: { r: Math.max(maxRow, 1), c: Math.max(maxCol, 9) },
  });

  const cols = [];
  for (let c = 0; c <= maxCol; c++) {
    const within = c % BLOCK_WIDTH;
    if (within >= TABLE_COLS) cols.push({ wch: 2 });
    else cols.push(styles.colWidths[within] || { wch: 12 });
  }
  ws["!cols"] = cols;
  ws["!rows"] = [{ hpt: 24 }, { hpt: 20 }, { hpt: 22 }];

  XLSX.utils.book_append_sheet(wb, ws, "All Employees");
  XLSX.writeFile(wb, `SITE_ATT_REPORT_COMBINED_${fmtDDMMYYYY(from)} TO ${fmtDDMMYYYY(to)}.xlsx`);
}

/** Normalize DB/ISO dates to YYYY-MM-DD for DPR sheet day matching. */
function dprDateKey(value) {
  if (!value) return "";
  const s = String(value).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const d = new Date(s);
  if (!Number.isNaN(d.getTime())) return toISODateLocal(d);
  return "";
}

async function resolveDprFallbackRoster(sites, includeAllEngineers = false) {
  const results = await Promise.all([
    fromMaybe("site_user_details", (q) =>
      q.select("username, name, role, department, site_name, site_names, status")
    ),
    fromMaybe("users", (q) =>
      q.select("username, full_name, designation, role, department, site_name, site_names, is_active")
    ),
    fromMaybe("user_details", (q) =>
      q.select("username, name, role, department, site_name, site_names")
    ),
    fromMaybe("user_site_assignments", (q) =>
      q.select("user_name, full_name, site_name")
    ),
  ]);
  const rosterError = results.find((result) => result.error)?.error;
  if (rosterError) throw rosterError;
  const [{ data: siteUsers }, { data: users }, { data: details }, { data: assignments }] = results;
  const people = new Map();
  const addPerson = (username, name, role, department, row, active = true) => {
    const display = String(name || username || "").trim();
    const key = normKey(username) || normKey(display);
    if (!key) return;
    const existing = people.get(key);
    const roles = new Set(existing?.roles || []);
    const roleValues = [...(Array.isArray(role) ? role : [role]), department];
    roleValues.forEach((value) => {
      const clean = String(value || "").trim();
      if (clean) roles.add(clean);
    });
    const sitesForPerson = uniqueNamesCaseInsensitive([
      ...(existing?.sites || []),
      ...sitesOfRow(row),
    ]);
    people.set(key, {
      name: preferDisplayName(existing?.name, display),
      roles,
      isClient: existing?.isClient || roleValues.some((value) => /\bclient\b/i.test(String(value || ""))),
      active: existing ? existing.active && active : active,
      sites: sitesForPerson,
    });
  };
  (siteUsers || []).forEach((row) =>
    addPerson(row.username, row.name, row.role, row.department, row, String(row.status || "").toLowerCase() !== "inactive")
  );
  (users || []).forEach((row) =>
    addPerson(row.username, row.full_name, [row.designation, row.role], row.department, row, row.is_active !== false)
  );
  (details || []).forEach((row) =>
    addPerson(row.username, row.name, row.role, row.department, row)
  );
  (assignments || []).forEach((row) => {
    const key = normKey(row.user_name);
    if (!key || !row.site_name) return;
    const existing = people.get(key);
    addPerson(
      row.user_name,
      row.full_name || existing?.name || row.user_name,
      includeAllEngineers || !existing?.roles.size ? "Site Engineer" : "",
      "",
      { site_name: row.site_name }
    );
  });

  const clientKeys = new Set();
  people.forEach((person, personKey) => {
    if (!person.isClient) return;
    [personKey, normKey(person.name)].filter(Boolean).forEach((key) => clientKeys.add(key));
  });

  const rosterBySite = new Map(sites.map((site) => [normKey(site), []]));
  people.forEach((person, personKey) => {
    if (!person.active || person.isClient) return;
    person.sites.forEach((site) => {
      const roster = rosterBySite.get(normKey(site));
      if (!roster) return;
      const hasCoordinatorRole = [...person.roles].some((role) => /co-?ordinator|in-?charge/i.test(role));
      const hasInchargeRole = [...person.roles].some((role) => /in-?charge/i.test(role));
      const hasTeamLeaderRole = [...person.roles].some((role) => /team[\s_-]*leader/i.test(role));
      const isHeadRole = [...person.roles].some((role) => /\bhead\b/i.test(role));
      const isSiteEngineer =
        !hasCoordinatorRole && !isHeadRole && [...person.roles].some((role) => normKey(role).includes("site engineer"));
      const isEngineer = isSiteEngineer || hasCoordinatorRole || hasInchargeRole || hasTeamLeaderRole;
      const roleRank = isSiteEngineer ? 1 : hasCoordinatorRole && !hasInchargeRole ? 2 : hasInchargeRole ? 3 : 4;
      roster.push({ key: personKey, name: person.name, roleRank, isHeadRole, isEngineer });
    });
  });
  rosterBySite.forEach((roster, key) => {
    const unique = new Map();
    roster.forEach((person) => {
      if (!person.key) return;
      const previous = unique.get(person.key);
      unique.set(person.key, {
        ...person,
        roleRank: Math.min(person.roleRank, previous?.roleRank || person.roleRank),
        isHeadRole: person.isHeadRole || previous?.isHeadRole || false,
      });
    });
    const candidates = [...unique.values()]
      .filter((person) => !person.isHeadRole)
      .sort((a, b) => a.roleRank - b.roleRank || a.name.localeCompare(b.name));
    const selected = includeAllEngineers
      ? candidates.filter((person) => person.isEngineer)
      : candidates.slice(0, 1);
    rosterBySite.set(key, selected);
  });
  return { rosterBySite, clientKeys };
}

async function resolveDprEmployeeRoster(sites) {
  const [fallback, projects] = await Promise.all([
    resolveDprFallbackRoster(sites, true),
    api("/sites"),
  ]);
  const rosterBySite = new Map(sites.map((site) => [normKey(site), new Map()]));
  const addPerson = (site, name, aliases = []) => {
    const siteRoster = rosterBySite.get(normKey(site));
    const display = String(name || "").trim();
    if (!siteRoster || !display) return;
    const keys = new Set([display, ...aliases].map(normKey).filter(Boolean));
    let person = [...siteRoster.values()].find((candidate) =>
      [...keys].some((key) => candidate.aliases.has(key))
    );
    if (!person) {
      person = { name: display, aliases: new Set() };
      siteRoster.set(normKey(display), person);
    } else {
      person.name = preferDisplayName(person.name, display);
    }
    keys.forEach((key) => person.aliases.add(key));
  };

  fallback.rosterBySite.forEach((people, siteKey) => {
    people.forEach((person) => addPerson(siteKey, person.name, [person.key]));
  });
  (Array.isArray(projects) ? projects : []).forEach((project) => {
    const leaders = [
      ...(Array.isArray(project.team_leaders) ? project.team_leaders : []),
      project.team_leader,
      project.site_engineer,
    ].filter(Boolean);
    leaders.forEach((leader) =>
      addPerson(
        project.name,
        leader.full_name || leader.name || leader.username,
        [leader.username, leader.id],
      )
    );
  });

  return new Map(
    [...rosterBySite].map(([site, people]) => [
      site,
      [...people.values()].map((person) => ({
        name: person.name,
        aliases: [...person.aliases],
      })),
    ])
  );
}

async function resolveDprManagerKeys() {
  const users = await api("/master/employees");
  if (!Array.isArray(users)) throw new Error("Could not load employee reporting hierarchy.");

  const activeUsers = users.filter((user) =>
    user.is_active !== false
    && ![user.role, user.department, user.designation].some((value) => /\bclient\b/i.test(String(value || "")))
  );
  const usersById = new Map(activeUsers.map((user) => [String(user.id), user]));
  const managerKeys = new Set();

  activeUsers.forEach((employee) => {
    let managerId = employee.reporting_head_id;
    const visited = new Set();
    while (managerId && !visited.has(String(managerId))) {
      const key = String(managerId);
      visited.add(key);
      const manager = usersById.get(key);
      if (!manager) break;
      [manager.username, manager.full_name].forEach((value) => {
        const normalized = normKey(value);
        if (normalized) managerKeys.add(normalized);
      });
      managerId = manager.reporting_head_id;
    }
  });

  return managerKeys;
}

// DPR sheets support engineer rows, all assigned engineers, or site-level status.
// Each day carries { morning, evening } status: "DONE" | "PEND".
async function fetchDprSheet(sites, from, to, siteWise = false, employeeWise = false) {
  if (!from || !to) return { rows: [], dates: [] };

  const activeSites = await collectAllSiteNames();
  const activeByKey = new Map(activeSites.map((site) => [normKey(site), site]));
  const rawSites = (sites || []).filter(Boolean);
  const requestedSites = rawSites.length ? rawSites : activeSites;
  const uniqueSites = uniqueNamesCaseInsensitive(
    requestedSites.map((site) => activeByKey.get(normKey(site))).filter(Boolean)
  ).sort((a, b) => a.localeCompare(b));
  if (!uniqueSites.length) return { rows: [], dates: [] };

  const knownKeys = new Set(uniqueSites.map(normKey));
  const dates = dateRange(from, to);
  const periodDates = new Set(dates);
  let fallbackRoster = new Map();
  let clientKeys = new Set();
  let leaveDays = new Set();
  let employeeRosterBySite = new Map();
  if (employeeWise) {
    employeeRosterBySite = await resolveDprEmployeeRoster(uniqueSites);
  } else if (!siteWise) {
    const [roster, approvedLeaveDays] = await Promise.all([
      resolveDprFallbackRoster(uniqueSites),
      fetchApprovedLeaveDays(from, to),
    ]);
    fallbackRoster = roster.rosterBySite;
    clientKeys = roster.clientKeys;
    leaveDays = approvedLeaveDays;
  }

  // Fetch the date range (not only exact site strings) so "Proposed Cafe" and
  // "PROPOSED CAFE" submissions fold into the same site.
  const data = [];
  const pageSize = 1000;
  for (let page = 0; page < 20; page++) {
    const { data: chunk, error } = await supabase
      .from("dpr_reports")
      .select(siteWise ? "site, report_type, date" : "site, engineer, report_type, date")
      .gte("date", from)
      .lte("date", to)
      .range(page * pageSize, page * pageSize + pageSize - 1);
    if (error) throw error;
    data.push(...(chunk || []));
    if (!chunk || chunk.length < pageSize) break;
  }

  if (siteWise) {
    return { rows: buildSiteDprRows(uniqueSites, dates, data, dprDateKey), dates };
  }
  if (employeeWise) {
    return {
      rows: buildEngineerDprRows(uniqueSites, dates, employeeRosterBySite, data, dprDateKey),
      dates,
    };
  }

  // siteKey -> engineerKey -> { display, days: Map<ymd, { morning, evening }> }
  const submittedBySite = new Map();
  (data || []).forEach((r) => {
    const sk = normKey(r.site);
    if (!knownKeys.has(sk)) return;
    const eng = String(r.engineer || "").trim();
    const ek = normKey(eng);
    if (!eng || clientKeys.has(ek)) return;
    const day = dprDateKey(r.date);
    if (!day || !periodDates.has(day)) return;

    const type = String(r.report_type || "")
      .trim()
      .toLowerCase();
    // Explicit morning; everything else (evening / blank legacy) counts as evening.
    const isMorning = type === "morning";
    const isEvening = !isMorning;

    if (!submittedBySite.has(sk)) submittedBySite.set(sk, new Map());
    const engMap = submittedBySite.get(sk);
    if (!engMap.has(ek)) {
      engMap.set(ek, { display: eng, days: new Map() });
    } else {
      engMap.get(ek).display = preferDisplayName(engMap.get(ek).display, eng);
    }
    const entry = engMap.get(ek);
    if (!entry.days.has(day)) entry.days.set(day, { morning: false, evening: false });
    const bucket = entry.days.get(day);
    if (isMorning) bucket.morning = true;
    if (isEvening) bucket.evening = true;
  });

  const rows = [];
  uniqueSites.forEach((site) => {
    const sk = normKey(site);
    const submittedEngs = submittedBySite.get(sk);
    if (!submittedEngs?.size) return;
    const people = [...submittedEngs.values()].map((entry) => ({
      engineer: entry.display,
      days: dates.map((day) => {
        const bucket = entry.days.get(day);
        return {
          morning: bucket?.morning ? "DONE" : "PEND",
          evening: bucket?.evening ? "DONE" : "PEND",
        };
      }),
    }));

    people
      .sort((a, b) => a.engineer.localeCompare(b.engineer))
      .forEach((p) => rows.push({ site, engineer: p.engineer, days: p.days }));
  });

  const missingSites = uniqueSites.filter((site) => !submittedBySite.get(normKey(site))?.size);
  missingSites.forEach((site) => {
    const fallbackPeople = fallbackRoster.get(normKey(site)) || [];
    fallbackPeople.forEach((person) => {
      rows.push({
        site,
        engineer: person.name,
        noSubmission: true,
        days: dates.map(() => ({ morning: "PEND", evening: "PEND" })),
      });
    });
  });

  const managerKeys = rows.length ? await resolveDprManagerKeys() : new Set();
  const employeeRows = rows
    .filter((row) => !managerKeys.has(normKey(row.engineer)))
    .map((row) => ({
      ...row,
      days: row.days.map((day, index) => {
        const onLeave = leaveDays.has(`${normKey(row.engineer)}__${dates[index]}`);
        return {
          ...day,
          morning: day.morning === "PEND" && onLeave ? "ON LEAVE" : day.morning,
          evening: day.evening === "PEND" && onLeave ? "ON LEAVE" : day.evening,
        };
      }),
    }));
  employeeRows.forEach((row, i) => {
    row.srNo = i + 1;
  });

  return { rows: employeeRows, dates };
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// PDF EXPORT (matches the layout of the two reference PDFs)
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// Draws the two-tone title/subtitle bars seen in the reference PDFs and
// returns the Y position where the table should start.
function drawReportHeader(doc, title, subtitle) {
  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 14;
  const barWidth = pageWidth - margin * 2;

  // Title bar \u2014 dark navy
  doc.setFillColor(30, 58, 95);
  doc.rect(margin, 12, barWidth, 12, "F");
  doc.setTextColor(255, 255, 255);
  doc.setFontSize(13);
  doc.setFont(undefined, "bold");
  doc.text(title, pageWidth / 2, 20, { align: "center" });

  // Subtitle bar \u2014 lighter blue
  doc.setFillColor(69, 102, 143);
  doc.rect(margin, 24, barWidth, 9, "F");
  doc.setFontSize(10);
  doc.setFont(undefined, "normal");
  doc.text(subtitle, pageWidth / 2, 30, { align: "center" });

  doc.setTextColor(0, 0, 0); // reset for table body
  return 24 + 9 + 4;
}

function downloadAttendancePdf(rows, from, to) {
  const doc = new jsPDF();
  const startY = drawReportHeader(
    doc,
    "Attendance Summary",
    `${fmtDDMMYYYY(from)} to ${fmtDDMMYYYY(to)}`
  );

    autoTable(doc, {
    startY,
    theme: "grid",
    head: [["Name", "Clock In", "Clock Out", "Late Count"]],
    body: rows.map((r) => [r.name.toUpperCase(), r.clockIn, r.clockOut, r.late]),
    styles: { fontSize: 9, halign: "center", cellPadding: 4, lineColor: [0, 0, 0], lineWidth: 0.1 },
    headStyles: { fillColor: [240, 217, 196], textColor: [40, 40, 40], fontStyle: "bold", lineColor: [0, 0, 0], lineWidth: 0.1 },
    bodyStyles: { textColor: [30, 30, 30], fillColor: [255, 255, 255] },
    columnStyles: { 0: { halign: "center", fontStyle: "bold" } },
    didParseCell: (data) => {
      if (data.section === "body" && data.column.index === 3) {
        const val = Number(data.cell.raw);
        data.cell.styles.textColor = val > 0 ? [220, 38, 38] : [22, 163, 74];
        data.cell.styles.fontStyle = "bold";
      }
    },
  });

doc.save(`Attendance_${from}_to_${to}.pdf`);
}

/** Clock cell text: the time, or "On Leave" for an approved leave day with no punch, else "\u2014". */
function attendanceCellText(time, onLeave) {
  if (time) return fmtTimeIST(time);
  return onLeave ? "On Leave" : fmtTimeIST(time);
}

function downloadAttendanceLogPdf(rows, from, to) {
  const doc = new jsPDF();
  const startY = drawReportHeader(
    doc,
    "Attendance Log",
    `${fmtDDMMYYYY(from)} to ${fmtDDMMYYYY(to)}`
  );

  autoTable(doc, {
    startY,
    theme: "grid",
    head: [["Date", "Engineer Name", "Clock In", "Clock Out"]],
    body: rows.map((r) => [
      fmtDDMMYYYY(r.date),
      r.name.toUpperCase(),
      attendanceCellText(r.clockIn, r.onLeave),
      attendanceCellText(r.clockOut, r.onLeave),
    ]),
    styles: { fontSize: 9, halign: "center", cellPadding: 4, lineColor: [0, 0, 0], lineWidth: 0.1 },
    headStyles: { fillColor: [240, 217, 196], textColor: [40, 40, 40], fontStyle: "bold", lineColor: [0, 0, 0], lineWidth: 0.1 },
    bodyStyles: { textColor: [30, 30, 30], fillColor: [255, 255, 255] },
    columnStyles: { 1: { halign: "center", fontStyle: "bold" } },
    didParseCell: (data) => {
      if (data.section === "body" && (data.column.index === 2 || data.column.index === 3)) {
        if (data.cell.raw === "\u2014") data.cell.styles.textColor = [220, 38, 38];
        if (data.cell.raw === "On Leave") data.cell.styles.textColor = [37, 99, 235];
      }
    },
  });

  doc.save(`Attendance_Log_${from}_to_${to}.pdf`);
}

function drawCheck(doc, x, y, size, color) {
  doc.setDrawColor(...color);
  doc.setLineWidth(0.6);
  doc.line(x, y + size * 0.55, x + size * 0.35, y + size * 0.9);
  doc.line(x + size * 0.35, y + size * 0.9, x + size, y);
}
function drawCross(doc, x, y, size, color) {
  doc.setDrawColor(...color);
  doc.setLineWidth(0.6);
  doc.line(x, y, x + size, y + size);
  doc.line(x + size, y, x, y + size);
}

function downloadDprPdf(rows, dates, from, to, siteWise = false) {
  // Two status cols per day \u2192 landscape sooner.
  const doc = new jsPDF({ orientation: dates.length > 3 ? "landscape" : "portrait" });
  const startY = drawReportHeader(
    doc,
    "DPR SHEET",
    `Period: ${fmtDMonYYYY(from)}  to  ${fmtDMonYYYY(to)}`
  );

  const hasLeaveDays = rows.some((row) =>
    row.days.some((day) => day?.morning === "ON LEAVE" || day?.evening === "ON LEAVE")
  );
  const useIcons = dates.length > 4 && !hasLeaveDays; // switch DONE/PEND text -> \u2713/\u2717 glyphs

  const dateHeadRow = dates.map((d) => {
    const dt = new Date(d + "T00:00:00");
    return {
      content: `${pad(dt.getDate())} ${MONTHS_SHORT[dt.getMonth()]}`,
      colSpan: 2,
      styles: { halign: "center" },
    };
  });
  const slotHeadRow = dates.flatMap(() => ["Morning report", "Evening report"]);

  const body = rows.map((r) => [
    r.srNo,
    ...(siteWise ? [] : [r.engineer]),
    r.site.toUpperCase(),
    ...r.days.flatMap((day) => [
      day?.morning === "ON LEAVE" ? "ON LEAVE" : day?.morning === "DONE" ? "DONE" : "PEND",
      day?.evening === "ON LEAVE" ? "ON LEAVE" : day?.evening === "DONE" ? "DONE" : "PEND",
    ]),
  ]);
  const statusColumnStart = siteWise ? 2 : 3;

  autoTable(doc, {
    startY,
    theme: "grid",
    head: [
      [
        { content: "SR NO", rowSpan: 2 },
        ...(!siteWise ? [{ content: "ENGINEER NAME", rowSpan: 2 }] : []),
        { content: "SITE NAME", rowSpan: 2 },
        ...dateHeadRow,
      ],
      slotHeadRow,
    ],
    body,
    styles: {
      fontSize: useIcons ? 6.5 : 7.5,
      halign: "center",
      cellPadding: useIcons ? 1.2 : 2.5,
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
    },
    headStyles: {
      fillColor: [30, 58, 95],
      textColor: [255, 255, 255],
      fontStyle: "bold",
      lineColor: [0, 0, 0],
      lineWidth: 0.1,
      fontSize: useIcons ? 6 : 7,
    },
    bodyStyles: { fillColor: [255, 255, 255] },
    columnStyles: siteWise
      ? {
          0: { cellWidth: useIcons ? 8 : "auto" },
          1: { halign: "center", fontStyle: "bold", cellWidth: useIcons ? 30 : "auto" },
        }
      : {
          0: { cellWidth: useIcons ? 8 : "auto" },
          1: { halign: "center", cellWidth: useIcons ? 28 : "auto" },
          2: { halign: "center", fontStyle: "bold", cellWidth: useIcons ? 30 : "auto" },
        },

    willDrawCell: (data) => {
      if (useIcons && data.section === "body" && data.column.index >= statusColumnStart) {
        data.cell.text = [];
      }
    },

    didDrawCell: (data) => {
      if (useIcons && data.section === "body" && data.column.index >= statusColumnStart) {
        const isDone = data.cell.raw === "DONE";
        const size = 2.4;
        const cx = data.cell.x + data.cell.width / 2 - size / 2;
        const cy = data.cell.y + data.cell.height / 2 - size / 2;
        if (isDone) drawCheck(doc, cx, cy, size, [22, 163, 74]);
        else drawCross(doc, cx, cy, size, [220, 38, 38]);
      }
    },

    didParseCell: (data) => {
      if (!useIcons && data.section === "body" && data.column.index >= statusColumnStart) {
        if (data.cell.raw === "DONE") {
          data.cell.styles.textColor = [22, 163, 74];
          data.cell.styles.fontStyle = "bold";
        }
        if (data.cell.raw === "PEND") {
          data.cell.styles.textColor = [220, 38, 38];
          data.cell.styles.fontStyle = "bold";
        }
        if (data.cell.raw === "ON LEAVE") {
          data.cell.styles.textColor = [124, 58, 237];
          data.cell.styles.fontStyle = "bold";
        }
      }
    },
  });

  doc.save(`DPR_Sheet_${from}_to_${to}.pdf`);
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// DATE RANGE FILTER (shared control)
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

function RangeFilter({ from, to, setFrom, setTo, onGenerate, busy, extra }) {
  return (
    <div className="grid2" style={{ marginBottom: 20 }}>
      <div className="fgroup">
        <label className="flabel">From Date <span className="req">*</span></label>
        <input
          type="date"
          className="finput"
          value={from}
          max={to && to < todayISO() ? to : todayISO()}
          onChange={(e) => setFrom(e.target.value)}
        />
      </div>
      <div className="fgroup">
        <label className="flabel">To Date <span className="req">*</span></label>
        <input
          type="date"
          className="finput"
          value={to}
          min={from || undefined}
          max={todayISO()}
          onChange={(e) => setTo(e.target.value)}
        />
      </div>
      {extra}
      <div className="col2 act-row" style={{ marginTop: 0 }}>
        <button className="btn btn-pri" disabled={!from || !to || busy} onClick={onGenerate}>
          {busy ? "Generating\u2026" : "Generate Report"}
        </button>
      </div>
    </div>
  );
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// ATTENDANCE REPORT SCREEN
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

function AttendanceReport({ sites }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const generate = async () => {
    setBusy(true);
    setErr("");
    try {
      const data = await fetchAttendanceSummary(sites, from, to);
      setRows(data);
    } catch (e) {
      setErr(e.message || "Failed to load attendance.");
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <RangeFilter from={from} to={to} setFrom={setFrom} setTo={setTo} onGenerate={generate} busy={busy} />
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{err}</div>}

      {rows && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 13, color: "var(--ink2)" }}>
              {rows.length} employee{rows.length !== 1 ? "s" : ""} &#183; {fmtDDMMYYYY(from)} to {fmtDDMMYYYY(to)}
            </div>
            <button className="btn btn-out" onClick={() => downloadAttendancePdf(rows, from, to)} disabled={!rows.length}>
              {Ico.dl} Download PDF
            </button>
          </div>

          {rows.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">No attendance records</div>
              <div className="empty-sub">No clock-in/out data for this date range across your sites.</div>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "2px solid var(--line)" }}>
                    <th style={{ textAlign: "left", padding: "8px 10px" }}>Name</th>
                    <th style={{ textAlign: "center", padding: "8px 10px" }}>Clock In</th>
                    <th style={{ textAlign: "center", padding: "8px 10px" }}>Clock Out</th>
                    <th style={{ textAlign: "center", padding: "8px 10px" }}>Late Count</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r) => (
                    <tr key={r.name} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "8px 10px", fontWeight: 600 }}>{r.name}</td>
                      <td style={{ padding: "8px 10px", textAlign: "center" }}>{r.clockIn}</td>
                      <td style={{ padding: "8px 10px", textAlign: "center" }}>{r.clockOut}</td>
                      <td style={{ padding: "8px 10px", textAlign: "center" }}>{r.late}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
)}
    </div>
  );
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// ATTENDANCE LOG SCREEN \u2014 one row per date per employee
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

function AttendanceLog({ sites }) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [rows, setRows] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");

  const generate = async () => {
    setBusy(true);
    setErr("");
    try {
      const data = await fetchAttendanceLog(sites, from, to);
      setRows(data);
    } catch (e) {
      setErr(e.message || "Failed to load attendance log.");
      setRows(null);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <RangeFilter from={from} to={to} setFrom={setFrom} setTo={setTo} onGenerate={generate} busy={busy} />
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{err}</div>}

      {rows && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 13, color: "var(--ink2)" }}>
              {rows.length} record{rows.length !== 1 ? "s" : ""} &#183; {fmtDDMMYYYY(from)} to {fmtDDMMYYYY(to)}
            </div>
            <button className="btn btn-out" onClick={() => downloadAttendanceLogPdf(rows, from, to)} disabled={!rows.length}>
              {Ico.dl} Download PDF
            </button>
          </div>

          {rows.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">No attendance records</div>
              <div className="empty-sub">No clock-in/out data for this date range across your sites.</div>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
                <thead>
                  <tr style={{ borderBottom: "2px solid var(--line)" }}>
                    <th style={{ textAlign: "left", padding: "8px 10px" }}>Date</th>
                    <th style={{ textAlign: "left", padding: "8px 10px" }}>Engineer Name</th>
                    <th style={{ textAlign: "center", padding: "8px 10px" }}>Clock In</th>
                    <th style={{ textAlign: "center", padding: "8px 10px" }}>Clock Out</th>
                  </tr>
                </thead>
                <tbody>
                  {rows.map((r, i) => (
                    <tr key={`${r.date}-${r.name}-${i}`} style={{ borderBottom: "1px solid var(--line)" }}>
                      <td style={{ padding: "8px 10px" }}>{fmtDDMMYYYY(r.date)}</td>
                      <td style={{ padding: "8px 10px", fontWeight: 600 }}>{r.name}</td>
                      <td
                        style={{
                          padding: "8px 10px",
                          textAlign: "center",
                          color: !r.clockIn
                            ? (r.onLeave ? "#2563eb" : "var(--red)")
                            : r.late ? "var(--amber2, #d97706)" : "inherit",
                        }}
                      >
                        {attendanceCellText(r.clockIn, r.onLeave)}
                      </td>
                      <td
                        style={{
                          padding: "8px 10px",
                          textAlign: "center",
                          color: !r.clockOut ? (r.onLeave ? "#2563eb" : "var(--red)") : "inherit",
                        }}
                      >
                        {attendanceCellText(r.clockOut, r.onLeave)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

const EXCEL_DAY_PAIR_COLORS = [
  ["#FFF2CC", "#FCE4D6"],
  ["#DDEBF7", "#E2EFDA"],
  ["#E4DFEC", "#FCE4D6"],
  ["#DDEBF7", "#FFF2CC"],
  ["#E2EFDA", "#FCE4D6"],
  ["#FCE4D6", "#DDEBF7"],
  ["#FFF2CC", "#E4DFEC"],
];

function excelArgbToCss(value) {
  if (!value) return "";
  if (typeof value === "object") {
    if (value.argb) return excelArgbToCss(value.argb);
    if (value.rgb) return excelArgbToCss(value.rgb);
    return "";
  }
  const hex = String(value).replace(/^#/, "").replace(/\s+/g, "");
  if (!hex || /^0+$/i.test(hex)) return "";
  if (hex.length === 8) return `#${hex.slice(2)}`;
  if (hex.length === 6) return `#${hex}`;
  return "";
}

function escapeHtml(value) {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function isDarkHex(bg) {
  const hex = String(bg || "").replace(/^#/, "");
  if (hex.length !== 6) return false;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if ([r, g, b].some((n) => Number.isNaN(n))) return false;
  return (r * 299 + g * 587 + b * 114) / 1000 < 150;
}

function statusFallbackStyle(text) {
  const t = String(text || "").trim().toUpperCase();
  if (!t) return null;
  if (/(COMPLETED|COMPLETE|DONE)/.test(t)) return { bg: "#C6EFCE", color: "#006100" };
  if (/IN\s*PROGRESS|PROGRESS/.test(t)) return { bg: "#BDD7EE", color: "#1F4E79" };
  if (/PENDING/.test(t)) return { bg: "#FFEB9C", color: "#9C5700" };
  if (/ON\s*HOLD|HOLD/.test(t)) return { bg: "#FFC7CE", color: "#9C0006" };
  if (/CANCEL/.test(t)) return { bg: "#F2F2F2", color: "#595959" };
  return null;
}

function fallbackColumnFill(colIdx, rowIdx, display) {
  const status = statusFallbackStyle(display);
  if (status) return status.bg;

  if (rowIdx <= 3) return "#1F4E79";
  if (rowIdx <= 6) return colIdx % 2 === 0 ? "#305496" : "#2E75B6";

  if (colIdx === 0) return "#D6DCE4";
  if (colIdx === 1) return "#E2EFDA";

  const dayIdx = Math.floor((colIdx - 2) / 2);
  const pair = EXCEL_DAY_PAIR_COLORS[((dayIdx % EXCEL_DAY_PAIR_COLORS.length) + EXCEL_DAY_PAIR_COLORS.length) % EXCEL_DAY_PAIR_COLORS.length];
  return pair[(colIdx - 2) % 2];
}

function buildTableHtml(matrix, merges = []) {
  const rowCount = matrix.length;
  const colCount = matrix.reduce((max, row) => Math.max(max, row.length), 0);
  if (!rowCount || !colCount) {
    return "<div style='padding:12px;color:#6b7280;'>No spreadsheet data available.</div>";
  }

  const mergeStarts = new Map();
  const covered = new Set();
  for (const merge of merges) {
    const r1 = merge.r1;
    const c1 = merge.c1;
    const r2 = merge.r2;
    const c2 = merge.c2;
    mergeStarts.set(`${r1}:${c1}`, { rowSpan: r2 - r1 + 1, colSpan: c2 - c1 + 1 });
    for (let r = r1; r <= r2; r += 1) {
      for (let c = c1; c <= c2; c += 1) {
        if (r === r1 && c === c1) continue;
        covered.add(`${r}:${c}`);
      }
    }
  }

  const rows = [];
  for (let r = 0; r < rowCount; r += 1) {
    const cells = [];
    for (let c = 0; c < colCount; c += 1) {
      if (covered.has(`${r}:${c}`)) continue;
      const cell = matrix[r][c] || { display: "", bg: "", color: "", bold: false, align: "left" };
      const display = cell.display ?? "";
      const status = statusFallbackStyle(display);
      const bg = cell.bg || fallbackColumnFill(c, r, display);
      const color = cell.color || (status && !cell.bg ? status.color : null) || (isDarkHex(bg) ? "#FFFFFF" : "#111827");
      const bold = cell.bold || r <= 6 || Boolean(status);
      const align = cell.align || (c === 0 || c >= 2 ? "center" : "left");
      const span = mergeStarts.get(`${r}:${c}`);
      const minWidth = c === 1 ? 160 : c === 0 ? 56 : 88;

      const style = [
        `background:${bg}`,
        `color:${color}`,
        bold ? "font-weight:700" : "font-weight:500",
        `text-align:${align}`,
        "vertical-align:middle",
        "white-space:normal",
        "padding:6px 8px",
        "border:1px solid #9ca3af",
        `min-width:${minWidth}px`,
        "line-height:1.25",
      ].join(";");

      cells.push(
        `<td style="${style}"${span && span.rowSpan > 1 ? ` rowspan="${span.rowSpan}"` : ""}${span && span.colSpan > 1 ? ` colspan="${span.colSpan}"` : ""}>${escapeHtml(display)}</td>`
      );
    }
    rows.push(`<tr>${cells.join("")}</tr>`);
  }

  return `<table>${rows.join("")}</table>`;
}

function excelJsCellDisplay(cell) {
  if (!cell || cell.value == null || cell.value === "") return "";
  const value = cell.value;
  if (typeof value === "object") {
    if (value.richText) return value.richText.map((p) => p.text || "").join("");
    if (value.text) return String(value.text);
    if (value.result != null) return String(value.result);
    if (value instanceof Date) {
      return value.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
    }
    if (Array.isArray(value.formula) || value.formula) return value.result != null ? String(value.result) : "";
  }
  if (value instanceof Date) {
    return value.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  }
  return String(value);
}

function colLettersToIndex(letters) {
  let n = 0;
  const s = String(letters || "").toUpperCase();
  for (let i = 0; i < s.length; i += 1) {
    n = n * 26 + (s.charCodeAt(i) - 64);
  }
  return n - 1;
}

function decodeExcelRef(ref) {
  const match = String(ref || "").toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!match) return null;
  return { r: Number(match[2]) - 1, c: colLettersToIndex(match[1]) };
}

async function parseWorkbookWithExcelJs(arrayBuffer) {
  const ExcelJS = (await import("exceljs")).default;
  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(arrayBuffer);
  const worksheet = workbook.worksheets[0];
  if (!worksheet) throw new Error("No spreadsheet data found");

  const rowCount = Math.max(worksheet.actualRowCount || 0, worksheet.rowCount || 0);
  const colCount = Math.max(worksheet.actualColumnCount || 0, worksheet.columnCount || 0);
  if (!rowCount || !colCount) throw new Error("No spreadsheet data found");

  const matrix = Array.from({ length: rowCount }, () =>
    Array.from({ length: colCount }, () => ({ display: "", bg: "", color: "", bold: false, align: "left" }))
  );

  worksheet.eachRow({ includeEmpty: true }, (row, rowNumber) => {
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const r = rowNumber - 1;
      const c = colNumber - 1;
      if (r >= rowCount || c >= colCount) return;

      const fill = cell.fill || {};
      const fg =
        fill.type === "pattern"
          ? excelArgbToCss(fill.fgColor) || excelArgbToCss(fill.bgColor)
          : excelArgbToCss(fill.fgColor);
      const font = cell.font || {};
      const align = (cell.alignment && cell.alignment.horizontal) || "left";

      matrix[r][c] = {
        display: excelJsCellDisplay(cell),
        bg: fg && !/^#(ffffff|000000)$/i.test(fg) ? fg : "",
        color: excelArgbToCss(font.color),
        bold: Boolean(font.bold),
        align,
      };
    });
  });

  const merges = [];
  const mergeModel = (worksheet.model && worksheet.model.merges) || [];
  for (const ref of mergeModel) {
    const [start, end] = String(ref).split(":");
    const s = decodeExcelRef(start);
    const e = decodeExcelRef(end || start);
    if (s && e) merges.push({ r1: s.r, c1: s.c, r2: e.r, c2: e.c });
  }

  if (!merges.length && worksheet._merges) {
    for (const merge of Object.values(worksheet._merges)) {
      merges.push({
        r1: merge.top - 1,
        c1: merge.left - 1,
        r2: merge.bottom - 1,
        c2: merge.right - 1,
      });
    }
  }

  return buildTableHtml(matrix, merges);
}

function parseWorkbookWithXlsx(arrayBuffer) {
  const workbook = XLSX.read(arrayBuffer, { type: "array", cellDates: true });
  const firstSheetName = workbook.SheetNames[0];
  const sheet = workbook.Sheets[firstSheetName];
  if (!sheet) throw new Error("No spreadsheet data found");

  const range = sheet["!ref"] ? XLSX.utils.decode_range(sheet["!ref"]) : null;
  if (!range) throw new Error("No spreadsheet data found");

  const matrix = [];
  for (let r = range.s.r; r <= range.e.r; r += 1) {
    const row = [];
    for (let c = range.s.c; c <= range.e.c; c += 1) {
      const cell = sheet[XLSX.utils.encode_cell({ r, c })] || {};
      const value = cell.v != null ? cell.v : "";
      row.push({
        display: value instanceof Date
          ? value.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })
          : String(value),
        bg: "",
        color: "",
        bold: false,
        align: c === 0 || c >= 2 ? "center" : "left",
      });
    }
    matrix.push(row);
  }

  const merges = (Array.isArray(sheet["!merges"]) ? sheet["!merges"] : []).map((m) => ({
    r1: m.s.r,
    c1: m.s.c,
    r2: m.e.r,
    c2: m.e.c,
  }));

  return buildTableHtml(matrix, merges);
}

function isPdfAttachment(fileName, fileUrl) {
  const lower = String(fileName || fileUrl || "").toLowerCase();
  return lower.includes(".pdf") || lower.endsWith("pdf");
}

function ExcelSheetPreview({ fileUrl, fileName }) {
  const isPdf = isPdfAttachment(fileName, fileUrl);
  const [sheetHtml, setSheetHtml] = useState("");
  const [loading, setLoading] = useState(Boolean(fileUrl) && !isPdf);
  const [error, setError] = useState("");

  useEffect(() => {
    if (!fileUrl || isPdf) {
      setSheetHtml("");
      setLoading(false);
      setError("");
      return;
    }

    let cancelled = false;

    const parseFile = async () => {
      try {
        setLoading(true);
        setError("");
        const response = await fetch(fileUrl);
        if (!response.ok) throw new Error("Could not fetch file");
        const arrayBuffer = await response.arrayBuffer();
        const lowerName = String(fileName || fileUrl).toLowerCase();

        let html = "";
        const isLegacy = lowerName.includes(".csv") || (lowerName.includes(".xls") && !lowerName.includes(".xlsx"));
        if (isLegacy) {
          html = parseWorkbookWithXlsx(arrayBuffer);
        } else {
          try {
            html = await parseWorkbookWithExcelJs(arrayBuffer);
          } catch {
            html = parseWorkbookWithXlsx(arrayBuffer);
          }
        }

        if (!cancelled) setSheetHtml(html);
      } catch (err) {
        if (!cancelled) setError(err.message || "Could not preview spreadsheet.");
      } finally {
        if (!cancelled) setLoading(false);
      }
    };

    parseFile();
    return () => {
      cancelled = true;
    };
  }, [fileUrl, fileName, isPdf]);

  return (
    <div className="smt-excel-preview">
      <div className="smt-excel-preview__head">
        <strong className="smt-excel-preview__name">{fileName || (isPdf ? "PDF" : "Spreadsheet")}</strong>
        {fileUrl ? (
          <a href={fileUrl} target="_blank" rel="noreferrer" className="smt-excel-preview__link">
            Open file
          </a>
        ) : null}
      </div>

      {isPdf ? (
        fileUrl ? (
          <iframe
            className="smt-excel-scroll smt-pdf-frame"
            src={fileUrl}
            title={fileName || "PDF preview"}
          />
        ) : (
          <div className="smt-excel-preview__msg">No PDF available.</div>
        )
      ) : loading ? (
        <div className="smt-excel-preview__msg">Loading spreadsheet preview&#8230;</div>
      ) : error ? (
        <div className="smt-excel-preview__msg smt-excel-preview__msg--err">{error}</div>
      ) : (
        <div
          className="smt-excel-scroll"
          dangerouslySetInnerHTML={{
            __html: sheetHtml || "<div style='padding:12px;color:#6b7280;'>No spreadsheet data available.</div>",
          }}
        />
      )}
    </div>
  );
}

function WeeklyPlanReportMdo({ user, sites }) {
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [engineerKey, setEngineerKey] = useState("");
  const [selectedWeek, setSelectedWeek] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = await api("/ea-meeting/my");
      const items = Array.isArray(data?.items) ? data.items : [];
      const activeSiteKeys = new Set((sites || []).map(normKey));
      const weekly = items
        .filter((row) => row?.plan_submitted_at && row?.source === "ea_meeting")
        .map((row) => ({
          id: row.ea_id || String(row.id || "").replace(/^ea:/, ""),
          week: row.meeting_week_start || row.target_date || "\u2014",
          week_start: row.meeting_week_start || null,
          week_end: row.meeting_week_end || row.target_date || null,
          employee_name: row.employee_name || row.employee_username || "\u2014",
          employee_username: row.employee_username || "\u2014",
          employee_role: row.employee_role || row.priority || "\u2014",
          site: row.employee_site_name || user?.site_name || "",
          submitted_at: row.plan_submitted_at,
          file_1_name: row.attachment_1_name || "File 1",
          file_1_url: row.attachment_1_url || "",
          file_2_name: row.attachment_2_name || "File 2",
          file_2_url: row.attachment_2_url || "",
        }))
        .filter((row) => activeSiteKeys.has(normKey(row.site)))
        .sort((a, b) => new Date(b.submitted_at || 0) - new Date(a.submitted_at || 0));
      setRows(weekly);
    } catch (err) {
      setError(err.message || "Could not load weekly plan submissions.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [user, sites]);

  useEffect(() => {
    load();
  }, [load]);

  const engineerOptions = useMemo(() => {
    const map = new Map();
    (rows || []).forEach((row) => {
      const name = String(row.employee_name || "").trim();
      const username = String(row.employee_username || "").trim();
      const key = normKey(username) || normKey(name);
      if (!key) return;
      if (!map.has(key)) map.set(key, { key, name: name || username, username });
    });
    return [...map.values()].sort((a, b) => a.name.localeCompare(b.name));
  }, [rows]);

  const selectedRows = useMemo(() => {
    if (!engineerKey || !selectedWeek) return [];
    return rows.filter((row) => {
      const key = normKey(engineerKey);
      const sameEngineer = normKey(row.employee_username) === key || normKey(row.employee_name) === key;
      return sameEngineer && row.week_start === selectedWeek;
    });
  }, [engineerKey, rows, selectedWeek]);

  const weekOptions = useMemo(() => {
    const map = new Map();
    rows.forEach((row) => {
      if (!row.week_start) return;
      map.set(row.week_start, {
        value: row.week_start,
        label: `${formatWeekDate(row.week_start)} to ${formatWeekDate(row.week_end || row.week_start)}`,
      });
    });
    return [...map.values()].sort((a, b) => b.value.localeCompare(a.value));
  }, [rows]);

  const fmt = (ts) => {
    if (!ts) return "\u2014";
    try {
      return new Date(ts).toLocaleString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch {
      return String(ts);
    }
  };

  return (
    <div className="smt-page smt-page--wide">
      <div className="smt-head">
        <div>
          <h1 className="smt-title">Weekly Plan</h1>
          <p className="smt-sub">Select an engineer to load the submitted weekly Excel exactly as uploaded.</p>
        </div>
        <button type="button" className="smt-refresh" onClick={load} disabled={loading}>
          {loading ? "Loading\u2026" : "Refresh"}
        </button>
      </div>

      <div className="fgroup" style={{ maxWidth: 360, marginBottom: 12 }}>
        <label className="flabel">Week</label>
        <select className="finput" value={selectedWeek} onChange={(e) => setSelectedWeek(e.target.value)}>
          <option value="">Select week</option>
          {weekOptions.map((week) => (
            <option key={week.value} value={week.value}>{week.label}</option>
          ))}
        </select>
      </div>

      <div className="fgroup" style={{ maxWidth: 360, marginBottom: 18 }}>
        <label className="flabel">Engineer</label>
        <select className="finput" value={engineerKey} onChange={(e) => setEngineerKey(e.target.value)}>
          <option value="">Select engineer</option>
          {engineerOptions.map((eng) => (
            <option key={eng.key} value={eng.key}>{eng.name}</option>
          ))}
        </select>
      </div>

      {error ? <div className="smt-error">{error}</div> : null}

      {loading ? (
        <div className="smt-empty">Loading weekly plan submissions&#8230;</div>
      ) : !engineerKey ? (
        <div className="smt-empty">Select an engineer from the filter to load the weekly plan sheet.</div>
      ) : !selectedWeek ? (
        <div className="smt-empty">Select a week to load the weekly plan sheet.</div>
      ) : selectedRows.length === 0 ? (
        <div className="smt-empty">No submitted weekly plans found for this engineer.</div>
      ) : (
        <div style={{ display: "flex", flexDirection: "column", gap: 24, width: "100%", minWidth: 0 }}>
          {selectedRows.map((r) => (
            <div key={r.id} className="smt-excel-card">
              <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", marginBottom: 8 }}>
                <div>
                  <div style={{ fontSize: 13, color: "#6b7280" }}>Week: <strong>{r.week}</strong></div>
                  <div style={{ fontSize: 14, fontWeight: 700, color: "#111827" }}>{r.employee_name}</div>
                  <div style={{ fontSize: 12, color: "#6b7280" }}>{r.employee_role} &#183; {r.site}</div>
                </div>
                <div style={{ fontSize: 12, color: "#6b7280" }}>Submitted {fmt(r.submitted_at)}</div>
              </div>

              {r.file_1_url ? (
                <WeeklyPlanAttachmentPreview
                  eaId={r.id}
                  sourceFile="attachment_1"
                  fileUrl={r.file_1_url}
                  fileName={r.file_1_name}
                  weekStart={r.week_start}
                  weekEnd={r.week_end}
                />
              ) : null}
              {r.file_2_url ? (
                <div style={{ marginTop: 16 }}>
                  <WeeklyPlanAttachmentPreview
                    eaId={r.id}
                    sourceFile="attachment_2"
                    fileUrl={r.file_2_url}
                    fileName={r.file_2_name}
                    weekStart={r.week_start}
                    weekEnd={r.week_end}
                  />
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function EngineerExcelReport({ sites, scopeKeys = null } = {}) {
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const [sheets, setSheets] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [employeeKey, setEmployeeKey] = useState("all");
  const [employees, setEmployees] = useState([]);
  const sitesKey = (sites || []).join("|");

  useEffect(() => {
    let live = true;
    Promise.all([resolveAllSiteEngineers(null), resolveNameByUsername()])
      .then(([list, names]) => {
        if (!live) return;
        setEmployees((list || []).map((e) => applyOfficialName({ ...e }, names)));
      })
      .catch(() => {
        if (live) setEmployees([]);
      });
    return () => { live = false; };
  }, [sitesKey]);

  const employeeOptions = useMemo(() => {
    const byKey = new Map();
    (employees || []).forEach((e) => {
      const key = employeeOptionKey(e);
      if (key) byKey.set(key, e);
    });
    (sheets || []).forEach((s) => {
      const key = employeeOptionKey(s);
      if (key && !byKey.has(key)) byKey.set(key, { username: s.username, name: s.name });
    });
    return [...byKey.values()].sort((a, b) => String(a.name || "").localeCompare(String(b.name || "")));
  }, [employees, sheets]);

  const visibleSheets = !sheets ? null : sheets.filter((s) => employeeMatches(s, employeeKey));

  const generate = async () => {
    setBusy(true);
    setErr("");
    try {
      const data = await fetchEngineerExcelReport(null, from, to, employeeKey);
      // Show report right away; fill city/area names in the background.
      setSheets(cloneEngineerSheets(data));
      setBusy(false);

      void attachResolvedLocations(data, (partial) => {
        setSheets(partial);
      })
        .then((resolved) => {
          setSheets(cloneEngineerSheets(resolved));
        })
        .catch((e) => {
          console.warn("[employee-report] location resolve failed", e?.message || e);
        });
    } catch (e) {
      setErr(e.message || "Failed to build engineer Excel report.");
      setSheets(null);
      setBusy(false);
    }
  };

  return (
    <div>
      <RangeFilter
        from={from}
        to={to}
        setFrom={setFrom}
        setTo={setTo}
        onGenerate={generate}
        busy={busy}
        extra={(
          <div className="fgroup col2">
            <label className="flabel">Employee <span className="req">*</span></label>
            <select
              className="finput"
              value={employeeKey}
              onChange={(e) => setEmployeeKey(e.target.value)}
            >
              <option value="all">All Employees</option>
              {employeeOptions.map((e) => {
                const key = employeeOptionKey(e);
                return (
                  <option key={key} value={key}>{e.name}</option>
                );
              })}
            </select>
          </div>
        )}
      />
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{err}</div>}

      {visibleSheets && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12, gap: 12, flexWrap: "wrap" }}>
            <div style={{ fontSize: 13, color: "var(--ink2)" }}>
              {employeeKey === "all"
                ? `${visibleSheets.length} employee${visibleSheets.length !== 1 ? "s" : ""} \u00b7 ${fmtDDMMYYYY(from)} to ${fmtDDMMYYYY(to)}`
                : `${visibleSheets[0]?.name || "Selected employee"} \u00b7 ${fmtDDMMYYYY(from)} to ${fmtDDMMYYYY(to)}`}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <button
                className="btn btn-out"
                onClick={() => downloadEngineerExcel(visibleSheets, from, to)}
                disabled={!visibleSheets.length}
                title="One Excel sheet per employee"
              >
                {Ico.dl} Download Excel (per employee)
              </button>
              <button
                className="btn btn-out"
                onClick={() => downloadEngineerExcelCombined(visibleSheets, from, to)}
                disabled={!visibleSheets.length}
                title="All employee tables on one sheet \u2014 4 side by side, then next row"
              >
                {Ico.dl} Download Excel (single sheet)
              </button>
            </div>
          </div>

          {visibleSheets.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">{employeeKey === "all" ? "No site engineers found" : "No report for this employee"}</div>
              <div className="empty-sub">
                {employeeKey === "all"
                  ? "No site engineers are assigned for the selected sites."
                  : "Generate the report again after selecting this employee."}
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 22 }}>
              {visibleSheets.map((s) => (
                <div key={s.username || s.name} style={{ overflowX: "auto" }}>
                  <div style={{
                    textAlign: "center",
                    fontWeight: 800,
                    fontSize: 14,
                    letterSpacing: ".04em",
                    padding: "10px 8px",
                    background: "#bdd7ee",
                    color: "#1a3a5c",
                    border: "1px solid #9eb3cc",
                  }}>
                    {String(s.name || "").toUpperCase()}
                    <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: 0, marginTop: 4 }}>
                      {engineerSheetPercentText(s.rows)}
                    </div>
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                    <thead>
                      <tr style={{ background: "#1f4e79", color: "#fff" }}>
                        <th style={{ padding: "8px 8px" }}>Date</th>
                        <th style={{ padding: "8px 8px", textAlign: "left" }}>Employee Name</th>
                        <th style={{ padding: "8px 8px" }}>Check In Time</th>
                        <th style={{ padding: "8px 8px" }}>Check In Location</th>
                        <th style={{ padding: "8px 8px" }}>Check Out Time</th>
                        <th style={{ padding: "8px 8px" }}>Check Out Location</th>
                        <th style={{ padding: "8px 8px" }}>Status</th>
                        <th style={{ padding: "8px 8px" }}>Late Minutes</th>
                        <th style={{ padding: "8px 8px" }}>Morning Report</th>
                        <th style={{ padding: "8px 8px" }}>Evening DPR</th>
                      </tr>
                    </thead>
                    <tbody>
                      {s.rows.map((r) => {
                        const onLeave = r.onLeave || r.status === "On Leave";
                        const leaveStyle = onLeave
                          ? { fontWeight: 700, color: "#7c3aed" }
                          : undefined;
                        return (
                        <tr key={`${s.username}-${r.date}`} style={{ borderBottom: "1px solid var(--line)" }}>
                          <td style={{ padding: "7px 8px", textAlign: "center" }}>{fmtDMonYY(r.date)}</td>
                          <td style={{ padding: "7px 8px" }}>{r.name}</td>
                          <td style={{
                            padding: "7px 8px",
                            textAlign: "center",
                            fontWeight: leaveStyle ? 700 : (clockDisplay(r.clockIn) === "Pend" ? 700 : undefined),
                            color: leaveStyle
                              ? "#7c3aed"
                              : (clockDisplay(r.clockIn) === "Pend" ? "var(--amber2, #d97706)" : undefined),
                          }}>{clockDisplay(r.clockIn)}</td>
                          <td style={{ padding: "7px 8px", textAlign: "center" }}>{locationCell(r.clockInLocation, r.clockInMaps)}</td>
                          <td style={{
                            padding: "7px 8px",
                            textAlign: "center",
                            fontWeight: leaveStyle ? 700 : (clockDisplay(r.clockOut) === "Pend" ? 700 : undefined),
                            color: leaveStyle
                              ? "#7c3aed"
                              : (clockDisplay(r.clockOut) === "Pend" ? "var(--amber2, #d97706)" : undefined),
                          }}>{clockDisplay(r.clockOut)}</td>
                          <td style={{ padding: "7px 8px", textAlign: "center" }}>{locationCell(r.clockOutLocation, r.clockOutMaps)}</td>
                          <td style={{
                            padding: "7px 8px",
                            textAlign: "center",
                            fontWeight: 700,
                            color: r.status === "Late" || r.status === "Pend" ? "var(--amber2, #d97706)"
                              : r.status === "On Leave" ? "#7c3aed"
                              : r.status === "On Time" ? "var(--green)" : "inherit",
                          }}>{r.status}</td>
                          <td style={{
                            padding: "7px 8px",
                            textAlign: "center",
                            ...(leaveStyle || {}),
                          }}>{isOnLeaveValue(r.lateMinutes) ? "On Leave" : r.lateMinutes}</td>
                          <td style={{
                            padding: "7px 8px",
                            textAlign: "center",
                            fontWeight: 700,
                            color: r.morning === "Done" ? "var(--green)" : r.morning === "On Leave" ? "#7c3aed" : "var(--amber2, #d97706)",
                          }}>{r.morning}</td>
                          <td style={{
                            padding: "7px 8px",
                            textAlign: "center",
                            fontWeight: 700,
                            color: r.evening === "Done" ? "var(--green)" : r.evening === "On Leave" ? "#7c3aed" : "var(--amber2, #d97706)",
                          }}>{r.evening}</td>
                        </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

const ADD_FOLDER_TYPE_VALUE = "__add_folder_type__";

function AddFiles({
  sites,
  folderTypes,
  folderTypesLoading,
  folderTypeError,
  drawingForm,
  setDrawingForm,
  drawingSubmitting,
  addingFolderType,
  setAddingFolderType,
  newFolderType,
  setNewFolderType,
  folderTypeSaving,
  onAddFolderType,
  uploadMessage,
  onSubmit,
}) {
  const [fileDragOver, setFileDragOver] = useState(false);
  const selectedFolderType = folderTypes.find((type) => type.id === drawingForm.folder_type_id);
  const isDrawing = String(selectedFolderType?.name || "").trim().toLowerCase() === "drawing";

  return (
    <div>
      {folderTypeError && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{folderTypeError}</div>}
      {uploadMessage && <div className="info-banner" style={{ marginBottom: 16 }}>{uploadMessage}</div>}
      <div className="grid2">
        <div className="fgroup">
          <label className="flabel">Site Name <span className="req">*</span></label>
          <select
            className="finput"
            value={drawingForm.site_name}
            onChange={(e) => setDrawingForm((p) => ({ ...p, site_name: e.target.value }))}
          >
            <option value="">Select site&#8230;</option>
            {sites.map((s) => (
              <option key={s} value={s}>{s}</option>
            ))}
          </select>
        </div>
        <div className="fgroup">
          <label className="flabel">Folder Type <span className="req">*</span></label>
          <select
            className="finput"
            value={addingFolderType ? ADD_FOLDER_TYPE_VALUE : drawingForm.folder_type_id}
            disabled={folderTypesLoading}
            onChange={(e) => {
              const value = e.target.value;
              if (value === ADD_FOLDER_TYPE_VALUE) {
                setAddingFolderType(true);
                return;
              }
              setAddingFolderType(false);
              setDrawingForm((p) => ({ ...p, folder_type_id: value, date: "", files: [], info: "" }));
            }}
          >
            <option value="">{folderTypesLoading ? "Loading folder types…" : "Select folder type…"}</option>
            {folderTypes.map((type) => (
              <option key={type.id} value={type.id}>{type.name}</option>
            ))}
            <option value={ADD_FOLDER_TYPE_VALUE}>+ Add new folder type…</option>
          </select>
          {addingFolderType && (
            <div style={{ display: "flex", gap: 8, marginTop: 8 }}>
              <input
                className="finput"
                value={newFolderType}
                maxLength={60}
                placeholder="New folder type name"
                onChange={(e) => setNewFolderType(e.target.value)}
              />
              <button className="btn btn-pri" type="button" onClick={onAddFolderType} disabled={folderTypeSaving}>
                {folderTypeSaving ? "Saving…" : "Add"}
              </button>
              <button className="btn btn-out" type="button" onClick={() => { setAddingFolderType(false); setNewFolderType(""); }}>
                Cancel
              </button>
            </div>
          )}
        </div>
        {selectedFolderType && (
          <div className="fgroup">
            <label className="flabel">
              {isDrawing ? "Drawing Date" : "Date Received"}
            </label>
            <input
              type="date"
              className="finput"
              value={drawingForm.date}
              max={todayISO()}
              required
              onChange={(e) => setDrawingForm((p) => ({ ...p, date: e.target.value }))}
            />
          </div>
        )}
        {selectedFolderType && !isDrawing && (
          <div className="fgroup col2">
            <label className="flabel">Info</label>
            <textarea
              className="finput"
              rows={3}
              value={drawingForm.info}
              placeholder="Add information about these files for the client portal"
              onChange={(e) => setDrawingForm((p) => ({ ...p, info: e.target.value }))}
            />
          </div>
        )}
        {selectedFolderType && (
          <div className="fgroup col2">
            <label className="flabel">
              {isDrawing ? "Drawing Attachments" : "File Attachments"} <span className="req">*</span>
            </label>
            <div
              className={`mdo-file-dropzone${fileDragOver ? " is-drag-over" : ""}`}
              onDragOver={(event) => {
                event.preventDefault();
                setFileDragOver(true);
              }}
              onDragLeave={(event) => {
                if (!event.currentTarget.contains(event.relatedTarget)) setFileDragOver(false);
              }}
              onDrop={(event) => {
                event.preventDefault();
                setFileDragOver(false);
                const droppedFiles = Array.from(event.dataTransfer?.files || []);
                if (droppedFiles.length) {
                  setDrawingForm((p) => ({ ...p, files: [...p.files, ...droppedFiles] }));
                }
              }}
            >
              <div className="mdo-file-dropzone-hint">Drag and drop files here, or choose files</div>
              <input
                type="file"
                multiple
                accept={isDrawing ? ".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.webp,.doc,.docx" : undefined}
                className="finput"
                onChange={(e) => {
                  const newFiles = Array.from(e.target.files || []);
                  setDrawingForm((p) => ({ ...p, files: [...p.files, ...newFiles] }));
                  e.target.value = "";
                }}
              />
            </div>
            {drawingForm.files.length > 0 && (
              <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 8 }}>
                {drawingForm.files.map((f, i) => (
                  <div
                    key={`${f.name}-${i}`}
                    style={{
                      display: "flex", justifyContent: "space-between", alignItems: "center",
                      fontSize: 12, background: "#f8fafc", border: "1px solid var(--line)",
                      borderRadius: 6, padding: "5px 10px",
                    }}
                  >
                    <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {f.name}
                    </span>
                    <button
                      onClick={() =>
                        setDrawingForm((p) => ({ ...p, files: p.files.filter((_, idx) => idx !== i) }))
                      }
                      style={{ background: "none", border: "none", cursor: "pointer", color: "var(--red)", fontWeight: 700 }}
                    >
                      &#215;
                    </button>
                  </div>
                ))}
              </div>
            )}
            <span style={{ fontSize: 11.5, color: "var(--ink3)" }}>
              {isDrawing
                ? "Multiple files allowed — PDF, DWG, DXF, images, and Word docs supported."
                : "Files uploaded here will be available to the client for this site and folder type."}
            </span>
          </div>
        )}
      </div>
      <div className="act-row">
        <button className="btn btn-out" onClick={() => setDrawingForm({ site_name: "", folder_type_id: "", date: "", files: [], info: "" })}>
          Reset
        </button>
        <button className="btn btn-pri" onClick={onSubmit} disabled={drawingSubmitting}>
          {drawingSubmitting ? "Uploading…" : isDrawing ? "Upload Drawings" : "Upload Files"}
        </button>
      </div>
    </div>
  );
}

function AllDrawings({ drawings, loading, onAddClick }) {
  if (loading) return <Loading />;

  if (!drawings.length) {
    return (
      <div className="empty-state">
        <div className="empty-title">No drawings uploaded yet</div>
        <div className="empty-sub">Add a drawing to get started.</div>
        <button className="btn btn-pri" style={{ marginTop: 12 }} onClick={onAddClick}>
          Add Files
        </button>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill,minmax(230px,1fr))", gap: 12 }}>
      {drawings.flatMap((d) =>
        (d.file_urls || []).map((f, i) => {
          const isImg = isImageFile(f.url);
          return (
            <div
              key={`${d.id}-${i}`}
              style={{
                background: "var(--surface)", border: "1.5px solid var(--line)",
                borderTop: "3px solid #d97706", borderRadius: 10, overflow: "hidden",
                display: "flex", flexDirection: "column",
              }}
            >
              {isImg ? (
                <img src={f.url} alt="" style={{ width: "100%", height: 150, objectFit: "cover" }} />
              ) : (
                <div
                  style={{ position: "relative", overflow: "hidden", height: 150, cursor: "pointer" }}
                  onClick={() => window.open(getViewUrl(f.url), "_blank")}
                >
                  <iframe
                    src={`${f.url}#toolbar=0&navpanel=0&scrollbar=0&view=FitH`}
                    title={f.name}
                    loading="lazy"
                    scrolling="no"
                    style={{
                      position: "absolute", top: 0, left: -20, width: "calc(100% + 40px)",
                      height: "260%", border: "none", pointerEvents: "none",
                    }}
                  />
                </div>
              )}
              <div style={{ padding: "13px 15px", display: "flex", flexDirection: "column", gap: 8 }}>
                <span
                  style={{
                    display: "inline-flex", alignItems: "center", gap: 5, alignSelf: "flex-start",
                    fontSize: 10.5, fontWeight: 800, padding: "3px 9px", borderRadius: 999,
                    background: "#fef3c7", color: "#d97706",
                  }}
                >
                  Drawing
                </span>
                <div style={{ fontSize: 13.5, fontWeight: 700 }}>{f.name}</div>
                <div style={{ fontSize: 11.5, color: "var(--ink3)" }}>
                  {d.site_name} &#183; {fmtDDMMYYYY(d.date)}
                </div>
                <div style={{ display: "flex", gap: 7 }}>
                  <a
                    href={getViewUrl(f.url)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn btn-out"
                    style={{ flex: 1, height: 34, justifyContent: "center" }}
                  >
                    View
                  </a>
                  <a
                    href={f.url}
                    download
                    className="btn btn-out"
                    style={{ flex: 1, height: 34, justifyContent: "center", color: "#0369a1" }}
                  >
                    Download
                  </a>
                </div>
              </div>
            </div>
          );
        }),
      )}
    </div>
  );
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// DPR SHEET SCREEN
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

export function DprSheetReport({
  sites,
  scopeKeys = null,
  autoToday = false,
  siteWise = false,
  employeeWise = false,
}) {
  const istToday = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
  const normK = (v) => String(v || "").trim().toLowerCase();
  const [from, setFrom] = useState(() => (autoToday ? istToday() : ""));
  const [to, setTo] = useState(() => (autoToday ? istToday() : ""));
  const [result, setResult] = useState(null); // { rows, dates }
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [autoRan, setAutoRan] = useState(false);

  const generate = async () => {
    setBusy(true);
    setErr("");
    try {
      const data = await fetchDprSheet(sites, from, to, siteWise, employeeWise);
      if (!siteWise && scopeKeys && scopeKeys.size && Array.isArray(data?.rows)) {
        data.rows = data.rows.filter((r) => {
          if (r.noSubmission) {
            return (sites || []).some((site) => normK(site) === normK(r.site));
          }
          const names = [r.engineer, r.engineer_name, r.name, r.username, r.full_name].map(normK).filter(Boolean);
          return names.length ? names.some((n) => scopeKeys.has(n)) : true;
        });
      }
      setResult(data);
    } catch (e) {
      setErr(e.message || "Failed to load DPR sheet.");
      setResult(null);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!autoToday || autoRan) return;
    setAutoRan(true);
    generate();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoToday, autoRan]);

  return (
    <div>
      <RangeFilter from={from} to={to} setFrom={setFrom} setTo={setTo} onGenerate={generate} busy={busy} />
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{err}</div>}

      {result && (
        <>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
            <div style={{ fontSize: 13, color: "var(--ink2)" }}>
              {result.rows.length} row{result.rows.length !== 1 ? "s" : ""} Period: {fmtDMonYYYY(from)} to {fmtDMonYYYY(to)}
            </div>
            <button
              className="btn btn-out"
              onClick={() => downloadDprPdf(result.rows, result.dates, from, to, siteWise)}
              disabled={!result.rows.length}
            >
              {Ico.dl} Download PDF
            </button>
          </div>

          {result.rows.length === 0 ? (
            <div className="empty-state">
              <div className="empty-title">{employeeWise ? "No engineers found" : "No sites found"}</div>
              <div className="empty-sub">
                {employeeWise ? "No engineers are assigned to these sites." : "No sites are assigned to your account."}
              </div>
            </div>
          ) : (
            <div style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12.5 }}>
                <thead>
                  <tr style={{ borderBottom: "1px solid var(--line)" }}>
                    <th rowSpan={2} style={{ padding: "8px 6px", verticalAlign: "bottom" }}>
                      SR NO
                    </th>
                    {!siteWise && (
                      <th
                        rowSpan={2}
                        style={{ textAlign: "left", padding: "8px 10px", verticalAlign: "bottom" }}
                      >
                        ENGINEER NAME
                      </th>
                    )}
                    <th
                      rowSpan={2}
                      style={{ textAlign: "left", padding: "8px 10px", verticalAlign: "bottom" }}
                    >
                      SITE NAME
                    </th>
                    {result.dates.map((d) => {
                      const dt = new Date(d + "T00:00:00");
                      return (
                        <th
                          key={d}
                          colSpan={2}
                          style={{
                            padding: "8px 6px 4px",
                            textAlign: "center",
                            whiteSpace: "nowrap",
                            borderBottom: "1px solid var(--line)",
                          }}
                        >
                          {pad(dt.getDate())} {MONTHS_SHORT[dt.getMonth()]}
                        </th>
                      );
                    })}
                  </tr>
                  <tr style={{ borderBottom: "2px solid var(--line)" }}>
                    {result.dates.map((d) => (
                      <Fragment key={`${d}-slots`}>
                        <th
                          style={{
                            padding: "4px 8px 8px",
                            textAlign: "center",
                            fontWeight: 600,
                            fontSize: 11,
                            color: "var(--ink2)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Morning report
                        </th>
                        <th
                          style={{
                            padding: "4px 8px 8px",
                            textAlign: "center",
                            fontWeight: 600,
                            fontSize: 11,
                            color: "var(--ink2)",
                            whiteSpace: "nowrap",
                          }}
                        >
                          Evening report
                        </th>
                      </Fragment>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {result.rows.map((r) => (
                    <tr
                      key={`${r.srNo}-${r.site}${siteWise ? "" : `-${r.engineer}`}`}
                      style={{ borderBottom: "1px solid var(--line)" }}
                    >
                      <td style={{ padding: "8px 6px", textAlign: "center" }}>{r.srNo}</td>
                      {!siteWise && <td style={{ padding: "8px 10px" }}>{r.engineer}</td>}
                      <td style={{ padding: "8px 10px", fontWeight: 600 }}>{r.site}</td>
                      {r.days.map((day, i) => {
                        const morning = day?.morning === "ON LEAVE" ? "ON LEAVE" : day?.morning === "DONE" ? "DONE" : "PEND";
                        const evening = day?.evening === "ON LEAVE" ? "ON LEAVE" : day?.evening === "DONE" ? "DONE" : "PEND";
                        return (
                          <Fragment key={i}>
                            <td
                              style={{
                                padding: "8px 6px",
                                textAlign: "center",
                                fontWeight: 700,
                                fontSize: 11,
                                color:
                                  morning === "DONE"
                                    ? "var(--green)"
                                    : morning === "ON LEAVE"
                                      ? "#7c3aed"
                                      : "var(--amber2, #d97706)",
                              }}
                            >
                              {morning}
                            </td>
                            <td
                              style={{
                                padding: "8px 6px",
                                textAlign: "center",
                                fontWeight: 700,
                                fontSize: 11,
                                color:
                                  evening === "DONE"
                                    ? "var(--green)"
                                    : evening === "ON LEAVE"
                                      ? "#7c3aed"
                                      : "var(--amber2, #d97706)",
                              }}
                            >
                              {evening}
                            </td>
                          </Fragment>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </>
      )}
    </div>
  );
}

// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550
// MAIN MDO PORTAL
// \u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550\u2550

function canSeeMdoTaskDelayReport(user) {
  if (!user) return false;
  const uname = String(user.user_name || user.username || "").toLowerCase().trim();
  const name = String(user.name || user.full_name || "").toLowerCase().trim();
  const role = String(user.tf_role || user.app_role || user.role || "").toLowerCase().trim();
  // Explicit Chirag logins
  if (uname === "chirag.s" || uname === "chirag" || uname.startsWith("chirag.")) return true;
  if (name.includes("chirag") && (name.includes("shah") || uname.includes("chirag"))) return true;
  // Admin role from TaskFlow JWT /auth/me (Chirag)
  if (role === "admin") return true;
  return false;
}

function MdoTaskDelayReport() {
  const [range, setRange] = useState("month");
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [data, setData] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");
    try {
      const res = await api(`/mdo/task-report?range=${encodeURIComponent(range)}`);
      setData(res);
    } catch (e) {
      setErr(e.message || "Could not load report");
      setData(null);
    }
    setLoading(false);
  }, [range]);

  useEffect(() => {
    load();
  }, [load]);

  const rows = data?.rows || [];
  const s = data?.summary || {};

  return (
    <div>
      <div className="info-banner" style={{ marginBottom: 16 }}>
        MDO Office Work tasks &#8212; accept time, mark-done time, and whether the employee was delayed.
        Visible only to Chirag Shah.
      </div>
      <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginBottom: 16, alignItems: "center" }}>
        <label style={{ fontSize: 13, fontWeight: 600 }}>
          Range{" "}
          <select value={range} onChange={(e) => setRange(e.target.value)} style={{ marginLeft: 6, padding: "6px 10px" }}>
            <option value="day">Today</option>
            <option value="week">This week</option>
            <option value="last-week">Last week</option>
            <option value="month">This month</option>
            <option value="last-month">Last month</option>
            <option value="all">All</option>
          </select>
        </label>
        <button type="button" className="btn btn-pri" onClick={load} disabled={loading}>
          {loading ? "Loading\u2026" : "Refresh"}
        </button>
      </div>
      {err && (
        <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>
          {err}
        </div>
      )}
      {!err && !loading && (
        <p style={{ fontSize: 13, color: "var(--ink3)", marginBottom: 12 }}>
          {s.total || 0} tasks &#183; <strong style={{ color: "#c2410c" }}>{s.delayed || 0} delayed</strong>
          {" \u00b7 "}
          <strong style={{ color: "#15803d" }}>{s.on_time || 0} on time</strong>
          {" \u00b7 "}
          {s.pending || 0} not done yet
        </p>
      )}
      {loading ? (
        <Loading />
      ) : (
        <div style={{ overflowX: "auto" }}>
          <table className="data-table" style={{ width: "100%", minWidth: 900, borderCollapse: "collapse", fontSize: 13 }}>
            <thead>
              <tr style={{ background: "#1f2937", color: "#fff", textAlign: "left" }}>
                <th style={{ padding: "10px 8px" }}>SR</th>
                <th style={{ padding: "10px 8px" }}>Employee</th>
                <th style={{ padding: "10px 8px" }}>Task description</th>
                <th style={{ padding: "10px 8px" }}>Task type</th>
                <th style={{ padding: "10px 8px" }}>Accepted</th>
                <th style={{ padding: "10px 8px" }}>Marked done</th>
                <th style={{ padding: "10px 8px" }}>Due</th>
                <th style={{ padding: "10px 8px" }}>Delay?</th>
                <th style={{ padding: "10px 8px" }}>Status</th>
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 ? (
                <tr>
                  <td colSpan={9} style={{ padding: 24, textAlign: "center", color: "#888" }}>
                    No MDO Office Work tasks in this range
                  </td>
                </tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id} style={{ borderBottom: "1px solid #e5e7eb", background: r.delay ? "#fff7ed" : undefined }}>
                    <td style={{ padding: "10px 8px", textAlign: "center" }}>{r.sr}</td>
                    <td style={{ padding: "10px 8px", fontWeight: 600 }}>{r.employee}</td>
                    <td style={{ padding: "10px 8px", maxWidth: 280 }}>{r.description}</td>
                    <td style={{ padding: "10px 8px" }}>{r.task_type}</td>
                    <td style={{ padding: "10px 8px", whiteSpace: "nowrap" }}>{r.accepted_label}</td>
                    <td style={{ padding: "10px 8px", whiteSpace: "nowrap" }}>{r.done_label}</td>
                    <td style={{ padding: "10px 8px", whiteSpace: "nowrap" }}>{r.due_label}</td>
                    <td style={{ padding: "10px 8px", fontWeight: 700, color: r.delay ? "#c2410c" : "#15803d" }}>
                      {r.delay ? `Yes \u2014 ${r.delay_label}` : r.delay_label}
                    </td>
                    <td style={{ padding: "10px 8px" }}>{r.status}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}

function isPcLikeRole(value) {
  const blob = String(value || "").toLowerCase();
  if (!blob) return false;
  return (
    /process controller/.test(blob) ||
    /\bpc\b/.test(blob) ||
    /\bbeena\b/.test(blob) ||
    /mdo office/.test(blob) ||
    /engineer office/.test(blob)
  );
}

const BASE_NAV = [
  { key: "attendance", label: "Attendance Report", icon: Ico.attendance },
  { key: "attendance-log", label: "Attendance Log", icon: Ico.log },
  { key: "engineer-excel", label: "Employee Report", icon: Ico.excel },
  { key: "employee-summary", label: "Employee Summary", icon: Ico.navUsers },
  { key: "employee-percent", label: "Employee Percentage", icon: Ico.navPie },
  { key: "employee-overall", label: "Employee Overall Report", icon: Ico.navAward },
  { key: "dpr", label: "Daily Report (DPR)", icon: Ico.dpr },
  { key: "employee-dpr", label: "Emp Wise DPR", icon: Ico.dpr, pcOnly: true },
  { key: "wpr-report", label: "WPR Report", icon: Ico.navBars, pcOnly: true },
  { key: "svr-report", label: "SVR Report", icon: Ico.navPin, pcOnly: true },
  { key: "site-report", label: "Site Visit Report", icon: Ico.navBuilding },
  { key: "my-reports", label: "My Reports", icon: Ico.navFolder },
  { key: "weekly-plan", label: "Weekly Plan", icon: Ico.navListCheck, pcOnly: true },
  { key: "task-delay", label: "Task Delay Report", icon: Ico.navAlert, restricted: "chirag_only" },
  { key: "add-files", label: "Upload Files", icon: Ico.addDrawing },
  { key: "all-drawings", label: "All Drawings", icon: Ico.allDrawings },
  { key: "apply-employee-leave", label: "Apply Employee Leave", icon: Ico.apply, pcOnly: true },
  { key: "proxy-request", label: "Leave Approvals", icon: Ico.proxy },
];

function getNavItems(user) {
  const isPc = (
    isPcLikeRole(user?.role) ||
    isPcLikeRole(user?.designation) ||
    isPcLikeRole(user?.department) ||
    isPcLikeRole(user?.site_role) ||
    /beena/i.test(`${user?.name || ""} ${user?.user_name || ""}`) ||
    /mdo office|engineer office/i.test(`${user?.department || ""} ${user?.role || ""} ${user?.designation || ""}`)
  );

  return BASE_NAV.filter((n) => {
    if (!n.pcOnly) return true;
    return isPc;
  });
}

// Mix a #rrggbb color toward white by `amount` (0\u20131).
function lightenHex(hex, amount) {
  const n = parseInt(String(hex).replace("#", ""), 16);
  const mix = (c) => Math.round(c + (255 - c) * amount);
  const parts = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => mix(c).toString(16).padStart(2, "0"));
  return `#${parts.join("")}`;
}

// One distinct colour per sidebar item. Used for the icon, and for the text on hover/active.
const NAV_COLORS = {
  attendance: "#2563eb",
  "attendance-log": "#0891b2",
  "engineer-excel": "#059669",
  "employee-summary": "#d97706",
  "employee-percent": "#7c3aed",
  "employee-overall": "#be185d",
  dpr: "#16a34a",
  "employee-dpr": "#15803d",
  "wpr-report": "#0d9488",
  "svr-report": "#ea580c",
  "site-report": "#b45309",
  "my-reports": "#65a30d",
  "weekly-plan": "#4f46e5",
  "task-delay": "#dc2626",
  "add-files": "#ca8a04",
  "all-drawings": "#0ea5e9",
  "apply-employee-leave": "#db2777",
  "proxy-request": "#1e3a8a",
};

const LEAVE_TYPES = [
  "Casual Leave", "Compensatory Leave", "Earned Leave",
  "Maternity Leave", "Paternity Leave", "Sick Leave", "Unpaid Leave",
];
export function deriveLeaveStatus(levelApproved, headApproved) {
  if (levelApproved === false || headApproved === false) return "rejected";
  if (levelApproved === true && headApproved === true) return "approved";
  return "pending";
}

export function mergeRejectionReason(existing, slot, by, reason) {
  const arr = Array.isArray(existing) ? existing.filter((r) => r.slot !== slot) : [];
  arr.push({ slot, by, reason, at: new Date().toISOString() });
  return arr;
}
function isLeaveFullyApproved(leave) {
  const proxyDone = !leave.proxy_user_name || leave.proxy_approved === true;
  if (!proxyDone) return false;
  const hasChain = !!(leave.level_approver_user_name || leave.head_approver_user_name);
  if (hasChain) {
    const levelDone = !leave.level_approver_user_name || leave.level_approved === true;
    const headDone = !leave.head_approver_user_name || leave.head_approved === true;
    return levelDone && headDone;
  }
  return leave.admin_approved === true;
}

async function transferTasksToProxy(leave, showToast) {
  if (!leave.proxy_user_name || !leave.from_date || !leave.to_date) return;
  const { data: tasksToMove, error } = await supabase
    .from("tasks")
    .select("id, title")
    .eq("assigned_to", leave.user_name)
    .neq("status", "completed")
    .gte("due_date", leave.from_date)
    .lte("due_date", leave.to_date);
  if (error || !tasksToMove?.length) return;
  const ids = tasksToMove.map((t) => t.id);
  await supabase.from("tasks").update({ assigned_to: leave.proxy_user_name }).in("id", ids);
  showToast?.(
    `${tasksToMove.length} task${tasksToMove.length > 1 ? "s" : ""} transferred to you for the leave period.`,
  );
}
function ProxyLeaveApproval({ user }) {
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [updatingId, setUpdatingId] = useState(null);
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectReason, setRejectReason] = useState("");
  const [toast, setToast] = useState(null);

  const showToast = (msg) => { setToast(msg); setTimeout(() => setToast(null), 4000); };

  const fetchLeaves = useCallback(async () => {
  setLoading(true);
  const { data, error } = await supabase
    .from("leaves")
    .select("*")
    .eq("proxy_user_name", user.user_name)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("ProxyLeaveApproval fetch error:", error);
  }

  console.log("Fetched leaves for proxy", user.user_name, data);
  setLeaves(data || []);
  setLoading(false);
}, [user.user_name]);
  useEffect(() => { fetchLeaves(); }, [fetchLeaves]);

  const approve = async (leave) => {
    setUpdatingId(leave.id);
    const { error } = await supabase  
      .from("leaves")
      .update({ proxy_approved: true })
      .eq("id", leave.id);
    setUpdatingId(null);
    if (error) return showToast("Failed: " + error.message);
    const updated = { ...leave, proxy_approved: true };
    setLeaves((prev) => prev.map((l) => (l.id === leave.id ? updated : l)));
    showToast("Leave approved.");
    if (isLeaveFullyApproved(updated)) {
      await transferTasksToProxy(updated, showToast);
    }
  };

  const openReject = (leave) => { setRejectTarget(leave); setRejectReason(""); };

  const confirmReject = async () => {
    if (!rejectReason.trim() || !rejectTarget) return;
    setUpdatingId(rejectTarget.id);
    const merged = mergeRejectionReason(
      rejectTarget.rejection_reason, "proxy", user.name, rejectReason.trim(),
    );
    const { error } = await supabase
      .from("leaves")
      .update({ proxy_approved: false, rejection_reason: merged })
      .eq("id", rejectTarget.id);
    setUpdatingId(null);
    if (error) { showToast("Failed: " + error.message); setRejectTarget(null); return; }
    setLeaves((prev) =>
      prev.map((l) => (l.id === rejectTarget.id ? { ...l, proxy_approved: false, rejection_reason: merged } : l)),
    );
    setRejectTarget(null);
    showToast("Leave rejected.");
  };

  if (loading) return <Loading />;

  const pending = leaves.filter((l) => l.proxy_approved === null || l.proxy_approved === undefined);
  const actioned = leaves.filter((l) => l.proxy_approved === true || l.proxy_approved === false);

  return (
    <div>
      {leaves.length === 0 ? (
        <div className="empty-state">
          <div className="empty-ico">{Ico.leave}</div>
          <div className="empty-title">No leave requests routed to you</div>
          <div className="empty-sub">You haven't been selected as a proxy for anyone's leave yet.</div>
        </div>
      ) : (
        <div className="lv-list">
          {[...pending, ...actioned].map((l) => {
            const days = l.from_date && l.to_date
              ? Math.ceil((new Date(l.to_date) - new Date(l.from_date)) / 86400000) + 1
              : null;
            const isPending = l.proxy_approved === null || l.proxy_approved === undefined;
            return (
              <div key={l.id} className="lv-item" style={{ flexDirection: "column", alignItems: "stretch", gap: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 10 }}>
                  <div>
                    <div className="lv-type">{l.name || l.user_name}</div>
                    <div className="lv-dates">
                      {l.leave_type} &#183; {fmtD(l.from_date)} &#8594; {fmtD(l.to_date)}
                      {days && <> &#183; <strong>{days} day{days > 1 ? "s" : ""}</strong></>}
                    </div>
                    {l.reason && <div className="lv-reason">"{l.reason}"</div>}
                  </div>
                  <span className={`badge ${l.proxy_approved === true ? "badge-green" : l.proxy_approved === false ? "badge-red" : "badge-amber"}`}>
                    {l.proxy_approved === true ? "Approved" : l.proxy_approved === false ? "Rejected" : "Pending"}
                  </span>
                </div>
                {isPending ? (
                  <div style={{ display: "flex", gap: 8 }}>
                    <button className="btn btn-pri" style={{ flex: 1 }} disabled={updatingId === l.id} onClick={() => approve(l)}>
                      {updatingId === l.id ? "Saving\u2026" : "Approve"}
                    </button>
                    <button className="btn btn-red" style={{ flex: 1 }} disabled={updatingId === l.id} onClick={() => openReject(l)}>
                      Reject
                    </button>
                  </div>
                ) : (
                  <div style={{ fontSize: 12, color: "var(--ink2)" }}>
                    {l.proxy_approved ? "\u2713 You approved this \u2014 their tasks will be covered by you." : "\u2717 You rejected this."}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {rejectTarget && (
        <div onClick={() => !updatingId && setRejectTarget(null)} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(15,13,10,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--surface)", borderRadius: 14, width: "100%", maxWidth: 400, padding: 24, border: "1px solid var(--line)" }}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 12 }}>Reject this leave?</div>
            <textarea
              className="finput" rows={3} placeholder="Reason for rejection&#8230;"
              value={rejectReason} onChange={(e) => setRejectReason(e.target.value)}
              style={{ marginBottom: 16 }}
            />
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn btn-out" style={{ flex: 1 }} onClick={() => setRejectTarget(null)}>Cancel</button>
              <button className="btn btn-red" style={{ flex: 1 }} disabled={!rejectReason.trim() || !!updatingId} onClick={confirmReject}>
                Confirm Reject
              </button>
            </div>
          </div>
        </div>
      )}

      {toast && (
        <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 9999, padding: "12px 18px", borderRadius: 10, fontSize: 13, fontWeight: 700, background: "#f0fdf4", color: "var(--green)", border: "1.5px solid #bbf7d0" }}>
          {toast}
        </div>
      )}
    </div>
  );
} 
// MDO leaves skip the site-role chain entirely and go straight to
// whichever user_details row has role = "Admin".
function isSiteDepartmentEmployee(employee) {
  const department = String(employee?.department || "").trim().toLowerCase();
  const role = String(employee?.designation || employee?.role || "").trim().toLowerCase();
  return department.includes("site") || /(^|\b)(jr\.? ?site engineer|site engineer|site incharge|site coordinator|project head|team leader)(\b|$)/.test(`${department} ${role}`);
}

function isClientOrInactiveEmployee(employee) {
  const role = `${employee?.role || ""} ${employee?.designation || ""}`.trim().toLowerCase();
  const department = String(employee?.department || "").trim().toLowerCase();
  const status = String(employee?.status || "").trim().toLowerCase();
  return (
    employee?.is_active === false ||
    ["inactive", "disabled", "terminated"].includes(status) ||
    /\bclient\b/.test(role) ||
    /\bclient\b/.test(department)
  );
}

function ApplyEmployeeLeave({ user, activeSites }) {
  const empty = {
    employee_id: "",
    leave_type: "",
    from_date: "",
    to_date: "",
    reason: "",
    half_day_period: "",
    buddy_id: "",
    site_name: "",
  };
  const [form, setForm] = useState(empty);
  const [employees, setEmployees] = useState([]);
  const [buddyCandidates, setBuddyCandidates] = useState([]);
  const [departmentFilter, setDepartmentFilter] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [planLeave, setPlanLeave] = useState(null);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState(null);
  const [invalidFields, setInvalidFields] = useState([]);
  const [balance, setBalance] = useState(null);
  const [balanceLoading, setBalanceLoading] = useState(false);
  const [chain, setChain] = useState(null);
  const [chainLoading, setChainLoading] = useState(false);
  const set = (key, value) => setForm((prev) => ({ ...prev, [key]: value }));

  useEffect(() => {
    (async () => {
      const [{ data: users }, { data: siteUsers }] = await Promise.all([
        fromMaybe("users", (q) => q.select("id, username, full_name, department, department_id, designation, role, is_active, site_name, site_names")),
        fromMaybe("site_user_details", (q) => q.select("id, username, name, role, department, site_name, site_names, status")),
      ]);
      const merged = new Map();
      const usersByUsername = new Map(
        (users || [])
          .filter((row) => row?.username)
          .map((row) => [row.username.toLowerCase(), row])
      );
      (siteUsers || []).forEach((row) => {
        if (!row?.username) return;
        const account = usersByUsername.get(row.username.toLowerCase());
        if (isClientOrInactiveEmployee(row) || isClientOrInactiveEmployee(account)) return;
        merged.set(row.username.toLowerCase(), {
          id: row.id,
          username: row.username,
          name: row.name || row.username,
          department: row.department || "",
          designation: row.role || "",
          role: row.role || "",
          site_name: row.site_name,
          site_names: row.site_names,
          source: "site",
        });
      });
      (users || []).forEach((row) => {
        if (!row?.username || isClientOrInactiveEmployee(row)) return;
        const key = row.username.toLowerCase();
        const old = merged.get(key);
        merged.set(key, {
          ...old,
          id: row.id || old?.id,
          username: row.username,
          name: row.full_name || old?.name || row.username,
          department: row.department || old?.department || "",
          department_id: row.department_id,
          designation: row.designation || old?.designation || "",
          role: row.role || old?.role || "",
          site_name: row.site_name || old?.site_name,
          site_names: row.site_names || old?.site_names,
          source: old?.source || "office",
        });
      });
      setEmployees(
        [...merged.values()]
          .filter((row) => !isClientOrInactiveEmployee(row))
          .sort((a, b) => a.name.localeCompare(b.name))
      );
      setLoading(false);
    })();
  }, []);

  const departments = useMemo(
    () => [...new Set(employees.map((row) => row.department).filter(Boolean))]
      .sort((a, b) => a.localeCompare(b)),
    [employees]
  );
  const filteredEmployees = useMemo(
    () => departmentFilter
      ? employees.filter((row) => row.department === departmentFilter)
      : employees,
    [employees, departmentFilter]
  );
  const employee = employees.find((row) => String(row.id) === String(form.employee_id));
  const employeeSites = useMemo(() => {
    if (!employee) return [];
    const values = [];
    if (employee.site_name) values.push(employee.site_name);
    let names = employee.site_names;
    if (typeof names === "string") {
      try { names = JSON.parse(names); } catch { names = names ? [names] : []; }
    }
    if (Array.isArray(names)) values.push(...names);
    return filterActiveSiteNames([...new Set(values.filter(Boolean))], activeSites);
  }, [employee, activeSites]);
  const isSiteLeave = isSiteDepartmentEmployee(employee);
  const applicantRole = employee?.designation || employee?.role || "";
  const isHalfDay = !!form.half_day_period;

  useEffect(() => {
    if (employee && !employeeSites.includes(form.site_name)) {
      setForm((prev) => ({ ...prev, site_name: employeeSites[0] || "" }));
    }
  }, [employee, employeeSites, form.site_name]);

  useEffect(() => {
    (async () => {
      if (!employee) {
        setBuddyCandidates([]);
        setChain(null);
        setBalance(null);
        setBalanceLoading(false);
        setChainLoading(false);
        return;
      }
      setErr("");
      setBalance(null);
      setBalanceLoading(true);
      api(`/leaves/proxy-balance?applicant_id=${encodeURIComponent(employee.id)}`)
        .then(setBalance)
        .catch((error) => setErr(error.message || "Could not load employee leave balance"))
        .finally(() => setBalanceLoading(false));
      if (isSiteLeave) {
        setBuddyCandidates([]);
        const site = form.site_name || employeeSites[0] || "";
        if (!site) {
          setChain(null);
          setChainLoading(false);
          return;
        }
        setChainLoading(true);
        resolveApprovalChain(supabase, site, applicantRole, employee.username)
          .then(setChain)
          .catch((error) => setErr(error.message || "Could not determine site leave approvers"))
          .finally(() => setChainLoading(false));
      } else {
        setChain(null);
        setChainLoading(false);
        setBuddyCandidates([]);
        setErr("");
        try {
          const buddies = await api(`/leaves/proxy-buddies?applicant_id=${encodeURIComponent(employee.id)}`);
          const candidates = Array.isArray(buddies) ? buddies : [];
          setBuddyCandidates(candidates);
          if (form.buddy_id && !candidates.some((row) => String(row.id) === String(form.buddy_id))) {
            setForm((prev) => ({ ...prev, buddy_id: "" }));
          }
        } catch (error) {
          setBuddyCandidates([]);
          setErr(error.message || "Could not load buddy list");
        }
      }
    })();
  }, [employee, isSiteLeave, applicantRole, form.site_name, employeeSites.join("|")]);

  const showToast = (message) => {
    setToast(message);
    setTimeout(() => setToast(null), 4500);
  };
  const days =
    form.from_date && form.to_date && new Date(form.to_date) >= new Date(form.from_date)
      ? Math.ceil((new Date(form.to_date) - new Date(form.from_date)) / 86400000) + 1
      : null;
  const requestedDays = isHalfDay ? 0.5 : days;

  const submit = async () => {
    const missing = [];
    if (!employee) missing.push("Employee");
    if (!form.from_date) missing.push("From Date");
    if (!form.to_date) missing.push("To Date");
    if (!form.reason.trim()) missing.push("Reason");
    if (isSiteLeave) {
      if (!form.leave_type) missing.push("Leave Type");
      if (!form.site_name) missing.push("Site");
    } else if (!form.buddy_id) {
      missing.push("Buddy");
    }
    if (missing.length) {
      setInvalidFields(missing);
      showToast(`Please fill: ${missing.join(", ")}`);
      return;
    }
    if (form.to_date < form.from_date) {
      showToast("To Date cannot be before From Date");
      return;
    }
    if (isSiteLeave && balance && requestedDays && requestedDays > balance.remaining && form.leave_type !== "Unpaid Leave") {
      showToast(`Insufficient leave balance: ${balance.remaining} available, ${requestedDays} requested.`);
      setErr(`You only have ${balance.remaining} leave${balance.remaining === 1 ? "" : "s"} available.`);
      return;
    }

    setBusy(true);
    setErr("");
    if (isSiteLeave) {
      const site = form.site_name;
      const c = chain || await resolveApprovalChain(supabase, site, applicantRole, employee.username);
      const { levelApproved: initialLevel, headApproved: initialHead } =
        getInitialSiteLeaveApproval(c);
      const { error } = await supabase.from("site_leaves").insert({
        user_name: employee.username,
        name: employee.name,
        leave_type: form.leave_type,
        from_date: form.from_date,
        to_date: form.to_date,
        is_half_day: isHalfDay,
        half_day_period: form.half_day_period || null,
        reason: form.reason.trim(),
        site_name: site,
        level_approver_user_name: c.levelApprover?.username || null,
        level_approver_role: c.levelApprover?.role || null,
        level_approver_name: c.levelApprover?.name || null,
        level_approved: initialLevel,
        head_approver_user_name: c.headApprover?.username || null,
        head_approver_role: c.headApprover?.role || null,
        head_approver_name: c.headApprover?.name || null,
        head_approved: initialHead,
        status: deriveLeaveStatus(initialLevel, initialHead),
      });
      setBusy(false);
      if (error) { setErr(error.message); return; }
      try {
        await api("/leaves/site-notify", {
          method: "POST",
          body: JSON.stringify({
            applicant_name: employee.name,
            from_date: form.from_date,
            to_date: form.to_date,
            reason: form.reason.trim(),
            site_name: site,
            level_approver_username: c.levelApprover?.username,
            head_approver_username: c.headApprover?.username,
          }),
        });
      } catch (_) {}
    } else {
      let created = null;
      try {
        created = await api("/leaves/proxy-apply", {
          method: "POST",
          body: JSON.stringify({
            applicant_id: employee.id,
            from_date: form.from_date,
            to_date: form.to_date,
            is_half_day: isHalfDay,
            half_day_period: form.half_day_period || null,
            reason: form.reason.trim(),
            buddy_id: form.buddy_id,
          }),
        });
      } catch (requestError) {
        setBusy(false);
        setErr(requestError.message || "Could not submit leave");
        return;
      }
      setBusy(false);
      // Same task plan popup as the office portal (buddy / hold / reschedule)
      if (created?.id) {
        setPlanLeave(created);
        return;
      }
    }
    setSubmitted(true);
  };

  if (loading) return <Loading />;
  if (submitted) {
    return (
      <div className="success-state">
        <div className="success-ico">{Ico.check}</div>
        <div className="success-title">Employee Leave Submitted</div>
        <div className="success-sub">The leave request has been submitted using the employee's standard workflow.</div>
        <button className="btn btn-pri" onClick={() => { setSubmitted(false); setForm(empty); setInvalidFields([]); }}>
          Apply Another
        </button>
      </div>
    );
  }

  return (
    <div>
      {planLeave && (
        <LeaveTaskPlanModal
          leave={planLeave}
          onClose={() => {
            setPlanLeave(null);
            setSubmitted(true);
          }}
        />
      )}
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{Ico.info} {err}</div>}
      <div className="grid2">
        <div className="fgroup col2">
          <label className="flabel">Filter by Department</label>
          <select
            className="finput"
            value={departmentFilter}
            onChange={(e) => {
              const nextDepartment = e.target.value;
              setDepartmentFilter(nextDepartment);
              if (form.employee_id && !employees.some((row) =>
                String(row.id) === String(form.employee_id) &&
                (!nextDepartment || row.department === nextDepartment)
              )) {
                set("employee_id", "");
                set("buddy_id", "");
              }
            }}
          >
            <option value="">All departments</option>
            {departments.map((department) => <option key={department}>{department}</option>)}
          </select>
        </div>
        <div className="fgroup col2">
          <label className="flabel">Employee <span className="req">*</span></label>
          <select className="finput" value={form.employee_id} onChange={(e) => set("employee_id", e.target.value)}>
            <option value="">Select employee&#8230;</option>
            {filteredEmployees.map((row) => (
              <option key={`${row.username}-${row.id}`} value={row.id}>{row.name} &#8212; {row.department || "No Department"}</option>
            ))}
          </select>
        </div>
        {employee && (
          <div
            className="col2"
            style={{
              background: "#eff6ff",
              border: "1px solid #bfdbfe",
              borderRadius: 9,
              padding: "10px 14px",
              fontSize: 13,
              fontWeight: 700,
              color: "#1d4ed8",
            }}
          >
            {balanceLoading
              ? "Loading employee leave balance\u2026"
              : balance?.type === "site"
                ? balance.applicable
                  ? `${balance.remaining} site leave${balance.remaining === 1 ? "" : "s"} available (${balance.broughtForward} carried over + ${balance.quotaPerMonth} this month \u2212 ${balance.thisMonthUsed} used)`
                  : "Leave balance is not tracked for this site role."
                : balance
                  ? `${balance.available} leave day${balance.available === 1 ? "" : "s"} available${balance.fy_label ? ` (${balance.fy_label})` : ""}`
                  : "Leave balance is unavailable."
            }
          </div>
        )}
        {employee && isSiteLeave && (
          <>
            <div
              className="col2"
              style={{
                background: "#eff6ff",
                border: "1px solid #bfdbfe",
                borderRadius: 9,
                padding: "10px 14px",
                fontSize: 13,
                color: "#1d4ed8",
              }}
            >
              <strong>Site leave approvers:</strong>{" "}
              {chainLoading
                ? "Finding approvers\u2026"
                : !chain?.levelApprover && !chain?.headApprover
                  ? "No approver is configured; this leave will remain pending."
                : chain?.autoApproved
                  ? "This employee is a site head; the leave will be auto-approved."
                  : [chain?.levelApprover, chain?.headApprover]
                    .filter(Boolean)
                    .map((approver) => `${approver.name || approver.username}${approver.role ? ` (${approver.role})` : ""}`)
                    .join(" and ") ||
                    (chain?.requiresLevel
                      ? "The site Co-ordinator and Head (approver names could not be resolved)."
                      : "The site Head (approver name could not be resolved).")}
            </div>
            <div className="fgroup col2">
              <label className="flabel">Leave Type <span className="req">*</span></label>
              <select className="finput" value={form.leave_type} onChange={(e) => set("leave_type", e.target.value)}>
                <option value="">Select leave type&#8230;</option>
                {LEAVE_TYPES.map((type) => <option key={type}>{type}</option>)}
              </select>
            </div>
          </>
        )}
        <div className="fgroup">
          <label className="flabel">From Date <span className="req">*</span></label>
          <input
            type="date"
            className="finput"
            value={form.from_date}
            onChange={(e) => setForm((prev) => ({
              ...prev,
              from_date: e.target.value,
              to_date: prev.half_day_period ? e.target.value : prev.to_date,
            }))}
          />
        </div>
        <div className="fgroup">
          <label className="flabel">To Date <span className="req">*</span></label>
          <input
            type="date"
            className="finput"
            min={form.from_date || undefined}
            value={form.to_date}
            disabled={isHalfDay}
            onChange={(e) => set("to_date", e.target.value)}
          />
        </div>
        {employee && (
          <div className="fgroup col2">
            <label className="flabel" htmlFor="mdo-half-day-period">Day part</label>
            <select
              id="mdo-half-day-period"
              className="finput"
              value={form.half_day_period}
              onChange={(e) => setForm((prev) => ({
                ...prev,
                half_day_period: e.target.value,
                to_date: e.target.value ? prev.from_date : prev.to_date,
              }))}
            >
              <option value="">Full day</option>
              <option value="first_half">1st Half</option>
              <option value="second_half">2nd Half</option>
            </select>
          </div>
        )}
        {requestedDays && (
          <div className="col2" style={{ background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 9, padding: "10px 14px", fontSize: 13, fontWeight: 700, color: "var(--green)" }}>
            {requestedDays} day{requestedDays !== 1 ? "s" : ""} of leave
          </div>
        )}
        <div className="fgroup col2">
          <label className="flabel">Reason <span className="req">*</span></label>
          <textarea className="finput" rows={3} value={form.reason} onChange={(e) => set("reason", e.target.value)} />
        </div>
        {!isSiteLeave && employee && (
          <div className="fgroup col2">
            <label className="flabel">Buddy / Cover Employee <span className="req">*</span></label>
            <select className="finput" value={form.buddy_id} onChange={(e) => set("buddy_id", e.target.value)}>
              <option value="">{buddyCandidates.length ? "Select buddy\u2026" : "No active coworkers found in this department"}</option>
              {buddyCandidates.map((row) => <option key={row.id} value={row.id}>{row.name}</option>)}
            </select>
          </div>
        )}
      </div>
      <div className="act-row">
        <button className="btn btn-out" onClick={() => { setForm(empty); setInvalidFields([]); }}>Reset</button>
        <button className="btn btn-pri" onClick={submit} disabled={busy || !employee}>
          {Ico.send} {busy ? "Submitting\u2026" : "Submit Employee Leave"}
        </button>
      </div>
      {toast && (
        <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 9999, padding: "12px 18px", borderRadius: 10, fontSize: 13, fontWeight: 700, background: "#fef2f2", color: "var(--red)", border: "1.5px solid #fecaca" }}>
          {toast}
        </div>
      )}
    </div>
  );
}

async function findAdminApprover() {
  const { data: fromUsers } = await fromMaybe("users", (q) =>
    q.select("username, full_name, role").ilike("role", "admin").eq("is_active", true).limit(1)
  );
  const u = Array.isArray(fromUsers) ? fromUsers[0] : fromUsers;
  if (u?.username) return { username: u.username, name: u.full_name, role: u.role };
  const { data } = await fromMaybe("user_details", (q) =>
    q.select("username, name, role").ilike("role", "Admin").limit(1)
  );
  const d = Array.isArray(data) ? data[0] : data;
  return d || null;
}
function ApplyLeave({ user }) {
  const empty = { leave_type: "", from_date: "", to_date: "", reason: "", proxy_user_name: "" };
  const [form, setForm] = useState(empty);
  const [proxyCandidates, setProxyCandidates] = useState([]);
  const [submitted, setSubmitted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const [toast, setToast] = useState(null);
  const [invalidFields, setInvalidFields] = useState([]);
  const [admin, setAdmin] = useState(null);
  const [adminLoading, setAdminLoading] = useState(true);
  const set = (k, v) => setForm((p) => ({ ...p, [k]: v }));

  const sites =
    Array.isArray(user.site_names) && user.site_names.length
      ? user.site_names
      : user.site_name
        ? [user.site_name]
        : [];
  const site = sites[0] || "MDO Office";

  const showToast = (msg, ms = 4500) => {
    setToast(msg);
    setTimeout(() => setToast(null), ms);
  };

useEffect(() => {
    setAdminLoading(true);
    findAdminApprover().then(setAdmin).finally(() => setAdminLoading(false));
  }, []);

  useEffect(() => {
    (async () => {
      const { data: users } = await fromMaybe("users", (q) =>
        q.select("username, full_name, department, designation, role, is_active")
      );
      const fromUsers = (users || [])
        .filter((u) => u.is_active !== false && u.username && u.username !== user.user_name)
        .filter((u) => {
          const dept = String(u.department || "").trim().toLowerCase();
          return dept === "mdo office" || dept === "engineer office" || /process controller/i.test(`${u.designation} ${u.role} ${u.department}`);
        })
        .map((u) => ({ username: u.username, name: u.full_name || u.username, department: u.department }));
      if (fromUsers.length) {
        setProxyCandidates(fromUsers.sort((a, b) => (a.name || "").localeCompare(b.name || "")));
        return;
      }
      const { data } = await fromMaybe("user_details", (q) => q.select("username, name, department"));
      const pool = (data || []).filter((u) => {
        const dept = String(u.department || "").trim().toLowerCase();
        return (dept === "mdo office" || dept === "engineer office") && u.username !== user.user_name;
      });
      setProxyCandidates(pool.sort((a, b) => (a.name || "").localeCompare(b.name || "")));
    })();
  }, [user.user_name]);

  const days =
    form.from_date && form.to_date && new Date(form.to_date) >= new Date(form.from_date)
      ? Math.ceil((new Date(form.to_date) - new Date(form.from_date)) / 86400000) + 1
      : null;

const submit = async () => {
  const missing = [];
  if (!form.leave_type) missing.push("Leave Type");
  if (!form.from_date) missing.push("From Date");
  if (!form.to_date) missing.push("To Date");
  if (!form.reason.trim()) missing.push("Reason");
  if (!form.proxy_user_name) missing.push("Proxy");

  if (missing.length) {
    setInvalidFields(missing);
    showToast(`Please fill: ${missing.join(", ")}`);
    setErr("");
    return;
  }

  setInvalidFields([]);
  setBusy(true);
  setErr("");

  const proxyUser = proxyCandidates.find((u) => u.username === form.proxy_user_name);

  const { error } = await supabase.from("leaves").insert({
    user_name: user.user_name,
    name: user.name,
    leave_type: form.leave_type,
    from_date: form.from_date,
    to_date: form.to_date,
    reason: form.reason || null,
    site_name: site,
    admin_approved: null,
    approved_by: null,
    rejection_reason: null,
    status: "Pending",
    proxy_user_name: form.proxy_user_name,
    proxy_name: proxyUser?.name || form.proxy_user_name,
    proxy_approved: null,
  });

  setBusy(false);
  if (error) { setErr(error.message); return; }
  setSubmitted(true);
};
  if (submitted)
    return (
      <div className="success-state">
        <div className="success-ico">{Ico.check}</div>
        <div className="success-title">Leave Application Submitted!</div>
        <div className="success-sub">Your request is pending approval. You'll be notified once reviewed.</div>
        <button className="btn btn-pri" onClick={() => { setSubmitted(false); setForm(empty); }}>
          Apply Another
        </button>
      </div>
    );

  return (
    <div>
      <div className="info-banner" style={{ marginBottom: 20, display: "flex", gap: 8 }}>
        <span>{Ico.info}</span>
        <span>Your leave will be reviewed by an Admin.</span>
      </div>
      {err && <div className="info-banner warn-banner" style={{ marginBottom: 16 }}>{Ico.info} {err}</div>}

      <div className="grid2">
        <div className="fgroup col2">
          <label className="flabel">Leave Type <span className="req">*</span></label>
          <select
            className="finput"
            value={form.leave_type}
            onChange={(e) => { set("leave_type", e.target.value); setInvalidFields((f) => f.filter((x) => x !== "Leave Type")); }}
            style={invalidFields.includes("Leave Type") ? { borderColor: "var(--red)", boxShadow: "0 0 0 3px rgba(220,38,38,.12)" } : undefined}
          >
            <option value="">Select leave type&#8230;</option>
            {LEAVE_TYPES.map((t) => <option key={t}>{t}</option>)}
          </select>
        </div>
        <div className="fgroup">
          <label className="flabel">From Date <span className="req">*</span></label>
          <input type="date" className="finput" value={form.from_date}
            onChange={(e) => { set("from_date", e.target.value); setInvalidFields((f) => f.filter((x) => x !== "From Date")); }}
            style={invalidFields.includes("From Date") ? { borderColor: "var(--red)" } : undefined} />
        </div>
        <div className="fgroup">
          <label className="flabel">To Date <span className="req">*</span></label>
          <input type="date" className="finput" value={form.to_date} min={form.from_date || undefined}
            onChange={(e) => { set("to_date", e.target.value); setInvalidFields((f) => f.filter((x) => x !== "To Date")); }}
            style={invalidFields.includes("To Date") ? { borderColor: "var(--red)" } : undefined} />
        </div>
        {days && (
          <div className="col2" style={{ display: "flex", alignItems: "center", gap: 8, background: "#f0fdf4", border: "1px solid #bbf7d0", borderRadius: 9, padding: "10px 14px", fontSize: 13, fontWeight: 700, color: "var(--green)" }}>
            {days} day{days > 1 ? "s" : ""} of leave
          </div>
        )}
        <div className="fgroup col2">
          <label className="flabel">Reason <span className="req">*</span></label>
          <textarea className="finput" rows={3} placeholder="Briefly describe the reason&#8230;" value={form.reason}
            onChange={(e) => { set("reason", e.target.value); setInvalidFields((f) => f.filter((x) => x !== "Reason")); }}
            style={invalidFields.includes("Reason") ? { borderColor: "var(--red)" } : undefined} />
        </div>
        <div className="fgroup col2">
          <label className="flabel">
            Proxy (covers your tasks while on leave) <span className="req">*</span>
          </label>
          <select
            className="finput"
            value={form.proxy_user_name}
            onChange={(e) => { set("proxy_user_name", e.target.value); setInvalidFields((f) => f.filter((x) => x !== "Proxy")); }}
            style={invalidFields.includes("Proxy") ? { borderColor: "var(--red)" } : undefined}
          >
            <option value="">Select a proxy&#8230;</option>
            {proxyCandidates.map((u) => (
              <option key={u.username} value={u.username}>{u.name}</option>
            ))}
          </select>
          <span style={{ fontSize: 11.5, color: "var(--ink3)" }}>
            Both your proxy and the admin must approve before this leave is confirmed.
            Your pending tasks due during the leave period will be handed to them.
          </span>
        </div>
      </div>
      <div className="act-row">
        <button className="btn btn-out" onClick={() => setForm(empty)}>Reset</button>
        <button className="btn btn-pri" onClick={submit} disabled={busy || adminLoading}>
          {Ico.send} {busy ? "Submitting\u2026" : "Submit Application"}
        </button>
      </div>
      {toast && (
        <div style={{ position: "fixed", bottom: 24, right: 24, zIndex: 9999, padding: "12px 18px", borderRadius: 10, fontSize: 13, fontWeight: 700, background: "#fef2f2", color: "var(--red)", border: "1.5px solid #fecaca" }}>
          {toast}
        </div>
      )}
    </div>
  );
}
function computeLeaveStatus(leave) {
  const s = (leave.status || "").toLowerCase();
  if (leave.admin_approved === false || s === "rejected") return "rejected";
  if (leave.admin_approved === true || s === "approved") return "approved";
  return "pending";
}

function MyLeave({ user, onApply }) {
  const [leaves, setLeaves] = useState([]);
  const [loading, setLoading] = useState(true);
  const [expanded, setExpanded] = useState(null);
  const [leaveWindowNow, setLeaveWindowNow] = useState(() => new Date());
  const [cancellingId, setCancellingId] = useState(null);
  const [confirmLeave, setConfirmLeave] = useState(null);

  useEffect(() => {
    const timer = window.setInterval(() => setLeaveWindowNow(new Date()), 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    (async () => {
      const { data } = await supabase
        .from("leaves")
        .select("*")
        .eq("user_name", user.user_name)
        .order("created_at", { ascending: false });
      setLeaves(data || []);
      setLoading(false);
    })();
  }, [user.user_name]);

const canCancel = (l) => {
  const status = computeLeaveStatus(l);
  return status === 'pending' || (
    status === 'approved' && !leaveTaskWindowHasStarted(l, leaveWindowNow)
  );
};
  const requestCancel = (l, e) => { e.stopPropagation(); setConfirmLeave(l); };

  const confirmCancel = async () => {
    if (!confirmLeave) return;
    if (
      computeLeaveStatus(confirmLeave) === 'approved'
      && leaveTaskWindowHasStarted(confirmLeave, leaveWindowNow)
    ) {
      setConfirmLeave(null);
      return;
    }
    setCancellingId(confirmLeave.id);
    let error = null;
    try {
      await api(`/leaves/${confirmLeave.id}`, { method: "DELETE" });
    } catch (err) {
      error = err;
    }
    setCancellingId(null);
    if (error) { alert("Failed to cancel leave: " + error.message); setConfirmLeave(null); return; }
    setLeaves((prev) => prev.filter((x) => x.id !== confirmLeave.id));
    setConfirmLeave(null);
  };

  const badgeCls = { approved: "badge-green", pending: "badge-amber", rejected: "badge-red" };
  const counts = { total: leaves.length, approved: 0, pending: 0, rejected: 0 };
  leaves.forEach((l) => { const s = computeLeaveStatus(l); if (counts[s] !== undefined) counts[s]++; });
  const confirmLeaveWindowStarted = !!confirmLeave
    && computeLeaveStatus(confirmLeave) === 'approved'
    && leaveTaskWindowHasStarted(confirmLeave, leaveWindowNow);

  const dayCount = (from, to) => (!from || !to ? null : Math.ceil((new Date(to) - new Date(from)) / 86400000) + 1);

  if (loading) return <Loading />;

  return (
    <div>
      <div className="stat-row">
        {[["Total", counts.total, "var(--ink)"], ["Approved", counts.approved, "var(--green)"], ["Pending", counts.pending, "var(--amber)"], ["Rejected", counts.rejected, "var(--red)"]].map(([l, v, c]) => (
          <div key={l} className="stat-card">
            <div className="stat-val" style={{ color: c }}>{v}</div>
            <div className="stat-lbl">{l}</div>
          </div>
        ))}
      </div>

      <div className="lv-list">
        {leaves.length === 0 ? (
          <div className="empty-state">
            <div className="empty-ico">{Ico.leave}</div>
            <div className="empty-title">No leave applications yet</div>
            <div className="empty-sub">Apply for your first leave below.</div>
          </div>
        ) : (
          leaves.map((l) => {
            const status = computeLeaveStatus(l);
            const days = dayCount(l.from_date, l.to_date);
            const isOpen = expanded === l.id;
            const showCancel = canCancel(l);
            const isCancelling = cancellingId === l.id;
            return (
              <div key={l.id} className="lv-item" style={{ flexDirection: "column", alignItems: "stretch", cursor: "pointer", gap: 0 }} onClick={() => setExpanded(isOpen ? null : l.id)}>
                <div style={{ display: "flex", alignItems: "center", gap: 14 }}>
                  <div className="lv-left">
                    <div className="lv-type">{l.leave_type}</div>
                    <div className="lv-dates">
                      {fmtD(l.from_date)} &#8594; {fmtD(l.to_date)}
                      {days && <> &#183; <strong>{days} day{days > 1 ? "s" : ""}</strong></>}
                    </div>
                    {l.reason && <div className="lv-reason">"{l.reason}"</div>}
                  </div>
                  <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-end", gap: 6, flexShrink: 0 }}>
                    <span className={`badge ${badgeCls[status]}`}>{status.charAt(0).toUpperCase() + status.slice(1)}</span>
                    {showCancel && (
                      <button className="btn btn-red btn-sm" onClick={(e) => requestCancel(l, e)} disabled={isCancelling} style={{ marginTop: 8, padding: "5px 10px", fontSize: 10.5 }}>
                        {isCancelling ? "Cancelling\u2026" : "Cancel Leave"}
                      </button>
                    )}
                  </div>
                </div>

                {isOpen && (
                  <div style={{ marginTop: 12, paddingTop: 12, borderTop: "1px solid var(--line)", display: "flex", flexDirection: "column", gap: 6, fontSize: 12.5, color: "var(--ink2)" }}>
                    {l.admin_approved === true && <span style={{ color: "var(--green)" }}>\u2713 Approved{l.approved_by ? ` by ${l.approved_by}` : ""}</span>}
                    {l.admin_approved === false && <span style={{ color: "var(--red)" }}>\u2717 Rejected</span>}
                    {(l.admin_approved === null || l.admin_approved === undefined) && <span style={{ color: "var(--amber2)" }}>Approval Pending</span>}
                    {l.rejection_reason && (
                      <div style={{ background: "#fef2f2", border: "1px solid #fecaca", borderRadius: 8, padding: "8px 12px", color: "var(--red)" }}>
                        <strong>Rejection reason:</strong> {l.rejection_reason}
                      </div>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      <div style={{ marginTop: 16, display: "flex" }}>
        <button className="btn btn-pri" onClick={onApply}>{Ico.plus} Apply New Leave</button>
      </div>

      {confirmLeave && (
        <div onClick={() => !cancellingId && setConfirmLeave(null)} style={{ position: "fixed", inset: 0, zIndex: 9999, background: "rgba(15,13,10,.45)", display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
          <div onClick={(e) => e.stopPropagation()} style={{ background: "var(--surface)", borderRadius: 14, width: "100%", maxWidth: 380, padding: 24, border: "1px solid var(--line)" }}>
            <div style={{ fontSize: 16, fontWeight: 800, marginBottom: 6 }}>Cancel this leave application?</div>
            <div style={{ fontSize: 13, color: "var(--ink2)", marginBottom: 20 }}>
              <strong>{confirmLeave.leave_type}</strong> &#183; {fmtD(confirmLeave.from_date)} &#8594; {fmtD(confirmLeave.to_date)}
              <br />{confirmLeaveWindowStarted
                ? "The approved leave window has started, so it can no longer be cancelled."
                : "This action cannot be undone."}
            </div>
            <div style={{ display: "flex", gap: 10 }}>
              <button className="btn btn-out" style={{ flex: 1 }} onClick={() => setConfirmLeave(null)} disabled={!!cancellingId}>Keep It</button>
              {!confirmLeaveWindowStarted && (
                <button className="btn" style={{ flex: 1, background: "var(--red)", color: "#fff" }} onClick={confirmCancel} disabled={!!cancellingId}>
                  {cancellingId ? "Cancelling\u2026" : "Yes, Cancel"}
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
const fmtD = (d) =>
  d
    ? new Date(d + "T00:00:00").toLocaleDateString("en-IN", {
        day: "numeric",
        month: "short",
        year: "numeric",
      })
    : "\u2014";
function mdoCanSeeWeeklyPlan(user, visMap) {
  if (!visMap || !visMap["weekly-plan"]) return true;
  const row = visMap["weekly-plan"];
  const role = String(user?.role || "").toLowerCase().trim();
  const dept = String(user?.department || "").toLowerCase().trim();
  const desig = String(user?.designation || user?.site_role || "").toLowerCase().trim();
  const blob = `${role} ${dept} ${desig}`;
  const on = (value) => value === true || value === "true" || value === 1;
  if (role === "admin") return on(row.admin);
  if (user?.is_mis_executive || /\bmis\b/.test(`${dept} ${desig}`)) return on(row.mis);
  const head =
    !!user?.is_head ||
    role === "head" ||
    /site incharge|project head|site head/.test(blob);
  if (
    dept === "site engineer" ||
    /site engineer|site incharge|site coordinator|co-?ordinator/.test(blob)
  ) {
    return head ? on(row.site_head) && on(row.site) : on(row.site);
  }
  return on(row.employee);
}

export default function MDOPortal({ onLogout }) {
  const navigate = useNavigate();
  const [user, setUser] = useState(null);
  const [pendingProxyApprovals, setPendingProxyApprovals] = useState(0);
  const [pendingBuddyRequests, setPendingBuddyRequests] = useState(0);
  const [visMap, setVisMap] = useState(null);
  const [activeTab, setActiveTab] = useState("attendance");
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [hoveredNavKey, setHoveredNavKey] = useState(null);
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem("theme");
    if (saved) document.documentElement.setAttribute("data-theme", saved);
    return saved === "dark";
  });
  const [drawingForm, setDrawingForm] = useState({ site_name: "", folder_type_id: "", date: "", files: [], info: "" });
  const [drawingSubmitting, setDrawingSubmitting] = useState(false);
  const [folderTypes, setFolderTypes] = useState([]);
  const [folderTypesLoading, setFolderTypesLoading] = useState(true);
  const [folderTypeError, setFolderTypeError] = useState("");
  const [addingFolderType, setAddingFolderType] = useState(false);
  const [newFolderType, setNewFolderType] = useState("");
  const [folderTypeSaving, setFolderTypeSaving] = useState(false);
  const [uploadMessage, setUploadMessage] = useState("");
  const [allDrawings, setAllDrawings] = useState([]);
  const [loadingDrawings, setLoadingDrawings] = useState(false);
  const [allSites, setAllSites] = useState([]);

  useEffect(() => {
    if (!user?.user_name) return undefined;
    let cancelled = false;
    const loadPendingActions = async () => {
      const [proxyResult, buddyRequests] = await Promise.all([
        supabase
          .from("leaves")
          .select("id")
          .eq("proxy_user_name", user.user_name)
          .is("proxy_approved", null),
        api("/leaves/buddy-requests"),
      ]);
      if (cancelled) return;
      if (proxyResult.error) {
        console.error("Could not load pending proxy leave approvals:", proxyResult.error);
      } else {
        setPendingProxyApprovals(proxyResult.data?.length || 0);
      }
      if (Array.isArray(buddyRequests)) {
        setPendingBuddyRequests(buddyRequests.length);
      } else {
        console.error("Could not load pending buddy requests: unexpected response");
      }
    };
    loadPendingActions().catch((error) => {
      if (!cancelled) console.error("Could not load pending leave actions:", error);
    });
    return () => { cancelled = true; };
  }, [user?.user_name]);

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    const val = next ? "dark" : "light";
    document.documentElement.setAttribute("data-theme", val);
    localStorage.setItem("theme", val);
  };

  const fetchDrawings = useCallback(async (u, siteList) => {
  if (!u) return;
  setLoadingDrawings(true);
  const drawingSites =
    Array.isArray(siteList)
      ? siteList
      : (u.site_names?.length ? u.site_names : u.site_name ? [u.site_name] : []);
  if (!drawingSites.length) {
    setAllDrawings([]);
    setLoadingDrawings(false);
    return;
  }
  let q = supabase.from("drawings").select("*").order("date", { ascending: false });
  q = q.in("site_name", drawingSites);
  const { data, error } = await q;
  if (!error) setAllDrawings(data || []);
  setLoadingDrawings(false);
}, []);

const handleAddFolderType = async () => {
  const name = newFolderType.trim();
  if (!name) return alert("Enter a folder type name.");
  setFolderTypeSaving(true);
  setFolderTypeError("");
  try {
    const { data, error } = await supabase
      .from("site_folder_types")
      .insert({ name })
      .select("id, name")
      .single();
    if (error) throw error;
    setFolderTypes((prev) => [...prev, data].sort((a, b) => a.name.localeCompare(b.name)));
    setDrawingForm((prev) => ({ ...prev, folder_type_id: data.id }));
    setNewFolderType("");
    setAddingFolderType(false);
  } catch (error) {
    setFolderTypeError(error.message || "Could not add folder type.");
  } finally {
    setFolderTypeSaving(false);
  }
};

const handleDrawingSubmit = async () => {
  if (!drawingForm.site_name) return alert("Please select a site.");
  const folderType = folderTypes.find((type) => type.id === drawingForm.folder_type_id);
  if (!folderType) return alert("Please select a folder type.");
  if (!drawingForm.date) return alert("Please select the file date.");
  if (!drawingForm.files.length) return alert("Please attach at least one file.");

  const effectiveDate = drawingForm.date;
  setDrawingSubmitting(true);
  setUploadMessage("");
  try {
    const uploaded = await uploadSiteFiles(supabase, drawingForm.site_name, effectiveDate, drawingForm.files, folderType.name);
    if (folderType.name.trim().toLowerCase() === "drawing") {
      const { error } = await supabase.from("drawings").insert([
        {
          site_name: drawingForm.site_name,
          date: effectiveDate,
          file_urls: uploaded,
          uploaded_by: user.user_name,
        },
      ]);
      if (error) throw error;
      fetchDrawings(user, allSites);
      setUploadMessage(`Drawing files uploaded successfully for ${drawingForm.site_name}.`);
    } else {
      const { error } = await supabase.from("site_documents").insert({
        site_name: drawingForm.site_name,
        folder_type_id: folderType.id,
        folder_type: folderType.name,
        document_date: effectiveDate,
        info: drawingForm.info.trim(),
        file_urls: uploaded,
        uploaded_by: user.user_name,
      });
      if (error) throw error;
      setUploadMessage(`${folderType.name} files uploaded successfully for ${drawingForm.site_name}.`);
    }
    setDrawingForm((previous) => ({ ...previous, files: [] }));
  } catch (err) {
    alert(err.message);
  } finally {
    setDrawingSubmitting(false);
  }
};

  const loadUser = useCallback(async () => {
    let parsed = null;
    try {
      const tf = localStorage.getItem("tf_user");
      if (tf) parsed = JSON.parse(tf);
    } catch { /* ignore */ }
    if (!parsed) {
      try {
        const stored = localStorage.getItem("user");
        if (stored) parsed = JSON.parse(stored);
      } catch { /* ignore */ }
    }
    if (!parsed) return;
    const shaped = {
      id: parsed.id,
      user_name: parsed.user_name || parsed.username,
      name: parsed.name || parsed.full_name,
      department: parsed.department || "",
      role: parsed.designation || parsed.role || "Process Controller",
      designation: parsed.designation || parsed.role || "",
      site_name: parsed.site_name || "",
      site_names: parsed.site_names || null,
    };
    setUser(shaped);

    const uname = shaped.user_name;
    let data = null;
    if (uname) {
      const { data: fromUsers } = await fromMaybe("users", (q) =>
        q.select("site_name, site_names, department, designation, full_name, role").eq("username", uname).maybeSingle()
      );
      const urow = fromUsers && !Array.isArray(fromUsers) ? fromUsers : (fromUsers || [])[0];
      if (urow) {
        data = {
          site_name: urow.site_name,
          site_names: urow.site_names,
          department: urow.department,
          role: urow.designation || urow.role || shaped.role,
          name: urow.full_name,
        };
      }
      if (!data) {
        const { data: fromDetails } = await fromMaybe("user_details", (q) =>
          q.select("site_name, site_names, department, role, name").eq("username", uname).maybeSingle()
        );
        const drow = fromDetails && !Array.isArray(fromDetails) ? fromDetails : (fromDetails || [])[0];
        if (drow) data = drow;
      }
      const { data: assigns } = await fromMaybe("user_site_assignments", (q) =>
        q.select("site_name").eq("user_name", uname)
      );
      const assigned = (assigns || []).map((a) => a.site_name).filter(Boolean);
      if (assigned.length) {
        data = {
          ...(data || {}),
          site_name: data?.site_name || assigned[0],
          site_names: uniqueNamesCaseInsensitive([...sitesOfRow(data), ...assigned]),
        };
      }
    }

    const all = await collectAllSiteNames();
    const ownSites = filterActiveSiteNames(
      uniqueNamesCaseInsensitive(sitesOfRow(data || shaped)),
      all
    );
    const site_names = ownSites.length ? ownSites : all;
    const updated = {
      ...shaped,
      name: data?.name || shaped.name,
      role: data?.role || shaped.role,
      site_name: filterActiveSiteNames([data?.site_name || shaped.site_name], site_names)[0] || site_names[0] || "",
      site_names,
      department: data?.department ?? shaped.department,
    };
    setUser(updated);
    setAllSites(all.length ? all : site_names);
    localStorage.setItem("user", JSON.stringify(updated));
  }, []);
useEffect(() => {
  collectAllSiteNames().then((names) => {
    if (names.length) setAllSites(names);
  });
}, []);
useEffect(() => {
  let cancelled = false;
  const loadFolderTypes = async () => {
    setFolderTypesLoading(true);
    setFolderTypeError("");
    const { data, error } = await supabase.from("site_folder_types").select("id, name").order("name");
    if (cancelled) return;
    if (error) setFolderTypeError(`Could not load folder types: ${error.message}`);
    else setFolderTypes(data || []);
    setFolderTypesLoading(false);
  };
  loadFolderTypes();
  return () => { cancelled = true; };
}, []);
  useEffect(() => {
    let cancelled = false;
    const loadVis = async () => {
      try {
        const data = await api("/master/nav-visibility");
        if (!cancelled && data?.map) setVisMap(data.map);
      } catch {
        /* keep the last map */
      }
    };
    loadVis();
    const onFocus = () => loadVis();
    window.addEventListener("focus", onFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", onFocus);
    };
  }, []);

  useEffect(() => {
    loadUser();
    const onResize = () => {
      if (window.innerWidth <= 768) setSidebarOpen(false);
    };
    onResize();
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [loadUser]);

  // \u2190 add it here
  useEffect(() => {
    if (user) fetchDrawings(user, allSites);
  }, [user, allSites, fetchDrawings]);

  if (!user) {
    return (
      <div className="loading" style={{ minHeight: "100vh" }}>
        <div className="spinner" />
        <span>Loading user&#8230;</span>
      </div>
    );
  }

  const ownSites = filterActiveSiteNames(uniqueNamesCaseInsensitive(
    Array.isArray(user.site_names) && user.site_names.length
      ? user.site_names
      : user.site_name
        ? [user.site_name]
        : []
  ), allSites).sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base" }));
  const sites = ownSites.length ? ownSites : allSites;
  const NAV = getNavItems(user).filter((n) => {
    if (n.restricted === "chirag_only" && !canSeeMdoTaskDelayReport(user)) return false;
    if (n.key === "weekly-plan" && !mdoCanSeeWeeklyPlan(user, visMap)) return false;
    return true;
  });
  const activeItem = NAV.find((n) => n.key === activeTab);

  return (
    <div>
      <Navbar
        onMenuToggle={() => setSidebarOpen((p) => !p)}
        menuOpen={sidebarOpen}
        onLogout={onLogout}
        actionReminder={pendingProxyApprovals + pendingBuddyRequests > 0 ? {
          count: pendingProxyApprovals + pendingBuddyRequests,
          message: [
            pendingProxyApprovals > 0 && `${pendingProxyApprovals} leave ${pendingProxyApprovals === 1 ? "approval" : "approvals"}`,
            pendingBuddyRequests > 0 && `${pendingBuddyRequests} buddy ${pendingBuddyRequests === 1 ? "request" : "requests"}`,
          ].filter(Boolean).join(" and ") + " need your attention.",
          onAction: () => {
            if (pendingProxyApprovals > 0) setActiveTab("proxy-request");
            else navigate("/app?view=buddyrequests");
          },
        } : undefined}
      />

      <div className="body">
        {sidebarOpen && window.innerWidth <= 768 && (
          <button className="sb-backdrop" onClick={() => setSidebarOpen(false)} aria-label="Close sidebar" />
        )}

        <aside className={`site-sidebar${sidebarOpen ? " open" : " closed"}`}>
          <div style={{ padding: "14px 14px 6px", fontSize: 11, fontWeight: 800, letterSpacing: ".08em", color: "var(--ink3)", textTransform: "uppercase" }}>
            MDO Office Portal
          </div>
          <nav
            className="snav"
            style={{
              display: "flex",
              flexDirection: "column",
              flex: "1 1 auto",
              minHeight: 0,
              overflowY: "auto",
              overflowX: "hidden",
            }}
          >
          {NAV.map((n) => {
            const color = NAV_COLORS[n.key] || "#2563eb";
            // Dark theme: the dark accent colors vanish on the dark sidebar, so lift them.
            const shown = isDark ? lightenHex(color, 0.45) : color;
            const highlighted = activeTab === n.key || hoveredNavKey === n.key;
            return (
              <button
                key={n.key}
                className={`sni mdo-nav-item${activeTab === n.key ? " act" : ""}${highlighted ? " mdo-nav-highlighted" : ""}`}
                onClick={() => {
                  setActiveTab(n.key);
                  if (window.innerWidth <= 999) setSidebarOpen(false);
                  const run = () => {
                    window.scrollTo(0, 0);
                    document.documentElement.scrollTop = 0;
                    document.body.scrollTop = 0;
                    const main = document.querySelector(".main");
                    if (main) main.scrollTop = 0;
                  };
                  requestAnimationFrame(() => {
                    run();
                    window.setTimeout(run, 40);
                  });
                }}
                onMouseEnter={() => setHoveredNavKey(n.key)}
                onMouseLeave={() => setHoveredNavKey(null)}
                style={{
                  display: "flex",
                  alignItems: "center",
                  visibility: "visible",
                  opacity: 1,
                  height: "auto",
                  minHeight: 40,
                  flexShrink: 0,
                  "--mdo-nav-accent": shown,
                }}
              >
                <span className="mdo-nav-icon" style={{ color: shown }}>{n.icon}</span>
                {n.label}
              </button>
            );
          })}
          </nav>

          <button
            type="button"
            className="sni mdo-theme-toggle"
            onClick={toggleTheme}
            onMouseEnter={() => setHoveredNavKey("theme")}
            onMouseLeave={() => setHoveredNavKey(null)}
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              gap: 9,
              visibility: "visible",
              opacity: 1,
              height: "auto",
              minHeight: 40,
              flexShrink: 0,
              width: "calc(100% - 20px)",
              margin: "8px 10px 10px",
              background:
                hoveredNavKey === "theme"
                  ? "rgba(217, 119, 6, 0.12)"
                  : "var(--surface)",
              color: hoveredNavKey === "theme" ? "#d97706" : undefined,
              borderTop: "1px solid var(--line)",
              zIndex: 2,
            }}
            title={isDark ? "Switch to light mode" : "Switch to dark mode"}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 9 }}>
              {isDark ? Ico.theme : Ico.moon}
              {isDark ? "Light Mode" : "Dark Mode"}
            </span>
            <span
              aria-hidden
              style={{
                width: 36,
                height: 20,
                borderRadius: 11,
                background: isDark ? "var(--amber, #d97706)" : "var(--line2, #e5e7eb)",
                position: "relative",
                flexShrink: 0,
                transition: "background .2s",
              }}
            >
              <span
                style={{
                  width: 14,
                  height: 14,
                  borderRadius: "50%",
                  background: "#fff",
                  position: "absolute",
                  top: 3,
                  left: isDark ? 19 : 3,
                  transition: "left .2s",
                  boxShadow: "0 1px 3px rgba(0,0,0,.25)",
                }}
              />
            </span>
          </button>
        </aside>

        <main className="main">
          <div className="card">
            <div className="card-hdr">
              <div className="card-ico">{activeItem?.icon}</div>
              <span className="card-title">{activeItem?.label}</span>
            </div>

            <div className="info-banner" style={{ marginBottom: 20 }}>
              {user.name} &#183; Access to <strong>{sites.length}</strong> site{sites.length !== 1 ? "s" : ""}
            </div>
                                                  
            {activeTab === "attendance" ? (
              <AttendanceReport sites={sites} />
            ) : activeTab === "attendance-log" ? (
              <AttendanceLog sites={sites} />
            ) : activeTab === "engineer-excel" ? (
              <EngineerExcelReport sites={sites} />
            ) : activeTab === "employee-summary" ? (
              <EmployeeAttendanceSummary sites={sites} />
            ) : activeTab === "employee-percent" ? (
              <EmployeePercentageReport sites={sites} />
            ) : activeTab === "employee-overall" ? (
              <EmployeeOverallReport />
            ) : activeTab === "dpr" ? (
              <DprSheetReport sites={sites} siteWise />
            ) : activeTab === "employee-dpr" ? (
              <DprSheetReport sites={sites} employeeWise />
            ) : activeTab === "site-report" ? (
              <SiteReport user={user} />
            ) : activeTab === "my-reports" ? (
              <MyReports user={user} />
            ) : activeTab === "svr-report" ? (
              <SvrReport />
            ) : activeTab === "wpr-report" ? (
              <WprReport sites={allSites} />
            ) : activeTab === "weekly-plan" && mdoCanSeeWeeklyPlan(user, visMap) ? (
              <WeeklyPlanReportMdo user={user} sites={allSites} />
            ) : activeTab === "task-delay" ? (
              <MdoTaskDelayReport />
            ) : activeTab === "add-files" ? (
              <AddFiles
                sites={allSites}
                folderTypes={folderTypes}
                folderTypesLoading={folderTypesLoading}
                folderTypeError={folderTypeError}
                drawingForm={drawingForm}
                setDrawingForm={setDrawingForm}
                drawingSubmitting={drawingSubmitting}
                addingFolderType={addingFolderType}
                setAddingFolderType={setAddingFolderType}
                newFolderType={newFolderType}
                setNewFolderType={setNewFolderType}
                folderTypeSaving={folderTypeSaving}
                onAddFolderType={handleAddFolderType}
                uploadMessage={uploadMessage}
                onSubmit={handleDrawingSubmit}
              />
            ) : activeTab === "all-drawings" ? (
              <AllDrawings
                drawings={allDrawings}
                loading={loadingDrawings}
                onAddClick={() => setActiveTab("add-files")}
              />
            ) : activeTab === "apply-employee-leave" ? (
              <ApplyEmployeeLeave user={user} activeSites={allSites} />
            ) : activeTab === "proxy-request" ? (
              <ProxyLeaveApproval user={user} />
            ) : (
              null
            )}
          </div>
        </main>
      </div>
    </div>
  );
}