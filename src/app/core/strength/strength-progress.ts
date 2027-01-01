import { OneRepMaxMap } from './strength.models';
import { computeSessionE1RmFromRpe } from '../tracker/loading-calculator';
import { DayWorkoutSession } from '../tracker/workout-tracker.service';

export interface StrengthProgressPoint {
  dateIso: string; // YYYY-MM-DD
  timestampMs: number;
  label: string; // e.g. "M1 W2 D1" or "Manual" / "AMRAP"
  value: number; // 1RM or e1RM
  kind: 'stored' | 'session';
  source: 'manual' | 'amrap' | 'session';
  detail: string;
  tonnage?: number;
  historyIndex?: number;
}

export interface ExerciseProgressSummary {
  exerciseName: string;
  current1Rm: number | null;
  bestStored1Rm: number | null;
  bestSessionE1Rm: number | null;
  firstValue: number | null;
  latestValue: number | null;
  deltaValue: number | null;
  deltaPercent: number | null;
  sessionsLogged: number;
  totalTonnage: number;
  storedPoints: StrengthProgressPoint[];
  sessionPoints: StrengthProgressPoint[];
  combinedPoints: StrengthProgressPoint[];
}

export interface WeeklyTonnageBar {
  key: string; // e.g. "m1-w2"
  label: string; // e.g. "M1 W2"
  meso: number;
  week: number;
  tonnage: number;
  completedSets: number;
  sessionsCount: number;
}

function parseSessionKey(
  sessionKey: string,
): { meso: number; week: number; day: number } | null {
  const match = /^m(\d+)-w(\d+)-d(\d+)$/i.exec(sessionKey.trim());
  if (!match) return null;
  return {
    meso: Number(match[1]),
    week: Number(match[2]),
    day: Number(match[3]),
  };
}

function toDateIso(rawIso: string): string {
  if (!rawIso) return '1970-01-01';
  const parsed = Date.parse(rawIso);
  if (Number.isNaN(parsed)) return '1970-01-01';
  return new Date(parsed).toISOString().slice(0, 10);
}

function toTimestampMs(rawIso: string): number {
  const parsed = Date.parse(rawIso);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Collects every exercise name that has either a stored 1RM or logged completed workout sets.
 */
export function listTrackedExerciseNames(
  oneRepMaxes: OneRepMaxMap,
  sessions: Record<string, DayWorkoutSession>,
): string[] {
  const names = new Set<string>();
  for (const name of Object.keys(oneRepMaxes)) {
    if (oneRepMaxes[name]?.oneRepMax > 0) {
      names.add(name);
    }
  }
  for (const session of Object.values(sessions)) {
    for (const ex of Object.values(session.exercises ?? {})) {
      if (ex.sets?.some((s) => s.completed && s.weight > 0 && s.reps > 0)) {
        names.add(ex.exerciseName);
      }
    }
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b));
}

/**
 * Builds combined stored 1RM history + retroactive workout-session e1RM & tonnage series
 * for a single exercise.
 */
