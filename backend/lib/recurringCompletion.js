function normalizeCompletionDurationMinutes(value) {
  if (value == null || value === '') return null;
  const durationMinutes = Number(value);
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0 || durationMinutes > 2147483647) {
    throw new RangeError('Expected completion time must be a positive whole number of minutes');
  }
  return durationMinutes;
}

function getRecurringCompletionTimingFields(task, instance, completedAt) {
  const taskType = String(task?.task_type?.name || '').trim().toLowerCase();
  if (taskType === 'deliverable') return {};

  const durationMinutes = normalizeCompletionDurationMinutes(task?.completion_duration_minutes);
  if (durationMinutes == null) return {};

  const dueDate = String(instance?.due_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDate)) {
    throw new RangeError('Recurring task instance has an invalid due date');
  }
  // Recurring date-only deadlines expire at the end of that calendar day in IST.
  const dueAt = new Date(`${dueDate}T23:59:59.999+05:30`);
  if (Number.isNaN(dueAt.getTime())) {
    throw new RangeError('Recurring task instance has an invalid due date');
  }

  return {
    started_at: completedAt,
    duration_minutes: durationMinutes,
    work_due_at: dueAt.toISOString(),
  };
}

module.exports = {
  getRecurringCompletionTimingFields,
  normalizeCompletionDurationMinutes,
};
