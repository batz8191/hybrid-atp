import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { addDays } from '../../core/atp/atp-calculator';
import { AtpStateService } from '../../core/atp/atp-state.service';
import { EquipmentItem } from '../../core/settings/equipment-settings.models';
import { EquipmentSettingsService } from '../../core/settings/equipment-settings.service';
import { ExerciseCatalogService } from '../../core/settings/exercise-catalog.service';
import { TrainingSettingsService } from '../../core/settings/training-settings.service';
import {
  StrengthExerciseEntry,
  calculateWeightFromPercent,
  estimateWeightFromRpe,
  resolveExerciseSetRows,
} from '../../core/strength/strength.models';
import { StrengthStateService } from '../../core/strength/strength-state.service';
import {
  DoubleProgressionOutcome,
  EquipmentLoadingResult,
  WarmupSetStep,
  calculateEquipmentLoading,
  computeExpectedRpe,
  computeRpeAutoregulatedWeight,
  computeSessionE1RmFromRpe,
  evaluateDoubleProgression,
  findEquipment,
  generateWarmupSequence,
} from '../../core/tracker/loading-calculator';
import {
  LoggedExerciseSession,
  LoggedSetEntry,
  TrackerCursor,
  WorkoutTrackerService,
  resolveNextIncompleteCursor,
} from '../../core/tracker/workout-tracker.service';

const TRACKER_CURSOR_KEY = 'hybrid-athlete.tracker-cursor.v1';

interface ExpandedSetSpec {
  setIndex: number;
  targetReps: number;
  maxReps?: number;
  intensityMode: 'percentage' | 'rpe';
  intensityValue: number;
  isAmrap: boolean;
  baseWeight: number;
  expectedRpe: number;
}

interface TrackedSetViewModel {
  spec: ExpandedSetSpec;
  logged: LoggedSetEntry;
  loading: EquipmentLoadingResult;
}

interface TrackedExerciseViewModel {
  entry: StrengthExerciseEntry;
  equipment: EquipmentItem;
  stored1Rm: number | null;
  warmups: WarmupSetStep[];
  completedWarmups: number[];
  sets: TrackedSetViewModel[];
  amrapSet: TrackedSetViewModel | null;
  amrapRir: number;
  amrapEffectiveReps: number;
  amrapNew1Rm: number | null;
  amrapDelta: number | null;
  amrapApplied: boolean;
  doubleProgression: DoubleProgressionOutcome | null;
  progressionSaved: boolean;
  allCompleted: boolean;
}

interface MesocycleOption {
  mesocycleNumber: number;
  startDate: string;
  label: string;
}

interface WeekInMesoOption {
  weekNumber: 1 | 2 | 3 | 4;
  atpWeekNumber: number;
  startDate: string;
  label: string;
  isDeload: boolean;
}

function loadTrackerCursor(): { meso: number; week: 1 | 2 | 3 | 4; day: 1 | 2 | 3 | 4 } {
  try {
    const raw = localStorage.getItem(TRACKER_CURSOR_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{ meso: number; week: number; day: number }>;
      const meso = Math.max(1, Math.round(Number(parsed.meso) || 1));
      const week =
        parsed.week === 1 || parsed.week === 2 || parsed.week === 3 || parsed.week === 4
          ? parsed.week
          : 1;
      const day =
        parsed.day === 1 || parsed.day === 2 || parsed.day === 3 || parsed.day === 4
          ? parsed.day
          : 1;
      return { meso, week, day };
    }
  } catch {
    // Ignore storage errors
  }
  return { meso: 1, week: 1, day: 1 };
}

@Component({
  selector: 'app-workout-tracker',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './workout-tracker.component.html',
  styleUrl: './workout-tracker.component.scss',
})
export class WorkoutTrackerComponent {
  private readonly atpState = inject(AtpStateService);
  private readonly strengthState = inject(StrengthStateService);
  private readonly exerciseCatalog = inject(ExerciseCatalogService);
  private readonly equipmentSettings = inject(EquipmentSettingsService);
  private readonly trainingSettings = inject(TrainingSettingsService);
  private readonly trackerService = inject(WorkoutTrackerService);

