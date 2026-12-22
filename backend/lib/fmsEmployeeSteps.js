const { elapsedWorkingHours } = require('./workingHours');
const { fmsUpdationDueAt } = require('./fmsUpdationPlan');
const { fmsInitialEmployeeDeadline, fmsOverdueOrEarlyHours } = require('./fmsSummaryMetrics');
const { fmsVerificationDueAt } = require('./fmsVerificationPlan');
const {
  employeeDueDate,
  verificationAllowedHours,
  verificationWorkDueDate,
  verificationOverdueWorkingHours,
  isVerificationOnLeave,
} = require('./taskOverdue');

function roundHoursToMinute(hours) {
  return Math.round(Number(hours) * 60) / 60;
}

function fmsStep(planned, actual, isApplicable, now = new Date()) {
  if (!isApplicable) return { planned: null, actual: null, status: 'NA', delayHrs: null };
  const p = planned ? new Date(planned) : null;
  const a = actual ? new Date(actual) : null;
  let status = 'Pending';
  let delayHrs = null;
  if (a && p) {
    const differenceHours = (a - p) / 36e5;
    delayHrs = roundHoursToMinute(differenceHours);
    status = differenceHours > 0 ? 'Delayed' : 'Done';
  } else if (a) {
    status = 'Done';
  } else if (p && p < now) {
    status = 'Overdue';
    delayHrs = roundHoursToMinute((now - p) / 36e5);
  }
  return {
    planned: p ? p.toISOString() : null,
    actual: a ? a.toISOString() : null,
    status,
    delayHrs,
  };
}

function fmsSubmitStep(task, sentAtOverride, now = new Date()) {
  const sentAt = sentAtOverride || task.first_sent_for_verification_at || task.sent_for_verification_at || null;
  const plannedAt = fmsInitialEmployeeDeadline(task);
  const planned = plannedAt ? new Date(plannedAt) : null;
  if (!planned) return fmsStep(null, sentAt, true, now);

  const step = fmsStep(planned.toISOString(), sentAt, true, now);
  if (sentAt) {
    const late = elapsedWorkingHours(planned, sentAt);
    const early = elapsedWorkingHours(sentAt, planned);
    if (new Date(sentAt) > planned) {
      step.delayHrs = roundHoursToMinute(late);
      step.status = 'Delayed';
    } else {
      step.delayHrs = -roundHoursToMinute(early);
      step.status = 'Done';
    }
  } else if (planned < now) {
    step.delayHrs = roundHoursToMinute(elapsedWorkingHours(planned, now));
    step.status = 'Overdue';
  }
  return step;
}

function fmsOfficeStep(planned, actual, isApplicable = true, now = new Date()) {
  if (!isApplicable) return { planned: null, actual: null, status: 'NA', delayHrs: null };
  const p = planned ? new Date(planned) : null;
  const a = actual ? new Date(actual) : null;
  const validPlanned = p && !Number.isNaN(p.getTime()) ? p : null;
  const validActual = a && !Number.isNaN(a.getTime()) ? a : null;
  let status = 'Pending';
  let delayHrs = null;

  if (validPlanned && validActual) {
    const late = elapsedWorkingHours(validPlanned, validActual);
    const early = elapsedWorkingHours(validActual, validPlanned);
    if (validActual > validPlanned) {
      status = 'Delayed';
      delayHrs = roundHoursToMinute(late);
    } else {
      status = 'Done';
      delayHrs = -roundHoursToMinute(early);
    }
  } else if (validActual) {
    status = 'Done';
  } else if (validPlanned && validPlanned < now) {
    status = 'Overdue';
    delayHrs = roundHoursToMinute(elapsedWorkingHours(validPlanned, now));
  }

  return {
    planned: validPlanned?.toISOString() || null,
    actual: validActual?.toISOString() || null,
    status,
    delayHrs,
  };
}

function fmsVerificationDueStep(startedAt, actualAt, allowedHours, note = null, now = new Date()) {
  const planned = fmsVerificationDueAt(startedAt, allowedHours);
  return { ...fmsOfficeStep(planned, actualAt, true, now), note };
}

