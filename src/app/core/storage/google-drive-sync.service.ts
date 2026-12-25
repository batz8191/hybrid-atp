import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AtpStateService } from '../atp/atp-state.service';
import { GarminConnectService } from '../garmin/garmin-connect.service';
import { EquipmentSettingsService } from '../settings/equipment-settings.service';
import { ExerciseCatalogService } from '../settings/exercise-catalog.service';
import { TrainingSettingsService } from '../settings/training-settings.service';
import { StrengthStateService } from '../strength/strength-state.service';
import { WorkoutTrackerService } from '../tracker/workout-tracker.service';
import {
  DRIVE_CONFIG_STORAGE_KEY,
  DriveScopeMode,
  DriveSyncConfig,
  DriveSyncStatus,
  applySnapshotToStorage,
  buildMultipartDriveUpload,
  captureLocalSnapshot,
  createDefaultDriveConfig,
  decideSyncDirection,
  getGoogleDriveScope,
  parseDriveSnapshot,
} from './drive-snapshot';

interface GoogleTokenResponse {
  access_token?: string;
  expires_in?: number;
  error?: string;
  error_description?: string;
}

interface GoogleTokenClient {
  requestAccessToken(overrideConfig?: { prompt?: '' | 'consent' | 'select_account' }): void;
}

interface GoogleOAuth2Api {
  initTokenClient(config: {
    client_id: string;
    scope: string;
    callback: (response: GoogleTokenResponse) => void;
    error_callback?: (err: { type?: string; message?: string }) => void;
  }): GoogleTokenClient;
  revoke(token: string, done?: () => void): void;
}

declare global {
  interface Window {
    google?: {
      accounts?: {
        oauth2?: GoogleOAuth2Api;
      };
    };
  }
}

const GIS_SCRIPT_URL = 'https://accounts.google.com/gsi/client';
const DRIVE_FILES_API = 'https://www.googleapis.com/drive/v3/files';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3/files';

