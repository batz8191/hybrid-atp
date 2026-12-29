import { addDays, formatIsoDate, parseIsoDate } from '../atp/atp-calculator';
import { AtpWeekPlan } from '../atp/atp.models';
import {
  DEFAULT_WORKOUT_MAX_MINUTES,
  TrainingSettings,
  WorkoutMaxLengths,
  WorkoutSlotId,
} from '../settings/training-settings.models';
import {
  DayName,
  IntervalPrescription,
  PlannedDay,
  PlannedWorkout,
  QualityFocus,
  QualityModalityMode,
  WeeklySchedule,
  WorkoutZoneKey,
} from './weekly-plan.models';

interface EnduranceSlotSpec {
  slotId: WorkoutSlotId;
  dayIndex: number; // 0=Mon .. 5=Sat
  title: string;
  modality: 'bike' | 'run';
  zone: WorkoutZoneKey;
  /** Share within its modality's weekly endurance pool (bike slots sum to 1.0, run slots sum to 1.0) */
  modalityShare: number;
}

interface StrengthSlotSpec {
  slotId: WorkoutSlotId;
  dayIndex: number;
  title: string;
  baseMinutes: number;
  recoveryMinutes: number;
}

interface SlotIntervalCfg {
  count: number;
  duration: number;
  recovery: number;
  percent: number;
  zone: WorkoutZoneKey;
}

const DAY_META: readonly { dayName: DayName; shortName: string }[] = [
  { dayName: 'Monday', shortName: 'Mon' },
  { dayName: 'Tuesday', shortName: 'Tue' },
  { dayName: 'Wednesday', shortName: 'Wed' },
  { dayName: 'Thursday', shortName: 'Thu' },
  { dayName: 'Friday', shortName: 'Fri' },
  { dayName: 'Saturday', shortName: 'Sat' },
  { dayName: 'Sunday', shortName: 'Sun' },
];

/**
 * Minimum share (25%) a modality must have before receiving main quality workouts
 * (Threshold / VO2 Max / Tempo). Below this share, all quality workouts move to the
 * dominant modality while the minor modality receives pure easy endurance work.
 */
export const MIN_QUALITY_MODALITY_SHARE = 0.25;

const STRENGTH_SPECS: readonly StrengthSlotSpec[] = [
  { slotId: 'mon-deadlift', dayIndex: 0, title: 'Deadlift', baseMinutes: 50, recoveryMinutes: 35 },
  { slotId: 'tue-bench', dayIndex: 1, title: 'Bench', baseMinutes: 45, recoveryMinutes: 30 },
  { slotId: 'thu-squat', dayIndex: 3, title: 'Squat', baseMinutes: 50, recoveryMinutes: 35 },
  { slotId: 'fri-log-press', dayIndex: 4, title: 'Log Press', baseMinutes: 45, recoveryMinutes: 30 },
];

/**
 * Standard Coggan TSS per hour for a given intensity percentage of FTP/Threshold:
 *   IF = intensityPercent / 100
 *   TSS/hr = IF^2 * 100
 */
export function tssPerHourForPercent(intensityPercent: number): number {
  const intensityFactor = Math.max(0.2, intensityPercent / 100);
  return intensityFactor * intensityFactor * 100;
}

export function tssForDurationAtPercent(minutes: number, intensityPercent: number): number {
  if (minutes <= 0) return 0;
  return (minutes / 60) * tssPerHourForPercent(intensityPercent);
}

export function minutesForTssAtPercent(tss: number, intensityPercent: number): number {
  if (tss <= 0) return 0;
  return (tss / tssPerHourForPercent(intensityPercent)) * 60;
}

function getMondayOfWeek(isoDate: string): string {
  const date = parseIsoDate(isoDate);
  const utcDay = date.getUTCDay(); // 0=Sun..6=Sat
  const offsetToMonday = utcDay === 0 ? -6 : 1 - utcDay;
  date.setUTCDate(date.getUTCDate() + offsetToMonday);
  return formatIsoDate(date);
}

function getMondayBasedDayIndex(isoDate: string): number {
  const utcDay = parseIsoDate(isoDate).getUTCDay(); // 0=Sun..6=Sat
  return utcDay === 0 ? 6 : utcDay - 1;
}

function getCap(caps: WorkoutMaxLengths, slotId: WorkoutSlotId): number {
  const value = caps[slotId];
  return Number.isFinite(value) && value > 0 ? Math.round(value) : DEFAULT_WORKOUT_MAX_MINUTES;
}

function computeIntervalCount(targetZoneTss: number, singleIntervalTss: number): number {
  if (targetZoneTss <= 0 || singleIntervalTss <= 0) return 0;
  if (targetZoneTss < singleIntervalTss * 0.35) return 0;
  return Math.max(1, Math.round(targetZoneTss / singleIntervalTss));
}

