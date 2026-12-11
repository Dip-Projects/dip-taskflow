const test = require('node:test');
const assert = require('node:assert/strict');

function isSiteDeptUser(user) {
  return String(user.department || '').trim().toLowerCase() === 'site engineer';
}

test('site portal team scope includes only Site Engineer department users', () => {
  const users = [
    { id: '1', full_name: 'Site Engineer', department: 'Site Engineer', reporting_head_id: 'head' },
    { id: '2', full_name: 'Jr Site Engineer', department: 'Site Engineer', reporting_head_id: 'head' },
    { id: '3', full_name: 'Office Employee', department: 'Engineering', reporting_head_id: 'head' },
    { id: '4', full_name: 'MIS Employee', department: 'MIS', reporting_head_id: 'head' },
  ];

  const team = users.filter((user) =>
    isSiteDeptUser(user) && String(user.reporting_head_id || '') === 'head'
  );

  assert.deepEqual(team.map((user) => user.full_name), ['Site Engineer', 'Jr Site Engineer']);
});
