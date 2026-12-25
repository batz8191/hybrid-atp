import { createSampleFitBuffer, parseFitFile } from './fit-parser';
import {
  calculateDots,
  calculateFtpWPerKg,
  calculateVdotFromThresholdPace,
  calculateWilks,
  classifyFtpWPerKg,
  classifyStrengthScore,
  classifyVdot,
  convertWeightForNewReps,
  estimateFtpFromIntervals,
  estimateFtpFromRampTest,
  estimateThresholdPaceFromIntervals,
} from './tools-calculators';

describe('Tools Calculators & FIT Parser', () => {
  it('computes accurate DOTS, Wilks, and strength class for male/female lifters', () => {
    // 83 kg male lifting 500 kg -> DOTS ~337.5, Wilks ~333.7 -> Class II
    const dots = calculateDots(500, 83, 'male', 'kg');
    const wilks = calculateWilks(500, 83, 'male', 'kg');
    expect(dots).toBeCloseTo(337.5, 0);
    expect(wilks).toBeCloseTo(333.7, 0);
    expect(classifyStrengthScore(dots).tier.label).toContain('Class II');

    // lb conversion matches kg
    const dotsLb = calculateDots(500 / 0.45359237, 83 / 0.45359237, 'male', 'lb');
    expect(dotsLb).toBeCloseTo(dots, 0);
  });

  it('computes RPE from 1RM, weight, and reps and converts weight across rep ranges holding that RPE', () => {
    // 1RM 300, 225 x 8 -> max reps = 10 -> RIR 2 -> RPE 8.0 -> 5 reps @ RPE 8.0 = 243.2 -> 242.5
    const conv = convertWeightForNewReps(300, 225, 8, 5);
    expect(conv.computedRpe).toBe(8);
    expect(conv.computedRir).toBe(2);
    expect(conv.rounded).toBe(242.5);
    expect(conv.exceeds1Rm).toBeFalse();
  });

  it('estimates FTP and threshold pace from sub-maximal threshold intervals and ramp tests', () => {
    // 3 x 10m @ 300W, HR 160, LTHR 169, rest HR 55 -> HRR ~326W, linear ~317W, rec ~321W
    const est = estimateFtpFromIntervals(
      [
        { durationMinutes: 10, avgPowerWatts: 300, avgHrBpm: 160 },
        { durationMinutes: 10, avgPowerWatts: 300, avgHrBpm: 160 },
        { durationMinutes: 10, avgPowerWatts: 300, avgHrBpm: 160 },
      ],
      169,
      55,
    )!;
    expect(est.weightedAvgPower).toBe(300);
    expect(est.weightedAvgHr).toBe(160);
    expect(est.conservativeFtp).toBe(317);
    expect(est.hrrEstimatedFtp).toBe(326);
    expect(est.recommendedFtp).toBe(322);
    expect(est.confidence).toBe('high');

    const runEst = estimateThresholdPaceFromIntervals(
      [{ durationMinutes: 20, paceSeconds: 440, avgHrBpm: 160 }],
      169,
      55,
    )!;
    expect(runEst.recommendedPaceSeconds).toBeLessThan(440);

    expect(estimateFtpFromRampTest(360).estimatedFtp).toBe(270);
  });

  it('parses a binary .FIT file and computes NP, IF, TSS, Calories, Power StdDev, and HR metrics', () => {
    const buffer = createSampleFitBuffer();
    const res = parseFitFile(buffer, 'sample.fit', 260, 169);

    expect(res.sport).toBe('Cycling');
    expect(res.recordCount).toBe(2700);
    expect(res.durationSeconds).toBe(2700);
    expect(res.avgPower!).toBeGreaterThan(190);
    expect(res.normalizedPower!).toBeGreaterThanOrEqual(res.avgPower!);
    expect(res.maxPower!).toBeGreaterThan(250);
    expect(res.powerStdDev!).toBeGreaterThan(20);
    expect(res.avgHr!).toBeGreaterThan(140);
    expect(res.maxHr!).toBeGreaterThan(165);
    expect(res.intensityFactor!).toBeGreaterThan(0.75);
    expect(res.tss!).toBeGreaterThan(40);
    expect(res.calories).toBe(585);
  });

  it('computes cycling FTP W/kg and Jack Daniels VDOT tiers accurately', () => {
    expect(calculateFtpWPerKg(260, 185, 'lb')).toBe(3.1);
    expect(classifyFtpWPerKg(260, 185, 'lb', 'male').tierLabel).toBe('Moderate / Enthusiast');
    expect(classifyFtpWPerKg(150, 80, 'kg', 'male').tierLabel).toBe('Untrained / Novice 1');
    expect(classifyFtpWPerKg(360, 60, 'kg', 'male').tierLabel).toBe('World Class / WorldTour');
    expect(classifyFtpWPerKg(240, 60, 'kg', 'female').tierLabel).toBe('Very Good / Strong Amateur');

    const vdot700 = calculateVdotFromThresholdPace(420, 'mi');
    expect(vdot700).toBeCloseTo(48.2, 0);
    expect(classifyVdot(420, 'mi').tierLabel).toBe('Intermediate');
    expect(classifyVdot(360, 'mi').tierLabel).toBe('Advanced / Serious Amateur');
    expect(classifyVdot(300, 'mi').tierLabel).toBe('Elite');
  });
});
