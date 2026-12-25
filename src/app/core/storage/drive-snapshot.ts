export type DriveScopeMode = 'appdata' | 'file';

export type DriveSyncStatus =
  | 'unconfigured'
  | 'local-only'
  | 'disconnected'
  | 'connecting'
  | 'syncing'
  | 'synced'
  | 'error';

export interface DriveSyncConfig {
  clientId: string;
  scopeMode: DriveScopeMode;
  fileName: string;
  promptDismissed: boolean;
  lastSyncedAt: string | null;
  localUpdatedAt: string | null;
  fileId: string | null;
}

export interface DriveAppSnapshot {
  schemaVersion: 1;
  updatedAt: string;
  data: Record<string, string>;
}

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

export const DRIVE_CONFIG_STORAGE_KEY = 'hybrid-athlete.google-drive-config.v1';

/**
 * Every domain state key persisted by the app and synced to Google Drive.
 * Deliberately excludes DRIVE_CONFIG_STORAGE_KEY so device credentials stay local.
 */
export const SYNCED_STORAGE_KEYS: readonly string[] = [
  'hybrid-athlete.atp.v1',
  'hybrid-athlete.equipment-settings.v1',
  'hybrid-athlete.exercises.v1',
  'hybrid-athlete.settings.v2',
  'hybrid-athlete.strength-program.v4',
  'hybrid-athlete.strength-1rms.v1',
  'hybrid-athlete.tracker-sessions.v1',
  'hybrid-athlete.accessory-progression.v1',
  'hybrid-athlete.weekly-plan.selected-week.v1',
  'hybrid-athlete.tracker-cursor.v1',
  'hybrid-athlete.strength-cursor.v1',
  'hybrid-athlete.garmin-activities.v1',
];

export function createDefaultDriveConfig(): DriveSyncConfig {
  return {
    clientId: '',
    scopeMode: 'appdata',
    fileName: 'hybrid-athlete-state.json',
    promptDismissed: false,
    lastSyncedAt: null,
    localUpdatedAt: null,
    fileId: null,
  };
}

export function getGoogleDriveScope(mode: DriveScopeMode): string {
  return mode === 'appdata'
    ? 'https://www.googleapis.com/auth/drive.appdata'
    : 'https://www.googleapis.com/auth/drive.file';
}

export function captureLocalSnapshot(
  storage: StorageLike,
  updatedAt: string = new Date().toISOString(),
): DriveAppSnapshot {
  const data: Record<string, string> = {};
  for (const key of SYNCED_STORAGE_KEYS) {
    const val = storage.getItem(key);
    if (val !== null) {
      data[key] = val;
    }
  }
  return {
    schemaVersion: 1,
    updatedAt,
    data,
  };
}

export function parseDriveSnapshot(raw: string): DriveAppSnapshot | null {
  try {
    const parsed = JSON.parse(raw) as Partial<DriveAppSnapshot>;
    if (!parsed || typeof parsed !== 'object' || !parsed.data || typeof parsed.data !== 'object') {
      return null;
    }
    const cleanData: Record<string, string> = {};
    for (const key of SYNCED_STORAGE_KEYS) {
      const val = (parsed.data as Record<string, unknown>)[key];
      if (typeof val === 'string') {
        cleanData[key] = val;
      }
    }
    return {
      schemaVersion: 1,
      updatedAt:
        typeof parsed.updatedAt === 'string' && !Number.isNaN(Date.parse(parsed.updatedAt))
          ? parsed.updatedAt
          : new Date(0).toISOString(),
      data: cleanData,
    };
  } catch {
    return null;
  }
}

export function applySnapshotToStorage(snapshot: DriveAppSnapshot, storage: StorageLike): void {
  for (const key of SYNCED_STORAGE_KEYS) {
    if (key in snapshot.data) {
      storage.setItem(key, snapshot.data[key]);
    } else {
      storage.removeItem(key);
    }
  }
}

export function computeSnapshotSignature(snapshot: DriveAppSnapshot): string {
  const ordered: Record<string, string> = {};
  for (const key of [...SYNCED_STORAGE_KEYS].sort()) {
    if (key in snapshot.data) {
      ordered[key] = snapshot.data[key];
    }
  }
  return JSON.stringify(ordered);
}

export type SyncDirection = 'pull' | 'push' | 'noop';

/**
 * Decides whether initial sync should pull from Drive, push local state to Drive, or do nothing:
 * - No remote snapshot -> push local state to create the Drive file
 * - Identical data payload -> noop
 * - Local has never been modified since install (localUpdatedAt is null) -> pull remote
 * - Remote timestamp is newer than localUpdatedAt -> pull remote
 * - Otherwise -> push local
 */
export function decideSyncDirection(
  localSnapshot: DriveAppSnapshot,
  localUpdatedAt: string | null,
  remoteSnapshot: DriveAppSnapshot | null,
): SyncDirection {
  if (!remoteSnapshot) {
    return 'push';
  }
  if (computeSnapshotSignature(localSnapshot) === computeSnapshotSignature(remoteSnapshot)) {
    return 'noop';
  }
  if (!localUpdatedAt) {
    return 'pull';
  }
  const localMs = Date.parse(localUpdatedAt);
  const remoteMs = Date.parse(remoteSnapshot.updatedAt);
  if (Number.isFinite(remoteMs) && (!Number.isFinite(localMs) || remoteMs > localMs)) {
    return 'pull';
  }
  return 'push';
}

export function buildMultipartDriveUpload(
  metadata: Record<string, unknown>,
  contentJson: string,
  boundary = 'hybrid_athlete_boundary_v1',
): { contentType: string; body: string } {
  const body =
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${JSON.stringify(metadata)}\r\n` +
    `--${boundary}\r\n` +
    `Content-Type: application/json; charset=UTF-8\r\n\r\n` +
    `${contentJson}\r\n` +
    `--${boundary}--`;

  return {
    contentType: `multipart/related; boundary=${boundary}`,
    body,
  };
}