function buildEnduranceSpecs(
  mode: QualityModalityMode,
  quality1Zone: WorkoutZoneKey,
  quality2Zone: WorkoutZoneKey,
  bikeShare: number,
  runShare: number,
  minorEnduranceMinutes: number,
): readonly EnduranceSlotSpec[] {
  if (mode === 'bike-only') {
    // 6 bike sessions Mon–Sat (shares sum to 1.00); Tue & Fri carry Threshold/VO2, Sat carries Tempo
    return [
      { slotId: 'mon-easy-bike', dayIndex: 0, title: 'Easy Bike', modality: 'bike', zone: 'endurance', modalityShare: 0.12 },
      { slotId: 'tue-hard-run', dayIndex: 1, title: 'Hard Bike', modality: 'bike', zone: quality1Zone, modalityShare: 0.13 },
      { slotId: 'wed-long-ride', dayIndex: 2, title: 'Long Ride', modality: 'bike', zone: 'endurance', modalityShare: 0.18 },
      { slotId: 'thu-medium-run', dayIndex: 3, title: 'Medium Ride', modality: 'bike', zone: 'endurance', modalityShare: 0.15 },
      { slotId: 'fri-long-bike', dayIndex: 4, title: 'Long Bike', modality: 'bike', zone: quality2Zone, modalityShare: 0.14 },
      { slotId: 'sat-long-ride', dayIndex: 5, title: 'Long Ride', modality: 'bike', zone: 'tempo', modalityShare: 0.28 },
    ];
  }

  if (mode === 'run-only') {
    // 6 run sessions Mon–Sat (shares sum to 1.00); Tue & Fri carry Threshold/VO2, Sat carries Tempo
    return [
      { slotId: 'mon-easy-bike', dayIndex: 0, title: 'Easy Run', modality: 'run', zone: 'endurance', modalityShare: 0.12 },
      { slotId: 'tue-hard-run', dayIndex: 1, title: 'Hard Run', modality: 'run', zone: quality1Zone, modalityShare: 0.13 },
      { slotId: 'wed-short-run', dayIndex: 2, title: 'Short Run', modality: 'run', zone: 'endurance', modalityShare: 0.15 },
      { slotId: 'thu-medium-run', dayIndex: 3, title: 'Medium Run', modality: 'run', zone: 'endurance', modalityShare: 0.18 },
      { slotId: 'fri-long-bike', dayIndex: 4, title: 'Hard Run', modality: 'run', zone: quality2Zone, modalityShare: 0.14 },
      { slotId: 'sat-long-run', dayIndex: 5, title: 'Long Run', modality: 'run', zone: 'tempo', modalityShare: 0.28 },
    ];
  }

  if (mode === 'bike-focused') {
    // All 3 quality workouts on Bike (Wed, Fri, Sat); minor Run volume is pure easy endurance
    const bikeSpecs: EnduranceSlotSpec[] = [
      { slotId: 'mon-easy-bike', dayIndex: 0, title: 'Easy Bike', modality: 'bike', zone: 'endurance', modalityShare: 0.15 },
      { slotId: 'wed-long-ride', dayIndex: 2, title: 'Hard Ride', modality: 'bike', zone: quality1Zone, modalityShare: 0.25 },
      { slotId: 'fri-long-bike', dayIndex: 4, title: 'Long Bike', modality: 'bike', zone: quality2Zone, modalityShare: 0.20 },
      { slotId: 'sat-long-ride', dayIndex: 5, title: 'Long Ride', modality: 'bike', zone: 'tempo', modalityShare: 0.40 },
    ];
    const runSpecs: EnduranceSlotSpec[] =
      minorEnduranceMinutes < 40
        ? [{ slotId: 'sat-long-run', dayIndex: 5, title: 'Easy Run', modality: 'run', zone: 'endurance', modalityShare: 1.0 }]
        : minorEnduranceMinutes < 75
          ? [
              { slotId: 'thu-medium-run', dayIndex: 3, title: 'Easy Run', modality: 'run', zone: 'endurance', modalityShare: 0.40 },
              { slotId: 'sat-long-run', dayIndex: 5, title: 'Long Run', modality: 'run', zone: 'endurance', modalityShare: 0.60 },
            ]
          : [
              { slotId: 'tue-hard-run', dayIndex: 1, title: 'Easy Run', modality: 'run', zone: 'endurance', modalityShare: 0.25 },
              { slotId: 'thu-medium-run', dayIndex: 3, title: 'Medium Run', modality: 'run', zone: 'endurance', modalityShare: 0.30 },
              { slotId: 'sat-long-run', dayIndex: 5, title: 'Long Run', modality: 'run', zone: 'endurance', modalityShare: 0.45 },
            ];
    return [...bikeSpecs, ...runSpecs].sort((a, b) => a.dayIndex - b.dayIndex);
  }

  if (mode === 'run-focused') {
    // All 3 quality workouts on Run (Tue, Thu, Sat); minor Bike volume is pure easy endurance
    const runSpecs: EnduranceSlotSpec[] = [
      { slotId: 'tue-hard-run', dayIndex: 1, title: 'Hard Run', modality: 'run', zone: quality1Zone, modalityShare: 0.15 },
      { slotId: 'wed-short-run', dayIndex: 2, title: 'Short Run', modality: 'run', zone: 'endurance', modalityShare: 0.15 },
      { slotId: 'thu-medium-run', dayIndex: 3, title: 'Hard Run', modality: 'run', zone: quality2Zone, modalityShare: 0.25 },
      { slotId: 'sat-long-run', dayIndex: 5, title: 'Long Run', modality: 'run', zone: 'tempo', modalityShare: 0.45 },
    ];
    const bikeSpecs: EnduranceSlotSpec[] =
      minorEnduranceMinutes < 45
        ? [{ slotId: 'sat-long-ride', dayIndex: 5, title: 'Easy Ride', modality: 'bike', zone: 'endurance', modalityShare: 1.0 }]
        : minorEnduranceMinutes < 90
          ? [
              { slotId: 'mon-easy-bike', dayIndex: 0, title: 'Easy Bike', modality: 'bike', zone: 'endurance', modalityShare: 0.40 },
              { slotId: 'sat-long-ride', dayIndex: 5, title: 'Long Ride', modality: 'bike', zone: 'endurance', modalityShare: 0.60 },
            ]
          : [
              { slotId: 'mon-easy-bike', dayIndex: 0, title: 'Easy Bike', modality: 'bike', zone: 'endurance', modalityShare: 0.25 },
              { slotId: 'fri-long-bike', dayIndex: 4, title: 'Easy Bike', modality: 'bike', zone: 'endurance', modalityShare: 0.30 },
              { slotId: 'sat-long-ride', dayIndex: 5, title: 'Long Ride', modality: 'bike', zone: 'endurance', modalityShare: 0.45 },
            ];
    return [...bikeSpecs, ...runSpecs].sort((a, b) => a.dayIndex - b.dayIndex);
  }

  // Balanced Hybrid (both bike >= 25% and run >= 25%):
  // Within Bike (sums to 1.00): Mon 15%, Wed 25%, Fri 20%, Sat 40%
  // Within Run  (sums to 1.00): Tue 15%, Wed 15%, Thu 25%, Sat 45%
  // Tempo goes on Saturday Long Ride when bike >= run, or Saturday Long Run when run > bike.
  const tempoOnBike = bikeShare >= runShare;
  return [
    { slotId: 'mon-easy-bike', dayIndex: 0, title: 'Easy Bike', modality: 'bike', zone: 'endurance', modalityShare: 0.15 },
    { slotId: 'tue-hard-run', dayIndex: 1, title: 'Hard Run', modality: 'run', zone: quality1Zone, modalityShare: 0.15 },
    { slotId: 'wed-long-ride', dayIndex: 2, title: 'Long Ride', modality: 'bike', zone: 'endurance', modalityShare: 0.25 },
    { slotId: 'wed-short-run', dayIndex: 2, title: 'Short Run', modality: 'run', zone: 'endurance', modalityShare: 0.15 },
    { slotId: 'thu-medium-run', dayIndex: 3, title: 'Medium Run', modality: 'run', zone: 'endurance', modalityShare: 0.25 },
    { slotId: 'fri-long-bike', dayIndex: 4, title: 'Long Bike', modality: 'bike', zone: quality2Zone, modalityShare: 0.20 },
    { slotId: 'sat-long-ride', dayIndex: 5, title: 'Long Ride', modality: 'bike', zone: tempoOnBike ? 'tempo' : 'endurance', modalityShare: 0.40 },
    { slotId: 'sat-long-run', dayIndex: 5, title: 'Long Run', modality: 'run', zone: tempoOnBike ? 'endurance' : 'tempo', modalityShare: 0.45 },
  ];
}

