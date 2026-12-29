export type ExerciseType = 'core' | 'pull' | 'push' | 'upper' | 'lower' | (string & {});

import {
  DEFAULT_STRENGTH_FATIGUE_DECAY,
  StrengthFatigueDecayPercents,
} from '../settings/training-settings.models';

export interface ExerciseDefinition {
  name: string;
  equipment: string;
  types: ExerciseType[];
  primaryMuscles: string[];
  secondaryMuscles: string[];
}

export type IntensityMode = 'percentage' | 'rpe';

export type ExerciseTier = 'primary' | 'secondary' | 'accessory' | 'custom';

/**
 * A single resolved or custom set line inside an exercise.
 */
export interface StrengthSetRow {
  id: string;
  setCount: number;
  reps: number;
  /** Optional upper rep bound for double-progression accessories (e.g. 8–12) */
  maxReps?: number;
  intensityMode: IntensityMode;
  intensityValue: number;
  isAmrap: boolean;
}

export interface DoubleProgressionConfig {
  sets: number;
  minReps: number;
  maxReps: number;
  targetRpe: number;
}

export interface TierExerciseModifiers {
  /** Percentage offset applied to non-AMRAP sets (e.g. -2.5 for Deadlift). AMRAP sets stay unchanged. */
  percentOffset: number;
  /** Set count offset applied to non-AMRAP sets (e.g. -1 removes 1 non-AMRAP set). AMRAP sets stay unchanged. */
  setOffset: number;
}

export interface StrengthExerciseEntry {
  id: string;
  exerciseName: string;
  tier: ExerciseTier;
  /** Optional modifiers for primary/secondary exercises (e.g. Deadlift -2.5%, -1 non-AMRAP set) */
  tierModifiers?: TierExerciseModifiers;
  /** Used when tier === 'accessory' (constant across mesocycles) */
  accessoryConfig?: DoubleProgressionConfig;
  /** Used when tier === 'custom' (manual per-set rows) */
  customSetRows?: StrengthSetRow[];
  notes?: string;
}

export interface StrengthDayTemplate {
  dayNumber: 1 | 2 | 3 | 4;
  label: string;
  exercises: StrengthExerciseEntry[];
}

export interface MesocycleSetSpec {
  percent: number;
  isAmrap: boolean;
}

export interface MesocycleWeekConfig {
  weekNumber: 1 | 2 | 3 | 4;
  reps: number;
  /** Per-set percentages with optional AMRAP flag (e.g. 75+, 60, 60) */
  setSpecs: MesocycleSetSpec[];
}

export interface MesocycleConfig {
  mesocycleNumber: number;
  reps: number;
  weeks: MesocycleWeekConfig[];
}

export interface TierProgressionConfig {
  startReps: number;
  endReps: number;
  defaultSets: number;
  mesocycles: MesocycleConfig[];
}

export interface StrengthProgramConfig {
  days: StrengthDayTemplate[];
  primaryProgression: TierProgressionConfig;
  secondaryProgression: TierProgressionConfig;
}

export interface OneRepMaxRecord {
  exerciseName: string;
  oneRepMax: number;
  updatedAt: string;
  source: 'manual' | 'amrap';
  lastAmrap?: {
    weight: number;
    reps: number;
  };
}

export type OneRepMaxMap = Record<string, OneRepMaxRecord>;

export interface VolumeContribution {
  dayNumber: 1 | 2 | 3 | 4;
  exerciseName: string;
  sets: number;
  role?: 'primary' | 'secondary';
}

export interface VolumeTallyItem {
  name: string;
  sets: number;
  days: number;
  contributions: VolumeContribution[];
}

export interface WeeklyVolumeSummary {
  totalSets: number;
  byType: VolumeTallyItem[];
  byMuscle: VolumeTallyItem[];
}

/**
 * Epley 1RM formula:
 *   e1RM = weight * (1 + reps / 30)   for reps > 1
 *   e1RM = weight                     for reps === 1
 */
