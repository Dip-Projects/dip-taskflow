/**
 * Task Delay Report rows — matches "Task Delay Report" sheet format.
 * Deadline labels use the current task timer. Task Delay performance compares
 * active work time against assigned hours; Emp Report uses FMS step delays.
 */

const { buildSrMap } = require('./workVerificationDashboard');
const { addWorkingHours, elapsedWorkingHours } = require('./workingHours');
const {
  fmsAssignedHoursBreakdown,
  fmsEmployeeDeadline,
  fmsEmployeeHoursTaken,
} = require('./fmsSummaryMetrics');
const { fmsEmployeeStepOverdueOrEarlyHours } = require('./fmsEmployeeSteps');
const {
  employeeWorkDueDate,
  employeeDueDate,
  workTimerBudgetHours,
  holdResumeSummary,
  holdResumeLabel,
  needsReaccept,
  wasRescheduled,
  activePlanDate,
  verificationAllowedHours,
  endOfPlanDay,
  originalPlanDate,
  fmtDuration,
  verificationWorkDueDate,
  verificationOverdueWorkingHours,
  isVerificationOnLeave,
} = require('./taskOverdue');
const { verificationLeaveIntervals } = require('./verificationLeaveTimers');

function fmtDelayStamp(iso) {
  if (!iso) return null;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  const mon = d.toLocaleString('en-GB', { month: 'short', timeZone: 'Asia/Kolkata' });
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kolkata',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).formatToParts(d);
  const get = (t) => parts.find((p) => p.type === t)?.value || '';
  return `${get('day')} ${mon} ${get('hour')}:${get('minute')}`;
}

/** Format working-hours float as "2d 17h 16m" (8h office day). */
function formatWorkingDuration(hoursFloat) {
  const abs = Math.abs(Number(hoursFloat) || 0);
  const totalMin = Math.round(abs * 60);
  const workDayMin = 8 * 60;
  const days = Math.floor(totalMin / workDayMin);
  const rem = totalMin % workDayMin;
  const hours = Math.floor(rem / 60);
  const mins = rem % 60;
  const bits = [];
  if (days) bits.push(`${days}d`);
  if (hours) bits.push(`${hours}h`);
  if (mins || !bits.length) bits.push(`${mins}m`);
  return bits.join(' ');
}

/** @deprecated alias — kept for any old imports */
function formatDurationMs(ms) {
  return formatWorkingDuration((Number(ms) || 0) / 3600000);
}

function numOrNull(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isNaN(n) ? null : n;
}

function ratingStarsText(v) {
  const rating = Math.max(0, Math.min(5, numOrNull(v) ?? 0));
  const full = Math.floor(rating);
  const half = rating - full >= 0.5 ? 1 : 0;
  return '★'.repeat(full) + (half ? '½' : '') + '☆'.repeat(5 - full - half);
}

