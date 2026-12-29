import { DistanceUnit, TrainingSettings } from '../settings/training-settings.models';
import { WorkoutModality } from '../weekly-plan/weekly-plan.models';

export interface GarminProxyConfig {
  proxyUrl: string;
  sharedSecret: string;
  lastSyncedAt: string | null;
}

export type TssEstimateSource =
  | 'garmin-tss'
  | 'hr-zones'
  | 'pace-rtss'
  | 'training-load'
  | 'none';

export interface GarminActivityRecord {
  activityId: string;
  activityName: string;
  /** Local ISO date YYYY-MM-DD (e.g. "2026-12-20") */
  date: string;
  rawTypeKey: string;
  modality: WorkoutModality | 'other';
  durationMinutes: number;
  durationSeconds?: number;
  trainingStressScore: number | null;
  /** Seconds spent in Garmin HR zones 1..5 (`hrTimeInZone_1`..`hrTimeInZone_5`) */
  hrTimeInZones?: [number, number, number, number, number] | null;
  /** Average speed in meters/second (from Garmin `averageSpeed` or `distance / duration`) */
  averageSpeedMs?: number | null;
  /** Garmin Firstbeat EPOC `activityTrainingLoad` */
  activityTrainingLoad?: number | null;
}

export interface ResolvedActivityTss {
  tss: number | null;
  source: TssEstimateSource;
  isEstimated: boolean;
}

export interface TssEstimateContext {
  distanceUnit: DistanceUnit;
  thresholdPaceSeconds: number;
}

export type TssComplianceStatus = 'on-target' | 'off-target';

export interface MatchedWorkoutGarminResult {
  activities: GarminActivityRecord[];
  /** Sum of direct or estimated TSS across matched activities, or null if unavailable */
  completedTss: number | null;
  /** True when at least one matched activity used an estimated TSS (hrTSS / rTSS / load) */
  hasEstimatedTss: boolean;
  /** Breakdown sources for tooltip display */
  tssSources: TssEstimateSource[];
  completedMinutes: number;
  /** Relative difference (completedTss - plannedTss) / plannedTss when both exist */
  percentDelta: number | null;
  /** Green ('on-target') when within ±20% (or strength/no TSS target), Red ('off-target') when off by > 20% */
  status: TssComplianceStatus;
}

/**
 * % LTHR 5-zone hrTSS rates (TSS per hour) matching Friel / TrainingPeaks zones:
 *   Z1 Recovery = 30, Z2 Endurance = 52, Z3 Tempo = 72, Z4 Threshold = 92, Z5 VO2 Max = 117
 */
export const HR_LTHR_ZONE_TSS_PER_HOUR: readonly [number, number, number, number, number] = [
  30, 52, 72, 92, 117,
];

export const GARMIN_TRAINING_LOAD_TO_TSS_FACTOR = 0.65;

export const GARMIN_ACTIVITIES_PATH =
  '/activitylist-service/activities/search/activities';

export function createDefaultGarminConfig(): GarminProxyConfig {
  return {
    proxyUrl: '',
    sharedSecret: '',
    lastSyncedAt: null,
  };
}

/**
 * Builds the Garmin proxy request URL keeping Garmin's exact activities path:
 *   <proxy>/activitylist-service/activities/search/activities?startDate=YYYY-MM-DD&endDate=YYYY-MM-DD
 */
export function buildGarminProxyActivitiesUrl(
  proxyUrl: string,
  startDate: string,
  endDate: string,
  options?: { start?: number; limit?: number },
): string {
  const trimmed = proxyUrl.trim().replace(/\/+$/, '');
  const endpoint = trimmed.toLowerCase().endsWith(GARMIN_ACTIVITIES_PATH)
    ? trimmed
    : `${trimmed}${GARMIN_ACTIVITIES_PATH}`;
  const params = new URLSearchParams({ startDate, endDate });
  if (options?.start !== undefined) {
    params.set('start', String(options.start));
  }
  if (options?.limit !== undefined) {
    params.set('limit', String(options.limit));
  }
  const sep = endpoint.includes('?') ? '&' : '?';
  return `${endpoint}${sep}${params.toString()}`;
}