function zoneDisplayName(zone: WorkoutZoneKey): string {
  switch (zone) {
    case 'endurance':
      return 'Endurance';
    case 'tempo':
      return 'Tempo';
    case 'threshold':
      return 'Threshold';
    case 'vo2max':
      return 'VO2 Max';
  }
}

function buildWorkoutFromTss(
  spec: EnduranceSlotSpec,
  desiredEnduranceTss: number,
  absorbedSpilloverTss: number,
  intervalCfg: SlotIntervalCfg | undefined,
  settings: TrainingSettings,
): { workout: PlannedWorkout; overflowTss: number } {
  const { workoutMaxLengths, zoneIntensities, warmupMinutes } = settings;
  const maxMinutes = getCap(workoutMaxLengths, spec.slotId);
  const endPct = zoneIntensities.endurance;

  const totalDesiredEnduranceTss = desiredEnduranceTss + absorbedSpilloverTss;
  const desiredEnduranceMin = minutesForTssAtPercent(totalDesiredEnduranceTss, endPct);

  const hasIntervals = intervalCfg !== undefined && intervalCfg.count > 0;
  const rawIntervalMin = hasIntervals ? intervalCfg.count * intervalCfg.duration : 0;
  const rawIntervalTss = hasIntervals
    ? tssForDurationAtPercent(rawIntervalMin, intervalCfg.percent)
    : 0;

  const uncappedTotalTss = rawIntervalTss + totalDesiredEnduranceTss;
  const uncappedTotalMin = Math.round(rawIntervalMin + desiredEnduranceMin);

  let scheduledIntervalCount = hasIntervals ? intervalCfg.count : 0;
  let scheduledIntervalMin = rawIntervalMin;
  let scheduledEnduranceMin = Math.round(desiredEnduranceMin);

  const wasCapped = uncappedTotalMin > maxMinutes;
  if (wasCapped) {
    if (hasIntervals && rawIntervalMin > maxMinutes) {
      scheduledIntervalCount = Math.floor(maxMinutes / intervalCfg.duration);
      scheduledIntervalMin = scheduledIntervalCount * intervalCfg.duration;
      scheduledEnduranceMin = Math.max(0, maxMinutes - scheduledIntervalMin);
    } else {
      scheduledEnduranceMin = Math.max(0, maxMinutes - scheduledIntervalMin);
    }
  }

  const plannedMinutes = scheduledIntervalMin + scheduledEnduranceMin;
  const scheduledIntervalTss =
    hasIntervals && scheduledIntervalCount > 0
      ? tssForDurationAtPercent(scheduledIntervalMin, intervalCfg.percent)
      : 0;
  const scheduledEnduranceTss = tssForDurationAtPercent(scheduledEnduranceMin, endPct);
  const plannedTss = Math.round(scheduledIntervalTss + scheduledEnduranceTss);
  const overflowTss = wasCapped ? Math.max(0, uncappedTotalTss - (scheduledIntervalTss + scheduledEnduranceTss)) : 0;
  const spilloverTss = Math.round(overflowTss);
  const spilloverMinutes = wasCapped ? Math.max(0, uncappedTotalMin - plannedMinutes) : 0;

  let intervalPrescription: IntervalPrescription | null = null;
  let prescriptionText: string;
  let effectiveZone: WorkoutZoneKey = spec.zone;
  let effectivePercent = zoneIntensities[spec.zone];

  if (hasIntervals && scheduledIntervalCount > 0) {
    const actualWarmup = Math.min(warmupMinutes, scheduledEnduranceMin);
    const remainingAfterWarmup = Math.max(0, scheduledEnduranceMin - actualWarmup);
    const maxRecoveryPerRep = Math.floor(remainingAfterWarmup / scheduledIntervalCount);
    const actualRecovery = Math.min(intervalCfg.recovery, maxRecoveryPerRep);
    const totalRecovery = actualRecovery * scheduledIntervalCount;
    const actualCooldown = Math.max(0, remainingAfterWarmup - totalRecovery);

    const parts: string[] = [];
    if (actualWarmup > 0) {
      parts.push(`${actualWarmup}m ${endPct}%`);
    }
    if (actualRecovery > 0) {
      parts.push(
        `${scheduledIntervalCount} x (${intervalCfg.duration}m ${intervalCfg.percent}%, ${actualRecovery}m ${endPct}%)`,
      );
    } else {
      parts.push(`${scheduledIntervalCount} x ${intervalCfg.duration}m ${intervalCfg.percent}%`);
    }
    if (actualCooldown > 0) {
      parts.push(`${actualCooldown}m ${endPct}%`);
    }

    const label = parts.join(', ');
    intervalPrescription = {
      zone: intervalCfg.zone,
      count: scheduledIntervalCount,
      durationMinutes: intervalCfg.duration,
      recoveryMinutes: actualRecovery,
      warmupMinutes: actualWarmup,
      cooldownMinutes: actualCooldown,
      intensityPercent: intervalCfg.percent,
      label,
    };
    prescriptionText = label;
    effectiveZone = intervalCfg.zone;
    effectivePercent = intervalCfg.percent;
  } else {
    effectiveZone = 'endurance';
    effectivePercent = endPct;
    prescriptionText = plannedMinutes > 0 ? `${plannedMinutes}m ${endPct}%` : 'Rest / Event';
  }

  return {
    overflowTss,
    workout: {
      slotId: spec.slotId,
      title: spec.title,
      modality: spec.modality,
      zone: effectiveZone,
      intensityPercent: effectivePercent,
      intensityLabel: `${zoneDisplayName(effectiveZone)} ${effectivePercent}%`,
      prescriptionText,
      enduranceSupportMinutes: intervalPrescription ? scheduledEnduranceMin : 0,
      intervalPrescription,
      uncappedTss: Math.round(uncappedTotalTss),
      plannedTss,
      uncappedMinutes: uncappedTotalMin,
      plannedMinutes,
      maxMinutes,
      wasCapped,
      spilloverTss,
      spilloverMinutes,
      spilloverTarget: null,
      absorbedSpilloverTss: Math.round(absorbedSpilloverTss),
    },
  };
}

