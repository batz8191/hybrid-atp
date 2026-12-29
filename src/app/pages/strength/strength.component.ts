import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  DoubleProgressionConfig,
  ExerciseTier,
  IntensityMode,
  MesocycleWeekConfig,
  OneRepMaxRecord,
  StrengthExerciseEntry,
  StrengthSetRow,
  TierExerciseModifiers,
  TierProgressionConfig,
  WeeklyVolumeSummary,
  calculateEpley1Rm,
  calculateWeightFromPercent,
  computeWeeklyVolumeSummary,
  estimateWeightFromRpe,
  formatSetPercentages,
  formatWeekRpeHint,
  parseSetPercentages,
  resolveExerciseSetRows,
} from '../../core/strength/strength.models';
import { TrainingSettingsService } from '../../core/settings/training-settings.service';
import { StrengthStateService } from '../../core/strength/strength-state.service';
import { ExercisePickerComponent } from '../../shared/components/exercise-picker/exercise-picker.component';

const SELECTED_MESO_WEEK_KEY = 'hybrid-athlete.strength-cursor.v1';

interface ExerciseFormState {
  dayNumber: 1 | 2 | 3 | 4;
  editingEntryId: string | null;
  exerciseName: string;
  tier: ExerciseTier;
  tierModifiers: TierExerciseModifiers;
  accessoryConfig: DoubleProgressionConfig;
  customSetRows: StrengthSetRow[];
  notes: string;
}

interface AmrapLoggerState {
  entryId: string;
  rowId: string;
  exerciseName: string;
  weight: number;
  reps: number;
}

function loadCursor(): { meso: number; week: 1 | 2 | 3 | 4 } {
  try {
    const raw = localStorage.getItem(SELECTED_MESO_WEEK_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<{ meso: number; week: number }>;
      const meso = Math.max(1, Math.round(Number(parsed.meso) || 1));
      const wk = parsed.week;
      const week = wk === 1 || wk === 2 || wk === 3 || wk === 4 ? wk : 1;
      return { meso, week };
    }
  } catch {
    // Ignore storage errors
  }
  return { meso: 1, week: 1 };
}

