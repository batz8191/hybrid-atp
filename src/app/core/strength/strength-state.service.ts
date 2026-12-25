import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { AtpStateService } from '../atp/atp-state.service';
import { ExerciseCatalogService } from '../settings/exercise-catalog.service';
import { StrengthFatigueDecayPercents } from '../settings/training-settings.models';
import { TrainingSettingsService } from '../settings/training-settings.service';
import {
  ExerciseDefinition,
  MesocycleConfig,
  MesocycleSetSpec,
  OneRepMaxMap,
  StrengthDayTemplate,
  StrengthExerciseEntry,
  StrengthProgramConfig,
  TierProgressionConfig,
  buildMesocycleFromReps,
  buildTierMesocycles,
  calculateEpley1Rm,
} from './strength.models';

const PROGRAM_STORAGE_KEY = 'hybrid-athlete.strength-program.v4';
const ONE_RM_STORAGE_KEY = 'hybrid-athlete.strength-1rms.v1';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function createDefaultDays(): StrengthDayTemplate[] {
  return [
    {
      dayNumber: 1,
      label: 'Day 1 · Deadlift (Mon)',
      exercises: [
        {
          id: 'tpl-d1-1',
          exerciseName: 'Deadlift',
          tier: 'primary',
          tierModifiers: { percentOffset: -2.5, setOffset: -1 },
        },
        { id: 'tpl-d1-2', exerciseName: 'Romanian Deadlift', tier: 'secondary' },
        {
          id: 'tpl-d1-3',
          exerciseName: 'Barbell Row',
          tier: 'accessory',
          accessoryConfig: { sets: 3, minReps: 8, maxReps: 12, targetRpe: 8 },
        },
      ],
    },
    {
      dayNumber: 2,
      label: 'Day 2 · Bench (Tue)',
      exercises: [
        { id: 'tpl-d2-1', exerciseName: 'Bench Press', tier: 'primary' },
        { id: 'tpl-d2-2', exerciseName: 'Close-Grip Bench Press', tier: 'secondary' },
        {
          id: 'tpl-d2-3',
          exerciseName: 'Incline Dumbbell Press',
          tier: 'accessory',
          accessoryConfig: { sets: 3, minReps: 10, maxReps: 14, targetRpe: 8 },
        },
      ],
    },
    {
      dayNumber: 3,
      label: 'Day 3 · Squat (Thu)',
      exercises: [
        { id: 'tpl-d3-1', exerciseName: 'Back Squat', tier: 'primary' },
        { id: 'tpl-d3-2', exerciseName: 'Front Squat', tier: 'secondary' },
        {
          id: 'tpl-d3-3',
          exerciseName: 'Hanging Leg Raise',
          tier: 'accessory',
          accessoryConfig: { sets: 3, minReps: 10, maxReps: 15, targetRpe: 8 },
        },
      ],
    },
    {
      dayNumber: 4,
      label: 'Day 4 · Log Press (Fri)',
      exercises: [
        { id: 'tpl-d4-1', exerciseName: 'Log Press', tier: 'primary' },
        { id: 'tpl-d4-2', exerciseName: 'Sandbag Clean & Press', tier: 'secondary' },
        {
          id: 'tpl-d4-3',
          exerciseName: 'Pull-Up',
          tier: 'accessory',
          accessoryConfig: { sets: 3, minReps: 6, maxReps: 10, targetRpe: 8 },
        },
      ],
    },
  ];
}

function createDefaultTierProgression(
  mesocycleCount: number,
  startReps: number,
  endReps: number,
  defaultSets: number,
): TierProgressionConfig {
  return {
    startReps,
    endReps,
    defaultSets,
    mesocycles: buildTierMesocycles(mesocycleCount, startReps, endReps, defaultSets),
  };
}

function createDefaultProgram(mesocycleCount: number): StrengthProgramConfig {
  const count = Math.max(1, mesocycleCount);
  return {
    days: createDefaultDays(),
    primaryProgression: createDefaultTierProgression(count, 8, 2, 3),
    secondaryProgression: createDefaultTierProgression(count, 10, 4, 3),
  };
}

