import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { addDays } from '../atp/atp-calculator';
import { TrainingSettingsService } from '../settings/training-settings.service';
import {
  GarminActivityRecord,
  GarminProxyConfig,
  buildGarminProxyActivitiesUrl,
  createDefaultGarminConfig,
  getTodayLocalIso,
  normalizeGarminActivities,
  resolveActivityTss,
} from './garmin-sync.models';

export interface GarminHistoryCache {
  startDate: string;
  endDate: string;
  syncedAt: string;
  activities: GarminActivityRecord[];
}

const GARMIN_CONFIG_STORAGE_KEY = 'hybrid-athlete.garmin-proxy-config.v1';
const GARMIN_ACTIVITIES_STORAGE_KEY = 'hybrid-athlete.garmin-activities.v1';
const GARMIN_HISTORY_90D_STORAGE_KEY = 'hybrid-athlete.garmin-history-90d.v1';

const PAGE_CAP_HINTS = new Set([20, 50, 100, 200]);

function loadGarminConfig(): GarminProxyConfig {
  const defaults = createDefaultGarminConfig();
  try {
    const raw = localStorage.getItem(GARMIN_CONFIG_STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<GarminProxyConfig>;
    return {
      proxyUrl: typeof parsed.proxyUrl === 'string' ? parsed.proxyUrl.trim().replace(/\/+$/, '') : '',
      sharedSecret: typeof parsed.sharedSecret === 'string' ? parsed.sharedSecret.trim() : '',
      lastSyncedAt: typeof parsed.lastSyncedAt === 'string' ? parsed.lastSyncedAt : null,
    };
  } catch {
    return defaults;
  }
}

function loadCachedActivities(): Record<string, GarminActivityRecord[]> {
  try {
    const raw = localStorage.getItem(GARMIN_ACTIVITIES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, GarminActivityRecord[]>;
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function loadHistory90d(): GarminHistoryCache | null {
  try {
    const raw = localStorage.getItem(GARMIN_HISTORY_90D_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<GarminHistoryCache>;
    if (
      parsed &&
      typeof parsed.startDate === 'string' &&
      typeof parsed.endDate === 'string' &&
      Array.isArray(parsed.activities)
    ) {
      return {
        startDate: parsed.startDate,
        endDate: parsed.endDate,
        syncedAt: typeof parsed.syncedAt === 'string' ? parsed.syncedAt : '',
        activities: parsed.activities,
      };
    }
    return null;
  } catch {
    return null;
  }
}

@Injectable({
  providedIn: 'root',
})
export class GarminConnectService {
  private readonly trainingSettings = inject(TrainingSettingsService);

  readonly config = signal<GarminProxyConfig>(loadGarminConfig());
  /** Cached activities keyed by week startDate (YYYY-MM-DD) */
  readonly activitiesByWeek = signal<Record<string, GarminActivityRecord[]>>(
    loadCachedActivities(),
  );
  /** Cached 90-day activity history for PMC (ATL / CTL / TSB) analytics */
  readonly history90d = signal<GarminHistoryCache | null>(loadHistory90d());

  readonly isSyncing = signal(false);
  readonly lastError = signal<string | null>(null);
  readonly statusMessage = signal<string | null>(null);

  readonly isSyncingHistory = signal(false);
  readonly historyError = signal<string | null>(null);
  readonly historyStatusMessage = signal<string | null>(null);

  readonly isConfigured = computed(
    () => this.config().proxyUrl.trim().length > 0 && this.config().sharedSecret.trim().length > 0,
  );

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(GARMIN_CONFIG_STORAGE_KEY, JSON.stringify(this.config()));
      } catch {
        // Ignore storage errors
      }
    });

    effect(() => {
      try {
        localStorage.setItem(
          GARMIN_ACTIVITIES_STORAGE_KEY,
          JSON.stringify(this.activitiesByWeek()),
        );
      } catch {
        // Ignore storage errors
      }
    });

    effect(() => {
      const hist = this.history90d();
      try {
        if (hist) {
          localStorage.setItem(GARMIN_HISTORY_90D_STORAGE_KEY, JSON.stringify(hist));
        } else {
          localStorage.removeItem(GARMIN_HISTORY_90D_STORAGE_KEY);
        }
      } catch {
        // Ignore storage errors
      }
    });
  }

  saveProxyConfig(proxyUrl: string, sharedSecret: string): void {
    const cleanUrl = proxyUrl.trim().replace(/\/+$/, '');
    const cleanSecret = sharedSecret.trim();

    this.config.update((curr) => ({
      ...curr,
      proxyUrl: cleanUrl,
      sharedSecret: cleanSecret,
    }));
    this.lastError.set(null);
  }

  clearProxyConfig(): void {
    this.config.set(createDefaultGarminConfig());
    this.lastError.set(null);
    this.statusMessage.set('Cleared Garmin proxy URL and shared secret.');
  }

  getActivitiesForWeek(weekStartDate: string): GarminActivityRecord[] {
    return this.activitiesByWeek()[weekStartDate] ?? [];
  }

  reloadFromStorage(): void {
    this.activitiesByWeek.set(loadCachedActivities());
  }

  /**
   * Calls the user's Garmin proxy (`GET <proxyUrl>/activities?startDate=...&endDate=...`)
   * with `Authorization: Bearer <sharedSecret>` to retrieve activities for the week.
   */
  async syncWeek(startDate: string, endDate: string): Promise<boolean> {
    const cfg = this.config();
    if (!cfg.proxyUrl.trim() || !cfg.sharedSecret.trim()) {
      this.lastError.set('Garmin proxy address and shared secret are required.');
      return false;
    }

    this.isSyncing.set(true);
    this.lastError.set(null);
    this.statusMessage.set(null);

    try {
      const url = buildGarminProxyActivitiesUrl(cfg.proxyUrl, startDate, endDate);
      const response = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${cfg.sharedSecret.trim()}`,
          Accept: 'application/json',
        },
      });

      if (response.status === 401 || response.status === 403) {
        throw new Error('Garmin proxy rejected the shared secret (401/403).');
      }
      if (!response.ok) {
        const detail = await this.readErrorBody(response);
        throw new Error(`Garmin proxy request failed (${response.status}): ${detail}`);
      }

      const json = (await response.json()) as unknown;
      const activities = normalizeGarminActivities(json);

      this.activitiesByWeek.update((all) => ({
        ...all,
        [startDate]: activities,
      }));

      this.config.update((curr) => ({
        ...curr,
        lastSyncedAt: new Date().toISOString(),
      }));

      const settings = this.trainingSettings.settings();
      const resolved = activities.map((a) => resolveActivityTss(a, settings));
      const directTssCount = resolved.filter((r) => r.source === 'garmin-tss').length;
      const estimatedTssCount = resolved.filter((r) => r.isEstimated).length;
      const tssSummary =
        estimatedTssCount > 0
          ? `${directTssCount} Garmin TSS, ${estimatedTssCount} estimated`
          : `${directTssCount} with TSS`;
      this.statusMessage.set(
        `Synced ${activities.length} Garmin ${activities.length === 1 ? 'activity' : 'activities'} (${tssSummary}) for ${startDate} → ${endDate}.`,
      );
      return true;
    } catch (err) {
      this.lastError.set(this.formatFetchError(err));
      return false;
    } finally {
      this.isSyncing.set(false);
    }
  }

  /**
   * Pulls the last N days (default 90) of Garmin activities for PMC (CTL / ATL / TSB) analytics.
   * Requests up to 200 items at once and automatically walks backwards by endDate if the proxy
   * enforces a smaller page cap (e.g. 20 / 50 / 100), deduplicating by activityId.
   */
  async syncLast90Days(days = 90): Promise<boolean> {
    const cfg = this.config();
    if (!cfg.proxyUrl.trim() || !cfg.sharedSecret.trim()) {
      this.historyError.set('Garmin proxy address and shared secret are required.');
      return false;
    }

    const span = Math.max(7, Math.round(days));
    const endDate = getTodayLocalIso();
    const startDate = addDays(endDate, -(span - 1));

    this.isSyncingHistory.set(true);
    this.historyError.set(null);
    this.historyStatusMessage.set(null);

    try {
      const byId = new Map<string, GarminActivityRecord>();
      let currentEnd = endDate;
      const maxPages = 10;

      for (let page = 0; page < maxPages; page++) {
        const url = buildGarminProxyActivitiesUrl(cfg.proxyUrl, startDate, currentEnd, {
          start: 0,
          limit: 200,
        });
        const response = await fetch(url, {
          method: 'GET',
          headers: {
            Authorization: `Bearer ${cfg.sharedSecret.trim()}`,
            Accept: 'application/json',
          },
        });

        if (response.status === 401 || response.status === 403) {
          throw new Error('Garmin proxy rejected the shared secret (401/403).');
        }
        if (!response.ok) {
          const detail = await this.readErrorBody(response);
          throw new Error(`Garmin proxy request failed (${response.status}): ${detail}`);
        }

        const json = (await response.json()) as unknown;
        const batch = normalizeGarminActivities(json);

        let addedInPage = 0;
        let earliestDate = currentEnd;
        for (const act of batch) {
          if (act.date < startDate || act.date > endDate) continue;
          if (!byId.has(act.activityId)) {
            byId.set(act.activityId, act);
            addedInPage += 1;
          }
          if (act.date < earliestDate) {
            earliestDate = act.date;
          }
        }

        if (addedInPage === 0) break;
        if (!PAGE_CAP_HINTS.has(batch.length)) break;
        if (earliestDate <= startDate) break;

        currentEnd = earliestDate;
      }

      const activities = Array.from(byId.values()).sort((a, b) => b.date.localeCompare(a.date));
      const nowIso = new Date().toISOString();

      this.history90d.set({
        startDate,
        endDate,
        syncedAt: nowIso,
        activities,
      });

      this.config.update((curr) => ({
        ...curr,
        lastSyncedAt: nowIso,
      }));

      const settings = this.trainingSettings.settings();
      const resolved = activities.map((a) => resolveActivityTss(a, settings));
      const directCount = resolved.filter((r) => r.source === 'garmin-tss').length;
      const estCount = resolved.filter((r) => r.isEstimated).length;
      const tssInfo =
        estCount > 0
          ? `${directCount} direct TSS, ${estCount} estimated`
          : `${directCount} with TSS`;

      this.historyStatusMessage.set(
        `Pulled ${activities.length} Garmin ${activities.length === 1 ? 'activity' : 'activities'} (${tssInfo}) from ${startDate} → ${endDate}.`,
      );
      return true;
    } catch (err) {
      this.historyError.set(this.formatFetchError(err));
      return false;
    } finally {
      this.isSyncingHistory.set(false);
    }
  }

  clearHistory90d(): void {
    this.history90d.set(null);
    this.historyStatusMessage.set(null);
    this.historyError.set(null);
  }

  private async readErrorBody(res: Response): Promise<string> {
    try {
      const text = (await res.text()).trim();
      return text.slice(0, 180) || res.statusText || 'Unknown error';
    } catch {
      return res.statusText || 'Unknown error';
    }
  }

  private formatFetchError(err: unknown): string {
    if (err instanceof TypeError) {
      return 'Network/CORS error reaching your Garmin proxy. Check the proxy address and verify it sends Access-Control-Allow-Origin and Access-Control-Allow-Headers: Authorization.';
    }
    return err instanceof Error ? err.message : 'Garmin proxy sync failed.';
  }
}
