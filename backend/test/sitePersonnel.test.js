const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeSitePersonIds } = require('../lib/sitePersonnel');

const firstId = '123e4567-e89b-12d3-a456-426614174000';
const secondId = '123e4567-e89b-12d3-a456-426614174001';

test('site personnel accepts and deduplicates multiple people', () => {
  assert.deepEqual(
    normalizeSitePersonIds([firstId, secondId, firstId], null, 'site engineers'),
    { ids: [firstId, secondId] }
  );
});

test('site personnel keeps the legacy single-person value', () => {
  assert.deepEqual(
    normalizeSitePersonIds(undefined, firstId, 'site engineers'),
    { ids: [firstId] }
  );
});

test('site personnel rejects empty and invalid selections', () => {
  assert.equal(normalizeSitePersonIds([], null, 'site engineer').error, 'Select at least one site engineer.');
  assert.equal(normalizeSitePersonIds(['not-a-uuid'], null, 'site engineer').error, 'Select valid people for site engineer.');
});