function createDefaultOneRepMaxes(): OneRepMaxMap {
  const now = new Date().toISOString();
  return {
    Deadlift: { exerciseName: 'Deadlift', oneRepMax: 405, updatedAt: now, source: 'manual' },
    'Bench Press': { exerciseName: 'Bench Press', oneRepMax: 265, updatedAt: now, source: 'manual' },
    'Back Squat': { exerciseName: 'Back Squat', oneRepMax: 345, updatedAt: now, source: 'manual' },
    'Log Press': { exerciseName: 'Log Press', oneRepMax: 185, updatedAt: now, source: 'manual' },
    'Romanian Deadlift': { exerciseName: 'Romanian Deadlift', oneRepMax: 315, updatedAt: now, source: 'manual' },
    'Close-Grip Bench Press': { exerciseName: 'Close-Grip Bench Press', oneRepMax: 235, updatedAt: now, source: 'manual' },
    'Front Squat': { exerciseName: 'Front Squat', oneRepMax: 275, updatedAt: now, source: 'manual' },
    'Sandbag Clean & Press': { exerciseName: 'Sandbag Clean & Press', oneRepMax: 175, updatedAt: now, source: 'manual' },
  };
}

function loadProgram(defaultMesoCount: number): StrengthProgramConfig {
  try {
    const raw = localStorage.getItem(PROGRAM_STORAGE_KEY);
    if (!raw) return createDefaultProgram(defaultMesoCount);
    const parsed = JSON.parse(raw) as Partial<StrengthProgramConfig>;
    if (
      !Array.isArray(parsed.days) ||
      parsed.days.length !== 4 ||
      !parsed.primaryProgression ||
      !parsed.secondaryProgression
    ) {
      return createDefaultProgram(defaultMesoCount);
    }
    // Seamlessly apply Deadlift's default modifiers (-2.5%, -1 set) if missing on the default Deadlift entry
    const migratedDays = parsed.days.map((day) => ({
      ...day,
      exercises: day.exercises.map((ex) =>
        ex.id === 'tpl-d1-1' && ex.exerciseName === 'Deadlift' && ex.tierModifiers === undefined
          ? { ...ex, tierModifiers: { percentOffset: -2.5, setOffset: -1 } }
          : ex,
      ),
    }));
    return {
      ...(parsed as StrengthProgramConfig),
      days: migratedDays,
    };
  } catch {
    return createDefaultProgram(defaultMesoCount);
  }
}

function loadOneRepMaxes(): OneRepMaxMap {
  try {
    const raw = localStorage.getItem(ONE_RM_STORAGE_KEY);
    if (!raw) return createDefaultOneRepMaxes();
    const parsed = JSON.parse(raw) as OneRepMaxMap;
    if (!parsed || typeof parsed !== 'object') {
      return createDefaultOneRepMaxes();
    }
    return parsed;
  } catch {
    return createDefaultOneRepMaxes();
  }
}

function resizeTierMesocycles(
  tier: TierProgressionConfig,
  targetCount: number,
  fatigueDecay?: StrengthFatigueDecayPercents,
): TierProgressionConfig {
  if (tier.mesocycles.length === targetCount) {
    return tier;
  }
  const generated = buildTierMesocycles(
    targetCount,
    tier.startReps,
    tier.endReps,
    tier.defaultSets,
    fatigueDecay,
  );
  const merged: MesocycleConfig[] = generated.map((gen, idx) =>
    idx < tier.mesocycles.length ? { ...tier.mesocycles[idx], mesocycleNumber: idx + 1 } : gen,
  );
  return { ...tier, mesocycles: merged };
}

@Injectable({
  providedIn: 'root',
})
export class StrengthStateService {
  private readonly atpState = inject(AtpStateService);
  private readonly exerciseCatalog = inject(ExerciseCatalogService);
  private readonly trainingSettings = inject(TrainingSettingsService);

  readonly exercises = this.exerciseCatalog.exercises;

  readonly atpMesocycleCount = computed(() => Math.max(1, this.atpState.plan().mesocycleCount || 4));

  readonly program = signal<StrengthProgramConfig>(loadProgram(this.atpMesocycleCount()));
  readonly oneRepMaxes = signal<OneRepMaxMap>(loadOneRepMaxes());