function makeSetRowId(): string {
  return `set-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

@Component({
  selector: 'app-strength',
  standalone: true,
  imports: [FormsModule, ExercisePickerComponent],
  templateUrl: './strength.component.html',
  styleUrl: './strength.component.scss',
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class StrengthComponent {
  private readonly strengthState = inject(StrengthStateService);
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly exercises = this.strengthState.exercises;
  protected readonly program = this.strengthState.program;
  protected readonly oneRepMaxes = this.strengthState.oneRepMaxes;
  protected readonly atpMesocycleCount = this.strengthState.atpMesocycleCount;

  private readonly initialCursor = loadCursor();
  protected readonly selectedMesocycle = signal<number>(this.initialCursor.meso);
  protected readonly selectedWeekInMeso = signal<1 | 2 | 3 | 4>(this.initialCursor.week);
  protected readonly activeProgressionTab = signal<'primary' | 'secondary'>('primary');

  // Zippy open/close states
  protected readonly isMesocyclesOpen = signal(false);
  protected readonly isScheduleOpen = signal(true);
  protected readonly secondaryMuscleWeight = signal<0.5 | 1>(0.5);

  protected readonly weekInMesoNumbers: readonly (1 | 2 | 3 | 4)[] = [1, 2, 3, 4];
  protected readonly tierOptions: readonly { value: ExerciseTier; label: string }[] = [
    { value: 'primary', label: 'Primary' },
    { value: 'secondary', label: 'Secondary' },
    { value: 'accessory', label: 'Accessory' },
    { value: 'custom', label: 'Custom' },
  ];

  protected readonly showOneRmDrawer = signal(false);
  protected readonly newOneRmExercise = signal<string>(this.exercises()[0]?.name ?? '');
  protected readonly newOneRmWeight = signal<number>(225);

  protected readonly activeForm = signal<ExerciseFormState | null>(null);
  protected readonly amrapLogger = signal<AmrapLoggerState | null>(null);
  protected readonly lastUpdateBanner = signal<string | null>(null);
  protected readonly draggingExercise = signal<{ dayNumber: 1 | 2 | 3 | 4; index: number } | null>(
    null,
  );
  protected readonly dragOverExercise = signal<{ dayNumber: 1 | 2 | 3 | 4; index: number } | null>(
    null,
  );

  protected readonly mesocycleNumbers = computed<number[]>(() =>
    Array.from({ length: this.atpMesocycleCount() }, (_, i) => i + 1),
  );

  protected readonly activeTierProgression = computed<TierProgressionConfig>(() =>
    this.activeProgressionTab() === 'primary'
      ? this.program().primaryProgression
      : this.program().secondaryProgression,
  );

  protected readonly oneRepMaxList = computed<OneRepMaxRecord[]>(() =>
    Object.values(this.oneRepMaxes()).sort((a, b) => a.exerciseName.localeCompare(b.exerciseName)),
  );

  protected readonly amrapEpleyPreview = computed<number>(() => {
    const log = this.amrapLogger();
    if (!log) return 0;
    return calculateEpley1Rm(log.weight, log.reps);
  });

  protected readonly atpWeekNumber = computed(
    () => (this.selectedMesocycle() - 1) * 4 + this.selectedWeekInMeso(),
  );

  protected readonly weeklyVolume = computed<WeeklyVolumeSummary>(() =>
    computeWeeklyVolumeSummary(
      this.program(),
      this.exercises(),
      this.selectedMesocycle(),
      this.selectedWeekInMeso(),
      this.secondaryMuscleWeight(),
    ),
  );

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
          SELECTED_MESO_WEEK_KEY,
          JSON.stringify({
            meso: this.selectedMesocycle(),
            week: this.selectedWeekInMeso(),
          }),
        );
      } catch {
        // Ignore storage errors
      }
    });
  }

  protected toggleMesocyclesZippy(): void {
    this.isMesocyclesOpen.update((v) => !v);
  }

  protected toggleScheduleZippy(): void {
    this.isScheduleOpen.update((v) => !v);
  }

  protected setSecondaryMuscleWeight(weight: 0.5 | 1): void {
    this.secondaryMuscleWeight.set(weight);
  }

  protected setsLevel(sets: number): 'low' | 'ok' | 'high' {
    if (sets < 13) return 'low';
    if (sets > 15) return 'high';
    return 'ok';
  }

  protected daysLevel(days: number): 'low' | 'ok' | 'high' {
    if (days < 2) return 'low';
    if (days >= 4) return 'high';
    return 'ok';
  }

  protected selectMesocycle(meso: number): void {
    this.selectedMesocycle.set(meso);
    this.amrapLogger.set(null);
  }

  protected selectWeekInMeso(wk: 1 | 2 | 3 | 4): void {
    this.selectedWeekInMeso.set(wk);
    this.amrapLogger.set(null);
  }

  protected selectProgressionTab(tab: 'primary' | 'secondary'): void {
    this.activeProgressionTab.set(tab);
  }

  protected toggleOneRmDrawer(): void {
    this.showOneRmDrawer.update((v) => !v);
  }

  protected addOrUpdateManual1Rm(): void {
    const name = this.newOneRmExercise();
    const weight = Number(this.newOneRmWeight());
    if (!name || !Number.isFinite(weight) || weight <= 0) return;
    this.strengthState.setManualOneRepMax(name, weight);
    this.showFlash(`Saved ${name} 1RM: ${weight}`);
  }

  protected updateStored1Rm(exerciseName: string, weight: number): void {
    if (Number.isFinite(weight) && weight > 0) {
      this.strengthState.setManualOneRepMax(exerciseName, weight);
    }
  }

  protected removeStored1Rm(exerciseName: string): void {
    this.strengthState.removeOneRepMax(exerciseName);
  }

  // --- Tier & Mesocycle Progression Editing ---
  protected onTierBoundChange(
    field: 'startReps' | 'endReps' | 'defaultSets',
    value: number,
  ): void {
    if (!Number.isFinite(value)) return;
    const clamped =
      field === 'defaultSets'
        ? Math.min(12, Math.max(1, Math.round(value)))
        : Math.min(30, Math.max(1, Math.round(value)));
    this.strengthState.updateTierBounds(this.activeProgressionTab(), { [field]: clamped });
  }

  protected refillActiveTierInverseEpley(): void {
    this.strengthState.refillTierDefaults(this.activeProgressionTab());
    this.showFlash(
      `Applied default % to ${this.activeProgressionTab()} mesocycles (W1 6.5, W2 7.5, W3 8, W4 9.5+ & 2×6).`,
    );
  }

  protected refillSingleMesocycle(mesocycleNumber: number): void {
    this.strengthState.refillMesocycleDefaults(this.activeProgressionTab(), mesocycleNumber);
    this.showFlash(
      `Applied default % to Meso ${mesocycleNumber} (W1 6.5, W2 7.5, W3 8, W4 9.5+ & 2×6).`,
    );
  }

  protected onMesocycleRepsChange(mesocycleNumber: number, reps: number): void {
    if (Number.isFinite(reps) && reps >= 1) {
      this.strengthState.updateMesocycleReps(this.activeProgressionTab(), mesocycleNumber, reps);
    }
  }

  protected onWeekSetSpecsInput(
    mesocycleNumber: number,
    weekNumber: 1 | 2 | 3 | 4,
    raw: string,
  ): void {
    const specs = parseSetPercentages(raw);
    if (specs.length === 0) return;
    this.strengthState.updateMesocycleWeekSetSpecs(
      this.activeProgressionTab(),
      mesocycleNumber,
      weekNumber,
      specs,
    );
  }

  protected formatWeekSetSpecs(wk: MesocycleWeekConfig): string {
    return formatSetPercentages(wk.setSpecs);
  }

  protected getWeekHint(reps: number, wk: MesocycleWeekConfig): string {
    return formatWeekRpeHint(reps, wk.setSpecs, this.trainingSettings.strengthFatigueDecay());
  }

  // --- 4-Day Workout Exercise Editor ---
  protected openAddExercise(dayNumber: 1 | 2 | 3 | 4): void {
    this.isScheduleOpen.set(true);
    this.amrapLogger.set(null);
    this.activeForm.set({
      dayNumber,
      editingEntryId: null,
      exerciseName: '',
      tier: 'primary',
      tierModifiers: { percentOffset: 0, setOffset: 0 },
      accessoryConfig: { sets: 3, minReps: 8, maxReps: 12, targetRpe: 8 },
      customSetRows: [
        {
          id: makeSetRowId(),
          setCount: 1,
          reps: 5,
          intensityMode: 'percentage',
          intensityValue: 70,
          isAmrap: false,
        },
      ],
      notes: '',
    });
  }

  protected openEditExercise(dayNumber: 1 | 2 | 3 | 4, entry: StrengthExerciseEntry): void {
    this.amrapLogger.set(null);
    this.activeForm.set({
      dayNumber,
      editingEntryId: entry.id,
      exerciseName: entry.exerciseName,
      tier: entry.tier,
      tierModifiers: entry.tierModifiers
        ? { ...entry.tierModifiers }
        : { percentOffset: 0, setOffset: 0 },
      accessoryConfig: entry.accessoryConfig
        ? { ...entry.accessoryConfig }
        : { sets: 3, minReps: 8, maxReps: 12, targetRpe: 8 },
      customSetRows: entry.customSetRows?.length
        ? entry.customSetRows.map((r) => ({ ...r }))
        : [
            {
              id: makeSetRowId(),
              setCount: 1,
              reps: 5,
              intensityMode: 'percentage',
              intensityValue: 70,
              isAmrap: false,
            },
          ],
      notes: entry.notes ?? '',
    });
  }

  protected closeForm(): void {
    this.activeForm.set(null);
  }

  protected onEscape(): void {
    if (this.activeForm()) {
      this.closeForm();
    }
  }

  protected patchFormField<K extends 'exerciseName' | 'tier' | 'notes'>(
    key: K,
    value: ExerciseFormState[K],
  ): void {
    this.activeForm.update((curr) => {
      if (!curr) return null;
      const next = { ...curr, [key]: value };
      if (key === 'exerciseName' && !curr.editingEntryId) {
        next.tierModifiers = this.defaultModifiersForExercise(String(value));
      }
      return next;
    });
  }

  protected patchTierModifier<K extends keyof TierExerciseModifiers>(key: K, value: number): void {
    if (!Number.isFinite(value)) return;
    this.activeForm.update((curr) =>
      curr
        ? {
            ...curr,
            tierModifiers: { ...curr.tierModifiers, [key]: value },
          }
        : null,
    );
  }

  protected patchAccessoryField<K extends keyof DoubleProgressionConfig>(
    key: K,
    value: number,
  ): void {
    this.activeForm.update((curr) =>
      curr
        ? {
            ...curr,
            accessoryConfig: { ...curr.accessoryConfig, [key]: value },
          }
        : null,
    );
  }

  protected addCustomSetRow(): void {
    this.activeForm.update((curr) => {
      if (!curr) return null;
      const prev = curr.customSetRows[curr.customSetRows.length - 1];
      const nextVal = prev
        ? prev.intensityMode === 'percentage'
          ? Math.min(105, prev.intensityValue + 5)
          : prev.intensityValue
        : 75;
      return {
        ...curr,
        customSetRows: [
          ...curr.customSetRows,
          {
            id: makeSetRowId(),
            setCount: prev ? prev.setCount : 1,
            reps: prev ? prev.reps : 5,
            intensityMode: prev ? prev.intensityMode : 'percentage',
            intensityValue: nextVal,
            isAmrap: false,
          },
        ],
      };
    });
  }

  protected removeCustomSetRow(rowId: string): void {
    this.activeForm.update((curr) => {
      if (!curr || curr.customSetRows.length <= 1) return curr;
      return { ...curr, customSetRows: curr.customSetRows.filter((r) => r.id !== rowId) };
    });
  }

  protected patchCustomSetRow<K extends keyof StrengthSetRow>(
    rowId: string,
    key: K,
    value: StrengthSetRow[K],
  ): void {
    this.activeForm.update((curr) => {
      if (!curr) return null;
      return {
        ...curr,
        customSetRows: curr.customSetRows.map((row) => {
          if (row.id !== rowId) return row;
          const next = { ...row, [key]: value };
          if (key === 'intensityMode') {
            next.intensityValue = (value as IntensityMode) === 'percentage' ? 75 : 8;
          }
          return next;
        }),
      };
    });
  }

  protected saveForm(): void {
    const form = this.activeForm();
    if (!form || !form.exerciseName) return;

    const payload: Omit<StrengthExerciseEntry, 'id'> = {
      exerciseName: form.exerciseName,
      tier: form.tier,
      notes: form.notes.trim() || undefined,
    };

    if (form.tier === 'primary' || form.tier === 'secondary') {
      const percentOffset = Math.min(25, Math.max(-25, Number(form.tierModifiers.percentOffset) || 0));
      const setOffset = Math.min(5, Math.max(-5, Math.round(Number(form.tierModifiers.setOffset) || 0)));
      payload.tierModifiers = { percentOffset, setOffset };
    } else if (form.tier === 'accessory') {
      const minReps = Math.max(1, Math.round(Number(form.accessoryConfig.minReps) || 8));
      const maxReps = Math.max(minReps, Math.round(Number(form.accessoryConfig.maxReps) || minReps));
      payload.accessoryConfig = {
        sets: Math.min(10, Math.max(1, Math.round(Number(form.accessoryConfig.sets) || 3))),
        minReps,
        maxReps,
        targetRpe: Math.min(10, Math.max(5, Number(form.accessoryConfig.targetRpe) || 8)),
      };
    } else if (form.tier === 'custom') {
      payload.customSetRows = form.customSetRows.map((row) => ({
        id: row.id || makeSetRowId(),
        setCount: Math.min(20, Math.max(1, Math.round(Number(row.setCount) || 1))),
        reps: Math.min(50, Math.max(1, Math.round(Number(row.reps) || 1))),
        intensityMode: row.intensityMode,
        intensityValue:
          row.intensityMode === 'percentage'
            ? Math.min(120, Math.max(20, Number(row.intensityValue) || 70))
            : Math.min(10, Math.max(5, Number(row.intensityValue) || 8)),
        isAmrap: Boolean(row.isAmrap),
      }));
    }

    if (form.editingEntryId) {
      this.strengthState.updateExercise(form.dayNumber, form.editingEntryId, payload);
    } else {
      this.strengthState.addExercise(form.dayNumber, payload);
    }

    this.activeForm.set(null);
  }

  protected removeExercise(dayNumber: 1 | 2 | 3 | 4, entryId: string): void {
    if (this.amrapLogger()?.entryId === entryId) {
      this.amrapLogger.set(null);
    }
    this.strengthState.removeExercise(dayNumber, entryId);
  }

  protected moveExercise(dayNumber: 1 | 2 | 3 | 4, fromIndex: number, toIndex: number): void {
    this.strengthState.moveExercise(dayNumber, fromIndex, toIndex);
  }

  protected onExerciseDragStart(dayNumber: 1 | 2 | 3 | 4, index: number, event: DragEvent): void {
    this.draggingExercise.set({ dayNumber, index });
    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
      event.dataTransfer.setData('text/plain', `${dayNumber}:${index}`);
    }
  }

  protected onExerciseDragOver(dayNumber: 1 | 2 | 3 | 4, index: number, event: DragEvent): void {
    const dragging = this.draggingExercise();
    if (!dragging || dragging.dayNumber !== dayNumber) return;
    event.preventDefault();
    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
    this.dragOverExercise.set({ dayNumber, index });
  }

  protected onExerciseDrop(dayNumber: 1 | 2 | 3 | 4, targetIndex: number, event: DragEvent): void {
    event.preventDefault();
    const dragging = this.draggingExercise();
    if (dragging && dragging.dayNumber === dayNumber && dragging.index !== targetIndex) {
      this.strengthState.moveExercise(dayNumber, dragging.index, targetIndex);
    }
    this.draggingExercise.set(null);
    this.dragOverExercise.set(null);
  }

  protected onExerciseDragEnd(): void {
    this.draggingExercise.set(null);
    this.dragOverExercise.set(null);
  }

  // --- Resolved Workout Rendering & AMRAP Logging ---
  protected getResolvedRows(entry: StrengthExerciseEntry): StrengthSetRow[] {
    const prog = this.program();
    return resolveExerciseSetRows(
      entry,
      prog.primaryProgression,
      prog.secondaryProgression,
      this.selectedMesocycle(),
      this.selectedWeekInMeso(),
    );
  }

  protected getRowWeight(exerciseName: string, row: StrengthSetRow): number | null {
    const oneRm = this.strengthState.getOneRepMax(exerciseName);
    if (!oneRm) return null;
    return row.intensityMode === 'percentage'
      ? calculateWeightFromPercent(oneRm, row.intensityValue)
      : estimateWeightFromRpe(oneRm, row.reps, row.intensityValue);
  }

  protected getStored1Rm(exerciseName: string): number | null {
    return this.strengthState.getOneRepMax(exerciseName);
  }

  protected openAmrapLogger(entry: StrengthExerciseEntry, row: StrengthSetRow): void {
    const current = this.amrapLogger();
    if (current?.entryId === entry.id && current.rowId === row.id) {
      this.amrapLogger.set(null);
      return;
    }
    const prescribed = this.getRowWeight(entry.exerciseName, row) ?? 135;
    this.amrapLogger.set({
      entryId: entry.id,
      rowId: row.id,
      exerciseName: entry.exerciseName,
      weight: prescribed,
      reps: row.reps,
    });
  }

  protected patchAmrapLogger(field: 'weight' | 'reps', value: number): void {
    this.amrapLogger.update((curr) => (curr ? { ...curr, [field]: value } : null));
  }

  protected submitAmrap1Rm(): void {
    const log = this.amrapLogger();
    if (!log || log.weight <= 0 || log.reps <= 0) return;
    const prev = this.strengthState.getOneRepMax(log.exerciseName);
    const updated = this.strengthState.recordAmrapAndUpdate1Rm(
      log.exerciseName,
      Number(log.weight),
      Math.round(Number(log.reps)),
    );
    const prevText = prev !== null ? ` (was ${prev})` : '';
    this.showFlash(
      `Updated ${log.exerciseName} 1RM via Epley (${log.weight} × ${log.reps}) → ${updated}${prevText}`,
    );
    this.amrapLogger.set(null);
  }

  protected resetSampleProgram(): void {
    this.strengthState.resetSampleProgram();
    this.activeForm.set(null);
    this.amrapLogger.set(null);
    this.showFlash('Reset strength template and mesocycle progressions to sample.');
  }

  protected formatModifierBadge(entry: StrengthExerciseEntry): string | null {
    if (entry.tier !== 'primary' && entry.tier !== 'secondary') return null;
    const mod = entry.tierModifiers;
    if (!mod || (mod.percentOffset === 0 && mod.setOffset === 0)) return null;
    const parts: string[] = [];
    if (mod.percentOffset !== 0) {
      parts.push(`${mod.percentOffset > 0 ? '+' : ''}${mod.percentOffset}%`);
    }
    if (mod.setOffset !== 0) {
      const abs = Math.abs(mod.setOffset);
      parts.push(`${mod.setOffset > 0 ? '+' : ''}${mod.setOffset} ${abs === 1 ? 'set' : 'sets'}`);
    }
    return parts.join(' · ');
  }

  protected tierRepArcLabel(tier: 'primary' | 'secondary'): string {
    const cfg =
      tier === 'primary'
        ? this.program().primaryProgression
        : this.program().secondaryProgression;
    return cfg.mesocycles.map((m) => `M${m.mesocycleNumber}: ${m.reps}r`).join(' → ');
  }

  private defaultModifiersForExercise(exerciseName: string): TierExerciseModifiers {
    if (exerciseName.toLowerCase() === 'deadlift') {
      return { percentOffset: -2.5, setOffset: -1 };
    }
    return { percentOffset: 0, setOffset: 0 };
  }

  private showFlash(message: string): void {
    this.lastUpdateBanner.set(message);
  }
}
