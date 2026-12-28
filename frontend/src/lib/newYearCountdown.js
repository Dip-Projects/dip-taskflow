/**
 * Active from Dec 28 (00:00:00) until Jan 1 (00:00:00) local time.
 */
export function isNewYearCountdownActive(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  return date.getMonth() === 11 && date.getDate() >= 28;
}

/**
 * Active all day on January 1 (00:00:00 through 23:59:59) local time.
 */
export function isNewYearDay(date = new Date()) {
  if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
  return date.getMonth() === 0 && date.getDate() === 1;
}
// export function isNewYearDay(date = new Date()) {
//   if (!(date instanceof Date) || Number.isNaN(date.getTime())) return false;
//   return true;
// }

export function getNewYearCountdown(now = new Date()) {
  if (!isNewYearCountdownActive(now)) return null;
  const year = now.getFullYear();
  const targetYear = year + 1;
  const windowStart = new Date(year, 11, 28, 0, 0, 0, 0);
  const target = new Date(targetYear, 0, 1, 0, 0, 0, 0);
  const totalMs = Math.max(1, target.getTime() - windowStart.getTime());
  const diffMs = Math.max(0, target.getTime() - now.getTime());
  const progress = Math.min(1, Math.max(0, 1 - diffMs / totalMs));

  const days = Math.floor(diffMs / 86400000);
  const hours = Math.floor((diffMs % 86400000) / 3600000);
  const minutes = Math.floor((diffMs % 3600000) / 60000);
  const seconds = Math.floor((diffMs % 60000) / 1000);
  const pad = (n) => String(n).padStart(2, '0');
  return {
    targetYear,
    days: pad(days),
    hours: pad(hours),
    minutes: pad(minutes),
    seconds: pad(seconds),
    formatted: `${pad(days)}:${pad(hours)}:${pad(minutes)}:${pad(seconds)}`,
    progress,
  };
}
