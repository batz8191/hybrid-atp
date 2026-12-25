import {
  AthleteSex,
  DistanceUnit,
  WeightUnit,
  ZoneIntensityPercents,
  formatPaceSeconds,
} from '../settings/training-settings.models';
import { calculateEpley1Rm, inverseEpleyPercent } from '../strength/strength.models';

const LB_TO_KG = 0.45359237;

export function toKg(weight: number, unit: WeightUnit): number {
  return unit === 'kg' ? weight : weight * LB_TO_KG;
}

/**
 * Official IPF / OpenPowerlifting DOTS score.
 */
export function calculateDots(
  totalWeight: number,
  bodyweight: number,
  sex: AthleteSex,
  unit: WeightUnit,
): number {
  if (totalWeight <= 0 || bodyweight <= 0) return 0;
  const totalKg = toKg(totalWeight, unit);
  const bwRaw = toKg(bodyweight, unit);
  const x = sex === 'male' ? Math.min(210, Math.max(40, bwRaw)) : Math.min(150, Math.max(40, bwRaw));

  const denom =
    sex === 'male'
      ? -0.000001093 * Math.pow(x, 4) +
        0.0007391293 * Math.pow(x, 3) -
        0.1918759221 * Math.pow(x, 2) +
        24.0900756 * x -
        307.75076
      : -0.0000010706 * Math.pow(x, 4) +
        0.0005158568 * Math.pow(x, 3) -
        0.1126655495 * Math.pow(x, 2) +
        13.6175032 * x -
        57.96288;

  if (denom <= 0) return 0;
  return round1(totalKg * (500 / denom));
}

/**
 * Classic Wilks powerlifting score.
 */
export function calculateWilks(
  totalWeight: number,
  bodyweight: number,
  sex: AthleteSex,
  unit: WeightUnit,
): number {
  if (totalWeight <= 0 || bodyweight <= 0) return 0;
  const totalKg = toKg(totalWeight, unit);
  const bwRaw = toKg(bodyweight, unit);
  const x = Math.min(200, Math.max(40, bwRaw));

  const denom =
    sex === 'male'
      ? -216.0475144 +
        16.2606339 * x -
        0.002388645 * Math.pow(x, 2) -
        0.00113732 * Math.pow(x, 3) +
        0.00000701863 * Math.pow(x, 4) -
        0.00000001291 * Math.pow(x, 5)
      : 594.31747775582 -
        27.23842536447 * x +
        0.82112226871 * Math.pow(x, 2) -
        0.00930733913 * Math.pow(x, 3) +
        0.00004731582 * Math.pow(x, 4) -
        0.00000009054 * Math.pow(x, 5);

  if (denom <= 0) return 0;
  return round1(totalKg * (500 / denom));
}

export interface StrengthClassTier {
  label: string;
  minScore: number;
  maxScore: number | null;
  color: 'muted' | 'primary' | 'endurance' | 'strength' | 'violet';
}

export const STRENGTH_CLASS_TIERS: readonly StrengthClassTier[] = [
  { label: 'Novice', minScore: 0, maxScore: 200, color: 'muted' },
  { label: 'Class IV · Beginner', minScore: 200, maxScore: 250, color: 'muted' },
  { label: 'Class III · Intermediate', minScore: 250, maxScore: 300, color: 'primary' },
  { label: 'Class II · Proficient', minScore: 300, maxScore: 350, color: 'primary' },
  { label: 'Class I · Advanced', minScore: 350, maxScore: 400, color: 'endurance' },
  { label: 'Master', minScore: 400, maxScore: 450, color: 'strength' },
  { label: 'Elite', minScore: 450, maxScore: 500, color: 'violet' },
  { label: 'International Elite', minScore: 500, maxScore: null, color: 'violet' },
];

export interface StrengthClassificationResult {
  tier: StrengthClassTier;
  nextTier: StrengthClassTier | null;
  pointsToNext: number;
  tierProgressPercent: number;
}

