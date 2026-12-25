import { Injectable, computed, effect, signal } from '@angular/core';
import {
  AthleteProfile,
  DEFAULT_WORKOUT_MAX_MINUTES,
  DistanceUnit,
  EnduranceMaxes,
  IntervalDurationsMinutes,
  IntervalRecoveryMinutes,
  StrengthFatigueDecayPercents,
  TrainingSettings,
  WeightUnit,
  WorkoutSlotId,
  ZoneDistributionPercents,
  ZoneIntensityPercents,
  createDefaultTrainingSettings,
} from './training-settings.models';

const STORAGE_KEY = 'hybrid-athlete.settings.v2';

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
  readonly settings = signal<TrainingSettings>(loadTrainingSettings());

  readonly weightUnit = computed(() => this.settings().weightUnit);
  readonly distanceUnit = computed(() => this.settings().distanceUnit);
  readonly athleteProfile = computed(() => this.settings().athleteProfile);
  readonly enduranceMaxes = computed(() => this.settings().enduranceMaxes);
  readonly workoutMaxLengths = computed(() => this.settings().workoutMaxLengths);
  readonly zoneIntensities = computed(() => this.settings().zoneIntensities);
  readonly intervalDurations = computed(() => this.settings().intervalDurations);
  readonly intervalRecovery = computed(() => this.settings().intervalRecovery);
  readonly zoneDistribution = computed(() => this.settings().zoneDistribution);
  readonly strengthFatigueDecay = computed(() => this.settings().strengthFatigueDecay);

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.settings()));
      } catch {
        // Ignore storage errors
      }
    });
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
