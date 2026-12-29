import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import QRCode from 'qrcode';
import Navbar from '../../components/Navbar';
import { api } from '../../lib/api';
import { uploadViaApi } from '../../lib/ensureBucket';
import { generateExpCertificatePdf } from './letters/generateExpCertPdf';
import {
  OFFER_TEMPLATES,
  generateOfferLetterPdf,
} from './letters/generateOfferLetterPdf';
import { generateSalarySlipPdf, amountInWords } from './payroll/generateSalarySlipPdf';
import { generateJoiningFormPdf } from './generateJoiningFormPdf';
import { PUBLIC_HOLIDAYS } from './publicHolidays';
import './HrPortal.css';

const svgProps = {
  width: 15,
  height: 15,
  viewBox: '0 0 24 24',
  fill: 'none',
  strokeWidth: 2,
  strokeLinecap: 'round',
  strokeLinejoin: 'round',
};

const Ico = {
  dashboard: (
    <svg {...svgProps} stroke="#d97706">
      <rect x="3" y="3" width="7" height="9" rx="1" />
      <rect x="14" y="3" width="7" height="5" rx="1" />
      <rect x="14" y="12" width="7" height="9" rx="1" />
      <rect x="3" y="16" width="7" height="5" rx="1" />
    </svg>
  ),
  users: (
    <svg {...svgProps} stroke="#2563eb">
      <path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <path d="M23 21v-2a4 4 0 0 0-3-3.87" />
      <path d="M16 3.13a4 4 0 0 1 0 7.75" />
    </svg>
  ),
  clock: (
    <svg {...svgProps} stroke="#2563eb">
      <circle cx="12" cy="12" r="10" />
      <path d="M12 6v6l4 2" />
    </svg>
  ),
  leave: (
    <svg {...svgProps} stroke="#7c3aed">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="9" y1="13" x2="15" y2="13" />
      <line x1="9" y1="17" x2="13" y2="17" />
    </svg>
  ),
  recruit: (
    <svg {...svgProps} stroke="#db2777">
      <path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2" />
      <circle cx="9" cy="7" r="4" />
      <line x1="19" y1="8" x2="19" y2="14" />
      <line x1="22" y1="11" x2="16" y2="11" />
    </svg>
  ),
  shield: (
    <svg {...svgProps} stroke="#16a34a">
      <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z" />
    </svg>
  ),
  payroll: (
    <svg {...svgProps} stroke="#d97706">
      <rect x="2" y="5" width="20" height="14" rx="2" />
      <line x1="2" y1="10" x2="22" y2="10" />
    </svg>
  ),
  letter: (
    <svg {...svgProps} stroke="#7c3aed">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <line x1="8" y1="13" x2="16" y2="13" />
      <line x1="8" y1="17" x2="13" y2="17" />
    </svg>
  ),
  docs: (
    <svg {...svgProps} stroke="#db2777">
      <path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z" />
    </svg>
  ),
  cv: (
    <svg {...svgProps} stroke="#0d9488">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
      <circle cx="10" cy="13" r="2" />
      <path d="M8 18c0-1.1 1.8-2 4-2s4 .9 4 2" />
    </svg>
  ),
  office: (
    <svg {...svgProps} stroke="#2563eb">
      <path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
      <polyline points="9 22 9 12 15 12 15 22" />
    </svg>
  ),
  logout: (
    <svg {...svgProps} stroke="#dc2626">
      <path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4" />
      <polyline points="16 17 21 12 16 7" />
      <line x1="21" y1="12" x2="9" y2="12" />
    </svg>
  ),
  sun: (
    <svg {...svgProps} stroke="currentColor">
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
    <svg {...svgProps} stroke="currentColor">
      <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
    </svg>
  ),
};

const NAV = [
  { key: 'dashboard', label: 'Dashboard', icon: Ico.dashboard },
  { key: 'employees', label: 'Employees', icon: Ico.users },
  { key: 'attendance', label: 'Attendance', icon: Ico.clock },
  { key: 'leaves', label: 'Leaves', icon: Ico.leave },
  { key: 'recruitment', label: 'Recruitment', icon: Ico.recruit },
  { key: 'cvs', label: 'CV', icon: Ico.cv },
  { key: 'insurance', label: 'Insurance', icon: Ico.shield },
  { key: 'payroll', label: 'Payroll', icon: Ico.payroll },
  { key: 'letters', label: 'Letters', icon: Ico.letter },
  { key: 'documents', label: 'Documents', icon: Ico.docs },
];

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

const CV_EXPERIENCE = ['Fresher', 'Experience'];

function safePathSeg(s) {
  return (
    String(s || 'unknown')
      .trim()
      .replace(/[^\w\s.-]/g, '')
      .replace(/\s+/g, '_')
      .slice(0, 80) || 'unknown'
  );
}

function publicOrigin() {
  if (typeof window === 'undefined') return '';
  const host = window.location.hostname || '';
  // Preview / localhost QRs break on employee phones — always use production for shared links
  if (host.includes('localhost') || host.includes('127.0.0.1') || /\.vercel\.app$/i.test(host)) {
    if (host !== 'dip-taskflow.vercel.app') {
      return 'https://dip-taskflow.vercel.app';
    }
  }
  return window.location.origin;
}

async function makeQrDataUrl(text) {
  try {
    return await QRCode.toDataURL(text, { width: 280, margin: 1 });
  } catch {
    return '';
  }
}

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

const DOC_TYPES = [
  'Aadhaar',
  'Bank details',
  'CV',
  'Education certificate',
  'Experience letter',
  'Insurance',
  'Offer letter copy',
  'Other',
  'PAN',
  'PF / ESI',
  'Photo',
  'Salary slip',
];

function todayISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function monthISO() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function statusBadge(status) {
  const s = String(status || '').toLowerCase();
  if (s === 'approved' || s === 'present' || s === 'hired' || s === 'active') return 'ok';
  if (s === 'pending' || s === 'interview' || s === 'half') return 'warn';
  if (s === 'rejected' || s === 'absent' || s === 'rejected') return 'bad';
  return '';
}

const CAL_WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function addDaysISO(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

function formatCalDate(iso) {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });
}

/** Map ISO date -> [{ name, status, half, channel }] for every non-rejected leave. */
function buildLeaveMap(bundle) {
  const map = {};
  const sources = [
    ['Site', bundle?.site],
    ['MDO', bundle?.mdo],
    ['Office', bundle?.office],
  ];
  for (const [channel, rows] of sources) {
    for (const l of rows || []) {
      if (String(l.status || '').toLowerCase() === 'rejected') continue;
      if (!l.from_date) continue;
      const start = String(l.from_date).slice(0, 10);
      const end = String(l.to_date || l.from_date).slice(0, 10);
      let cur = start;
      // Guard against malformed ranges: cap at 366 days per leave.
      for (let i = 0; cur <= end && i < 366; i++) {
        (map[cur] ||= []).push({
          name: l.employee_name || l.username || '—',
          status: l.status || '',
          half: !!l.is_half_day,
          channel,
        });
        cur = addDaysISO(cur, 1);
      }
    }
  }
  return map;
}