export function classifyStrengthScore(score: number): StrengthClassificationResult {
  let idx = 0;
  for (let i = 0; i < STRENGTH_CLASS_TIERS.length; i++) {
    if (score >= STRENGTH_CLASS_TIERS[i].minScore) {
      idx = i;
    }
  }
  const tier = STRENGTH_CLASS_TIERS[idx];
  const nextTier = STRENGTH_CLASS_TIERS[idx + 1] ?? null;
  const pointsToNext = nextTier ? round1(Math.max(0, nextTier.minScore - score)) : 0;
  const span = nextTier ? nextTier.minScore - tier.minScore : 100;
  const tierProgressPercent = nextTier
    ? Math.min(100, Math.max(0, Math.round(((score - tier.minScore) / span) * 100)))
    : 100;

  return { tier, nextTier, pointsToNext, tierProgressPercent };
}

// --- Strength Converter Formulas ---

export function estimateOneRmWithRpe(weight: number, reps: number, rpe = 10): {
  epley: number;
  brzycki: number;
  lombardi: number;
} {
  if (weight <= 0 || reps <= 0) {
    return { epley: 0, brzycki: 0, lombardi: 0 };
  }
  const rir = Math.max(0, 10 - Math.min(10, Math.max(5, rpe)));
  const effectiveReps = reps + rir;
  const epley = calculateEpley1Rm(weight, effectiveReps);
  const brzycki =
    effectiveReps >= 37
      ? epley
      : roundToHalf(effectiveReps <= 1 ? weight : (weight * 36) / (37 - effectiveReps));
  const lombardi = roundToHalf(effectiveReps <= 1 ? weight : weight * Math.pow(effectiveReps, 0.1));
  return { epley, brzycki, lombardi };
}

/**
 * Given a 1RM, current (weight, reps), and target `newReps`:
 *   1. Computes the implied RIR & RPE of (currentWeight × currentReps) from 1RM via inverse Epley.
 *   2. Suggests the new weight for `newReps` that preserves that exact same RPE/RIR.
 */
export function convertWeightForNewReps(
  oneRepMax: number,
  currentWeight: number,
  currentReps: number,
  newReps: number,
): {
  exact: number;
  rounded: number;
  computedRpe: number;
  computedRir: number;
  exceeds1Rm: boolean;
  percentDiff: number;
} {
  if (oneRepMax <= 0 || currentWeight <= 0 || currentReps <= 0 || newReps <= 0) {
    return {
      exact: 0,
      rounded: 0,
      computedRpe: 0,
      computedRir: 0,
      exceeds1Rm: false,
      percentDiff: 0,
    };
  }

  // Inverse Epley: max reps possible at currentWeight = 30 * (1RM / weight - 1)
  const maxRepsAtCurrent = currentWeight >= oneRepMax ? 1 : 30 * (oneRepMax / currentWeight - 1);
  const rawRir = maxRepsAtCurrent - currentReps;
  const exceeds1Rm = rawRir < -0.05;
  const rir = Math.max(0, rawRir);
  const computedRpe = round1(Math.max(4, Math.min(10, 10 - rir)));

  // If the current set already exceeds the entered 1RM, use its implied Epley 1RM at RPE 10
  const effective1Rm = exceeds1Rm
    ? currentReps <= 1
      ? currentWeight
      : currentWeight * (1 + currentReps / 30)
    : oneRepMax;

  const effNew = newReps + rir;
  const exact = effNew <= 1 ? effective1Rm : effective1Rm / (1 + effNew / 30);
  const rounded = Math.round(exact / 2.5) * 2.5;
  const percentDiff = round1(((exact - currentWeight) / currentWeight) * 100);

  return {
    exact: round1(exact),
    rounded,
    computedRpe,
    computedRir: round1(rir),
    exceeds1Rm,
    percentDiff,
  };
}