export function calculateEpley1Rm(weight: number, reps: number): number {
  if (!Number.isFinite(weight) || !Number.isFinite(reps) || weight <= 0 || reps <= 0) {
    return 0;
  }
  if (reps === 1) {
    return roundToHalf(weight);
  }
  return roundToHalf(weight * (1 + reps / 30));
}

/**
 * Inverse Epley percentage of 1RM for a given target reps and RPE (RIR = 10 - RPE):
 *   effectiveReps = reps + (10 - rpe)
 *   %1RM = 100 / (1 + effectiveReps / 30)
 */
export function inverseEpleyPercent(reps: number, rpe: number): number {
  if (!Number.isFinite(reps) || !Number.isFinite(rpe) || reps <= 0) {
    return 0;
  }
  const rir = Math.max(0, 10 - Math.min(10, Math.max(4, rpe)));
  const effectiveReps = reps + rir;
  if (effectiveReps <= 1) {
    return 100;
  }
  return round1(100 / (1 + effectiveReps / 30));
}

/**
 * Calculates working weight from a stored 1RM and percentage (rounded to nearest 2.5).
 */
export function calculateWeightFromPercent(oneRepMax: number, percent: number): number {
  if (!Number.isFinite(oneRepMax) || !Number.isFinite(percent) || oneRepMax <= 0 || percent <= 0) {
    return 0;
  }
  const raw = oneRepMax * (percent / 100);
  return Math.round(raw / 2.5) * 2.5;
}

/**
 * Approximates working weight from a stored 1RM, target reps, and RPE using inverse Epley.
 */
export function estimateWeightFromRpe(oneRepMax: number, reps: number, rpe: number): number {
  if (!Number.isFinite(oneRepMax) || oneRepMax <= 0 || reps <= 0 || rpe <= 0) {
    return 0;
  }
  const pct = inverseEpleyPercent(reps, rpe);
  return calculateWeightFromPercent(oneRepMax, pct);
}

/**
 * Parses a comma/space-separated percentage string where a `+` marks an AMRAP set.
 * Examples:
 *   "75+, 60, 60" -> [{ percent: 75, isAmrap: true }, { percent: 60, isAmrap: false }, { percent: 60, isAmrap: false }]
 *   "67, 70, 75+" -> [{ percent: 67, isAmrap: false }, { percent: 70, isAmrap: false }, { percent: 75, isAmrap: true }]
 */
export function parseSetPercentages(raw: string): MesocycleSetSpec[] {
  const tokens = raw
    .split(/[,\s]+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);

  const specs: MesocycleSetSpec[] = [];
  for (const token of tokens) {
    const isAmrap = token.includes('+');
    const numericText = token.replace(/[%+]/g, '');
    const value = Number(numericText);
    if (Number.isFinite(value) && value >= 20 && value <= 120) {
      specs.push({
        percent: round1(value),
        isAmrap,
      });
    }
  }
  return specs;
}

/**
 * Formats per-set specs back into a clean editable string (e.g. "75+, 60, 60").
 */
export function formatSetPercentages(specs: readonly MesocycleSetSpec[]): string {
  return specs.map((s) => `${s.percent}${s.isAmrap ? '+' : ''}`).join(', ');
}

/**
 * Returns the per-set fatigue decay percentage (δ) for a given rep target:
 *   1–3 reps -> reps1To3 (default 0.5%)
 *   4–7 reps -> reps4To7 (default 1.5%)
 *   8+  reps -> reps8Plus (default 2.25%)
 */
export function getFatigueDecayPercentForReps(
  reps: number,
  decay: StrengthFatigueDecayPercents = DEFAULT_STRENGTH_FATIGUE_DECAY,
): number {
  if (reps <= 3) return Math.max(0, Number(decay.reps1To3) || 0);
  if (reps <= 7) return Math.max(0, Number(decay.reps4To7) || 0);
  return Math.max(0, Number(decay.reps8Plus) || 0);
}

/**
 * Multi-set straight-set intensity formula so the FINAL set lands at `targetFinalSetRpe`:
 *   %1RM = (1 - δ)^(setCount - 1) × inverseEpleyPercent(reps, targetFinalSetRpe)
 */
