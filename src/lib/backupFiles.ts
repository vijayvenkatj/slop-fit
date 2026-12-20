import { Directory, File, Paths } from 'expo-file-system';
import {
  AUTO_BACKUP_KEEP,
  autoBackupFilename,
  backupCounts,
  backupDataSignature,
  describeBackupFolder,
  isAutoBackupFilename,
  isSameDay,
  pickAutoBackupsToPrune,
  type BackupCounts,
} from './autoBackup';
import { buildBackup, parseBackup, type BackupData } from './backup';
import { exportBackupInput, getSetting, setSetting } from '@/db/repo';

export const AUTO_BACKUP_ENABLED_KEY = 'autoBackup';
export const AUTO_BACKUP_FOLDER_KEY = 'autoBackupFolderUri';
export const AUTO_BACKUP_DIR_NAME = 'auto-backups';

export interface AutoBackupMeta {
  fileName: string;
  exportedAt: string;
  size: number;
  counts: BackupCounts;
}

export interface StoredAutoBackup {
  meta: AutoBackupMeta;
  data: BackupData;
}

export interface ExternalBackupWrite {
  status: 'off' | 'written' | 'skipped' | 'failed';
  error?: string;
}

export interface AutoBackupResult {
  wrote: boolean;
  reason: 'off' | 'unchanged' | 'written';
  latest: AutoBackupMeta | null;
  external: ExternalBackupWrite;
  error?: string;
}

export interface AutoBackupOverview {
  enabled: boolean;
  count: number;
  latest: AutoBackupMeta | null;
  folderUri: string;
  folderLabel: string;
  folderConnected: boolean;
}

type Listener = () => void;
const listeners = new Set<Listener>();

/** Screens subscribe to refresh status after an automatic snapshot lands. */
export function onAutoBackupChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function notifyAutoBackupChanged(): void {
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // A stale screen listener must never break a backup.
    }
  }
}

function localDir(): Directory {
  const dir = new Directory(Paths.document, AUTO_BACKUP_DIR_NAME);
  if (!dir.exists) {
    dir.create({ intermediates: true, idempotent: true });
  }
  return dir;
}

function isFileEntry(entry: Directory | File): entry is File {
  return !(entry instanceof Directory) && typeof (entry as File).text === 'function';
}

function listAutoFiles(dir: Directory): File[] {
  if (!dir.exists) return [];
  try {
    return dir
      .list()
      .filter(isFileEntry)
      .filter((entry) => isAutoBackupFilename(entry.name))
      .sort((a, b) => b.name.localeCompare(a.name));
  } catch {
    return [];
  }
}

function metaFromStored(file: File, text: string, data: BackupData): AutoBackupMeta {
  return {
    fileName: file.name,
    exportedAt: data.exportedAt,
    size: file.size || text.length,
    counts: backupCounts(data),
  };
}

async function readLatestLocal(): Promise<StoredAutoBackup | null> {
  const dir = localDir();
  for (const file of listAutoFiles(dir)) {
    try {
      const text = await file.text();
      const parsed = parseBackup(text);
      if (!parsed.ok) continue;
      return { meta: metaFromStored(file, text, parsed.data), data: parsed.data };
    } catch {
      // Try the next snapshot if one file is unreadable.
    }
  }
  return null;
}

export async function isAutoBackupEnabled(): Promise<boolean> {
  return (await getSetting(AUTO_BACKUP_ENABLED_KEY, 'on')) !== 'off';
}

export async function setAutoBackupEnabled(enabled: boolean): Promise<void> {
  await setSetting(AUTO_BACKUP_ENABLED_KEY, enabled ? 'on' : 'off');
}

export async function getAutoBackupFolderUri(): Promise<string> {
  return (await getSetting(AUTO_BACKUP_FOLDER_KEY, '')) ?? '';
}

export async function setAutoBackupFolderUri(uri: string): Promise<void> {
  await setSetting(AUTO_BACKUP_FOLDER_KEY, uri);
}

/** Newest-first list of valid snapshots stored in the app's documents folder. */
export async function listAutoBackups(): Promise<AutoBackupMeta[]> {
  const dir = localDir();
  const metas: AutoBackupMeta[] = [];
  for (const file of listAutoFiles(dir)) {
    try {
      const text = await file.text();
      const parsed = parseBackup(text);
      if (!parsed.ok) continue;
      metas.push(metaFromStored(file, text, parsed.data));
    } catch {
      // Ignore an unreadable snapshot in the list.
    }
  }
  return metas.sort((a, b) => b.exportedAt.localeCompare(a.exportedAt) || b.fileName.localeCompare(a.fileName));
}

export async function readAutoBackup(fileName: string): Promise<StoredAutoBackup | null> {
  if (!isAutoBackupFilename(fileName)) return null;
  const dir = localDir();
  const file = new File(dir, fileName);
  if (!file.exists) return null;
  try {
    const text = await file.text();
    const parsed = parseBackup(text);
    if (!parsed.ok) return null;
    return { meta: metaFromStored(file, text, parsed.data), data: parsed.data };
  } catch {
    return null;
  }
}