export function weightForRepsAndRpe(
  oneRepMax: number,
  reps: number,
  rpe: number,
): { exact: number; rounded: number; percentOf1Rm: number } {
  if (oneRepMax <= 0 || reps <= 0) {
    return { exact: 0, rounded: 0, percentOf1Rm: 0 };
  }
  const pct = inverseEpleyPercent(reps, rpe);
  const exact = oneRepMax * (pct / 100);
  return {
    exact: round1(exact),
    rounded: Math.round(exact / 2.5) * 2.5,
    percentOf1Rm: pct,
  };
}

// --- Threshold Estimator (Sub-Maximal HR-Scaled Intervals + Ramp / 20-min Test) ---

export interface PowerIntervalSample {
  durationMinutes: number;
  avgPowerWatts: number;
  avgHrBpm: number;
}

export interface PaceIntervalSample {
  durationMinutes: number;
  paceSeconds: number;
  avgHrBpm: number;
}

export interface FtpIntervalEstimate {
  weightedAvgPower: number;
  weightedAvgHr: number;
  totalMinutes: number;
  /** HR-Reserve scaled estimate: avgPower * (LTHR - restHR) / (avgHR - restHR) */
  hrrEstimatedFtp: number;
  /** Conservative direct-HR estimate: avgPower * (LTHR / avgHR) */
  conservativeFtp: number;
  /** Recommended blended estimate */
  recommendedFtp: number;
  hrRatioPercent: number;
  confidence: 'high' | 'moderate' | 'low';
  note: string;
}

export function estimateFtpFromIntervals(
  intervals: readonly PowerIntervalSample[],
  thresholdHrBpm: number,
  restingHrBpm = 55,
): FtpIntervalEstimate | null {
  const valid = intervals.filter(
    (i) => i.durationMinutes > 0 && i.avgPowerWatts > 0 && i.avgHrBpm > restingHrBpm + 10,
  );
  if (valid.length === 0 || thresholdHrBpm <= restingHrBpm + 20) return null;

  const totalMinutes = valid.reduce((s, i) => s + i.durationMinutes, 0);
  const weightedAvgPower =
    valid.reduce((s, i) => s + i.avgPowerWatts * i.durationMinutes, 0) / totalMinutes;
  const weightedAvgHr =
    valid.reduce((s, i) => s + i.avgHrBpm * i.durationMinutes, 0) / totalMinutes;

  const hrrScale = (thresholdHrBpm - restingHrBpm) / (weightedAvgHr - restingHrBpm);
  const linearScale = thresholdHrBpm / weightedAvgHr;

  const hrrEstimatedFtp = Math.round(weightedAvgPower * hrrScale);
  const conservativeFtp = Math.round(weightedAvgPower * linearScale);
  const recommendedFtp = Math.round((hrrEstimatedFtp + conservativeFtp) / 2);
  const hrRatioPercent = round1((weightedAvgHr / thresholdHrBpm) * 100);

  let confidence: 'high' | 'moderate' | 'low' = 'high';
  let note = 'Interval HR is right in the threshold calibration window (88–103% LTHR).';

  if (totalMinutes < 15) {
    confidence = 'moderate';
    note = 'Under 15 total interval minutes — longer intervals (20–30 min total) improve accuracy.';
  }
  if (hrRatioPercent < 85) {
    confidence = 'low';
    note = 'Interval HR is well below LTHR (<85%); aerobic decoupling makes extrapolation less certain.';
  } else if (hrRatioPercent > 104) {
    confidence = 'moderate';
    note = 'Interval HR exceeded LTHR (>104%); effort was likely suprathreshold/VO2 Max.';
  }

  return {
    weightedAvgPower: Math.round(weightedAvgPower),
    weightedAvgHr: round1(weightedAvgHr),
    totalMinutes: round1(totalMinutes),
    hrrEstimatedFtp,
    conservativeFtp,
    recommendedFtp,
    hrRatioPercent,
    confidence,
    note,
  };
}

