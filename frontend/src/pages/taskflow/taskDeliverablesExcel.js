const PREFERRED_DELIVERABLE_ORDER = [
  'DPR',
  'Weekly Report Check & Save Data',
  'Month End Report Check & Save Data',
  'Worksheet',
  'LL Checklist',
  'Drawing Save & Drawing Register',
  'All Material & Cable Cut Report Register',
  'Site Visit Report',
  'Site Audit Report',
  'MOM Preparation',
  'Budget Preparation',
  'BBS & RCC Work',
  'Other Finishing Quantity Preparation',
  'Update Budget Sheet',
  'Tendering',
  'Comparison',
  'Workorder',
  'Reconciliation',
  'Hand Over Report',
];

const COLORS = {
  peach: 'FFFCE4D6',
  white: 'FFFFFFFF',
  yesFill: 'FFC6EFCE',
  yesText: 'FF006100',
  noFill: 'FFFFC7CE',
  noText: 'FF9C0006',
  red: 'FFFF0000',
  black: 'FF000000',
};

function deliverableKey(deliverable) {
  return deliverable?.id
    ? String(deliverable.id)
    : String(deliverable?.name || '').trim().toLowerCase();
}

function normalizedName(value) {
  return String(value || '').toLowerCase().replace(/[^a-z0-9]/g, '');
}

function deliverableStatusFromSubmissionCount(count, includeCount = false) {
  const submittedCount = Number(count) || 0;
  const value = submittedCount > 0 ? 'YES' : 'NO';
  return {
    value,
    label: includeCount ? `${value} (${submittedCount})` : value,
  };
}

function collectDeliverables(sites, catalog) {
  const deliverablesByKey = new Map();
  [...(catalog || []), ...(sites || []).flatMap((site) => site.deliverables || [])]
    .forEach((deliverable) => {
      const key = deliverableKey(deliverable);
      if (key && !deliverablesByKey.has(key)) deliverablesByKey.set(key, deliverable);
    });

  const preferredOrder = new Map(PREFERRED_DELIVERABLE_ORDER.map((name, index) => [
    normalizedName(name),
    index,
  ]));
  return [...deliverablesByKey.values()].sort((a, b) => {
    const aOrder = preferredOrder.get(normalizedName(a.name)) ?? Number.MAX_SAFE_INTEGER;
    const bOrder = preferredOrder.get(normalizedName(b.name)) ?? Number.MAX_SAFE_INTEGER;
    return aOrder - bOrder || String(a.name || '').localeCompare(String(b.name || ''));
  });
}

function addCellBorder(cell) {
  cell.border = {
    top: { style: 'thin', color: { argb: COLORS.black } },
    right: { style: 'thin', color: { argb: COLORS.black } },
    bottom: { style: 'thin', color: { argb: COLORS.black } },
    left: { style: 'thin', color: { argb: COLORS.black } },
  };
}

function frequencySummary(deliverableKeyValue, sites, formatFrequency) {
  const entries = (sites || []).flatMap((site) =>
    (site.deliverables || [])
      .filter((deliverable) => deliverableKey(deliverable) === deliverableKeyValue)
      .map((deliverable) => ({
        siteName: site.name || 'Unnamed site',
        frequency: formatFrequency(deliverable),
      }))
  );
  const uniqueFrequencies = [...new Set(entries.map((entry) => entry.frequency))];
  if (!uniqueFrequencies.length) return { value: 'NOT SET' };
  if (uniqueFrequencies.length === 1) {
    return { value: uniqueFrequencies[0].toUpperCase() };
  }
  return {
    value: 'VARIES BY SITE',
    note: `Frequency by site:\n${entries.map((entry) => `${entry.siteName}: ${entry.frequency}`).join('\n')}`,
  };
}

function siteDeliverableStatus(site, key) {
  const deliverable = (site.deliverables || []).find((item) => deliverableKey(item) === key);
  if (!deliverable) return { value: 'NA', label: 'NA' };
  const name = normalizedName(deliverable.name);
  if (name === 'dpr') {
    return deliverableStatusFromSubmissionCount(deliverable.dpr_report_count, true);
  }
  if (['weeklyreportchecksavedata', 'weeklyreportcheckandsavedata'].includes(name)) {
    return deliverableStatusFromSubmissionCount(deliverable.wpr_report_count, true);
  }
  const assignments = deliverable.assignments || [];
  const value = assignments.length && assignments.every((assignment) => assignment.status === 'Completed')
    ? 'YES'
    : 'NO';
  return { value, label: value };
}

function reportDateLabel(date) {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
}