function loadDriveConfig(): DriveSyncConfig {
  const defaults = createDefaultDriveConfig();
  try {
    const raw = localStorage.getItem(DRIVE_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<DriveSyncConfig>;
    return {
      clientId: typeof parsed.clientId === 'string' ? parsed.clientId.trim() : '',
      scopeMode: parsed.scopeMode === 'file' ? 'file' : 'appdata',
      fileName:
        typeof parsed.fileName === 'string' && parsed.fileName.trim()
          ? parsed.fileName.trim()
          : defaults.fileName,
      promptDismissed: Boolean(parsed.promptDismissed),
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
      localUpdatedAt: typeof parsed.localUpdatedAt === 'string' ? parsed.localUpdatedAt : null,
      fileId: typeof parsed.fileId === 'string' ? parsed.fileId : null,
    };
  } catch {
    return defaults;
  }
}

@Injectable({
  providedIn: 'root',
})
export class GoogleDriveSyncService {
  private readonly atpState = inject(AtpStateService);
  private readonly equipmentSettings = inject(EquipmentSettingsService);
  private readonly exerciseCatalog = inject(ExerciseCatalogService);
  private readonly trainingSettings = inject(TrainingSettingsService);
  private readonly strengthState = inject(StrengthStateService);
  private readonly workoutTracker = inject(WorkoutTrackerService);
  private readonly garminConnect = inject(GarminConnectService);

  readonly config = signal<DriveSyncConfig>(loadDriveConfig());
  readonly status = signal<DriveSyncStatus>(this.deriveInitialStatus());
  readonly lastError = signal<string | null>(null);
  readonly userMessage = signal<string | null>(null);
  readonly hasPendingChanges = signal<boolean>(false);

  /** Startup prompt opens automatically once when no Client ID is saved and user hasn't dismissed it */
  readonly isSetupModalOpen = signal<boolean>(
    !this.config().clientId && !this.config().promptDismissed,
  );

  private accessToken: string | null = null;
  private tokenExpiresAt = 0;
  private gisLoadPromise: Promise<void> | null = null;
  private debounceTimer: ReturnType<typeof setTimeout> | null = null;
  private isHydratingFromRemote = false;
  private hasWatchedInitialEffect = false;

  readonly isConfigured = computed(() => this.config().clientId.trim().length > 0);
  readonly isConnected = computed(() => {
    const st = this.status();
    return st === 'synced' || st === 'syncing';
  });

  readonly currentOrigin =
    typeof window !== 'undefined' && window.location?.origin
      ? window.location.origin
      : 'http://localhost:4200';

  constructor() {
    // Persist Drive config (Client ID, scope mode, timestamps) to localStorage
    effect(() => {
      try {
        localStorage.setItem(DRIVE_CONFIG_STORAGE_KEY, JSON.stringify(this.config()));
      } catch {
        // Ignore storage errors
      }
    });

    // Watch all domain state signals to schedule debounced auto-pushes to Google Drive
    effect(() => {
      // Read reactive signals from every domain store
      this.atpState.config();
      this.atpState.events();
      this.equipmentSettings.state();
      this.exerciseCatalog.exercises();
      this.trainingSettings.settings();
      this.strengthState.program();
      this.strengthState.oneRepMaxes();
      this.workoutTracker.sessions();
      this.workoutTracker.accessoryProgressions();
      this.garminConnect.activitiesByWeek();

      if (!this.hasWatchedInitialEffect) {
        this.hasWatchedInitialEffect = true;
        return;
      }
      if (this.isHydratingFromRemote) {
        return;
      }

      const nowIso = new Date().toISOString();
      this.config.update((curr) => ({ ...curr, localUpdatedAt: nowIso }));
      this.hasPendingChanges.set(true);

      if (this.hasValidAccessToken()) {
        this.scheduleDebouncedPush();
      }
    });
  }

  openSetupModal(): void {
    this.lastError.set(null);
    this.isSetupModalOpen.set(true);
  }

  dismissStartupPrompt(): void {
    this.config.update((curr) => ({ ...curr, promptDismissed: true }));
    this.isSetupModalOpen.set(false);
    if (!this.config().clientId) {
      this.status.set('local-only');
    }
  }

  saveConfig(clientId: string, scopeMode: DriveScopeMode): void {
    const cleanId = clientId.trim();
    const prev = this.config();
    const scopeOrClientChanged = prev.clientId !== cleanId || prev.scopeMode !== scopeMode;

    if (scopeOrClientChanged) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
    }

    this.config.update((curr) => ({
      ...curr,
      clientId: cleanId,
      scopeMode,
      promptDismissed: cleanId.length > 0 ? false : curr.promptDismissed,
      fileId: scopeOrClientChanged ? null : curr.fileId,
    }));

    this.lastError.set(null);
    if (!cleanId) {
      this.status.set('local-only');
    } else if (!this.hasValidAccessToken()) {
      this.status.set('disconnected');
    }
  }

  clearClientId(): void {
    this.disconnect();
    this.config.set({
      ...createDefaultDriveConfig(),
      promptDismissed: true,
    });
    this.status.set('local-only');
    this.userMessage.set('Cleared Google OAuth Client ID. Staying on local storage.');
  }

  async saveAndConnect(clientId: string, scopeMode: DriveScopeMode): Promise<boolean> {
    this.saveConfig(clientId, scopeMode);
    if (!clientId.trim()) {
      this.lastError.set('Please enter your Google OAuth Client ID.');
      return false;
    }
    const ok = await this.connectAndSync(true);
    if (ok) {
      this.isSetupModalOpen.set(false);
    }
    return ok;
  }

  async connectAndSync(interactive = true): Promise<boolean> {
    const cfg = this.config();
    if (!cfg.clientId) {
      this.openSetupModal();
      return false;
    }

    this.lastError.set(null);
    this.status.set('connecting');

    try {
      await this.ensureAccessToken(interactive);
      return await this.performSmartSync();
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Google Drive sign-in failed.';
      this.lastError.set(message);
      this.status.set(interactive ? 'error' : 'disconnected');
      return false;
    }
  }

  async syncNow(): Promise<boolean> {
    if (!this.config().clientId) {
      this.openSetupModal();
      return false;
    }
    if (!this.hasValidAccessToken()) {
      return this.connectAndSync(true);
    }
    return this.performSmartSync();
  }

  async pushToDrive(): Promise<boolean> {
    if (!this.config().clientId) {
      this.openSetupModal();
      return false;
    }
    this.lastError.set(null);
    try {
      await this.ensureAccessToken(true);
      this.status.set('syncing');
      await this.uploadCurrentState();
      this.status.set('synced');
      this.hasPendingChanges.set(false);
      this.userMessage.set('Uploaded local training data to Google Drive.');
      return true;
    } catch (err) {
      this.handleSyncError(err);
      return false;
    }
  }

  async pullFromDrive(): Promise<boolean> {
    if (!this.config().clientId) {
      this.openSetupModal();
      return false;
    }
    this.lastError.set(null);
    try {
      await this.ensureAccessToken(true);
      this.status.set('syncing');
      const remote = await this.fetchRemoteSnapshot();
      if (!remote.snapshot) {
        this.status.set('synced');
        this.userMessage.set('No saved file found in Google Drive yet.');
        return false;
      }
      this.hydrateLocalFromSnapshot(remote.snapshot);
      this.config.update((curr) => ({
        ...curr,
        fileId: remote.fileId,
        lastSyncedAt: new Date().toISOString(),
        localUpdatedAt: remote.snapshot!.updatedAt,
      }));
      this.status.set('synced');
      this.hasPendingChanges.set(false);
      this.userMessage.set('Pulled latest training data from Google Drive.');
      return true;
    } catch (err) {
      this.handleSyncError(err);
      return false;
    }
  }

  disconnect(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
      this.debounceTimer = null;
    }
    const token = this.accessToken;
    this.accessToken = null;
    this.tokenExpiresAt = 0;

    if (token && window.google?.accounts?.oauth2) {
      try {
        window.google.accounts.oauth2.revoke(token);
      } catch {
        // Ignore revoke errors
      }
    }

    this.status.set(this.config().clientId ? 'disconnected' : 'local-only');
    this.userMessage.set('Disconnected from Google Drive. Local data remains saved.');
  }

  exportLocalBackupJson(): string {
    const snapshot = captureLocalSnapshot(
      localStorage,
      this.config().localUpdatedAt ?? new Date().toISOString(),
    );
    return JSON.stringify(snapshot, null, 2);
  }

  importLocalBackupJson(rawJson: string): { ok: boolean; message: string } {
    const parsed = parseDriveSnapshot(rawJson);
    if (!parsed) {
      return { ok: false, message: 'Invalid backup file. Expected Hybrid Athlete JSON snapshot.' };
    }
    this.hydrateLocalFromSnapshot(parsed);
    const nowIso = new Date().toISOString();
    this.config.update((curr) => ({ ...curr, localUpdatedAt: nowIso }));
    this.hasPendingChanges.set(true);
    if (this.hasValidAccessToken()) {
      this.scheduleDebouncedPush();
    }
    return {
      ok: true,
      message: `Restored ${Object.keys(parsed.data).length} data stores from backup.`,
    };
  }

  // --- Internal Sync Helpers ---

  private deriveInitialStatus(): DriveSyncStatus {
    const cfg = loadDriveConfig();
    if (cfg.clientId) return 'disconnected';
    return cfg.promptDismissed ? 'local-only' : 'unconfigured';
  }

  private hasValidAccessToken(): boolean {
    return Boolean(this.accessToken && Date.now() < this.tokenExpiresAt - 60_000);
  }

  private scheduleDebouncedPush(): void {
    if (this.debounceTimer) {
      clearTimeout(this.debounceTimer);
    }
    this.debounceTimer = setTimeout(() => {
      this.debounceTimer = null;
      if (!this.hasValidAccessToken()) return;
      void this.autoPushPendingChanges();
    }, 2500);
  }

  private async autoPushPendingChanges(): Promise<void> {
    try {
      this.status.set('syncing');
      await this.uploadCurrentState();
      this.status.set('synced');
      this.hasPendingChanges.set(false);
    } catch (err) {
      this.handleSyncError(err);
    }
  }

  private async performSmartSync(): Promise<boolean> {
    this.status.set('syncing');
    this.lastError.set(null);

    try {
      const localSnap = captureLocalSnapshot(
        localStorage,
        this.config().localUpdatedAt ?? new Date().toISOString(),
      );
      const remote = await this.fetchRemoteSnapshot();
      const direction = decideSyncDirection(
        localSnap,
        this.config().localUpdatedAt,
        remote.snapshot,
      );

      if (direction === 'pull' && remote.snapshot) {
        this.hydrateLocalFromSnapshot(remote.snapshot);
        this.config.update((curr) => ({
          ...curr,
          fileId: remote.fileId,
          lastSyncedAt: new Date().toISOString(),
          localUpdatedAt: remote.snapshot!.updatedAt,
        }));
        this.userMessage.set('Synced newer training data from Google Drive.');
      } else if (direction === 'push') {
        if (remote.fileId) {
          this.config.update((curr) => ({ ...curr, fileId: remote.fileId }));
        }
        await this.uploadCurrentState();
        this.userMessage.set('Synced local training data to Google Drive.');
      } else {
        this.config.update((curr) => ({
          ...curr,
          fileId: remote.fileId ?? curr.fileId,
          lastSyncedAt: new Date().toISOString(),
        }));
        this.userMessage.set('Already up to date with Google Drive.');
      }

      this.status.set('synced');
      this.hasPendingChanges.set(false);
      return true;
    } catch (err) {
      this.handleSyncError(err);
      return false;
    }
  }

  private hydrateLocalFromSnapshot(
    snapshot: NonNullable<ReturnType<typeof parseDriveSnapshot>>,
  ): void {
    this.isHydratingFromRemote = true;
    applySnapshotToStorage(snapshot, localStorage);
    this.atpState.reloadFromStorage();
    this.equipmentSettings.reloadFromStorage();
    this.exerciseCatalog.reloadFromStorage();
    this.trainingSettings.reloadFromStorage();
    this.strengthState.reloadFromStorage();
    this.workoutTracker.reloadFromStorage();
    this.garminConnect.reloadFromStorage();

    // Wait a tick for signal effects to flush before re-enabling auto-push detection
    setTimeout(() => {
      this.isHydratingFromRemote = false;
    }, 50);
  }

  private async ensureAccessToken(interactive: boolean): Promise<string> {
    if (this.hasValidAccessToken() && this.accessToken) {
      return this.accessToken;
    }

    await this.loadGisScript();
    const oauth2 = window.google?.accounts?.oauth2;
    if (!oauth2) {
      throw new Error('Google Identity Services failed to initialize.');
    }

    const cfg = this.config();
    const scope = getGoogleDriveScope(cfg.scopeMode);

    return new Promise<string>((resolve, reject) => {
      const tokenClient = oauth2.initTokenClient({
        client_id: cfg.clientId,
        scope,
        callback: (resp) => {
          if (resp.error || !resp.access_token) {
            reject(
              new Error(
                resp.error_description || resp.error || 'Google Drive authorization was declined.',
              ),
            );
            return;
          }
          const expiresSec = Number(resp.expires_in) || 3600;
          this.accessToken = resp.access_token;
          this.tokenExpiresAt = Date.now() + expiresSec * 1000;
          resolve(resp.access_token);
        },
        error_callback: (err) => {
          reject(
            new Error(
              err.message ||
                (err.type === 'popup_closed'
                  ? 'Google sign-in popup was closed.'
                  : 'Google sign-in popup was blocked or failed.'),
            ),
          );
        },
      });

      tokenClient.requestAccessToken({ prompt: interactive ? '' : 'select_account' });
    });
  }

  private loadGisScript(): Promise<void> {
    if (window.google?.accounts?.oauth2) {
      return Promise.resolve();
    }
    if (this.gisLoadPromise) {
      return this.gisLoadPromise;
    }

    this.gisLoadPromise = new Promise<void>((resolve, reject) => {
      const existing = document.querySelector<HTMLScriptElement>(
        `script[src="${GIS_SCRIPT_URL}"]`,
      );
      if (existing) {
        existing.addEventListener('load', () => resolve(), { once: true });
        existing.addEventListener(
          'error',
          () => reject(new Error('Could not load Google Identity Services (offline?).')),
          { once: true },
        );
        return;
      }

      const script = document.createElement('script');
      script.src = GIS_SCRIPT_URL;
      script.async = true;
      script.defer = true;
      script.onload = () => resolve();
      script.onerror = () => {
        this.gisLoadPromise = null;
        reject(new Error('Could not load Google Identity Services script. Check network connection.'));
      };
      document.head.appendChild(script);
    });

    return this.gisLoadPromise;
  }

  private async findRemoteFileId(): Promise<string | null> {
    const cfg = this.config();
    const safeName = cfg.fileName.replace(/'/g, "\\'");
    const params = new URLSearchParams({
      q: `name = '${safeName}' and trashed = false`,
      fields: 'files(id, name, modifiedTime)',
      orderBy: 'modifiedTime desc',
      pageSize: '1',
    });
    if (cfg.scopeMode === 'appdata') {
      params.set('spaces', 'appDataFolder');
    }

    const res = await this.driveFetch(`${DRIVE_FILES_API}?${params.toString()}`);
    const body = (await res.json()) as { files?: { id: string }[] };
    return body.files?.[0]?.id ?? null;
  }

  private async fetchRemoteSnapshot(): Promise<{
    fileId: string | null;
    snapshot: ReturnType<typeof parseDriveSnapshot>;
  }> {
    let fileId = this.config().fileId;

    if (!fileId) {
      fileId = await this.findRemoteFileId();
    }
    if (!fileId) {
      return { fileId: null, snapshot: null };
    }

    const res = await this.driveFetch(`${DRIVE_FILES_API}/${encodeURIComponent(fileId)}?alt=media`, {
      allowNotFound: true,
    });
    if (res.status === 404) {
      // Cached fileId was deleted remotely; search once by name
      const freshId = await this.findRemoteFileId();
      if (!freshId) {
        this.config.update((curr) => ({ ...curr, fileId: null }));
        return { fileId: null, snapshot: null };
      }
      const retry = await this.driveFetch(`${DRIVE_FILES_API}/${encodeURIComponent(freshId)}?alt=media`);
      const text = await retry.text();
      return { fileId: freshId, snapshot: parseDriveSnapshot(text) };
    }

    const text = await res.text();
    return { fileId, snapshot: parseDriveSnapshot(text) };
  }

  private async uploadCurrentState(): Promise<void> {
    const cfg = this.config();
    const nowIso = new Date().toISOString();
    const snapshot = captureLocalSnapshot(localStorage, nowIso);
    const contentJson = JSON.stringify(snapshot);

    let fileId = cfg.fileId ?? (await this.findRemoteFileId());

    if (fileId) {
      const patchRes = await this.driveFetch(
        `${DRIVE_UPLOAD_API}/${encodeURIComponent(fileId)}?uploadType=media`,
        {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json; charset=UTF-8' },
          body: contentJson,
          allowNotFound: true,
        },
      );
      if (patchRes.status !== 404) {
        this.config.update((curr) => ({
          ...curr,
          fileId,
          lastSyncedAt: nowIso,
          localUpdatedAt: nowIso,
        }));
        return;
      }
      fileId = null;
    }

    // Create new file via multipart upload
    const metadata: Record<string, unknown> = {
      name: cfg.fileName,
      mimeType: 'application/json',
    };
    if (cfg.scopeMode === 'appdata') {
      metadata['parents'] = ['appDataFolder'];
    }

    const multipart = buildMultipartDriveUpload(metadata, contentJson);
    const createRes = await this.driveFetch(`${DRIVE_UPLOAD_API}?uploadType=multipart&fields=id`, {
      method: 'POST',
      headers: { 'Content-Type': multipart.contentType },
      body: multipart.body,
    });
    const created = (await createRes.json()) as { id?: string };

    this.config.update((curr) => ({
      ...curr,
      fileId: created.id ?? null,
      lastSyncedAt: nowIso,
      localUpdatedAt: nowIso,
    }));
  }

  private async driveFetch(
    url: string,
    options: RequestInit & { allowNotFound?: boolean } = {},
  ): Promise<Response> {
    if (!this.accessToken) {
      throw new Error('Not authenticated with Google Drive.');
    }

    const headers = new Headers(options.headers);
    headers.set('Authorization', `Bearer ${this.accessToken}`);

    const res = await fetch(url, { ...options, headers });
    if (res.status === 401) {
      this.accessToken = null;
      this.tokenExpiresAt = 0;
      throw new Error('Google Drive session expired. Click Reconnect to sign in again.');
    }
    if (res.status === 404 && options.allowNotFound) {
      return res;
    }
    if (!res.ok) {
      let detail = `HTTP ${res.status}`;
      try {
        const errJson = (await res.json()) as { error?: { message?: string } };
        if (errJson?.error?.message) detail = errJson.error.message;
      } catch {
        // Ignore JSON parse errors
      }
      throw new Error(`Google Drive API error: ${detail}`);
    }
    return res;
  }

  private handleSyncError(err: unknown): void {
    const msg = err instanceof Error ? err.message : 'Google Drive sync failed.';
    this.lastError.set(msg);
    this.status.set('error');
  }
}