export function generateWeeklyPlan(
  week: Pick<
    AtpWeekPlan,
    'weekNumber' | 'startDate' | 'endDate' | 'isRecoveryWeek' | 'plannedWeeklyTss' | 'events' | 'eventTssTotal'
  >,
  settings: TrainingSettings,
): WeeklySchedule {
  const { workoutMaxLengths, zoneIntensities, intervalDurations, intervalRecovery, zoneDistribution } =
    settings;

  const mondayStart = getMondayOfWeek(week.startDate);
  const sundayEnd = addDays(mondayStart, 6);
  const isOddWeek = week.weekNumber % 2 === 1;

  const tuesdayRunFocus: QualityFocus = isOddWeek ? 'Threshold' : 'VO2 Max';
  const fridayBikeFocus: QualityFocus = isOddWeek ? 'VO2 Max' : 'Threshold';

  const atpTargetTss = Math.max(0, Math.round(week.plannedWeeklyTss));
  const eventTssDeducted = Math.max(0, Math.round(week.eventTssTotal));
  const trainingTssBudget = Math.max(0, atpTargetTss - eventTssDeducted);

  const days: PlannedDay[] = DAY_META.map((meta, idx) => ({
    dayIndex: idx,
    dayName: meta.dayName,
    shortName: meta.shortName,
    date: addDays(mondayStart, idx),
    workouts: [],
    events: [],
    totalMinutes: 0,
    totalTss: 0,
  }));

  for (const eventSummary of week.events) {
    const dayIdx = getMondayBasedDayIndex(eventSummary.event.date);
    days[dayIdx].events.push(eventSummary);
  }

  // Weekly zone TSS targets (from normalized zone distribution)
  const distSum = Math.max(
    1,
    zoneDistribution.endurance +
      zoneDistribution.tempo +
      zoneDistribution.threshold +
      zoneDistribution.vo2max,
  );
  const tempoTargetTss = trainingTssBudget * (zoneDistribution.tempo / distSum);
  const thresholdTargetTss = trainingTssBudget * (zoneDistribution.threshold / distSum);
  const vo2maxTargetTss = trainingTssBudget * (zoneDistribution.vo2max / distSum);

  const thresholdIntervalTss = tssForDurationAtPercent(
    intervalDurations.threshold,
    zoneIntensities.threshold,
  );
  const vo2maxIntervalTss = tssForDurationAtPercent(
    intervalDurations.vo2max,
    zoneIntensities.vo2max,
  );
  const tempoIntervalTss = tssForDurationAtPercent(intervalDurations.tempo, zoneIntensities.tempo);

  const thresholdIntervals = computeIntervalCount(thresholdTargetTss, thresholdIntervalTss);
  const vo2maxIntervals = computeIntervalCount(vo2maxTargetTss, vo2maxIntervalTss);
  const totalTempoIntervals = computeIntervalCount(tempoTargetTss, tempoIntervalTss);

  // Normalized Bike / Run modality distribution
  const rawBike = Math.max(0, Number(settings.modalityDistribution?.bike ?? 60) || 0);
  const rawRun = Math.max(0, Number(settings.modalityDistribution?.run ?? 40) || 0);
  const modSum = rawBike + rawRun;
  const bikeShare = modSum > 0 ? rawBike / modSum : 0.6;
  const runShare = modSum > 0 ? rawRun / modSum : 0.4;
  const bikeSharePercent = Math.round(bikeShare * 100);
  const runSharePercent = 100 - bikeSharePercent;

  const qualityModalityMode: QualityModalityMode =
    runShare === 0
      ? 'bike-only'
      : bikeShare === 0
        ? 'run-only'
        : runShare < MIN_QUALITY_MODALITY_SHARE
          ? 'bike-focused'
          : bikeShare < MIN_QUALITY_MODALITY_SHARE
            ? 'run-focused'
            : 'hybrid';

  const quality1Zone: WorkoutZoneKey = isOddWeek ? 'threshold' : 'vo2max';
  const quality2Zone: WorkoutZoneKey = isOddWeek ? 'vo2max' : 'threshold';
  const q1Label = quality1Zone === 'threshold' ? 'Threshold' : 'VO2 Max';
  const q2Label = quality2Zone === 'threshold' ? 'Threshold' : 'VO2 Max';
  const parityLabel = isOddWeek ? 'Odd' : 'Even';

  const qualityFocusSummary =
    qualityModalityMode === 'bike-only'
      ? `${parityLabel} · All Bike · Tue ${q1Label} · Fri ${q2Label}`
      : qualityModalityMode === 'run-only'
        ? `${parityLabel} · All Run · Tue ${q1Label} · Fri ${q2Label}`
        : qualityModalityMode === 'bike-focused'
          ? `${parityLabel} · Bike Quality · Wed ${q1Label} · Fri ${q2Label}`
          : qualityModalityMode === 'run-focused'
            ? `${parityLabel} · Run Quality · Tue ${q1Label} · Thu ${q2Label}`
            : `${parityLabel} · Tue ${tuesdayRunFocus} · Fri ${fridayBikeFocus}`;

  const thresholdCfg: SlotIntervalCfg = {
    count: thresholdIntervals,
    duration: intervalDurations.threshold,
    recovery: intervalRecovery.threshold,
    percent: zoneIntensities.threshold,
    zone: 'threshold',
  };
  const vo2maxCfg: SlotIntervalCfg = {
    count: vo2maxIntervals,
    duration: intervalDurations.vo2max,
    recovery: intervalRecovery.vo2max,
    percent: zoneIntensities.vo2max,
    zone: 'vo2max',
  };
  const tempoCfg: SlotIntervalCfg = {
    count: totalTempoIntervals,
    duration: intervalDurations.tempo,
    recovery: intervalRecovery.tempo,
    percent: zoneIntensities.tempo,
    zone: 'tempo',
  };

  const quality1Cfg = isOddWeek ? thresholdCfg : vo2maxCfg;
  const quality2Cfg = isOddWeek ? vo2maxCfg : thresholdCfg;

  const slotIntervals = new Map<WorkoutSlotId, SlotIntervalCfg>();
  if (qualityModalityMode === 'bike-only') {
    slotIntervals.set('tue-hard-run', quality1Cfg);
    slotIntervals.set('fri-long-bike', quality2Cfg);
    slotIntervals.set('sat-long-ride', tempoCfg);
  } else if (qualityModalityMode === 'run-only') {
    slotIntervals.set('tue-hard-run', quality1Cfg);
    slotIntervals.set('fri-long-bike', quality2Cfg);
    slotIntervals.set('sat-long-run', tempoCfg);
  } else if (qualityModalityMode === 'bike-focused') {
    slotIntervals.set('wed-long-ride', quality1Cfg);
    slotIntervals.set('fri-long-bike', quality2Cfg);
    slotIntervals.set('sat-long-ride', tempoCfg);
  } else if (qualityModalityMode === 'run-focused') {
    slotIntervals.set('tue-hard-run', quality1Cfg);
    slotIntervals.set('thu-medium-run', quality2Cfg);
    slotIntervals.set('sat-long-run', tempoCfg);
  } else {
    slotIntervals.set('tue-hard-run', quality1Cfg);
    slotIntervals.set('fri-long-bike', quality2Cfg);
    slotIntervals.set(bikeShare >= runShare ? 'sat-long-ride' : 'sat-long-run', tempoCfg);
  }

  const actualIntervalTssTotal =
    thresholdIntervals * thresholdIntervalTss +
    vo2maxIntervals * vo2maxIntervalTss +
    totalTempoIntervals * tempoIntervalTss;

  // Estimate minor modality endurance minutes so tiny minor shares consolidate into realistic sessions
  const minorModalityTargetTss =
    qualityModalityMode === 'bike-focused'
      ? trainingTssBudget * runShare
      : qualityModalityMode === 'run-focused'
        ? trainingTssBudget * bikeShare
        : 0;
  const minorEnduranceMinutes = minutesForTssAtPercent(
    minorModalityTargetTss,
    zoneIntensities.endurance,
  );

  const enduranceSpecs = buildEnduranceSpecs(
    qualityModalityMode,
    quality1Zone,
    quality2Zone,
    bikeShare,
    runShare,
    minorEnduranceMinutes,
  );

  // Split total weekly TSS budget by Bike / Run %, then deduct each modality's scheduled interval TSS
  let bikeIntervalTss = 0;
  let runIntervalTss = 0;
  for (const spec of enduranceSpecs) {
    const cfg = slotIntervals.get(spec.slotId);
    if (!cfg || cfg.count <= 0) continue;
    const tss = tssForDurationAtPercent(cfg.count * cfg.duration, cfg.percent);
    if (spec.modality === 'bike') {
      bikeIntervalTss += tss;
    } else {
      runIntervalTss += tss;
    }
  }

  const totalEndurancePoolTss = Math.max(0, trainingTssBudget - actualIntervalTssTotal);
  let bikeEndurancePoolTss = Math.max(0, trainingTssBudget * bikeShare - bikeIntervalTss);
  let runEndurancePoolTss = Math.max(0, trainingTssBudget * runShare - runIntervalTss);
  const rawPoolSum = bikeEndurancePoolTss + runEndurancePoolTss;
  if (rawPoolSum > totalEndurancePoolTss && rawPoolSum > 0) {
    const scale = totalEndurancePoolTss / rawPoolSum;
    bikeEndurancePoolTss *= scale;
    runEndurancePoolTss *= scale;
  }

  // Build strength workouts (Mon Deadlift, Tue Bench, Thu Squat, Fri Log Press)
  const strengthByDay = new Map<number, PlannedWorkout>();
  for (const spec of STRENGTH_SPECS) {
    const maxMinutes = getCap(workoutMaxLengths, spec.slotId);
    const desiredMinutes = week.isRecoveryWeek ? spec.recoveryMinutes : spec.baseMinutes;
    const plannedMinutes = Math.min(desiredMinutes, maxMinutes);
    strengthByDay.set(spec.dayIndex, {
      slotId: spec.slotId,
      title: spec.title,
      modality: 'strength',
      zone: null,
      intensityPercent: null,
      intensityLabel: week.isRecoveryWeek ? 'Deload' : 'Strength',
      prescriptionText: null,
      enduranceSupportMinutes: 0,
      intervalPrescription: null,
      uncappedTss: null,
      plannedTss: null,
      uncappedMinutes: desiredMinutes,
      plannedMinutes,
      maxMinutes,
      wasCapped: desiredMinutes > maxMinutes,
      spilloverTss: 0,
      spilloverMinutes: 0,
      spilloverTarget: null,
    });
  }

  const enduranceByDay = new Map<number, PlannedWorkout[]>();

  // Stage 1: Schedule Mon–Fri (dayIndex 0..4); any cap overflow goes to Saturday FIRST
  let weekdayBikeOverflowTss = 0;
  let weekdayRunOverflowTss = 0;
  const bikeSpilloverSources: string[] = [];
  const runSpilloverSources: string[] = [];
  const cappedWeekdayBikeWorkouts: PlannedWorkout[] = [];
  const cappedWeekdayRunWorkouts: PlannedWorkout[] = [];

  for (const spec of enduranceSpecs.filter((s) => s.dayIndex < 5)) {
    const pool = spec.modality === 'bike' ? bikeEndurancePoolTss : runEndurancePoolTss;
    const { workout, overflowTss } = buildWorkoutFromTss(
      spec,
      pool * spec.modalityShare,
      0,
      slotIntervals.get(spec.slotId),
      settings,
    );

    if (overflowTss > 0.5) {
      const sourceLabel = `${DAY_META[spec.dayIndex].shortName} ${spec.title}`;
      workout.spilloverTarget = 'Sat';
      if (spec.modality === 'bike') {
        weekdayBikeOverflowTss += overflowTss;
        bikeSpilloverSources.push(sourceLabel);
        cappedWeekdayBikeWorkouts.push(workout);
      } else {
        weekdayRunOverflowTss += overflowTss;
        runSpilloverSources.push(sourceLabel);
        cappedWeekdayRunWorkouts.push(workout);
      }
    }

    const list = enduranceByDay.get(spec.dayIndex) ?? [];
    list.push(workout);
    enduranceByDay.set(spec.dayIndex, list);
  }

  // Stage 2: Schedule Saturday (dayIndex 5) absorbing any Mon–Fri spillover FIRST;
  // only excess beyond Saturday's cap spills to Sunday.
  let sundayBikeSpilloverTss = 0;
  let sundayRunSpilloverTss = 0;

  for (const spec of enduranceSpecs.filter((s) => s.dayIndex === 5)) {
    const isBike = spec.modality === 'bike';
    const pool = isBike ? bikeEndurancePoolTss : runEndurancePoolTss;
    const incomingSpill = isBike ? weekdayBikeOverflowTss : weekdayRunOverflowTss;

    const { workout, overflowTss } = buildWorkoutFromTss(
      spec,
      pool * spec.modalityShare,
      incomingSpill,
      slotIntervals.get(spec.slotId),
      settings,
    );

    if (overflowTss > 0.5) {
      workout.spilloverTarget = 'Sun';
      const sourceLabel = `Sat ${spec.title}`;
      if (isBike) {
        sundayBikeSpilloverTss = Math.round(overflowTss);
        bikeSpilloverSources.push(sourceLabel);
        for (const w of cappedWeekdayBikeWorkouts) {
          w.spilloverTarget = 'Sat/Sun';
        }
      } else {
        sundayRunSpilloverTss = Math.round(overflowTss);
        runSpilloverSources.push(sourceLabel);
        for (const w of cappedWeekdayRunWorkouts) {
          w.spilloverTarget = 'Sat/Sun';
        }
      }
    }

    const list = enduranceByDay.get(spec.dayIndex) ?? [];
    list.push(workout);
    enduranceByDay.set(spec.dayIndex, list);
  }

  // Assemble Mon–Sat in requested intra-day order
  days[0].workouts.push(strengthByDay.get(0)!, ...(enduranceByDay.get(0) ?? []));
  days[1].workouts.push(...(enduranceByDay.get(1) ?? []), strengthByDay.get(1)!);
  days[2].workouts.push(...(enduranceByDay.get(2) ?? []));
  days[3].workouts.push(strengthByDay.get(3)!, ...(enduranceByDay.get(3) ?? []));
  days[4].workouts.push(strengthByDay.get(4)!, ...(enduranceByDay.get(4) ?? []));
  days[5].workouts.push(...(enduranceByDay.get(5) ?? []));

  // Stage 3: Sunday absorbs anything that spilled past Saturday's cap (at 70% endurance)
  let unallocatedOverflowTss = 0;

  const pushSundaySpillover = (
    slotId: 'sun-spillover-bike' | 'sun-spillover-run',
    title: string,
    modality: 'bike' | 'run',
    spillTss: number,
    sources: string[],
  ) => {
    if (spillTss <= 0) return;
    const maxMin = getCap(workoutMaxLengths, slotId);
    const pct = zoneIntensities.endurance;
    const uncappedMin = Math.round(minutesForTssAtPercent(spillTss, pct));
    const wasCapped = uncappedMin > maxMin;
    const plannedMin = Math.min(uncappedMin, maxMin);
    const plannedTss = wasCapped ? Math.round(tssForDurationAtPercent(maxMin, pct)) : spillTss;
    const residualTss = Math.max(0, spillTss - plannedTss);
    unallocatedOverflowTss += residualTss;

    days[6].workouts.push({
      slotId,
      title,
      modality,
      zone: 'endurance',
      intensityPercent: pct,
      intensityLabel: `Spillover ${pct}%`,
      prescriptionText: `${plannedMin}m ${pct}%`,
      enduranceSupportMinutes: 0,
      intervalPrescription: null,
      uncappedTss: spillTss,
      plannedTss,
      uncappedMinutes: uncappedMin,
      plannedMinutes: plannedMin,
      maxMinutes: maxMin,
      wasCapped,
      spilloverTss: residualTss,
      spilloverMinutes: Math.max(0, uncappedMin - maxMin),
      spilloverTarget: null,
      isSpillover: true,
      spilloverSources: sources,
    });
  };

  pushSundaySpillover(
    'sun-spillover-bike',
    'Spillover Bike',
    'bike',
    sundayBikeSpilloverTss,
    bikeSpilloverSources,
  );
  pushSundaySpillover(
    'sun-spillover-run',
    'Spillover Run',
    'run',
    sundayRunSpilloverTss,
    runSpilloverSources,
  );

  // Totals
  let scheduledTrainingTss = 0;
  let totalEnduranceMinutes = 0;
  let totalStrengthMinutes = 0;

  for (const day of days) {
    let dayMinutes = 0;
    let dayTss = 0;
    for (const w of day.workouts) {
      dayMinutes += w.plannedMinutes;
      if (w.modality === 'strength') {
        totalStrengthMinutes += w.plannedMinutes;
      } else {
        totalEnduranceMinutes += w.plannedMinutes;
        const tss = w.plannedTss ?? 0;
        dayTss += tss;
        scheduledTrainingTss += tss;
      }
    }
    for (const ev of day.events) {
      dayMinutes += ev.event.durationMinutes;
      dayTss += ev.expectedTss;
    }
    day.totalMinutes = dayMinutes;
    day.totalTss = dayTss;
  }

  return {
    weekNumber: week.weekNumber,
    isOddWeek,
    isRecoveryWeek: week.isRecoveryWeek,
    startDate: mondayStart,
    endDate: sundayEnd,
    tuesdayRunFocus,
    fridayBikeFocus,
    qualityModalityMode,
    qualityFocusSummary,
    bikeSharePercent,
    runSharePercent,
    atpTargetTss,
    eventTssDeducted,
    trainingTssBudget,
    scheduledTrainingTss,
    unallocatedOverflowTss,
    totalEnduranceMinutes,
    totalStrengthMinutes,
    hasSpillover: sundayBikeSpilloverTss > 0 || sundayRunSpilloverTss > 0,
    bikeSpilloverTss: sundayBikeSpilloverTss,
    runSpilloverTss: sundayRunSpilloverTss,
    days,
  };
}
