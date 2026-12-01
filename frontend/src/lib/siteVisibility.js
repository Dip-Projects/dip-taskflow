import { api } from './api';

export function normalizeSiteName(value) {
  return String(value || '').trim().toLowerCase();
}

export async function fetchActiveSiteNames() {
  const rows = await api('/sites');
  const names = new Map();
  (Array.isArray(rows) ? rows : []).forEach((site) => {
    if (site?.is_active === false) return;
    const name = String(site?.name || '').trim();
    const key = normalizeSiteName(name);
    if (key && !names.has(key)) names.set(key, name);
  });
  return [...names.values()].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
}

export function filterActiveSiteNames(candidates, activeNames) {
  const activeByKey = new Map(
    (activeNames || [])
      .map((name) => [normalizeSiteName(name), String(name || '').trim()])
      .filter(([key, name]) => key && name)
  );
  const seen = new Set();
  return (Array.isArray(candidates) ? candidates : [])
    .map((name) => activeByKey.get(normalizeSiteName(name)))
    .filter((name) => {
      const key = normalizeSiteName(name);
      if (!key || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

export function isActiveSiteName(candidate, activeNames) {
  const key = normalizeSiteName(candidate);
  return !!key && (activeNames || []).some((name) => normalizeSiteName(name) === key);
}