/** Plan dates are calendar days — keep them as YYYY-MM-DD, not shifted UTC. */
function localDayString(d) {
  if (!d) return null;
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function reportTaskEvents(t) {
  return (Array.isArray(t.task_events) ? t.task_events : [])
    .filter((event) => event?.at && !Number.isNaN(new Date(event.at).getTime()))
    .sort((a, b) => new Date(a.at) - new Date(b.at));
}

function reportEventCounts(t) {
  const events = reportTaskEvents(t);
  const count = (actions) => events.filter((event) => actions.includes(event.action)).length;
  const counts = {
    updation: count(['updation']),
    correction: count(['correction', 'verification_rejected']),
    reschedule: Math.max(
      numOrNull(t.reschedule_count) || 0,
      count(['rescheduled_by_admin', 'reschedule_approved']),
    ),
    extended: count(['overdue_extend']),
  };
  const label = [
    ['reschedule', 'Reschedule'],
    ['updation', 'Updation'],
    ['correction', 'Correction'],
    ['extended', 'Extended'],
  ]
    .filter(([key]) => counts[key] > 0)
    .map(([key, name]) => `${name} x${counts[key]}`)
    .join(' · ');
  return { counts, label };
}

function latestSubmissionAt(t) {
  const submissions = reportTaskEvents(t)
    .filter((event) => event.action === 'send_for_verification');
  return submissions[submissions.length - 1]?.at || t.sent_for_verification_at || null;
}

function isEmpReportEmployee(user) {
  const department = String(user?.department || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  const role = String(user?.role || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  if (role.includes('site') || role === 'hr' || role.startsWith('hr')) return false;
  return [
    'engineering',
    'engineeringdivision',
    'engineeringdepartment',
    'engg',
    'enggdiv',
    'enggdivision',
    'enggdepartment',
    'mdooffice',
    'mdoofficedepartment',
  ].includes(department);
}

function rescheduledTargetDates(t) {
  const events = Array.isArray(t.task_events) ? t.task_events : [];
  const dates = events
    .filter((event) => event && ['rescheduled_by_admin', 'reschedule_approved'].includes(event.action))
    .map((event) => event.to_target_date)
    .filter((date) => typeof date === 'string' && date.trim())
    .map((date) => date.slice(0, 10));

  if (!dates.length && t.reschedule_count > 0) {
    const currentDate = t.reschedule_approved_target_date || t.target_date;
    if (currentDate) dates.push(String(currentDate).slice(0, 10));
  }
  return dates;
}

function rescheduleTimeLabel(t) {
  const events = Array.isArray(t.task_events) ? t.task_events : [];
  const latest = events
    .filter((event) => event && ['rescheduled_by_admin', 'reschedule_approved'].includes(event.action))
    .sort((a, b) => new Date(b.at || 0) - new Date(a.at || 0))[0];
  const approvedHours = numOrNull(latest?.additional_hours_approved);
  if (approvedHours > 0) return `added ${formatWorkingDuration(approvedHours)}`;

  const from = latest?.from_target_date || originalPlanDate(t);
  const to = latest?.to_target_date || activePlanDate(t);
  if (!from || !to) return '';
  const fromDate = new Date(from);
  const toDate = new Date(to);
  if (Number.isNaN(fromDate.getTime()) || Number.isNaN(toDate.getTime())) return '';
  const durationMs = toDate - fromDate;
  if (durationMs <= 0) return '';

  const totalMinutes = Math.round(durationMs / 60000);
  const days = Math.floor(totalMinutes / (24 * 60));
  const hours = Math.floor((totalMinutes % (24 * 60)) / 60);
  const minutes = totalMinutes % 60;
  const parts = [];
  if (days) parts.push(`${days}d`);
  if (hours) parts.push(`${hours}h`);
  if (minutes) parts.push(`${minutes}m`);
  return parts.length ? `plan extended ${parts.join(' ')}` : '';
}

/** Hours used for live deadline after accept / resume. */
function timerHours(t) {
  return workTimerBudgetHours(t);
}

/**
 * Full hold trail for the report: every pause with how long the timer stayed
 * stopped, every resume with the restart, and the total time lost to holds.
 */
function formatHoldResumeLabel(t, now = new Date()) {
  return holdResumeLabel(t, (iso) => fmtDelayStamp(iso) || '—', now);
}

/**
 * @param {object[]} tasks — enriched with project / assignee joins
 * @param {{ srMap?: Record<string,number>, now?: Date }} opts
 */
function buildDelayReportRows(tasks, opts = {}) {
  const list = tasks || [];
  const srMap = opts.srMap || buildSrMap(list);
  const now = opts.now || new Date();

  return list
    .map((t) => {
      const assignedAt = t.assigned_at || t.created_at || null;
      const acceptedAt = t.accepted_at || null;
      const firstAcceptedAt = t.first_accepted_at || acceptedAt;
      const submittedAt = latestSubmissionAt(t);
      const verifyStartedAt = t.verification_started_at || t.first_verification_started_at || null;
      const verifiedAt = t.verified_at || t.first_verified_at || null;
      const hourBreakdown = fmsAssignedHoursBreakdown(t);
      const eventCounts = reportEventCounts(t);
      const displayHrs = hourBreakdown.initialHours;
      const dueHrs = timerHours(t);
      const totalAssignedHours = hourBreakdown.totalHours ?? 0;
      const employeeHoursTaken = fmsEmployeeHoursTaken(t, now);
      const finalDueValue = acceptedAt ? fmsEmployeeDeadline(t) || employeeWorkDueDate(t) : null;
      const finalDue = finalDueValue ? new Date(finalDueValue) : null;
      const finalDeadlineIso = finalDue && !Number.isNaN(finalDue.getTime())
        ? finalDue.toISOString()
        : null;
      const lastReschedule = reportTaskEvents(t)
        .filter((event) => ['reschedule_approved', 'rescheduled_by_admin'].includes(event.action))
        .slice(-1)[0];
      const latestSubmissionDate = submittedAt ? new Date(submittedAt) : null;
      const rescheduleRestartedCurrentTimer = !!(
        acceptedAt
        && ['In Progress', 'Ticket Raised'].includes(t.status)
        && t.verification_status !== 'Pending Verification'
        && !t.is_on_hold
        && lastReschedule
        && (!latestSubmissionDate || new Date(lastReschedule.at) > latestSubmissionDate)
      );

      const holds = holdResumeSummary(t, now);
      const awaitingReaccept = needsReaccept(t);

      let deadlineIso = null;
      let deadlineLabel = 'Awaiting acceptance';
      let acceptedLabel = 'Not yet accepted';
      let submittedLabel = 'Not submitted (Pending)';
      let status = 'N/A';
      let delayLabel = 'Due starts after acceptance';
      let delayMs = null;
      const hasRescheduledPlanDue = awaitingReaccept && wasRescheduled(t) && !!activePlanDate(t);

      if (hasRescheduledPlanDue) {
        const planDue = endOfPlanDay(activePlanDate(t));
        if (planDue) {
          deadlineIso = planDue.toISOString();
          const suffix = awaitingReaccept ? '; awaiting re-accept' : '';
          const extension = rescheduleTimeLabel(t);
          deadlineLabel = `${fmtDelayStamp(planDue)} (rescheduled plan due${extension ? `; ${extension}` : ''}${suffix})`;
        }
        acceptedLabel = fmtDelayStamp(firstAcceptedAt) || 'Not yet accepted';
      } else if (awaitingReaccept) {
        acceptedLabel = fmtDelayStamp(firstAcceptedAt) || 'Rescheduled — not accepted again';
        deadlineLabel = 'Waiting for re-accept';
      } else if (acceptedAt) {
        acceptedLabel = fmtDelayStamp(acceptedAt) || '—';
        const dueValue = employeeWorkDueDate(t) || fmsEmployeeDeadline(t);
        const due = dueValue ? new Date(dueValue) : null;
        if (due && !Number.isNaN(due.getTime())) {
          deadlineIso = due.toISOString();
          deadlineLabel = fmtDelayStamp(due) || '—';
          if (wasRescheduled(t) && activePlanDate(t)) {
            const planDue = endOfPlanDay(activePlanDate(t));
            const extension = rescheduleTimeLabel(t);
            deadlineLabel += ` (rescheduled plan due${planDue ? ` ${fmtDelayStamp(planDue)}` : ''}${extension ? `; ${extension}` : ''})`;
          }
        } else {
          deadlineLabel = '—';
        }
      } else {
        // Before acceptance the employee still has a promise date on screen.
        const preDue = employeeDueDate(t);
        if (preDue) deadlineLabel = `${fmtDelayStamp(preDue)} (if accepted now)`;
      }

      if (acceptedAt && totalAssignedHours > 0 && !rescheduleRestartedCurrentTimer) {
        const assignedDue = addWorkingHours(new Date(acceptedAt), totalAssignedHours);
        deadlineIso = assignedDue.toISOString();
        deadlineLabel = fmtDelayStamp(assignedDue) || '—';
      }

      if (submittedAt) {
        submittedLabel = fmtDelayStamp(submittedAt) || '—';
      }

      if (!acceptedAt && !hasRescheduledPlanDue) {
        status = 'N/A';
        delayLabel = awaitingReaccept
          ? 'Rescheduled — accept again to restart the timer'
          : 'Due starts after acceptance';
      } else if (totalAssignedHours > 0) {
        const performanceDeltaHours = employeeHoursTaken - totalAssignedHours;
        delayMs = performanceDeltaHours * 60 * 60 * 1000;
        if (performanceDeltaHours > 1 / 60) {
          status = 'Delayed';
          delayLabel = formatWorkingDuration(performanceDeltaHours);
        } else if (submittedAt && performanceDeltaHours < -1 / 60) {
          status = 'On Time';
          delayLabel = `${formatWorkingDuration(-performanceDeltaHours)} early`;
        } else {
          status = 'On Time';
          delayLabel = submittedAt ? 'on time' : 'Within assigned hours';
        }
      } else {
        status = 'N/A';
        delayLabel = 'No hours set';
      }

      let performanceDeltaHours = employeeHoursTaken - totalAssignedHours;
      if (rescheduleRestartedCurrentTimer) {
        const currentDue = employeeWorkDueDate(t);
        performanceDeltaHours = currentDue && now > currentDue
          ? elapsedWorkingHours(currentDue, now)
          : 0;
        status = performanceDeltaHours > 0 ? 'Delayed' : 'On Time';
        delayLabel = performanceDeltaHours > 0
          ? formatWorkingDuration(performanceDeltaHours)
          : 'Within assigned hours';
        delayMs = performanceDeltaHours * 60 * 60 * 1000;
      }

      // —— Verification trail (Start Verification → Verified) ——
      let verifyStartedLabel = 'Not started';
      let verifiedLabel = 'Not verified';
      let verifyDueLabel = '—';
      let verifyStatus = 'N/A';
      let verifyDelayLabel = '—';

      if (!submittedAt) {
        verifyStartedLabel = '—';
        verifiedLabel = '—';
        verifyDelayLabel = 'Not sent for verification';
      } else if (!verifyStartedAt) {
        verifyStartedLabel = 'Pending Start Verification';
        verifyDelayLabel = 'Verifier has not started';
        verifyStatus = 'Pending';
      } else {
        verifyStartedLabel = fmtDelayStamp(verifyStartedAt) || '—';
        const verificationTask = {
          ...t,
          verification_started_at: verifyStartedAt,
          verification_allowed_hours: t.verification_allowed_hours,
        };
        const vDue = verificationWorkDueDate(
          verificationTask,
          verifiedAt ? new Date(verifiedAt) : now
        );
        if (vDue) verifyDueLabel = fmtDelayStamp(vDue) || '—';

        if (verifiedAt) {
          verifiedLabel = fmtDelayStamp(verifiedAt) || '—';
          if (vDue) {
            const doneAt = new Date(verifiedAt);
            const earlyHrs = elapsedWorkingHours(doneAt, vDue);
            const verifierOverdueHours = verificationOverdueWorkingHours(verificationTask, doneAt);
            if (verifierOverdueHours > 1 / 60) {
              verifyStatus = 'Delayed';
              verifyDelayLabel = formatWorkingDuration(verifierOverdueHours);
            } else {
              verifyStatus = 'On Time';
              verifyDelayLabel = earlyHrs < 1 / 60 ? 'on time' : `${formatWorkingDuration(earlyHrs)} early`;
            }
          } else {
            verifyStatus = 'Done';
            verifyDelayLabel = 'Verified';
          }
        } else {
          verifiedLabel = 'Pending verify';
          if (isVerificationOnLeave(verificationTask, now)) {
            const resumeAt = verificationLeaveIntervals(verificationTask, verifyStartedAt)
              .find((interval) => interval.heldAt <= now && now < interval.resumeAt)?.resumeAt;
            verifyStatus = 'On Hold';
            verifyDelayLabel = resumeAt
              ? `Paused for approved leave until ${fmtDelayStamp(resumeAt)}`
              : 'Paused for approved leave';
          } else if (vDue) {
            const verifierOverdueHours = verificationOverdueWorkingHours(verificationTask, now);
            if (verifierOverdueHours > 1 / 60) {
              verifyStatus = 'Overdue';
              verifyDelayLabel = formatWorkingDuration(verifierOverdueHours);
            } else {
              verifyStatus = 'In progress';
              const allowedHours = verificationAllowedHours(t);
              verifyDelayLabel = `Verifier has ${allowedHours} ${allowedHours === 1 ? 'hour' : 'hours'} to review`;
            }
          } else {
            verifyStatus = 'In progress';
            verifyDelayLabel = 'Started';
          }
        }
      }

      return {
        id: t.id,
        sr: srMap[t.id] || null,
        project: t.project?.name || '—',
        description: String(t.description || '').trim() || '—',
        employee_id: t.assigned_to_user?.id || t.assigned_to || null,
        employee: t.assigned_to_user?.full_name || '—',
        assigned_at: assignedAt,
        assigned_label: fmtDelayStamp(assignedAt) || '—',
        accepted_at: acceptedAt,
        accepted_label: acceptedLabel,
        hours_to_complete: displayHrs,
        timer_hours: dueHrs,
        total_hours_to_complete: totalAssignedHours,
        employee_hours_taken: employeeHoursTaken,
        performance_delta_hours: performanceDeltaHours,
        hours_label: hourBreakdown.label,
        hold_resume_label: formatHoldResumeLabel(t, now),
        is_on_hold: !!t.is_on_hold,
        hold_count: holds.hold_count,
        resume_count: holds.resume_count,
        total_hold_seconds: holds.total_hold_seconds,
        total_hold_label: holds.total_hold_seconds > 0 ? fmtDuration(holds.total_hold_seconds) : '—',
        original_target_date: localDayString(originalPlanDate(t)),
        active_target_date: localDayString(activePlanDate(t)),
        updation_count: eventCounts.counts.updation,
        correction_count: eventCounts.counts.correction,
        reschedule_count: eventCounts.counts.reschedule,
        extended_count: eventCounts.counts.extended,
        change_counts_label: eventCounts.label,
        rescheduled_to_dates: rescheduledTargetDates(t),
        awaiting_reaccept: awaitingReaccept,
        deadline_at: deadlineIso,
        final_deadline_at: finalDeadlineIso,
        deadline_label: deadlineLabel,
        submitted_at: submittedAt,
        submitted_label: submittedLabel,
        status,
        delay_label: delayLabel,
        delay_ms: delayMs,
        verify_started_at: verifyStartedAt,
        verify_started_label: verifyStartedLabel,
        verified_at: verifiedAt,
        verified_label: verifiedLabel,
        verify_due_label: verifyDueLabel,
        verify_status: verifyStatus,
        verify_delay_label: verifyDelayLabel,
        rating: numOrNull(t.rating),
      };
    })
    .sort((a, b) => (a.sr || 0) - (b.sr || 0));
}

function delayReportHtml(rows, { title = 'Task Report', subtitle = '', showEmployee = false } = {}) {
  const headExtra = showEmployee ? '<th>Employee</th>' : '';
  const body = (rows || []).map((r, i) => {
    const bg = i % 2 === 0 ? '#F7F3EC' : '#FFFFFF';
    const statusColor =
      r.status === 'Delayed' ? '#C2410C' : r.status === 'On Time' ? '#15803D' : '#6B7280';
    const vStatusColor =
      r.verify_status === 'Delayed' || r.verify_status === 'Overdue'
        ? '#C2410C'
        : r.verify_status === 'On Time'
          ? '#15803D'
          : '#6B7280';
    const empCell = showEmployee ? `<td>${esc(r.employee)}</td>` : '';
    return `<tr style="background:${bg}">
      <td style="text-align:center">${r.sr ?? '—'}</td>
      ${empCell}
      <td>${esc(r.project)}</td>
      <td style="max-width:220px">${esc(r.description || '—')}</td>
      <td>${esc(r.assigned_label)}</td>
      <td>${esc(r.accepted_label)}</td>
      <td style="text-align:center">${esc(r.hours_label)}</td>
      <td style="font-size:11px">${esc(r.hold_resume_label)}</td>
      <td style="text-align:center">${esc(r.total_hold_label ?? '—')}</td>
      <td>${esc(r.deadline_label)}</td>
      <td>${esc(r.submitted_label)}</td>
      <td style="color:${statusColor};font-weight:700">${esc(r.status)}</td>
      <td>${esc(r.delay_label)}</td>
      <td>${esc(r.verify_started_label || '—')}</td>
      <td>${esc(r.verified_label || '—')}</td>
      <td style="color:${vStatusColor};font-weight:700">${esc(r.verify_status || '—')}</td>
      <td>${esc(r.verify_delay_label || '—')}</td>
    </tr>`;
  }).join('');

  const colCount = showEmployee ? 17 : 16;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>${esc(title)}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#111;margin:24px}
  h1{text-align:center;font-size:22px;margin:0 0 6px}
  .sub{text-align:center;color:#666;font-size:12px;margin:0 0 16px}
  table{width:100%;border-collapse:collapse;font-size:11px}
  th{background:#1F2937;color:#fff;padding:8px 6px;text-align:left;font-weight:700}
  td{padding:7px 6px;border-bottom:1px solid #E5E7EB;vertical-align:top}
</style></head><body>
  <h1>${esc(title)}</h1>
  ${subtitle ? `<p class="sub">${esc(subtitle)}</p>` : ''}
  <table>
    <thead><tr>
      <th>SR</th>${headExtra}<th>Project</th><th>Task description</th><th>Timestamp (Assigned)</th>
      <th>Emp Acceptance Time</th><th>Hrs to Complete</th><th>Hold / Resume</th>
      <th>Total Hold</th><th>Due</th>
      <th>Sent for verification</th><th>Work status</th><th>Work delay</th>
      <th>Start Verification</th><th>Verified</th><th>Verify status</th><th>Verify delay</th>
    </tr></thead>
    <tbody>${body || `<tr><td colspan="${colCount}" style="text-align:center;padding:20px;color:#888">No tasks</td></tr>`}</tbody>
  </table>
</body></html>`;
}

function esc(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function delayReportTextSummary(rows, employeeName) {
  const delayed = rows.filter((r) => r.status === 'Delayed').length;
  const onTime = rows.filter((r) => r.status === 'On Time').length;
  const na = rows.filter((r) => r.status === 'N/A').length;
  const lines = [
    `Task Report${employeeName ? ` — ${employeeName}` : ''}`,
    `Total ${rows.length} · Delayed ${delayed} · On Time ${onTime} · N/A ${na}`,
    '',
  ];
  rows.slice(0, 25).forEach((r) => {
    lines.push(
      `SR ${r.sr ?? '—'} | ${r.project} | ${r.status} | ${r.delay_label}`
    );
  });
  if (rows.length > 25) lines.push(`… +${rows.length - 25} more`);
  return lines.join('\n');
}

/**
 * Emp Report — timing follows the FMS OVERDUE / EARLY total across employee
 * work steps, excluding accept and verifier steps.
 */
function buildEmpReportRows(tasks, opts = {}) {
  const reportTasks = (tasks || []).filter((task) => isEmpReportEmployee(task.assigned_to_user));
  const now = opts.now || new Date();
  const reportOpts = { ...opts, now, srMap: buildSrMap(reportTasks) };
  const overdueEarlyById = new Map(reportTasks.map((task) => [
    String(task.id),
    fmsEmployeeStepOverdueOrEarlyHours(task, now),
  ]));
  return buildDelayReportRows(reportTasks, reportOpts).map((r) => {
    const fmsOverdueEarlyHours = overdueEarlyById.get(String(r.id)) ?? r.performance_delta_hours;
    const acceptedAt = r.accepted_at ? new Date(r.accepted_at) : null;
    const assignedHours = numOrNull(r.total_hours_to_complete);
    const recordedFinalDue = r.final_deadline_at ? new Date(r.final_deadline_at) : null;
    const dueAt = recordedFinalDue && !Number.isNaN(recordedFinalDue.getTime())
      ? recordedFinalDue
      : acceptedAt
      && !Number.isNaN(acceptedAt.getTime())
      && assignedHours > 0
      ? addWorkingHours(acceptedAt, assignedHours)
      : null;
    let status = r.status;
    let timingLabel = 'N/A';
    let deadlineLabel = r.deadline_label;
    let delayLabel = r.delay_label;
    let performanceDeltaHours = r.performance_delta_hours;

    if (dueAt && !Number.isNaN(dueAt.getTime())) {
      deadlineLabel = fmtDelayStamp(dueAt) || '—';
      const submittedAt = r.submitted_at ? new Date(r.submitted_at) : null;
      const difference = fmsOverdueEarlyHours;
      performanceDeltaHours = difference;

      if (difference > 0) {
        status = 'Delayed';
        delayLabel = formatWorkingDuration(difference);
        timingLabel = `Delayed by ${delayLabel}`;
      } else if (difference < 0) {
        status = 'On Time';
        delayLabel = `${formatWorkingDuration(-difference)} early`;
        timingLabel = `Early by ${formatWorkingDuration(-difference)}`;
      } else if (submittedAt && !Number.isNaN(submittedAt.getTime())) {
        status = 'On Time';
        delayLabel = 'on time';
        timingLabel = 'On time';
      } else if (difference === 0) {
        status = 'On Time';
        delayLabel = 'Within assigned hours';
        timingLabel = 'Within assigned hours';
      } else {
        status = 'On Time';
        delayLabel = 'Within assigned hours';
        timingLabel = 'Within assigned hours';
      }
    }

    return {
      id: r.id,
      sr: r.sr,
      employee_id: r.employee_id,
      employee: r.employee,
      project: r.project,
      description: r.description,
      assigned_label: r.assigned_label,
      accepted_at: r.accepted_at,
      accepted_label: r.accepted_label,
      hours_label: r.hours_label,
      total_hours_to_complete: r.total_hours_to_complete,
      employee_hours_taken: r.employee_hours_taken,
      performance_delta_hours: performanceDeltaHours,
      fms_overdue_early_hours: performanceDeltaHours,
      hold_resume_label: r.hold_resume_label,
      total_hold_label: r.total_hold_label,
      deadline_label: deadlineLabel,
      deadline_at: dueAt?.toISOString() || r.deadline_at,
      submitted_at: r.submitted_at,
      submitted_label: r.submitted_label,
      status,
      timing_label: timingLabel,
      delay_label: delayLabel,
      original_target_date: r.original_target_date,
      active_target_date: r.active_target_date,
      rescheduled_to_dates: r.rescheduled_to_dates,
      updation_count: r.updation_count,
      correction_count: r.correction_count,
      reschedule_count: r.reschedule_count,
      extended_count: r.extended_count,
      change_counts_label: r.change_counts_label,
      rating: numOrNull(r.rating),
    };
  });
}

function empReportHtml(rows, { title = 'Emp Report', subtitle = '', showEmployee = true } = {}) {
  const headExtra = showEmployee ? '<th>Employee</th>' : '';
  const body = (rows || []).map((r, i) => {
    const bg = i % 2 === 0 ? '#F7F3EC' : '#FFFFFF';
    const statusColor =
      r.status === 'Delayed' ? '#C2410C' : r.status === 'On Time' ? '#15803D' : '#6B7280';
    const empCell = showEmployee ? `<td>${esc(r.employee)}</td>` : '';
    const changeCounts = r.change_counts_label
      ? `<div style="font-size:10px;color:#666;margin-top:3px">${esc(r.change_counts_label)}</div>`
      : '';
    return `<tr style="background:${bg}">
      <td style="text-align:center">${r.sr ?? '—'}</td>
      ${empCell}
      <td>${esc(r.project)}${changeCounts}</td>
      <td style="max-width:220px">${esc(r.description || '—')}</td>
      <td>${esc(r.assigned_label)}</td>
      <td>${esc(r.accepted_label)}</td>
      <td style="text-align:center">${esc(r.hours_label)}</td>
      <td style="font-size:11px">${esc(r.hold_resume_label)}</td>
      <td style="text-align:center">${esc(r.total_hold_label ?? '—')}</td>
      <td>${esc(r.deadline_label)}</td>
      <td style="text-align:center">${esc(formatWorkingDuration(r.employee_hours_taken))}</td>
      <td>${esc(r.submitted_label || '—')}</td>
      <td style="color:${statusColor};font-weight:700">${esc(r.status)}</td>
      <td>${esc(r.timing_label)}</td>
      <td style="color:#F59E0B;text-align:center;white-space:nowrap">${r.rating != null ? ratingStarsText(r.rating) : '—'}</td>
    </tr>`;
  }).join('');
  const colCount = showEmployee ? 15 : 14;
  return `<!DOCTYPE html>
<html><head><meta charset="utf-8"/><title>${esc(title)}</title>
<style>
  body{font-family:Arial,Helvetica,sans-serif;background:#fff;color:#111;margin:24px}
  h1{text-align:center;font-size:22px;margin:0 0 6px}
  .sub{text-align:center;color:#666;font-size:12px;margin:0 0 16px}
  table{width:100%;border-collapse:collapse;font-size:11px}
  th{background:#1F2937;color:#fff;padding:8px 6px;text-align:left;font-weight:700}
  td{padding:7px 6px;border-bottom:1px solid #E5E7EB;vertical-align:top}
</style></head><body>
  <h1>${esc(title)}</h1>
  ${subtitle ? `<p class="sub">${esc(subtitle)}</p>` : ''}
  <table>
    <thead><tr>
      <th>SR</th>${headExtra}<th>Project</th><th>Task description</th><th>Timestamp (Assigned)</th>
      <th>Emp Acceptance Time</th><th>Hrs to Complete</th><th>Hold / Resume</th>
      <th>Total Hold</th><th>Due</th><th>Hours Taken</th><th>Submitted</th><th>Status</th>
      <th>Early / Delay (d h m)</th><th>Rating</th>
    </tr></thead>
    <tbody>${body || `<tr><td colspan="${colCount}" style="text-align:center;padding:20px;color:#888">No tasks</td></tr>`}</tbody>
  </table>
</body></html>`;
}

module.exports = {
  buildDelayReportRows,
  buildEmpReportRows,
  isEmpReportEmployee,
  delayReportHtml,
  empReportHtml,
  delayReportTextSummary,
  fmtDelayStamp,
  formatDurationMs,
  formatWorkingDuration,
};