  protected readonly program = this.strengthState.program;
  protected readonly atpMesocycleCount = this.strengthState.atpMesocycleCount;
  protected readonly weightUnit = this.trainingSettings.weightUnit;

  private readonly initialCursor = this.resolveInitialCursor();
  protected readonly selectedMesocycle = signal<number>(this.initialCursor.meso);
  protected readonly selectedWeek = signal<1 | 2 | 3 | 4>(this.initialCursor.week);
  protected readonly selectedDay = signal<1 | 2 | 3 | 4>(this.initialCursor.day);

  protected readonly openSettingsEntryId = signal<string | null>(null);
  protected readonly editing1RmValue = signal<number>(0);
  protected readonly expandedWarmups = signal<Record<string, boolean>>({});
  protected readonly statusBanner = signal<string | null>(null);

  protected readonly mesocycleOptions = computed<MesocycleOption[]>(() => {
    const count = this.atpMesocycleCount();
    const atpWeeks = this.atpState.plan().weeks;
    const baseStart = this.atpState.config().startDate;

    return Array.from({ length: count }, (_, idx) => {
      const mesocycleNumber = idx + 1;
      const startDate = atpWeeks[idx * 4]?.startDate ?? addDays(baseStart, idx * 28);
      return {
        mesocycleNumber,
        startDate,
        label: this.formatShortDate(startDate),
      };
    });
  });

  protected readonly weekOptions = computed<WeekInMesoOption[]>(() => {
    const meso = this.selectedMesocycle();
    const atpWeeks = this.atpState.plan().weeks;
    const baseStart = this.atpState.config().startDate;
    const weeks: (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];

    return weeks.map((wk) => {
      const atpIdx = (meso - 1) * 4 + (wk - 1);
      const startDate = atpWeeks[atpIdx]?.startDate ?? addDays(baseStart, atpIdx * 7);
      return {
        weekNumber: wk,
        atpWeekNumber: atpIdx + 1,
        startDate,
        label: this.formatShortDate(startDate),
        isDeload: wk === 4,
      };
    });
  });

  protected readonly atpWeekNumber = computed(
    () => (this.selectedMesocycle() - 1) * 4 + this.selectedWeek(),
  );

  protected readonly currentSessionKey = computed(() =>
    this.trackerService.makeSessionKey(
      this.selectedMesocycle(),
      this.selectedWeek(),
      this.selectedDay(),
    ),
  );

  protected readonly selectedDayTemplate = computed(
    () =>
      this.program().days.find((d) => d.dayNumber === this.selectedDay()) ?? this.program().days[0],
  );

  protected readonly daySummaries = computed(() => {
    const meso = this.selectedMesocycle();
    const wk = this.selectedWeek();
    const sessions = this.trackerService.sessions();
    const prog = this.program();

    return prog.days.map((day) => {
      const key = this.trackerService.makeSessionKey(meso, wk, day.dayNumber);
      const dayLog = sessions[key];
      let totalSets = 0;
      let completedSets = 0;

      for (const entry of day.exercises) {
        const rows = resolveExerciseSetRows(
          entry,
          prog.primaryProgression,
          prog.secondaryProgression,
          meso,
          wk,
        );
        const setCount = rows.reduce((s, r) => s + r.setCount, 0);
        totalSets += setCount;
        const exLog = dayLog?.exercises[entry.id];
        if (exLog) {
          completedSets += exLog.sets.filter((s) => s.completed).length;
        }
      }

      return {
        dayNumber: day.dayNumber,
        label: day.label,
        exerciseCount: day.exercises.length,
        totalSets,
        completedSets,
        isComplete: totalSets > 0 && completedSets >= totalSets,
      };
    });
  });