/**
 * Maps Garmin Connect activityType.typeKey (e.g. "road_biking", "treadmill_running", "strength_training")
 * into our Weekly Plan WorkoutModality.
 */
export function mapGarminTypeToModality(typeKey: string): WorkoutModality | 'other' {
  const key = (typeKey || '').toLowerCase();
  if (
    key.includes('cycl') ||
    key.includes('bik') ||
    key.includes('ride') ||
    key.includes('spin')
  ) {
    return 'bike';
  }
  if (key.includes('run') || key.includes('jog') || key.includes('track')) {
    return 'run';
  }
  if (
    key.includes('strength') ||
    key.includes('weight') ||
    key.includes('fitness_equipment') ||
    key.includes('gym')
  ) {
    return 'strength';
  }
  return 'other';
}

/**
 * Extracts YYYY-MM-DD from Garmin's startTimeLocal / startTimeGMT fields (e.g. "2026-12-20 07:30:00").
 */
export function extractGarminDate(raw: Record<string, unknown>): string {
  const candidates = [raw['startTimeLocal'], raw['startTimeGMT'], raw['date']];
  for (const c of candidates) {
    if (typeof c === 'string') {
      const match = c.match(/^(\d{4}-\d{2}-\d{2})/);
      if (match) return match[1];
    }
  }
  return '';
}

/**
 * Normalizes raw Garmin activitylist-service JSON objects into GarminActivityRecord items.
 */
export function normalizeGarminActivities(payload: unknown): GarminActivityRecord[] {
  const list = Array.isArray(payload)
    ? payload
    : payload &&
        typeof payload === 'object' &&
        Array.isArray((payload as { activities?: unknown[] }).activities)
      ? (payload as { activities: unknown[] }).activities
      : [];

  const results: GarminActivityRecord[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const raw = item as Record<string, unknown>;
    const date = extractGarminDate(raw);
    if (!date) continue;

    const activityTypeObj =
      raw['activityType'] && typeof raw['activityType'] === 'object'
        ? (raw['activityType'] as Record<string, unknown>)
        : null;
    const rawTypeKey =
      (typeof activityTypeObj?.['typeKey'] === 'string' && activityTypeObj['typeKey']) ||
      (typeof raw['activityTypeKey'] === 'string' && raw['activityTypeKey']) ||
      (typeof raw['typeKey'] === 'string' && raw['typeKey']) ||
      '';

    const tssVal = parseNullableNumber(raw['trainingStressScore']);
    const parsedTss = tssVal !== null ? Math.round(tssVal * 10) / 10 : null;

    const durSecRaw = Number(raw['duration'] ?? raw['movingDuration'] ?? 0);
    const durationSeconds = Number.isFinite(durSecRaw) && durSecRaw > 0 ? Math.round(durSecRaw) : 0;
    const durationMinutes = durationSeconds > 0 ? Math.round(durationSeconds / 60) : 0;

    // Extract Garmin hrTimeInZone_1 .. hrTimeInZone_5 (seconds)
    const z1 = parseNullableNumber(raw['hrTimeInZone_1']) ?? 0;
    const z2 = parseNullableNumber(raw['hrTimeInZone_2']) ?? 0;
    const z3 = parseNullableNumber(raw['hrTimeInZone_3']) ?? 0;
    const z4 = parseNullableNumber(raw['hrTimeInZone_4']) ?? 0;
    const z5 = parseNullableNumber(raw['hrTimeInZone_5']) ?? 0;
    const hasHrZones = z1 + z2 + z3 + z4 + z5 > 0;
    const hrTimeInZones: [number, number, number, number, number] | null = hasHrZones
      ? [
          Math.max(0, z1),
          Math.max(0, z2),
          Math.max(0, z3),
          Math.max(0, z4),
          Math.max(0, z5),
        ]
      : null;

    let averageSpeedMs = parseNullableNumber(raw['averageSpeed']);
    if (averageSpeedMs === null) {
      const distM = parseNullableNumber(raw['distance']);
      if (distM !== null && distM > 0 && durationSeconds > 0) {
        averageSpeedMs = distM / durationSeconds;
      }
    }

    const loadVal = parseNullableNumber(raw['activityTrainingLoad']);
    const activityTrainingLoad = loadVal !== null && loadVal > 0 ? Math.round(loadVal * 10) / 10 : null;

    results.push({
      activityId: String(raw['activityId'] ?? `${date}-${rawTypeKey}-${results.length}`),
      activityName:
        typeof raw['activityName'] === 'string' && raw['activityName'].trim()
          ? raw['activityName'].trim()
          : rawTypeKey || 'Garmin Activity',
      date,
      rawTypeKey,
      modality: mapGarminTypeToModality(rawTypeKey),
      durationMinutes,
      durationSeconds,
      trainingStressScore: parsedTss,
      hrTimeInZones,
      averageSpeedMs,
      activityTrainingLoad,
    });
  }

  return results;
}

