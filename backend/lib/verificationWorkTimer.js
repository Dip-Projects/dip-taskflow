const { addWorkingHours } = require('./workingHours');

function restartEmployeeTimerAfterVerification(returnedAt, remainingWorkHours, addedWorkHours = 0) {
  const start = new Date(returnedAt);
  const remaining = Number(remainingWorkHours);
  const added = Number(addedWorkHours);
  if (Number.isNaN(start.getTime()) || !Number.isFinite(remaining) || !Number.isFinite(added)) {
    throw new TypeError('Invalid verification timer input');
  }

  const hours = Math.round((Math.max(0, remaining) + Math.max(0, added)) * 100) / 100;
  const dueAt = hours > 0 ? addWorkingHours(start, hours) : start;
  return { hours, dueAt: dueAt.toISOString() };
}

function restartEmployeeTimerAfterUpdation(returnedAt, addedWorkHours) {
  return restartEmployeeTimerAfterCorrection(returnedAt, addedWorkHours);
}

function restartEmployeeTimerAfterCorrection(returnedAt, addedWorkHours) {
  return restartEmployeeTimerAfterVerification(returnedAt, 0, addedWorkHours);
}

module.exports = {
  restartEmployeeTimerAfterVerification,
  restartEmployeeTimerAfterUpdation,
  restartEmployeeTimerAfterCorrection,
};
