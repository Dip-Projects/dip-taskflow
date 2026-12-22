const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeClientSites } = require('../lib/createClientAccount');

test('normalizes independent contacts for multiple assigned sites', () => {
  const assignments = normalizeClientSites({
    sites: [
      { site_name: 'North Site', head_id: 'head-1', coordinator_id: 'coord-1', pc_id: 'pc-1' },
      { site_name: 'South Site', head_id: 'head-2', coordinator_id: 'coord-2', pc_id: 'pc-2' },
    ],
  });

  assert.deepEqual(assignments.map((site) => site.site_name), ['North Site', 'South Site']);
  assert.equal(assignments[1].head_id, 'head-2');
  assert.equal(assignments[1].coordinator_id, 'coord-2');
  assert.equal(assignments[1].pc_id, 'pc-2');
});

test('preserves the legacy single-site account creation payload', () => {
  assert.deepEqual(normalizeClientSites({
    site_name: 'One Site',
    head_id: 'head',
    coordinator_id: 'coordinator',
    pc_id: 'pc',
  }), [{
    site_name: 'One Site',
    head_id: 'head',
    coordinator_id: 'coordinator',
    pc_id: 'pc',
  }]);
});

test('allows an omitted co-ordinator while requiring the remaining assignments', () => {
  assert.deepEqual(normalizeClientSites({
    sites: [{ site_name: 'North Site', coordinator_id: 'head-1', pc_id: 'pc-1' }],
  }), [{
    site_name: 'North Site',
    head_id: undefined,
    coordinator_id: 'head-1',
    pc_id: 'pc-1',
  }]);
});

test('rejects duplicate or incomplete site assignments as bad input', () => {
  assert.throws(() => normalizeClientSites({
    sites: [
      { site_name: 'North Site', head_id: 'h1', coordinator_id: 'c1', pc_id: 'p1' },
      { site_name: 'north site', head_id: 'h2', coordinator_id: 'c2', pc_id: 'p2' },
    ],
  }), { statusCode: 400, message: 'Each site can only be assigned once to this client' });
  assert.throws(() => normalizeClientSites({
    sites: [{ site_name: 'North Site', head_id: 'h1', pc_id: 'p1' }],
  }), { statusCode: 400, message: 'Please select Head and PC for every site' });
  assert.throws(() => normalizeClientSites({ sites: [] }), {
    statusCode: 400,
    message: 'Please select the project / site',
  });
});