/**
 * Resolves an activity's effective TSS using the fallback chain:
 *   1. Direct Garmin `trainingStressScore`
 *   2. Zone-weighted hrTSS from Garmin `hrTimeInZone_1..5` (calibrated for % LTHR zones)
 *   3. Pace-based rTSS for runs (using `averageSpeed` & Settings Threshold Pace)
 *   4. `0.65 × activityTrainingLoad` last-resort fallback
 *
 * For strength workouts without a direct `trainingStressScore`, returns null so strength cards
 * keep clean duration tracking and don't skew weekly endurance TSS totals.
 */
export function resolveActivityTss(
  activity: GarminActivityRecord,
  context?: TssEstimateContext | TrainingSettings,
): ResolvedActivityTss {
  if (activity.trainingStressScore !== null && activity.trainingStressScore > 0) {
    return {
      tss: Math.round(activity.trainingStressScore * 10) / 10,
      source: 'garmin-tss',
      isEstimated: false,
    };
  }

  if (activity.modality === 'strength') {
    return { tss: null, source: 'none', isEstimated: false };
  }

  // 2. hrTimeInZone_1..5 (% LTHR zone-weighted hrTSS)
  if (activity.hrTimeInZones) {
    const totalSec = activity.hrTimeInZones.reduce((s, v) => s + Math.max(0, v), 0);
    if (totalSec > 0) {
      let hrTss = 0;
      for (let i = 0; i < 5; i++) {
        hrTss += (Math.max(0, activity.hrTimeInZones[i]) / 3600) * HR_LTHR_ZONE_TSS_PER_HOUR[i];
      }
      return {
        tss: Math.round(hrTss * 10) / 10,
        source: 'hr-zones',
        isEstimated: true,
      };
    }
  }

  // 3. Pace-based rTSS for runs
  if (activity.modality === 'run' && context) {
    const distanceUnit = context.distanceUnit;
    const thresholdPaceSeconds =
      'enduranceMaxes' in context
        ? context.enduranceMaxes.thresholdPaceSeconds
        : context.thresholdPaceSeconds;
    const avgSpeed = activity.averageSpeedMs ?? null;
    const durSec = activity.durationSeconds ?? activity.durationMinutes * 60;

    if (avgSpeed !== null && avgSpeed > 0 && durSec > 0 && thresholdPaceSeconds > 0) {
      const metersPerUnit = distanceUnit === 'km' ? 1000 : 1609.344;
      const thresholdSpeedMs = metersPerUnit / thresholdPaceSeconds;
      const intensityFactor = Math.min(1.35, Math.max(0.35, avgSpeed / thresholdSpeedMs));
      const rTss = (durSec / 3600) * intensityFactor * intensityFactor * 100;
      return {
        tss: Math.round(rTss * 10) / 10,
        source: 'pace-rtss',
        isEstimated: true,
      };
    }
  }

  // 4. Last-resort fallback: 0.65 * Garmin activityTrainingLoad
  if (activity.activityTrainingLoad !== null && activity.activityTrainingLoad !== undefined && activity.activityTrainingLoad > 0) {
    return {
      tss: Math.round(activity.activityTrainingLoad * GARMIN_TRAINING_LOAD_TO_TSS_FACTOR * 10) / 10,
      source: 'training-load',
      isEstimated: true,
    };
  }

  return { tss: null, source: 'none', isEstimated: false };
}