export interface PaceIntervalEstimate {
  weightedAvgPaceSeconds: number;
  weightedAvgHr: number;
  totalMinutes: number;
  hrrEstimatedPaceSeconds: number;
  conservativePaceSeconds: number;
  recommendedPaceSeconds: number;
  hrRatioPercent: number;
  confidence: 'high' | 'moderate' | 'low';
  note: string;
}

export function estimateThresholdPaceFromIntervals(
  intervals: readonly PaceIntervalSample[],
  thresholdHrBpm: number,
  restingHrBpm = 55,
): PaceIntervalEstimate | null {
  const valid = intervals.filter(
    (i) => i.durationMinutes > 0 && i.paceSeconds > 0 && i.avgHrBpm > restingHrBpm + 10,
  );
  if (valid.length === 0 || thresholdHrBpm <= restingHrBpm + 20) return null;

  const totalMinutes = valid.reduce((s, i) => s + i.durationMinutes, 0);
  // Weight speed (1 / paceSeconds) by duration, then invert back to pace
  const weightedAvgSpeed =
    valid.reduce((s, i) => s + (1 / i.paceSeconds) * i.durationMinutes, 0) / totalMinutes;
  const weightedAvgPaceSeconds = Math.round(1 / weightedAvgSpeed);
  const weightedAvgHr =
    valid.reduce((s, i) => s + i.avgHrBpm * i.durationMinutes, 0) / totalMinutes;

  const hrrScale = (thresholdHrBpm - restingHrBpm) / (weightedAvgHr - restingHrBpm);
  const linearScale = thresholdHrBpm / weightedAvgHr;

  // Higher speed -> lower pace seconds
  const hrrEstimatedPaceSeconds = Math.round(weightedAvgPaceSeconds / hrrScale);
  const conservativePaceSeconds = Math.round(weightedAvgPaceSeconds / linearScale);
  const recommendedPaceSeconds = Math.round((hrrEstimatedPaceSeconds + conservativePaceSeconds) / 2);
  const hrRatioPercent = round1((weightedAvgHr / thresholdHrBpm) * 100);

  let confidence: 'high' | 'moderate' | 'low' = 'high';
  let note = 'Interval HR is right in the threshold calibration window (88–103% LTHR).';
  if (totalMinutes < 15) {
    confidence = 'moderate';
    note = 'Under 15 total interval minutes — 20–30 total minutes gives the cleanest threshold pace.';
  }
  if (hrRatioPercent < 85) {
    confidence = 'low';
    note = 'Interval HR is well below LTHR (<85%); estimate may be less reliable.';
  } else if (hrRatioPercent > 104) {
    confidence = 'moderate';
    note = 'Interval HR exceeded LTHR (>104%); pace was likely faster than lactate threshold.';
  }

  return {
    weightedAvgPaceSeconds,
    weightedAvgHr: round1(weightedAvgHr),
    totalMinutes: round1(totalMinutes),
    hrrEstimatedPaceSeconds,
    conservativePaceSeconds,
    recommendedPaceSeconds,
    hrRatioPercent,
    confidence,
    note,
  };
}

export function estimateFtpFromRampTest(best1MinWatts: number): {
  estimatedFtp: number;
  lowFtp: number;
  highFtp: number;
} {
  if (best1MinWatts <= 0) return { estimatedFtp: 0, lowFtp: 0, highFtp: 0 };
  return {
    estimatedFtp: Math.round(best1MinWatts * 0.75),
    lowFtp: Math.round(best1MinWatts * 0.72),
    highFtp: Math.round(best1MinWatts * 0.77),
  };
}

export function estimateFtpFrom20MinTest(avg20MinWatts: number): number {
  return avg20MinWatts > 0 ? Math.round(avg20MinWatts * 0.95) : 0;
}

// --- Training Zones Builder ---

