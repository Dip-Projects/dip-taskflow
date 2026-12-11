export function formatFmsHoursAndMinutes(hours) {
  const value = Number(hours);
  if (!Number.isFinite(value)) return '—';

  const totalMinutes = Math.round(Math.abs(value) * 60);
  const wholeHours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  return `${wholeHours}h ${minutes}m`;
}

export function formatFmsLeadTime(hours) {
  const value = Number(hours);
  return Number.isFinite(value) && value > 0
    ? formatFmsHoursAndMinutes(value)
    : '—';
}

export function formatFmsDelay(hours) {
  const value = Number(hours);
  if (!Number.isFinite(value)) return '—';
  if (value === 0) return 'on time';

  const label = formatFmsHoursAndMinutes(value);
  return value > 0 ? `+${label}` : `-${label}`;
}
