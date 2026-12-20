import {
  AUTO_BACKUP_KEEP,
  autoBackupFilename,
  backupCounts,
  backupDataSignature,
  describeBackupFolder,
  formatBackupTime,
  formatBytes,
  isAutoBackupFilename,
  isSameDay,
  pickAutoBackupsToPrune,
} from '../autoBackup';
import { buildBackup, type BackupInput } from '../backup';

const INPUT: BackupInput = {
  foods: [],
  recipes: [],
  recipeItems: [],
  foodLog: [],
  weights: [{ date: '2026-12-20', kg: 77 }],
  measurements: [],
  targets: null,
  settings: [],
};

describe('automatic backup helpers', () => {
  it('names snapshots sortably and only treats our pattern as automatic', () => {
    const d = new Date(2026, 11, 20, 8, 5, 9, 42);
    expect(autoBackupFilename(d)).toBe('fitness-health-auto-2026-12-20_08-05-09-042.json');
    expect(isAutoBackupFilename(autoBackupFilename(d))).toBe(true);
    expect(isAutoBackupFilename('fitness-health-backup-2026-12-20.json')).toBe(false);
    expect(isAutoBackupFilename('my-notes.json')).toBe(false);
    expect(isAutoBackupFilename('../fitness-health-auto-2026-12-20_08-05-09-042.json')).toBe(false);
  });

  it('prunes only old automatic snapshots and keeps the newest N', () => {
    const names = Array.from({ length: AUTO_BACKUP_KEEP + 3 }, (_, i) =>
      `fitness-health-auto-2026-12-${String(20 - i).padStart(2, '0')}_08-00-00-000.json`,
    );
    names.push('user-file.json', 'fitness-health-backup-2026-12-19.json');
    const prune = pickAutoBackupsToPrune(names);
    expect(prune).toHaveLength(3);
    expect(prune).toContain('fitness-health-auto-2026-12-08_08-00-00-000.json');
    expect(prune).toContain('fitness-health-auto-2026-12-07_08-00-00-000.json');
    expect(prune).toContain('fitness-health-auto-2026-12-06_08-00-00-000.json');
    expect(prune).not.toContain('user-info.json');
    expect(pickAutoBackupsToPrune(names.slice(0, 3))).toEqual([]);
  });

  it('formats snapshot times in 24-hour time with today and yesterday names', () => {
    const now = new Date(2026, 11, 20, 9, 0, 0);
    expect(formatBackupTime(new Date(2026, 11, 20, 8, 52, 7).toISOString(), now)).toBe('Today, 08:52:07');
    expect(formatBackupTime(new Date(2026, 11, 19, 20, 14, 0).toISOString(), now)).toBe('Yesterday, 20:14:00');
    expect(formatBackupTime(new Date(2026, 11, 17, 7, 3, 0).toISOString(), now)).toBe('17 Dec, 07:03:00');
    expect(formatBackupTime('not a date', now)).toBe('Unknown time');
    expect(isSameDay(new Date(2026, 11, 20, 0, 1, 0).toISOString(), now)).toBe(true);
    expect(isSameDay(new Date(2026, 11, 19, 23, 59, 0).toISOString(), now)).toBe(false);
  });

  it('describes SAF folders and cloud content URIs readably', () => {
    expect(describeBackupFolder('')).toBe('On this phone only');
    expect(
      describeBackupFolder(
        'content://com.android.externalstorage.documents/tree/primary%3ADownload%2FFitnessHealth',
      ),
    ).toBe('Download / FitnessHealth');
    expect(
      describeBackupFolder('content://com.android.externalstorage.documents/tree/primary%3ADocuments'),
    ).toBe('Documents');
    expect(describeBackupFolder('content://com.google.android.apps.docs.storage/document/acc%3D1%3Bdoc%3Dabc123')).toBe(
      'Selected folder',
    );
  });

  it('counts backup data, fingerprints content without time, and formats sizes', () => {
    const data = buildBackup(INPUT, new Date('2026-12-20T08:52:00.000Z'));
    expect(backupCounts(data)).toEqual({ foods: 0, recipes: 0, logs: 0, weights: 1, measurements: 0 });
    const later = buildBackup(INPUT, new Date('2026-12-21T09:00:00.000Z'));
    expect(backupDataSignature(data)).toBe(backupDataSignature(later));
    expect(backupDataSignature(data)).not.toBe(
      backupDataSignature(buildBackup({ ...INPUT, weights: [] }, new Date('2026-12-20T08:52:00.000Z'))),
    );
    expect(formatBytes(512)).toBe('512 B');
    expect(formatBytes(1536)).toBe('1.5 KB');
    expect(formatBytes(1024 * 1024 * 2.3)).toBe('2.3 MB');
  });
});
