function addDaysISO(iso, amount) {
  const [year, month, day] = iso.split('-').map(Number);
  return new Date(Date.UTC(year, month - 1, day + amount)).toISOString().slice(0, 10);
}

function intersectDateRange(from, to, cutFrom, cutTo) {
  const overlapFrom = from > cutFrom ? from : cutFrom;
  const overlapTo = to < cutTo ? to : cutTo;
  return overlapFrom <= overlapTo ? { from: overlapFrom, to: overlapTo } : null;
}

function subtractDateRange(from, to, cutFrom, cutTo) {
  const overlap = intersectDateRange(from, to, cutFrom, cutTo);
  if (!overlap) return [{ from, to }];

  const remaining = [];
  if (from < overlap.from) remaining.push({ from, to: addDaysISO(overlap.from, -1) });
  if (overlap.to < to) remaining.push({ from: addDaysISO(overlap.to, 1), to });
  return remaining;
}

module.exports = { addDaysISO, intersectDateRange, subtractDateRange };