export async function getAutoBackupOverview(): Promise<AutoBackupOverview> {
  const [enabled, folderUri, latest] = await Promise.all([
    isAutoBackupEnabled(),
    getAutoBackupFolderUri(),
    readLatestLocal(),
  ]);
  let folderConnected = false;
  if (folderUri) {
    try {
      folderConnected = new Directory(folderUri).exists;
    } catch {
      folderConnected = false;
    }
  }
  return {
    enabled,
    count: listAutoFiles(localDir()).length,
    latest: latest?.meta ?? null,
    folderUri,
    folderLabel: describeBackupFolder(folderUri),
    folderConnected,
  };
}

export async function pickAutoBackupFolder(): Promise<string | null> {
  try {
    const dir = await Directory.pickDirectoryAsync();
    return dir.uri;
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (/cancel/i.test(message)) return null;
    throw error;
  }
}

function pruneFolder(dir: Directory): void {
  const files = listAutoFiles(dir);
  const names = files.map((f) => f.name);
  const prune = new Set(pickAutoBackupsToPrune(names, AUTO_BACKUP_KEEP));
  if (prune.size === 0) return;
  for (const file of files) {
    if (!prune.has(file.name)) continue;
    try {
      file.delete();
    } catch {
      // Pruning is best-effort; keep the backup itself.
    }
  }
}

async function writeExternalSnapshot(
  folderUri: string,
  fileName: string,
  json: string,
): Promise<ExternalBackupWrite> {
  if (!folderUri) return { status: 'off' };
  try {
    const dir = new Directory(folderUri);
    if (!dir.exists) throw new Error('Backup folder is not available');
    const file = dir.createFile(fileName, 'application/json');
    await file.write(json);
    pruneFolder(dir);
    return { status: 'written' };
  } catch (error) {
    return {
      status: 'failed',
      error: error instanceof Error ? error.message : 'Could not write to the backup folder',
    };
  }
}

let queue: Promise<unknown> = Promise.resolve();

function enqueue<T>(task: () => Promise<T>): Promise<T> {
  const run = queue.then(task, task);
  queue = run.catch(() => {});
  return run;
}

async function runAutoBackupInner({
  force = false,
  now = new Date(),
}: {
  force?: boolean;
  now?: Date;
} = {}): Promise<AutoBackupResult> {
  const enabled = await isAutoBackupEnabled();
  if (!force && !enabled) {
    return { wrote: false, reason: 'off', latest: null, external: { status: 'off' } };
  }

  const dir = localDir();
  const folderUri = await getAutoBackupFolderUri();
  const latest = await readLatestLocal();
  const input = await exportBackupInput();
  const data = buildBackup(input, now);
  const signature = backupDataSignature(data);

  if (!force && latest && latest.meta.exportedAt && isSameDay(latest.meta.exportedAt, now)) {
    if (backupDataSignature(latest.data) === signature) {
      return {
        wrote: false,
        reason: 'unchanged',
        latest: latest.meta,
        external: { status: folderUri ? 'skipped' : 'off' },
      };
    }
  }

  let stamp = new Date(now.getTime());
  let fileName = autoBackupFilename(stamp);
  while (new File(dir, fileName).exists) {
    stamp = new Date(stamp.getTime() + 1);
    fileName = autoBackupFilename(stamp);
  }
  const snapshotData: BackupData = stamp.getTime() === now.getTime() ? data : { ...data, exportedAt: stamp.toISOString() };
  const json = JSON.stringify(snapshotData, null, 2);
  const file = new File(dir, fileName);
  file.create({ overwrite: true, intermediates: true });
  await file.write(json);

  const counts = backupCounts(snapshotData);
  const meta: AutoBackupMeta = {
    fileName,
    exportedAt: snapshotData.exportedAt,
    size: file.size || json.length,
    counts,
  };
  pruneFolder(dir);
  const external = await writeExternalSnapshot(folderUri, fileName, json);
  notifyAutoBackupChanged();
  return { wrote: true, reason: 'written', latest: meta, external };
}

/** Serialized so watcher, background flush and manual saves never race. */
export function runAutoBackup(options: { force?: boolean; now?: Date } = {}): Promise<AutoBackupResult> {
  return enqueue(() => runAutoBackupInner(options));
}

/** Removes automatic snapshots from the local folder and, if possible, the connected folder. */
export async function clearAutoBackupFiles(folderUri?: string): Promise<void> {
  const dir = localDir();
  for (const file of listAutoFiles(dir)) {
    try {
      file.delete();
    } catch {
      // best effort
    }
  }
  if (folderUri) {
    try {
      const ext = new Directory(folderUri);
      if (ext.exists) {
        for (const file of listAutoFiles(ext)) {
          try {
            file.delete();
          } catch {
            // best effort
          }
        }
      }
    } catch {
      // folder may have been disconnected
    }
  }
  notifyAutoBackupChanged();
}
