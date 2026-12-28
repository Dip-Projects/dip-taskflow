import { Fragment, useEffect, useRef, useState } from 'react';
import { api } from '../../lib/api';
import { supabase } from '../../lib/supabase';
import { SITE_FILES_BUCKET } from '../../lib/ensureBucket';
import { normalizeSiteName } from '../../lib/siteVisibility';
import { reportDateToISO } from '../../lib/wprDates';
import {
  filterDeliverableSiteQuery,
  loadActiveDeliverableSiteGroups,
  matchesDeliverableSite,
} from './siteDeliverableSiteGroups';
import { dedupeDrawings } from './drawingDedupe';
import './AdminSiteDeliverables.css';

const REPORTS = {
  dpr: {
    label: 'Daily Progress Reports',
    shortLabel: 'DPR',
    table: 'dpr_reports',
    dateColumn: 'date',
    siteColumn: 'site',
    select: 'id, site, engineer, report_type, date, pdf_url, payload, created_at',
  },
  wpr: {
    label: 'Weekly Progress Reports',
    shortLabel: 'WPR',
    table: 'wpr_reports',
    dateColumn: 'report_date',
    siteColumn: 'site_name',
    select: 'id, site_name, engineer_name, report_date, report_number, presentation_url, status, created_at',
  },
  svr: {
    label: 'Site Visit Reports',
    shortLabel: 'SVR',
    table: 'site_reports',
    dateColumn: 'visit_date',
    siteColumn: 'site_name',
    select: '*',
  },
};

function monthOptions() {
  const now = new Date();
  return Array.from({ length: 60 }, (_, index) => {
    const date = new Date(now.getFullYear(), now.getMonth() - index, 1);
    const value = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    return {
      value,
      label: date.toLocaleDateString('en-IN', { month: 'long', year: 'numeric' }),
    };
  });
}

function dateBounds(filters) {
  let from = filters.from || '';
  let to = filters.to || '';
  if (filters.month) {
    const [year, month] = filters.month.split('-').map(Number);
    const monthStart = `${filters.month}-01`;
    const monthEnd = `${filters.month}-${String(new Date(year, month, 0).getDate()).padStart(2, '0')}`;
    from = from && from > monthStart ? from : monthStart;
    to = to && to < monthEnd ? to : monthEnd;
  }
  return { from, to };
}

function sameDeliverableFilters(a = {}, b = {}) {
  return ['month', 'from', 'to', 'category'].every(
    (key) => String(a[key] || '') === String(b[key] || '')
  );
}

/**
 * Deliverables filters apply themselves (debounced) — no Apply click needed.
 * Invalid ranges only surface the error message; nothing reloads until fixed.
 */
function useAutoAppliedFilters(filters, { enabled = true, onApply, onError }) {
  const handlers = useRef({ onApply, onError });
  handlers.current = { onApply, onError };
  useEffect(() => {
    if (!enabled) return undefined;
    const timer = setTimeout(() => {
      if (filters.from && filters.to && filters.from > filters.to) {
        handlers.current.onError?.('The start date must be on or before the end date.');
        return;
      }
      const bounds = dateBounds(filters);
      if (bounds.from && bounds.to && bounds.from > bounds.to) {
        handlers.current.onError?.('The selected date range does not overlap the selected month.');
        return;
      }
      handlers.current.onError?.('');
      handlers.current.onApply(filters);
    }, 250);
    return () => clearTimeout(timer);
  }, [filters, enabled]);
}

function reportDate(report, type) {
  const config = REPORTS[type];
  return report?.[config.dateColumn] || report?.created_at || '';
}

function reportSite(report, type) {
  return report?.[REPORTS[type].siteColumn] || 'Site not specified';
}

function reportAuthor(report, type) {
  if (type === 'wpr') return report.engineer_name || 'Not specified';
  if (type === 'svr') return report.submitted_by_name || report.reporter_name || report.submitted_by || 'Not specified';
  return report.engineer || 'Not specified';
}

function reportSummary(report, type) {
  if (type === 'dpr') return report.payload?.work_done || report.payload?.remarks || 'Daily report submitted';
  if (type === 'wpr') return `Weekly report ${report.report_number ? `#${report.report_number}` : 'submitted'}`;
  return report.progress_of_work || report.quality_observations || 'Site visit report submitted';
}

function reportUrl(report, type) {
  return type === 'wpr' ? report.presentation_url : report.pdf_url;
}

function reportStatus(report, type) {
  if (type === 'dpr') return report.report_type === 'morning' ? 'Morning report' : 'Evening report';
  if (type === 'wpr') return report.status || 'Submitted';
  return report.status || 'Submitted';
}

function formatDate(value) {
  if (!value) return 'Date not set';
  const isoDate = reportDateToISO(value);
  if (!isoDate) return 'Date not set';
  const date = new Date(`${isoDate}T00:00:00`);
  return Number.isNaN(date.getTime())
    ? 'Date not set'
    : date.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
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

function dprPhotoCount(payload) {
  let value = payload;
  if (typeof value === 'string') {
    try {
      value = JSON.parse(value);
    } catch {
      return 0;
    }
  }
  if (!value || typeof value !== 'object') return 0;
  return [
    'photos',
    'checklistPhotos',
    'checklist_photos',
    'workProgressPhotos',
    'visitPhotos',
    'visit_photos',
  ]
    .reduce((count, key) => count + (Array.isArray(value[key]) ? value[key].length : 0), 0);
}

async function fetchSitePhotoCount(selectedSite) {
  const dprRows = await fetchAllQueryRows(() => {
    let query = supabase
      .from('dpr_reports')
      .select('site, report_type, payload')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    query = filterDeliverableSiteQuery(
      query,
      'site',
      selectedSite,
      'report_type.is.null,report_type.neq.morning',
    );
    return query;
  });
  const dprPhotos = dprRows.reduce((count, row) => count + dprPhotoCount(row.payload), 0);

  const wprRows = await fetchAllQueryRows(() => {
    let query = supabase
      .from('wpr_reports')
      .select('id')
      .order('created_at', { ascending: true })
      .order('id', { ascending: true });
    query = filterDeliverableSiteQuery(query, 'site_name', selectedSite);
    return query;
  });
  let wprPhotos = 0;
  const reportIds = wprRows.map((row) => row.id);
  for (let offset = 0; offset < reportIds.length; offset += 100) {
    const ids = reportIds.slice(offset, offset + 100);
    const { data, error } = await supabase
      .from('wpr_images')
      .select('image_type, public_url, storage_path')
      .in('wpr_report_id', ids);
    if (error) throw error;
    wprPhotos += (data || []).filter(
      (image) => String(image.image_type || '').toLowerCase() !== 'graphical' &&
        (image.public_url || image.storage_path)
    ).length;
  }
  return dprPhotos + wprPhotos;
}

function dprGalleryPhotos(report) {
  let payload = report?.payload;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      return [];
    }
  }
  if (!payload || typeof payload !== 'object') return [];
  const submittedDate = payload.date || report.date || report.created_at;

  const groups = [
    ['photos', 'Site photo'],
    ['checklistPhotos', 'Checklist photo'],
    ['checklist_photos', 'Checklist photo'],
    ['workProgressPhotos', 'Work progress photo'],
    ['visitPhotos', 'Site visit photo'],
    ['visit_photos', 'Site visit photo'],
  ];
  return groups.flatMap(([key, category]) =>
    (Array.isArray(payload[key]) ? payload[key] : []).map((entry, index) => {
      const photo = typeof entry === 'string' ? { url: entry } : entry;
      if (!photo || typeof photo !== 'object') return null;
      const storagePath = photo.storagePath || photo.storage_path;
      const rawStoragePath = String(storagePath || '').trim().replace(/^\/+/, '');
      const sitePrefix = normalizeSiteName(report.site)
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 63) || 'site';
      const alreadyPrefixed = rawStoragePath === sitePrefix ||
        rawStoragePath.startsWith(`${sitePrefix}/`) ||
        /^[a-z0-9-]+\/(?:19|20)\d{2}\//i.test(rawStoragePath);
      const objectPath = rawStoragePath && alreadyPrefixed
        ? rawStoragePath
        : rawStoragePath ? `${sitePrefix}/${rawStoragePath}` : '';
      const fallbackUrl = /^https?:\/\//i.test(rawStoragePath)
        ? rawStoragePath
        : objectPath
          ? supabase.storage.from(SITE_FILES_BUCKET).getPublicUrl(objectPath).data?.publicUrl
          : '';
      const url = photo.supabaseUrl || photo.publicUrl || photo.public_url || photo.url || fallbackUrl;
      if (!url) return null;
      return {
        id: `${report.id}-${key}-${index}`,
        url,
        fallbackUrl,
        site: report.site || 'Site not specified',
        date: submittedDate,
        createdAt: report.created_at,
        caption: String(photo.caption || photo.name || category),
        category,
        engineer: report.engineer || 'Not specified',
      };
    }).filter(Boolean)
  );
}