export function calculateMultiSetPercent(
  reps: number,
  targetFinalSetRpe: number,
  setCount: number,
  decay: StrengthFatigueDecayPercents = DEFAULT_STRENGTH_FATIGUE_DECAY,
): number {
  const basePct = inverseEpleyPercent(reps, targetFinalSetRpe);
  const sets = Math.max(1, Math.round(setCount));
  const delta = Math.min(20, getFatigueDecayPercentForReps(reps, decay)) / 100;
  return round1(basePct * Math.pow(1 - delta, sets - 1));
}

/**
 * Inverse of `inverseEpleyPercent`: given reps and %1RM, computes implied single-set RPE.
 *   RPE = 10 + reps - 30 * (100 / percent - 1)
 */
export function estimateRpeFromPercent(reps: number, percent: number): number {
  if (!Number.isFinite(reps) || !Number.isFinite(percent) || reps <= 0 || percent <= 0) {
    return 0;
  }
  return round1(10 + reps - 30 * (100 / percent - 1));
}

function formatRpeToken(rpe: number): string {
  if (!Number.isFinite(rpe)) return '—';
  if (rpe > 10.05) return '>10';
  if (rpe < 4) return '<4';
  const r = round1(rpe);
  return Number.isInteger(r) ? String(r) : r.toFixed(1);
}

/**
 * Formats the implied RPE label shown under W1–W4 in the mesocycle editor
 * directly from the week's reps and configured set percentages:
 * - Uniform straight sets (no AMRAP): accounts for multi-set fatigue decay (1 - δ)^(sets - 1)
 *   so the displayed RPE matches the target final-set RPE (e.g. "RPE 6.5", "RPE 8").
 * - Weeks containing AMRAP (+) sets: shows un-decayed AMRAP RPE with `+`, plus backoff/other
 *   set RPE if present (e.g. "9.5+ / 6").
 * - Varying non-AMRAP sets: shows range from min to max set RPE (e.g. "RPE 6–8.5").
 */
export function formatWeekRpeHint(
  reps: number,
  setSpecs: readonly MesocycleSetSpec[],
  fatigueDecay: StrengthFatigueDecayPercents = DEFAULT_STRENGTH_FATIGUE_DECAY,
): string {
  if (!Number.isFinite(reps) || reps <= 0 || setSpecs.length === 0) {
    return '—';
  }

  const amrapSets = setSpecs.filter((s) => s.isAmrap);
  const regularSets = setSpecs.filter((s) => !s.isAmrap);

  if (amrapSets.length > 0) {
    const topAmrapPct = Math.max(...amrapSets.map((s) => s.percent));
    const amrapLabel = `${formatRpeToken(estimateRpeFromPercent(reps, topAmrapPct))}+`;
    if (regularSets.length === 0) {
      return `RPE ${amrapLabel}`;
    }
    const minRegPct = Math.min(...regularSets.map((s) => s.percent));
    const maxRegPct = Math.max(...regularSets.map((s) => s.percent));
    const minRegLabel = formatRpeToken(estimateRpeFromPercent(reps, minRegPct));
    const maxRegLabel = formatRpeToken(estimateRpeFromPercent(reps, maxRegPct));
    const regLabel = minRegLabel === maxRegLabel ? minRegLabel : `${minRegLabel}–${maxRegLabel}`;
    return `${amrapLabel} / ${regLabel}`;
  }

  const firstPct = setSpecs[0].percent;
  const allEqual = setSpecs.every((s) => Math.abs(s.percent - firstPct) < 0.05);

  if (allEqual) {
    const delta = Math.min(20, getFatigueDecayPercentForReps(reps, fatigueDecay)) / 100;
    const decayFactor = Math.pow(1 - delta, Math.max(0, setSpecs.length - 1));
    const effectiveFinalPct = decayFactor > 0 ? firstPct / decayFactor : firstPct;
    return `RPE ${formatRpeToken(estimateRpeFromPercent(reps, effectiveFinalPct))}`;
  }

  const minPct = Math.min(...setSpecs.map((s) => s.percent));
  const maxPct = Math.max(...setSpecs.map((s) => s.percent));
  const minLabel = formatRpeToken(estimateRpeFromPercent(reps, minPct));
  const maxLabel = formatRpeToken(estimateRpeFromPercent(reps, maxPct));
  return minLabel === maxLabel ? `RPE ${minLabel}` : `RPE ${minLabel}–${maxLabel}`;
}