export interface TrainingZoneRow {
  zone: string;
  name: string;
  description: string;
  powerRange: string;
  paceRange: string;
  hrRange: string;
  isWeeklyPlanTarget?: boolean;
}

export function buildWorkoutTargetZones(
  ftpWatts: number,
  thresholdPaceSeconds: number,
  thresholdHrBpm: number,
  zoneIntensities: ZoneIntensityPercents,
): TrainingZoneRow[] {
  const mk = (
    zone: string,
    name: string,
    pct: number,
    hrLowPct: number,
    hrHighPct: number,
    description: string,
  ): TrainingZoneRow => {
    const targetW = Math.round((ftpWatts * pct) / 100);
    const targetPace = formatPaceSeconds(thresholdPaceSeconds / (pct / 100));
    const hrLow = Math.round((thresholdHrBpm * hrLowPct) / 100);
    const hrHigh = Math.round((thresholdHrBpm * hrHighPct) / 100);
    return {
      zone,
      name,
      description,
      powerRange: `${targetW} W (${pct}%)`,
      paceRange: `${targetPace} (${pct}%)`,
      hrRange: `${hrLow}–${hrHigh} bpm`,
      isWeeklyPlanTarget: true,
    };
  };

  return [
    mk('Z2', 'Endurance', zoneIntensities.endurance, 81, 89, 'Aerobic base, easy rides & long runs'),
    mk('Z3', 'Tempo', zoneIntensities.tempo, 90, 94, 'Saturday tempo intervals & sustained aerobic'),
    mk('Z4', 'Threshold', zoneIntensities.threshold, 95, 100, 'Lactate threshold cruise intervals'),
    mk('Z5', 'VO2 Max', zoneIntensities.vo2max, 101, 106, 'High-intensity aerobic power intervals'),
  ];
}

export function buildFullSixZones(
  ftpWatts: number,
  thresholdPaceSeconds: number,
  thresholdHrBpm: number,
): TrainingZoneRow[] {
  const power = (low: number, high: number | null) =>
    high === null
      ? `> ${Math.round((ftpWatts * low) / 100)} W`
      : `${Math.round((ftpWatts * low) / 100)}–${Math.round((ftpWatts * high) / 100)} W`;

  // Lower % speed = slower (larger seconds), higher % speed = faster (smaller seconds)
  const pace = (lowPct: number, highPct: number | null) => {
    if (highPct === null) {
      return `< ${formatPaceSeconds(thresholdPaceSeconds / (lowPct / 100))}`;
    }
    const slow = formatPaceSeconds(thresholdPaceSeconds / (lowPct / 100));
    const fast = formatPaceSeconds(thresholdPaceSeconds / (highPct / 100));
    return `${slow} – ${fast}`;
  };

  const hr = (low: number, high: number | null) =>
    high === null
      ? `> ${Math.round((thresholdHrBpm * low) / 100)} bpm`
      : `${Math.round((thresholdHrBpm * low) / 100)}–${Math.round((thresholdHrBpm * high) / 100)} bpm`;

  return [
    {
      zone: 'Zone 1',
      name: 'Active Recovery',
      description: 'Easy spin / jog, blood flow & flush',
      powerRange: `< ${Math.round(ftpWatts * 0.55)} W (<55%)`,
      paceRange: `> ${formatPaceSeconds(thresholdPaceSeconds / 0.68)}`,
      hrRange: `< ${Math.round(thresholdHrBpm * 0.81)} bpm`,
    },
    {
      zone: 'Zone 2',
      name: 'Endurance',
      description: 'All-day conversational aerobic base',
      powerRange: `${power(56, 75)} (56–75%)`,
      paceRange: pace(68, 82),
      hrRange: hr(81, 89),
    },
    {
      zone: 'Zone 3',
      name: 'Tempo',
      description: 'Comfortably hard rhythmic effort',
      powerRange: `${power(76, 90)} (76–90%)`,
      paceRange: pace(83, 93),
      hrRange: hr(90, 94),
    },
    {
      zone: 'Zone 4',
      name: 'Lactate Threshold',
      description: 'Sustainable ~40–60 min race effort',
      powerRange: `${power(91, 105)} (91–105%)`,
      paceRange: pace(94, 102),
      hrRange: hr(95, 100),
    },
    {
      zone: 'Zone 5',
      name: 'VO2 Max',
      description: '3–6 min maximal aerobic intervals',
      powerRange: `${power(106, 120)} (106–120%)`,
      paceRange: pace(103, 112),
      hrRange: hr(101, 106),
    },
    {
      zone: 'Zone 6',
      name: 'Anaerobic Capacity',
      description: 'Short hard surges & sprints (<2 min)',
      powerRange: `${power(121, null)} (>120%)`,
      paceRange: pace(113, null),
      hrRange: hr(106, null),
    },
  ];
}

