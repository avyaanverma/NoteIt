import { db, isDatabaseInitialized, type Folder, type Note, type Tag } from './database';

export type Preview = Pick<Note, 'id' | 'title' | 'plain_text' | 'pinned' | 'modified_at' | 'folder_id'>;
export type Sort = 'modified' | 'created' | 'title';
const orders = {
  modified: 'n.modified_at DESC',
  created: 'n.created_at DESC',
  title: 'n.title COLLATE NOCASE',
};
const fields = 'n.id,n.title,n.pinned,n.folder_id,n.modified_at';
const columns = fields + ',substr(n.plain_text,1,240) AS plain_text';

export async function previews(folder: string, tag: string | undefined, query: string, sort: Sort) {
  if (!isDatabaseInitialized()) throw new Error('Database unavailable');
  const args: string[] = [];
  const clauses = ['n.deleted_at IS NULL'];
  if (folder !== 'all') {
    clauses.push('n.folder_id=?');
    args.push(folder);
  }
  if (tag) {
    clauses.push('EXISTS (SELECT 1 FROM note_tags WHERE note_id=n.id AND tag_id=?)');
    args.push(tag);
  }
  const term = query.trim();
  if (term) {
    const pattern = '%' + term.replace(/[\\%_]/g, '\\$&') + '%';
    clauses.push(`(n.title LIKE ? ESCAPE '\\' OR n.plain_text LIKE ? ESCAPE '\\'
      OR EXISTS (SELECT 1 FROM folders WHERE id=n.folder_id AND name LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM note_tags JOIN tags ON tags.id=tag_id WHERE note_id=n.id AND name LIKE ? ESCAPE '\\')
      OR EXISTS (SELECT 1 FROM attachments WHERE note_id=n.id AND name LIKE ? ESCAPE '\\'))`);
    args.push(pattern, pattern, pattern, pattern, pattern);
  }
  const order = Object.hasOwn(orders, sort) ? orders[sort] : orders.modified;
  const projection = term
    ? fields + ',substr(n.plain_text,max(1,instr(lower(n.plain_text),lower(?))-48),240) AS plain_text'
    : columns;
  if (term) args.unshift(term);
  return db.getAllAsync<Preview>(
    `SELECT ${projection} FROM notes n WHERE ${clauses.join(' AND ')}
    ORDER BY n.pinned DESC,${order},n.id`,
    ...args,
  );
}

export function deletedPreviews() {
  return db.getAllSync<Preview>(
    `SELECT ${columns} FROM notes n WHERE deleted_at IS NOT NULL ORDER BY deleted_at DESC`,
  );
}

export function folderCounts() {
  const folders = db.getAllSync<
    Folder & { count: number }
  >(`SELECT f.*,count(n.id) AS count FROM folders f
    LEFT JOIN notes n ON n.folder_id=f.id AND n.deleted_at IS NULL GROUP BY f.id ORDER BY f.name COLLATE NOCASE`);
  const totals = db.getFirstSync<{
    active: number;
    deleted: number;
  }>(`SELECT count(*)-count(deleted_at) AS active,
    count(deleted_at) AS deleted FROM notes`)!;
  return { folders, ...totals };
}

export function tagCounts() {
  return db.getAllSync<Tag & { count: number }>(`SELECT t.*,count(n.id) AS count FROM tags t
    LEFT JOIN note_tags nt ON nt.tag_id=t.id LEFT JOIN notes n ON n.id=nt.note_id AND n.deleted_at IS NULL
    GROUP BY t.id ORDER BY t.name COLLATE NOCASE`);
}