  constructor() {
    effect(() => {
      const targetCount = this.atpMesocycleCount();
      const current = this.program();
      if (
        current.primaryProgression.mesocycles.length !== targetCount ||
        current.secondaryProgression.mesocycles.length !== targetCount
      ) {
        const decay = this.trainingSettings.strengthFatigueDecay();
        this.program.update((prog) => ({
          ...prog,
          primaryProgression: resizeTierMesocycles(prog.primaryProgression, targetCount, decay),
          secondaryProgression: resizeTierMesocycles(prog.secondaryProgression, targetCount, decay),
        }));
      }
    });

    effect(() => {
      try {
        localStorage.setItem(PROGRAM_STORAGE_KEY, JSON.stringify(this.program()));
      } catch {
        // Ignore storage errors
      }
    });

    effect(() => {
      try {
        localStorage.setItem(ONE_RM_STORAGE_KEY, JSON.stringify(this.oneRepMaxes()));
      } catch {
        // Ignore storage errors
      }
    });
  }

  getExerciseDefinition(name: string): ExerciseDefinition | undefined {
    return this.exerciseCatalog.getByName(name);
  }

  getOneRepMax(exerciseName: string): number | null {
    return this.oneRepMaxes()[exerciseName]?.oneRepMax ?? null;
  }

  setManualOneRepMax(exerciseName: string, oneRepMax: number): void {
    if (!exerciseName || !Number.isFinite(oneRepMax) || oneRepMax <= 0) return;
    this.oneRepMaxes.update((map) => ({
      ...map,
      [exerciseName]: {
        exerciseName,
        oneRepMax: Math.round(oneRepMax * 2) / 2,
        updatedAt: new Date().toISOString(),
        source: 'manual',
      },
    }));
  }

  removeOneRepMax(exerciseName: string): void {
    this.oneRepMaxes.update((map) => {
      const next = { ...map };
      delete next[exerciseName];
      return next;
    });
  }

  recordAmrapAndUpdate1Rm(
    exerciseName: string,
    weight: number,
    reps: number,
    rpe = 10,
  ): number {
    const rir = Math.max(0, 10 - Math.min(10, Math.max(5, Number.isFinite(rpe) ? rpe : 10)));
    const new1Rm = calculateEpley1Rm(weight, reps + rir);
    if (new1Rm <= 0) return 0;

    this.oneRepMaxes.update((map) => ({
      ...map,
      [exerciseName]: {
        exerciseName,
        oneRepMax: new1Rm,
        updatedAt: new Date().toISOString(),
        source: 'amrap',
        lastAmrap: { weight, reps },
      },
    }));

    return new1Rm;
  }

  addExercise(dayNumber: 1 | 2 | 3 | 4, entry: Omit<StrengthExerciseEntry, 'id'>): void {
    const id = makeId(`d${dayNumber}`);
    this.program.update((prog) => ({
      ...prog,
      days: prog.days.map((d) =>
        d.dayNumber === dayNumber ? { ...d, exercises: [...d.exercises, { ...entry, id }] } : d,
      ),
    }));
  }

  updateExercise(
    dayNumber: 1 | 2 | 3 | 4,
    entryId: string,
    patch: Partial<Omit<StrengthExerciseEntry, 'id'>>,
  ): void {
    this.program.update((prog) => ({
      ...prog,
      days: prog.days.map((d) =>
        d.dayNumber === dayNumber
          ? {
              ...d,
              exercises: d.exercises.map((ex) => (ex.id === entryId ? { ...ex, ...patch } : ex)),
            }
          : d,
      ),
    }));
  }

  removeExercise(dayNumber: 1 | 2 | 3 | 4, entryId: string): void {
    this.program.update((prog) => ({
      ...prog,
      days: prog.days.map((d) =>
        d.dayNumber === dayNumber
          ? { ...d, exercises: d.exercises.filter((ex) => ex.id !== entryId) }
          : d,
      ),
    }));
  }

  moveExercise(dayNumber: 1 | 2 | 3 | 4, fromIndex: number, toIndex: number): void {
    this.program.update((prog) => ({
      ...prog,
      days: prog.days.map((d) => {
        if (d.dayNumber !== dayNumber) return d;
        if (
          fromIndex === toIndex ||
          fromIndex < 0 ||
          toIndex < 0 ||
          fromIndex >= d.exercises.length ||
          toIndex >= d.exercises.length
        ) {
          return d;
        }
        const reordered = [...d.exercises];
        const [moved] = reordered.splice(fromIndex, 1);
        reordered.splice(toIndex, 0, moved);
        return { ...d, exercises: reordered };
      }),
    }));
  }

