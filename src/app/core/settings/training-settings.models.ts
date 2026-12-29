export type WorkoutSlotId =
  | 'mon-deadlift'
  | 'mon-easy-bike'
  | 'tue-hard-run'
  | 'tue-bench'
  | 'wed-long-ride'
  | 'wed-short-run'
  | 'thu-squat'
  | 'thu-medium-run'
  | 'fri-log-press'
  | 'fri-long-bike'
  | 'sat-long-ride'
  | 'sat-long-run'
  | 'sun-spillover-bike'
  | 'sun-spillover-run';

export interface WorkoutCapDefinition {
  id: WorkoutSlotId;
  day: string;
  label: string;
  modality: 'strength' | 'bike' | 'run';
  defaultMaxMinutes: number;
}

export const DEFAULT_WORKOUT_MAX_MINUTES = 90;

export const WORKOUT_CAP_DEFINITIONS: readonly WorkoutCapDefinition[] = [
  { id: 'mon-deadlift', day: 'Mon', label: 'Deadlift', modality: 'strength', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'mon-easy-bike', day: 'Mon', label: 'Easy Bike', modality: 'bike', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'tue-hard-run', day: 'Tue', label: 'Hard Run', modality: 'run', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'tue-bench', day: 'Tue', label: 'Bench', modality: 'strength', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'wed-long-ride', day: 'Wed', label: 'Long Ride (Wed)', modality: 'bike', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'wed-short-run', day: 'Wed', label: 'Short Run', modality: 'run', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'thu-squat', day: 'Thu', label: 'Squat', modality: 'strength', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'thu-medium-run', day: 'Thu', label: 'Medium Run', modality: 'run', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'fri-log-press', day: 'Fri', label: 'Log Press', modality: 'strength', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'fri-long-bike', day: 'Fri', label: 'Long Bike (Quality)', modality: 'bike', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'sat-long-ride', day: 'Sat', label: 'Long Ride (Sat)', modality: 'bike', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'sat-long-run', day: 'Sat', label: 'Long Run (Sat)', modality: 'run', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'sun-spillover-bike', day: 'Sun', label: 'Spillover Bike', modality: 'bike', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
  { id: 'sun-spillover-run', day: 'Sun', label: 'Spillover Run', modality: 'run', defaultMaxMinutes: DEFAULT_WORKOUT_MAX_MINUTES },
] as const;

export type WorkoutMaxLengths = Record<WorkoutSlotId, number>;

export interface ZoneIntensityPercents {
  endurance: number; // default 70%
  tempo: number; // default 89%
  threshold: number; // default 97%
  vo2max: number; // default 106%
}

export interface IntervalDurationsMinutes {
  tempo: number; // default 20m
  threshold: number; // default 10m
  vo2max: number; // default 4m
}

export interface IntervalRecoveryMinutes {
  tempo: number; // default 10m
  threshold: number; // default 5m
  vo2max: number; // default 3m
}

export interface ZoneDistributionPercents {
  endurance: number; // default 80%
  tempo: number; // default 13%
  threshold: number; // default 4%
  vo2max: number; // default 3%
}

export interface ModalityDistributionPercents {
  /** Target Bike % of weekly endurance TSS (default 60%) */
  bike: number;
  /** Target Run % of weekly endurance TSS (default 40%) */
  run: number;
}

export interface StrengthFatigueDecayPercents {
  /** Per-set fatigue decay % for 1–3 reps (default 0.5%) */
  reps1To3: number;
  /** Per-set fatigue decay % for 4–7 reps (default 1.5%) */
  reps4To7: number;
  /** Per-set fatigue decay % for 8+ reps (default 2.25%) */
  reps8Plus: number;
}

export type WeightUnit = 'lb' | 'kg';
export type DistanceUnit = 'mi' | 'km';
export type AthleteSex = 'male' | 'female';
export type UiScale = 'auto' | '100' | '125' | '150' | '175' | '200';

export interface UiScaleOption {
  value: UiScale;
  label: string;
  description: string;
}

export const UI_SCALE_OPTIONS: readonly UiScaleOption[] = [
  { value: 'auto', label: 'Auto', description: 'Device default' },
  { value: '100', label: '100%', description: 'Standard' },
  { value: '125', label: '125%', description: 'Medium' },
  { value: '150', label: '150%', description: 'Large' },
  { value: '175', label: '175%', description: 'Extra large' },
  { value: '200', label: '200%', description: 'Maximum' },
] as const;

export interface AthleteProfile {
  sex: AthleteSex;
  /** Bodyweight in the active weightUnit (lb or kg) */
  bodyweight: number;
  restingHrBpm: number;
}

export interface EnduranceMaxes {
  /** Cycling Functional Threshold Power in Watts */
  ftpWatts: number;
  /** Running Threshold Pace in seconds per distance unit (e.g. 420s = 7:00 /mi) */
  thresholdPaceSeconds: number;
  /** Lactate Threshold Heart Rate in bpm */
  thresholdHrBpm: number;
}

export interface TrainingSettings {
  weightUnit: WeightUnit;
  distanceUnit: DistanceUnit;
  athleteProfile: AthleteProfile;
  enduranceMaxes: EnduranceMaxes;
  workoutMaxLengths: WorkoutMaxLengths;
  zoneIntensities: ZoneIntensityPercents;
  intervalDurations: IntervalDurationsMinutes;
  intervalRecovery: IntervalRecoveryMinutes;
  warmupMinutes: number;
  zoneDistribution: ZoneDistributionPercents;
  modalityDistribution: ModalityDistributionPercents;
  strengthFatigueDecay: StrengthFatigueDecayPercents;
}

export const DEFAULT_ZONE_INTENSITIES: ZoneIntensityPercents = {
  endurance: 70,
  tempo: 89,
  threshold: 97,
  vo2max: 106,
};

export const DEFAULT_INTERVAL_DURATIONS: IntervalDurationsMinutes = {
  tempo: 20,
  threshold: 10,
  vo2max: 4,
};

export const DEFAULT_INTERVAL_RECOVERY: IntervalRecoveryMinutes = {
  tempo: 10,
  threshold: 5,
  vo2max: 3,
};

export const DEFAULT_WARMUP_MINUTES = 10;

export const DEFAULT_ZONE_DISTRIBUTION: ZoneDistributionPercents = {
  endurance: 80,
  tempo: 13,
  threshold: 4,
  vo2max: 3,
};

export const DEFAULT_MODALITY_DISTRIBUTION: ModalityDistributionPercents = {
  bike: 60,
  run: 40,
};

export const DEFAULT_STRENGTH_FATIGUE_DECAY: StrengthFatigueDecayPercents = {
  reps1To3: 0.5,
  reps4To7: 1.5,
  reps8Plus: 2.25,
};

export function createDefaultWorkoutMaxLengths(): WorkoutMaxLengths {
  const caps = {} as WorkoutMaxLengths;
  for (const def of WORKOUT_CAP_DEFINITIONS) {
    caps[def.id] = def.defaultMaxMinutes;
  }
  return caps;
}

export const DEFAULT_ATHLETE_PROFILE: AthleteProfile = {
  sex: 'male',
  bodyweight: 185,
  restingHrBpm: 55,
};

export const DEFAULT_ENDURANCE_MAXES: EnduranceMaxes = {
  ftpWatts: 260,
  thresholdPaceSeconds: 420, // 7:00 /mi
  thresholdHrBpm: 169,
};

export function createDefaultTrainingSettings(): TrainingSettings {
  return {
    weightUnit: 'lb',
    distanceUnit: 'mi',
    athleteProfile: { ...DEFAULT_ATHLETE_PROFILE },
    enduranceMaxes: { ...DEFAULT_ENDURANCE_MAXES },
    workoutMaxLengths: createDefaultWorkoutMaxLengths(),
    zoneIntensities: { ...DEFAULT_ZONE_INTENSITIES },
    intervalDurations: { ...DEFAULT_INTERVAL_DURATIONS },
    intervalRecovery: { ...DEFAULT_INTERVAL_RECOVERY },
    warmupMinutes: DEFAULT_WARMUP_MINUTES,
    zoneDistribution: { ...DEFAULT_ZONE_DISTRIBUTION },
    modalityDistribution: { ...DEFAULT_MODALITY_DISTRIBUTION },
    strengthFatigueDecay: { ...DEFAULT_STRENGTH_FATIGUE_DECAY },
  };
}

export function formatPaceSeconds(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return '--:--';
  const rounded = Math.round(totalSeconds);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}
