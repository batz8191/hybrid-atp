import { AtpEventSummary } from '../atp/atp.models';
import { WorkoutSlotId } from '../settings/training-settings.models';

export type DayName =
  | 'Monday'
  | 'Tuesday'
  | 'Wednesday'
  | 'Thursday'
  | 'Friday'
  | 'Saturday'
  | 'Sunday';

export type WorkoutModality = 'strength' | 'bike' | 'run';

export type QualityFocus = 'Threshold' | 'VO2 Max';

export type QualityModalityMode =
  | 'hybrid'
  | 'bike-only'
  | 'run-only'
  | 'bike-focused'
  | 'run-focused';

export type WorkoutZoneKey = 'endurance' | 'tempo' | 'threshold' | 'vo2max';

export interface IntervalPrescription {
  zone: WorkoutZoneKey;
  count: number;
  durationMinutes: number;
  recoveryMinutes: number;
  warmupMinutes: number;
  cooldownMinutes: number;
  intensityPercent: number;
  /** Formatted string e.g. "10m 70%, 2 x (10m 97%, 5m 70%), 21m 70%" */
  label: string;
}

export interface PlannedWorkout {
  slotId: WorkoutSlotId;
  title: string;
  modality: WorkoutModality;
  zone: WorkoutZoneKey | null;
  intensityPercent: number | null;
  intensityLabel: string;
  /** Primary prescription line shown below non-strength workouts, e.g. "2x10m 97%" or "74m 70%" */
  prescriptionText: string | null;
  /** Aerobic/warmup endurance minutes accompanying intervals (0 for pure endurance or strength) */
  enduranceSupportMinutes: number;
  intervalPrescription: IntervalPrescription | null;
  /** Target TSS before applying max duration cap (null for strength lifts) */
  uncappedTss: number | null;
  /** Scheduled TSS after applying max duration cap (null for strength lifts) */
  plannedTss: number | null;
  /** Uncapped duration in minutes */
  uncappedMinutes: number;
  /** Scheduled duration in minutes (<= maxMinutes) */
  plannedMinutes: number;
  maxMinutes: number;
  wasCapped: boolean;
  /** TSS pushed onward (Mon–Fri -> Sat, Sat -> Sun, Sun -> unallocated) */
  spilloverTss: number;
  /** Extra minutes pushed onward */
  spilloverMinutes: number;
  /** Where capped overflow was routed */
  spilloverTarget?: 'Sat' | 'Sun' | 'Sat/Sun' | null;
  /** Spillover TSS absorbed from earlier Mon–Fri capped workouts (shown on Saturday) */
  absorbedSpilloverTss?: number;
  isSpillover?: boolean;
  spilloverSources?: string[];
}

export interface PlannedDay {
  dayIndex: number; // 0 = Mon .. 6 = Sun
  dayName: DayName;
  shortName: string;
  /** ISO date string YYYY-MM-DD */
  date: string;
  workouts: PlannedWorkout[];
  events: AtpEventSummary[];
  totalMinutes: number;
  totalTss: number;
}

export interface WeeklySchedule {
  weekNumber: number;
  isOddWeek: boolean;
  isRecoveryWeek: boolean;
  /** Monday ISO date of the week */
  startDate: string;
  /** Sunday ISO date of the week */
  endDate: string;
  tuesdayRunFocus: QualityFocus;
  fridayBikeFocus: QualityFocus;
  qualityModalityMode: QualityModalityMode;
  qualityFocusSummary: string;
  bikeSharePercent: number;
  runSharePercent: number;
  atpTargetTss: number;
  eventTssDeducted: number;
  trainingTssBudget: number;
  scheduledTrainingTss: number;
  unallocatedOverflowTss: number;
  totalEnduranceMinutes: number;
  totalStrengthMinutes: number;
  hasSpillover: boolean;
  bikeSpilloverTss: number;
  runSpilloverTss: number;
  days: PlannedDay[];
}
