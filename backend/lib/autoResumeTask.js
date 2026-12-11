const { elapsedWorkingHours } = require('./workingHours');
const { employeeDueDate } = require('./taskOverdue');

function chooseHeldTaskToResume(tasks, now = new Date()) {
  const reference = new Date(now);
  if (Number.isNaN(reference.getTime())) return null;

  const candidates = (Array.isArray(tasks) ? tasks : [])
    .filter((task) => (
      task?.is_on_hold
      && task?.accepted_at
      && !task?.reaccept_required
      && task?.verification_status !== 'Pending Verification'
      && !['Completed', 'Rejected'].includes(task?.status)
    ))
    .map((task) => {
      const due = employeeDueDate(task);
      const overdueHours = due && due < reference
        ? elapsedWorkingHours(due, reference)
        : 0;
      return {
        task,
        dueMs: due ? due.getTime() : Number.MAX_SAFE_INTEGER,
        overdueHours,
      };
    })
    .sort((a, b) => (
      b.overdueHours - a.overdueHours
      || a.dueMs - b.dueMs
    ));

  return candidates[0]?.task || null;
}

module.exports = { chooseHeldTaskToResume };