  protected readonly trackedExercises = computed<TrackedExerciseViewModel[]>(() => {
    const day = this.selectedDayTemplate();
    const prog = this.program();
    const meso = this.selectedMesocycle();
    const wk = this.selectedWeek();
    const sessionKey = this.currentSessionKey();
    const sessions = this.trackerService.sessions();
    const accProgressions = this.trackerService.accessoryProgressions();
    const oneRms = this.strengthState.oneRepMaxes();
    const eqList = this.equipmentSettings.equipment();
    const weightTypes = this.equipmentSettings.weightTypes();
    const unit = this.weightUnit();

    return day.exercises.map((entry) => {
      const def = this.exerciseCatalog.getByName(entry.exerciseName);
      const equipment = findEquipment(def?.equipment ?? 'barbell', eqList);
      const stored1Rm = oneRms[entry.exerciseName]?.oneRepMax ?? null;
      const savedExLog = sessions[sessionKey]?.exercises[entry.id];
      const accState = accProgressions[entry.exerciseName];

      const resolvedRows = resolveExerciseSetRows(
        entry,
        prog.primaryProgression,
        prog.secondaryProgression,
        meso,
        wk,
      );

      // Expand grouped set rows into individual set specs
      const specs: ExpandedSetSpec[] = [];
      let setIdx = 0;
      for (const row of resolvedRows) {
        for (let i = 0; i < row.setCount; i++) {
          const targetReps =
            entry.tier === 'accessory' && accState
              ? accState.currentTargetReps
              : row.reps;

          let rawWeight = 0;
          if (entry.tier === 'accessory' && accState && accState.currentWeight > 0) {
            rawWeight = accState.currentWeight;
          } else if (stored1Rm) {
            rawWeight =
              row.intensityMode === 'percentage'
                ? calculateWeightFromPercent(stored1Rm, row.intensityValue)
                : estimateWeightFromRpe(stored1Rm, targetReps, row.intensityValue);
          } else if (equipment.type === 'plates') {
            rawWeight = equipment.baseWeight;
          } else if (equipment.type === 'cable') {
            rawWeight = weightTypes.cable.minWeight * equipment.sides;
          }

          const snapped = calculateEquipmentLoading(rawWeight, equipment, weightTypes, unit);
          const expectedRpe =
            row.intensityMode === 'rpe'
              ? row.intensityValue
              : stored1Rm
                ? computeExpectedRpe(stored1Rm, snapped.actualTotalWeight, targetReps)
                : 8;

          specs.push({
            setIndex: setIdx++,
            targetReps,
            maxReps: row.maxReps,
            intensityMode: row.intensityMode,
            intensityValue: row.intensityValue,
            isAmrap: row.isAmrap,
            baseWeight: snapped.actualTotalWeight,
            expectedRpe,
          });
        }
      }

      const sets: TrackedSetViewModel[] = specs.map((spec) => {
        const saved = savedExLog?.sets[spec.setIndex];
        const logged: LoggedSetEntry = saved
          ? { ...saved }
          : {
              setIndex: spec.setIndex,
              weight: spec.baseWeight,
              reps: spec.targetReps,
              expectedRpe: spec.expectedRpe,
              actualRpe: spec.expectedRpe,
              completed: false,
            };

        const loading = calculateEquipmentLoading(logged.weight, equipment, weightTypes, unit);
        return { spec, logged, loading };
      });

      const firstWorkingWeight = sets[0]?.logged.weight ?? 0;
      const warmups = generateWarmupSequence(firstWorkingWeight, equipment, weightTypes, unit);
      const completedWarmups = savedExLog?.completedWarmups ?? [];

      const amrapSet = sets.find((s) => s.spec.isAmrap) ?? null;
      const amrapRir = amrapSet
        ? Math.max(0, Math.round((10 - Math.min(10, Math.max(5, amrapSet.logged.actualRpe))) * 2) / 2)
        : 0;
      const amrapEffectiveReps = amrapSet ? amrapSet.logged.reps + amrapRir : 0;
      const amrapNew1Rm =
        amrapSet && amrapSet.logged.weight > 0 && amrapSet.logged.reps > 0
          ? computeSessionE1RmFromRpe(
              amrapSet.logged.weight,
              amrapSet.logged.reps,
              amrapSet.logged.actualRpe,
            )
          : null;
      const amrapDelta =
        amrapNew1Rm !== null && stored1Rm !== null
          ? Math.round((amrapNew1Rm - stored1Rm) * 10) / 10
          : null;

      const allCompleted = sets.length > 0 && sets.every((s) => s.logged.completed);

      let doubleProgression: DoubleProgressionOutcome | null = null;
      if (entry.tier === 'accessory' && entry.accessoryConfig && allCompleted) {
        const targetWeight = sets[0]?.spec.baseWeight ?? accState?.currentWeight ?? 0;
        const currentTargetReps = accState?.currentTargetReps ?? entry.accessoryConfig.minReps;
        doubleProgression = evaluateDoubleProgression(
          entry.accessoryConfig,
          targetWeight,
          currentTargetReps,
          sets.map((s) => s.logged.reps),
          equipment,
          weightTypes,
          unit,
          sets.map((s) => s.logged.weight),
        );
      }

      return {
        entry,
        equipment,
        stored1Rm,
        warmups,
        completedWarmups,
        sets,
        amrapSet,
        amrapRir,
        amrapEffectiveReps,
        amrapNew1Rm,
        amrapDelta,
        amrapApplied: Boolean(savedExLog?.amrapApplied),
        doubleProgression,
        progressionSaved: Boolean(savedExLog?.progressionSaved),
        allCompleted,
      };
    });
  });

