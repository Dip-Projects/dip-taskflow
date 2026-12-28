import { jsPDF } from 'jspdf';

const ROLES = [
  ['team_leader', 'TEAM LEADER'],
  ['coordinator', 'PROJECT CO-ORDINATOR'],
  ['site_engineer', 'SITE ENGINEER'],
  ['pc', 'PC'],
  ['back_office_responsible', 'BACK OFFICE RESPONSIBLE PERSON'],
  ['project_office_head', 'PROJECT OFFICE HEAD'],
];

function statusCell(deliverable, roleKey, role) {
  const roleOrder = new Map((role?.ids || []).map((id, index) => [id, index]));
  const assignments = (deliverable.assignments || []).filter((item) =>
    (item.role_keys || []).includes(roleKey) || item.role_key === roleKey
  );
  const deliverableNameKey = String(deliverable.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const submissionCount = deliverableNameKey === 'dpr'
    ? Number(deliverable.dpr_report_count) || 0
    : ['weeklyreportchecksavedata', 'weeklyreportcheckandsavedata'].includes(deliverableNameKey)
      ? Number(deliverable.wpr_report_count) || 0
      : 0;
  if (submissionCount > 0 && ['coordinator', 'pc'].includes(roleKey)) {
    return {
      content: '',
      taskStatuses: Array(Math.max(assignments.length, role?.ids?.length || 0, 1)).fill('Completed'),
    };
  }
  if (!assignments.length) return '';
  assignments.sort((a, b) => (roleOrder.get(a.user_id) ?? Number.MAX_SAFE_INTEGER) -
    (roleOrder.get(b.user_id) ?? Number.MAX_SAFE_INTEGER));
  return {
    content: '',
    taskStatuses: assignments.map((assignment) => assignment.status),
  };
}

function signatureRows() {
  return [
    ['SIGN OF TEAM LEADER', '', ''],
    ['SIGN OF PROJECT CO-ORDINATOR', '', ''],
    ['SIGN OF SITE ENGINEER', '', ''],
    ['SIGN OF PROJECT OFFICE HEAD', '', ''],
    ['SIGN OF BACK OFFICE RESPONSIBLE PERSON', '', ''],
  ];
}

export async function createTaskDeliverablesPdf(site, formatFrequency) {
  const autoTableModule = await import('jspdf-autotable');
  const autoTable = autoTableModule.default || autoTableModule;
  const doc = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4' });
  const pageWidth = doc.internal.pageSize.getWidth();
  const pageMargin = 12;
  const usableWidth = pageWidth - pageMargin * 2;
  const roles = site.roles || {};
  const assignedDeliverables = site.deliverables || [];

  doc.setFont('helvetica', 'bold');
  doc.setFontSize(14);
  doc.text('DIP PROJECTS', pageWidth / 2, 14, { align: 'center' });
  doc.setFontSize(9.5);
  doc.text('MASTER DELIVERABLE REPORT TO CLIENT', pageWidth / 2, 20, { align: 'center' });

  autoTable(doc, {
    startY: 24,
    margin: { top: pageMargin, left: pageMargin, right: pageMargin, bottom: pageMargin },
    theme: 'grid',
    body: [
      ['PROJECT NAME', site.name || 'Not specified'],
      ['TEAM LEADER', roles.team_leader?.name || 'Not assigned'],
      ['PROJECT CO-ORDINATOR', roles.coordinator?.name || 'Not assigned'],
      ['SITE ENGINEER', roles.site_engineer?.name || 'Not assigned'],
      ['PC', roles.pc?.name || 'Not assigned'],
      ['BACK OFFICE RESPONSIBLE PERSON', roles.back_office_responsible?.name || 'Not assigned'],
      ['PROJECT OFFICE HEAD', roles.project_office_head?.name || 'Not assigned'],
    ],
    styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 1.8, lineColor: [0, 0, 0], lineWidth: 0.2 },
    columnStyles: {
      0: { cellWidth: 52, fontStyle: 'bold', fillColor: [252, 228, 214] },
      1: { cellWidth: usableWidth - 52 },
    },
  });

  const reportRows = assignedDeliverables.map((deliverable, index) => {
    const deliverableNameKey = String(deliverable.name || '').toLowerCase().replace(/[^a-z0-9]/g, '');
    const reportCountRemarks = [];
    if (deliverableNameKey === 'dpr') {
      reportCountRemarks.push(`DPR reports submitted: ${Number(deliverable.dpr_report_count) || 0}`);
    } else if (['weeklyreportchecksavedata', 'weeklyreportcheckandsavedata'].includes(deliverableNameKey)) {
      reportCountRemarks.push(`WPR reports submitted: ${Number(deliverable.wpr_report_count) || 0}`);
    }
    const unmatched = (deliverable.assignments || [])
      .filter((assignment) => !(assignment.role_keys || []).length && !assignment.role_key)
      .map((assignment) => `${assignment.user_name}: ${assignment.status === 'Completed' ? 'Done' : 'PEND'}`)
      .join('\n');
    return [
      String(index + 1),
      deliverable.name || '—',
      formatFrequency(deliverable),
      ...ROLES.map(([key]) => statusCell(deliverable, key, roles[key])),
      [...reportCountRemarks, unmatched].filter(Boolean).join('\n'),
    ];
  });

  const remarkColWidth = 29;
  const deliverablesStart = doc.lastAutoTable.finalY + 4;
  autoTable(doc, {
    startY: deliverablesStart,
    margin: { top: pageMargin, left: pageMargin, right: pageMargin, bottom: pageMargin },
    rowPageBreak: 'avoid',
    theme: 'grid',
    head: [[
      'SR NO',
      'DELIVERABLE LIST',
      'FREQUENCY',
      ...ROLES.map(([, label]) => label),
      'REMARK',
    ]],
    body: reportRows.length ? reportRows : [['', 'No deliverables assigned to this site', '', '', '', '', '', '', '', '']],
    styles: {
      font: 'helvetica',
      fontSize: 6.5,
      cellPadding: 1.8,
      lineColor: [0, 0, 0],
      lineWidth: 0.2,
      valign: 'middle',
      overflow: 'linebreak',
    },
    headStyles: { fillColor: [252, 228, 214], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 6, halign: 'center' },
    columnStyles: {
      0: { cellWidth: 8, halign: 'center' },
      1: { cellWidth: 32, fontStyle: 'bold' },
      2: { cellWidth: 22, textColor: [220, 38, 38], fontStyle: 'bold' },
      3: { cellWidth: 15, halign: 'center' },
      4: { cellWidth: 17, halign: 'center' },
      5: { cellWidth: 15, halign: 'center' },
      6: { cellWidth: 11, halign: 'center' },
      7: { cellWidth: 20, halign: 'center' },
      8: { cellWidth: 17, halign: 'center' },
      9: { cellWidth: remarkColWidth },
    },
    didParseCell(data) {
      if (data.section === 'body' && data.column.index >= 3 && data.column.index <= 8) {
        data.cell.styles.halign = 'center';
        const statuses = data.cell.raw?.taskStatuses;
        if (Array.isArray(statuses) && statuses.length) {
          data.cell.styles.minCellHeight = Math.max(8, statuses.length * 4);
        }
      }
    },
    didDrawCell(data) {
      const statuses = data.cell.raw?.taskStatuses;
      if (data.section !== 'body' || !Array.isArray(statuses) || !statuses.length) return;
      const { x, y, width, height } = data.cell;
      const statusHeight = height / statuses.length;
      statuses.forEach((status, index) => {
        const centerY = y + statusHeight * (index + 0.5);
        if (status === 'Completed') {
          const tickWidth = Math.min(2.2, width * 0.3);
          const tickHeight = Math.min(2.2, statusHeight * 0.65);
          const left = x + (width - tickWidth) / 2;
          const top = centerY - tickHeight / 2;
          doc.setDrawColor(31, 90, 166);
          doc.setLineWidth(0.32);
          doc.line(left, top + tickHeight * 0.52, left + tickWidth * 0.32, top + tickHeight * 0.9);
          doc.line(left + tickWidth * 0.32, top + tickHeight * 0.9, left + tickWidth, top + tickHeight * 0.12);
        } else {
          doc.setFont('helvetica', 'bold');
          doc.setFontSize(5.5);
          doc.setTextColor(220, 38, 38);
          doc.text('PEND', x + width / 2, centerY + 1, { align: 'center', maxWidth: width - 1 });
          doc.setTextColor(0, 0, 0);
        }
      });
    },
  });

  const renderedRemarkWidth = doc.lastAutoTable?.columns?.[9]?.width || remarkColWidth;
  const sigLabelWidth = 46;
  const sigCenterWidth = Math.max(40, usableWidth - sigLabelWidth - renderedRemarkWidth);
  let signatureStart = doc.lastAutoTable.finalY + 5;
  if (signatureStart > doc.internal.pageSize.getHeight() - (pageMargin + 50)) {
    doc.addPage();
    signatureStart = pageMargin;
  }
  autoTable(doc, {
    startY: signatureStart,
    margin: { top: pageMargin, left: pageMargin, right: pageMargin, bottom: pageMargin },
    rowPageBreak: 'avoid',
    theme: 'grid',
    body: signatureRows(),
    styles: { font: 'helvetica', fontSize: 7.5, cellPadding: 2.5, lineColor: [0, 0, 0], lineWidth: 0.2, minCellHeight: 10 },
    columnStyles: {
      0: { cellWidth: sigLabelWidth, fontStyle: 'bold' },
      1: { cellWidth: sigCenterWidth },
      2: { cellWidth: renderedRemarkWidth },
    },
  });

  return doc;
}