export function buildTaskDeliverablesMatrix(sites, catalog, formatFrequency, date = new Date(), periodLabel = '') {
  const siteRows = sites || [];
  const deliverables = collectDeliverables(siteRows, catalog);
  const columns = deliverables.map((deliverable) => {
    const frequency = frequencySummary(deliverableKey(deliverable), siteRows, formatFrequency);
    return {
      key: deliverableKey(deliverable),
      name: String(deliverable.name || 'UNNAMED DELIVERABLE').toUpperCase(),
      frequency: frequency.value,
      frequencyNote: frequency.note,
    };
  });
  const rows = siteRows.map((site) => {
    const teamLeader = String(site.roles?.team_leader?.name || '—').toUpperCase();
    const responsiblePerson = String(site.roles?.site_engineer?.name || '—').toUpperCase();
    return {
      projectName: String(site.name || 'Unnamed site').toUpperCase(),
      teamLeader,
      responsiblePerson,
      statuses: columns.map((column) => siteDeliverableStatus(site, column.key)),
    };
  });
  return {
    periodLabel,
    dateText: `DATE : ${reportDateLabel(date)}${periodLabel ? ` | REPORT PERIOD : ${periodLabel}` : ''}`,
    totalColumns: 3 + columns.length,
    headers: [
      'PROJECT NAME',
      'TEAM LEADER',
      'RESPONSIBLE PERSON',
      ...columns.map((column) => column.name),
    ],
    columns,
    rows,
  };
}

export async function createTaskDeliverablesWorkbook(
  sites,
  catalog,
  formatFrequency,
  date = new Date(),
  periodLabel = '',
) {
  const ExcelJS = (await import('exceljs')).default;
  const matrix = buildTaskDeliverablesMatrix(sites, catalog, formatFrequency, date, periodLabel);
  const { columns, rows, totalColumns } = matrix;
  const workbook = new ExcelJS.Workbook();
  const sheet = workbook.addWorksheet('Task Deliverables');
  sheet.views = [{
    state: 'frozen',
    xSplit: 3,
    ySplit: 5,
    topLeftCell: 'D6',
    activeCell: 'D6',
  }];
  sheet.pageSetup = {
    orientation: 'landscape',
    fitToPage: true,
    fitToWidth: 1,
    fitToHeight: 0,
  };

  sheet.addRow(['DIP PROJECTS']);
  sheet.mergeCells(1, 1, 1, totalColumns);
  sheet.addRow(['MASTER DELIVERABLE REPORT TO CLIENT']);
  sheet.mergeCells(2, 1, 2, totalColumns);
  sheet.addRow([matrix.dateText]);
  sheet.mergeCells(3, 1, 3, 3);
  if (totalColumns > 3) sheet.mergeCells(3, 4, 3, totalColumns);

  const headerRow = sheet.addRow(matrix.headers);
  const frequencyRow = sheet.addRow([
    'FREQUENCY',
    '',
    '',
    ...columns.map((column) => column.frequency),
  ]);

  [1, 2, 3].forEach((rowNumber) => {
    const row = sheet.getRow(rowNumber);
    row.height = rowNumber === 1 ? 22 : 20;
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.peach } };
      cell.font = { name: 'Arial', bold: true, color: { argb: COLORS.black }, size: rowNumber === 1 ? 14 : 11 };
      cell.alignment = { horizontal: rowNumber === 3 ? 'left' : 'center', vertical: 'middle' };
      addCellBorder(cell);
    });
  });

  headerRow.height = 60;
  headerRow.eachCell({ includeEmpty: true }, (cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.peach } };
    cell.font = { name: 'Arial', bold: true, color: { argb: COLORS.black }, size: 10 };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    addCellBorder(cell);
  });

  frequencyRow.height = 42;
  frequencyRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.peach } };
    cell.font = {
      name: 'Arial',
      bold: true,
      color: { argb: columnNumber > 3 ? COLORS.red : COLORS.black },
      size: 9,
    };
    cell.alignment = { horizontal: 'center', vertical: 'middle', wrapText: true };
    addCellBorder(cell);
  });
  columns.forEach((column, index) => {
    if (column.frequencyNote) frequencyRow.getCell(index + 4).note = column.frequencyNote;
  });

  rows.forEach((reportRow) => {
    const { projectName, teamLeader, responsiblePerson, statuses } = reportRow;
    const values = [
      projectName,
      teamLeader,
      responsiblePerson,
      ...statuses.map((status) => status.label),
    ];
    const row = sheet.addRow(values);
    const wrappedNameLines = Math.max(
      1,
      Math.ceil(teamLeader.length / 18),
      Math.ceil(responsiblePerson.length / 25),
    );
    row.height = Math.max(30, Math.min(75, wrappedNameLines * 15 + 10));
    row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      cell.font = { name: 'Arial', size: 9, bold: columnNumber === 1 };
      cell.alignment = {
        horizontal: columnNumber === 1 ? 'left' : 'center',
        vertical: 'middle',
        wrapText: true,
      };
      addCellBorder(cell);
      if (columnNumber <= 3) return;
      const status = statuses[columnNumber - 4];
      if (status.value === 'NA') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.white } };
        cell.font = { name: 'Arial', size: 9, bold: false, color: { argb: COLORS.black } };
      } else if (status.value === 'NO') {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.noFill } };
        cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: COLORS.noText } };
      } else {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COLORS.yesFill } };
        cell.font = { name: 'Arial', size: 9, bold: true, color: { argb: COLORS.yesText } };
      }
    });
  });

  sheet.getColumn(1).width = 32;
  sheet.getColumn(2).width = 18;
  sheet.getColumn(3).width = 25;
  columns.forEach((_, index) => {
    sheet.getColumn(index + 4).width = 16;
  });
  return workbook;
}
