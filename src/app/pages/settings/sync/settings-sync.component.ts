import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { addDays } from '../../../core/atp/atp-calculator';
import { GarminConnectService } from '../../../core/garmin/garmin-connect.service';
import { getTodayLocalIso } from '../../../core/garmin/garmin-sync.models';
import { DriveScopeMode } from '../../../core/storage/drive-snapshot';
import { GoogleDriveSyncService } from '../../../core/storage/google-drive-sync.service';

@Component({
  selector: 'app-settings-sync',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="sync-stack">
      <!-- 1. Google Drive Cloud Storage -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Google Drive Cloud Storage</h2>
            <p class="panel__subtitle">
              Syncs ATP, Weekly Plan, Strength program, 1RMs, Workout Tracker logs, and Settings to
              your Google Drive while keeping localStorage as an instant offline cache.
            </p>
          </div>
          <span
            class="status-pill"
            [class.status-pill--synced]="driveSync.status() === 'synced'"
            [class.status-pill--warn]="driveSync.status() === 'disconnected'"
            [class.status-pill--error]="driveSync.status() === 'error'"
          >
            {{ statusLabel() }}
          </span>
        </div>

        @if (driveSync.lastError(); as err) {
          <div class="banner banner--error" role="alert">{{ err }}</div>
        }
        @if (driveSync.userMessage(); as msg) {
          <div class="banner banner--ok" role="status">{{ msg }}</div>
        }
        @if (backupFeedback(); as fb) {
          <div class="banner banner--ok" role="status">{{ fb }}</div>
        }

        <div class="form-stack">
          <label class="field">
            <span class="field__label">Google OAuth 2.0 Client ID</span>
            <input
              type="text"
              class="input"
              placeholder="1234567890-xxxxxxxxxxxx.apps.googleusercontent.com"
              [ngModel]="clientIdDraft()"
              (ngModelChange)="clientIdDraft.set($event)"
            />
          </label>

          <div class="field">
            <span class="field__label">Drive Storage Location</span>
            <div class="scope-grid">
              <button
                type="button"
                class="scope-card"
                [class.scope-card--active]="scopeDraft() === 'appdata'"
                (click)="scopeDraft.set('appdata')"
              >
                <strong>App Data Folder (drive.appdata)</strong>
                <span>Hidden app-private folder — cleanest, doesn't clutter My Drive.</span>
              </button>
              <button
                type="button"
                class="scope-card"
                [class.scope-card--active]="scopeDraft() === 'file'"
                (click)="scopeDraft.set('file')"
              >
                <strong>Visible File (drive.file)</strong>
                <span>Saves <code>{{ driveSync.config().fileName }}</code> directly in My Drive.</span>
              </button>
            </div>
          </div>

          <div class="meta-grid">
            <div class="meta-item">
              <span>Last Synced</span>
              <strong>{{ formattedLastSync() }}</strong>
            </div>
            <div class="meta-item">
              <span>Authorized JS Origin</span>
              <div class="origin-row">
                <code>{{ driveSync.currentOrigin }}</code>
                <button type="button" class="btn btn--ghost btn--sm" (click)="copyOrigin()">
                  {{ copiedOrigin() ? 'Copied ✓' : 'Copy' }}
                </button>
              </div>
            </div>
          </div>

          <div class="action-row">
            <button
              type="button"
              class="btn btn--primary btn--sm"
              [disabled]="!clientIdDraft().trim() || busy()"
              (click)="saveAndConnect()"
            >
              {{
                busy()
                  ? 'Working…'
                  : driveSync.isConnected()
                    ? 'Save & Sync Now'
                    : 'Save & Connect Google Drive'
              }}
            </button>

            <button
              type="button"
              class="btn btn--ghost btn--sm"
              [disabled]="!driveSync.isConfigured() || busy()"
              (click)="pullNow()"
            >
              Pull from Drive
            </button>

            <button
              type="button"
              class="btn btn--ghost btn--sm"
              [disabled]="!driveSync.isConfigured() || busy()"
              (click)="pushNow()"
            >
              Push Local to Drive
            </button>

            @if (driveSync.isConnected()) {
              <button type="button" class="btn btn--ghost btn--sm" (click)="driveSync.disconnect()">
                Disconnect
              </button>
            }

            @if (driveSync.isConfigured()) {
              <button type="button" class="btn btn--danger btn--sm" (click)="clearKey()">
                Clear Client ID
              </button>
            }
          </div>
        </div>
      </section>

      <!-- 2. Garmin Connect Proxy -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Garmin Connect Proxy</h2>
            <p class="panel__subtitle">
              Configure your proxy address and shared secret so the Weekly Plan can pull completed
              Garmin activities and TSS without browser CORS errors.
            </p>
          </div>
          <span
            class="status-pill"
            [class.status-pill--synced]="garmin.isConfigured()"
          >
            {{ garmin.isConfigured() ? 'Configured' : 'Not Configured' }}
          </span>
        </div>

        @if (garmin.lastError(); as gErr) {
          <div class="banner banner--error" role="alert">{{ gErr }}</div>
        }
        @if (garmin.statusMessage(); as gMsg) {
          <div class="banner banner--ok" role="status">{{ gMsg }}</div>
        }
        @if (garminSavedBanner(); as gSaved) {
          <div class="banner banner--ok" role="status">{{ gSaved }}</div>
        }

        <div class="form-stack">
          <div class="garmin-grid">
            <label class="field">
              <span class="field__label">Proxy Address</span>
              <input
                type="url"
                class="input"
                placeholder="https://garmin-proxy.example.com"
                [ngModel]="garminProxyUrlDraft()"
                (ngModelChange)="garminProxyUrlDraft.set($event)"
              />
            </label>

            <label class="field">
              <span class="field__label">Shared Secret</span>
              <div class="secret-row">
                <input
                  [type]="showGarminSecret() ? 'text' : 'password'"
                  class="input"
                  autocomplete="off"
                  placeholder="Shared secret for Authorization: Bearer"
                  [ngModel]="garminSecretDraft()"
                  (ngModelChange)="garminSecretDraft.set($event)"
                />
                <button
                  type="button"
                  class="btn btn--ghost btn--sm"
                  (click)="showGarminSecret.set(!showGarminSecret())"
                >
                  {{ showGarminSecret() ? 'Hide' : 'Show' }}
                </button>
              </div>
            </label>
          </div>

          <div class="meta-grid">
            <div class="meta-item">
              <span>Last Garmin Sync</span>
              <strong>{{ formattedGarminLastSync() }}</strong>
            </div>
            <div class="meta-item">
              <span>Request Shape</span>
              <code
                >GET
                &lt;proxy&gt;/activitylist-service/activities/search/activities?startDate=…&amp;endDate=…</code
              >
            </div>
          </div>

          <div class="action-row">
            <button
              type="button"
              class="btn btn--primary btn--sm"
              [disabled]="!garminProxyUrlDraft().trim() || !garminSecretDraft().trim()"
              (click)="saveGarminProxy()"
            >
              Save Proxy Settings
            </button>

            <button
              type="button"
              class="btn btn--ghost btn--sm"
              [disabled]="
                !garminProxyUrlDraft().trim() || !garminSecretDraft().trim() || garmin.isSyncing()
              "
              (click)="testGarminProxy()"
            >
              {{ garmin.isSyncing() ? 'Testing…' : 'Save & Test Sync (Last 7 Days)' }}
            </button>

            @if (garmin.isConfigured()) {
              <button type="button" class="btn btn--danger btn--sm" (click)="clearGarminProxy()">
                Clear Garmin Proxy
              </button>
            }
          </div>

          <div class="info-note" role="note">
            <strong>HR Zone Note:</strong> When Garmin omits <code>trainingStressScore</code> (common
            for runs), TSS is estimated from <code>hrTimeInZone_1..5</code> (falling back to pace
            rTSS, then <code>0.65 × activityTrainingLoad</code>). Make sure your Garmin Connect HR
            zones are configured using <strong>% LTHR</strong> so zone-based hrTSS stays accurate.
          </div>

          <details class="proxy-contract">
            <summary>Proxy Endpoint Contract</summary>
            <ul class="guide-list">
              <li>
                <strong>Endpoint:</strong>
                <code
                  >GET
                  &lt;proxyUrl&gt;/activitylist-service/activities/search/activities?startDate=YYYY-MM-DD&amp;endDate=YYYY-MM-DD</code
                >
              </li>
              <li>
                <strong>Auth Header:</strong> <code>Authorization: Bearer &lt;sharedSecret&gt;</code>
              </li>
              <li>
                <strong>Upstream:</strong> Exchange your Garmin Personal API Key server-side at
                <code>POST personal.connectapi.garmin.com/.../personal-api-key/token</code>, cache
                the 24h token on the proxy, and forward the Garmin activity array JSON.
              </li>
              <li>
                <strong>CORS Headers:</strong> Return
                <code>Access-Control-Allow-Origin: {{ driveSync.currentOrigin }}</code> (or
                <code>*</code>), <code>Access-Control-Allow-Headers: Authorization</code>, and
                handle <code>OPTIONS</code> preflight.
              </li>
            </ul>
          </details>
        </div>
      </section>

      <!-- 3. Manual JSON Backup / Restore -->
      <section class="panel panel--compact">
        <div class="panel__header">
          <div>
            <h3 class="panel__title">Manual JSON Backup</h3>
            <p class="panel__subtitle">
              Download or restore the exact same snapshot JSON used for Google Drive sync.
            </p>
          </div>
          <div class="backup-actions">
            <button type="button" class="btn btn--ghost btn--sm" (click)="downloadBackup()">
              Export JSON
            </button>
            <label class="btn btn--ghost btn--sm file-btn">
              Import JSON
              <input type="file" accept=".json,application/json" (change)="onImportFile($event)" />
            </label>
          </div>
        </div>
      </section>

      <!-- 4. Quick Google OAuth Setup Guide -->
      <section class="panel panel--compact">
        <h3 class="panel__title">Google Cloud OAuth Setup</h3>
        <ol class="guide-list">
          <li>
            In Google Cloud Console, enable <strong>Google Drive API</strong> under
            <em>APIs &amp; Services → Library</em>.
          </li>
          <li>
            Under <em>OAuth consent screen</em>, choose <strong>External</strong> and add your
            Google account under <strong>Test users</strong>.
          </li>
          <li>
            Under <em>Credentials → Create Credentials → OAuth client ID</em>, pick
            <strong>Web application</strong>.
          </li>
          <li>
            Add <code>{{ driveSync.currentOrigin }}</code> to
            <strong>Authorized JavaScript origins</strong>, copy the generated Client ID, and paste
            it above.
          </li>
        </ol>
      </section>
    </div>
  `,
  styles: [
    `
      .sync-stack {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .status-pill {
        padding: 4px 10px;
        border-radius: 999px;
        font-size: 0.72rem;
        font-weight: 700;
        background: rgba(148, 163, 184, 0.16);
        color: var(--text-secondary);
        white-space: nowrap;

        &--synced {
          background: var(--accent-endurance-soft);
          color: #6ee7b7;
        }

        &--warn {
          background: rgba(250, 204, 21, 0.16);
          color: #fde047;
        }

        &--error {
          background: rgba(244, 63, 94, 0.16);
          color: #fda4af;
        }
      }

      .banner {
        padding: 8px 11px;
        border-radius: var(--radius-sm);
        font-size: 0.76rem;
        font-weight: 600;

        &--error {
          background: rgba(244, 63, 94, 0.14);
          border: 1px solid rgba(244, 63, 94, 0.35);
          color: #fda4af;
        }

        &--ok {
          background: var(--accent-endurance-soft);
          border: 1px solid rgba(16, 185, 129, 0.35);
          color: #6ee7b7;
        }
      }

      .form-stack {
        display: flex;
        flex-direction: column;
        gap: 12px;
      }

      .garmin-grid,
      .scope-grid,
      .meta-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 8px;

        @media (min-width: 600px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .secret-row {
        display: flex;
        gap: 6px;
        align-items: center;
      }

      .scope-card {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 10px 12px;
        border-radius: var(--radius-md);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-elevated);
        text-align: left;
        cursor: pointer;

        strong {
          font-size: 0.8rem;
          color: var(--text-primary);
        }

        span {
          font-size: 0.72rem;
          color: var(--text-secondary);
          line-height: 1.35;
        }

        &--active {
          background: var(--accent-primary-soft);
          border-color: var(--accent-primary);

          strong {
            color: var(--accent-primary);
          }
        }
      }

      .meta-item {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 9px 11px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);

        span {
          font-size: 0.68rem;
          color: var(--text-muted);
          text-transform: uppercase;
          font-weight: 700;
        }

        strong {
          font-size: 0.8rem;
          color: var(--text-primary);
        }
      }

      .origin-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      code {
        padding: 2px 6px;
        border-radius: 4px;
        background: var(--bg-app);
        color: var(--accent-primary);
        font-size: 0.73rem;
        word-break: break-all;
      }

      .action-row,
      .backup-actions {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .proxy-contract {
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-size: 0.75rem;

        summary {
          cursor: pointer;
          font-weight: 600;
          color: var(--text-primary);
        }

        ul {
          margin-top: 8px;
        }
      }

      .info-note {
        padding: 9px 11px;
        border-radius: var(--radius-sm);
        background: var(--accent-primary-soft);
        border: 1px solid rgba(56, 189, 248, 0.35);
        color: var(--text-secondary);
        font-size: 0.74rem;
        line-height: 1.45;

        strong {
          color: var(--text-primary);
        }
      }

      .file-btn {
        position: relative;
        overflow: hidden;
        cursor: pointer;

        input[type='file'] {
          position: absolute;
          inset: 0;
          opacity: 0;
          cursor: pointer;
        }
      }

      .guide-list {
        margin: 0 0 0 18px;
        display: flex;
        flex-direction: column;
        gap: 6px;
        font-size: 0.78rem;
        color: var(--text-secondary);
        line-height: 1.45;
      }
    `,
  ],
})
export class SettingsSyncComponent {
  protected readonly driveSync = inject(GoogleDriveSyncService);
  protected readonly garmin = inject(GarminConnectService);

  protected readonly clientIdDraft = signal(this.driveSync.config().clientId);
  protected readonly scopeDraft = signal<DriveScopeMode>(this.driveSync.config().scopeMode);
  protected readonly busy = signal(false);
  protected readonly copiedOrigin = signal(false);
  protected readonly backupFeedback = signal<string | null>(null);

  protected readonly garminProxyUrlDraft = signal(this.garmin.config().proxyUrl);
  protected readonly garminSecretDraft = signal(this.garmin.config().sharedSecret);
  protected readonly showGarminSecret = signal(false);
  protected readonly garminSavedBanner = signal<string | null>(null);

  protected readonly statusLabel = computed(() => {
    switch (this.driveSync.status()) {
      case 'synced':
        return this.driveSync.hasPendingChanges() ? 'Synced (Pending push)' : 'Connected & Synced';
      case 'syncing':
        return 'Syncing…';
      case 'connecting':
        return 'Connecting…';
      case 'disconnected':
        return 'Key Saved · Click to Connect';
      case 'error':
        return 'Sync Error';
      case 'local-only':
        return 'Local Storage Only';
      default:
        return 'Not Configured';
    }
  });

  protected readonly formattedLastSync = computed(() => {
    const iso = this.driveSync.config().lastSyncedAt;
    if (!iso) return 'Never';
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? iso : dt.toLocaleString();
  });

  protected readonly formattedGarminLastSync = computed(() => {
    const iso = this.garmin.config().lastSyncedAt;
    if (!iso) return 'Never';
    const dt = new Date(iso);
    return Number.isNaN(dt.getTime()) ? iso : dt.toLocaleString();
  });

  constructor() {
    effect(() => {
      const cfg = this.driveSync.config();
      if (!this.clientIdDraft() && cfg.clientId) {
        this.clientIdDraft.set(cfg.clientId);
      }
      this.scopeDraft.set(cfg.scopeMode);
    });
  }

  protected async saveAndConnect(): Promise<void> {
    this.busy.set(true);
    try {
      this.driveSync.saveConfig(this.clientIdDraft(), this.scopeDraft());
      await this.driveSync.syncNow();
    } finally {
      this.busy.set(false);
    }
  }

  protected async pullNow(): Promise<void> {
    this.busy.set(true);
    try {
      await this.driveSync.pullFromDrive();
    } finally {
      this.busy.set(false);
    }
  }

  protected async pushNow(): Promise<void> {
    this.busy.set(true);
    try {
      await this.driveSync.pushToDrive();
    } finally {
      this.busy.set(false);
    }
  }

  protected clearKey(): void {
    this.driveSync.clearClientId();
    this.clientIdDraft.set('');
  }

  protected saveGarminProxy(): void {
    this.garmin.saveProxyConfig(this.garminProxyUrlDraft(), this.garminSecretDraft());
    this.garminSavedBanner.set('Saved Garmin proxy address and shared secret.');
  }

  protected async testGarminProxy(): Promise<void> {
    this.garminSavedBanner.set(null);
    this.garmin.saveProxyConfig(this.garminProxyUrlDraft(), this.garminSecretDraft());
    const today = getTodayLocalIso();
    const start = addDays(today, -6);
    await this.garmin.syncWeek(start, today);
  }

  protected clearGarminProxy(): void {
    this.garmin.clearProxyConfig();
    this.garminProxyUrlDraft.set('');
    this.garminSecretDraft.set('');
    this.garminSavedBanner.set(null);
  }

  protected async copyOrigin(): Promise<void> {
    try {
      await navigator.clipboard.writeText(this.driveSync.currentOrigin);
      this.copiedOrigin.set(true);
      setTimeout(() => this.copiedOrigin.set(false), 1800);
    } catch {
      // Clipboard API unavailable
    }
  }

  protected downloadBackup(): void {
    const json = this.driveSync.exportLocalBackupJson();
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `hybrid-athlete-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    this.backupFeedback.set('Exported JSON backup.');
  }

  protected onImportFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === 'string' ? reader.result : '';
      const result = this.driveSync.importLocalBackupJson(text);
      this.backupFeedback.set(result.message);
      input.value = '';
    };
    reader.readAsText(file);
  }
}
