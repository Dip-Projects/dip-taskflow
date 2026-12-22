const supabase = require('./supabaseClient');
const { completionDateOnly } = require('./recurringSchedule');

const BUDGET_PREPARATION_FREQUENCY = 'Within 1.5 month of project start';

async function getBudgetPreparationCompletionDate(projectId, assignedTo, cache = new Map()) {
  if (!projectId) throw new Error('After every N months requires a project.');
  const cacheKey = `${projectId}:${assignedTo || ''}`;
  if (cache.has(cacheKey)) return cache.get(cacheKey);

  const { data: assignments, error: assignmentError } = await supabase
    .from('project_deliverable_assignments')
    .select('recurring_task_id, user_id, deliverable:project_deliverables!inner(name)')
    .eq('project_id', projectId)
    .eq('frequency', BUDGET_PREPARATION_FREQUENCY)
    .not('recurring_task_id', 'is', null);
  if (assignmentError) throw assignmentError;

  const budgetAssignments = (assignments || []).filter(
    (assignment) => String(assignment.deliverable?.name || '').trim().toLowerCase() === 'budget preparation'
  );
  if (!budgetAssignments.length) {
    throw new Error('After every N months requires Budget Preparation with the project-start frequency.');
  }

  const sameUserAssignments = budgetAssignments.filter((assignment) => assignment.user_id === assignedTo);
  const anchorAssignments = sameUserAssignments.length ? sameUserAssignments : budgetAssignments;
  const anchorTaskIds = [...new Set(anchorAssignments.map((assignment) => assignment.recurring_task_id).filter(Boolean))];
  if (!anchorTaskIds.length) {
    throw new Error('Budget Preparation has no active recurring task to use as the completion anchor.');
  }

  const { data: completedInstances, error: instanceError } = await supabase
    .from('recurring_task_instances')
    .select('completed_at, due_date, recurring_task_id')
    .in('recurring_task_id', anchorTaskIds)
    .eq('status', 'Completed');
  if (instanceError) throw instanceError;

  const completionDate = (completedInstances || [])
    .map((instance) => completionDateOnly(instance.completed_at) || completionDateOnly(instance.due_date))
    .filter(Boolean)
    .sort()[0] || null;
  cache.set(cacheKey, completionDate);
  return completionDate;
}

module.exports = { getBudgetPreparationCompletionDate };
