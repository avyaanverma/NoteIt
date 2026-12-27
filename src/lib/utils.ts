export function htmlToPlainText(html: string) {
  return html
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/\s+/g, ' ')
    .trim();
}
export function isSafeFolderNesting(
  folders: { id: string; parent_id: string | null }[],
  folderId: string,
  parentId: string | null,
) {
  if (!parentId) return true;
  if (folderId === parentId) return false;
  let current: string | null = parentId;
  const seen = new Set<string>();
  while (current) {
    if (seen.has(current)) return false;
    seen.add(current);
    if (current === folderId) return false;
    const f = folders.find((x) => x.id === current);
    if (!f) return false;
    current = f.parent_id;
  }
  return true;
}
export function validateBackupShape(value: unknown) {
  if (!value || typeof value !== 'object') return false;
  const v = value as {
    manifest?: { format?: string; version?: number };
    folders?: unknown;
    notes?: unknown;
    tags?: unknown;
  };
  return (
    v.manifest?.format === 'noteit-backup' &&
    [1, 2].includes(v.manifest.version ?? 0) &&
    Array.isArray(v.folders) &&
    Array.isArray(v.notes) &&
    Array.isArray(v.tags) &&
    v.notes.length <= 100000
  );
}
