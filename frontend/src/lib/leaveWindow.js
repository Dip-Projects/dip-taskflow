function leaveWindowStart(leave) {
  const day = String(leave?.from_date || '').slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return null;

  let time = '09:30:00';
  if (leave.is_half_day) {
    if (leave.half_day_period === 'first_half') time = '09:30:00';
    else if (leave.half_day_period === 'second_half') time = '14:00:00';
    else return null;
  }

  const start = new Date(`${day}T${time}+05:30`);
  return Number.isNaN(start.getTime()) ? null : start;
}

export function leaveTaskWindowHasStarted(leave, now = new Date()) {
  const start = leaveWindowStart(leave);
  const at = new Date(now);
  return !!start && !Number.isNaN(at.getTime()) && start <= at;
}