/**
 * Pre-fills a single 4-week mesocycle using Inverse Epley with multi-set fatigue decay:
 *   Week 1 -> RPE 6.5 (decayed by (1 - δ)^(sets - 1) so final set hits RPE 6.5)
 *   Week 2 -> RPE 7.5 (decayed by (1 - δ)^(sets - 1) so final set hits RPE 7.5)
 *   Week 3 -> RPE 8   (decayed by (1 - δ)^(sets - 1) so final set hits RPE 8)
 *   Week 4 -> AMRAP at RPE 9.5 (+) (no decay) followed by 2 backoff sets at RPE 6 (no decay)
 */
export function buildMesocycleFromReps(
  mesocycleNumber: number,
  reps: number,
  defaultSets = 3,
  fatigueDecay: StrengthFatigueDecayPercents = DEFAULT_STRENGTH_FATIGUE_DECAY,
): MesocycleConfig {
  const clampedReps = Math.max(1, Math.round(reps));
  const setCount = Math.min(12, Math.max(1, Math.round(defaultSets)));
  const buildRpes: readonly [1 | 2 | 3, number][] = [
    [1, 6.5],
    [2, 7.5],
    [3, 8],
  ];

  const weeks: MesocycleWeekConfig[] = buildRpes.map(([wk, rpe]) => {
    const pct = calculateMultiSetPercent(clampedReps, rpe, setCount, fatigueDecay);
    const setSpecs: MesocycleSetSpec[] = Array.from({ length: setCount }, () => ({
      percent: pct,
      isAmrap: false,
    }));
    return {
      weekNumber: wk,
      reps: clampedReps,
      setSpecs,
    };
  });

  const amrapPct = inverseEpleyPercent(clampedReps, 9.5);
  const backoffPct = inverseEpleyPercent(clampedReps, 6);
  weeks.push({
    weekNumber: 4,
    reps: clampedReps,
    setSpecs: [
      { percent: amrapPct, isAmrap: true },
      { percent: backoffPct, isAmrap: false },
      { percent: backoffPct, isAmrap: false },
    ],
  });

  return {
    mesocycleNumber,
    reps: clampedReps,
    weeks,
  };
}

/**
 * Generates K mesocycles stepping linearly from startReps down to endReps,
 * pre-filling Weeks 1–4 via Inverse Epley (6.5 / 7.5 / 8 with multi-set decay, W4 9.5+ & 2×6).
 */
export function buildTierMesocycles(
  mesocycleCount: number,
  startReps: number,
  endReps: number,
  defaultSets = 3,
  fatigueDecay: StrengthFatigueDecayPercents = DEFAULT_STRENGTH_FATIGUE_DECAY,
): MesocycleConfig[] {
  const count = Math.max(1, Math.round(mesocycleCount));
  const start = Math.max(1, Math.round(startReps));
  const end = Math.max(1, Math.round(endReps));

  return Array.from({ length: count }, (_, idx) => {
    const t = count === 1 ? 0 : idx / (count - 1);
    const reps = Math.max(1, Math.round(start + (end - start) * t));
    return buildMesocycleFromReps(idx + 1, reps, defaultSets, fatigueDecay);
  });
}

/**
 * Applies per-exercise non-AMRAP modifiers (percentOffset, setOffset) to a week's setSpecs.
 * AMRAP sets (+) always keep their exact programmed percentage and are never dropped.
 */