function shiftISODate(value, days) {
  const date = new Date(`${value}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

function dprGalleryReportDate(report) {
  let payload = report?.payload;
  if (typeof payload === 'string') {
    try {
      payload = JSON.parse(payload);
    } catch {
      payload = null;
    }
  }
  return reportDateToISO(payload?.date || report?.date || report?.created_at);
}

function dprGalleryReportMatchesFilters(report, selectedSite, filters) {
  if (!matchesDeliverableSite(report.site, selectedSite)) {
    return false;
  }
  const reportDate = dprGalleryReportDate(report);
  const bounds = dateBounds(filters);
  return !!reportDate &&
    (!bounds.from || reportDate >= bounds.from) &&
    (!bounds.to || reportDate <= bounds.to);
}

function dprGalleryQuery(selectedSite, filters) {
  const bounds = dateBounds(filters);
  let query = supabase
    .from('dpr_reports')
    .select('id, site, engineer, report_type, date, payload, created_at')
    .order('date', { ascending: false })
    .order('created_at', { ascending: false })
    .order('id', { ascending: false });
  query = filterDeliverableSiteQuery(
    query,
    'site',
    selectedSite,
    'report_type.is.null,report_type.neq.morning',
  );
  if (bounds.from) query = query.gte('date', shiftISODate(bounds.from, -1));
  if (bounds.to) query = query.lte('date', shiftISODate(bounds.to, 1));
  return query;
}

function sortDprGalleryPhotos(photos) {
  return photos.sort((a, b) => {
    const dateA = new Date(reportDateToISO(a.date) || a.date || 0).getTime() || 0;
    const dateB = new Date(reportDateToISO(b.date) || b.date || 0).getTime() || 0;
    return dateB - dateA ||
      (new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime());
  });
}

function drawingAttachments(drawing) {
  let files = drawing?.file_urls || (drawing?.file_url ? [drawing.file_url] : []);
  if (typeof files === 'string') {
    try {
      files = JSON.parse(files);
    } catch {
      files = [files];
    }
  }
  if (!Array.isArray(files)) files = files ? [files] : [];
  return files.map((file, index) => {
    const url = typeof file === 'string'
      ? file
      : file?.url || file?.publicUrl || file?.public_url;
    if (!url) return null;
    const name = typeof file === 'string'
      ? String(file).split('/').pop()?.split('?')[0] || `File ${index + 1}`
      : file.name || String(url).split('/').pop()?.split('?')[0] || `File ${index + 1}`;
    return { url, name };
  }).filter(Boolean);
}

async function fetchActivePage({
  type,
  selectedSite,
  limit,
  offset = 0,
  filters,
}) {
  const config = REPORTS[type];
  const bounds = dateBounds(filters);
  if (bounds.from && bounds.to && bounds.from > bounds.to) {
    return { rows: [], offset, hasMore: false };
  }

  if (type === 'wpr' && (bounds.from || bounds.to)) {
    const allReports = await fetchAllQueryRows(() => {
      let query = supabase
        .from(config.table)
        .select(config.select)
        .order('created_at', { ascending: false })
        .order('id', { ascending: false });
      query = filterDeliverableSiteQuery(
        query,
        config.siteColumn,
        selectedSite,
        type === 'dpr' ? 'report_type.is.null,report_type.neq.morning' : '',
      );
      return query;
    });
    const matchingReports = allReports
      .filter((report) => {
        const reportDate = reportDateToISO(report[config.dateColumn]);
        return !!reportDate &&
          (!bounds.from || reportDate >= bounds.from) &&
          (!bounds.to || reportDate <= bounds.to);
      })
      .sort((a, b) => {
        const dateOrder = reportDateToISO(b[config.dateColumn])
          .localeCompare(reportDateToISO(a[config.dateColumn]));
        return dateOrder || String(b.created_at || '').localeCompare(String(a.created_at || ''));
      });
    const page = matchingReports.slice(offset, offset + limit + 1);
    const rows = page.slice(0, limit);
    return {
      rows,
      offset: offset + rows.length,
      hasMore: page.length > limit,
    };
  }

  let query = supabase
    .from(config.table)
    .select(config.select)
    .order(config.dateColumn, { ascending: false })
    .order('created_at', { ascending: false })
    .range(offset, offset + limit);
  query = filterDeliverableSiteQuery(
    query,
    config.siteColumn,
    selectedSite,
    type === 'dpr' ? 'report_type.is.null,report_type.neq.morning' : '',
  );
  if (bounds.from) query = query.gte(config.dateColumn, bounds.from);
  if (bounds.to) query = query.lte(config.dateColumn, bounds.to);

  const { data, error } = await query;
  if (error) throw error;
  const resultRows = Array.isArray(data) ? data : [];
  const rows = resultRows.slice(0, limit);
  return {
    rows,
    offset: offset + rows.length,
    hasMore: resultRows.length > limit,
  };
}

function ReportCard({ report, type }) {
  const url = reportUrl(report, type);
  return (
    <article className="asd-report-card">
      <div className={`asd-card-mark asd-mark-${type}`} aria-hidden="true">
        {type.toUpperCase()}
      </div>
      <div className="asd-card-content">
        <div className="asd-card-topline">
          <span className="asd-card-status">{reportStatus(report, type)}</span>
          <time>{formatDate(reportDate(report, type))}</time>
        </div>
        <h3>{reportSite(report, type)}</h3>
        <p className="asd-card-summary">{reportSummary(report, type)}</p>
        <div className="asd-card-footer">
          <span>Submitted by <strong>{reportAuthor(report, type)}</strong></span>
          {url ? (
            <a href={url} target="_blank" rel="noopener noreferrer">Open report <span aria-hidden="true">↗</span></a>
          ) : (
            <span className="asd-no-file">No attachment</span>
          )}
        </div>
      </div>
    </article>
  );
}

export default function AdminSiteDeliverables() {
  const [type, setType] = useState('dpr');
  const [selectedSite, setSelectedSite] = useState('');
  const [siteError, setSiteError] = useState('');
  const [latest, setLatest] = useState([]);
  const [latestLoading, setLatestLoading] = useState(true);
  const [latestError, setLatestError] = useState('');
  const [view, setView] = useState('latest');
  const [filters, setFilters] = useState({ month: '', from: '', to: '' });
  const [appliedFilters, setAppliedFilters] = useState({ month: '', from: '', to: '' });
  const [tableRows, setTableRows] = useState([]);
  const [tableOffset, setTableOffset] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [tableLoading, setTableLoading] = useState(false);
  const [tableError, setTableError] = useState('');
  const [filterError, setFilterError] = useState('');
  const tableRequestId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    loadActiveDeliverableSiteGroups()
      .then((groups) => {
        if (!cancelled) {
          const sites = groups.map((group) => group.name);
          window.__tfDeliverableSiteNames = sites;
          window.dispatchEvent(new CustomEvent('tf-site-deliverable-sites', { detail: sites }));
        }
      })
      .catch((error) => {
        if (!cancelled) {
          setSiteError(error.message || 'Could not load active sites.');
        }
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const onDeliverableChange = (event) => {
      if (!REPORTS[event.detail]) return;
      tableRequestId.current += 1;
      setTableLoading(false);
      setType(event.detail);
      setView('latest');
      setFilters({ month: '', from: '', to: '' });
      setAppliedFilters({ month: '', from: '', to: '' });
      setTableError('');
      setFilterError('');
    };
    window.addEventListener('tf-site-deliverable-report', onDeliverableChange);
    return () => window.removeEventListener('tf-site-deliverable-report', onDeliverableChange);
  }, []);

  useEffect(() => {
    const onSiteChange = (event) => {
      tableRequestId.current += 1;
      setTableLoading(false);
      setSelectedSite(event.detail || '');
      setView('latest');
      setTableRows([]);
      setTableOffset(0);
      setHasMore(false);
      setAppliedFilters({ month: '', from: '', to: '' });
      setFilters({ month: '', from: '', to: '' });
      setTableError('');
      setFilterError('');
    };
    window.addEventListener('tf-site-deliverable-site-change', onSiteChange);
    return () => window.removeEventListener('tf-site-deliverable-site-change', onSiteChange);
  }, []);

  useEffect(() => {
    let cancelled = false;
    setLatest([]);
    setLatestError('');
    setLatestLoading(true);
    fetchActivePage({
      type,
      selectedSite,
      limit: 7,
      filters: { month: '', from: '', to: '' },
    })
      .then((page) => {
        if (!cancelled) setLatest(page.rows);
      })
      .catch((error) => {
        if (!cancelled) setLatestError(error.message || `Could not load ${REPORTS[type].shortLabel} reports.`);
      })
      .finally(() => {
        if (!cancelled) setLatestLoading(false);
      });
    return () => { cancelled = true; };
  }, [type, selectedSite]);

  const loadTablePage = async (nextFilters, reset, site = selectedSite) => {
    // A reset (new filter choice / Show more) always reloads page 1; only
    // "Load 10 more" has to respect an in-flight load.
    if (tableLoading && !reset) return;
    const requestId = ++tableRequestId.current;
    setView('table');
    setTableLoading(true);
    setTableError('');
    try {
      const page = await fetchActivePage({
        type,
        selectedSite: site,
        limit: 10,
        offset: reset ? 0 : tableOffset,
        filters: nextFilters,
      });
      if (requestId !== tableRequestId.current) return;
      setTableRows((current) => reset ? page.rows : [...current, ...page.rows]);
      setTableOffset(page.offset);
      setHasMore(page.hasMore);
      setAppliedFilters(nextFilters);
      setView('table');
    } catch (error) {
      if (requestId !== tableRequestId.current) return;
      setTableError(error.message || `Could not load ${REPORTS[type].shortLabel} reports.`);
    } finally {
      if (requestId === tableRequestId.current) setTableLoading(false);
    }
  };

  // Filters auto-apply while the table view is open.
  useAutoAppliedFilters(filters, {
    enabled: view === 'table',
    onError: setFilterError,
    onApply: (nextFilters) => {
      // No-op changes (e.g. the filters Show more just reset) must not reload.
      if (sameDeliverableFilters(appliedFilters, nextFilters)) return;
      setTableRows([]);
      setTableOffset(0);
      setHasMore(false);
      loadTablePage(nextFilters, true);
    },
  });

  const openTable = () => {
    const emptyFilters = { month: '', from: '', to: '' };
    setTableRows([]);
    setTableOffset(0);
    setHasMore(false);
    setAppliedFilters(emptyFilters);
    setFilters(emptyFilters);
    setFilterError('');
    setView('table');
    loadTablePage(emptyFilters, true);
  };

  const resetFilters = () => {
    setFilters({ month: '', from: '', to: '' });
    setFilterError('');
  };

  const monthChoices = monthOptions();
  const activeReport = REPORTS[type];

  return (
    <div className="asd-page">
      <header className="asd-header">
        <div>
          <p className="asd-eyebrow">SITE DELIVERABLES</p>
          <h1>{activeReport.label}</h1>
          <p>Latest submissions from all sites.</p>
        </div>
        <span className={`asd-header-badge asd-mark-${type}`}>{activeReport.shortLabel}</span>
      </header>

      {siteError && <div className="asd-alert" role="alert">{siteError}</div>}

      {view === 'latest' ? (
        <section aria-label={`Latest ${activeReport.shortLabel} reports`}>
          <div className="asd-section-heading">
            <div>
              <h2>Latest reports</h2>
              <p>{selectedSite ? `Showing the 7 most recent reports for ${selectedSite}.` : 'Showing the 7 most recent reports across all sites.'}</p>
            </div>
          </div>
          {latestLoading ? (
            <div className="asd-state" role="status">Loading latest reports…</div>
          ) : latestError ? (
            <div className="asd-alert" role="alert">{latestError}</div>
          ) : latest.length ? (
            <>
              <div className="asd-card-list">
                {latest.map((report) => (
                  <ReportCard key={report.id} report={report} type={type} />
                ))}
              </div>
              <div className="asd-more-row">
                <button type="button" className="asd-primary-button" onClick={openTable}>
                  Show more
                  <span aria-hidden="true">→</span>
                </button>
              </div>
            </>
          ) : (
            <div className="asd-state">No {activeReport.shortLabel} reports found{selectedSite ? ` for ${selectedSite}` : ''}.</div>
          )}
        </section>
      ) : (
        <section className="asd-table-section" aria-label={`${activeReport.shortLabel} report table`}>
          <div className="asd-section-heading asd-table-heading">
            <div>
              <h2>All {activeReport.shortLabel} reports</h2>
              <p>Browse reports from newest to oldest and filter by reporting period.</p>
            </div>
            <button type="button" className="asd-secondary-button" onClick={() => setView('latest')}>
              Back to latest
            </button>
          </div>

          <div className="asd-filters">
            <label>
              <span>Month</span>
              <select
                value={filters.month}
                onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))}
              >
                <option value="">All months</option>
                {monthChoices.map((month) => (
                  <option key={month.value} value={month.value}>{month.label}</option>
                ))}
              </select>
            </label>
            <label>
              <span>From</span>
              <input
                type="date"
                value={filters.from}
                onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))}
              />
            </label>
            <label>
              <span>To</span>
              <input
                type="date"
                value={filters.to}
                onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))}
              />
            </label>
            <div className="asd-filter-actions">
              <button type="button" className="asd-secondary-button" onClick={resetFilters} disabled={tableLoading}>
                Reset
              </button>
            </div>
          </div>
          {filterError && <p className="asd-filter-error" role="alert">{filterError}</p>}
          {tableError && <div className="asd-alert" role="alert">{tableError}</div>}

          <div className="asd-table-wrap">
            <table className="asd-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Site</th>
                  <th>Submitted by</th>
                  <th>Summary</th>
                  <th>Status</th>
                  <th>Report</th>
                </tr>
              </thead>
              <tbody>
                {tableRows.map((report) => {
                  const url = reportUrl(report, type);
                  return (
                    <tr key={report.id}>
                      <td>{formatDate(reportDate(report, type))}</td>
                      <td className="asd-table-site">{reportSite(report, type)}</td>
                      <td>{reportAuthor(report, type)}</td>
                      <td className="asd-table-summary">{reportSummary(report, type)}</td>
                      <td><span className="asd-table-status">{reportStatus(report, type)}</span></td>
                      <td>
                        {url ? <a href={url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="asd-no-file">—</span>}
                      </td>
                    </tr>
                  );
                })}
                {!tableRows.length && !tableLoading && !tableError && (
                  <tr><td className="asd-empty-cell" colSpan={6}>No reports match the selected filters.</td></tr>
                )}
                {tableLoading && !tableRows.length && (
                  <tr><td className="asd-empty-cell" colSpan={6}>Loading reports…</td></tr>
                )}
              </tbody>
            </table>
          </div>

          <div className="asd-table-footer">
            <span>{tableRows.length ? `Showing ${tableRows.length} report${tableRows.length === 1 ? '' : 's'}` : 'No reports to show'}</span>
            {hasMore && (
              <button
                type="button"
                className="asd-primary-button"
                onClick={() => loadTablePage(appliedFilters, false)}
                disabled={tableLoading}
              >
                {tableLoading ? 'Loading…' : 'Load 10 more'}
              </button>
            )}
          </div>
        </section>
      )}
    </div>
  );
}

export function AdminSiteDeliverablesOverview() {
  const [selectedSite, setSelectedSite] = useState(
    () => document.getElementById('siteDeliverablesSite')?.value || ''
  );
  const [counts, setCounts] = useState({
    dpr: 0,
    wpr: 0,
    svr: 0,
    monthlyReports: 0,
    drawings: 0,
    sitePhotos: 0,
  });
  const [folderTypes, setFolderTypes] = useState(null);
  const [folderTypeCounts, setFolderTypeCounts] = useState([]);
  const [folderTypeError, setFolderTypeError] = useState('');
  const [recent, setRecent] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const requestId = useRef(0);

  useEffect(() => {
    let cancelled = false;
    api('/drawings/folder-types')
      .then((rows) => {
        if (cancelled) return;
        const types = (Array.isArray(rows) ? rows : [])
          .filter((folderType) => folderType?.id && String(folderType.name || '').trim())
          .map((folderType) => ({ id: folderType.id, name: String(folderType.name).trim() }));
        window.__tfDeliverableFolderTypes = types;
        window.dispatchEvent(new CustomEvent('tf-site-deliverable-folder-types', { detail: types }));
        setFolderTypes(types);
      })
      .catch((queryError) => {
        if (cancelled) return;
        setFolderTypeError(queryError.message || 'Could not load upload folder types.');
        setFolderTypes([]);
      });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    const onSiteChange = (event) => setSelectedSite(event.detail || '');
    const onFolderTypesChange = (event) => {
      const types = (Array.isArray(event.detail) ? event.detail : [])
        .filter((folderType) => folderType?.id && String(folderType.name || '').trim())
        .map((folderType) => ({ id: folderType.id, name: String(folderType.name).trim() }));
      setFolderTypes(types);
      setFolderTypeError('');
    };
    window.addEventListener('tf-site-deliverable-site-change', onSiteChange);
    window.addEventListener('tf-site-deliverable-folder-types', onFolderTypesChange);
    return () => {
      window.removeEventListener('tf-site-deliverable-site-change', onSiteChange);
      window.removeEventListener('tf-site-deliverable-folder-types', onFolderTypesChange);
    };
  }, []);

  useEffect(() => {
    if (folderTypes === null) return undefined;
    const currentRequest = ++requestId.current;
    let cancelled = false;
    setLoading(true);
    setError('');
    setRecent([]);

    const reportResults = Promise.all(Object.entries(REPORTS).map(async ([type, config]) => {
      let query = supabase
        .from(config.table)
        .select(config.select, { count: 'exact' })
        .order(config.dateColumn, { ascending: false })
        .order('created_at', { ascending: false })
        .limit(8);
      query = filterDeliverableSiteQuery(
        query,
        config.siteColumn,
        selectedSite,
        type === 'dpr' ? 'report_type.is.null,report_type.neq.morning' : '',
      );

      const { data, error: queryError, count } = await query;
      if (queryError) throw queryError;
      const reportCount = count || 0;
      if (!cancelled) {
        window.dispatchEvent(new CustomEvent('tf-site-deliverable-report-count', {
          detail: { site: selectedSite, type, count: reportCount },
        }));
      }
      return { type, count: reportCount, reports: Array.isArray(data) ? data : [] };
    }));

    Promise.all([
      reportResults,
      fetchAllQueryRows(() => supabase
        .from('monthly_reports')
        .select('id, site_name, project_name')
        .order('created_at', { ascending: true })
        .order('id', { ascending: true })),
      api('/drawings'),
      api('/drawings/site-documents'),
      fetchSitePhotoCount(selectedSite),
    ])
      .then((results) => {
        if (cancelled || currentRequest !== requestId.current) return;
        const [reports, monthlyRows, drawingRows, siteDocumentRows, sitePhotos] = results;
        const matchesSite = (name) => matchesDeliverableSite(name, selectedSite);
        const matchedMonthlies = monthlyRows.filter((row) =>
          matchesSite(row.site_name) || matchesSite(row.project_name)
        );
        const matchedDrawings = (Array.isArray(drawingRows) ? drawingRows : []).filter((row) =>
          matchesSite(row.project?.name)
        );
        const matchedSiteDocuments = (Array.isArray(siteDocumentRows) ? siteDocumentRows : []).filter((row) =>
          matchesSite(row.site_name)
        );
        const nextFolderTypeCounts = folderTypes.map((folderType) => ({
          ...folderType,
          count: matchedSiteDocuments.filter((row) =>
            (row.folder_type_id && String(row.folder_type_id) === String(folderType.id)) ||
            normalizeSiteName(row.folder_type) === normalizeSiteName(folderType.name)
          ).length,
        }));
        const folderTypeCountsDetail = { site: selectedSite, counts: nextFolderTypeCounts };
        window.__tfDeliverableFolderTypeCounts = folderTypeCountsDetail;
        window.dispatchEvent(new CustomEvent('tf-site-deliverable-folder-type-counts', {
          detail: folderTypeCountsDetail,
        }));
        const nextCounts = {
          dpr: 0,
          wpr: 0,
          svr: 0,
          monthlyReports: matchedMonthlies.length,
          drawings: matchedDrawings.length,
          sitePhotos,
        };
        const allRecent = [];
        reports.forEach(({ type, count, reports: typeReports }) => {
          nextCounts[type] = count;
          typeReports.forEach((report) => allRecent.push({ ...report, deliverableType: type }));
        });
        allRecent.sort((a, b) => {
          const dateA = new Date(reportDate(a, a.deliverableType)).getTime() || 0;
          const dateB = new Date(reportDate(b, b.deliverableType)).getTime() || 0;
          return dateB - dateA;
        });
        setCounts(nextCounts);
        setFolderTypeCounts(nextFolderTypeCounts);
        setRecent(allRecent.slice(0, 10));
      })
      .catch((queryError) => {
        if (!cancelled && currentRequest === requestId.current) {
          setError(queryError.message || 'Could not load deliverables overview.');
        }
      })
      .finally(() => {
        if (!cancelled && currentRequest === requestId.current) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [selectedSite, folderTypes]);

  const fixedBreakdown = [
    { type: 'dpr', label: 'Daily progress reports', statLabel: 'DPR submissions' },
    { type: 'wpr', label: 'Weekly progress reports', statLabel: 'WPR submissions' },
    { type: 'svr', label: 'Site visit reports', statLabel: 'SVR submissions' },
    { type: 'monthlyReports', label: 'Monthly reports', statLabel: 'Monthly reports' },
    { type: 'drawings', label: 'Drawings', statLabel: 'Drawings' },
    { type: 'sitePhotos', label: 'Site photos', statLabel: 'Site photos' },
  ];
  const breakdown = [
    ...fixedBreakdown.map((item) => ({
      ...item,
      key: item.type,
      count: counts[item.type],
      color: item.type,
    })),
    ...folderTypeCounts
      .filter((folderType) => folderType.count > 0)
      .map((folderType, index) => ({
      key: `folder-type-${folderType.id}`,
      label: folderType.name,
      statLabel: folderType.name,
      count: folderType.count,
      color: `folder-${index % 6}`,
      })),
  ];
  const total = breakdown.reduce((sum, item) => sum + item.count, 0);
  const chartMax = Math.max(...breakdown.map((item) => item.count), 1);

  return (
    <div className="asd-page asd-overview">
      <header className="asd-header">
        <div>
          <p className="asd-eyebrow">SITE DELIVERABLES</p>
          <h1>Deliverables overview</h1>
          <p>{selectedSite ? `Activity summary for ${selectedSite}.` : 'Submission activity across all sites.'}</p>
        </div>
        <span className="asd-header-badge asd-overview-badge" aria-hidden="true">ALL</span>
      </header>

      {error && <div className="asd-alert" role="alert">{error}</div>}
      {folderTypeError && <div className="asd-alert" role="alert">{folderTypeError}</div>}

      <section className="asd-overview-stats" aria-label="Deliverables totals">
        <article className="asd-overview-stat asd-overview-stat-total">
          <span className="asd-overview-stat-label">Total submissions</span>
          <strong>{loading ? '—' : total.toLocaleString()}</strong>
          <span className="asd-overview-stat-note">{selectedSite || 'All active sites'}</span>
        </article>
        {breakdown.map((item) => (
          <article className={`asd-overview-stat asd-overview-stat-${item.color.startsWith('folder-') ? 'folder' : item.type}`} key={item.key}>
            <span className="asd-overview-stat-label">{item.statLabel}</span>
            <strong>{loading ? '—' : item.count.toLocaleString()}</strong>
            <span className="asd-overview-stat-note">{item.label}</span>
          </article>
        ))}
      </section>

      <section className="asd-overview-chart" aria-labelledby="asdBreakdownTitle">
        <div className="asd-overview-section-heading">
          <div>
            <h2 id="asdBreakdownTitle">Deliverable breakdown</h2>
            <p>Submission volume by deliverable type</p>
          </div>
        </div>
        {loading ? (
          <div className="asd-overview-loading" role="status">Loading deliverables summary…</div>
        ) : (
          <div className="asd-overview-bars">
            {breakdown.map((item) => (
              <div className="asd-overview-bar-row" key={item.key}>
                <div className="asd-overview-bar-label">
                  <span className={`asd-overview-dot asd-overview-dot-${item.color}`} />
                  <span>{item.label}</span>
                  <strong>{item.count.toLocaleString()}</strong>
                </div>
                <div
                  className="asd-overview-bar-track"
                  role="img"
                  aria-label={`${item.label}: ${item.count} submissions`}
                >
                  <span
                    className={`asd-overview-bar-fill asd-overview-bar-fill-${item.color}`}
                    style={{ width: item.count ? `${Math.max(3, (item.count / chartMax) * 100)}%` : '0%' }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="asd-overview-recent" aria-labelledby="asdRecentTitle">
        <div className="asd-overview-section-heading">
          <div>
            <h2 id="asdRecentTitle">Recent submissions</h2>
            <p>Latest deliverables, newest first</p>
          </div>
        </div>
        <div className="asd-table-wrap">
          <table className="asd-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Type</th>
                <th>Site</th>
                <th>Submitted by</th>
                <th>Report</th>
              </tr>
            </thead>
            <tbody>
              {recent.map((report) => {
                const type = report.deliverableType;
                const url = reportUrl(report, type);
                return (
                  <tr key={`${type}-${report.id}`}>
                    <td>{formatDate(reportDate(report, type))}</td>
                    <td><span className={`asd-overview-type asd-overview-type-${type}`}>{type.toUpperCase()}</span></td>
                    <td className="asd-table-site">{reportSite(report, type)}</td>
                    <td>{reportAuthor(report, type)}</td>
                    <td>{url ? <a href={url} target="_blank" rel="noopener noreferrer">Open</a> : <span className="asd-no-file">—</span>}</td>
                  </tr>
                );
              })}
              {!loading && !error && !recent.length && (
                <tr><td className="asd-empty-cell" colSpan={5}>No deliverables found{selectedSite ? ` for ${selectedSite}` : ''}.</td></tr>
              )}
              {loading && !recent.length && (
                <tr><td className="asd-empty-cell" colSpan={5}>Loading recent submissions…</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export function AdminDprSitePhotos() {
  const [selectedSite, setSelectedSite] = useState(
    () => document.getElementById('siteDeliverablesSite')?.value || ''
  );
  const [active, setActive] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [photos, setPhotos] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ month: '', from: '', to: '' });
  const [appliedFilters, setAppliedFilters] = useState({ month: '', from: '', to: '' });
  const [filterError, setFilterError] = useState('');
  const requestId = useRef(0);
  const [viewerIndex, setViewerIndex] = useState(null);

  useEffect(() => {
    const onSiteChange = (event) => {
      setSelectedSite(event.detail || '');
      setFilters({ month: '', from: '', to: '' });
      setAppliedFilters({ month: '', from: '', to: '' });
      setFilterError('');
    };
    const onOpen = () => {
      setActive(true);
      setRefreshKey((current) => current + 1);
    };
    window.addEventListener('tf-site-deliverable-site-change', onSiteChange);
    window.addEventListener('tf-site-deliverable-photos-open', onOpen);
    return () => {
      window.removeEventListener('tf-site-deliverable-site-change', onSiteChange);
      window.removeEventListener('tf-site-deliverable-photos-open', onOpen);
    };
  }, []);

  useEffect(() => {
    if (!active) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    const currentRequest = ++requestId.current;
    const bounds = dateBounds(appliedFilters);
    setPhotos([]);
    setLoading(true);
    setError('');
    setViewerIndex(null);

    if (bounds.from && bounds.to && bounds.from > bounds.to) {
      setLoading(false);
      return () => { cancelled = true; };
    }

    const loadAllPhotos = async () => {
      const pageSize = 100;
      let offset = 0;
      let hasMore = true;
      const loadedPhotos = [];
      while (hasMore) {
        if (cancelled || requestId.current !== currentRequest) return;
        const { data, error: queryError } = await dprGalleryQuery(selectedSite, appliedFilters)
          .range(offset, offset + pageSize - 1);
        if (queryError) throw queryError;
        if (cancelled || requestId.current !== currentRequest) return;
        const reports = Array.isArray(data) ? data : [];
        offset += reports.length;
        hasMore = reports.length === pageSize;
        loadedPhotos.push(...reports
          .filter((report) => String(report.report_type || '').trim().toLowerCase() !== 'morning')
          .filter((report) => dprGalleryReportMatchesFilters(report, selectedSite, appliedFilters))
          .flatMap(dprGalleryPhotos));
        if (loadedPhotos.length) setPhotos(sortDprGalleryPhotos([...loadedPhotos]));
        if (!reports.length) hasMore = false;
      }
      if (cancelled || requestId.current !== currentRequest) return;
      setPhotos(sortDprGalleryPhotos(loadedPhotos));
    };

    loadAllPhotos()
      .catch((queryError) => {
        if (!cancelled && requestId.current === currentRequest) {
          setError(queryError.message || 'Could not load site photos.');
        }
      })
      .finally(() => {
        if (!cancelled && requestId.current === currentRequest) setLoading(false);
      });

    return () => { cancelled = true; };
  }, [active, selectedSite, appliedFilters, refreshKey]);

  // Filters auto-apply — the gallery reloads through the appliedFilters effect.
  useAutoAppliedFilters(filters, {
    onError: setFilterError,
    onApply: (nextFilters) => {
      setAppliedFilters((current) => (
        sameDeliverableFilters(current, nextFilters) ? current : { ...nextFilters }
      ));
    },
  });

  const resetFilters = () => {
    setFilters({ month: '', from: '', to: '' });
    setFilterError('');
  };

  const visiblePhotos = photos;
  const monthChoices = monthOptions();
  const tileSizes = ['large', 'medium', 'small', 'tall', 'small', 'wide', 'medium', 'small'];
  const activePhoto = viewerIndex === null ? null : visiblePhotos[viewerIndex] || null;
  const photoGroups = [];
  const groupsByDate = new Map();
  visiblePhotos.forEach((photo, index) => {
    const dateKey = reportDateToISO(photo.date) || 'unknown';
    let group = groupsByDate.get(dateKey);
    if (!group) {
      group = { dateKey, label: formatDate(photo.date), photos: [] };
      groupsByDate.set(dateKey, group);
      photoGroups.push(group);
    }
    group.photos.push({ photo, index });
  });

  useEffect(() => {
    if (viewerIndex === null) return undefined;
    const onKeyDown = (event) => {
      if (event.key === 'Escape') setViewerIndex(null);
      if (event.key === 'ArrowLeft' && visiblePhotos.length > 1) {
        setViewerIndex((current) => current === null
          ? current
          : (current + visiblePhotos.length - 1) % visiblePhotos.length);
      }
      if (event.key === 'ArrowRight' && visiblePhotos.length > 1) {
        setViewerIndex((current) => current === null
          ? current
          : (current + 1) % visiblePhotos.length);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [viewerIndex, visiblePhotos.length]);

  const stepViewer = (direction) => {
    setViewerIndex((current) => {
      if (current === null || visiblePhotos.length < 2) return current;
      return (current + visiblePhotos.length + direction) % visiblePhotos.length;
    });
  };

  return (
    <div className="asd-page asd-photo-page">
      <header className="asd-header">
        <div>
          <p className="asd-eyebrow">SITE DELIVERABLES</p>
          <h1>Site Photos</h1>
          <p>{selectedSite ? `Photos submitted for ${selectedSite}.` : 'Photos submitted across all sites.'}</p>
        </div>
        <span className="asd-header-badge asd-photo-header-badge">{photos.length}</span>
      </header>

      <section className="asd-photo-section" aria-label="Site photo gallery">
        <div className="asd-filters asd-photo-filters">
          <label>
            <span>Month</span>
            <select
              value={filters.month}
              onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))}
            >
              <option value="">All months</option>
              {monthChoices.map((month) => (
                <option key={month.value} value={month.value}>{month.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>From</span>
            <input
              type="date"
              value={filters.from}
              onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))}
            />
          </label>
          <label>
            <span>To</span>
            <input
              type="date"
              value={filters.to}
              onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))}
            />
          </label>
          <div className="asd-filter-actions">
            <button type="button" className="asd-secondary-button" onClick={resetFilters} disabled={loading}>
              Reset
            </button>
          </div>
        </div>
        {filterError && <p className="asd-filter-error" role="alert">{filterError}</p>}
        {error && <div className="asd-alert" role="alert">{error}</div>}

        {loading ? (
          <div className="asd-state" role="status">Loading site photos…</div>
        ) : visiblePhotos.length ? (
          <>
            <div className="asd-photo-date-groups">
              {photoGroups.map((group) => (
                <section className="asd-photo-date-group" key={group.dateKey}>
                  <h2 className="asd-photo-date-heading">{group.label}</h2>
                  <div className="asd-photo-gallery">
                    {group.photos.map(({ photo, index }) => (
                      <button
                        type="button"
                        key={photo.id}
                        className={`asd-photo-tile asd-photo-tile--${tileSizes[index % tileSizes.length]}`}
                        aria-label={`Open ${photo.caption} from ${photo.site}, ${formatDate(photo.date)}`}
                        onClick={() => setViewerIndex(index)}
                      >
                        <img
                          src={photo.url}
                          alt={photo.caption}
                          loading="lazy"
                          onError={(event) => {
                            if (photo.fallbackUrl && event.currentTarget.src !== photo.fallbackUrl) {
                              setPhotos((current) => current.map((item) =>
                                item.id === photo.id ? { ...item, url: photo.fallbackUrl } : item
                              ));
                            }
                          }}
                        />
                        <div className="asd-photo-caption">
                          <strong>{photo.caption}</strong>
                          <span>{photo.site} · {formatDate(photo.date)}</span>
                          <small>{photo.category} · {photo.engineer}</small>
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
            {activePhoto && (
              <div
                className="asd-photo-lightbox"
                role="dialog"
                aria-modal="true"
                aria-label="Site photo viewer"
                onClick={() => setViewerIndex(null)}
              >
                <div className="asd-photo-lightbox-panel" onClick={(event) => event.stopPropagation()}>
                  <button
                    type="button"
                    className="asd-photo-lightbox-close"
                    aria-label="Close photo viewer"
                    onClick={() => setViewerIndex(null)}
                  >
                    ×
                  </button>
                  {visiblePhotos.length > 1 && (
                    <button
                      type="button"
                      className="asd-photo-lightbox-arrow asd-photo-lightbox-prev"
                      aria-label="Previous photo"
                      onClick={() => stepViewer(-1)}
                    >
                      ‹
                    </button>
                  )}
                  <img className="asd-photo-lightbox-image" src={activePhoto.url} alt={activePhoto.caption} />
                  {visiblePhotos.length > 1 && (
                    <button
                      type="button"
                      className="asd-photo-lightbox-arrow asd-photo-lightbox-next"
                      aria-label="Next photo"
                      onClick={() => stepViewer(1)}
                    >
                      ›
                    </button>
                  )}
                  <div className="asd-photo-lightbox-meta">
                    <strong>{activePhoto.caption}</strong>
                    <span>{activePhoto.site} · {formatDate(activePhoto.date)} · {activePhoto.category}</span>
                    <small>{viewerIndex + 1} of {visiblePhotos.length} photos</small>
                  </div>
                </div>
              </div>
            )}
            <div className="asd-photo-footer">
              <span>Showing all {visiblePhotos.length} photos</span>
            </div>
          </>
        ) : error ? null : (
          <div className="asd-state">
            No site photos found{selectedSite ? ` for ${selectedSite}` : ''} in this date range.
          </div>
        )}
      </section>
    </div>
  );
}

export function AdminSiteDrawings() {
  const [selectedSite, setSelectedSite] = useState(
    () => document.getElementById('siteDeliverablesSite')?.value || ''
  );
  const [active, setActive] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [drawings, setDrawings] = useState([]);
  const [visibleCount, setVisibleCount] = useState(10);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ month: '', from: '', to: '', category: '' });
  const [appliedFilters, setAppliedFilters] = useState({ month: '', from: '', to: '', category: '' });
  const [filterError, setFilterError] = useState('');

  useEffect(() => {
    const onSiteChange = (event) => {
      const site = event.detail || '';
      setSelectedSite(site);
      setFilters({ month: '', from: '', to: '', category: '' });
      setAppliedFilters({ month: '', from: '', to: '', category: '' });
      setVisibleCount(10);
    };
    const onOpen = () => {
      setActive(true);
      setRefreshKey((current) => current + 1);
    };
    window.addEventListener('tf-site-deliverable-site-change', onSiteChange);
    window.addEventListener('tf-site-deliverable-drawings-open', onOpen);
    return () => {
      window.removeEventListener('tf-site-deliverable-site-change', onSiteChange);
      window.removeEventListener('tf-site-deliverable-drawings-open', onOpen);
    };
  }, []);

  useEffect(() => {
    if (!active) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setVisibleCount(10);
    api('/drawings')
      .then((rows) => {
        if (cancelled) return;
        const siteDrawings = dedupeDrawings((Array.isArray(rows) ? rows : [])
          .filter((drawing) => matchesDeliverableSite(drawing.project?.name, selectedSite))
          .sort((a, b) => {
            const dateA = reportDateToISO(a.drawing_date || a.created_at) || '';
            const dateB = reportDateToISO(b.drawing_date || b.created_at) || '';
            return dateB.localeCompare(dateA) ||
              (new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
          }), drawingAttachments);
        setDrawings(siteDrawings);
      })
      .catch((queryError) => {
        if (!cancelled) setError(queryError.message || 'Could not load site drawings.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [active, selectedSite, refreshKey]);

  // Filters auto-apply; a fresh filter choice collapses the list back to page one.
  useAutoAppliedFilters(filters, {
    onError: setFilterError,
    onApply: (nextFilters) => {
      setAppliedFilters((current) => (
        sameDeliverableFilters(current, nextFilters) ? current : { ...nextFilters }
      ));
      setVisibleCount(10);
    },
  });

  const resetFilters = () => {
    setFilters({ month: '', from: '', to: '', category: '' });
    setFilterError('');
    setVisibleCount(10);
  };

  const bounds = dateBounds(appliedFilters);
  const filteredDrawings = drawings.filter((drawing) => {
    if (
      appliedFilters.category
      && String(drawing.category || '').trim() !== appliedFilters.category
    ) return false;
    const drawingDate = reportDateToISO(drawing.drawing_date || drawing.created_at);
    if (bounds.from && (!drawingDate || drawingDate < bounds.from)) return false;
    if (bounds.to && (!drawingDate || drawingDate > bounds.to)) return false;
    return true;
  });
  const visibleDrawings = filteredDrawings.slice(0, visibleCount);
  const categoryCounts = drawings.reduce((counts, drawing) => {
    const category = String(drawing.category || '').trim();
    if (category) counts.set(category, (counts.get(category) || 0) + 1);
    return counts;
  }, new Map());
  const categories = [...categoryCounts.keys()].sort((a, b) => a.localeCompare(b));
  const selectCategory = (category) => {
    setFilters((current) => ({ ...current, category }));
    setFilterError('');
    setVisibleCount(10);
  };
  const monthChoices = monthOptions();
  const getDetails = (drawing) => [
    drawing.sub_cat_1,
    drawing.sub_cat_2,
    drawing.sub_cat_3,
    drawing.remarks,
  ].filter(Boolean).join(' · ');

  return (
    <div className="asd-page asd-drawings-page">
      <header className="asd-header">
        <div>
          <p className="asd-eyebrow">SITE DELIVERABLES</p>
          <h1>Drawings</h1>
          <p>{selectedSite ? `Drawings for ${selectedSite}.` : 'Drawings across all sites.'}</p>
        </div>
        <span className="asd-header-badge asd-drawings-header-badge">{drawings.length}</span>
      </header>

      <section className="asd-table-section" aria-label="Site drawings">
        <div className="asd-filters">
          <label>
            <span>Month</span>
            <select
              value={filters.month}
              onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))}
            >
              <option value="">All months</option>
              {monthChoices.map((month) => (
                <option key={month.value} value={month.value}>{month.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>From</span>
            <input
              type="date"
              value={filters.from}
              onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))}
            />
          </label>
          <label>
            <span>To</span>
            <input
              type="date"
              value={filters.to}
              onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))}
            />
          </label>
          <label>
            <span>Drawing category</span>
            <select
              value={filters.category}
              onChange={(event) => setFilters((current) => ({ ...current, category: event.target.value }))}
            >
              <option value="">All categories</option>
              {categories.map((category) => (
                <option key={category} value={category}>{category}</option>
              ))}
            </select>
          </label>
          <div className="asd-filter-actions">
            <button type="button" className="asd-secondary-button" onClick={resetFilters} disabled={loading}>
              Reset
            </button>
          </div>
        </div>
        {filterError && <p className="asd-filter-error" role="alert">{filterError}</p>}
        {error && <div className="asd-alert" role="alert">{error}</div>}

        <div className="asd-section-heading asd-table-heading">
          <div>
            <h2>{selectedSite || 'All sites'} drawings</h2>
            <p>{selectedSite ? 'Only drawings for the selected site are shown.' : 'Showing drawings from all sites.'}</p>
          </div>
        </div>

        <div className="asd-drawing-category-tabs" role="tablist" aria-label="Filter drawings by category">
          <button
            type="button"
            role="tab"
            aria-selected={!filters.category}
            className={!filters.category ? 'active' : ''}
            onClick={() => selectCategory('')}
          >
            All drawings <span className="asd-drawing-category-count">{drawings.length}</span>
          </button>
          {categories.map((category) => (
            <button
              key={category}
              type="button"
              role="tab"
              aria-selected={filters.category === category}
              className={filters.category === category ? 'active' : ''}
              onClick={() => selectCategory(category)}
            >
              {category}
              <span className="asd-drawing-category-count">{categoryCounts.get(category)}</span>
            </button>
          ))}
        </div>

        <div className="asd-table-wrap asd-drawings-table-wrap">
          <table className="asd-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Site</th>
                <th>Drawing category</th>
                <th>Details</th>
                <th>Revision</th>
                <th>Files</th>
              </tr>
            </thead>
            <tbody>
              {visibleDrawings.map((drawing) => {
                const files = drawingAttachments(drawing);
                const details = getDetails(drawing);
                return (
                  <tr key={drawing.id}>
                    <td>{formatDate(drawing.drawing_date || drawing.created_at)}</td>
                    <td className="asd-table-site">{drawing.project?.name || '—'}</td>
                    <td>{drawing.category || 'Uncategorised'}</td>
                    <td className="asd-table-summary">{details || '—'}</td>
                    <td>{drawing.revision || '—'}</td>
                    <td>
                      {files.length ? (
                        <div className="asd-drawing-file-links">
                          {files.map((file, index) => (
                            <a
                              key={`${drawing.id}-${index}`}
                              className="asd-open-report-link"
                              href={file.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${file.name}`}
                            >
                              Open
                            </a>
                          ))}
                        </div>
                      ) : <span className="asd-no-file">—</span>}
                    </td>
                  </tr>
                );
              })}
              {!loading && !error && !visibleDrawings.length && (
                <tr>
                  <td className="asd-empty-cell" colSpan={6}>
                    No drawings found{selectedSite ? ` for ${selectedSite}` : ''} with the selected filters.
                  </td>
                </tr>
              )}
              {loading && !visibleDrawings.length && (
                <tr><td className="asd-empty-cell" colSpan={6}>Loading drawings…</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="asd-table-footer">
          <span>
            {visibleDrawings.length < filteredDrawings.length
              ? `Showing ${visibleDrawings.length} of ${filteredDrawings.length} drawings`
              : `Showing ${visibleDrawings.length} drawing${visibleDrawings.length === 1 ? '' : 's'}`}
          </span>
          {visibleDrawings.length < filteredDrawings.length && (
            <button
              type="button"
              className="asd-primary-button"
              onClick={() => setVisibleCount((count) => count + 10)}
            >
              Load 10 more
              <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

export function AdminSiteDeliverableFolderType() {
  const [selectedSite, setSelectedSite] = useState(
    () => document.getElementById('siteDeliverablesSite')?.value || ''
  );
  const [folderType, setFolderType] = useState({ id: '', name: '' });
  const [active, setActive] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [documents, setDocuments] = useState([]);
  const [visibleCount, setVisibleCount] = useState(10);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [filters, setFilters] = useState({ month: '', from: '', to: '' });
  const [appliedFilters, setAppliedFilters] = useState({ month: '', from: '', to: '' });
  const [filterError, setFilterError] = useState('');

  useEffect(() => {
    const onSiteChange = (event) => {
      setSelectedSite(event.detail || '');
      setFilters({ month: '', from: '', to: '' });
      setAppliedFilters({ month: '', from: '', to: '' });
      setVisibleCount(10);
    };
    const onOpen = (event) => {
      const nextFolderType = event.detail || {};
      setFolderType({
        id: String(nextFolderType.id || ''),
        name: String(nextFolderType.name || '').trim(),
      });
      setFilters({ month: '', from: '', to: '' });
      setAppliedFilters({ month: '', from: '', to: '' });
      setFilterError('');
      setVisibleCount(10);
      setActive(true);
      setRefreshKey((current) => current + 1);
    };
    window.addEventListener('tf-site-deliverable-site-change', onSiteChange);
    window.addEventListener('tf-site-deliverable-folder-type-open', onOpen);
    return () => {
      window.removeEventListener('tf-site-deliverable-site-change', onSiteChange);
      window.removeEventListener('tf-site-deliverable-folder-type-open', onOpen);
    };
  }, []);

  useEffect(() => {
    if (!active || !folderType.name) {
      setLoading(false);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    setError('');
    setVisibleCount(10);
    api('/drawings/site-documents')
      .then((rows) => {
        if (cancelled) return;
        const matchingDocuments = (Array.isArray(rows) ? rows : [])
          .filter((document) => {
            if (!matchesDeliverableSite(document.site_name, selectedSite)) return false;
            if (folderType.id && document.folder_type_id != null) {
              return String(document.folder_type_id) === folderType.id;
            }
            return normalizeSiteName(document.folder_type) === normalizeSiteName(folderType.name);
          })
          .sort((a, b) => {
            const dateA = reportDateToISO(a.document_date || a.created_at) || '';
            const dateB = reportDateToISO(b.document_date || b.created_at) || '';
            return dateB.localeCompare(dateA) ||
              (new Date(b.created_at || 0).getTime() - new Date(a.created_at || 0).getTime());
          });
        setDocuments(matchingDocuments);
      })
      .catch((queryError) => {
        if (!cancelled) setError(queryError.message || `Could not load ${folderType.name} files.`);
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [active, selectedSite, folderType.id, folderType.name, refreshKey]);

  // Filters auto-apply; a fresh filter choice collapses the list back to page one.
  useAutoAppliedFilters(filters, {
    onError: setFilterError,
    onApply: (nextFilters) => {
      setAppliedFilters((current) => (
        sameDeliverableFilters(current, nextFilters) ? current : { ...nextFilters }
      ));
      setVisibleCount(10);
    },
  });

  const resetFilters = () => {
    setFilters({ month: '', from: '', to: '' });
    setFilterError('');
    setVisibleCount(10);
  };

  const bounds = dateBounds(appliedFilters);
  const filteredDocuments = documents.filter((document) => {
    const documentDate = reportDateToISO(document.document_date || document.created_at);
    if (bounds.from && (!documentDate || documentDate < bounds.from)) return false;
    if (bounds.to && (!documentDate || documentDate > bounds.to)) return false;
    return true;
  });
  const visibleDocuments = filteredDocuments.slice(0, visibleCount);
  const monthChoices = monthOptions();

  return (
    <div className="asd-page asd-folder-type-page">
      <header className="asd-header">
        <div>
          <p className="asd-eyebrow">SITE DELIVERABLES</p>
          <h1>{folderType.name || 'Site Files'}</h1>
          <p>{selectedSite ? `${folderType.name} files for ${selectedSite}.` : `${folderType.name} files across all sites.`}</p>
        </div>
        <span className="asd-header-badge asd-drawings-header-badge">{documents.length}</span>
      </header>

      <section className="asd-table-section" aria-label={`${folderType.name || 'Site'} files`}>
        <div className="asd-filters">
          <label>
            <span>Month</span>
            <select
              value={filters.month}
              onChange={(event) => setFilters((current) => ({ ...current, month: event.target.value }))}
            >
              <option value="">All months</option>
              {monthChoices.map((month) => (
                <option key={month.value} value={month.value}>{month.label}</option>
              ))}
            </select>
          </label>
          <label>
            <span>From</span>
            <input
              type="date"
              value={filters.from}
              onChange={(event) => setFilters((current) => ({ ...current, from: event.target.value }))}
            />
          </label>
          <label>
            <span>To</span>
            <input
              type="date"
              value={filters.to}
              onChange={(event) => setFilters((current) => ({ ...current, to: event.target.value }))}
            />
          </label>
          <div className="asd-filter-actions">
            <button type="button" className="asd-secondary-button" onClick={resetFilters} disabled={loading}>
              Reset
            </button>
          </div>
        </div>
        {filterError && <p className="asd-filter-error" role="alert">{filterError}</p>}
        {error && <div className="asd-alert" role="alert">{error}</div>}

        <div className="asd-section-heading asd-table-heading">
          <div>
            <h2>{selectedSite || 'All sites'} · {folderType.name}</h2>
            <p>{selectedSite ? `Files uploaded for ${selectedSite}.` : 'Files uploaded across all sites.'}</p>
          </div>
        </div>

        <div className="asd-table-wrap">
          <table className="asd-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Site</th>
                <th>Details</th>
                <th>Uploaded by</th>
                <th>Files</th>
              </tr>
            </thead>
            <tbody>
              {visibleDocuments.map((document) => {
                const files = drawingAttachments(document);
                return (
                  <tr key={document.id}>
                    <td>{formatDate(document.document_date || document.created_at)}</td>
                    <td className="asd-table-site">{document.site_name || '—'}</td>
                    <td className="asd-table-summary">{document.info || '—'}</td>
                    <td>{document.uploaded_by || '—'}</td>
                    <td>
                      {files.length ? (
                        <div className="asd-drawing-file-links">
                          {files.map((file, index) => (
                            <a
                              key={`${document.id}-${index}`}
                              className="asd-open-report-link"
                              href={file.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              aria-label={`Open ${file.name}`}
                            >
                              Open
                            </a>
                          ))}
                        </div>
                      ) : <span className="asd-no-file">—</span>}
                    </td>
                  </tr>
                );
              })}
              {!loading && !error && !visibleDocuments.length && (
                <tr>
                  <td className="asd-empty-cell" colSpan={5}>
                    No {folderType.name || 'files'} found{selectedSite ? ` for ${selectedSite}` : ''} with the selected filters.
                  </td>
                </tr>
              )}
              {loading && !visibleDocuments.length && (
                <tr><td className="asd-empty-cell" colSpan={5}>Loading {folderType.name || 'files'}…</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="asd-table-footer">
          <span>
            {visibleDocuments.length < filteredDocuments.length
              ? `Showing ${visibleDocuments.length} of ${filteredDocuments.length} files`
              : `Showing ${visibleDocuments.length} file${visibleDocuments.length === 1 ? '' : 's'}`}
          </span>
          {visibleDocuments.length < filteredDocuments.length && (
            <button
              type="button"
              className="asd-primary-button"
              onClick={() => setVisibleCount((count) => count + 10)}
            >
              Load 10 more
              <span aria-hidden="true">→</span>
            </button>
          )}
        </div>
      </section>
    </div>
  );
}

function formatFileSize(bytes) {
  const size = Number(bytes) || 0;
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  if (size < 1024 * 1024 * 1024) return `${(size / (1024 * 1024)).toFixed(1)} MB`;
  return `${(size / (1024 * 1024 * 1024)).toFixed(2)} GB`;
}

export function AdminSiteMonthlyReports() {
  const [selectedSite, setSelectedSite] = useState(
    () => document.getElementById('siteDeliverablesSite')?.value || ''
  );
  const [active, setActive] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  const [reports, setReports] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [viewer, setViewer] = useState(null);
  const [viewerItems, setViewerItems] = useState([]);
  const [viewerPath, setViewerPath] = useState('');
  const [viewerLoading, setViewerLoading] = useState(false);
  const [viewerError, setViewerError] = useState('');

  useEffect(() => {
    const onSiteChange = (event) => {
      setSelectedSite(event.detail || '');
      setViewer(null);
    };
    const onOpen = () => {
      setActive(true);
      setRefreshKey((current) => current + 1);
    };
    window.addEventListener('tf-site-deliverable-site-change', onSiteChange);
    window.addEventListener('tf-site-deliverable-monthly-reports-open', onOpen);
    return () => {
      window.removeEventListener('tf-site-deliverable-site-change', onSiteChange);
      window.removeEventListener('tf-site-deliverable-monthly-reports-open', onOpen);
    };
  }, []);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    setLoading(true);
    setError('');
    fetchAllQueryRows(() => supabase
      .from('monthly_reports')
      .select('id, month, year, site_name, project_name, submitted_by, submitted_by_name, folder_path, folder_url, file_count, total_bytes, created_at')
      .order('year', { ascending: false })
      .order('month', { ascending: false })
      .order('created_at', { ascending: false }))
      .then((rows) => {
        if (cancelled) return;
        setReports((rows || []).filter((report) =>
          !selectedSite ||
          matchesDeliverableSite(report.site_name, selectedSite) ||
          matchesDeliverableSite(report.project_name, selectedSite)
        ));
      })
      .catch((queryError) => {
        if (!cancelled) setError(queryError.message || 'Could not load monthly reports.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => { cancelled = true; };
  }, [active, selectedSite, refreshKey]);

  const loadFolder = async (path) => {
    setViewerLoading(true);
    setViewerError('');
    try {
      const query = new URLSearchParams({ path, bucket: SITE_FILES_BUCKET });
      const data = await api(`/storage/list?${query.toString()}`);
      const items = (data.items || []).sort((a, b) => {
        if (!!a.isFolder !== !!b.isFolder) return a.isFolder ? -1 : 1;
        return String(a.name || '').localeCompare(String(b.name || ''), undefined, {
          numeric: true,
          sensitivity: 'base',
        });
      });
      setViewerPath(data.path || path);
      setViewerItems(items);
    } catch (queryError) {
      setViewerError(queryError.message || 'Could not open monthly report folder.');
      setViewerItems([]);
    } finally {
      setViewerLoading(false);
    }
  };

  const openReport = (report) => {
    if (!report.folder_path) {
      if (report.folder_url) window.open(report.folder_url, '_blank', 'noopener,noreferrer');
      return;
    }
    if (viewer?.id === report.id) {
      setViewer(null);
      return;
    }
    setViewer(report);
    setViewerPath(report.folder_path);
    setViewerItems([]);
    loadFolder(report.folder_path);
  };

  const viewerUp = () => {
    if (!viewer?.folder_path || viewerPath === viewer.folder_path) return;
    const parent = viewerPath.replace(/\/[^/]+$/, '');
    loadFolder(!parent || parent.length < viewer.folder_path.length ? viewer.folder_path : parent);
  };

  return (
    <div className="asd-page asd-monthly-reports-page">
      <header className="asd-header">
        <div>
          <p className="asd-eyebrow">SITE DELIVERABLES</p>
          <h1>Monthly Reports</h1>
          <p>{selectedSite ? `Monthly reports for ${selectedSite}.` : 'Monthly reports across all sites.'}</p>
        </div>
        <span className="asd-header-badge asd-drawings-header-badge">{reports.length}</span>
      </header>

      <section className="asd-table-section" aria-label="Monthly reports">
        {error && <div className="asd-alert" role="alert">{error}</div>}
        <div className="asd-section-heading asd-table-heading">
          <div>
            <h2>{selectedSite || 'All sites'} monthly reports</h2>
            <p>{selectedSite ? `Reports submitted for ${selectedSite}.` : 'Reports submitted across all sites.'}</p>
          </div>
        </div>
        <div className="asd-table-wrap">
          <table className="asd-table">
            <thead>
              <tr>
                <th>Reporting period</th>
                <th>Site</th>
                <th>Submitted by</th>
                <th>Files</th>
                <th>Total size</th>
                <th>Submitted</th>
                <th>Report</th>
              </tr>
            </thead>
            <tbody>
              {reports.map((report) => (
                <Fragment key={report.id}>
                  <tr>
                    <td>{`${new Date(Number(report.year), Math.max(0, Number(report.month || 1) - 1), 1).toLocaleDateString('en-IN', { month: 'long' })} ${report.year || ''}`.trim()}</td>
                    <td className="asd-table-site">{report.site_name || report.project_name || '—'}</td>
                    <td>{report.submitted_by_name || report.submitted_by || '—'}</td>
                    <td>{report.file_count || 0}</td>
                    <td>{formatFileSize(report.total_bytes)}</td>
                    <td>{formatDate(report.created_at)}</td>
                    <td>
                      {(report.folder_path || report.folder_url) ? (
                        <button type="button" className="asd-open-report-link" onClick={() => openReport(report)}>
                          {viewer?.id === report.id ? 'Close' : 'Open'}
                        </button>
                      ) : <span className="asd-no-file">—</span>}
                    </td>
                  </tr>
                  {viewer?.id === report.id && (
                    <tr className="asd-monthly-expanded-row">
                      <td colSpan={7}>
                        <div className="asd-monthly-file-viewer" aria-label="Monthly report files">
                          <div className="asd-section-heading asd-table-heading">
                            <div>
                              <h2>{viewer.project_name || viewer.site_name} · {viewer.month}/{viewer.year}</h2>
                              <p>{viewerPath.replace(viewer.folder_path, '').replace(/^\//, '') || viewer.folder_path}</p>
                            </div>
                            <div className="asd-monthly-viewer-actions">
                              {viewerPath !== viewer.folder_path && (
                                <button type="button" className="asd-secondary-button" onClick={viewerUp}>Back</button>
                              )}
                              <button type="button" className="asd-secondary-button" onClick={() => setViewer(null)}>Close</button>
                            </div>
                          </div>
                          {viewerLoading && <div className="asd-state">Loading folder…</div>}
                          {viewerError && <div className="asd-alert" role="alert">{viewerError}</div>}
                          {!viewerLoading && !viewerError && (
                            <div className="asd-table-wrap">
                              <table className="asd-table">
                                <thead><tr><th>Name</th><th>Type</th><th>Open</th></tr></thead>
                                <tbody>
                                  {viewerItems.map((item) => (
                                    <tr key={item.path}>
                                      <td>{item.name}</td>
                                      <td>{item.isFolder ? 'Folder' : (item.name.split('.').pop() || 'File').toUpperCase()}</td>
                                      <td>
                                        {item.isFolder ? (
                                          <button type="button" className="asd-open-report-link" onClick={() => loadFolder(item.path)}>Open folder</button>
                                        ) : item.publicUrl ? (
                                          <a className="asd-open-report-link" href={item.publicUrl} target="_blank" rel="noopener noreferrer">Open</a>
                                        ) : <span className="asd-no-file">—</span>}
                                      </td>
                                    </tr>
                                  ))}
                                  {!viewerItems.length && <tr><td className="asd-empty-cell" colSpan={3}>This folder is empty.</td></tr>}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      </td>
                    </tr>
                  )}
                </Fragment>
              ))}
              {!loading && !error && !reports.length && (
                <tr><td className="asd-empty-cell" colSpan={7}>No monthly reports found{selectedSite ? ` for ${selectedSite}` : ''}.</td></tr>
              )}
              {loading && !reports.length && (
                <tr><td className="asd-empty-cell" colSpan={7}>Loading monthly reports…</td></tr>
              )}
            </tbody>
          </table>
        </div>
        <div className="asd-table-footer">
          <span>{reports.length} report{reports.length === 1 ? '' : 's'}</span>
        </div>
      </section>
    </div>
  );
}