export interface EnduranceBenchmarkRating {
  score: number;
  tierLabel: string;
  tierRange: string;
  color: 'muted' | 'primary' | 'endurance' | 'strength' | 'violet';
}

interface FtpTierDef {
  label: string;
  maleMax: number | null; // inclusive upper bound, null = unbounded
  femaleMax: number | null;
  maleRange: string;
  femaleRange: string;
  color: EnduranceBenchmarkRating['color'];
}

const FTP_WKG_TIERS: readonly FtpTierDef[] = [
  { label: 'Untrained / Novice 1', maleMax: 1.92, femaleMax: 1.59, maleRange: '< 1.93', femaleRange: '< 1.60', color: 'muted' },
  { label: 'Beginner / Novice 2', maleMax: 2.5, femaleMax: 2.1, maleRange: '1.93 – 2.50', femaleRange: '1.60 – 2.10', color: 'muted' },
  { label: 'Fair / Recreational', maleMax: 3.07, femaleMax: 2.6, maleRange: '2.51 – 3.07', femaleRange: '2.11 – 2.60', color: 'primary' },
  { label: 'Moderate / Enthusiast', maleMax: 3.64, femaleMax: 3.1, maleRange: '3.08 – 3.64', femaleRange: '2.61 – 3.10', color: 'primary' },
  { label: 'Good / Competitive Amateur', maleMax: 4.21, femaleMax: 3.6, maleRange: '3.65 – 4.21', femaleRange: '3.11 – 3.60', color: 'endurance' },
  { label: 'Very Good / Strong Amateur', maleMax: 4.78, femaleMax: 4.1, maleRange: '4.22 – 4.78', femaleRange: '3.61 – 4.10', color: 'endurance' },
  { label: 'Excellent / Elite Amateur', maleMax: 5.35, femaleMax: 4.6, maleRange: '4.79 – 5.35', femaleRange: '4.11 – 4.60', color: 'strength' },
  { label: 'Exceptional / Domestic Pro', maleMax: 5.93, femaleMax: 5.1, maleRange: '5.36 – 5.93', femaleRange: '4.61 – 5.10', color: 'violet' },
  { label: 'World Class / WorldTour', maleMax: null, femaleMax: null, maleRange: '> 5.93', femaleRange: '> 5.10', color: 'violet' },
];

/**
 * Computes Cycling FTP in W/kg (rounded to 2 decimals) and classifies it by sex.
 */
export function calculateFtpWPerKg(
  ftpWatts: number,
  bodyweight: number,
  unit: WeightUnit,
): number {
  const bwKg = toKg(bodyweight, unit);
  if (!Number.isFinite(ftpWatts) || ftpWatts <= 0 || !Number.isFinite(bwKg) || bwKg <= 0) {
    return 0;
  }
  return Math.round((ftpWatts / bwKg) * 100) / 100;
}