export function applyTierModifiers(
  specs: readonly MesocycleSetSpec[],
  modifiers?: TierExerciseModifiers,
): MesocycleSetSpec[] {
  if (!modifiers || (modifiers.percentOffset === 0 && modifiers.setOffset === 0)) {
    return specs.map((s) => ({ ...s }));
  }

  const working = specs.map((s) => ({ ...s }));
  const setOffset = Math.round(modifiers.setOffset || 0);

  if (setOffset < 0) {
    let toRemove = Math.abs(setOffset);
    while (toRemove > 0 && working.length > 1) {
      // Find lowest-percentage non-AMRAP set (tie-break by last) so AMRAPs are preserved
      let removeIdx = -1;
      for (let i = 0; i < working.length; i++) {
        if (working[i].isAmrap) continue;
        if (removeIdx === -1 || working[i].percent <= working[removeIdx].percent) {
          removeIdx = i;
        }
      }
      if (removeIdx === -1) break;
      working.splice(removeIdx, 1);
      toRemove -= 1;
    }
  } else if (setOffset > 0 && working.length > 0) {
    const lastNonAmrap = [...working].reverse().find((s) => !s.isAmrap) ?? working[working.length - 1];
    for (let i = 0; i < setOffset; i++) {
      working.push({ percent: lastNonAmrap.percent, isAmrap: false });
    }
  }

  const pctOffset = Number(modifiers.percentOffset) || 0;
  return working.map((spec) => {
    if (spec.isAmrap || pctOffset === 0) {
      return spec;
    }
    const adjusted = Math.min(120, Math.max(20, round1(spec.percent + pctOffset)));
    return { ...spec, percent: adjusted };
  });
}

/**
 * Resolves a programmed exercise into concrete set rows for a given (mesocycleNumber, weekInMesocycle).
 * Consecutive identical non-AMRAP sets are grouped cleanly (e.g. "75+, 60, 60" -> 1×8+ @ 75%, 2×8 @ 60%).
 */
export function resolveExerciseSetRows(
  entry: StrengthExerciseEntry,
  primaryProgression: TierProgressionConfig,
  secondaryProgression: TierProgressionConfig,
  mesocycleNumber: number,
  weekInMesocycle: 1 | 2 | 3 | 4,
): StrengthSetRow[] {
  if (entry.tier === 'custom') {
    return entry.customSetRows ?? [];
  }

  if (entry.tier === 'accessory') {
    const cfg = entry.accessoryConfig ?? { sets: 3, minReps: 8, maxReps: 12, targetRpe: 8 };
    const isDeload = weekInMesocycle === 4;
    return [
      {
        id: `${entry.id}-acc`,
        setCount: isDeload ? Math.max(1, cfg.sets - 1) : cfg.sets,
        reps: cfg.minReps,
        maxReps: cfg.maxReps,
        intensityMode: 'rpe',
        intensityValue: isDeload ? Math.max(5, cfg.targetRpe - 1.5) : cfg.targetRpe,
        isAmrap: false,
      },
    ];
  }

  const tierCfg = entry.tier === 'primary' ? primaryProgression : secondaryProgression;
  const meso =
    tierCfg.mesocycles[Math.min(Math.max(0, mesocycleNumber - 1), tierCfg.mesocycles.length - 1)];
  if (!meso) return [];

  const weekCfg = meso.weeks.find((w) => w.weekNumber === weekInMesocycle) ?? meso.weeks[0];
  if (!weekCfg) return [];

  const effectiveSpecs = applyTierModifiers(weekCfg.setSpecs, entry.tierModifiers);

  const rows: StrengthSetRow[] = [];
  for (let i = 0; i < effectiveSpecs.length; i++) {
    const spec = effectiveSpecs[i];
    const pct = round1(spec.percent);
    const prev = rows[rows.length - 1];

    if (prev && !spec.isAmrap && !prev.isAmrap && prev.intensityValue === pct) {
      prev.setCount += 1;
    } else {
      rows.push({
        id: `${entry.id}-m${mesocycleNumber}w${weekInMesocycle}-r${i + 1}`,
        setCount: 1,
        reps: weekCfg.reps,
        intensityMode: 'percentage',
        intensityValue: pct,
        isAmrap: spec.isAmrap,
      });
    }
  }

  return rows;
}

