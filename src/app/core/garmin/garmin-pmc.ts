import { addDays, ATL_TIME_CONSTANT, CTL_TIME_CONSTANT } from '../atp/atp-calculator';
import { TrainingSettings } from '../settings/training-settings.models';
import {
  GarminActivityRecord,
  TssEstimateContext,
  TssEstimateSource,
  getTodayLocalIso,
  resolveActivityTss,
} from './garmin-sync.models';

export type PmcSeedMode = 'auto-14d' | 'zero' | 'custom';

export interface PmcComputeOptions {
  /** Inclusive end date (defaults to today local ISO) */
  endDate?: string;
  /** Number of days in the window (default 90) */
  days?: number;
  /** How to initialize CTL/ATL before day 1 of the window */
  seedMode?: PmcSeedMode;
  /** Custom initial CTL/ATL used when seedMode === 'custom' */
  customSeedCtl?: number;
  customSeedAtl?: number;
}

export interface ActivityWithResolvedTss {
  activity: GarminActivityRecord;
  tss: number | null;
  source: TssEstimateSource;
  isEstimated: boolean;
}

export interface DailyPmcPoint {
  date: string;
  dayIndex: number;
  dailyTss: number;
  durationMinutes: number;
  activityCount: number;
  ctl: number;
  atl: number;
  tsb: number;
  activities: ActivityWithResolvedTss[];
}

export interface RollingWindowSummary {
  label: string;
  days: number;
  totalTss: number;
  avgDailyTss: number;
  avgWeeklyTss: number;
  totalMinutes: number;
  activityCount: number;
  activeDays: number;
}

export interface ModalityStats {
  modality: 'bike' | 'run' | 'strength' | 'other';
  label: string;
  sessions: number;
  totalMinutes: number;
  totalTss: number;
  /** Share of total endurance (bike + run + other) TSS in % */
  enduranceTssSharePercent: number;
}

export interface HrZoneSummary {
  zone: number;
  label: string;
  seconds: number;
  minutes: number;
  percent: number;
}

export interface FormZoneClassification {
  label: string;
  tone: 'fresh' | 'neutral' | 'optimal' | 'caution' | 'detraining';
}

export interface AcwrClassification {
  label: string;
  tone: 'low' | 'sweet' | 'caution' | 'high';
}

export interface GarminPmcAnalytics {
  startDate: string;
  endDate: string;
  days: number;
  seedCtl: number;
  seedAtl: number;
  dailySeries: DailyPmcPoint[];
  /** Current end-of-window metrics */
  currentCtl: number;
  currentAtl: number;
  currentTsb: number;
  /** Start-of-tomorrow freshness (CTL_today - ATL_today, same convention as ATP) */
  formZone: FormZoneClassification;
  /** 7-day CTL change (ramp rate, CTL points/week) */
  ctlDelta7d: number;
  ctlDelta28d: number;
  atlDelta7d: number;
  /** Peak CTL / ATL and lowest TSB in the window */
  peakCtl: { value: number; date: string };
  peakAtl: { value: number; date: string };
  lowestTsb: { value: number; date: string };
  /** Acute : Chronic Workload Ratio (ATL / CTL), null if CTL < 5 */
  acwr: number | null;
  acwrStatus: AcwrClassification;
  /** Foster training monotony & strain over the last 7 days */
  monotony7d: number | null;
  strain7d: number | null;
  /** Rolling 7d / 28d / 90d summaries */
  windows: {
    last7: RollingWindowSummary;
    last28: RollingWindowSummary;
    full: RollingWindowSummary;
  };
  /** Modality splits over the full window and last 28 days */
  modalities90d: ModalityStats[];
  modalities28d: ModalityStats[];
  bikeRunSplit90d: { bikePercent: number; runPercent: number; hasData: boolean };
  bikeRunSplit28d: { bikePercent: number; runPercent: number; hasData: boolean };
  /** Aggregated Garmin HR zones 1..5 across activities with HR zone data */
  hrZones: HrZoneSummary[];
  hrZoneActivityCount: number;
  /** Consistency & highlights */
  consistencyPercent: number;
  longestStreakDays: number;
  currentStreakDays: number;
  biggestDay: { date: string; tss: number; minutes: number } | null;
  biggestWeek: { startDate: string; endDate: string; tss: number; minutes: number } | null;
  /** TSS estimation source counts */
  sourceCounts: Record<TssEstimateSource, number>;
  /** All activities inside [startDate, endDate] sorted newest-first */
  activitiesInWindow: ActivityWithResolvedTss[];
}

