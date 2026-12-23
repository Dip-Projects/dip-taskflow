const pad = (n) => String(n).padStart(2, '0');
const key = (s) => String(s ?? '').toLowerCase().replace(/[^a-z]/g, '');
const COLS = {
  code: ['employeecode', 'empcode', 'ecode', 'employeeid', 'empid', 'userid', 'code'],
  name: ['employeename', 'empname', 'name'],
  date: ['attendancedate', 'date', 'punchdate'],
  in: ['intime', 'in', 'firstpunch', 'punchin'],
  out: ['outtime', 'out', 'lastpunch', 'punchout'],
  log: ['logdate', 'logdatetime', 'punchdatetime', 'punchtime', 'datetime'],
};
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];

function toDate(v, XLSX) {
  if (typeof v === 'number') {
    const d = XLSX.SSF.parse_date_code(v);
    return d ? `${d.y}-${pad(d.m)}-${pad(d.d)}` : '';
  }
  const s = String(v ?? '').trim();
  let m = s.match(/^(\d{4})[-/](\d{1,2})[-/](\d{1,2})/);
  if (m) return `${m[1]}-${pad(m[2])}-${pad(m[3])}`;
  m = s.match(/^(\d{1,2})[-/ ](\d{1,2}|[a-z]{3})[a-z]*[-/ ](\d{2,4})/i); // day first
  if (!m) return '';
  const mon = /\d/.test(m[2]) ? Number(m[2]) : MONTHS.indexOf(m[2].toLowerCase()) + 1;
  if (mon < 1 || mon > 12) return '';
  return `${m[3].length === 2 ? `20${m[3]}` : m[3]}-${pad(mon)}-${pad(m[1])}`;
}

function toTime(v) {
  let mins;
  if (typeof v === 'number') mins = Math.floor((v % 1) * 1440 + 0.01);
  else {
    const m = String(v ?? '').match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?/i);
    if (!m) return '';
    let h = Number(m[1]);
    if (m[3]) h = (h % 12) + (m[3].toLowerCase() === 'pm' ? 12 : 0);
    mins = h * 60 + Number(m[2]);
  }
  return mins > 0 ? `${pad(Math.floor(mins / 60))}:${pad(mins % 60)}` : ''; // 00:00 = no punch
}

export async function parseEssl(file) {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(await file.arrayBuffer(), { raw: true });
  const grid = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: true, defval: '' });
  const find = (row, f) => row.findIndex((c) => COLS[f].includes(key(c)));
  const top = grid.findIndex((r) => find(r, 'code') >= 0 && (find(r, 'log') >= 0 || (find(r, 'date') >= 0 && find(r, 'in') >= 0)));
  if (top < 0) throw new Error('Columns not found. Need Employee Code with Date + In Time + Out Time, or with LogDate.');
  const c = Object.fromEntries(Object.keys(COLS).map((f) => [f, find(grid[top], f)]));

  const days = new Map();
  grid.slice(top + 1).forEach((r) => {
    const code = String(r[c.code] ?? '').trim();
    const isLog = c.log >= 0;
    const date = toDate(r[isLog ? c.log : c.date], XLSX);
    if (!code || !date) return;
    const k = `${code}|${date}`;
    const day = days.get(k) || { code, name: String(r[c.name] ?? '').trim(), date, times: [] };
    const times = isLog ? [toTime(r[c.log])] : [toTime(r[c.in]), c.out >= 0 ? toTime(r[c.out]) : ''];
    day.times.push(...times.filter(Boolean));
    days.set(k, day);
  });

  return [...days.values()].map(({ times, ...d }) => {
    times.sort();
    return { ...d, in: times[0] || '', out: times.length > 1 && times.at(-1) !== times[0] ? times.at(-1) : '' };
  }).filter((d) => d.in);
}
