const { addWorkingHours } = require('./workingHours');

function fmsVerificationDueAt(startedAt, allowedHours) {
  const hours = Number(allowedHours);
  if (!startedAt || !Number.isFinite(hours) || hours <= 0) return null;
  return addWorkingHours(startedAt, hours);
}

function fmsVerificationLeadTimeByStep(events, fallback = null) {
  const starts = (Array.isArray(events) ? events : [])
    .filter((event) => event?.action === 'start_verification')
    .sort((a, b) => new Date(a.at || 0) - new Date(b.at || 0));
  const hoursAt = (index) => {
    const value = Number(starts[index]?.allowed_hours);
    return Number.isFinite(value) && value > 0 ? value : null;
  };
  const fallbackHours = Number(fallback);
  return {
    verification_1: hoursAt(0) ?? (Number.isFinite(fallbackHours) && fallbackHours > 0 ? fallbackHours : null),
    verification_2: hoursAt(1),
  };
}

module.exports = { fmsVerificationDueAt, fmsVerificationLeadTimeByStep };
