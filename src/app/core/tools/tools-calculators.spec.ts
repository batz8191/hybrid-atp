import {
  computeFitIntervals,
  createSampleFitBuffer,
  createSampleRunFitBuffer,
  formatElapsedTime,
  isRunLikeSport,
  parseFitFile,
  parseTimeRangesInput,
  parseTimeToSeconds,
  speedMsToPaceSeconds,
} from './fit-parser';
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

  it('parses FIT time ranges and partitions the workout into warmup, work, recovery, and cooldown intervals', () => {
    expect(parseTimeToSeconds('0:00')).toBe(0);
    expect(parseTimeToSeconds('10:01')).toBe(601);
    expect(parseTimeToSeconds('1:05:30')).toBe(3930);
    expect(formatElapsedTime(600)).toBe('10:00');
    expect(formatElapsedTime(3930)).toBe('1:05:30');

    const parsed = parseTimeRangesInput('10:01-20:01, 30:05-40:05');
    expect(parsed.errors.length).toBe(0);
    expect(parsed.ranges).toEqual([
      { startSeconds: 601, endSeconds: 1201, label: undefined },
      { startSeconds: 1805, endSeconds: 2405, label: undefined },
    ]);

    const res = parseFitFile(createSampleFitBuffer(), 'sample.fit', 260, 169);
    const partitioned = computeFitIntervals(
      res,
      parsed.ranges.map((r, i) => ({ ...r, id: `r-${i}` })),
    );

    // Expect Warmup (0:00-10:00), Interval 1 (10:01-20:01), Recovery 1 (20:02-30:04), Interval 2 (30:05-40:05), Cooldown (40:06-45:00)
    expect(partitioned.map((iv) => iv.label)).toEqual([
      'Warmup',
      'Interval 1',
      'Recovery 1',
      'Interval 2',
      'Cooldown',
    ]);
    expect(partitioned[0].startSeconds).toBe(0);
    expect(partitioned[0].endSeconds).toBe(600);
    expect(partitioned[0].kind).toBe('gap');
    expect(partitioned[1].startSeconds).toBe(601);
    expect(partitioned[1].endSeconds).toBe(1201);
    expect(partitioned[1].kind).toBe('work');
    expect(partitioned[2].startSeconds).toBe(1202);
    expect(partitioned[2].endSeconds).toBe(1804);
    expect(partitioned[3].startSeconds).toBe(1805);
    expect(partitioned[3].endSeconds).toBe(2405);
    expect(partitioned[4].startSeconds).toBe(2406);
    expect(partitioned[4].endSeconds).toBe(2700);

    // Verify exact power averages on sample 2x10m ride (10:00-20:00 @~255W, 25:00-35:00 @~260W)
    const sampleSplits = computeFitIntervals(res, [
      { id: 'w1', startSeconds: 600, endSeconds: 1200, label: 'Threshold 1' },
      { id: 'w2', startSeconds: 1500, endSeconds: 2100, label: 'Threshold 2' },
    ]);
    expect(sampleSplits.length).toBe(5);
    expect(sampleSplits[0].avgPower).toBe(185); // Warmup
    expect(sampleSplits[1].avgPower!).toBeGreaterThanOrEqual(250); // Threshold 1
    expect(sampleSplits[2].avgPower).toBe(160); // Recovery
    expect(sampleSplits[3].avgPower!).toBeGreaterThanOrEqual(255); // Threshold 2
    expect(sampleSplits[4].avgPower).toBe(155); // Cooldown
  });

  it('computes overall and per-interval running pace from FIT speed and distance records', () => {
    const runRes = parseFitFile(createSampleRunFitBuffer(), 'run.fit', 260, 169);
    expect(isRunLikeSport(runRes.sport)).toBeTrue();
    expect(runRes.avgSpeedMs).not.toBeNull();
    expect(runRes.maxSpeedMs).not.toBeNull();

    const overallPaceMi = speedMsToPaceSeconds(runRes.avgSpeedMs, 'mi')!;
    expect(overallPaceMi).toBeGreaterThan(420);
    expect(overallPaceMi).toBeLessThan(540);

    const runSplits = computeFitIntervals(runRes, [
      { id: 'r1', startSeconds: 600, endSeconds: 1200, label: 'Threshold 1' },
      { id: 'r2', startSeconds: 1500, endSeconds: 2100, label: 'Threshold 2' },
    ]);
    expect(runSplits.length).toBe(5);
    // Warmup ~8:30/mi (510s), Threshold 1 ~7:00/mi (420s), Recovery ~9:00/mi (540s), Threshold 2 ~6:55/mi (415s)
    expect(speedMsToPaceSeconds(runSplits[0].avgSpeedMs, 'mi')!).toBeCloseTo(510, -1);
    expect(speedMsToPaceSeconds(runSplits[1].avgSpeedMs, 'mi')!).toBeCloseTo(420, -1);
    expect(speedMsToPaceSeconds(runSplits[2].avgSpeedMs, 'mi')!).toBeCloseTo(540, -1);
    expect(speedMsToPaceSeconds(runSplits[3].avgSpeedMs, 'mi')!).toBeCloseTo(415, -1);
  });
});
