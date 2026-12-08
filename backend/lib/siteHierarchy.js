function getSiteScopeProjects(projects, selectedProject) {
  if (!selectedProject) return [];
  if (selectedProject.parent_site_id) return [selectedProject];

  const selectedId = String(selectedProject.id);
  return [
    selectedProject,
    ...projects.filter((project) => String(project.parent_site_id || '') === selectedId),
  ];
}

function collapseAssignedSiteProjects(projects) {
  const assignedParentIds = new Set(
    projects.filter((project) => !project.parent_site_id).map((project) => String(project.id)),
  );
  return projects.filter((project) => (
    !project.parent_site_id || !assignedParentIds.has(String(project.parent_site_id))
  ));
}

function topLevelSiteProjects(projects) {
  return projects.filter((project) => !project.parent_site_id);
}

function normalizeSiteKey(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/\s+project\s*$/i, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function siteNamesMatch(a, b) {
  const first = normalizeSiteKey(a);
  return !!first && first === normalizeSiteKey(b);
}

module.exports = {
  collapseAssignedSiteProjects,
  getSiteScopeProjects,
  normalizeSiteKey,
  siteNamesMatch,
  topLevelSiteProjects,
};