const HR_ZONE_LABELS = ['Z1 Recovery', 'Z2 Endurance', 'Z3 Tempo', 'Z4 Threshold', 'Z5 VO2 Max'];

function round1(val: number): number {
  return Math.round(val * 10) / 10;
}

export function classifyFormZone(tsb: number): FormZoneClassification {
  if (tsb > 25) return { label: 'Transition / Detraining', tone: 'detraining' };
  if (tsb >= 5) return { label: 'Fresh / Race Ready', tone: 'fresh' };
  if (tsb >= -10) return { label: 'Neutral / Maintenance', tone: 'neutral' };
  if (tsb >= -30) return { label: 'Optimal Build', tone: 'optimal' };
  return { label: 'High Overload', tone: 'caution' };
}

export function classifyAcwr(acwr: number | null): AcwrClassification {
  if (acwr === null) return { label: 'Low Baseline', tone: 'low' };
  if (acwr < 0.8) return { label: 'Undertraining', tone: 'low' };
  if (acwr <= 1.3) return { label: 'Sweet Spot', tone: 'sweet' };
  if (acwr <= 1.5) return { label: 'Caution', tone: 'caution' };
  return { label: 'High Injury Risk', tone: 'high' };
}

function summarizeWindow(points: readonly DailyPmcPoint[], label: string): RollingWindowSummary {
  const days = points.length;
  let totalTss = 0;
  let totalMinutes = 0;
  let activityCount = 0;
  let activeDays = 0;

  for (const pt of points) {
    totalTss += pt.dailyTss;
    totalMinutes += pt.durationMinutes;
    activityCount += pt.activityCount;
    if (pt.activityCount > 0) activeDays++;
  }

  const avgDailyTss = days > 0 ? totalTss / days : 0;
  return {
    label,
    days,
    totalTss: Math.round(totalTss),
    avgDailyTss: round1(avgDailyTss),
    avgWeeklyTss: Math.round(avgDailyTss * 7),
    totalMinutes: Math.round(totalMinutes),
    activityCount,
    activeDays,
  };
}

function computeModalities(
  items: readonly ActivityWithResolvedTss[],
): {
  list: ModalityStats[];
  bikeRunSplit: { bikePercent: number; runPercent: number; hasData: boolean };
} {
  const buckets: Record<'bike' | 'run' | 'strength' | 'other', ModalityStats> = {
    bike: { modality: 'bike', label: 'Bike', sessions: 0, totalMinutes: 0, totalTss: 0, enduranceTssSharePercent: 0 },
    run: { modality: 'run', label: 'Run', sessions: 0, totalMinutes: 0, totalTss: 0, enduranceTssSharePercent: 0 },
    strength: { modality: 'strength', label: 'Strength', sessions: 0, totalMinutes: 0, totalTss: 0, enduranceTssSharePercent: 0 },
    other: { modality: 'other', label: 'Other', sessions: 0, totalMinutes: 0, totalTss: 0, enduranceTssSharePercent: 0 },
  };

  for (const item of items) {
    const b = buckets[item.activity.modality];
    b.sessions += 1;
    b.totalMinutes += item.activity.durationMinutes;
    if (item.tss !== null) {
      b.totalTss += item.tss;
    }
  }

  const enduranceTssSum = buckets.bike.totalTss + buckets.run.totalTss + buckets.other.totalTss;
  for (const key of ['bike', 'run', 'other'] as const) {
    buckets[key].enduranceTssSharePercent =
      enduranceTssSum > 0 ? Math.round((buckets[key].totalTss / enduranceTssSum) * 100) : 0;
  }

  const bikeRunSum = buckets.bike.totalTss + buckets.run.totalTss;
  const bikePercent = bikeRunSum > 0 ? Math.round((buckets.bike.totalTss / bikeRunSum) * 100) : 0;
  const runPercent = bikeRunSum > 0 ? 100 - bikePercent : 0;

  const list = (['bike', 'run', 'strength', 'other'] as const).map((k) => ({
    ...buckets[k],
    totalTss: Math.round(buckets[k].totalTss),
  }));

  return {
    list,
    bikeRunSplit: {
      bikePercent,
      runPercent,
      hasData: bikeRunSum > 0,
    },
  };
}