  constructor() {
    effect(() => {
      const maxMeso = this.atpMesocycleCount();
      if (this.selectedMesocycle() > maxMeso) {
        this.selectedMesocycle.set(maxMeso);
      }
    });

    effect(() => {
      try {
        localStorage.setItem(
          TRACKER_CURSOR_KEY,
          JSON.stringify({
            meso: this.selectedMesocycle(),
            week: this.selectedWeek(),
            day: this.selectedDay(),
          }),
        );
      } catch {
        // Ignore storage errors
      }
    });
  }

  protected selectMesocycle(m: number): void {
    this.selectedMesocycle.set(m);
    this.openSettingsEntryId.set(null);
  }

  protected selectWeek(w: 1 | 2 | 3 | 4): void {
    this.selectedWeek.set(w);
    this.openSettingsEntryId.set(null);
  }

  protected selectDay(d: 1 | 2 | 3 | 4): void {
    this.selectedDay.set(d);
    this.openSettingsEntryId.set(null);
  }

  protected isWarmupExpanded(entryId: string): boolean {
    const state = this.expandedWarmups();
    return state[entryId] ?? false;
  }

  protected toggleWarmupSection(entryId: string): void {
    this.expandedWarmups.update((curr) => ({ ...curr, [entryId]: !(curr[entryId] ?? false) }));
  }

  protected toggleWarmupSet(ex: TrackedExerciseViewModel, setNumber: number): void {
    const current = new Set(ex.completedWarmups);
    if (current.has(setNumber)) current.delete(setNumber);
    else current.add(setNumber);

    this.persistExercise(ex, {
      completedWarmups: Array.from(current).sort((a, b) => a - b),
    });
  }

  protected open1RmSettings(ex: TrackedExerciseViewModel): void {
    if (this.openSettingsEntryId() === ex.entry.id) {
      this.openSettingsEntryId.set(null);
      return;
    }
    this.openSettingsEntryId.set(ex.entry.id);
    this.editing1RmValue.set(ex.stored1Rm ?? 135);
  }

  protected saveManual1Rm(ex: TrackedExerciseViewModel): void {
    const val = Number(this.editing1RmValue());
    if (!Number.isFinite(val) || val <= 0) return;

    this.strengthState.setManualOneRepMax(ex.entry.exerciseName, val);
    this.recalculateUncompletedSets(ex, val);
    this.openSettingsEntryId.set(null);
    this.statusBanner.set(
      `Updated ${ex.entry.exerciseName} 1RM to ${val} ${this.weightUnit()} and refreshed uncompleted sets.`,
    );
  }

  protected onSetWeightChange(ex: TrackedExerciseViewModel, setIndex: number, weight: number): void {
    if (!Number.isFinite(weight) || weight < 0) return;
    const nextSets = ex.sets.map((s) =>
      s.spec.setIndex === setIndex
        ? { ...s.logged, weight, rpeAdjusted: false, weightDelta: 0 }
        : { ...s.logged },
    );
    const isAmrapEdited = ex.sets[setIndex]?.spec.isAmrap;
    this.persistExercise(ex, {
      sets: nextSets,
      amrapApplied: isAmrapEdited ? false : ex.amrapApplied,
    });
  }

