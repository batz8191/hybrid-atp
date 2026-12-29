import { DOCUMENT } from '@angular/common';
import { Injectable, computed, effect, inject, signal } from '@angular/core';
import {
  AthleteProfile,
  DEFAULT_WORKOUT_MAX_MINUTES,
  DistanceUnit,
  EnduranceMaxes,
  IntervalDurationsMinutes,
  IntervalRecoveryMinutes,
  ModalityDistributionPercents,
  StrengthFatigueDecayPercents,
  TrainingSettings,
  UiScale,
  WeightUnit,
  WorkoutSlotId,
  ZoneDistributionPercents,
  ZoneIntensityPercents,
  createDefaultTrainingSettings,
} from './training-settings.models';

const STORAGE_KEY = 'hybrid-athlete.settings.v2';
const UI_SCALE_STORAGE_KEY = 'hybrid-athlete.ui-scale.v1';

const VALID_UI_SCALES: readonly UiScale[] = ['auto', '100', '125', '150', '175', '200'];

function loadUiScale(): UiScale {
  try {
    const raw = localStorage.getItem(UI_SCALE_STORAGE_KEY);
    if (raw && (VALID_UI_SCALES as readonly string[]).includes(raw)) {
      return raw as UiScale;
    }
  } catch {
    // Ignore storage errors
  }
  return 'auto';
}

function loadTrainingSettings(): TrainingSettings {
  const defaults = createDefaultTrainingSettings();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<TrainingSettings>;
    return {
      weightUnit: parsed.weightUnit === 'kg' ? 'kg' : 'lb',
      distanceUnit: parsed.distanceUnit === 'km' ? 'km' : 'mi',
      athleteProfile: { ...defaults.athleteProfile, ...(parsed.athleteProfile ?? {}) },
      enduranceMaxes: { ...defaults.enduranceMaxes, ...(parsed.enduranceMaxes ?? {}) },
      workoutMaxLengths: { ...defaults.workoutMaxLengths, ...(parsed.workoutMaxLengths ?? {}) },
      zoneIntensities: { ...defaults.zoneIntensities, ...(parsed.zoneIntensities ?? {}) },
      intervalDurations: { ...defaults.intervalDurations, ...(parsed.intervalDurations ?? {}) },
      intervalRecovery: { ...defaults.intervalRecovery, ...(parsed.intervalRecovery ?? {}) },
      warmupMinutes: parsed.warmupMinutes ?? defaults.warmupMinutes,
      zoneDistribution: { ...defaults.zoneDistribution, ...(parsed.zoneDistribution ?? {}) },
      modalityDistribution: {
        ...defaults.modalityDistribution,
        ...(parsed.modalityDistribution ?? {}),
      },
      strengthFatigueDecay: {
        ...defaults.strengthFatigueDecay,
        ...(parsed.strengthFatigueDecay ?? {}),
      },
    };
  } catch {
    return defaults;
  }
}

@Injectable({
  providedIn: 'root',
})
export class TrainingSettingsService {
  private readonly document = inject(DOCUMENT);

  readonly settings = signal<TrainingSettings>(loadTrainingSettings());
  /** Per-device UI scale override (stored locally, never synced across devices) */
  readonly uiScale = signal<UiScale>(loadUiScale());

  readonly weightUnit = computed(() => this.settings().weightUnit);
  readonly distanceUnit = computed(() => this.settings().distanceUnit);
  readonly athleteProfile = computed(() => this.settings().athleteProfile);
  readonly enduranceMaxes = computed(() => this.settings().enduranceMaxes);
  readonly workoutMaxLengths = computed(() => this.settings().workoutMaxLengths);
  readonly zoneIntensities = computed(() => this.settings().zoneIntensities);
  readonly intervalDurations = computed(() => this.settings().intervalDurations);
  readonly intervalRecovery = computed(() => this.settings().intervalRecovery);
  readonly zoneDistribution = computed(() => this.settings().zoneDistribution);
  readonly modalityDistribution = computed(() => this.settings().modalityDistribution);
  readonly strengthFatigueDecay = computed(() => this.settings().strengthFatigueDecay);

