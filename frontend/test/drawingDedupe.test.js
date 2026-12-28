import test from 'node:test';
import assert from 'node:assert/strict';
import { dedupeDrawings } from '../src/pages/taskflow/drawingDedupe.js';

const attachments = (drawing) => drawing.file_urls.map((url) => ({ url }));

test('deduplicates identical drawings even when file order or URL query differs', () => {
  const rows = [
    {
      id: 'one',
      project: { id: 'site-1', name: 'Site One' },
      drawing_date: '2026-03-20',
      category: 'Architectural',
      sub_cat_1: 'Road Section',
      revision: 'R0',
      file_urls: [
        'https://files.example/drawings/1796469023489_007_WATER_SUPPLY_LAYOUT_PLAN.dwg?token=old',
        'https://files.example/drawings/1796469024704_010_STREET_LIGHT_LAYOUT_PLAN.dwg',
      ],
    },
    {
      id: 'duplicate',
      project: { id: 'site-1', name: 'Site One' },
      drawing_date: '2026-03-20',
      category: 'Architectural',
      sub_cat_1: 'Road Section',
      revision: 'R0',
      file_urls: [
        'https://files.example/drawings/1796469000657_010_STREET_LIGHT_LAYOUT_PLAN.dwg',
        'https://files.example/drawings/1796468999434_007_WATER_SUPPLY_LAYOUT_PLAN.dwg?token=new',
      ],
    },
  ];

  assert.deepEqual(dedupeDrawings(rows, attachments).map((drawing) => drawing.id), ['one']);
});

test('preserves drawings with different files, revisions, or no file attachments', () => {
  const rows = [
    { id: 'one', drawing_date: '2026-03-20', revision: 'R0', file_urls: ['https://files.example/a.pdf'] },
    { id: 'two', drawing_date: '2026-03-20', revision: 'R0', file_urls: ['https://files.example/b.pdf'] },
    { id: 'three', drawing_date: '2026-03-20', revision: 'R1', file_urls: ['https://files.example/a.pdf'] },
    { id: 'empty-one', drawing_date: '2026-03-20', revision: 'R0', file_urls: [] },
    { id: 'empty-two', drawing_date: '2026-03-20', revision: 'R0', file_urls: [] },
  ];

  assert.deepEqual(
    dedupeDrawings(rows, attachments).map((drawing) => drawing.id),
    ['one', 'two', 'three', 'empty-one', 'empty-two'],
  );
});