export function formatTssSourceLabel(source: TssEstimateSource): string {
  switch (source) {
    case 'garmin-tss':
      return 'Garmin TSS';
    case 'hr-zones':
      return 'hrTSS (% LTHR zones)';
    case 'pace-rtss':
      return 'rTSS (pace)';
    case 'training-load':
      return 'est. from Garmin Load';
    default:
      return 'no TSS';
  }
}

/**
 * Matches synced Garmin activities for a specific day + workout modality and determines
 * green ('on-target') vs red ('off-target', > 20% off planned TSS).
 */
export function matchWorkoutWithGarmin(
  date: string,
  modality: WorkoutModality,
  plannedTss: number | null,
  activities: readonly GarminActivityRecord[],
  context?: TssEstimateContext | TrainingSettings,
): MatchedWorkoutGarminResult | null {
  const matched = activities.filter((a) => a.date === date && a.modality === modality);
  if (matched.length === 0) {
    return null;
  }

  const resolved = matched.map((a) => resolveActivityTss(a, context));
  const validTss = resolved.filter((r): r is ResolvedActivityTss & { tss: number } => r.tss !== null);

  const completedTss =
    validTss.length > 0 ? Math.round(validTss.reduce((sum, r) => sum + r.tss, 0)) : null;
  const hasEstimatedTss = validTss.some((r) => r.isEstimated);
  const tssSources = Array.from(new Set(validTss.map((r) => r.source)));

  const completedMinutes = matched.reduce((sum, a) => sum + a.durationMinutes, 0);

  let percentDelta: number | null = null;
  let status: TssComplianceStatus = 'on-target';

  if (plannedTss !== null && plannedTss > 0 && completedTss !== null) {
    const ratioDiff = (completedTss - plannedTss) / plannedTss;
    percentDelta = Math.round(ratioDiff * 100);
    status = Math.abs(ratioDiff) > 0.2 ? 'off-target' : 'on-target';
  }

  return {
    activities: matched,
    completedTss,
    hasEstimatedTss,
    tssSources,
    completedMinutes,
    percentDelta,
    status,
  };
}

function parseNullableNumber(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string' && val.trim() !== '' && Number.isFinite(Number(val))) {
    return Number(val);
  }
  return null;
}

/**
 * Picks the default week startDate on Weekly Plan:
 * - Current week containing `todayIso` (`startDate <= todayIso <= endDate`)
 * - Or the next available week if `todayIso` is before the plan start date (or in a gap)
 * - Or the last week if `todayIso` is past the end of the plan.
 */
export function pickDefaultWeekStartDate(
  weeks: readonly { startDate: string; endDate: string }[],
  todayIso: string,
): string {
  if (weeks.length === 0) return '';

  const current = weeks.find((w) => w.startDate <= todayIso && todayIso <= w.endDate);
  if (current) return current.startDate;

  const nextAvailable = weeks.find((w) => w.startDate >= todayIso);
  if (nextAvailable) return nextAvailable.startDate;

  return weeks[weeks.length - 1].startDate;
}

export function getTodayLocalIso(now: Date = new Date()): string {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}