const TYPE_DISPLAY_ORDER = ['upper', 'lower', 'push', 'pull', 'core'];

/**
 * Aggregates total weekly sets and distinct training days per movement type and per muscle
 * for a given (mesocycleNumber, weekInMesocycle).
 */
export function computeWeeklyVolumeSummary(
  program: StrengthProgramConfig,
  exerciseCatalog: readonly ExerciseDefinition[],
  mesocycleNumber: number,
  weekInMesocycle: 1 | 2 | 3 | 4,
  secondaryWeight: 0.5 | 1 = 0.5,
): WeeklyVolumeSummary {
  const byName = new Map<string, ExerciseDefinition>();
  for (const def of exerciseCatalog) {
    byName.set(def.name.toLowerCase(), def);
  }

  const typeMap = new Map<
    string,
    { sets: number; days: Set<number>; contributions: VolumeContribution[] }
  >();
  const muscleMap = new Map<
    string,
    { sets: number; days: Set<number>; contributions: VolumeContribution[] }
  >();
  let totalSets = 0;

  const addEntry = (
    map: Map<string, { sets: number; days: Set<number>; contributions: VolumeContribution[] }>,
    key: string,
    sets: number,
    dayNumber: 1 | 2 | 3 | 4,
    exerciseName: string,
    role?: 'primary' | 'secondary',
  ) => {
    const existing = map.get(key) ?? { sets: 0, days: new Set<number>(), contributions: [] };
    existing.sets += sets;
    existing.days.add(dayNumber);
    existing.contributions.push({
      dayNumber,
      exerciseName,
      sets: round1(sets),
      role,
    });
    map.set(key, existing);
  };

  for (const day of program.days) {
    for (const entry of day.exercises) {
      const resolvedRows = resolveExerciseSetRows(
        entry,
        program.primaryProgression,
        program.secondaryProgression,
        mesocycleNumber,
        weekInMesocycle,
      );
      const entrySets = resolvedRows.reduce((sum, r) => sum + r.setCount, 0);
      if (entrySets <= 0) continue;

      totalSets += entrySets;

      const def = byName.get(entry.exerciseName.toLowerCase());
      if (!def) continue;

      for (const t of def.types) {
        addEntry(typeMap, t, entrySets, day.dayNumber, entry.exerciseName);
      }

      const countedPrimary = new Set<string>();
      for (const m of def.primaryMuscles) {
        countedPrimary.add(m.toLowerCase());
        addEntry(muscleMap, m, entrySets, day.dayNumber, entry.exerciseName, 'primary');
      }

      for (const m of def.secondaryMuscles) {
        if (countedPrimary.has(m.toLowerCase())) continue;
        addEntry(
          muscleMap,
          m,
          entrySets * secondaryWeight,
          day.dayNumber,
          entry.exerciseName,
          'secondary',
        );
      }
    }
  }

  // Ensure standard types appear in consistent order (plus any custom types)
  const allTypeKeys = new Set<string>([...TYPE_DISPLAY_ORDER, ...typeMap.keys()]);
  const byType: VolumeTallyItem[] = Array.from(allTypeKeys)
    .map((name) => {
      const rec = typeMap.get(name);
      return {
        name,
        sets: rec ? round1(rec.sets) : 0,
        days: rec ? rec.days.size : 0,
        contributions: rec ? rec.contributions : [],
      };
    })
    .filter((item) => item.sets > 0 || TYPE_DISPLAY_ORDER.includes(item.name));

  const byMuscle: VolumeTallyItem[] = Array.from(muscleMap.entries())
    .map(([name, rec]) => ({
      name,
      sets: round1(rec.sets),
      days: rec.days.size,
      contributions: rec.contributions,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return {
    totalSets,
    byType,
    byMuscle,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundToHalf(value: number): number {
  return Math.round(value * 2) / 2;
}
