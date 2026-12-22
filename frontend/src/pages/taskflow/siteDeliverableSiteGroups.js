import { api } from '../../lib/api';

let activeSiteGroups = [];

function normalizeSiteName(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+project\s*$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export async function loadActiveDeliverableSiteGroups() {
  const rows = await api('/sites');
  const projects = (Array.isArray(rows) ? rows : []).filter(
    (project) => project?.id && project?.name && project.is_active !== false,
  );
  const activeIds = new Set(projects.map((project) => String(project.id)));
  const roots = projects.filter((project) =>
    !project.parent_site_id || !activeIds.has(String(project.parent_site_id))
  );

  activeSiteGroups = roots.map((root) => {
    const children = projects.filter(
      (project) => String(project.parent_site_id || '') === String(root.id),
    );
    const seen = new Set();
    const siteNames = [root, ...children]
      .map((project) => String(project.name || '').trim())
      .filter((name) => {
        const key = normalizeSiteName(name);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      });
    return { id: root.id, name: String(root.name).trim(), siteNames };
  }).sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));

  if (typeof window !== 'undefined') {
    window.__tfDeliverableSiteGroups = activeSiteGroups;
  }
  return activeSiteGroups;
}

export function deliverableSiteNames(selectedSite) {
  const key = normalizeSiteName(selectedSite);
  if (!key) return [];
  const group = activeSiteGroups.find(
    (siteGroup) => normalizeSiteName(siteGroup.name) === key,
  );
  const names = group?.siteNames || [String(selectedSite).trim()];
  const aliases = new Set();
  names.forEach((name) => {
    const trimmed = String(name).trim();
    if (!trimmed) return;
    aliases.add(trimmed);
    const withoutProject = trimmed.replace(/\s+project\s*$/i, '').trim();
    if (withoutProject !== trimmed) aliases.add(withoutProject);
    else aliases.add(`${trimmed} Project`);
  });
  return [...aliases];
}

export function filterDeliverableSiteQuery(query, column, selectedSite, additionalFilter = '') {
  const siteNames = deliverableSiteNames(selectedSite);
  if (!siteNames.length) return additionalFilter ? query.or(additionalFilter) : query;
  const filters = siteNames.map((name) => {
    const escaped = String(name)
      .replace(/\\/g, '\\\\')
      .replace(/"/g, '\\"')
      .replace(/([%_])/g, '\\$1');
    return `${column}.ilike."${escaped}"`;
  });
  const siteFilter = filters.join(',');
  return query.or(additionalFilter
    ? `and(or(${siteFilter}),or(${additionalFilter}))`
    : siteFilter);
}

export function matchesDeliverableSite(siteName, selectedSite) {
  if (!selectedSite) return true;
  const key = normalizeSiteName(siteName);
  return !!key && deliverableSiteNames(selectedSite)
    .some((name) => normalizeSiteName(name) === key);
}
