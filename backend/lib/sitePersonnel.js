const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function normalizeSitePersonIds(value, legacyValue, label) {
  const rawIds = value === undefined
    ? [legacyValue]
    : Array.isArray(value)
      ? value
      : [value];
  const ids = [...new Set(rawIds.map((id) => String(id || '').trim()).filter(Boolean))];
  if (!ids.length) return { ids: [], error: `Select at least one ${label}.` };
  if (ids.some((id) => !UUID_PATTERN.test(id))) {
    return { ids: [], error: `Select valid people for ${label}.` };
  }
  return { ids };
}

module.exports = { normalizeSitePersonIds };
