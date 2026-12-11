const test = require('node:test');
const assert = require('node:assert/strict');
const {
  collapseAssignedSiteProjects,
  getSiteScopeProjects,
  siteNamesMatch,
  topLevelSiteProjects,
} = require('../lib/siteHierarchy');

const main = { id: 'main', name: 'Cosmic PV Power Ltd 1 GW Plant MP', parent_site_id: null };
const gopal = { id: 'gopal', name: 'MP Cosmic (Gopal Builders)', parent_site_id: 'main' };
const diamond = { id: 'diamond', name: 'MP Cosmic (Diamond Developers)', parent_site_id: 'main' };
const other = {
  id: 'a22fe83d-3b3b-4699-aa15-7f0ba2e0292c',
  name: 'Cosmic Solar Factory Tadkeshwar',
  parent_site_id: null,
};
const projects = [main, gopal, diamond, other];

test('main site scope includes direct sub-sites', () => {
  assert.deepEqual(getSiteScopeProjects(projects, main), [main, gopal, diamond]);
  assert.equal(getSiteScopeProjects(projects, main).some((project) => project.id === other.id), false);
});

test('sub-site scope stays separate', () => {
  assert.deepEqual(getSiteScopeProjects(projects, gopal), [gopal]);
});

test('client assignments collapse children only when their parent is assigned', () => {
  assert.deepEqual(collapseAssignedSiteProjects([main, gopal, diamond]), [main]);
  assert.deepEqual(collapseAssignedSiteProjects([gopal]), [gopal]);
});

test('task-project options contain only top-level sites', () => {
  assert.deepEqual(topLevelSiteProjects(projects), [main, other]);
});

test('site matching normalizes punctuation but never matches partial names', () => {
  assert.equal(siteNamesMatch('MP Cosmic (Gopal Builders)', 'mp cosmic gopal builders'), true);
  assert.equal(siteNamesMatch('MP Cosmic (Gopal Builders)', 'MP Cosmic (Diamond Developers)'), false);
  assert.equal(siteNamesMatch('Cosmic Solar Factory Tadkeshwar', main.name), false);
  assert.equal(siteNamesMatch('Cosmic PV Power Project', 'cosmic pv power'), true);
});
