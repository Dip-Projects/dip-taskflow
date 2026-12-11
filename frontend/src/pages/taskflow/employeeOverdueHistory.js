const VERIFIER_GRANT_ACTIONS = new Set(['updation', 'correction', 'verification_rejected']);

function activeVerifierGrantEvent(task, now = new Date()) {
  if (!['In Progress', 'Ticket Raised'].includes(task?.status)) return false;
  if (task?.verification_status === 'Pending Verification') return false;

  const cutoff = now.getTime();
  let taskEvents = task?.task_events;
  if (typeof taskEvents === 'string') {
    try {
      taskEvents = JSON.parse(taskEvents);
    } catch {
      taskEvents = [];
    }
  }
  const events = (Array.isArray(taskEvents) ? taskEvents : [])
    .filter((event) => event?.at && new Date(event.at).getTime() <= cutoff)
    .sort((a, b) => new Date(a.at) - new Date(b.at));
  const lastSubmission = events
    .filter((event) => event.action === 'send_for_verification')
    .slice(-1)[0];
  const lastGrant = events
    .filter((event) => VERIFIER_GRANT_ACTIONS.has(event.action))
    .slice(-1)[0];
  const lastResume = events
    .filter((event) => event.action === 'resume')
    .slice(-1)[0];

  return lastGrant
    && (!lastResume || new Date(lastResume.at) < new Date(lastGrant.at))
    && (!lastSubmission || new Date(lastGrant.at) > new Date(lastSubmission.at))
    ? lastGrant
    : null;
}

export function hasActiveVerifierGrant(task, now = new Date()) {
  return !!activeVerifierGrantEvent(task, now);
}

export function verifierGrantWorkDueDate(task, now = new Date()) {
  const event = activeVerifierGrantEvent(task, now);
  if (!event?.planned_work_due_at) return null;
  const due = new Date(event.planned_work_due_at);
  return Number.isNaN(due.getTime()) ? null : due;
}
