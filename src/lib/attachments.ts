import { Directory, File, Paths } from 'expo-file-system';
import * as Sharing from 'expo-sharing';
import { addAttachment, db, id, type Attachment } from './database';

export const maxAttachment = 50 * 1024 * 1024;
export function validateFile(name: string, mime: string, size: number) {
  if (
    !name.trim() ||
    name.length > 180 ||
    /[\\/\x00-\x1f]/.test(name) ||
    /^\.{1,2}$/.test(name) ||
    !/^[\w.+-]+\/[\w.+-]+$/.test(mime) ||
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > maxAttachment
  )
    throw new Error('Choose a valid file up to 50 MB.');
}

function storage() {
  const directory = new Directory(Paths.document, 'attachments');
  if (!directory.exists) directory.create({ idempotent: true });
  return directory;
}

const staging = new Set<string>();
const managed = /^managed-[a-z0-9]+-[a-z0-9]+(?:\.[a-z0-9]+)?$/i;
export function finishStaging(file: File) {
  staging.delete(file.uri);
}
export function destination(name: string) {
  const extension = name.match(/\.[a-z0-9]{1,12}$/i)?.[0] ?? '';
  const file = new File(storage(), id('managed') + extension);
  if (file.exists || staging.has(file.uri)) throw new Error('File collision.');
  staging.add(file.uri);
  return file;
}

export function removeFile(uri: string) {
  const file = new File(uri);
  if (file.parentDirectory.uri !== storage().uri || !managed.test(file.name)) return;
  if (!db.getFirstSync('SELECT id FROM attachments WHERE uri=?', uri) && file.exists) file.delete();
}

export function collectOrphans() {
  const referenced = new Set(
    db.getAllSync<{ uri: string }>('SELECT DISTINCT uri FROM attachments').map((row) => row.uri),
  );
  for (const file of storage().list()) {
    if (
      file instanceof File &&
      managed.test(file.name) &&
      !staging.has(file.uri) &&
      !referenced.has(file.uri)
    )
      file.delete();
  }
}

export async function storeAttachment(
  noteId: string,
  asset: { name: string; uri: string; mimeType?: string | null; size?: number | null },
) {
  const source = new File(asset.uri);
  const mime = asset.mimeType || 'application/octet-stream';
  const size = source.size;
  validateFile(asset.name, mime, size);
  if (asset.size && asset.size !== size) throw new Error('The selected file size changed.');
  const target = destination(asset.name);

  try {
    await source.copy(target);
    const digest = await target.digest('MD5');
    if (target.size !== size || !digest || digest !== (await source.digest('MD5')))
      throw new Error('Incomplete file copy.');
    addAttachment(noteId, asset.name, target.uri, mime, size, digest);
  } catch (error) {
    if (target.exists) target.delete();
    throw error;
  } finally {
    finishStaging(target);
  }
}

export async function shareAttachment(attachment: Attachment) {
  const file = new File(attachment.uri);
  if (
    !file.exists ||
    file.size !== attachment.size ||
    (attachment.digest && (await file.digest('MD5')) !== attachment.digest)
  )
    throw new Error('File unavailable or damaged.');
  if (!(await Sharing.isAvailableAsync())) throw new Error('Sharing unavailable.');
  await Sharing.shareAsync(file.uri, { mimeType: attachment.mime_type });
}