  protected onSetRepsChange(ex: TrackedExerciseViewModel, setIndex: number, reps: number): void {
    if (!Number.isFinite(reps) || reps < 0) return;
    const nextSets = ex.sets.map((s) =>
      s.spec.setIndex === setIndex ? { ...s.logged, reps: Math.round(reps) } : { ...s.logged },
    );
    const isAmrapEdited = ex.sets[setIndex]?.spec.isAmrap;
    this.persistExercise(ex, {
      sets: nextSets,
      amrapApplied: isAmrapEdited ? false : ex.amrapApplied,
      progressionSaved: false,
    });
  }

  /**
   * Adjusts RPE for a set and autoregulates all subsequent UNCOMPLETED sets:
   * - Higher actual RPE -> lowers remaining set weights
   * - Lower actual RPE -> raises remaining set weights
   */
  protected onSetRpeChange(ex: TrackedExerciseViewModel, setIndex: number, newRpe: number): void {
    if (!Number.isFinite(newRpe)) return;
    const clampedRpe = Math.min(10, Math.max(5, Math.round(newRpe * 2) / 2));

    const targetVm = ex.sets[setIndex];
    if (!targetVm) return;

    const weightTypes = this.equipmentSettings.weightTypes();
    const unit = this.weightUnit();

    const nextSets = ex.sets.map((vm) => {
      if (vm.spec.setIndex === setIndex) {
        return { ...vm.logged, actualRpe: clampedRpe };
      }

      // Autoregulate subsequent uncompleted sets from RPE disparity
      if (vm.spec.setIndex > setIndex && !vm.logged.completed) {
        const rawAdjusted = computeRpeAutoregulatedWeight(
          vm.spec.baseWeight,
          targetVm.logged.weight,
          targetVm.logged.reps,
          targetVm.logged.expectedRpe,
          clampedRpe,
        );
        const snapped = calculateEquipmentLoading(
          rawAdjusted,
          ex.equipment,
          weightTypes,
          unit,
        ).actualTotalWeight;

        const delta = Math.round((snapped - vm.spec.baseWeight) * 10) / 10;
        return {
          ...vm.logged,
          weight: snapped,
          rpeAdjusted: Math.abs(delta) >= 0.5,
          weightDelta: delta,
        };
      }

      return { ...vm.logged };
    });

    const isAmrapEdited = targetVm.spec.isAmrap;
    this.persistExercise(ex, {
      sets: nextSets,
      amrapApplied: isAmrapEdited ? false : ex.amrapApplied,
    });
  }

  protected toggleSetComplete(ex: TrackedExerciseViewModel, setIndex: number): void {
    const nextSets = ex.sets.map((s) =>
      s.spec.setIndex === setIndex ? { ...s.logged, completed: !s.logged.completed } : { ...s.logged },
    );
    this.persistExercise(ex, { sets: nextSets });
  }

  protected applyAmrap1Rm(ex: TrackedExerciseViewModel): void {
    if (!ex.amrapSet || ex.amrapNew1Rm === null || ex.amrapNew1Rm <= 0) return;
    const prev = ex.stored1Rm;
    const applied = this.strengthState.recordAmrapAndUpdate1Rm(
      ex.entry.exerciseName,
      ex.amrapSet.logged.weight,
      ex.amrapSet.logged.reps,
      ex.amrapSet.logged.actualRpe,
    );
    this.persistExercise(ex, { amrapApplied: true });
    const prevNote = prev !== null ? ` (was ${prev} ${this.weightUnit()})` : '';
    this.statusBanner.set(
      `Applied AMRAP Epley 1RM for ${ex.entry.exerciseName}: ${applied} ${this.weightUnit()}${prevNote}.`,
    );
  }

  protected saveDoubleProgression(ex: TrackedExerciseViewModel): void {
    if (!ex.doubleProgression) return;
    this.trackerService.saveAccessoryState(
      ex.entry.exerciseName,
      ex.doubleProgression.nextWeight,
      ex.doubleProgression.nextTargetReps,
    );
    this.persistExercise(ex, { progressionSaved: true });
    this.statusBanner.set(
      `Saved next session target for ${ex.entry.exerciseName}: ${ex.doubleProgression.nextWeight} ${this.weightUnit()} × ${ex.doubleProgression.nextTargetReps}.`,
    );
  }

