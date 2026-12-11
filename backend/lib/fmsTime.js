function roundHoursToMinute(hours) {
  return Math.round(Number(hours) * 60) / 60;
}

module.exports = { roundHoursToMinute };