  constructor() {
    this.applyUiScaleToDocument(this.uiScale());

    effect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings()));
      } catch {
        // Ignore storage errors
      }
    });

    effect(() => {
      const scale = this.uiScale();
      this.applyUiScaleToDocument(scale);
      try {
        localStorage.setItem(UI_SCALE_STORAGE_KEY, scale);
      } catch {
        // Ignore storage errors
      }
    });
  }

  setUiScale(scale: UiScale): void {
    if ((VALID_UI_SCALES as readonly string[]).includes(scale)) {
      this.uiScale.set(scale);
    }
  }

  private applyUiScaleToDocument(scale: UiScale): void {
    const root = this.document?.documentElement;
    if (!root) return;
    if (scale === 'auto') {
      root.removeAttribute('data-ui-scale');
    } else {
      root.setAttribute('data-ui-scale', scale);
    }
  }

  setWeightUnit(unit: WeightUnit): void {
    this.settings.update((curr) => ({ ...curr, weightUnit: unit }));
  }

  setDistanceUnit(unit: DistanceUnit): void {
    this.settings.update((curr) => ({ ...curr, distanceUnit: unit }));
  }

  updateAthleteProfile(patch: Partial<AthleteProfile>): void {
    this.settings.update((curr) => ({
      ...curr,
      athleteProfile: { ...curr.athleteProfile, ...patch },
    }));
  }

  updateEnduranceMaxes(patch: Partial<EnduranceMaxes>): void {
    this.settings.update((curr) => ({
      ...curr,
      enduranceMaxes: { ...curr.enduranceMaxes, ...patch },
    }));
  }

  setWorkoutMaxLength(slot: WorkoutSlotId, minutes: number): void {
    const clamped = Math.min(360, Math.max(15, Math.round(minutes)));
    this.settings.update((curr) => ({
      ...curr,
      workoutMaxLengths: { ...curr.workoutMaxLengths, [slot]: clamped },
    }));
  }

  setAllWorkoutMaxLengths(minutes: number): void {
    const clamped = Math.min(360, Math.max(15, Math.round(minutes)));
    this.settings.update((curr) => {
      const next = { ...curr.workoutMaxLengths };
      for (const key of Object.keys(next) as WorkoutSlotId[]) {
        next[key] = clamped;
      }
      return { ...curr, workoutMaxLengths: next };
    });
  }

  updateZoneIntensities(patch: Partial<ZoneIntensityPercents>): void {
    this.settings.update((curr) => ({
      ...curr,
      zoneIntensities: { ...curr.zoneIntensities, ...patch },
    }));
  }

  updateIntervalDurations(patch: Partial<IntervalDurationsMinutes>): void {
    this.settings.update((curr) => ({
      ...curr,
      intervalDurations: { ...curr.intervalDurations, ...patch },
    }));
  }

  updateIntervalRecovery(patch: Partial<IntervalRecoveryMinutes>): void {
    this.settings.update((curr) => ({
      ...curr,
      intervalRecovery: { ...curr.intervalRecovery, ...patch },
    }));
  }

  updateZoneDistribution(patch: Partial<ZoneDistributionPercents>): void {
    this.settings.update((curr) => ({
      ...curr,
      zoneDistribution: { ...curr.zoneDistribution, ...patch },
    }));
  }

  setModalityDistribution(bikePercent: number): void {
    const bike = Math.min(100, Math.max(0, Math.round(bikePercent)));
    const run = 100 - bike;
    this.settings.update((curr) => ({
      ...curr,
      modalityDistribution: { bike, run },
    }));
  }

  updateModalityDistribution(patch: Partial<ModalityDistributionPercents>): void {
    if (patch.bike !== undefined && Number.isFinite(patch.bike)) {
      this.setModalityDistribution(patch.bike);
    } else if (patch.run !== undefined && Number.isFinite(patch.run)) {
      this.setModalityDistribution(100 - patch.run);
    }
  }

  updateStrengthFatigueDecay(patch: Partial<StrengthFatigueDecayPercents>): void {
    this.settings.update((curr) => ({
      ...curr,
      strengthFatigueDecay: { ...curr.strengthFatigueDecay, ...patch },
    }));
  }

  resetWorkoutMaxLengths(): void {
    this.setAllWorkoutMaxLengths(DEFAULT_WORKOUT_MAX_MINUTES);
  }

  resetAllSettings(): void {
    this.settings.set(createDefaultTrainingSettings());
  }

  reloadFromStorage(): void {
    this.settings.set(loadTrainingSettings());
  }
}