  protected resetCurrentWorkout(): void {
    this.trackerService.clearSession(this.currentSessionKey());
    this.statusBanner.set(`Reset logged sets for ${this.selectedDayTemplate().label}.`);
  }

  protected getPlateColorClass(weight: number): string {
    const eq = (target: number) => Math.abs(weight - target) < 0.01;
    if (eq(45) || eq(0.5)) return 'plate-chip--blue';
    if (eq(25) || eq(2.5) || eq(0.75)) return 'plate-chip--green';
    if (eq(10) || eq(0.25)) return 'plate-chip--white';
    if (eq(5) || eq(1)) return 'plate-chip--red';
    if (eq(35)) return 'plate-chip--yellow';
    return '';
  }

  private resolveInitialCursor(): TrackerCursor {
    const saved = loadTrackerCursor();
    const prog = this.program();
    const sessions = this.trackerService.sessions();

    return resolveNextIncompleteCursor(saved, this.atpMesocycleCount(), (cursor) => {
      const dayTemplate = prog.days.find((d) => d.dayNumber === cursor.day);
      if (!dayTemplate) {
        return { totalSets: 0, isComplete: false };
      }
      const key = this.trackerService.makeSessionKey(cursor.meso, cursor.week, cursor.day);
      const dayLog = sessions[key];
      let totalSets = 0;
      let completedSets = 0;

      for (const entry of dayTemplate.exercises) {
        const rows = resolveExerciseSetRows(
          entry,
          prog.primaryProgression,
          prog.secondaryProgression,
          cursor.meso,
          cursor.week,
        );
        totalSets += rows.reduce((s, r) => s + r.setCount, 0);
        const exLog = dayLog?.exercises[entry.id];
        if (exLog) {
          completedSets += exLog.sets.filter((s) => s.completed).length;
        }
      }

      return {
        totalSets,
        isComplete: totalSets > 0 && completedSets >= totalSets,
      };
    });
  }

  private formatShortDate(iso: string): string {
    const date = new Date(`${iso}T00:00:00Z`);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  private recalculateUncompletedSets(ex: TrackedExerciseViewModel, new1Rm: number): void {
    const weightTypes = this.equipmentSettings.weightTypes();
    const unit = this.weightUnit();

    const nextSets = ex.sets.map((vm) => {
      if (vm.logged.completed) return { ...vm.logged };
      const raw =
        vm.spec.intensityMode === 'percentage'
          ? calculateWeightFromPercent(new1Rm, vm.spec.intensityValue)
          : estimateWeightFromRpe(new1Rm, vm.logged.reps, vm.spec.intensityValue);
      const snapped = calculateEquipmentLoading(raw, ex.equipment, weightTypes, unit).actualTotalWeight;
      const expectedRpe =
        vm.spec.intensityMode === 'rpe'
          ? vm.spec.intensityValue
          : computeExpectedRpe(new1Rm, snapped, vm.logged.reps);
      return {
        ...vm.logged,
        weight: snapped,
        expectedRpe,
        actualRpe: expectedRpe,
        rpeAdjusted: false,
        weightDelta: 0,
      };
    });

    this.persistExercise(ex, { sets: nextSets });
  }

  private persistExercise(
    ex: TrackedExerciseViewModel,
    patch: Partial<LoggedExerciseSession>,
  ): void {
    const log: LoggedExerciseSession = {
      entryId: ex.entry.id,
      exerciseName: ex.entry.exerciseName,
      sets: patch.sets ?? ex.sets.map((s) => ({ ...s.logged })),
      completedWarmups: patch.completedWarmups ?? [...ex.completedWarmups],
      amrapApplied: patch.amrapApplied ?? ex.amrapApplied,
      progressionSaved: patch.progressionSaved ?? ex.progressionSaved,
    };
    this.trackerService.saveExerciseLog(this.currentSessionKey(), log);
  }
}