function fmsTaskHistorySteps(task, now = new Date()) {
  const events = (Array.isArray(task.task_events) ? task.task_events : [])
    .filter((event) => event?.at && event?.action)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  const steps = {};
  let currentSubmissionAt = task.first_sent_for_verification_at
    || task.sent_for_verification_at
    || null;
  let verificationStart = null;
  let correctionCount = 0;
  let pendingUpdate = null;
  let pendingCorrection = null;
  let latestPlanStage = 'submit';
  let waitingForRescheduleDeadline = false;

  const verificationStepKey = () => (correctionCount > 0 ? 'verification_2' : 'verification_1');
  const updateStep = (request, actualAt, plannedOverride) => {
    let planned = plannedOverride;
    if (plannedOverride === undefined) {
      if (request.action === 'updation') {
        planned = fmsUpdationDueAt(request);
      } else if (Object.prototype.hasOwnProperty.call(request, 'planned_work_due_at')) {
        planned = request.planned_work_due_at;
      } else {
        planned = employeeDueDate(task);
      }
    }
    return {
      ...fmsOfficeStep(planned, actualAt, true, now),
      note: request.note || null,
    };
  };
  const updateStagePlannedDeadline = (stage, planned) => {
    if (!planned) return;
    const key = stage === 'updation'
      ? 'updation'
      : stage === 'correction' ? 'correction_1' : 'submit';
    const previous = steps[key];
    const actual = key === 'submit'
      ? events.find((event) => event.action === 'send_for_verification')?.at
        || task.first_sent_for_verification_at
        || task.sent_for_verification_at
        || null
      : previous?.actual || null;
    steps[key] = {
      ...(previous || {}),
      ...fmsOfficeStep(planned, actual, true, now),
    };
  };
  const recordVerificationAction = (event, outcome = null) => {
    const key = verificationStepKey();
    const allowedHours = verificationStart?.allowed_hours
      ?? task.verification_allowed_hours
      ?? null;
    const startedAt = verificationStart?.at || task.verification_started_at || null;
    const planned = verificationWorkDueDate({
      ...task,
      verification_started_at: startedAt,
      verification_allowed_hours: allowedHours,
    }, new Date(event.at));
    const verifierOverdueHours = verificationOverdueWorkingHours({
      ...task,
      verification_started_at: startedAt,
      verification_allowed_hours: allowedHours,
    }, new Date(event.at));
    const step = fmsOfficeStep(planned, event.at, true, now);
    if (verifierOverdueHours > 1 / 60) {
      step.status = 'Delayed';
      step.delayHrs = roundHoursToMinute(verifierOverdueHours);
    }
    steps[key] = {
      ...step,
      note: outcome || event.note || null,
      actor: task.verifier?.full_name || null,
    };
  };

  events.forEach((event) => {
    if (event.action === 'send_for_verification') {
      if (pendingUpdate) {
        steps.updation = updateStep(pendingUpdate, event.at, steps.updation?.planned);
        pendingUpdate = null;
      } else if (pendingCorrection) {
        const planned = steps.correction_1
          ? steps.correction_1.planned
          : employeeDueDate(task);
        steps.correction_1 = fmsOfficeStep(planned, event.at, true, now);
        pendingCorrection = null;
      }
      currentSubmissionAt = event.at;
      verificationStart = null;
      return;
    }

    if (event.action === 'start_verification') {
      verificationStart = event;
      return;
    }

    if (event.action === 'reschedule_approved' || event.action === 'rescheduled_by_admin') {
      const hasPlannedDeadline = Object.prototype.hasOwnProperty.call(event, 'planned_work_due_at');
      const planned = hasPlannedDeadline
        ? event.planned_work_due_at
        : event.action === 'reschedule_approved' && task.accepted_at
          ? employeeDueDate(task)
          : null;
      if (planned) {
        updateStagePlannedDeadline(latestPlanStage, planned);
        waitingForRescheduleDeadline = false;
      } else {
        waitingForRescheduleDeadline = true;
      }
      return;
    }

    if (event.action === 'overdue_extend') {
      updateStagePlannedDeadline(latestPlanStage, event.extended_until || null);
      return;
    }

    if (event.action === 'resume') {
      updateStagePlannedDeadline(latestPlanStage, event.work_due_at || null);
      return;
    }

    if (
      waitingForRescheduleDeadline
      && ['start_task', 'reaccept_task', 'resume'].includes(event.action)
    ) {
      updateStagePlannedDeadline(latestPlanStage, event.work_due_at || employeeDueDate(task));
      waitingForRescheduleDeadline = false;
      return;
    }

    if (event.action === 'updation') {
      latestPlanStage = 'updation';
      recordVerificationAction(event, 'Updation requested');
      pendingUpdate = { ...event, submitted_at: currentSubmissionAt };
      steps.updation = updateStep(event, null);
      pendingCorrection = null;
      verificationStart = null;
      return;
    }

    if (event.action === 'correction' || event.action === 'verification_rejected') {
      recordVerificationAction(
        event,
        event.action === 'correction' ? 'Correction requested' : 'Verification rejected'
      );
      correctionCount += 1;
      latestPlanStage = 'correction';
      pendingCorrection = true;
      const planned = Object.prototype.hasOwnProperty.call(event, 'planned_work_due_at')
        ? event.planned_work_due_at
        : employeeDueDate(task);
      steps.correction_1 = fmsOfficeStep(planned, null, true, now);
      pendingUpdate = null;
      verificationStart = null;
    }

    if (event.action === 'verified' || event.action === 'forward_verification') {
      recordVerificationAction(
        event,
        event.action === 'forward_verification' ? 'Forwarded to another verifier' : null
      );
      verificationStart = null;
    }
  });

  if (pendingUpdate) steps.updation = updateStep(pendingUpdate, null);
  if (pendingCorrection) {
    steps.correction_1 = fmsOfficeStep(employeeDueDate(task), null, true, now);
  }

  const latestResume = [...events].reverse().find((event) => event.action === 'resume');
  const latestReschedule = [...events].reverse().find((event) =>
    ['reschedule_approved', 'rescheduled_by_admin'].includes(event.action)
  );
  const latestSubmission = [...events].reverse().find((event) => event.action === 'send_for_verification');
  if (
    latestResume?.work_due_at
    && (!latestReschedule || new Date(latestResume.at) > new Date(latestReschedule.at))
    && (!latestSubmission || new Date(latestResume.at) > new Date(latestSubmission.at))
  ) {
    const activeStepKey = latestPlanStage === 'updation'
      ? 'updation'
      : latestPlanStage === 'correction'
        ? 'correction_1'
        : 'submit';
    const activeStep = steps[activeStepKey] || {};
    steps[activeStepKey] = {
      ...activeStep,
      ...fmsOfficeStep(latestResume.work_due_at, activeStep.actual || null, true, now),
    };
  }

  if (!events.length) {
    const sentAt = task.sent_for_verification_at || task.first_sent_for_verification_at || null;
    const actualAt = task.verified_at
      || task.first_verified_at
      || task.verification_decided_at
      || task.rejected_at
      || null;
    const startedAt = task.verification_started_at || task.first_verification_started_at;
    if (sentAt && actualAt) {
      steps.verification_1 = {
        ...fmsVerificationDueStep(
          startedAt,
          actualAt,
          task.verification_allowed_hours,
          null,
          now
        ),
        actor: task.verifier?.full_name || null,
      };
    } else if (task.verification_status === 'Pending Verification' && sentAt) {
      steps.verification_1 = {
        ...fmsVerificationDueStep(
          startedAt,
          null,
          task.verification_allowed_hours,
          null,
          now
        ),
        actor: task.verifier?.full_name || null,
      };
    } else if (startedAt && actualAt) {
      steps.verification_1 = {
        ...fmsVerificationDueStep(
          startedAt,
          actualAt,
          task.verification_allowed_hours || verificationAllowedHours(task),
          null,
          now
        ),
        actor: task.verifier?.full_name || null,
      };
    }
  } else if (task.verification_status === 'Pending Verification') {
    const activeStart = verificationStart || (
      task.verification_started_at
        ? { at: task.verification_started_at, allowed_hours: task.verification_allowed_hours }
        : null
    );
    const startedAt = activeStart?.at || null;
    const planned = isVerificationOnLeave(task, now)
      ? null
      : verificationWorkDueDate({
        ...task,
        verification_started_at: startedAt,
        verification_allowed_hours: activeStart?.allowed_hours ?? null,
      }, now);
    const step = fmsOfficeStep(planned, null, true, now);
    const verifierOverdueHours = verificationOverdueWorkingHours(task, now);
    if (verifierOverdueHours > 1 / 60 && !isVerificationOnLeave(task, now)) {
      step.status = 'Overdue';
      step.delayHrs = roundHoursToMinute(verifierOverdueHours);
    }
    steps[verificationStepKey()] = {
      ...step,
      actor: task.verifier?.full_name || null,
    };
  }
  return steps;
}

function fmsEmployeeStepOverdueOrEarlyHours(task, now = new Date()) {
  const events = (Array.isArray(task?.task_events) ? task.task_events : [])
    .filter((event) => event?.action === 'send_for_verification');
  const firstSubmission = events[0]?.at
    || task?.first_sent_for_verification_at
    || task?.sent_for_verification_at
    || null;
  const steps = {
    submit: fmsSubmitStep(task, firstSubmission, now),
    ...fmsTaskHistorySteps(task, now),
  };
  return fmsOverdueOrEarlyHours(steps);
}

module.exports = {
  fmsEmployeeStepOverdueOrEarlyHours,
  fmsSubmitStep,
  fmsTaskHistorySteps,
};