/**
 * Computes a complete 90-day (or N-day) Performance Management Chart (CTL / ATL / TSB)
 * and supporting training load analytics from Garmin activities.
 */
export function computeGarminPmcAnalytics(
  activities: readonly GarminActivityRecord[],
  context?: TssEstimateContext | TrainingSettings,
  options: PmcComputeOptions = {},
): GarminPmcAnalytics {
  const days = Math.max(7, Math.round(options.days ?? 90));
  const endDate = options.endDate ?? getTodayLocalIso();
  const startDate = addDays(endDate, -(days - 1));
  const seedMode: PmcSeedMode = options.seedMode ?? 'auto-14d';

  // Deduplicate by activityId and filter to [startDate, endDate]
  const dedupedMap = new Map<string, GarminActivityRecord>();
  for (const act of activities) {
    if (!act.date || act.date < startDate || act.date > endDate) continue;
    if (!dedupedMap.has(act.activityId)) {
      dedupedMap.set(act.activityId, act);
    }
  }

  const sourceCounts: Record<TssEstimateSource, number> = {
    'garmin-tss': 0,
    'hr-zones': 0,
    'pace-rtss': 0,
    'training-load': 0,
    none: 0,
  };

  const byDate = new Map<string, ActivityWithResolvedTss[]>();
  const resolvedAll: ActivityWithResolvedTss[] = [];

  for (const act of dedupedMap.values()) {
    const res = resolveActivityTss(act, context);
    sourceCounts[res.source] += 1;
    const item: ActivityWithResolvedTss = {
      activity: act,
      tss: res.tss,
      source: res.source,
      isEstimated: res.isEstimated,
    };
    resolvedAll.push(item);
    const list = byDate.get(act.date) ?? [];
    list.push(item);
    byDate.set(act.date, list);
  }

  resolvedAll.sort(
    (a, b) =>
      b.activity.date.localeCompare(a.activity.date) ||
      b.activity.durationMinutes - a.activity.durationMinutes,
  );

  // Determine initial CTL/ATL seed before startDate
  let seedCtl = 0;
  let seedAtl = 0;
  if (seedMode === 'custom') {
    seedCtl = Math.max(0, Number(options.customSeedCtl) || 0);
    seedAtl = Math.max(0, Number(options.customSeedAtl ?? seedCtl) || 0);
  } else if (seedMode === 'auto-14d') {
    const seedSpan = Math.min(14, days);
    let seedSum = 0;
    for (let i = 0; i < seedSpan; i++) {
      const d = addDays(startDate, i);
      const dayItems = byDate.get(d) ?? [];
      for (const it of dayItems) {
        if (it.tss !== null) seedSum += it.tss;
      }
    }
    const avgSeed = seedSpan > 0 ? seedSum / seedSpan : 0;
    seedCtl = round1(avgSeed);
    seedAtl = round1(avgSeed);
  }

  // Day-by-day PMC simulation matching ATP calculator (42d CTL, 7d ATL, TSB = CTL - ATL)
  let ctl = seedCtl;
  let atl = seedAtl;
  const dailySeries: DailyPmcPoint[] = [];

  let peakCtl = { value: round1(ctl), date: startDate };
  let peakAtl = { value: round1(atl), date: startDate };
  let lowestTsb = { value: round1(ctl - atl), date: startDate };
  let biggestDay: { date: string; tss: number; minutes: number } | null = null;

  let longestStreakDays = 0;
  let runningStreak = 0;

  for (let i = 0; i < days; i++) {
    const date = addDays(startDate, i);
    const dayItems = byDate.get(date) ?? [];
    let dailyTss = 0;
    let durationMinutes = 0;

    for (const item of dayItems) {
      durationMinutes += item.activity.durationMinutes;
      if (item.tss !== null) {
        dailyTss += item.tss;
      }
    }

    ctl = ctl + (dailyTss - ctl) / CTL_TIME_CONSTANT;
    atl = atl + (dailyTss - atl) / ATL_TIME_CONSTANT;
    const tsb = ctl - atl;

    const rCtl = round1(ctl);
    const rAtl = round1(atl);
    const rTsb = round1(tsb);
    const rDailyTss = round1(dailyTss);

    dailySeries.push({
      date,
      dayIndex: i,
      dailyTss: rDailyTss,
      durationMinutes,
      activityCount: dayItems.length,
      ctl: rCtl,
      atl: rAtl,
      tsb: rTsb,
      activities: dayItems,
    });

    if (rCtl >= peakCtl.value) peakCtl = { value: rCtl, date };
    if (rAtl >= peakAtl.value) peakAtl = { value: rAtl, date };
    if (rTsb <= lowestTsb.value) lowestTsb = { value: rTsb, date };

    if (dayItems.length > 0) {
      runningStreak += 1;
      if (runningStreak > longestStreakDays) longestStreakDays = runningStreak;
      if (!biggestDay || rDailyTss > biggestDay.tss) {
        biggestDay = { date, tss: Math.round(rDailyTss), minutes: durationMinutes };
      }
    } else {
      runningStreak = 0;
    }
  }

  // Current active streak ending on endDate (or yesterday if user hasn't trained today yet)
  let currentStreakDays = 0;
  let streakIdx = dailySeries.length - 1;
  if (streakIdx >= 0 && dailySeries[streakIdx].activityCount === 0) {
    streakIdx -= 1;
  }
  while (streakIdx >= 0 && dailySeries[streakIdx].activityCount > 0) {
    currentStreakDays += 1;
    streakIdx -= 1;
  }

  const last = dailySeries[dailySeries.length - 1];
  const prev7 = dailySeries[Math.max(0, dailySeries.length - 8)];
  const prev28 = dailySeries[Math.max(0, dailySeries.length - 29)];

  const currentCtl = last?.ctl ?? 0;
  const currentAtl = last?.atl ?? 0;
  const currentTsb = last?.tsb ?? 0;

  const ctlDelta7d = round1(currentCtl - (prev7?.ctl ?? currentCtl));
  const ctlDelta28d = round1(currentCtl - (prev28?.ctl ?? currentCtl));
  const atlDelta7d = round1(currentAtl - (prev7?.atl ?? currentAtl));

  const acwr = currentCtl >= 5 ? Math.round((currentAtl / currentCtl) * 100) / 100 : null;
  const acwrStatus = classifyAcwr(acwr);

  // Rolling windows
  const last7Points = dailySeries.slice(-7);
  const last28Points = dailySeries.slice(-28);

  // Foster Monotony & Strain (last 7 days)
  const last7Tss = last7Points.map((p) => p.dailyTss);
  const sum7 = last7Tss.reduce((s, v) => s + v, 0);
  const mean7 = last7Tss.length > 0 ? sum7 / last7Tss.length : 0;
  const variance7 =
    last7Tss.length > 0
      ? last7Tss.reduce((s, v) => s + (v - mean7) * (v - mean7), 0) / last7Tss.length
      : 0;
  const std7 = Math.sqrt(variance7);
  const monotony7d = std7 > 0.5 && mean7 > 0 ? Math.round((mean7 / std7) * 100) / 100 : null;
  const strain7d = monotony7d !== null ? Math.round(sum7 * monotony7d) : null;

  // Biggest rolling 7-day week
  let biggestWeek: { startDate: string; endDate: string; tss: number; minutes: number } | null =
    null;
  if (dailySeries.length >= 7) {
    for (let i = 6; i < dailySeries.length; i++) {
      let wTss = 0;
      let wMin = 0;
      for (let j = i - 6; j <= i; j++) {
        wTss += dailySeries[j].dailyTss;
        wMin += dailySeries[j].durationMinutes;
      }
      if (wTss > 0 && (!biggestWeek || wTss > biggestWeek.tss)) {
        biggestWeek = {
          startDate: dailySeries[i - 6].date,
          endDate: dailySeries[i].date,
          tss: Math.round(wTss),
          minutes: wMin,
        };
      }
    }
  }

  // Modalities (90d & 28d)
  const cutoff28 = last28Points[0]?.date ?? startDate;
  const resolved28d = resolvedAll.filter((r) => r.activity.date >= cutoff28);
  const mod90 = computeModalities(resolvedAll);
  const mod28 = computeModalities(resolved28d);

  // Aggregated HR Zones (1..5)
  const zoneSec = [0, 0, 0, 0, 0];
  let hrZoneActivityCount = 0;
  for (const item of resolvedAll) {
    const z = item.activity.hrTimeInZones;
    if (!z) continue;
    const tot = z.reduce((s, v) => s + Math.max(0, v), 0);
    if (tot <= 0) continue;
    hrZoneActivityCount += 1;
    for (let i = 0; i < 5; i++) {
      zoneSec[i] += Math.max(0, z[i]);
    }
  }
  const totalZoneSec = zoneSec.reduce((s, v) => s + v, 0);
  const hrZones: HrZoneSummary[] = zoneSec.map((sec, idx) => ({
    zone: idx + 1,
    label: HR_ZONE_LABELS[idx],
    seconds: Math.round(sec),
    minutes: Math.round(sec / 60),
    percent: totalZoneSec > 0 ? Math.round((sec / totalZoneSec) * 1000) / 10 : 0,
  }));

  const fullSummary = summarizeWindow(dailySeries, `Last ${days} Days`);
  const consistencyPercent = days > 0 ? Math.round((fullSummary.activeDays / days) * 100) : 0;

  return {
    startDate,
    endDate,
    days,
    seedCtl,
    seedAtl,
    dailySeries,
    currentCtl,
    currentAtl,
    currentTsb,
    formZone: classifyFormZone(currentTsb),
    ctlDelta7d,
    ctlDelta28d,
    atlDelta7d,
    peakCtl,
    peakAtl,
    lowestTsb,
    acwr,
    acwrStatus,
    monotony7d,
    strain7d,
    windows: {
      last7: summarizeWindow(last7Points, 'Last 7 Days'),
      last28: summarizeWindow(last28Points, 'Last 28 Days'),
      full: fullSummary,
    },
    modalities90d: mod90.list,
    modalities28d: mod28.list,
    bikeRunSplit90d: mod90.bikeRunSplit,
    bikeRunSplit28d: mod28.bikeRunSplit,
    hrZones,
    hrZoneActivityCount,
    consistencyPercent,
    longestStreakDays,
    currentStreakDays,
    biggestDay,
    biggestWeek,
    sourceCounts,
    activitiesInWindow: resolvedAll,
  };
}