function HrLeaveCalendar({ leaveBundle }) {
  const now = new Date();
  const todayKey = todayISO();
  const [cursor, setCursor] = useState({ y: now.getFullYear(), m: now.getMonth() });
  const [selected, setSelected] = useState(todayKey);
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [officeHolidays, setOfficeHolidays] = useState([]);
  const [calendarImages, setCalendarImages] = useState([]);
  const [entryType, setEntryType] = useState('holiday');
  const [holidayName, setHolidayName] = useState('');
  const [holidayTo, setHolidayTo] = useState('');
  const [holidayImageFile, setHolidayImageFile] = useState(null);
  const [holidayImagePreview, setHolidayImagePreview] = useState('');
  const holidayImageInputRef = useRef(null);
  // Id of the holiday range being edited; null means the form creates a new one.
  const [editingId, setEditingId] = useState(null);
  const [editingImageId, setEditingImageId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [calError, setCalError] = useState('');

  const clearHolidayImageSelection = () => {
    setHolidayImageFile(null);
    if (holidayImageInputRef.current) holidayImageInputRef.current.value = '';
  };

  const leaveMap = useMemo(() => buildLeaveMap(leaveBundle), [leaveBundle]);

  // Each holiday range is stored once; expand it so every day in the range maps to it.
  const officeByDate = useMemo(() => {
    const m = {};
    for (const h of officeHolidays) {
      if (!h.from) continue;
      const end = h.to || h.from;
      let cur = h.from;
      for (let i = 0; cur <= end && i < 366; i++) {
        m[cur] = h;
        cur = addDaysISO(cur, 1);
      }
    }
    return m;
  }, [officeHolidays]);

  const calendarImagesByDate = useMemo(() => {
    const map = {};
    for (const image of calendarImages) {
      if (!image.from) continue;
      const end = image.to || image.from;
      let cur = image.from;
      for (let i = 0; cur <= end && i < 366; i++) {
        (map[cur] ||= []).push(image);
        cur = addDaysISO(cur, 1);
      }
    }
    return map;
  }, [calendarImages]);

  const editingHoliday = officeHolidays.find((h) => h.id === editingId);
  const editingCalendarImage = calendarImages.find((image) => image.id === editingImageId);

  useEffect(() => {
    if (!holidayImageFile) {
      setHolidayImagePreview('');
      return undefined;
    }
    const previewUrl = URL.createObjectURL(holidayImageFile);
    setHolidayImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [holidayImageFile]);

  // Public holidays (system-provided, currently empty) plus HR-marked office holidays.
  const holidayNameOn = (iso) => officeByDate[iso]?.name || PUBLIC_HOLIDAYS[iso] || '';

  const loadHolidays = useCallback(async () => {
    try {
      const data = await api('/hr/office-holidays');
      setOfficeHolidays(Array.isArray(data.holidays) ? data.holidays : []);
      setCalendarImages(Array.isArray(data.calendar_images) ? data.calendar_images : []);
      setCalError('');
    } catch (e) {
      setOfficeHolidays([]);
      setCalendarImages([]);
      setCalError(e.message || 'Could not load office holidays.');
    }
  }, []);

  useEffect(() => {
    loadHolidays();
  }, [loadHolidays]);

  const first = new Date(cursor.y, cursor.m, 1);
  const daysInMonth = new Date(cursor.y, cursor.m + 1, 0).getDate();
  const monthLabel = first.toLocaleDateString(undefined, { month: 'long', year: 'numeric' });

  const cells = [];
  for (let i = 0; i < first.getDay(); i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) {
    cells.push(`${cursor.y}-${String(cursor.m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`);
  }
  while (cells.length % 7) cells.push(null);

  const shiftMonth = (delta) =>
    setCursor((c) => {
      const d = new Date(c.y, c.m + delta, 1);
      return { y: d.getFullYear(), m: d.getMonth() };
    });

  // Picking a "From" date moves "To" along if it would end up before it.
  const pickFrom = (iso) => {
    setSelected(iso);
    setSelectedDate(iso);
    setHolidayTo((prev) => (!prev || prev < iso ? iso : prev));
    setCalError('');
  };

  // Clicking a day: an existing holiday loads its whole range into the form for editing;
  // any other day starts a new holiday.
  const selectDay = (iso) => {
    setSelectedDate(iso);
    setCalError('');
    const rec = officeByDate[iso];
    if (rec) {
      setSelected(rec.from);
      setEditingId(rec.id);
      setEditingImageId(null);
      setEntryType('holiday');
      setHolidayTo(rec.to || rec.from);
      setHolidayName(rec.name || '');
      clearHolidayImageSelection();
      return;
    }
    const image = calendarImagesByDate[iso]?.[0];
    if (image) {
      setSelected(image.from);
      setEditingId(null);
      setEditingImageId(image.id);
      setEntryType('image');
      setHolidayTo(image.to || image.from);
      setHolidayName('');
      clearHolidayImageSelection();
      return;
    }
    const wasEditing = Boolean(editingId || editingImageId);
    if (wasEditing) {
      setEditingId(null);
      setEditingImageId(null);
      setEntryType('holiday');
      setHolidayName('');
      clearHolidayImageSelection();
    }
    setSelected(iso);
    setHolidayTo((prev) => (wasEditing || !prev || prev < iso ? iso : prev));
  };

  const selectCalendarImage = (image, iso, event) => {
    event.stopPropagation();
    setCalError('');
    setSelectedDate(iso);
    setSelected(image.from);
    setEditingId(null);
    setEditingImageId(image.id);
    setEntryType('image');
    setHolidayTo(image.to || image.from);
    setHolidayName('');
    clearHolidayImageSelection();
    const [y, m] = image.from.split('-').map(Number);
    setCursor({ y, m: m - 1 });
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditingImageId(null);
    setEntryType('holiday');
    setHolidayName('');
    setHolidayTo(selected);
    clearHolidayImageSelection();
    setCalError('');
  };

  const selLeaves = (selectedDate && leaveMap[selectedDate]) || [];
  const selRecord = selectedDate ? officeByDate[selectedDate] : null;
  const selHoliday = selectedDate ? holidayNameOn(selectedDate) : '';
  const selCalendarImages = (calendarImagesByDate[selectedDate] || []);
  const imagePreviewUrl = holidayImagePreview || (
    entryType === 'image' ? editingCalendarImage?.image_url : editingHoliday?.image_url
  ) || '';

  const markHoliday = async () => {
    const name = holidayName.trim();
    const isImageEntry = entryType === 'image';
    if (!selected) {
      setCalError('Pick a From date first.');
      return;
    }
    const to = holidayTo || selected;
    if (to < selected) {
      setCalError('"To" date must be on or after "From" date.');
      return;
    }
    if (!isImageEntry && !name) {
      setCalError('Enter a holiday name.');
      return;
    }
    if (isImageEntry && !holidayImageFile && !editingImageId) {
      setCalError('Choose an image to add to the calendar.');
      return;
    }
    if (holidayImageFile) {
      const allowedTypes = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'];
      if (!allowedTypes.includes(holidayImageFile.type)) {
        setCalError('Choose a JPG, PNG, WebP, or GIF image.');
        return;
      }
      if (holidayImageFile.size > 5 * 1024 * 1024) {
        setCalError('Holiday images must be 5 MB or smaller.');
        return;
      }
    }
    setSaving(true);
    setCalError('');
    try {
      let imageUrl;
      if (holidayImageFile) {
        const extension = {
          'image/jpeg': 'jpg',
          'image/png': 'png',
          'image/webp': 'webp',
          'image/gif': 'gif',
        }[holidayImageFile.type];
        imageUrl = await uploadViaApi({
          path: `hr/holidays/${Date.now()}_${Math.random().toString(36).slice(2, 8)}.${extension}`,
          blob: holidayImageFile,
          contentType: holidayImageFile.type,
          bucket: 'documents',
        });
      }
      if (isImageEntry) {
        const body = {
          from: selected,
          to,
          ...(imageUrl ? { image_url: imageUrl } : {}),
        };
        if (editingImageId) {
          await api(`/hr/office-calendar-images/${encodeURIComponent(editingImageId)}`, {
            method: 'PATCH',
            body,
          });
        } else {
          await api('/hr/office-calendar-images', { method: 'POST', body });
        }
      } else {
        const body = {
          from: selected,
          to,
          name,
          ...(imageUrl ? { image_url: imageUrl } : {}),
        };
        if (editingId) {
          // Update the existing range row in place (no new entry).
          await api(`/hr/office-holidays/${encodeURIComponent(editingId)}`, {
            method: 'PATCH',
            body,
          });
        } else {
          await api('/hr/office-holidays', { method: 'POST', body });
        }
      }
      setEditingId(null);
      setEditingImageId(null);
      setEntryType('holiday');
      setHolidayName('');
      clearHolidayImageSelection();
      await loadHolidays();
    } catch (e) {
      setCalError(e.message || 'Could not save the calendar entry.');
    } finally {
      setSaving(false);
    }
  };

  const removeCalendarImage = async (id, targetDate) => {
    if (!window.confirm(`Remove this calendar image on ${targetDate}? Other dates in its range will be kept.`)) return;
    setCalError('');
    try {
      await api(`/hr/office-calendar-images/${encodeURIComponent(id)}?date=${encodeURIComponent(targetDate)}`, { method: 'DELETE' });
      if (editingImageId === id) {
        setEditingImageId(null);
        setEntryType('holiday');
        setSelected(targetDate);
        setHolidayTo(targetDate);
        clearHolidayImageSelection();
      }
      await loadHolidays();
    } catch (e) {
      setCalError(e.message || 'Could not remove the calendar image.');
    }
  };

  const removeHoliday = async (id, targetDate) => {
    if (!window.confirm(`Remove this holiday on ${targetDate}? Other dates in its range will be kept.`)) return;
    setCalError('');
    try {
      await api(`/hr/office-holidays/${encodeURIComponent(id)}?date=${encodeURIComponent(targetDate)}`, { method: 'DELETE' });
      if (editingId === id) {
        setEditingId(null);
        setHolidayName('');
        setSelected(targetDate);
        setHolidayTo(targetDate);
        clearHolidayImageSelection();
      }
      await loadHolidays();
    } catch (e) {
      setCalError(e.message || 'Could not remove the holiday.');
    }
  };

  const removeHolidayImage = async (id, date) => {
    if (!window.confirm(`Remove the holiday image on ${date}? The holiday will remain and other dates will be kept.`)) return;
    setCalError('');
    try {
      await api(`/hr/office-holidays/${encodeURIComponent(id)}/image?date=${encodeURIComponent(date)}`, { method: 'DELETE' });
      if (editingId === id) {
        setEditingId(null);
        setHolidayName('');
        setSelected(date);
        setHolidayTo(date);
        clearHolidayImageSelection();
      }
      await loadHolidays();
    } catch (e) {
      setCalError(e.message || 'Could not remove the holiday image.');
    }
  };
  return (
    <div className="hr-panel hr-cal">
      <div className="hr-toolbar">
        <h3 className="hr-panel-title">
          <span className="hr-panel-title-ico" aria-hidden>{Ico.leave}</span>
          Attendance &amp; holiday calendar
        </h3>
        <div className="hr-cal-nav">
          <button type="button" className="hr-btn ghost" aria-label="Previous month" onClick={() => shiftMonth(-1)}>‹</button>
          <span className="hr-cal-month">{monthLabel}</span>
          <button type="button" className="hr-btn ghost" aria-label="Next month" onClick={() => shiftMonth(1)}>›</button>
          <button
            type="button"
            className="hr-btn ghost"
            onClick={() => {
              setCursor({ y: now.getFullYear(), m: now.getMonth() });
              setSelectedDate(todayKey);
              setSelected(todayKey);
              setHolidayTo(todayKey);
            }}
          >
            Today
          </button>
        </div>
      </div>

      <div className="hr-cal-grid" role="grid" aria-label={monthLabel}>
        {CAL_WEEKDAYS.map((w) => (
          <div key={w} className="hr-cal-wd" role="columnheader">{w}</div>
        ))}
        {cells.map((iso, i) => {
          if (!iso) return <div key={`e-${i}`} className="hr-cal-day is-empty" aria-hidden />;
          const leaves = leaveMap[iso] || [];
          const holiday = holidayNameOn(iso);
          const holidayImageUrl = officeByDate[iso]?.image_url || '';
          const dayCalendarImages = Array.from(new Map(
            (calendarImagesByDate[iso] || []).map((image) => [image.image_url, image])
          ).values());
          const hasCalendarImage = !!holidayImageUrl || dayCalendarImages.length > 0;
          const showHolidayImage = holidayImageUrl && !dayCalendarImages.some((image) => image.image_url === holidayImageUrl);
          const hasInfo = leaves.length > 0 || !!holiday || dayCalendarImages.length > 0;
          const classes = [
            'hr-cal-day',
            iso === todayKey && 'is-today',
            iso === selectedDate && 'is-selected',
            holiday && 'is-holiday',
            leaves.length > 0 && 'has-leave',
            dayCalendarImages.length > 0 && 'has-calendar-image',
          ].filter(Boolean).join(' ');
          return (
            <div
              key={iso}
              className={classes}
              role="gridcell"
              tabIndex={0}
              aria-selected={iso === selectedDate}
              aria-label={`${formatCalDate(iso)}${holiday ? `, ${holiday}` : ''}${dayCalendarImages.length ? ', calendar image' : ''}${leaves.length ? `, ${leaves.length} on leave` : ''}`}
              onClick={() => {
                selectDay(iso);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  selectDay(iso);
                }
              }}
            >
              <span className="hr-cal-num">{Number(iso.slice(8))}</span>
              {holiday && !hasCalendarImage && <span className="hr-cal-hol">{holiday}</span>}
              {showHolidayImage && (
                <img
                  className="hr-cal-holiday-image"
                  src={holidayImageUrl}
                  alt={`${holiday} holiday`}
                  title={holiday || 'Calendar image'}
                  loading="lazy"
                />
              )}
              {dayCalendarImages.map((image) => (
                <img
                  key={image.id}
                  className="hr-cal-holiday-image"
                  src={image.image_url}
                  alt={holiday || 'Calendar image'}
                  title={holiday || 'Calendar image'}
                  loading="lazy"
                  onClick={(event) => selectCalendarImage(image, iso, event)}
                />
              ))}
              {leaves.length > 0 && (
                <span className="hr-cal-label">{leaves.length} on leave</span>
              )}
              {hasInfo && (
                <div className="hr-cal-pop" role="tooltip">
                  <div className="hr-cal-pop-date">{formatCalDate(iso)}</div>
                  {holiday && (
                    <div className="hr-cal-pop-hol">Holiday: <strong>{holiday}</strong></div>
                  )}
                  {dayCalendarImages.length > 0 && (
                    <div className="hr-cal-pop-hol">Calendar image</div>
                  )}
                  {leaves.length > 0 ? (
                    <ul className="hr-cal-pop-list">
                      {leaves.map((l, j) => (
                        <li key={`${l.name}-${j}`}>
                          <strong>{l.name}</strong>
                          <span className="hr-cal-pop-meta">
                            {' '}· {l.channel}{l.half ? ' · half day' : ''}{l.status ? ` · ${l.status}` : ''}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : dayCalendarImages.length === 0 ? (
                    <div className="hr-cal-pop-none">No one on leave</div>
                  ) : null}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="hr-cal-bar">
        <div className="hr-cal-bar-row">
          <span className="hr-cal-bar-date">{selectedDate || '—'}</span>
          {selHoliday && (
            <span className="hr-cal-chip is-holiday">
              Holiday: {selHoliday}
            </span>
          )}
          {editingId && <span className="hr-cal-chip is-edit">Editing holiday</span>}
          {editingImageId && (
            <span className="hr-cal-chip is-edit">
              Editing calendar image
            </span>
          )}
          {selRecord && (
            <button type="button" className="hr-cal-chip is-neutral" onClick={() => removeHoliday(selRecord.id, selectedDate)}>
              Remove holiday on this date
            </button>
          )}
          {selRecord?.image_url && (
            <button type="button" className="hr-cal-chip is-neutral" onClick={() => removeHolidayImage(selRecord.id, selectedDate)}>
              Remove holiday image on this date
            </button>
          )}
          {selCalendarImages.map((image) => (
            <button
              key={image.id}
              type="button"
              className="hr-cal-chip is-neutral"
              onClick={() => removeCalendarImage(image.id, selectedDate)}
            >
              Remove calendar image on this date
            </button>
          ))}
          <span className="hr-cal-chip is-neutral">{selLeaves.length} on leave</span>
        </div>
        <div className="hr-cal-bar-row hr-cal-bar-form">
          <label className="hr-cal-bar-lbl">
            Entry
            <select
              value={entryType}
              aria-label="Calendar entry type"
              onChange={(e) => {
                const nextType = e.target.value;
                setEntryType(nextType);
                setEditingId(null);
                setEditingImageId(null);
                if (nextType === 'image') setHolidayName('');
                clearHolidayImageSelection();
                setCalError('');
              }}
            >
              <option value="holiday">Holiday</option>
              <option value="image">Image only</option>
            </select>
          </label>
          <label className="hr-cal-bar-lbl">
            From
            <input
              type="date"
              value={selected}
              aria-label="Calendar entry from date"
              onChange={(e) => {
                const v = e.target.value;
                if (!v) {
                  setSelected('');
                  return;
                }
                pickFrom(v);
                const [y, m] = v.split('-').map(Number);
                setCursor({ y, m: m - 1 });
              }}
            />
          </label>
          <label className="hr-cal-bar-lbl">
            To
            <input
              type="date"
              value={holidayTo}
              min={selected || undefined}
              aria-label="Calendar entry to date"
              onChange={(e) => setHolidayTo(e.target.value)}
            />
          </label>
          {entryType === 'holiday' && (
            <input
              type="text"
              value={holidayName}
              placeholder="Holiday name (e.g. Diwali)"
              aria-label="Holiday name"
              autoComplete="off"
              onChange={(e) => setHolidayName(e.target.value)}
            />
          )}
          <label className="hr-cal-image-field">
            {entryType === 'image' ? 'Calendar image' : 'Holiday image'}
            <input
              ref={holidayImageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif"
              aria-label={entryType === 'image' ? 'Calendar image' : 'Holiday image'}
              onChange={(e) => setHolidayImageFile(e.target.files?.[0] || null)}
            />
          </label>
          <button type="button" className="hr-cal-mark" onClick={markHoliday} disabled={saving}>
            {saving ? 'Saving…' : entryType === 'image'
              ? editingImageId ? 'Save image' : 'Add image'
              : editingId ? 'Save changes' : 'Mark office holiday'}
          </button>
          {(editingId || editingImageId) && (
            <button type="button" className="hr-btn ghost" onClick={cancelEdit} disabled={saving}>
              Cancel
            </button>
          )}
        </div>
        {imagePreviewUrl && (
          <div className="hr-cal-image-preview">
            <img src={imagePreviewUrl} alt={entryType === 'image' ? 'Calendar image preview' : 'Holiday preview'} />
            <span>{holidayImageFile?.name || (entryType === 'image' ? 'Current calendar image' : 'Current holiday image')}</span>
            {holidayImageFile && (
              <button type="button" className="hr-btn ghost" onClick={clearHolidayImageSelection} disabled={saving}>
                Clear selection
              </button>
            )}
          </div>
        )}
        {calError && <div className="hr-error">{calError}</div>}
      </div>
    </div>
  );
}

function Dashboard({ employees, leaveBundle, attendanceToday, candidates, alerts, onSendWa }) {
  const pendingLeaves =
    (leaveBundle?.counts?.site_pending || 0) +
    (leaveBundle?.counts?.mdo_pending || 0) +
    (leaveBundle?.counts?.office_pending || 0);
  const active = employees.filter((e) => e.is_active !== false).length;
  const present = attendanceToday.filter((r) => {
    const s = String(r.status || '').toLowerCase();
    return s === 'present' || s === 'half' || r.clock_in;
  }).length;
  const openHiring = (candidates || []).filter((c) => {
    const st = String(c.status || '').toLowerCase();
    if (st === 'hired' || st === 'rejected' || st === 'approved') return false;
    return true;
  }).length;
  const birthdays = alerts?.birthdays || [];
  const insuranceDue = alerts?.insuranceDue || [];

  return (
    <>
      <div className="hr-cards">
        <div className="hr-stat hr-stat--blue">
          <div className="hr-stat-ico" aria-hidden>{Ico.users}</div>
          <div>
            <div className="n">{active}</div>
            <div className="l">Active employees</div>
          </div>
        </div>
        <div className="hr-stat hr-stat--green">
          <div className="hr-stat-ico" aria-hidden>{Ico.clock}</div>
          <div>
            <div className="n">{present}</div>
            <div className="l">Present today</div>
          </div>
        </div>
        <div className="hr-stat hr-stat--amber">
          <div className="hr-stat-ico" aria-hidden>{Ico.leave}</div>
          <div>
            <div className="n">{pendingLeaves}</div>
            <div className="l">Pending leaves</div>
          </div>
        </div>
        <div className="hr-stat hr-stat--pink">
          <div className="hr-stat-ico" aria-hidden>{Ico.recruit}</div>
          <div>
            <div className="n">{openHiring}</div>
            <div className="l">Open hiring</div>
          </div>
        </div>
      </div>

      <div className="hr-dash-split">
      <HrLeaveCalendar leaveBundle={leaveBundle} />

      <div className="hr-att-slot">
      <div className="hr-panel hr-att-panel">
        <div className="hr-toolbar">
          <h3 className="hr-panel-title">
            <span className="hr-panel-title-ico" aria-hidden>{Ico.clock}</span>
            Today&apos;s attendance
          </h3>
          <span className="hr-badge">{attendanceToday.length} records</span>
        </div>
        <div className="hr-table-wrap">
          <table className="hr-table">
            <thead>
              <tr><th>Employee</th><th>Status</th><th>Clock in</th></tr>
            </thead>
            <tbody>
              {!attendanceToday.length ? (
                <tr><td colSpan={3} className="hr-empty">No attendance marked today yet.</td></tr>
              ) : (
                attendanceToday.slice(0, 40).map((r) => (
                  <tr key={r.id || r.user_name}>
                    <td>{r.name || r.user_name}</td>
                    <td><span className={`hr-badge ${statusBadge(r.status)}`}>{r.status || '—'}</span></td>
                    <td>{r.clock_in ? String(r.clock_in).slice(11, 19) : '—'}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
      </div>
      </div>

      <div id="hr-alerts-section" className="hr-panel hr-alerts-panel">
        <div className="hr-toolbar">
          <h3 className="hr-panel-title">
            <span className="hr-panel-title-ico" aria-hidden>
              <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="#d97706" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
                <path d="M13.73 21a2 2 0 0 1-3.46 0" />
              </svg>
            </span>
            Alerts
          </h3>
          <button type="button" className="hr-btn ghost" onClick={onSendWa} disabled={!!alerts?.sendingWa}>
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
              <path d="M22 2L11 13" />
              <path d="M22 2L15 22l-4-9-9-4 20-7z" />
            </svg>
            {alerts?.sendingWa ? 'Sending…' : 'Resend WhatsApp'}
          </button>
        </div>

        <div className="hr-alert-grid">
          <div className="hr-alert-card hr-alert-card--birthday">
            <div className="hr-alert-card-head">
              <span className="hr-alert-card-ico" aria-hidden>
                <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="#db2777" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                  <path d="M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8" />
                  <path d="M4 16s.5-1 2-1 2.5 1 4 1 2.5-1 4-1 2.5 1 4 1 2-1 2-1" />
                  <path d="M2 21h20" />
                  <path d="M7 8v3" />
                  <path d="M12 8v3" />
                  <path d="M17 8v3" />
                  <path d="M7 3h.01" />
                  <path d="M12 3h.01" />
                  <path d="M17 3h.01" />
                </svg>
              </span>
              <div>
                <div className="hr-alert-card-title">Birthdays in 7 days</div>
                <div className="hr-alert-card-sub">{birthdays.length} upcoming</div>
              </div>
            </div>
            {!birthdays.length ? (
              <div className="hr-alert-empty">No birthdays in the next week.</div>
            ) : (
              <ul className="hr-alert-list">
                {birthdays.map((b) => (
                  <li key={b.id || b.employee_id} className="hr-alert-item">
                    <span className="hr-alert-item-name">{b.employee_name}</span>
                    <span className="hr-badge warn">
                      {b.days_until === 0 ? 'Today' : `${b.days_until}d`}
                    </span>
                    <span className="hr-alert-item-meta">{b.dob}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="hr-alert-card hr-alert-card--insurance">
            <div className="hr-alert-card-head">
              <span className="hr-alert-card-ico" aria-hidden>{Ico.shield}</span>
              <div>
                <div className="hr-alert-card-title">Insurance due / overdue</div>
                <div className="hr-alert-card-sub">Within 4 days · {insuranceDue.length} policies</div>
              </div>
            </div>
            {!insuranceDue.length ? (
              <div className="hr-alert-empty">No renewals due soon.</div>
            ) : (
              <ul className="hr-alert-list">
                {insuranceDue.map((i) => (
                  <li key={i.id} className="hr-alert-item">
                    <span className="hr-alert-item-name">{i.employee_name}</span>
                    <span className={`hr-badge ${i.days_until < 0 ? 'bad' : 'warn'}`}>
                      {i.days_until < 0 ? `Overdue ${Math.abs(i.days_until)}d` : `${i.days_until}d`}
                    </span>
                    <span className="hr-alert-item-meta">
                      {i.policy_type} · renew {i.renew_date}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </>
  );
}

const HR_DEPARTMENTS_FALLBACK = [
  'Accounts',
  'Admin',
  'Engg. Division',
  'General',
  'HR',
  'MDO OFFICE',
  'PMC',
  'Sales',
  'Site Engineer',
];

const HR_DESIGNATIONS_FALLBACK = [
  'Coordinator',
  'EA',
  'Estimator',
  'JR.ESTIMATOR',
  'Jr. Estimator',
  'MIS',
  'Office Head',
  'SITE HEAD',
  'Sales Executive',
  'Site Engineer',
  'Site Head',
  'Site Incharge',
  'Sr Estimator',
  'Staff',
  'Team lead',
];

/** Select + optional custom designation via "+" */
function DesignationPicker({ value, onChange, designations, required }) {
  const base = designations?.length ? designations : HR_DESIGNATIONS_FALLBACK;
  const list = [...base];
  ['Estimator', 'Sr Estimator'].forEach((d) => {
    if (!list.includes(d)) list.push(d);
  });
  list.sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }));
  const inList = list.includes(value);
  const [customMode, setCustomMode] = useState(!inList && !!value);

  useEffect(() => {
    if (value && !list.includes(value)) setCustomMode(true);
  }, [value]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'center', width: '100%' }}>
      {customMode ? (
        <input
          value={value || ''}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Type designation…"
          required={required}
          style={{ flex: 1 }}
        />
      ) : (
        <select
          value={inList ? value : (list[0] || '')}
          onChange={(e) => onChange(e.target.value)}
          required={required}
          style={{ flex: 1 }}
        >
          {list.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>
      )}
      <button
        type="button"
        className="hr-btn ghost"
        title={customMode ? 'Back to list' : 'Add custom designation'}
        onClick={() => {
          if (customMode) {
            setCustomMode(false);
            onChange(list.includes(value) ? value : list[0] || 'Site Engineer');
          } else {
            setCustomMode(true);
            onChange('');
          }
        }}
        style={{ flexShrink: 0, minWidth: 36, padding: '7px 10px' }}
      >
        {customMode ? '↩' : '+'}
      </button>
    </div>
  );
}

/** Normalize directory row (system user OR hr_only) for pickers */
function asEmpShape(s) {
  return {
    id: s.id,
    full_name: s.full_name,
    designation: s.designation,
    department: s.department,
    whatsapp_number: s.whatsapp_number,
    dob: s.dob,
    joining_date: s.joining_date,
    is_active: s.is_active !== false,
    username: s.username || '',
    role: s.role || (s.source === 'hr_only' ? 'hr_only' : 'employee'),
    site_name: s.site_name || null,
    site_names: s.site_names || [],
    source: s.source === 'hr_only' || s.source === 'hr_register' ? 'hr_only' : 'system',
    onboard_token: s.onboard_token || null,
    joining_form_submitted_at: s.joining_form_submitted_at || null,
    joining_form_id: s.joining_form_id || null,
  };
}

function EmployeesView({ staff, loading, error, q, setQ, onReload, departments, designations }) {
  const depts = [...new Set([...(departments?.length ? departments : HR_DEPARTMENTS_FALLBACK), 'Site Engineer'])]
  .sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }));
  const desigs = [...(designations?.length ? designations : HR_DESIGNATIONS_FALLBACK)]
    .sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }));
  const [busy, setBusy] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [qrModal, setQrModal] = useState(null); // { title, url, qr }
  const [form, setForm] = useState({
    full_name: '',
    designation: 'Site Engineer',
    department: 'Engg. Division',
    whatsapp_number: '',
    dob: '',
    joining_date: '',
    email: '',
  });

  const filtered = staff
    .filter((u) => {
    const blob = `${u.department || ''} ${u.designation || ''} ${u.role || ''} ${u.username || ''}`.toLowerCase();
    if (/\bclient\b/.test(blob)) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return (
      (u.full_name || '').toLowerCase().includes(s) ||
      (u.department || '').toLowerCase().includes(s) ||
      (u.designation || '').toLowerCase().includes(s) ||
      (u.username || '').toLowerCase().includes(s) ||
      (u.whatsapp_number || '').includes(s)
    );
  })
    .sort((a, b) =>
      String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, { sensitivity: 'base' })
    );

  const openOnboardQr = async (emp) => {
    setBusy(true);
    try {
      // Always mint/refresh token for THIS employee id (never reuse another emp's fuzzy token)
      const res = await api(`/hr/staff/${emp.id}/onboard-token`, {
        method: 'POST',
        body: JSON.stringify({ source: emp.source || 'system' }),
      });
      const token =
        res?.staff?.onboard_token ||
        String(res?.onboard_path || '').replace(/^\/?onboard\//, '');
      if (!token) throw new Error('QR token create nahi hua');
      const url = `${publicOrigin()}/onboard/${token}`;
      const qr = await makeQrDataUrl(url);
      setQrModal({ title: `Joining form — ${emp.full_name}`, url, qr });
      await onReload?.();
    } catch (e) {
      alert(e.message || 'Could not create QR');
    } finally {
      setBusy(false);
    }
  };

  const downloadJoiningPdf = async (emp) => {
    setBusy(true);
    try {
      const res = await api(`/hr/joining-forms/${emp.id}`);
      await generateJoiningFormPdf(res.form);
    } catch (e) {
      alert(e.message || 'No joining form yet');
    } finally {
      setBusy(false);
    }
  };

  const saveNew = async () => {
    if (!form.full_name.trim() || !form.designation.trim() || !form.department.trim()) {
      alert('Name, designation and department required');
      return;
    }
    setBusy(true);
    try {
      const res = await api('/hr/staff', {
        method: 'POST',
        body: JSON.stringify({
          full_name: form.full_name.trim(),
          designation: form.designation.trim(),
          department: form.department.trim(),
          whatsapp_number: form.whatsapp_number || '',
          dob: form.dob || null,
          joining_date: form.joining_date || null,
          email: form.email || '',
        }),
      });
      const token = res?.staff?.onboard_token || String(res?.onboard_path || '').replace('/onboard/', '');
      setForm({
        full_name: '',
        designation: 'Site Engineer',
        department: 'Engg. Division',
        whatsapp_number: '',
        dob: '',
        joining_date: '',
        email: '',
      });
      setShowAdd(false);
      await onReload?.();
      if (token) {
        const url = `${publicOrigin()}/onboard/${token}`;
        const qr = await makeQrDataUrl(url);
        setQrModal({
          title: `Joining form QR — ${res.staff?.full_name || 'Employee'}`,
          url,
          qr,
        });
      } else {
        alert('Saved in HR-only table. Joining QR create nahi hua — row pe QR dabao.');
      }
    } catch (e) {
      alert(e.message || 'Could not add HR employee');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id, name, source) => {
    if (source !== 'hr_only') {
      alert('System user (main table) yahan se delete nahi hota.');
      return;
    }
    if (!window.confirm(`Remove ${name} from HR-only register?`)) return;
    setBusy(true);
    try {
      await api(`/hr/staff/${id}`, { method: 'DELETE' });
      await onReload?.();
    } catch (e) {
      alert(e.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="hr-panel">
        <p className="hr-sub" style={{ marginTop: 0 }}>
          <b>System</b> + <b>HR-only</b> dono dikhte hain. Client dept/designation hide. Har employee pe{' '}
          <b>QR</b> → joining details form.
        </p>
        <div className="hr-toolbar">
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search employees…" />
          <span style={{ color: 'var(--hr-muted)', fontSize: '0.85rem' }}>{filtered.length} people</span>
          <button type="button" className="hr-btn" onClick={() => setShowAdd(true)}>
            + Add HR-only employee
          </button>
        </div>

        {showAdd && (
  <div className="hr-modal-backdrop" onClick={() => !busy && setShowAdd(false)} role="presentation">
    <div
      className="hr-modal hr-modal--form"
      onClick={(e) => e.stopPropagation()}
      role="dialog"
      aria-label="Add HR-only employee"
    >
      <div className="hr-modal-head">
        <h3>Add HR-only employee</h3>
        <button
          type="button"
          className="hr-modal-x"
          onClick={() => setShowAdd(false)}
          disabled={busy}
          aria-label="Close"
        >
          ×
        </button>
      </div>
      <p className="hr-sub" style={{ marginTop: 0 }}>
        Saved only in the HR register. TaskFlow users are not touched. A joining-form QR is shown after saving.
      </p>

      <div className="hr-form hr-form--modal">
        <label>Full name *
          <input
            value={form.full_name}
            onChange={(e) => setForm({ ...form, full_name: e.target.value })}
            autoFocus
          />
        </label>
        <label>Department *
          <select value={form.department} onChange={(e) => setForm({ ...form, department: e.target.value })}>
            {depts.map((d) => <option key={d} value={d}>{d}</option>)}
          </select>
        </label>
        <label className="full">Designation *
          <DesignationPicker
            value={form.designation}
            onChange={(v) => setForm({ ...form, designation: v })}
            designations={desigs}
            required
          />
        </label>
        <label>WhatsApp
          <input
            value={form.whatsapp_number}
            onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })}
            placeholder="91xxxxxxxxxx"
          />
        </label>
        <label>Email
          <input value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
        </label>
        <label>Date of birth
          <input type="date" value={form.dob} onChange={(e) => setForm({ ...form, dob: e.target.value })} />
        </label>
        <label>Joining date
          <input type="date" value={form.joining_date} onChange={(e) => setForm({ ...form, joining_date: e.target.value })} />
        </label>
      </div>

      <div className="hr-modal-actions">
        <button type="button" className="hr-btn ghost" disabled={busy} onClick={() => setShowAdd(false)}>
          Cancel
        </button>
        <button type="button" className="hr-btn" disabled={busy} onClick={saveNew}>
          {busy ? 'Saving…' : 'Save + show joining QR'}
        </button>
      </div>
    </div>
  </div>
)}

        {error && <div className="hr-error">{error}</div>}
        {loading ? (
          <div className="hr-empty">Loading…</div>
        ) : (
          <div className="hr-table-wrap">
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Name</th>
                  <th>Designation</th>
                  <th>Department</th>
                  <th>DOB</th>
                  <th>Source</th>
                  <th>WhatsApp</th>
                  <th>Joining form</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {!filtered.length ? (
                  <tr><td colSpan={9} className="hr-empty">No employees found.</td></tr>
                ) : (
                  filtered.map((u) => (
                    <tr key={`${u.source}-${u.id}`}>
                      <td>
                        {u.full_name || '—'}
                        {u.username ? <div style={{ fontSize: '0.75rem', opacity: 0.65 }}>{u.username}</div> : null}
                      </td>
                      <td>{u.designation || '—'}</td>
                      <td>{u.department || '—'}</td>
                      <td>
                        <input
                          type="date"
                          value={u.dob ? String(u.dob).slice(0, 10) : ''}
                          disabled={busy}
                          title="Birthday / DOB"
                          onChange={async (e) => {
                            const dob = e.target.value || null;
                            setBusy(true);
                            try {
                              if (u.source === 'hr_only') {
                                await api(`/hr/staff/${u.id}`, {
                                  method: 'PATCH',
                                  body: JSON.stringify({ dob }),
                                });
                              } else {
                                await api('/hr/profiles', {
                                  method: 'POST',
                                  body: JSON.stringify({
                                    employee_id: u.id,
                                    employee_name: u.full_name,
                                    dob,
                                    whatsapp_number: u.whatsapp_number || '',
                                  }),
                                });
                              }
                              await onReload?.();
                            } catch (err) {
                              alert(err.message || 'DOB save failed');
                            } finally {
                              setBusy(false);
                            }
                          }}
                        />
                      </td>
                      <td>
                        <span className={`hr-badge ${u.source === 'hr_only' ? 'warn' : 'ok'}`}>
                          {u.source === 'hr_only' ? 'HR-only' : 'System'}
                        </span>
                      </td>
                      <td>{u.whatsapp_number || '—'}</td>
                      <td>
                        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 4 }}>
                          <button
                            type="button"
                            className="hr-btn ghost hr-btn-icon"
                            disabled={busy}
                            onClick={() => openOnboardQr(u)}
                            title="Joining form QR"
                            aria-label="Joining form QR"
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                              <rect x="3" y="3" width="7" height="7" rx="1" />
                              <rect x="14" y="3" width="7" height="7" rx="1" />
                              <rect x="3" y="14" width="7" height="7" rx="1" />
                              <path d="M14 14h3v3h-3z" />
                              <path d="M20 14v3" />
                              <path d="M14 20h3" />
                              <path d="M20 20h.01" />
                            </svg>
                          </button>
                          {u.joining_form_submitted_at ? (
                            <button type="button" className="hr-btn ok" disabled={busy} onClick={() => downloadJoiningPdf(u)}>
                              PDF
                            </button>
                          ) : (
                            <span style={{ fontSize: '0.72rem', color: 'var(--hr-muted)' }}>pending</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span className={`hr-badge ${u.is_active === false ? 'bad' : 'ok'}`}>
                          {u.is_active === false ? 'Inactive' : 'Active'}
                        </span>
                      </td>
                      <td>
                        {u.source === 'hr_only' ? (
                          <button
                            type="button"
                            className="hr-btn ghost hr-btn-icon hr-btn-icon--danger"
                            disabled={busy}
                            onClick={() => remove(u.id, u.full_name, u.source)}
                            title="Delete"
                            aria-label="Delete"
                          >
                            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                              <path d="M3 6h18" />
                              <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                              <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                              <path d="M10 11v6" />
                              <path d="M14 11v6" />
                            </svg>
                          </button>
                        ) : '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {qrModal ? (
        <div className="hr-modal-backdrop" onClick={() => setQrModal(null)} role="presentation">
          <div className="hr-modal" onClick={(e) => e.stopPropagation()} role="dialog">
            <h3 style={{ marginTop: 0 }}>{qrModal.title}</h3>
            <p className="hr-sub">Candidate/employee is phone pe scan kare → form open hoga.</p>
            {qrModal.qr ? (
              <img src={qrModal.qr} alt="QR" style={{ width: 220, height: 220, display: 'block', margin: '0 auto' }} />
            ) : null}
            <p style={{ wordBreak: 'break-all', fontSize: '0.8rem' }}>
              <a href={qrModal.url} target="_blank" rel="noreferrer">{qrModal.url}</a>
            </p>
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <a
                className="hr-btn"
                href={qrModal.url}
                target="_blank"
                rel="noreferrer"
                style={{ textDecoration: 'none' }}
              >
                Open form
              </a>
              <button
                type="button"
                className="hr-btn ghost"
                onClick={() => {
                  navigator.clipboard?.writeText(qrModal.url);
                  alert('Link copied');
                }}
              >
                Copy link
              </button>
              <button type="button" className="hr-btn ghost" onClick={() => setQrModal(null)}>Close</button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}

function AttendanceView() {
  const [from, setFrom] = useState(() => {
    const d = new Date();
    d.setDate(1);
    return d.toISOString().slice(0, 10);
  });
  const [to, setTo] = useState(todayISO());
  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [section, setSection] = useState('office');
  const [timeFrom, setTimeFrom] = useState('');
  const [timeTo, setTimeTo] = useState('');
  const istTime = (v) => (v ? new Date(v).toLocaleTimeString('en-GB', { timeZone: 'Asia/Kolkata' }).slice(0, 5) : '');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const params = new URLSearchParams({ from, to });
      const data = await api(`/hr/attendance?${params.toString()}`);
      setRows(Array.isArray(data.attendance) ? data.attendance : []);
    } catch (e) {
      setError(e.message || 'Could not load attendance from existing attendance table.');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [from, to]);

  useEffect(() => {
    load();
  }, [load]);

  const [groups, setGroups] = useState({});
  const SHIFTS = { girl: ['09:30', '18:30'], boy: ['09:00', '19:00'] };

  useEffect(() => {
    api('/hr/attendance-groups').then((d) => setGroups(d.groups || {})).catch((e) => setError(e.message));
  }, []);

  const saveGroup = async (user_name, group) => {
    try {
      const d = await api('/hr/attendance-groups', { method: 'PUT', body: JSON.stringify({ user_name, group }) });
      setGroups(d.groups);
    } catch (e) {
      setError(e.message || 'Could not save timing');
    }
  };
  const office = section === 'office';
  const mins = (t) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  const hm = (m) => (m ? `${Math.floor(m / 60)}h ${String(m % 60).padStart(2, '0')}m` : '—');
  const over10 = (m) => (m > 10 ? m : 0); // 10 minutes or less is not counted

  const calc = (r) => {
    const i = istTime(r.clock_in);
    const o = istTime(r.clock_out);
    // Today's last punch may not be the final one, so early going waits until tomorrow
    const done = r.date < todayISO();
    let [shiftStart, shiftEnd] = SHIFTS[groups[r.user_name]] || SHIFTS.boy;
    // Saturday: everyone leaves at 6:30 pm
    if (shiftEnd && new Date(`${r.date}T00:00:00Z`).getUTCDay() === 6) shiftEnd = '18:30';
    const worked = i && o ? Math.max(0, mins(o) - mins(i)) : 0;
    // Sunday: all time worked is overtime, with no late or early going
    if (new Date(`${r.date}T00:00:00Z`).getUTCDay() === 0) return { worked, late: 0, early: 0, ot: over10(worked) };
    return {
      worked,
      late: i && shiftStart ? over10(mins(i) - mins(shiftStart)) : 0,
      early: o && shiftEnd && done ? over10(mins(shiftEnd) - mins(o)) : 0,
      ot: i && o && shiftStart && shiftEnd ? over10(mins(o) - mins(i) - (mins(shiftEnd) - mins(shiftStart))) : 0,
    };
  };

  const filtered = rows.filter((r) => {
    if (r.source !== section) return false;
    const t = istTime(r.clock_in);
    if ((timeFrom && (!t || t < timeFrom)) || (timeTo && (!t || t > timeTo))) return false;
    const s = q.trim().toLowerCase();
    if (!s) return true;
    return (
      (r.user_name || '').toLowerCase().includes(s) ||
      (r.name || '').toLowerCase().includes(s) ||
      (r.status || '').toLowerCase().includes(s)
    );
  });

  const people = [...new Map(rows.filter((r) => r.source === section).map((r) => [r.user_name, r.name || r.user_name]))]
    .sort((a, b) => String(a[1]).localeCompare(String(b[1])));

  const totals = {};
  filtered.forEach((r) => {
    const c = calc(r);
    const t = (totals[r.user_name] ||= { name: r.name || r.user_name, days: 0, worked: 0, late: 0, lateDays: 0, early: 0, earlyDays: 0, ot: 0, otDays: 0 });
    t.days += 1;
    t.worked += c.worked;
    ['late', 'early', 'ot'].forEach((k) => {
      t[k] += c[k];
      if (c[k]) t[`${k}Days`] += 1;
    });
  });

  const clock = (v) => (v ? new Date(v).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata', hour: '2-digit', minute: '2-digit' }) : '—');
  const detail = () => [
    ['Date', 'Employee', 'Clock in', 'Clock out', 'Worked', 'Late by', 'Early by', 'Overtime'],
    ...filtered.map((r) => {
      const c = calc(r);
      return [r.date, r.name || r.user_name, clock(r.clock_in), clock(r.clock_out), hm(c.worked), hm(c.late), hm(c.early), hm(c.ot)];
    }),
  ];
  const summary = () => [
    ['Employee', 'Days', 'Worked', 'Late days', 'Late time', 'Early days', 'Early time', 'Overtime days', 'Overtime'],
    ...Object.values(totals).map((t) => [t.name, t.days, hm(t.worked), t.lateDays, hm(t.late), t.earlyDays, hm(t.early), t.otDays, hm(t.ot)]),
  ];

  const addOutTime = async (r) => {
    const time = window.prompt(`Out time for ${r.name || r.user_name} on ${r.date} (24 hour, e.g. 16:00)`);
    if (!time) return;
    try {
      await api(`/hr/attendance/${r.id}/clock-out`, { method: 'PUT', body: JSON.stringify({ time: time.trim().padStart(5, '0') }) });
      load();
    } catch (e) {
      setError(e.message || 'Could not save Out time');
    }
  };

  const downloadExcel = async () => {
    try {
      const XLSX = await import('xlsx');
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(summary()), 'Summary');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(detail()), 'Daily');
      XLSX.writeFile(wb, `office-attendance_${from}_to_${to}.xlsx`);
    } catch (e) {
      setError(e.message || 'Excel download failed');
    }
  };

  const downloadPdf = async () => {
    try {
      const { jsPDF } = await import('jspdf');
      const { default: autoTable } = await import('jspdf-autotable');
      const doc = new jsPDF({ orientation: 'landscape' });
      doc.text(`Dip Projects - Office Attendance (${from} to ${to})`, 14, 14);
      const [sumHead, ...sumBody] = summary();
      autoTable(doc, { startY: 20, head: [sumHead], body: sumBody.map((row) => row.map((c) => (c === '—' ? '-' : c))), styles: { fontSize: 8 } });
      const [head, ...body] = detail().map((row) => row.map((c) => (c === '—' ? '-' : c)));
      autoTable(doc, { startY: doc.lastAutoTable.finalY + 8, head: [head], body, styles: { fontSize: 8 } });
      doc.save(`office-attendance_${from}_to_${to}.pdf`);
    } catch (e) {
      setError(e.message || 'PDF download failed');
    }
  };

  return (
    <div className="hr-panel">
      <div className="hr-toolbar">
        {[['office', 'Office (eSSL)'], ['site', 'Site (App)']].map(([id, label]) => (
          <button key={id} type="button" className={section === id ? 'hr-btn' : 'hr-btn ghost'} onClick={() => setSection(id)}>
            {label}
          </button>
        ))}
      </div>
      <div className="hr-toolbar hr-date-row">
        <label className="hr-field">
          <span className="hr-field-label">From</span>
          <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </label>
        <label className="hr-field">
          <span className="hr-field-label">To</span>
          <input type="date" value={to} onChange={(e) => setTo(e.target.value)} />
        </label>
        <label className="hr-field">
          <span className="hr-field-label">In time from</span>
          <input type="time" value={timeFrom} onChange={(e) => setTimeFrom(e.target.value)} />
        </label>
        <label className="hr-field">
          <span className="hr-field-label">In time to</span>
          <input type="time" value={timeTo} onChange={(e) => setTimeTo(e.target.value)} />
        </label>
        <label className="hr-field hr-field--grow">
          <span className="hr-field-label">Employee name</span>
          <input
            type="search"
            list="att-names"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Type or choose a name…"
            autoComplete="off"
          />
          <datalist id="att-names">
            {people.map(([user, name]) => <option key={user} value={name} />)}
          </datalist>
        </label>
        <button type="button" className="hr-btn ghost" onClick={load}>Refresh</button>
      </div>
      {office && people.length > 0 && (
        <details style={{ marginBottom: 12 }}>
          <summary>Girls list (tick once)</summary>
          {people.map(([user, name]) => (
            <label key={user} style={{ display: 'inline-block', margin: '6px 16px 0 0' }}>
              <input type="checkbox" checked={groups[user] === 'girl'} onChange={(e) => saveGroup(user, e.target.checked ? 'girl' : 'boy')} /> {name}
            </label>
          ))}
        </details>
      )}
      {office && !loading && filtered.length > 0 && (
        <div className="hr-table-wrap" style={{ marginBottom: 16 }}>
          <table className="hr-table">
            <thead>
              <tr><th>Employee</th><th>Timing</th><th>Days</th><th>Worked</th><th>Late</th><th>Early going</th><th>Overtime</th></tr>
            </thead>
            <tbody>
              {Object.entries(totals).map(([user, t]) => (
                <tr key={user}>
                  <td>{t.name}</td>
                  <td>{groups[user] === 'girl' ? '9:30 – 6:30' : '9:00 – 7:00'}</td>
                  <td>{t.days}</td>
                  <td>{hm(t.worked)}</td>
                  <td>{t.lateDays ? `${t.lateDays} days · ${hm(t.late)}` : '—'}</td>
                  <td>{t.earlyDays ? `${t.earlyDays} days · ${hm(t.early)}` : '—'}</td>
                  <td>{t.otDays ? `${t.otDays} days · ${hm(t.ot)}` : '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {office && (
        <div className="hr-toolbar">
          <button type="button" className="hr-btn" onClick={downloadExcel} disabled={loading || !filtered.length}>Download Excel</button>
          <button type="button" className="hr-btn ghost" onClick={downloadPdf} disabled={loading || !filtered.length}>Download PDF</button>
        </div>
      )}
      {error && <div className="hr-error">{error}</div>}
      {loading ? (
        <div className="hr-empty">Loading attendance…</div>
      ) : (
        <div className="hr-table-wrap">
          <table className="hr-table">
            <thead>
              <tr>
                <th>Date</th>
                <th>Employee</th>
                <th>Username</th>
                <th>Status</th>
                <th>Clock in</th>
                <th>Clock out</th>
                {office && <><th>Worked</th><th>Late by</th><th>Early by</th><th>Overtime</th></>}
              </tr>
            </thead>
            <tbody>
              {!filtered.length ? (
                <tr><td colSpan={office ? 10 : 6} className="hr-empty">No attendance in this range.</td></tr>
              ) : (
                filtered.map((r) => (
                  <tr key={r.id || `${r.date}-${r.user_name}`}>
                    <td>{r.date}</td>
                    <td>{r.name || r.user_name || '—'}</td>
                    <td>{r.user_name || '—'}</td>
                    <td><span className={`hr-badge ${statusBadge(r.status)}`}>{r.status || '—'}</span></td>
                    <td>{r.clock_in ? new Date(r.clock_in).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) : '—'}</td>
                    <td>{r.clock_out ? new Date(r.clock_out).toLocaleTimeString('en-IN', { timeZone: 'Asia/Kolkata' }) : office && r.clock_in && r.date < todayISO()
                      ? <button type="button" className="hr-btn ghost" onClick={() => addOutTime(r)}>Add out time</button>
                      : '—'}</td>
                    {office && ['worked', 'late', 'early', 'ot'].map((k) => <td key={k}>{hm(calc(r)[k])}</td>)}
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

function LeavesView({ bundle, loading, error, onReload }) {
  const [busy, setBusy] = useState(false);
  const [tab, setTab] = useState('site'); // site | mdo | office

  const counts = bundle?.counts || {};
  const rows =
    tab === 'site' ? bundle?.site || [] : tab === 'mdo' ? bundle?.mdo || [] : bundle?.office || [];

  const decide = async (id, decision) => {
    setBusy(true);
    try {
      await api(`/leaves/${id}/${decision}`, { method: 'PATCH', body: JSON.stringify({}) });
      await onReload();
    } catch (e) {
      alert(e.message || 'Failed');
    } finally {
      setBusy(false);
    }
  };

  const tabs = [
    { key: 'site', label: `Site (${counts.site || 0})`, pending: counts.site_pending || 0 },
    { key: 'mdo', label: `MDO Office (${counts.mdo || 0})`, pending: counts.mdo_pending || 0 },
    { key: 'office', label: `Office (${counts.office || 0})`, pending: counts.office_pending || 0 },
  ];

  return (
    <div className="hr-panel">
      <div className="hr-toolbar" style={{ flexWrap: 'wrap', gap: 8 }}>
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
          {tabs.map((t) => (
            <button
              key={t.key}
              type="button"
              className={`hr-btn ${tab === t.key ? '' : 'ghost'}`}
              onClick={() => setTab(t.key)}
              disabled={busy}
            >
              {t.label}
              {t.pending > 0 ? (
                <span style={{ marginLeft: 6, opacity: 0.85 }}>({t.pending} pending)</span>
              ) : null}
            </button>
          ))}
        </div>
        <button type="button" className="hr-btn ghost" onClick={onReload} disabled={busy}>
          Refresh
        </button>
      </div>
      <p className="hr-sub" style={{ marginTop: 0 }}>
        {tab === 'site'
          ? 'Site portal leaves — level / head approval status (view only).'
          : tab === 'mdo'
            ? 'MDO OFFICE department leaves from TaskFlow / office leave system.'
            : 'Other office department leaves (approve / reject when pending).'}
      </p>
      {error && <div className="hr-error">{error}</div>}
      {loading ? (
        <div className="hr-empty">Loading leaves…</div>
      ) : (
        <div className="hr-table-wrap">
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                {tab === 'site' ? <th>Site</th> : <th>Dept</th>}
                <th>From</th>
                <th>To</th>
                {tab === 'site' ? <th>Type</th> : <th>Half</th>}
                <th>Reason</th>
                <th>Status</th>
                {tab === 'site' ? (
                  <>
                    <th>Level</th>
                    <th>Head</th>
                  </>
                ) : (
                  <th>Buddy</th>
                )}
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {!rows.length ? (
                <tr>
                  <td colSpan={tab === 'site' ? 10 : 9} className="hr-empty">
                    No {tab === 'site' ? 'site' : tab === 'mdo' ? 'MDO' : 'office'} leave records.
                  </td>
                </tr>
              ) : (
                rows.map((l) => (
                  <tr key={`${l.channel}-${l.id}`}>
                    <td>
                      <div style={{ fontWeight: 600 }}>{l.employee_name || '—'}</div>
                      {l.username ? (
                        <div style={{ fontSize: '0.72rem', color: 'var(--hr-muted)' }}>{l.username}</div>
                      ) : null}
                    </td>
                    <td>{tab === 'site' ? l.site_name || '—' : l.department || '—'}</td>
                    <td>{l.from_date}</td>
                    <td>{l.to_date}</td>
                    <td>
                      {tab === 'site'
                        ? `${l.leave_type || '—'}${l.is_half_day
                          ? ` · ${l.half_day_period === 'first_half' ? '1st Half' : l.half_day_period === 'second_half' ? '2nd Half' : 'Half day'}`
                          : ''}`
                        : l.is_half_day
                          ? l.half_day_period === 'first_half'
                            ? '1st Half'
                            : l.half_day_period === 'second_half'
                              ? '2nd Half'
                              : 'Yes'
                          : '—'}
                    </td>
                    <td>{l.reason || '—'}</td>
                    <td>
                      <span className={`hr-badge ${statusBadge(l.status)}`}>{l.status}</span>
                    </td>
                    {tab === 'site' ? (
                      <>
                        <td>
                          <span className={`hr-badge ${statusBadge(l.level_status)}`}>
                            {l.level_status || '—'}
                          </span>
                        </td>
                        <td>
                          <span className={`hr-badge ${statusBadge(l.head_status)}`}>
                            {l.head_status || '—'}
                          </span>
                        </td>
                      </>
                    ) : (
                      <td>
                        {l.buddy_status ? (
                          <span className={`hr-badge ${statusBadge(l.buddy_status)}`}>
                            {l.buddy_status}
                          </span>
                        ) : (
                          '—'
                        )}
                      </td>
                    )}
                    <td>
                      {l.can_decide ? (
                        <span style={{ display: 'flex', gap: 6 }}>
                          <button
                            type="button"
                            className="hr-btn ok"
                            disabled={busy}
                            onClick={() => decide(l.id, 'approve')}
                          >
                            Approve
                          </button>
                          <button
                            type="button"
                            className="hr-btn warn"
                            disabled={busy}
                            onClick={() => decide(l.id, 'reject')}
                          >
                            Reject
                          </button>
                        </span>
                      ) : (
                        '—'
                      )}
                    </td>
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

function formatStatusAt(iso) {
  if (!iso) return '—';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso).slice(0, 16);
    return d.toLocaleString('en-IN', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  } catch {
    return String(iso).slice(0, 16);
  }
}

function StatusHistoryModal({ row, onClose }) {
  const title = row?.candidate_name || row?.designation || 'Recruitment';
  const hist = Array.isArray(row?.status_history) ? row.status_history : [];
  return (
    <div className="hr-modal-backdrop" onClick={onClose} role="presentation">
      <div className="hr-modal" onClick={(e) => e.stopPropagation()} role="dialog" style={{ maxWidth: 520, maxHeight: '85vh', overflow: 'auto' }}>
        <h3 style={{ marginTop: 0 }}>Status history — {title}</h3>
        <p className="hr-sub" style={{ marginTop: 0 }}>
          Kab konsa status change hua, kaun ne change kiya.
        </p>
        {!hist.length ? (
          <div className="hr-empty">No status history yet. Next change se yahan dikhega.</div>
        ) : (
          <ol style={{ margin: 0, paddingLeft: 18, display: 'flex', flexDirection: 'column', gap: 10 }}>
            {hist.map((h, i) => (
              <li key={`${h.at}-${i}`} style={{ fontSize: '0.85rem', lineHeight: 1.45 }}>
                <div style={{ fontWeight: 700 }}>
                  {h.from ? (
                    <>
                      {h.from} → <span style={{ color: '#6b2d0f' }}>{h.to}</span>
                    </>
                  ) : (
                    <span style={{ color: '#6b2d0f' }}>{h.to}</span>
                  )}
                </div>
                <div style={{ opacity: 0.75 }}>
                  {formatStatusAt(h.at)}
                  {h.by_name ? ` · ${h.by_name}` : ''}
                </div>
                {h.note ? <div style={{ opacity: 0.7, fontStyle: 'italic' }}>{h.note}</div> : null}
              </li>
            ))}
          </ol>
        )}
        <button type="button" className="hr-btn ghost" style={{ marginTop: 14 }} onClick={onClose}>Close</button>
      </div>
    </div>
  );
}

function lastStatusChange(row) {
  const hist = Array.isArray(row?.status_history) ? row.status_history : [];
  if (!hist.length) return null;
  return hist[hist.length - 1];
}

function applicationFieldRows(app = {}) {
  return [
    ['Form date', app.form_date],
    ['Full name', app.full_name],
    ["Father's name", app.father_name],
    ['Position applied', app.position_applied],
    ['Date of birth', app.dob],
    ['Gender', app.gender],
    ['Marital status', app.marital_status],
    ['Native place', app.native_place],
    ['Mobile', app.mobile],
    ['Alternate number', app.alternate_number],
    ['Email', app.email],
    ['Aadhaar', app.aadhaar],
    ['PAN', app.pan],
    ['Current address', app.current_address],
    ['Permanent address', app.permanent_address],
    ['Sources', Array.isArray(app.sources) ? app.sources.join(', ') : app.sources],
    ['Source (other)', app.source_other],
    ['Current organization', app.current_organization],
    ['Current designation', app.current_designation],
    ['Total experience', app.total_experience],
    ['Current CTC', app.current_ctc],
    ['Expected CTC', app.expected_ctc],
    ['Notice period', app.notice_period],
    ['Reason for change', app.reason_for_change],
  ].filter(([, v]) => v != null && String(v).trim() !== '');
}

function RecruitmentView({ requirements = [], walkInApps = [], onReload, busySet }) {
  const [busy, setBusy] = useState(false);
  const [subTab, setSubTab] = useState('requirements'); // requirements | walkins
  const [applyQr, setApplyQr] = useState(null);
  const [detail, setDetail] = useState(null);
  const [historyRow, setHistoryRow] = useState(null);
  const statuses = RECRUIT_STATUSES;
  const applyUrl = `${publicOrigin()}/apply`;

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const qr = await makeQrDataUrl(applyUrl);
      if (!cancelled) setApplyQr({ url: applyUrl, qr });
    })();
    return () => {
      cancelled = true;
    };
  }, [applyUrl]);

  const updateRequirement = async (id, patch) => {
    setBusy(true);
    busySet?.(true);
    try {
      await api(`/hr/recruitments/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      await onReload();
    } catch (e) {
      alert(e.message || 'Update failed');
    } finally {
      setBusy(false);
      busySet?.(false);
    }
  };

  const updateWalkIn = async (id, patch) => {
    setBusy(true);
    busySet?.(true);
    try {
      await api(`/hr/candidate-applications/${id}`, { method: 'PATCH', body: JSON.stringify(patch) });
      await onReload();
    } catch (e) {
      alert(e.message || 'Update failed');
    } finally {
      setBusy(false);
      busySet?.(false);
    }
  };

  const removeWalkIn = async (id, name) => {
    if (!window.confirm(`Delete application for ${name || 'this candidate'}?`)) return;
    setBusy(true);
    try {
      await api(`/hr/candidate-applications/${id}`, { method: 'DELETE' });
      await onReload();
    } catch (e) {
      alert(e.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const appDocs = (c) => {
    const d = c?.application?.documents || {};
    const links = [];
    if (d.cv?.url) links.push({ label: 'CV', url: d.cv.url });
    if (d.aadhaar_file?.url) links.push({ label: 'Aadhaar', url: d.aadhaar_file.url });
    if (d.pan_file?.url) links.push({ label: 'PAN', url: d.pan_file.url });
    if (d.photo?.url) links.push({ label: 'Photo', url: d.photo.url });
    if (d.bank_details?.url) links.push({ label: 'Bank', url: d.bank_details.url });
    if (d.salary_slip?.url) links.push({ label: 'Salary slip', url: d.salary_slip.url });
    (d.education_certs || []).forEach((f, i) => {
      if (f?.url) links.push({ label: `Education ${i + 1}`, url: f.url });
    });
    if (!links.length && c?.cv_url) links.push({ label: 'CV', url: c.cv_url });
    return links;
  };

  return (
    <div className="hr-panel">
      <p className="hr-sub" style={{ marginTop: 0 }}>
        <strong>Hiring requirements</strong> = Office se aayi openings.
        <strong> Walk-in applications</strong> = on-spot / QR form se jo candidate fill karta hai — alag table me poora form data.
      </p>

      <div className="hr-tabs" role="tablist" aria-label="Recruitment sections">
        <button
          type="button"
          className={`hr-tab${subTab === 'requirements' ? ' on' : ''}`}
          onClick={() => setSubTab('requirements')}
        >
          Hiring requirements
          <span className="hr-badge" style={{ marginLeft: 8 }}>{requirements.length}</span>
        </button>
        <button
          type="button"
          className={`hr-tab${subTab === 'walkins' ? ' on' : ''}`}
          onClick={() => setSubTab('walkins')}
        >
          Walk-in applications
          <span className="hr-badge" style={{ marginLeft: 8 }}>{walkInApps.length}</span>
        </button>
        <button type="button" className="hr-btn ghost" onClick={onReload} disabled={busy} style={{ marginLeft: 'auto' }}>
          Refresh
        </button>
      </div>

      {subTab === 'requirements' && (
        <>
          <h3 style={{ margin: '4px 0 10px', fontSize: '1.05rem' }}>Hiring requirements (from Office)</h3>
          <p className="hr-sub">
            Designation / experience / openings Office se aate hain. Status update yahin se karo — History me timeline rahegi.
          </p>
          <div className="hr-table-wrap">
            <table className="hr-table">
              <thead>
                <tr>
                  <th>Designation</th>
                  <th>Experience</th>
                  <th>Openings</th>
                  <th>Dept / Location</th>
                  <th>Urgency</th>
                  <th>From</th>
                  <th>Skills / notes</th>
                  <th>Status</th>
                  <th>History</th>
                </tr>
              </thead>
              <tbody>
                {!requirements.length ? (
                  <tr><td colSpan={9} className="hr-empty">No hiring requirements yet.</td></tr>
                ) : (
                  requirements.map((c) => {
                    const last = lastStatusChange(c);
                    return (
                      <tr key={c.id}>
                        <td>{c.designation || c.role_applied || '—'}</td>
                        <td>{c.experience_required || '—'}</td>
                        <td>{c.openings != null ? c.openings : '—'}</td>
                        <td>{[c.department, c.location].filter(Boolean).join(' · ') || '—'}</td>
                        <td>{c.urgency || 'Normal'}</td>
                        <td>{c.submitted_by_name || '—'}</td>
                        <td style={{ maxWidth: 220, fontSize: '0.78rem' }}>
                          {[c.skills, c.notes].filter(Boolean).join(' — ') || '—'}
                        </td>
                        <td>
                          <select
                            value={statuses.includes(c.status) ? c.status : (c.status || 'Request Received')}
                            disabled={busy}
                            onChange={(e) => updateRequirement(c.id, { status: e.target.value })}
                          >
                            {!statuses.includes(c.status) && c.status ? (
                              <option value={c.status}>{c.status}</option>
                            ) : null}
                            {statuses.map((s) => <option key={s}>{s}</option>)}
                          </select>
                          {last ? (
                            <div style={{ fontSize: '0.68rem', opacity: 0.7, marginTop: 4, maxWidth: 140 }}>
                              {last.from ? `${last.from} → ` : ''}{last.to}
                              <br />
                              {formatStatusAt(last.at)}
                            </div>
                          ) : null}
                        </td>
                        <td>
                          <button type="button" className="hr-btn ghost" onClick={() => setHistoryRow(c)}>
                            History
                          </button>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {subTab === 'walkins' && (
        <>
          <div className="hr-apply-qr">
            <div className="hr-apply-qr-code">
              {applyQr?.qr ? (
                <img src={applyQr.qr} alt="Apply QR" width={140} height={140} />
              ) : (
                <div className="hr-apply-qr-placeholder" />
              )}
            </div>
            <div className="hr-apply-qr-body">
              <div className="hr-apply-qr-title">Walk-in / on-spot application QR</div>
              <p className="hr-sub" style={{ margin: '0 0 8px' }}>
                Candidate form fill kare → saara data is table me save hota hai (requirements se alag).
              </p>
              <div className="hr-apply-qr-url">{applyUrl}</div>
              <div className="hr-apply-qr-actions">
                <button
                  type="button"
                  className="hr-btn"
                  onClick={() => {
                    navigator.clipboard?.writeText(applyUrl);
                    alert('Apply link copied');
                  }}
                >
                  Copy link
                </button>
                <a className="hr-btn ghost" href={applyUrl} target="_blank" rel="noreferrer">
                  Open form
                </a>
              </div>
            </div>
          </div>

          <h3 style={{ margin: '12px 0 8px', fontSize: '1.05rem' }}>Walk-in application forms</h3>
          <p className="hr-sub">
            Form ke saare fields yahan dikhte hain. Poora form dekhne ke liye <b>View details</b> dabao.
          </p>
          <div className="hr-table-wrap">
            <table className="hr-table hr-table--walkin">
              <thead>
                <tr>
                  <th>Sr.</th>
                  <th>Name</th>
                  <th>Position</th>
                  <th>Mobile</th>
                  <th>Aadhaar</th>
                  <th>Experience</th>
                  <th>CTC (cur / exp)</th>
                  <th>Notice</th>
                  <th>Submitted</th>
                  <th>Docs</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {!walkInApps.length ? (
                  <tr>
                    <td colSpan={12} className="hr-empty">
                      No walk-in forms yet. Share the QR / link above.
                    </td>
                  </tr>
                ) : (
                  walkInApps.map((c, i) => {
                    const app = c.application || {};
                    const docs = appDocs(c);
                    return (
                      <tr key={c.id}>
                        <td>{i + 1}</td>
                        <td>
                          <strong>{c.candidate_name || app.full_name || '—'}</strong>
                          {app.father_name ? (
                            <div style={{ fontSize: '0.72rem', opacity: 0.7 }}>S/o {app.father_name}</div>
                          ) : null}
                          {app.email ? (
                            <div style={{ fontSize: '0.7rem', opacity: 0.65 }}>{app.email}</div>
                          ) : null}
                        </td>
                        <td>{c.role_applied || app.position_applied || '—'}</td>
                        <td>{c.phone || app.mobile || '—'}</td>
                        <td style={{ fontFamily: 'ui-monospace, monospace', fontSize: '0.78rem' }}>
                          {c.aadhaar || app.aadhaar || '—'}
                        </td>
                        <td>{app.total_experience || '—'}</td>
                        <td style={{ fontSize: '0.78rem' }}>
                          {[app.current_ctc || '—', app.expected_ctc || '—'].join(' / ')}
                        </td>
                        <td>{app.notice_period || '—'}</td>
                        <td style={{ fontSize: '0.75rem', whiteSpace: 'nowrap' }}>
                          {c.created_at
                            ? new Date(c.created_at).toLocaleString('en-IN', {
                                day: 'numeric',
                                month: 'short',
                                year: 'numeric',
                                hour: '2-digit',
                                minute: '2-digit',
                              })
                            : app.form_date || '—'}
                        </td>
                        <td>
                          <div className="hr-cand-docs">
                            {docs.slice(0, 3).map((d) => (
                              <a
                                key={`${d.label}-${d.url}`}
                                className={`hr-cand-doc${d.label === 'CV' ? ' hr-cand-doc--cv' : ''}`}
                                href={d.url}
                                target="_blank"
                                rel="noreferrer"
                              >
                                {d.label}
                              </a>
                            ))}
                            {docs.length > 3 ? (
                              <span style={{ fontSize: '0.7rem', opacity: 0.7 }}>+{docs.length - 3}</span>
                            ) : null}
                          </div>
                        </td>
                        <td>
                          <select
                            value={statuses.includes(c.status) ? c.status : (c.status || 'Request Received')}
                            disabled={busy}
                            onChange={(e) => updateWalkIn(c.id, { status: e.target.value })}
                          >
                            {!statuses.includes(c.status) && c.status ? (
                              <option value={c.status}>{c.status}</option>
                            ) : null}
                            {statuses.map((s) => (
                              <option key={s}>{s}</option>
                            ))}
                          </select>
                        </td>
                        <td>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            <button type="button" className="hr-btn" onClick={() => setDetail(c)}>
                              View details
                            </button>
                            <button type="button" className="hr-btn ghost" onClick={() => setHistoryRow(c)}>
                              History
                            </button>
                            <button
                              type="button"
                              className="hr-btn ghost"
                              disabled={busy}
                              onClick={() => removeWalkIn(c.id, c.candidate_name)}
                            >
                              Delete
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </>
      )}

      {detail ? (
        <div className="hr-modal-backdrop" onClick={() => setDetail(null)} role="presentation">
          <div
            className="hr-modal hr-modal--wide"
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            style={{ maxWidth: 720, maxHeight: '90vh', overflow: 'auto' }}
          >
            <h3 style={{ marginTop: 0 }}>
              {detail.candidate_name || detail.application?.full_name || 'Application'}
            </h3>
            <p className="hr-sub" style={{ marginTop: 0 }}>
              Walk-in / QR form ·{' '}
              {detail.created_at
                ? new Date(detail.created_at).toLocaleString('en-IN')
                : detail.application?.form_date || ''}
            </p>

            {appDocs(detail).length ? (
              <div className="hr-cand-docs-modal" style={{ marginBottom: 14 }}>
                <strong style={{ fontSize: '0.85rem' }}>Documents</strong>
                <div className="hr-cand-docs" style={{ marginTop: 8 }}>
                  {appDocs(detail).map((d) => (
                    <a
                      key={`${d.label}-${d.url}`}
                      className={`hr-cand-doc${d.label === 'CV' ? ' hr-cand-doc--cv' : ''}`}
                      href={d.url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      {d.label}
                    </a>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="hr-app-detail-grid">
              {applicationFieldRows(detail.application || {}).map(([label, value]) => (
                <div key={label} className="hr-app-detail-row">
                  <div className="hr-app-detail-label">{label}</div>
                  <div className="hr-app-detail-value">{String(value)}</div>
                </div>
              ))}
            </div>

            {Array.isArray(detail.application?.education) && detail.application.education.some((e) => e.year || e.percentage || e.degree || e.board) ? (
              <div style={{ marginTop: 14 }}>
                <strong style={{ fontSize: '0.85rem' }}>Education</strong>
                <div className="hr-table-wrap" style={{ marginTop: 8 }}>
                  <table className="hr-table">
                    <thead>
                      <tr>
                        <th>Level</th>
                        <th>Degree</th>
                        <th>Board</th>
                        <th>Year</th>
                        <th>%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {detail.application.education
                        .filter((e) => e.year || e.percentage || e.degree || e.board)
                        .map((e) => (
                          <tr key={e.qualification}>
                            <td>{e.qualification || '—'}</td>
                            <td>{e.degree || '—'}</td>
                            <td>{e.board || '—'}</td>
                            <td>{e.year || '—'}</td>
                            <td>{e.percentage || '—'}</td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ) : null}

            <div style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap' }}>
              <button type="button" className="hr-btn ghost" onClick={() => setDetail(null)}>
                Close
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {historyRow ? (
        <StatusHistoryModal row={historyRow} onClose={() => setHistoryRow(null)} />
      ) : null}
    </div>
  );
}

function InsuranceView({ employees }) {
  const [rows, setRows] = useState([]);
  const [filter, setFilter] = useState('all');
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [form, setForm] = useState({
    employee_id: '',
    employee_name: '',
    policy_type: 'Accidental',
    policy_no: '',
    start_date: '',
    renew_date: '',
    status: 'Active',
    whatsapp_number: '',
    notes: '',
  });
  const [dobForm, setDobForm] = useState({ employee_id: '', employee_name: '', dob: '', whatsapp_number: '' });

  // Refs so the floating buttons can scroll straight to each form section.
  const insuranceFormRef = useRef(null);
  const birthdayFormRef = useRef(null);

  const scrollToSection = (ref) => {
    ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const load = useCallback(async () => {
    setBusy(true);
    setError('');
    try {
      const params = new URLSearchParams();
      if (filter && filter !== 'all') params.set('filter', filter);
      if (q.trim()) params.set('q', q.trim());
      const data = await api(`/hr/insurances?${params.toString()}`);
      setRows(data.insurances || []);
    } catch (e) {
      setError(e.message || 'Failed to load insurance');
      setRows([]);
    } finally {
      setBusy(false);
    }
  }, [filter, q]);

  useEffect(() => {
    load();
  }, [load]);

  const pickEmp = (id, forDob = false) => {
    const e = employees.find((x) => x.id === id);
    if (!e) return;
    if (forDob) {
      setDobForm((p) => ({
        ...p,
        employee_id: e.id,
        employee_name: e.full_name || '',
        whatsapp_number: e.phone || e.whatsapp || p.whatsapp_number,
      }));
    } else {
      setForm((p) => ({
        ...p,
        employee_id: e.id,
        employee_name: e.full_name || '',
        whatsapp_number: e.phone || e.whatsapp || p.whatsapp_number,
      }));
    }
  };

  const save = async () => {
    if (!form.employee_name || !form.renew_date) {
      alert('Employee name and renew date required');
      return;
    }
    setBusy(true);
    try {
      await api('/hr/insurances', { method: 'POST', body: JSON.stringify(form) });
      setForm({
        employee_id: '',
        employee_name: '',
        policy_type: 'Accidental',
        policy_no: '',
        start_date: '',
        renew_date: '',
        status: 'Active',
        whatsapp_number: '',
        notes: '',
      });
      await load();
    } catch (e) {
      alert(e.message || 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const patch = async (id, body) => {
    setBusy(true);
    try {
      await api(`/hr/insurances/${id}`, { method: 'PATCH', body: JSON.stringify(body) });
      await load();
    } catch (e) {
      alert(e.message || 'Update failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!window.confirm('Delete this insurance record?')) return;
    setBusy(true);
    try {
      await api(`/hr/insurances/${id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      alert(e.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  const saveDob = async () => {
    if (!dobForm.employee_name || !dobForm.dob) {
      alert('Employee and DOB required for birthday alerts');
      return;
    }
    setBusy(true);
    try {
      await api('/hr/profiles', { method: 'POST', body: JSON.stringify(dobForm) });
      alert('DOB / WhatsApp saved for birthday alerts');
      setDobForm({ employee_id: '', employee_name: '', dob: '', whatsapp_number: '' });
    } catch (e) {
      alert(e.message || 'Save failed');
    } finally {
      setBusy(false);
    }
  };

  const dueBadge = (d) => {
    if (d == null) return '';
    if (d < 0) return 'bad';
    if (d <= 3) return 'warn';
    return 'ok';
  };

  return (
    <>
      <div className="hr-panel">
        <div className="hr-toolbar">
          <h3 style={{ margin: 0, flex: 1 }}>Insurance register</h3>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} disabled={busy}>
            <option value="all">All</option>
            <option value="due">Due ≤4 days</option>
            <option value="overdue">Overdue</option>
            <option value="upcoming">Upcoming ≤30 days</option>
          </select>
          <input
            placeholder="Search name / policy…"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            style={{ maxWidth: 200 }}
          />
          <button type="button" className="hr-btn ghost" onClick={load} disabled={busy}>Refresh</button>
        </div>
        {error && <div className="hr-empty" style={{ color: 'crimson' }}>{error}</div>}
        <div className="hr-table-wrap">
          <table className="hr-table">
            <thead>
              <tr>
                <th>Employee</th>
                <th>Type</th>
                <th>Contact</th>
                <th>Renew date</th>
                <th>Days</th>
                <th>Aadhaar / PAN</th>
                <th>Status</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {!rows.length ? (
                <tr><td colSpan={8} className="hr-empty">No insurance records. Add below.</td></tr>
              ) : (
                rows.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <div>{r.employee_name}</div>
                      {r.designation ? <div style={{ fontSize: '0.75rem', opacity: 0.7 }}>{r.designation}</div> : null}
                    </td>
                    <td>{r.policy_type}</td>
                    <td>{r.whatsapp_number || '—'}</td>
                    <td>
                      <input
                        type="date"
                        value={r.renew_date ? String(r.renew_date).slice(0, 10) : ''}
                        disabled={busy}
                        onChange={(e) => patch(r.id, { renew_date: e.target.value })}
                      />
                    </td>
                    <td>
                      <span className={`hr-badge ${dueBadge(r.days_until)}`}>
                        {r.days_until == null ? '—' : r.days_until < 0 ? `-${Math.abs(r.days_until)}d` : `${r.days_until}d`}
                      </span>
                    </td>
                    <td style={{ fontSize: '0.8rem' }}>
                      {r.aadhaar || '—'}
                      <br />
                      {r.pan || '—'}
                    </td>
                    <td>
                      <select
                        value={r.status || 'Active'}
                        disabled={busy}
                        onChange={(e) => patch(r.id, { status: e.target.value })}
                      >
                        <option>Active</option>
                        <option>Pending arrange</option>
                        <option>HOLD</option>
                        <option>PENDING</option>
                        <option>Renewed</option>
                        <option>Expired</option>
                      </select>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="hr-btn ghost hr-btn-icon hr-btn-icon--danger"
                        disabled={busy}
                        onClick={() => remove(r.id)}
                        title="Delete"
                        aria-label="Delete"
                      >
                        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                          <path d="M3 6h18" />
                          <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                          <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                          <path d="M10 11v6" />
                          <path d="M14 11v6" />
                        </svg>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <div className="hr-panel hr-panel-insurance" ref={insuranceFormRef}>
        <h3 style={{ marginTop: 0 }}>Add / update insurance</h3>
        <p className="hr-sub">WhatsApp reminder ~8 AM IST, 3–4 days before renew (full Aadhaar/PAN/nominee pack to HR).</p>
        <div className="hr-form">
          <label className="full">Employee
            <select
              value={form.employee_id}
              onChange={(e) => {
                setForm((p) => ({ ...p, employee_id: e.target.value }));
                pickEmp(e.target.value, false);
              }}
            >
              <option value="">Select…</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.full_name}</option>
              ))}
            </select>
          </label>
          <label>Name
            <input value={form.employee_name} onChange={(e) => setForm({ ...form, employee_name: e.target.value })} />
          </label>
          <label>Policy type
            <select value={form.policy_type} onChange={(e) => setForm({ ...form, policy_type: e.target.value })}>
              <option>Accidental</option>
              <option>Mediclaim</option>
              <option>Life</option>
              <option>Other</option>
            </select>
          </label>
          <label>Policy no
            <input value={form.policy_no} onChange={(e) => setForm({ ...form, policy_no: e.target.value })} />
          </label>
          <label>Start date
            <input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} />
          </label>
          <label>Renew / arrange by
            <input type="date" value={form.renew_date} onChange={(e) => setForm({ ...form, renew_date: e.target.value })} />
          </label>
          <label>WhatsApp
            <input value={form.whatsapp_number} onChange={(e) => setForm({ ...form, whatsapp_number: e.target.value })} placeholder="91xxxxxxxxxx" />
          </label>
          <label className="full">Notes
            <input value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </label>
          <div className="actions">
            <button type="button" className="hr-btn" disabled={busy} onClick={save}>
              {busy ? 'Saving…' : 'Save insurance'}
            </button>
          </div>
        </div>
      </div>

      <div className="hr-panel hr-panel-birthday" ref={birthdayFormRef}>
        <h3 style={{ marginTop: 0 }}>Birthday profile (alerts)</h3>
        <p className="hr-sub">Save DOB so dashboard shows birthdays in 7 days and WhatsApp reminders can fire.</p>
        <div className="hr-form">
          <label className="full">Employee
            <select
              value={dobForm.employee_id}
              onChange={(e) => {
                setDobForm((p) => ({ ...p, employee_id: e.target.value }));
                pickEmp(e.target.value, true);
              }}
            >
              <option value="">Select…</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.full_name}</option>
              ))}
            </select>
          </label>
          <label>Name
            <input value={dobForm.employee_name} onChange={(e) => setDobForm({ ...dobForm, employee_name: e.target.value })} />
          </label>
          <label>Date of birth
            <input type="date" value={dobForm.dob} onChange={(e) => setDobForm({ ...dobForm, dob: e.target.value })} />
          </label>
          <label>WhatsApp
            <input value={dobForm.whatsapp_number} onChange={(e) => setDobForm({ ...dobForm, whatsapp_number: e.target.value })} />
          </label>
          <div className="actions">
            <button type="button" className="hr-btn" disabled={busy} onClick={saveDob}>Save DOB</button>
          </div>
        </div>
      </div>

      <div className="hr-fab-stack">
        <button
          type="button"
          className="hr-fab hr-fab-insurance"
          title="Go to Add / update insurance"
          onClick={() => scrollToSection(insuranceFormRef)}
        >
          +
          <span className="hr-fab-tip">Add insurance</span>
        </button>
        <button
          type="button"
          className="hr-fab hr-fab-birthday"
          title="Go to Birthday profile"
          onClick={() => scrollToSection(birthdayFormRef)}
        >
          +
          <span className="hr-fab-tip">Add birthday</span>
        </button>
      </div>
    </>
  );
}

function CvsView() {
  const [rows, setRows] = useState([]);
  const [roles, setRoles] = useState(CV_ROLES);
  const [roleFilter, setRoleFilter] = useState('');
  const [locationFilter, setLocationFilter] = useState('');
  const [experienceFilter, setExperienceFilter] = useState('');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [qr, setQr] = useState(null);
  const cvUrl = `${publicOrigin()}/cv-upload`;

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const data = await api('/hr/cvs');
      const list = Array.isArray(data.cvs) ? data.cvs : [];
      setRows(list);
      if (data.roles?.length) setRoles(data.roles);
      if (!list.length && data.count === 0) {
        /* empty is fine */
      }
    } catch (e) {
      setError(e.message || 'Could not load CVs');
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const dataUrl = await makeQrDataUrl(cvUrl);
      if (!cancelled) setQr({ url: cvUrl, qr: dataUrl });
    })();
    return () => {
      cancelled = true;
    };
  }, [cvUrl]);

  const filtered = useMemo(() => {
    return rows.filter((r) => {
      if (roleFilter && r.role !== roleFilter) return false;
      if (locationFilter && r.location !== locationFilter) return false;
      if (experienceFilter && r.experience !== experienceFilter) return false;
      return true;
    });
  }, [rows, roleFilter, locationFilter, experienceFilter]);

  const remove = async (id) => {
    if (!window.confirm('Delete this CV entry?')) return;
    setBusy(true);
    try {
      await api(`/hr/cvs/${id}`, { method: 'DELETE' });
      await load();
    } catch (e) {
      alert(e.message || 'Delete failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="hr-panel">
      <p className="hr-sub" style={{ marginTop: 0 }}>
        Walk-in / QR se aaye CVs yahan list hote hain. Role / location filter se filter kar sakte ho.
      </p>

      <div className="hr-apply-qr">
        <div className="hr-apply-qr-code">
          {qr?.qr ? (
            <img src={qr.qr} alt="CV upload QR" width={140} height={140} />
          ) : (
            <div className="hr-apply-qr-placeholder" />
          )}
        </div>
        <div className="hr-apply-qr-body">
          <div className="hr-apply-qr-title">CV upload QR / link</div>
          <p className="hr-sub" style={{ margin: '0 0 8px' }}>
            Scan karke form khulega — role, Fresher/Experience, location, PDF/DOC ya photos (max 6) → auto PDF.
          </p>
          <div className="hr-apply-qr-url">{cvUrl}</div>
          <div className="hr-apply-qr-actions">
            <button
              type="button"
              className="hr-btn"
              onClick={() => {
                navigator.clipboard?.writeText(cvUrl);
                alert('CV upload link copied');
              }}
            >
              Copy link
            </button>
            <a className="hr-btn ghost" href={cvUrl} target="_blank" rel="noreferrer">
              Open form
            </a>
            <button type="button" className="hr-btn ghost" onClick={load} disabled={loading || busy}>
              Refresh
            </button>
          </div>
        </div>
      </div>

      <div className="hr-filters" style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', margin: '12px 0' }}>
        <label className="hr-field" style={{ minWidth: 180 }}>
          <span>Filter by role</span>
          <select value={roleFilter} onChange={(e) => setRoleFilter(e.target.value)}>
            <option value="">All roles</option>
            {roles.map((r) => (
              <option key={r} value={r}>
                {r}
              </option>
            ))}
          </select>
        </label>
        <label className="hr-field" style={{ minWidth: 160 }}>
          <span>Filter by location</span>
          <select value={locationFilter} onChange={(e) => setLocationFilter(e.target.value)}>
            <option value="">All locations</option>
            <option value="Surat">Surat</option>
            <option value="Out of Surat">Out of Surat</option>
            <option value="Out of State">Out of State</option>
          </select>
        </label>
        <label className="hr-field" style={{ minWidth: 150 }}>
          <span>Fresher / Experience</span>
          <select value={experienceFilter} onChange={(e) => setExperienceFilter(e.target.value)}>
            <option value="">All</option>
            {CV_EXPERIENCE.map((ex) => (
              <option key={ex} value={ex}>
                {ex}
              </option>
            ))}
          </select>
        </label>
        {(roleFilter || locationFilter || experienceFilter) ? (
          <button
            type="button"
            className="hr-btn ghost"
            onClick={() => {
              setRoleFilter('');
              setLocationFilter('');
              setExperienceFilter('');
            }}
          >
            Clear filters
          </button>
        ) : null}
        <span className="hr-sub" style={{ marginLeft: 'auto' }}>
          {filtered.length} of {rows.length} CV{rows.length === 1 ? '' : 's'}
        </span>
      </div>

      {error ? (
        <div className="hr-error" style={{ marginBottom: 12 }}>
          {error}
          <button type="button" className="hr-btn ghost" style={{ marginLeft: 8 }} onClick={load}>
            Retry
          </button>
        </div>
      ) : null}
      {loading ? <div className="hr-empty">Loading CVs…</div> : null}

      {!loading && !error && (
        <p className="hr-sub" style={{ margin: '0 0 8px' }}>
          Showing <strong>{filtered.length}</strong> of <strong>{rows.length}</strong> saved CV
          {rows.length === 1 ? '' : 's'}
          {rows.length === 0 ? ' — submit from the QR form, then tap Refresh.' : '.'}
        </p>
      )}

      {!loading && (
        <div className="hr-table-wrap">
          <table className="hr-table">
            <thead>
              <tr>
                <th style={{ width: 56 }}>Sr.</th>
                <th>Name</th>
                <th>CV</th>
                <th>Role</th>
                <th>Fresher / Exp.</th>
                <th>Location</th>
                <th>Submitted</th>
                <th style={{ width: 90 }}>Action</th>
              </tr>
            </thead>
            <tbody>
              {!filtered.length ? (
                <tr>
                  <td colSpan={8} className="hr-empty">
                    {rows.length
                      ? 'No CVs match these filters.'
                      : 'No CVs yet. Share the QR / link above, then tap Refresh.'}
                  </td>
                </tr>
              ) : (
                filtered.map((row, i) => (
                  <tr key={row.id}>
                    <td>{i + 1}</td>
                    <td>
                      {row.full_name || '—'}
                      {row.mobile ? (
                        <div style={{ fontSize: '0.72rem', opacity: 0.7 }}>{row.mobile}</div>
                      ) : null}
                    </td>
                    <td>
                      {row.cv_url ? (
                        <a href={row.cv_url} target="_blank" rel="noreferrer" className="hr-link">
                          {row.cv_name || 'Open CV'}
                        </a>
                      ) : (
                        '—'
                      )}
                      {row.photos?.length ? (
                        <div style={{ fontSize: '0.7rem', opacity: 0.65, marginTop: 2 }}>
                          {row.photos.length} photo{row.photos.length === 1 ? '' : 's'} → PDF
                        </div>
                      ) : null}
                    </td>
                    <td>{row.role || '—'}</td>
                    <td>{row.experience || '—'}</td>
                    <td>{row.location || '—'}</td>
                    <td>
                      {row.created_at
                        ? new Date(row.created_at).toLocaleString('en-IN', {
                            day: 'numeric',
                            month: 'short',
                            year: 'numeric',
                            hour: '2-digit',
                            minute: '2-digit',
                          })
                        : '—'}
                    </td>
                    <td>
                      <button
                        type="button"
                        className="hr-btn ghost"
                        disabled={busy}
                        onClick={() => remove(row.id)}
                      >
                        Delete
                      </button>
                    </td>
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

function DocumentsView({ employees, user }) {
  const [tree, setTree] = useState({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [form, setForm] = useState({
    employee_id: '',
    doc_type: 'Insurance',
    title: '',
  });
  const [file, setFile] = useState(null);
  const [openDept, setOpenDept] = useState('');
  const [openDesig, setOpenDesig] = useState('');
  const [openPerson, setOpenPerson] = useState('');

  const load = useCallback(async () => {
    try {
      const data = await api('/hr/documents/tree');
      setTree(data.tree || {});
      setError('');
    } catch (e) {
      setError(e.message || 'Failed to load documents');
      setTree({});
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  const emp = employees.find((e) => String(e.id) === String(form.employee_id));

  const upload = async (e) => {
    e.preventDefault();
    if (!emp || !file) {
      alert('Select employee and file');
      return;
    }
    setBusy(true);
    try {
      const department = emp.department || 'General';
      const designation = emp.designation || 'Staff';
      const employee_name = emp.full_name || 'Employee';
      const file_path = `hr/employees/${safePathSeg(department)}/${safePathSeg(designation)}/${safePathSeg(employee_name)}/${Date.now()}_${safePathSeg(file.name)}`;
      // Signed URL / storage proxy — avoids Vercel ~4.5 MB body limit on /api/hr/documents
      const file_url = await uploadViaApi({
        path: file_path,
        blob: file,
        contentType: file.type || 'application/octet-stream',
        bucket: 'documents',
      });
      await api('/hr/documents', {
        method: 'POST',
        body: JSON.stringify({
          employee_id: emp.id,
          employee_name,
          department,
          designation,
          doc_type: form.doc_type,
          title: form.title || file.name,
          file_path,
          file_url,
          file_name: file.name,
        }),
      });
      setFile(null);
      setForm({ employee_id: '', doc_type: 'Insurance', title: '' });
      await load();
    } catch (err) {
      alert(err.message || 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id) => {
    if (!confirm('Delete this document?')) return;
    try {
      await api(`/hr/documents/${id}`, { method: 'DELETE' });
      await load();
    } catch (err) {
      alert(err.message || 'Delete failed');
    }
  };

  const depts = Object.keys(tree).sort();

  return (
    <>
      <div className="hr-panel">
        <h3 style={{ marginTop: 0 }}>Upload / register document</h3>
        <p className="hr-sub">
          Stored as folders: Department → Designation → files.
          QR joining form aur Recruitment apply form ke documents bhi yahin aate hain
          (Recruitment → Role → Candidate).
        </p>
        <form className="hr-form" onSubmit={upload}>
          <label>Employee
            <select value={form.employee_id} onChange={(e) => setForm({ ...form, employee_id: e.target.value })} required>
              <option value="">Select…</option>
              {employees.map((e) => (
                <option key={e.id} value={e.id}>{e.full_name}</option>
              ))}
            </select>
          </label>
          <label>Type
            <select value={form.doc_type} onChange={(e) => setForm({ ...form, doc_type: e.target.value })}>
              {DOC_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </label>
          <label>Title<input value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <div className="full hr-file">
            <span className="hr-field-label">Attach document</span>
            <div className="hr-file-box">
              <label className="hr-file-btn">
                <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                  <path d="M21.44 11.05l-9.19 9.19a6 6 0 0 1-8.49-8.49l9.19-9.19a4 4 0 0 1 5.66 5.66l-9.2 9.19a2 2 0 0 1-2.83-2.83l8.49-8.48" />
                </svg>
                Choose file
                <input
                  type="file"
                  onChange={(e) => setFile(e.target.files?.[0] || null)}
                  required
                />
              </label>
              <span className={`hr-file-name${file ? '' : ' is-empty'}`}>
                {file ? file.name : 'No file selected — PDF / image / docs'}
              </span>
            </div>
          </div>
          <div className="actions">
            <button type="submit" className="hr-btn" disabled={busy}>{busy ? 'Uploading…' : 'Upload to folder'}</button>
            <button type="button" className="hr-btn ghost" onClick={load}>Refresh folders</button>
          </div>
        </form>
        {error && <div className="hr-error">{error}</div>}
      </div>
      <div className="hr-panel">
        <h3 style={{ marginTop: 0 }}>Document folders</h3>
        {!depts.length ? (
          <div className="hr-empty">No documents yet.</div>
        ) : (
          depts.map((dept) => (
            <div key={dept} style={{ marginBottom: 10 }}>
              <button type="button" className="hr-tab on" style={{ marginBottom: 6 }} onClick={() => setOpenDept(openDept === dept ? '' : dept)}>
                📁 {dept}
              </button>
              {openDept === dept && Object.keys(tree[dept] || {}).sort().map((desig) => {
                const people = tree[dept][desig] || {};
                const personKeys = Object.keys(people).sort();
                const fileCount = personKeys.reduce((n, p) => n + (people[p]?.length || 0), 0);
                const desigKey = `${dept}/${desig}`;
                return (
                  <div key={desig} style={{ marginLeft: 16, marginBottom: 8 }}>
                    <button type="button" className="hr-tab" onClick={() => setOpenDesig(openDesig === desigKey ? '' : desigKey)}>
                      📂 {desig} ({fileCount})
                    </button>
                    {openDesig === desigKey && personKeys.map((person) => {
                      const personKey = `${desigKey}/${person}`;
                      const files = people[person] || [];
                      return (
                        <div key={person} style={{ marginLeft: 16, marginTop: 6, marginBottom: 6 }}>
                          <button
                            type="button"
                            className="hr-tab"
                            onClick={() => setOpenPerson(openPerson === personKey ? '' : personKey)}
                          >
                            👤 {person} ({files.length})
                          </button>
                          {openPerson === personKey && (
                            <div className="hr-table-wrap" style={{ marginTop: 8 }}>
                              <table className="hr-table">
                                <thead>
                                  <tr><th>Type</th><th>Title</th><th>File</th><th></th></tr>
                                </thead>
                                <tbody>
                                  {files.map((d) => (
                                    <tr key={d.id}>
                                      <td><span className="hr-badge">{d.doc_type || d.category || 'Other'}</span></td>
                                      <td>{d.title || d.file_name || '—'}</td>
                                      <td>{d.file_url ? <a href={d.file_url} target="_blank" rel="noreferrer">{d.file_name || 'Open'}</a> : '—'}</td>
                                      <td><button type="button" className="hr-btn ghost" onClick={() => remove(d.id)}>Delete</button></td>
                                    </tr>
                                  ))}
                                </tbody>
                              </table>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          ))
        )}
        {user ? null : null}
      </div>
    </>
  );
}

function PayrollView({ employees }) {
  const [empId, setEmpId] = useState('');
  const [month, setMonth] = useState(monthISO());
  const [payDate, setPayDate] = useState(todayISO());
  const [paidDays, setPaidDays] = useState('26');
  const [lopDays, setLopDays] = useState('0');
  const [earnings, setEarnings] = useState([
    { label: 'Basic', amt: 20000 },
    { label: 'HRA', amt: 8000 },
    { label: 'Special Allowance', amt: 5000 },
  ]);
  const [deductions, setDeductions] = useState([
    { label: 'PF', amt: 1800 },
    { label: 'Professional Tax', amt: 200 },
  ]);
  const [busy, setBusy] = useState(false);

  const emp = employees.find((e) => e.id === empId);

  const gross = earnings.reduce((s, r) => s + (Number(r.amt) || 0), 0);
  const totalDeductions = deductions.reduce((s, r) => s + (Number(r.amt) || 0), 0);
  const netPayable = gross - totalDeductions;

  const updateRow = (list, setList, idx, key, val) => {
    const next = list.map((r, i) => (i === idx ? { ...r, [key]: key === 'amt' ? Number(val) || 0 : val } : r));
    setList(next);
  };

  const download = async () => {
    if (!emp) {
      alert('Select an employee');
      return;
    }
    setBusy(true);
    try {
      await generateSalarySlipPdf({
        companyName: 'Dip Projects',
        companyAddr: '407/A, Trinity Business Park, L.P Savani Road, Adajan',
        companyCity: 'Surat-395009',
        companyCountry: 'India',
        empName: emp.full_name,
        empId: emp.username,
        designation: emp.designation || '',
        department: emp.department || '',
        month,
        payDate,
        paidDays,
        lopDays,
        earnings,
        deductions,
        gross,
        totalDeductions,
        netPayable,
        amountWords: amountInWords(netPayable),
      });
    } catch (e) {
      alert(e.message || 'PDF failed');
    } finally {
      setBusy(false);
    }
  };

  const money = (n) =>
    `₹${Number(n || 0).toLocaleString('en-IN', { maximumFractionDigits: 0 })}`;

  return (
    <div className="hr-panel hr-payroll">
      <div className="hr-payroll-head">
        <div>
          <h3 className="hr-payroll-title">
            <span className="hr-panel-title-ico" aria-hidden>{Ico.payroll}</span>
            Salary slip
          </h3>
          <p className="hr-sub">Fill employee & pay period, adjust earnings / deductions, then download PDF.</p>
        </div>
      </div>

      <section className="hr-payroll-card">
        <div className="hr-payroll-card-label">Employee & period</div>
        <div className="hr-payroll-meta">
          <label className="hr-field hr-payroll-emp">
            <span className="hr-field-label">Employee</span>
            <select value={empId} onChange={(e) => setEmpId(e.target.value)}>
              <option value="">Select employee…</option>
              {employees.filter((e) => e.is_active !== false).map((e) => (
                <option key={e.id} value={e.id}>{e.full_name}</option>
              ))}
            </select>
          </label>
          <label className="hr-field">
            <span className="hr-field-label">Month</span>
            <input type="month" value={month} onChange={(e) => setMonth(e.target.value)} />
          </label>
          <label className="hr-field">
            <span className="hr-field-label">Pay date</span>
            <input type="date" value={payDate} onChange={(e) => setPayDate(e.target.value)} />
          </label>
          <label className="hr-field">
            <span className="hr-field-label">Paid days</span>
            <input inputMode="numeric" value={paidDays} onChange={(e) => setPaidDays(e.target.value)} />
          </label>
          <label className="hr-field">
            <span className="hr-field-label">LOP days</span>
            <input inputMode="numeric" value={lopDays} onChange={(e) => setLopDays(e.target.value)} />
          </label>
        </div>
        {emp ? (
          <div className="hr-payroll-emp-chip">
            <strong>{emp.full_name}</strong>
            <span>{emp.designation || '—'}</span>
            <span>{emp.department || '—'}</span>
          </div>
        ) : null}
      </section>

      <div className="hr-payroll-cols">
        <section className="hr-payroll-card hr-payroll-card--earn">
          <div className="hr-payroll-card-head">
            <div className="hr-payroll-card-label">Earnings</div>
            <span className="hr-payroll-card-sum">{money(gross)}</span>
          </div>
          <div className="hr-payroll-rows">
            <div className="hr-payroll-row hr-payroll-row--head">
              <span>Component</span>
              <span>Amount (₹)</span>
              <span />
            </div>
            {earnings.map((r, i) => (
              <div className="hr-payroll-row" key={`e-${i}`}>
                <input
                  className="hr-payroll-name"
                  value={r.label}
                  onChange={(e) => updateRow(earnings, setEarnings, i, 'label', e.target.value)}
                  placeholder="Component"
                />
                <input
                  className="hr-payroll-amt"
                  type="number"
                  min="0"
                  value={r.amt}
                  onChange={(e) => updateRow(earnings, setEarnings, i, 'amt', e.target.value)}
                />
                <button
                  type="button"
                  className="hr-btn ghost hr-btn-icon hr-btn-icon--danger"
                  onClick={() => setEarnings(earnings.filter((_, j) => j !== i))}
                  title="Remove"
                  aria-label="Remove earning"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M3 6h18" />
                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="hr-btn ghost hr-payroll-add"
            onClick={() => setEarnings([...earnings, { label: 'Allowance', amt: 0 }])}
          >
            + Add earning
          </button>
        </section>

        <section className="hr-payroll-card hr-payroll-card--deduct">
          <div className="hr-payroll-card-head">
            <div className="hr-payroll-card-label">Deductions</div>
            <span className="hr-payroll-card-sum hr-payroll-card-sum--deduct">{money(totalDeductions)}</span>
          </div>
          <div className="hr-payroll-rows">
            <div className="hr-payroll-row hr-payroll-row--head">
              <span>Component</span>
              <span>Amount (₹)</span>
              <span />
            </div>
            {deductions.map((r, i) => (
              <div className="hr-payroll-row" key={`d-${i}`}>
                <input
                  className="hr-payroll-name"
                  value={r.label}
                  onChange={(e) => updateRow(deductions, setDeductions, i, 'label', e.target.value)}
                  placeholder="Component"
                />
                <input
                  className="hr-payroll-amt"
                  type="number"
                  min="0"
                  value={r.amt}
                  onChange={(e) => updateRow(deductions, setDeductions, i, 'amt', e.target.value)}
                />
                <button
                  type="button"
                  className="hr-btn ghost hr-btn-icon hr-btn-icon--danger"
                  onClick={() => setDeductions(deductions.filter((_, j) => j !== i))}
                  title="Remove"
                  aria-label="Remove deduction"
                >
                  <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                    <path d="M3 6h18" />
                    <path d="M8 6V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                    <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
                    <path d="M10 11v6" />
                    <path d="M14 11v6" />
                  </svg>
                </button>
              </div>
            ))}
          </div>
          <button
            type="button"
            className="hr-btn ghost hr-payroll-add"
            onClick={() => setDeductions([...deductions, { label: 'Deduction', amt: 0 }])}
          >
            + Add deduction
          </button>
        </section>
      </div>

      <section className="hr-payroll-summary">
        <div className="hr-payroll-stat">
          <span className="hr-payroll-stat-label">Gross</span>
          <strong className="hr-payroll-stat-val">{money(gross)}</strong>
        </div>
        <div className="hr-payroll-stat hr-payroll-stat--deduct">
          <span className="hr-payroll-stat-label">Deductions</span>
          <strong className="hr-payroll-stat-val">{money(totalDeductions)}</strong>
        </div>
        <div className="hr-payroll-stat hr-payroll-stat--net">
          <span className="hr-payroll-stat-label">Net payable</span>
          <strong className="hr-payroll-stat-val">{money(netPayable)}</strong>
        </div>
        <button
          type="button"
          className="hr-btn hr-payroll-download"
          disabled={busy || !empId}
          onClick={download}
        >
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" />
            <polyline points="7 10 12 15 17 10" />
            <line x1="12" y1="15" x2="12" y2="3" />
          </svg>
          {busy ? 'Generating…' : 'Download salary slip PDF'}
        </button>
      </section>
    </div>
  );
}

function LettersView({ employees, onEmployeesReload, departments, designations }) {
  const depts = [...new Set([...(departments?.length ? departments : HR_DEPARTMENTS_FALLBACK), 'Site Engineer'])]
  .sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }));
  const desigs = [...(designations?.length ? designations : HR_DESIGNATIONS_FALLBACK)]
    .sort((a, b) => String(a).localeCompare(String(b), undefined, { sensitivity: 'base' }));
  const [letterTab, setLetterTab] = useState('exp');
  const [busy, setBusy] = useState(false);
  const [nameMode, setNameMode] = useState('new'); // new | existing
  const [selectedEmpId, setSelectedEmpId] = useState('');
  const [saveAsEmployee, setSaveAsEmployee] = useState(true);
  const [newEmpMeta, setNewEmpMeta] = useState({
    department: 'Engg. Division',
    whatsapp_number: '',
    dob: '',
  });

  const [exp, setExp] = useState({
    name: '',
    gender: 'Male',
    designation: 'Site Engineer',
    fromDate: '',
    toDate: '',
  });

  const [templateId, setTemplateId] = useState('site');
  const template = OFFER_TEMPLATES.find((t) => t.id === templateId) || OFFER_TEMPLATES[0];
  const [offerFields, setOfferFields] = useState({
    title: 'MR',
    candidateName: '',
    designation: 'SITE HEAD',
    workTimings: '9.00 a.m. to 6.30 p.m.',
    probationSalary: '120000',
    revisedSalary: '125000',
    includeProbationSalaryRevision: true,
    includeFoodStayByClient: false,
    includeFurtherIncrement: false,
    includeProbationHike: true,
    includeProjectIncentive: true,
    incrementAfterMonths: '',
    incrementAmount: '',
  });

  useEffect(() => {
    setOfferFields((prev) => {
      const next = { ...prev };
      template.fields.forEach((f) => {
        if (next[f] === undefined) next[f] = '';
      });
      if (templateId === 'sales') {
        if (!next.designation || next.designation === 'SITE HEAD') next.designation = 'Sales Executive';
        if (!next.workTimings || next.workTimings.startsWith('9.00')) next.workTimings = '9:30 a.m. to 6:30 p.m.';
        if (!next.probationSalary || next.probationSalary === '120000') next.probationSalary = '40000';
        if (!next.revisedPercent) next.revisedPercent = '10';
        if (!next.projectIncentivePercent) next.projectIncentivePercent = '5';
        if (!next.title || next.title === 'MR') next.title = 'MS';
      } else {
        if (!next.designation || next.designation === 'Sales Executive') next.designation = 'SITE HEAD';
        if (!next.workTimings || next.workTimings.includes('9:30')) next.workTimings = '9.00 a.m. to 6.30 p.m.';
        if (!next.probationSalary || next.probationSalary === '40000') next.probationSalary = '120000';
        if (!next.revisedSalary) next.revisedSalary = '125000';
        if (next.includeProbationSalaryRevision === undefined) next.includeProbationSalaryRevision = true;
      }
      return next;
    });
  }, [templateId, template.fields]);

  const fillFromEmp = (id) => {
    setSelectedEmpId(id);
    const e = employees.find((x) => x.id === id);
    if (!e) return;
    setNameMode('existing');
    setExp((p) => ({
      ...p,
      name: e.full_name || '',
      designation: e.designation || p.designation,
    }));
    setOfferFields((p) => ({
      ...p,
      candidateName: e.full_name || '',
      designation: e.designation || p.designation,
    }));
  };

  const switchToNewName = () => {
    setNameMode('new');
    setSelectedEmpId('');
    setOfferFields((p) => ({ ...p, candidateName: '' }));
  };

  const genExp = async () => {
    if (!exp.name?.trim() || !exp.designation?.trim() || !exp.fromDate?.trim() || !exp.toDate?.trim()) {
      alert('Fill name, designation, from and to dates');
      return;
    }
    setBusy(true);
    try {
      await generateExpCertificatePdf({
        name: exp.name.trim(),
        designation: exp.designation.trim(),
        fromDate: exp.fromDate.trim(),
        toDate: exp.toDate.trim(),
        gender: exp.gender || 'Male',
        companyName: exp.companyName,
      });
    } catch (e) {
      console.error('exp cert pdf', e);
      alert(e?.message || 'Experience letter download failed');
    } finally {
      setBusy(false);
    }
  };

  const genOffer = async () => {
    if (!offerFields.candidateName || !offerFields.designation) {
      alert('Candidate name and designation are required');
      return;
    }
    setBusy(true);
    try {
      if (nameMode === 'new' && saveAsEmployee) {
        await api('/hr/staff', {
          method: 'POST',
          body: JSON.stringify({
            full_name: offerFields.candidateName.trim(),
            department: newEmpMeta.department || 'Engg. Division',
            designation: offerFields.designation || 'Staff',
            whatsapp_number: newEmpMeta.whatsapp_number || '',
            dob: newEmpMeta.dob || null,
            joining_date: offerFields.joiningDate || null,
          }),
        });
        await onEmployeesReload?.();
        alert('Saved to HR register (not TaskFlow login). Letters dropdown mein available.');
      }
      await generateOfferLetterPdf(templateId, offerFields);
    } catch (e) {
      alert(e.message || 'Failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="hr-tabs">
        <button type="button" className={letterTab === 'exp' ? 'hr-tab on' : 'hr-tab'} onClick={() => setLetterTab('exp')}>Experience letter</button>
        <button type="button" className={letterTab === 'offer' ? 'hr-tab on' : 'hr-tab'} onClick={() => setLetterTab('offer')}>Offer letter</button>
      </div>

      <div className="hr-panel">
        {letterTab === 'exp' ? (
          <>
            <label style={{ display: 'block', marginBottom: 12, fontSize: '0.85rem', fontWeight: 600, color: 'var(--hr-muted)' }}>
              Prefill from employee
              <select style={{ display: 'block', marginTop: 6, width: '100%', maxWidth: 360 }} onChange={(e) => fillFromEmp(e.target.value)} defaultValue="">
                <option value="">Select employee (optional)…</option>
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>{e.full_name}</option>
                ))}
              </select>
            </label>
            <div className="hr-form">
              <label>Name<input value={exp.name} onChange={(e) => setExp({ ...exp, name: e.target.value })} /></label>
              <label>Gender
                <select value={exp.gender} onChange={(e) => setExp({ ...exp, gender: e.target.value })}>
                  <option>Male</option>
                  <option>Female</option>
                </select>
              </label>
              <label>Designation<input value={exp.designation} onChange={(e) => setExp({ ...exp, designation: e.target.value })} /></label>
              <label>From date
                <input type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(exp.fromDate) ? exp.fromDate : ''} onChange={(e) => setExp({ ...exp, fromDate: e.target.value })} />
              </label>
              <label>To date
                <input type="date" value={/^\d{4}-\d{2}-\d{2}$/.test(exp.toDate) ? exp.toDate : ''} onChange={(e) => setExp({ ...exp, toDate: e.target.value })} />
              </label>
              <div className="actions">
                <button type="button" className="hr-btn" disabled={busy} onClick={genExp}>
                  {busy ? 'Generating…' : 'Download experience certificate PDF'}
                </button>
              </div>
            </div>
          </>
        ) : (
          <div className="hr-form">
            <div className="full" style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', marginBottom: 4 }}>
              <span style={{ fontSize: '0.85rem', fontWeight: 700, color: 'var(--hr-muted)' }}>Employee name</span>
              <button
                type="button"
                className={nameMode === 'new' ? 'hr-btn' : 'hr-btn ghost'}
                onClick={switchToNewName}
              >
                + New employee name
              </button>
              <button
                type="button"
                className={nameMode === 'existing' ? 'hr-btn' : 'hr-btn ghost'}
                onClick={() => setNameMode('existing')}
              >
                Existing employee
              </button>
            </div>

            {nameMode === 'existing' ? (
              <label className="full">Select employee
                <select
                  value={selectedEmpId}
                  onChange={(e) => fillFromEmp(e.target.value)}
                >
                  <option value="">Select…</option>
                  {employees.map((e) => (
                    <option key={e.id} value={e.id}>{e.full_name}</option>
                  ))}
                </select>
              </label>
            ) : (
              <label className="full">New employee / candidate full name
                <input
                  value={offerFields.candidateName || ''}
                  onChange={(e) => setOfferFields({ ...offerFields, candidateName: e.target.value })}
                  placeholder="Type new name here (e.g. Aayushi Shah)"
                  autoFocus
                />
              </label>
            )}

            {nameMode === 'existing' && (
              <label className="full">Name on letter (editable)
                <input
                  value={offerFields.candidateName || ''}
                  onChange={(e) => setOfferFields({ ...offerFields, candidateName: e.target.value })}
                />
              </label>
            )}

            {nameMode === 'new' && (
              <>
                <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={saveAsEmployee}
                    onChange={(e) => setSaveAsEmployee(e.target.checked)}
                  />
                  Save to HR-only table (main users mein nahi — Letters dropdown mein aayega)
                </label>
                {saveAsEmployee && (
                  <>
                    <label>Department *
                      <select
                        value={newEmpMeta.department}
                        onChange={(e) => setNewEmpMeta({ ...newEmpMeta, department: e.target.value })}
                      >
                        {depts.map((d) => <option key={d} value={d}>{d}</option>)}
                      </select>
                    </label>
                    <label>WhatsApp
                      <input
                        value={newEmpMeta.whatsapp_number}
                        onChange={(e) => setNewEmpMeta({ ...newEmpMeta, whatsapp_number: e.target.value })}
                        placeholder="91xxxxxxxxxx"
                      />
                    </label>
                    <label>Date of birth
                      <input
                        type="date"
                        value={newEmpMeta.dob}
                        onChange={(e) => setNewEmpMeta({ ...newEmpMeta, dob: e.target.value })}
                      />
                    </label>
                  </>
                )}
              </>
            )}

            <label className="full">Format (Word samples)
              <select value={templateId} onChange={(e) => setTemplateId(e.target.value)}>
                {OFFER_TEMPLATES.map((t) => (
                  <option key={t.id} value={t.id}>{t.label}</option>
                ))}
              </select>
            </label>
            <p className="full" style={{ margin: 0, fontSize: '0.85rem', color: 'var(--hr-muted)' }}>
              {templateId === 'sales'
                ? 'Ishwari / Sales Executive letter — sales duties, % hike, project incentive, travel.'
                : 'Satish / SITE HEAD letter — same format; only designation & salary fields change.'}
            </p>

            <label>Title
              <select value={offerFields.title || 'MR'} onChange={(e) => setOfferFields({ ...offerFields, title: e.target.value })}>
                <option value="MR">MR</option>
                <option value="MS">MS</option>
                <option value="MRS">MRS</option>
              </select>
            </label>
            <label>Designation
              <DesignationPicker
                value={offerFields.designation || ''}
                onChange={(v) => setOfferFields({ ...offerFields, designation: v })}
                designations={desigs}
                required
              />
            </label>
            <label>Joining date
              <input value={offerFields.joiningDate || ''} onChange={(e) => setOfferFields({ ...offerFields, joiningDate: e.target.value })} placeholder="e.g. 1 OCT 2026" />
            </label>
            <label>Working hours
              <input value={offerFields.workTimings || ''} onChange={(e) => setOfferFields({ ...offerFields, workTimings: e.target.value })} />
            </label>
            <label>Probation salary (₹)
              <input value={offerFields.probationSalary || ''} onChange={(e) => setOfferFields({ ...offerFields, probationSalary: e.target.value })} />
            </label>

            {templateId === 'sales' ? (
              <>
                <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={offerFields.includeProbationHike !== false}
                    onChange={(e) => setOfferFields({ ...offerFields, includeProbationHike: e.target.checked })}
                  />
                  Add after-probation hike % sentence
                </label>
                {offerFields.includeProbationHike !== false && (
                  <label>Hike after probation (%)
                    <input value={offerFields.revisedPercent || ''} onChange={(e) => setOfferFields({ ...offerFields, revisedPercent: e.target.value })} />
                  </label>
                )}
                <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={offerFields.includeProjectIncentive !== false}
                    onChange={(e) => setOfferFields({ ...offerFields, includeProjectIncentive: e.target.checked })}
                  />
                  Add project incentive sentence (sales format)
                </label>
                {offerFields.includeProjectIncentive !== false && (
                  <label>Project incentive (%)
                    <input value={offerFields.projectIncentivePercent || ''} onChange={(e) => setOfferFields({ ...offerFields, projectIncentivePercent: e.target.value })} />
                  </label>
                )}
              </>
            ) : (
              <>
                <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={offerFields.includeProbationSalaryRevision !== false}
                    onChange={(e) => setOfferFields({ ...offerFields, includeProbationSalaryRevision: e.target.checked })}
                  />
                  Add probation salary revision (3 months → 4th month amount)
                </label>
                {offerFields.includeProbationSalaryRevision !== false && (
                  <label>Revised salary from 4th month (₹)
                    <input value={offerFields.revisedSalary || ''} onChange={(e) => setOfferFields({ ...offerFields, revisedSalary: e.target.value })} placeholder="125000" />
                  </label>
                )}
                <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
                  <input
                    type="checkbox"
                    checked={!!offerFields.includeFoodStayByClient}
                    onChange={(e) => setOfferFields({ ...offerFields, includeFoodStayByClient: e.target.checked })}
                  />
                  Food and Stay expenses borne by the client
                </label>
              </>
            )}

            <label className="full" style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
              <input
                type="checkbox"
                checked={!!offerFields.includeFurtherIncrement}
                onChange={(e) => setOfferFields({ ...offerFields, includeFurtherIncrement: e.target.checked })}
              />
              Add further salary increment (every X months, +₹ amount; letter pe cumulative schedule)
            </label>
            {offerFields.includeFurtherIncrement && (
              <>
                <label>Every (months)
                  <input
                    value={offerFields.incrementAfterMonths || ''}
                    onChange={(e) => setOfferFields({ ...offerFields, incrementAfterMonths: e.target.value })}
                    placeholder="e.g. 2"
                  />
                </label>
                <label>Increment amount each cycle (₹)
                  <input
                    value={offerFields.incrementAmount || ''}
                    onChange={(e) => setOfferFields({ ...offerFields, incrementAmount: e.target.value })}
                    placeholder="e.g. 2000"
                  />
                </label>
              </>
            )}

            <div className="actions">
              <button type="button" className="hr-btn" disabled={busy} onClick={genOffer}>
                {busy ? 'Generating…' : 'Download offer letter PDF'}
              </button>
            </div>
          </div>
        )}
      </div>
    </>
  );
}

export default function HrPortal({ user, onLogout, onOpenOffice }) {
  
  const [tab, setTab] = useState('dashboard');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [isMobile, setIsMobile] = useState(false);
  const [isDark, setIsDark] = useState(() => {
    const saved = localStorage.getItem('theme');
    if (saved) document.documentElement.setAttribute('data-theme', saved);
    return saved === 'dark';
  });
  const isAdminUser = String(user?.role || '').toLowerCase() === 'admin';
  const isHrUser = (() => {
    const role = String(user?.role || '').toLowerCase().trim();
    if (role === 'hr' || role === 'admin') return true;
    const blob = [user?.role, user?.designation, user?.department]
      .map((s) => String(s || '').toLowerCase())
      .join(' ');
    return /\bhr\b|human\s*resource/.test(blob);
  })();
  const canManageRecruitment = isAdminUser || isHrUser;
  const navItems = useMemo(
    () => NAV.filter((n) => n.key !== 'recruitment' || canManageRecruitment),
    [canManageRecruitment]
  );
  const [employees, setEmployees] = useState([]);
  const [empLoading, setEmpLoading] = useState(true);
  const [empError, setEmpError] = useState('');
  const [empQ, setEmpQ] = useState('');
  const [departments, setDepartments] = useState(HR_DEPARTMENTS_FALLBACK);
  const [designations, setDesignations] = useState(HR_DESIGNATIONS_FALLBACK);
  const [leaveBundle, setLeaveBundle] = useState({
    site: [],
    mdo: [],
    office: [],
    counts: {},
  });
  const [leaveLoading, setLeaveLoading] = useState(false);
  const [leaveError, setLeaveError] = useState('');
  const [attendanceToday, setAttendanceToday] = useState([]);
  const [recruitments, setRecruitments] = useState([]);
  const [walkInApps, setWalkInApps] = useState([]);
  const [alerts, setAlerts] = useState({ birthdays: [], insuranceDue: [] });
  const [scrollToAlerts, setScrollToAlerts] = useState(false);

  const alertCount = (alerts.birthdays?.length || 0) + (alerts.insuranceDue?.length || 0);
  const pendingHrLeaveApprovals =
    (leaveBundle?.counts?.mdo_pending || 0) +
    (leaveBundle?.counts?.office_pending || 0);

  useEffect(() => {
    if (tab === 'recruitment' && !canManageRecruitment) setTab('dashboard');
  }, [tab, canManageRecruitment]);

  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth <= 999;
      setIsMobile(mobile);
      setSidebarOpen(!mobile);
    };
    onResize();
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  const loadEmployees = useCallback(async () => {
    setEmpLoading(true);
    setEmpError('');
    try {
      const data = await api('/hr/staff');
      const list = (data.staff || []).map(asEmpShape);
      setEmployees(
        [...list].sort((a, b) =>
          String(a.full_name || '').localeCompare(String(b.full_name || ''), undefined, { sensitivity: 'base' })
        )
      );
      if (data.departments?.length) {
        setDepartments(
          [...data.departments].sort((a, b) =>
            String(a).localeCompare(String(b), undefined, { sensitivity: 'base' })
          )
        );
      }
      if (data.designations?.length) {
        setDesignations(
          [...data.designations].sort((a, b) =>
            String(a).localeCompare(String(b), undefined, { sensitivity: 'base' })
          )
        );
      }
    } catch (e) {
      setEmpError(e.message || 'Failed to load HR employees');
      setEmployees([]);
    } finally {
      setEmpLoading(false);
    }
  }, []);

  const loadLeaves = useCallback(async () => {
    setLeaveLoading(true);
    setLeaveError('');
    try {
      const data = await api('/leaves/hr-status');
      setLeaveBundle({
        site: data.site || [],
        mdo: data.mdo || [],
        office: data.office || [],
        counts: data.counts || {},
      });
    } catch (e) {
      setLeaveError(e.message || 'Failed to load leaves');
      setLeaveBundle({ site: [], mdo: [], office: [], counts: {} });
    } finally {
      setLeaveLoading(false);
    }
  }, []);

  const loadRecruitments = useCallback(async () => {
    if (!canManageRecruitment) {
      setRecruitments([]);
      setWalkInApps([]);
      return;
    }
    try {
      const [reqData, candData] = await Promise.all([
        api('/hr/recruitments'),
        api('/hr/candidate-applications').catch(() => ({ applications: [] })),
      ]);
      const isWalkIn = (r) =>
        r?.source === 'public_qr' || !!r?.application;
      const fromRecruit = Array.isArray(reqData.recruitments) ? reqData.recruitments : [];
      const requirements =
        Array.isArray(reqData.requirements) && reqData.requirements.length
          ? reqData.requirements
          : fromRecruit.filter((r) => !isWalkIn(r));
      const fromApps =
        (Array.isArray(candData.applications) && candData.applications.length
          ? candData.applications
          : null) ||
        (Array.isArray(reqData.applications) ? reqData.applications : null) ||
        fromRecruit.filter(isWalkIn);
      setRecruitments(requirements);
      setWalkInApps(fromApps);
    } catch {
      setRecruitments([]);
      setWalkInApps([]);
    }
  }, [canManageRecruitment]);

  const loadAlerts = useCallback(async () => {
    try {
      const data = await api('/hr/alerts');
      setAlerts({
        birthdays: data.birthdays || [],
        insuranceDue: data.insuranceDue || [],
      });
    } catch {
      setAlerts({ birthdays: [], insuranceDue: [] });
    }
  }, []);

  /** Once per day: auto-send alerts to HR WhatsApp without button click. */
  useEffect(() => {
    const has =
      (alerts.birthdays && alerts.birthdays.length > 0) ||
      (alerts.insuranceDue && alerts.insuranceDue.length > 0);
    if (!has) return;
    let dayKey = '';
    try {
      dayKey = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Kolkata',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(new Date());
    } catch {
      dayKey = new Date().toISOString().slice(0, 10);
    }
    const storageKey = `tf_hr_wa_auto_${dayKey}`;
    try {
      if (localStorage.getItem(storageKey)) return;
      localStorage.setItem(storageKey, '1');
    } catch {
      return;
    }
    api('/hr/alerts/send-whatsapp', { method: 'POST', body: { force: false } })
      .then((data) => {
        if (data?.sent?.length) {
          console.log('HR WhatsApp auto-sent', data.sent.length);
        }
      })
      .catch(() => {
        try {
          localStorage.removeItem(storageKey);
        } catch {
          /* ignore */
        }
      });
  }, [alerts.birthdays, alerts.insuranceDue]);

  const sendWaReminders = useCallback(async () => {
    setAlerts((a) => ({ ...a, sendingWa: true }));
    try {
      const data = await api('/hr/alerts/send-whatsapp', {
        method: 'POST',
        body: { force: true },
      });
      const n = (data.sent || []).length;
      const to = data.hr_whatsapp ? ` → ${data.hr_whatsapp}` : '';
      if (n) {
        const names = (data.sent || [])
          .map((s) => s.name || s.type)
          .filter(Boolean)
          .slice(0, 5)
          .join(', ');
        alert(`WhatsApp auto-sent: ${n} reminder(s)${to}\n${names}${n > 5 ? '…' : ''}`);
      } else {
        alert('No alerts to send right now (no birthdays in 7 days / insurance due).');
      }
      await loadAlerts();
    } catch (e) {
      alert(e.message || 'WhatsApp send failed');
    } finally {
      setAlerts((a) => ({ ...a, sendingWa: false }));
    }
  }, [loadAlerts]);

  useEffect(() => {
    loadEmployees();
    loadLeaves();
    loadRecruitments();
    loadAlerts();
    (async () => {
      try {
        const data = await api(`/hr/attendance?date=${encodeURIComponent(todayISO())}`);
        setAttendanceToday(Array.isArray(data.attendance) ? data.attendance : []);
      } catch {
        setAttendanceToday([]);
      }
    })();
  }, [loadEmployees, loadLeaves, loadRecruitments, loadAlerts]);

  useEffect(() => {
    if (!scrollToAlerts || tab !== 'dashboard') return;
    const t = window.setTimeout(() => {
      document.getElementById('hr-alerts-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      setScrollToAlerts(false);
    }, 80);
    return () => window.clearTimeout(t);
  }, [scrollToAlerts, tab]);

  const goToAlerts = () => {
    if (tab !== 'dashboard') {
      setTab('dashboard');
      if (isMobile) setSidebarOpen(false);
      setScrollToAlerts(true);
      return;
    }
    document.getElementById('hr-alerts-section')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };

  const activeNav = useMemo(
    () => navItems.find((n) => n.key === tab) || NAV.find((n) => n.key === tab),
    [tab, navItems]
  );
  const title = activeNav?.label || 'HR';

  const scrollPageToTop = () => {
    const run = () => {
      window.scrollTo(0, 0);
      document.documentElement.scrollTop = 0;
      document.body.scrollTop = 0;
      const main = document.querySelector('.hr-main');
      if (main) main.scrollTop = 0;
    };
    run();
    requestAnimationFrame(() => {
      run();
      // After the new tab paints
      window.setTimeout(run, 40);
    });
  };

  const goTab = (key) => {
    setTab(key);
    if (isMobile) setSidebarOpen(false);
    scrollPageToTop();
  };

  const toggleTheme = () => {
    const next = !isDark;
    setIsDark(next);
    const val = next ? 'dark' : 'light';
    document.documentElement.setAttribute('data-theme', val);
    localStorage.setItem('theme', val);
  };

  return (
    <div className="hr-shell">
      <Navbar
        onMenuToggle={() => setSidebarOpen((p) => !p)}
        menuOpen={sidebarOpen}
        onLogout={onLogout}
        actionReminder={pendingHrLeaveApprovals > 0 ? {
          count: pendingHrLeaveApprovals,
          message: `You have ${pendingHrLeaveApprovals} leave ${pendingHrLeaveApprovals === 1 ? "request" : "requests"} waiting for your decision.`,
          onAction: () => goTab("leaves"),
        } : undefined}
      />

      <div className="hr-body">
        {sidebarOpen && isMobile && (
          <button
            type="button"
            className="hr-sb-backdrop"
            onClick={() => setSidebarOpen(false)}
            aria-label="Close sidebar"
          />
        )}

        <aside className={`hr-sidebar${sidebarOpen ? ' open' : ' closed'}`}>
          <nav className="hr-snav">
            {navItems.map((n) => (
              <button
                key={n.key}
                type="button"
                className={`hr-sni${tab === n.key ? ' active' : ''}`}
                onClick={() => goTab(n.key)}
              >
                <span className="hr-sni-ico">{n.icon}</span>
                <span>{n.label}</span>
              </button>
            ))}
          </nav>
          <div className="hr-side-foot">
            {onOpenOffice && (
              <button type="button" className="hr-sni" onClick={onOpenOffice}>
                <span className="hr-sni-ico">{Ico.office}</span>
                <span>Office TaskFlow</span>
              </button>
            )}
            <button
              type="button"
              className="hr-theme-toggle"
              onClick={toggleTheme}
              title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
            >
              <span className="hr-theme-toggle-left">
                {isDark ? Ico.sun : Ico.moon}
                {isDark ? 'Light Mode' : 'Dark Mode'}
              </span>
              <span className={`hr-theme-switch${isDark ? ' is-dark' : ''}`} aria-hidden>
                <span className="hr-theme-knob" />
              </span>
            </button>
          </div>
        </aside>

        <main className="hr-main">
          <div className="hr-page-card">
            <div className="hr-card-hdr">
              <div className="hr-card-ico">{activeNav?.icon || Ico.dashboard}</div>
              <div>
                <h1 className="hr-card-title">{title}</h1>
                <p className="hr-card-sub">Human Resource Management — Dip Projects</p>
              </div>
            </div>

            {tab === 'dashboard' && (
              <Dashboard
                employees={employees}
                leaveBundle={leaveBundle}
                attendanceToday={attendanceToday}
                candidates={canManageRecruitment ? [...recruitments, ...walkInApps] : []}
                alerts={alerts}
                onSendWa={sendWaReminders}
              />
            )}
            {tab === 'employees' && (
              <EmployeesView
                staff={employees}
                loading={empLoading}
                error={empError}
                q={empQ}
                setQ={setEmpQ}
                onReload={loadEmployees}
                departments={departments}
                designations={designations}
              />
            )}
            {tab === 'attendance' && <AttendanceView />}
            {tab === 'leaves' && (
              <LeavesView bundle={leaveBundle} loading={leaveLoading} error={leaveError} onReload={loadLeaves} />
            )}
            {tab === 'recruitment' && canManageRecruitment && (
              <RecruitmentView
                requirements={recruitments}
                walkInApps={walkInApps}
                onReload={loadRecruitments}
              />
            )}
            {tab === 'cvs' && <CvsView />}
            {tab === 'insurance' && <InsuranceView employees={employees} />}
            {tab === 'payroll' && <PayrollView employees={employees} />}
            {tab === 'letters' && (
              <LettersView
                employees={employees}
                onEmployeesReload={loadEmployees}
                departments={departments}
                designations={designations}
              />
            )}
            {tab === 'documents' && (
              <DocumentsView employees={employees} user={user} />
            )}
          </div>
        </main>
      </div>

      {alertCount > 0 && (
        <button
          type="button"
          className={`hr-alert-bell${tab === 'insurance' ? ' hr-alert-bell--raised' : ''}`}
          onClick={goToAlerts}
          title="View alerts"
          aria-label={`${alertCount} alert${alertCount === 1 ? '' : 's'} — go to alerts`}
        >
          <svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <span className="hr-alert-bell-count">{alertCount > 99 ? '99+' : alertCount}</span>
          <span className="hr-alert-bell-tip">
            {alertCount} alert{alertCount === 1 ? '' : 's'} — view
          </span>
        </button>
      )}
    </div>
  );
}
