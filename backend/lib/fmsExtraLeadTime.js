const { elapsedWorkingHours } = require('./workingHours');

function eventDueAt(event) {
  const value = event?.extended_until
    || event?.planned_work_due_at
    || event?.work_due_at;
  if (!value) return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

function fmsExtraLeadTimeByAction(events) {
  const totals = { updation: 0, correction: 0, verification_1: 0, verification_2: 0 };
  if (!Array.isArray(events)) return totals;
  let activeState = null;
  let verificationCount = 0;
  let currentDue = null;
  events.forEach((event) => {
    const action = event?.action;
    const previousDue = currentDue;
    const dueAt = eventDueAt(event);
    if (dueAt) currentDue = dueAt;
    if (action === 'updation') activeState = 'updation';
    if (action === 'correction' || action === 'verification_rejected') activeState = 'correction';
    if (action === 'send_for_verification') activeState = 'submit';
    if (action === 'start_verification') {
      verificationCount += 1;
      activeState = verificationCount === 1 ? 'verification_1' : 'verification_2';
    }
    if (action === 'overdue_extend') {
      const explicitHours = Number(event.extra_hours ?? event.extra_work_hours);
      const derivedHours = previousDue && dueAt && dueAt > previousDue
        ? elapsedWorkingHours(previousDue, dueAt)
        : 0;
      const hours = Number.isFinite(explicitHours) && explicitHours > 0
        ? explicitHours
        : derivedHours;
      if (activeState && Number.isFinite(hours)) {
        totals[activeState] += Math.max(0, hours);
      }
      return;
    }
    if (action !== 'updation' && action !== 'correction' && action !== 'verification_rejected') return;
    const hours = Number(event.extra_work_hours ?? event.extra_hours);
    if (Number.isFinite(hours)) totals[activeState] += Math.max(0, hours);
  });
  return {
    updation: Math.round(totals.updation * 100) / 100,
    correction: Math.round(totals.correction * 100) / 100,
    verification_1: Math.round(totals.verification_1 * 100) / 100,
    verification_2: Math.round(totals.verification_2 * 100) / 100,
  };
}

module.exports = { fmsExtraLeadTimeByAction };