export function classifyFtpWPerKg(
  ftpWatts: number,
  bodyweight: number,
  unit: WeightUnit,
  sex: AthleteSex,
): EnduranceBenchmarkRating {
  const wPerKg = calculateFtpWPerKg(ftpWatts, bodyweight, unit);
  for (const tier of FTP_WKG_TIERS) {
    const max = sex === 'male' ? tier.maleMax : tier.femaleMax;
    if (max === null || wPerKg <= max + 1e-9) {
      return {
        score: wPerKg,
        tierLabel: tier.label,
        tierRange: sex === 'male' ? tier.maleRange : tier.femaleRange,
        color: tier.color,
      };
    }
  }
  const last = FTP_WKG_TIERS[FTP_WKG_TIERS.length - 1];
  return {
    score: wPerKg,
    tierLabel: last.label,
    tierRange: sex === 'male' ? last.maleRange : last.femaleRange,
    color: last.color,
  };
}

const VDOT_TIERS: readonly {
  label: string;
  maxVdot: number | null;
  range: string;
  color: EnduranceBenchmarkRating['color'];
}[] = [
  { label: 'Untrained / Novice', maxVdot: 29, range: '< 30', color: 'muted' },
  { label: 'Beginner', maxVdot: 35, range: '30 – 35', color: 'muted' },
  { label: 'Recreational', maxVdot: 42, range: '36 – 42', color: 'primary' },
  { label: 'Intermediate', maxVdot: 50, range: '43 – 50', color: 'primary' },
  { label: 'Advanced / Serious Amateur', maxVdot: 58, range: '51 – 58', color: 'endurance' },
  { label: 'Competitive / Sub-Elite', maxVdot: 65, range: '59 – 65', color: 'strength' },
  { label: 'Elite', maxVdot: 75, range: '66 – 75', color: 'violet' },
  { label: 'World Class', maxVdot: null, range: '76+', color: 'violet' },
];

/**
 * Estimates Jack Daniels VDOT from 60-minute Threshold (T) pace using the Daniels & Gilbert (1979)
 * oxygen-cost curve where T-pace corresponds to ~88.8% of VO2max.
 */
export function calculateVdotFromThresholdPace(
  thresholdPaceSeconds: number,
  distanceUnit: DistanceUnit,
): number {
  if (!Number.isFinite(thresholdPaceSeconds) || thresholdPaceSeconds <= 0) return 0;
  const metersPerUnit = distanceUnit === 'km' ? 1000 : 1609.344;
  const velocityMetersPerMin = (metersPerUnit / thresholdPaceSeconds) * 60;
  const vo2 =
    -4.6 +
    0.182258 * velocityMetersPerMin +
    0.000104 * velocityMetersPerMin * velocityMetersPerMin;
  // Daniels & Gilbert fractional VO2max at t = 60 min (threshold pace)
  const pctVo2MaxAt60Min =
    0.8 + 0.1894393 * Math.exp(-0.012778 * 60) + 0.2989558 * Math.exp(-0.1932605 * 60);
  if (vo2 <= 0) return 0;
  return round1(vo2 / pctVo2MaxAt60Min);
}

export function classifyVdot(
  thresholdPaceSeconds: number,
  distanceUnit: DistanceUnit,
): EnduranceBenchmarkRating {
  const vdot = calculateVdotFromThresholdPace(thresholdPaceSeconds, distanceUnit);
  const rounded = Math.round(vdot);
  for (const tier of VDOT_TIERS) {
    if (tier.maxVdot === null || rounded <= tier.maxVdot) {
      return {
        score: vdot,
        tierLabel: tier.label,
        tierRange: tier.range,
        color: tier.color,
      };
    }
  }
  const last = VDOT_TIERS[VDOT_TIERS.length - 1];
  return {
    score: vdot,
    tierLabel: last.label,
    tierRange: last.range,
    color: last.color,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}

function roundToHalf(value: number): number {
  return Math.round(value * 2) / 2;
}