  updateTierBounds(
    tierKey: 'primary' | 'secondary',
    patch: Partial<Pick<TierProgressionConfig, 'startReps' | 'endReps' | 'defaultSets'>>,
  ): void {
    this.updateTier(tierKey, (tier) => {
      const next = { ...tier, ...patch };
      // Only linearly update rep targets when start/end reps change — never overwrite set percentages
      if ('startReps' in patch || 'endReps' in patch) {
        const count = next.mesocycles.length;
        const start = Math.max(1, Math.round(next.startReps));
        const end = Math.max(1, Math.round(next.endReps));
        return {
          ...next,
          mesocycles: next.mesocycles.map((meso, idx) => {
            const t = count <= 1 ? 0 : idx / (count - 1);
            const reps = Math.max(1, Math.round(start + (end - start) * t));
            return {
              ...meso,
              reps,
              weeks: meso.weeks.map((wk) => ({ ...wk, reps })),
            };
          }),
        };
      }
      return next;
    });
  }

  refillTierDefaults(tierKey: 'primary' | 'secondary'): void {
    const decay = this.trainingSettings.strengthFatigueDecay();
    this.updateTier(tierKey, (tier) => ({
      ...tier,
      mesocycles: tier.mesocycles.map((meso) =>
        buildMesocycleFromReps(meso.mesocycleNumber, meso.reps, tier.defaultSets, decay),
      ),
    }));
  }

  refillMesocycleDefaults(tierKey: 'primary' | 'secondary', mesocycleNumber: number): void {
    const decay = this.trainingSettings.strengthFatigueDecay();
    this.updateTier(tierKey, (tier) => ({
      ...tier,
      mesocycles: tier.mesocycles.map((meso) =>
        meso.mesocycleNumber === mesocycleNumber
          ? buildMesocycleFromReps(meso.mesocycleNumber, meso.reps, tier.defaultSets, decay)
          : meso,
      ),
    }));
  }

  updateMesocycleReps(tierKey: 'primary' | 'secondary', mesocycleNumber: number, reps: number): void {
    const clampedReps = Math.min(30, Math.max(1, Math.round(reps)));
    this.updateTier(tierKey, (tier) => ({
      ...tier,
      mesocycles: tier.mesocycles.map((m) =>
        m.mesocycleNumber === mesocycleNumber
          ? {
              ...m,
              reps: clampedReps,
              weeks: m.weeks.map((wk) => ({ ...wk, reps: clampedReps })),
            }
          : m,
      ),
    }));
  }

  updateMesocycleWeekSetSpecs(
    tierKey: 'primary' | 'secondary',
    mesocycleNumber: number,
    weekNumber: 1 | 2 | 3 | 4,
    setSpecs: MesocycleSetSpec[],
  ): void {
    if (setSpecs.length === 0) return;
    this.updateTier(tierKey, (tier) => ({
      ...tier,
      mesocycles: tier.mesocycles.map((meso) =>
        meso.mesocycleNumber !== mesocycleNumber
          ? meso
          : {
              ...meso,
              weeks: meso.weeks.map((wk) =>
                wk.weekNumber !== weekNumber ? wk : { ...wk, setSpecs },
              ),
            },
      ),
    }));
  }

  resetSampleProgram(): void {
    const count = this.atpMesocycleCount();
    const decay = this.trainingSettings.strengthFatigueDecay();
    this.program.set({
      days: createDefaultDays(),
      primaryProgression: {
        startReps: 8,
        endReps: 2,
        defaultSets: 3,
        mesocycles: buildTierMesocycles(count, 8, 2, 3, decay),
      },
      secondaryProgression: {
        startReps: 10,
        endReps: 4,
        defaultSets: 3,
        mesocycles: buildTierMesocycles(count, 10, 4, 3, decay),
      },
    });
  }

  reloadFromStorage(): void {
    this.program.set(loadProgram(this.atpMesocycleCount()));
    this.oneRepMaxes.set(loadOneRepMaxes());
  }

  private updateTier(
    tierKey: 'primary' | 'secondary',
    updater: (tier: TierProgressionConfig) => TierProgressionConfig,
  ): void {
    this.program.update((prog) =>
      tierKey === 'primary'
        ? { ...prog, primaryProgression: updater(prog.primaryProgression) }
        : { ...prog, secondaryProgression: updater(prog.secondaryProgression) },
    );
  }
}
