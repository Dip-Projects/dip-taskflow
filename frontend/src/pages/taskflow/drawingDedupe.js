function normalizeValue(value) {
  return String(value || '').trim().replace(/\s+/g, ' ').toLowerCase();
}

function normalizeFileName(file) {
  const value = String(file?.name || file?.url || '').trim().split(/[?#]/, 1)[0];
  const name = value.split('/').pop() || '';
  return normalizeValue(name.replace(/^\d+_/, ''));
}

export function dedupeDrawings(rows, getAttachments) {
  const seen = new Set();
  return (Array.isArray(rows) ? rows : []).filter((drawing) => {
    const files = (getAttachments(drawing) || [])
      .map(normalizeFileName)
      .filter(Boolean)
      .sort();
    if (!files.length && drawing.id == null) return true;
    const key = files.length
      ? JSON.stringify([
          normalizeValue(drawing.project?.id || drawing.project_id || drawing.project?.name),
          normalizeValue(drawing.drawing_date),
          normalizeValue(drawing.category),
          normalizeValue(drawing.sub_cat_1),
          normalizeValue(drawing.sub_cat_2),
          normalizeValue(drawing.sub_cat_3),
          normalizeValue(drawing.remarks),
          normalizeValue(drawing.revision),
          files,
        ])
      : `id:${drawing.id}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