export function buildExerciseProgressSeries(
  exerciseName: string,
  oneRepMaxes: OneRepMaxMap,
  sessions: Record<string, DayWorkoutSession>,
): ExerciseProgressSummary {
  const record = oneRepMaxes[exerciseName];
  const storedPoints: StrengthProgressPoint[] = [];

  if (record) {
    const entries = record.history?.length
      ? record.history
      : record.oneRepMax > 0
        ? [
            {
              oneRepMax: record.oneRepMax,
              recordedAt: record.updatedAt,
              source: record.source,
              weight: record.lastAmrap?.weight,
              reps: record.lastAmrap?.reps,
            },
          ]
        : [];

    entries.forEach((entry, idx) => {
      if (!Number.isFinite(entry.oneRepMax) || entry.oneRepMax <= 0) return;
      const detail =
        entry.source === 'amrap' && entry.weight && entry.reps
          ? `AMRAP ${entry.weight} × ${entry.reps}${entry.rpe ? ` @ RPE ${entry.rpe}` : ''}`
          : entry.source === 'amrap'
            ? 'AMRAP 1RM'
            : 'Manual 1RM';
      storedPoints.push({
        dateIso: toDateIso(entry.recordedAt),
        timestampMs: toTimestampMs(entry.recordedAt),
        label: entry.source === 'amrap' ? 'AMRAP' : 'Manual',
        value: entry.oneRepMax,
        kind: 'stored',
        source: entry.source,
        detail,
        historyIndex: record.history?.length ? idx : undefined,
      });
    });
  }

  const sessionPoints: StrengthProgressPoint[] = [];
  let totalTonnage = 0;

  for (const session of Object.values(sessions)) {
    const parsedKey = parseSessionKey(session.sessionKey);
    const keyLabel = parsedKey
      ? `M${parsedKey.meso} W${parsedKey.week} D${parsedKey.day}`
      : session.sessionKey;

    for (const ex of Object.values(session.exercises ?? {})) {
      if (ex.exerciseName !== exerciseName) continue;
      const completed = (ex.sets ?? []).filter((s) => s.completed && s.weight > 0 && s.reps > 0);
      if (completed.length === 0) continue;

      let bestE1Rm = 0;
      let bestSet: { weight: number; reps: number; rpe: number } | null = null;
      let exTonnage = 0;

      for (const s of completed) {
        exTonnage += s.weight * s.reps;
        const e1Rm = computeSessionE1RmFromRpe(s.weight, s.reps, s.actualRpe);
        if (e1Rm > bestE1Rm) {
          bestE1Rm = e1Rm;
          bestSet = { weight: s.weight, reps: s.reps, rpe: s.actualRpe };
        }
      }

      totalTonnage += exTonnage;
      if (bestE1Rm > 0 && bestSet) {
        sessionPoints.push({
          dateIso: toDateIso(session.updatedAt),
          timestampMs: toTimestampMs(session.updatedAt),
          label: keyLabel,
          value: bestE1Rm,
          kind: 'session',
          source: 'session',
          detail: `${keyLabel}: ${bestSet.weight} × ${bestSet.reps} @ RPE ${bestSet.rpe}`,
          tonnage: Math.round(exTonnage),
        });
      }
    }
  }

  storedPoints.sort((a, b) => a.timestampMs - b.timestampMs);
  sessionPoints.sort((a, b) => a.timestampMs - b.timestampMs);

  const combinedPoints = [...storedPoints, ...sessionPoints].sort(
    (a, b) => a.timestampMs - b.timestampMs,
  );

  const primaryTrend = storedPoints.length >= 2 ? storedPoints : combinedPoints;
  const firstValue = primaryTrend.length > 0 ? primaryTrend[0].value : null;
  const latestValue =
    primaryTrend.length > 0 ? primaryTrend[primaryTrend.length - 1].value : null;
  const deltaValue =
    firstValue !== null && latestValue !== null && primaryTrend.length >= 2
      ? Math.round((latestValue - firstValue) * 10) / 10
      : null;
  const deltaPercent =
    deltaValue !== null && firstValue && firstValue > 0
      ? Math.round((deltaValue / firstValue) * 1000) / 10
      : null;

  return {
    exerciseName,
    current1Rm: record?.oneRepMax ?? null,
    bestStored1Rm:
      storedPoints.length > 0 ? Math.max(...storedPoints.map((p) => p.value)) : null,
    bestSessionE1Rm:
      sessionPoints.length > 0 ? Math.max(...sessionPoints.map((p) => p.value)) : null,
    firstValue,
    latestValue,
    deltaValue,
    deltaPercent,
    sessionsLogged: sessionPoints.length,
    totalTonnage: Math.round(totalTonnage),
    storedPoints,
    sessionPoints,
    combinedPoints,
  };
}

/**
 * Aggregates total completed working-set tonnage and sets per (Mesocycle, Week) across all lifts.
 */
export function buildWeeklyTonnageSeries(
  sessions: Record<string, DayWorkoutSession>,
): WeeklyTonnageBar[] {
  const buckets = new Map<string, WeeklyTonnageBar>();

  for (const session of Object.values(sessions)) {
    const parsed = parseSessionKey(session.sessionKey);
    if (!parsed) continue;
    let sessionTonnage = 0;
    let sessionSets = 0;

    for (const ex of Object.values(session.exercises ?? {})) {
      for (const s of ex.sets ?? []) {
        if (s.completed && s.weight > 0 && s.reps > 0) {
          sessionTonnage += s.weight * s.reps;
          sessionSets += 1;
        }
      }
    }

    if (sessionSets === 0) continue;

    const key = `m${parsed.meso}-w${parsed.week}`;
    const existing = buckets.get(key) ?? {
      key,
      label: `M${parsed.meso} W${parsed.week}`,
      meso: parsed.meso,
      week: parsed.week,
      tonnage: 0,
      completedSets: 0,
      sessionsCount: 0,
    };

    existing.tonnage += Math.round(sessionTonnage);
    existing.completedSets += sessionSets;
    existing.sessionsCount += 1;
    buckets.set(key, existing);
  }

  return Array.from(buckets.values()).sort((a, b) =>
    a.meso !== b.meso ? a.meso - b.meso : a.week - b.week,
  );
}
