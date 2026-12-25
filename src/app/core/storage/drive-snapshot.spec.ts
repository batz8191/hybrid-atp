import {
  DriveAppSnapshot,
  SYNCED_STORAGE_KEYS,
  StorageLike,
  applySnapshotToStorage,
  buildMultipartDriveUpload,
  captureLocalSnapshot,
  computeSnapshotSignature,
  decideSyncDirection,
  getGoogleDriveScope,
  parseDriveSnapshot,
} from './drive-snapshot';

class MemoryStorage implements StorageLike {
  private readonly map = new Map<string, string>();
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

describe('Google Drive Snapshot & Sync Logic', () => {
  it('captures only synced keys and applies snapshots cleanly', () => {
    const storage = new MemoryStorage();
    storage.setItem(SYNCED_STORAGE_KEYS[0], '{"test":1}');
    storage.setItem('unrelated-local-key', 'ignore-me');

    const snap = captureLocalSnapshot(storage, '2026-12-24T12:00:00.000Z');
    expect(snap.data[SYNCED_STORAGE_KEYS[0]]).toBe('{"test":1}');
    expect(snap.data['unrelated-local-key']).toBeUndefined();

    const target = new MemoryStorage();
    target.setItem(SYNCED_STORAGE_KEYS[1], 'stale-value');
    applySnapshotToStorage(snap, target);
    expect(target.getItem(SYNCED_STORAGE_KEYS[0])).toBe('{"test":1}');
    expect(target.getItem(SYNCED_STORAGE_KEYS[1])).toBeNull();
  });

  it('decides pull vs push vs noop accurately', () => {
    const local: DriveAppSnapshot = {
      schemaVersion: 1,
      updatedAt: '2026-12-24T12:00:00.000Z',
      data: { 'hybrid-athlete.atp.v1': '{"a":1}' },
    };
    const sameRemote: DriveAppSnapshot = {
      schemaVersion: 1,
      updatedAt: '2026-12-24T13:00:00.000Z',
      data: { 'hybrid-athlete.atp.v1': '{"a":1}' },
    };
    const newerRemote: DriveAppSnapshot = {
      schemaVersion: 1,
      updatedAt: '2026-12-24T13:00:00.000Z',
      data: { 'hybrid-athlete.atp.v1': '{"a":2}' },
    };

    expect(decideSyncDirection(local, local.updatedAt, null)).toBe('push');
    expect(decideSyncDirection(local, local.updatedAt, sameRemote)).toBe('noop');
    expect(decideSyncDirection(local, null, newerRemote)).toBe('pull');
    expect(decideSyncDirection(local, '2026-12-24T12:00:00.000Z', newerRemote)).toBe('pull');
    expect(decideSyncDirection(local, '2026-12-24T14:00:00.000Z', newerRemote)).toBe('push');
  });

  it('parses valid snapshots, builds multipart upload body, and selects correct scopes', () => {
    const raw = JSON.stringify({
      schemaVersion: 1,
      updatedAt: '2026-12-24T12:00:00.000Z',
      data: { 'hybrid-athlete.settings.v2': '{"weightUnit":"kg"}', evil: 'ignored' },
    });
    const parsed = parseDriveSnapshot(raw);
    expect(parsed).not.toBeNull();
    expect(parsed!.data['hybrid-athlete.settings.v2']).toBe('{"weightUnit":"kg"}');
    expect(parsed!.data['evil']).toBeUndefined();
    expect(computeSnapshotSignature(parsed!)).toContain('weightUnit');

    const mp = buildMultipartDriveUpload(
      { name: 'hybrid-athlete-state.json', parents: ['appDataFolder'] },
      raw,
      'test_b',
    );
    expect(mp.contentType).toBe('multipart/related; boundary=test_b');
    expect(mp.body).toContain('--test_b--');
    expect(getGoogleDriveScope('appdata')).toContain('drive.appdata');
    expect(getGoogleDriveScope('file')).toContain('drive.file');
  });
});
