import {
  buildTierMesocycles,
  calculateEpley1Rm,
  calculateMultiSetPercent,
  calculateWeightFromPercent,
  computeWeeklyVolumeSummary,
  estimateRpeFromPercent,
  estimateWeightFromRpe,
  formatSetPercentages,
  formatWeekRpeHint,
  getFatigueDecayPercentForReps,
  inverseEpleyPercent,
  parseSetPercentages,
  resolveExerciseSetRows,
} from './strength.models';

describe('Strength Models, Epley & Mesocycle Progression', () => {
  it('computes Epley 1RM accurately for single and multi-rep AMRAP sets', () => {
    expect(calculateEpley1Rm(315, 1)).toBe(315);
    expect(calculateEpley1Rm(315, 5)).toBe(367.5);
    expect(calculateEpley1Rm(225, 10)).toBe(300);
    expect(calculateEpley1Rm(0, 5)).toBe(0);
    expect(calculateEpley1Rm(200, 0)).toBe(0);
  });

  it('computes inverse Epley percentages with multi-set fatigue decay (W1-W3 decayed, W4 AMRAP/backoffs un-decayed)', () => {
    expect(inverseEpleyPercent(8, 6)).toBe(71.4);
    expect(inverseEpleyPercent(8, 6.5)).toBe(72.3);
    expect(inverseEpleyPercent(8, 7.5)).toBe(74.1);
    expect(inverseEpleyPercent(8, 8)).toBe(75);
    expect(inverseEpleyPercent(8, 9.5)).toBe(77.9);

    // Default decay buckets: 1-3 -> 0.5%, 4-7 -> 1.5%, 8+ -> 2.25%
    expect(getFatigueDecayPercentForReps(2)).toBe(0.5);
    expect(getFatigueDecayPercentForReps(5)).toBe(1.5);
    expect(getFatigueDecayPercentForReps(8)).toBe(2.25);

    // 3 sets of 8 with default 2.25% decay: (1 - 0.0225)^2 = 0.95550625
    // W1: 72.3 * 0.95550625 = 69.1, W2: 74.1 * 0.95550625 = 70.8, W3: 75.0 * 0.95550625 = 71.7
    expect(calculateMultiSetPercent(8, 8, 3)).toBe(71.7);
    // 4 sets of 8 with custom 2% decay: 75.0 * 0.98^3 = 70.6
    expect(
      calculateMultiSetPercent(8, 8, 4, { reps1To3: 0.5, reps4To7: 1.5, reps8Plus: 2 }),
    ).toBe(70.6);

    const [m1] = buildTierMesocycles(4, 8, 2, 3);
    expect(m1.weeks[0].setSpecs).toEqual([
      { percent: 69.1, isAmrap: false },
      { percent: 69.1, isAmrap: false },
      { percent: 69.1, isAmrap: false },
    ]);
    expect(m1.weeks[1].setSpecs.every((s) => s.percent === 70.8 && !s.isAmrap)).toBeTrue();
    expect(m1.weeks[2].setSpecs.every((s) => s.percent === 71.7 && !s.isAmrap)).toBeTrue();
    // Week 4 AMRAP (9.5+) and 2 backoff sets (RPE 6) remain un-decayed
    expect(m1.weeks[3].setSpecs).toEqual([
      { percent: 77.9, isAmrap: true },
      { percent: 71.4, isAmrap: false },
      { percent: 71.4, isAmrap: false },
    ]);
  });

  it('parses and formats per-set percentages with + AMRAP marker on any set', () => {
    const parsed = parseSetPercentages('75+, 60, 60');
    expect(parsed).toEqual([
      { percent: 75, isAmrap: true },
      { percent: 60, isAmrap: false },
      { percent: 60, isAmrap: false },
    ]);
    expect(formatSetPercentages(parsed)).toBe('75+, 60, 60');
  });

  it('resolves non-last AMRAP sets (e.g. 75+, 60, 60) and groups consecutive identical non-AMRAP sets', () => {
    const cycles = buildTierMesocycles(4, 8, 2, 3);
    cycles[0].weeks[0].setSpecs = parseSetPercentages('75+, 60, 60');

    const primary = { startReps: 8, endReps: 2, defaultSets: 3, mesocycles: cycles };
    const secondary = {
      startReps: 10,
      endReps: 4,
      defaultSets: 3,
      mesocycles: buildTierMesocycles(4, 10, 4, 3),
    };

    const dl = { id: 'e1', exerciseName: 'Deadlift', tier: 'primary' as const };
    const rows = resolveExerciseSetRows(dl, primary, secondary, 1, 1);

    expect(rows.length).toBe(2);
    expect(rows[0].setCount).toBe(1);
    expect(rows[0].intensityValue).toBe(75);
    expect(rows[0].isAmrap).toBeTrue();
    expect(rows[1].setCount).toBe(2);
    expect(rows[1].intensityValue).toBe(60);
    expect(rows[1].isAmrap).toBeFalse();
  });

  it('applies Deadlift modifiers (-2.5%, -1 non-AMRAP set) while preserving AMRAP sets unchanged', () => {
    const cycles = buildTierMesocycles(4, 8, 2, 3);
    cycles[0].weeks[0].setSpecs = parseSetPercentages('75, 75, 75');
    cycles[0].weeks[1].setSpecs = parseSetPercentages('75, 75, 75+');
    cycles[0].weeks[2].setSpecs = parseSetPercentages('75+, 60, 60');
    cycles[0].weeks[3].setSpecs = parseSetPercentages('60, 60');

    const primary = { startReps: 8, endReps: 2, defaultSets: 3, mesocycles: cycles };
    const secondary = { startReps: 10, endReps: 4, defaultSets: 3, mesocycles: cycles };
    const deadlift = {
      id: 'dl',
      exerciseName: 'Deadlift',
      tier: 'primary' as const,
      tierModifiers: { percentOffset: -2.5, setOffset: -1 },
    };

    // W1: 75, 75, 75 -> 2x @ 72.5%
    const w1 = resolveExerciseSetRows(deadlift, primary, secondary, 1, 1);
    expect(w1.length).toBe(1);
    expect(w1[0].setCount).toBe(2);
    expect(w1[0].intensityValue).toBe(72.5);

    // W2: 75, 75, 75+ -> 1x @ 72.5%, 1x+ @ 75% (AMRAP unchanged)
    const w2 = resolveExerciseSetRows(deadlift, primary, secondary, 1, 2);
    expect(w2.length).toBe(2);
    expect(w2[0].setCount).toBe(1);
    expect(w2[0].intensityValue).toBe(72.5);
    expect(w2[0].isAmrap).toBeFalse();
    expect(w2[1].setCount).toBe(1);
    expect(w2[1].intensityValue).toBe(75);
    expect(w2[1].isAmrap).toBeTrue();

    // W3: 75+, 60, 60 -> 1x+ @ 75% (AMRAP unchanged), 1x @ 57.5%
    const w3 = resolveExerciseSetRows(deadlift, primary, secondary, 1, 3);
    expect(w3.length).toBe(2);
    expect(w3[0].intensityValue).toBe(75);
    expect(w3[0].isAmrap).toBeTrue();
    expect(w3[1].setCount).toBe(1);
    expect(w3[1].intensityValue).toBe(57.5);
    expect(w3[1].isAmrap).toBeFalse();

    // W4: 60, 60 -> 1x @ 57.5%
    const w4 = resolveExerciseSetRows(deadlift, primary, secondary, 1, 4);
    expect(w4.length).toBe(1);
    expect(w4[0].setCount).toBe(1);
    expect(w4[0].intensityValue).toBe(57.5);
  });

  it('keeps Accessory double-progression constant across mesocycles and computes weights', () => {
    const primary = {
      startReps: 8,
      endReps: 2,
      defaultSets: 3,
      mesocycles: buildTierMesocycles(4, 8, 2, 3),
    };
    const secondary = {
      startReps: 10,
      endReps: 4,
      defaultSets: 3,
      mesocycles: buildTierMesocycles(4, 10, 4, 3),
    };

    const row = {
      id: 'e2',
      exerciseName: 'Barbell Row',
      tier: 'accessory' as const,
      accessoryConfig: { sets: 3, minReps: 8, maxReps: 12, targetRpe: 8 },
    };
    const accM1 = resolveExerciseSetRows(row, primary, secondary, 1, 2);
    const accM4 = resolveExerciseSetRows(row, primary, secondary, 4, 2);
    expect(accM1[0].reps).toBe(8);
    expect(accM1[0].maxReps).toBe(12);
    expect(accM4[0].reps).toBe(8);
    expect(accM4[0].maxReps).toBe(12);

    expect(calculateWeightFromPercent(405, 80)).toBe(325);
    expect(estimateWeightFromRpe(405, 5, 8)).toBe(327.5);
  });

  it('tallies weekly sets and distinct days per movement type and per muscle', () => {
    const cycles = buildTierMesocycles(4, 8, 2, 3);
    const program = {
      days: [
        {
          dayNumber: 1 as const,
          label: 'Day 1',
          exercises: [
            {
              id: 'e1',
              exerciseName: 'Deadlift',
              tier: 'primary' as const,
              tierModifiers: { percentOffset: -2.5, setOffset: -1 },
            },
            {
              id: 'e2',
              exerciseName: 'Barbell Row',
              tier: 'accessory' as const,
              accessoryConfig: { sets: 3, minReps: 8, maxReps: 12, targetRpe: 8 },
            },
          ],
        },
        {
          dayNumber: 2 as const,
          label: 'Day 2',
          exercises: [
            {
              id: 'e3',
              exerciseName: 'Pull-Up',
              tier: 'accessory' as const,
              accessoryConfig: { sets: 3, minReps: 6, maxReps: 10, targetRpe: 8 },
            },
          ],
        },
        { dayNumber: 3 as const, label: 'Day 3', exercises: [] },
        { dayNumber: 4 as const, label: 'Day 4', exercises: [] },
      ],
      primaryProgression: { startReps: 8, endReps: 2, defaultSets: 3, mesocycles: cycles },
      secondaryProgression: { startReps: 10, endReps: 4, defaultSets: 3, mesocycles: cycles },
    };

    const catalog = [
      {
        name: 'Deadlift',
        equipment: 'barbell',
        types: ['lower', 'pull'],
        primaryMuscles: ['Hamstrings', 'Glutes'],
        secondaryMuscles: ['Lats'],
      },
      {
        name: 'Barbell Row',
        equipment: 'barbell',
        types: ['upper', 'pull'],
        primaryMuscles: ['Lats'],
        secondaryMuscles: ['Biceps'],
      },
      {
        name: 'Pull-Up',
        equipment: 'bodyweight',
        types: ['upper', 'pull'],
        primaryMuscles: ['Lats'],
        secondaryMuscles: ['Biceps'],
      },
    ];

    const summary = computeWeeklyVolumeSummary(program, catalog, 1, 1, 0.5);
    // Deadlift = 2 sets (-1 modifier), Row = 3 sets, Pull-Up = 3 sets -> total 8
    expect(summary.totalSets).toBe(8);
    const pull = summary.byType.find((t) => t.name === 'pull')!;
    expect(pull.sets).toBe(8);
    expect(pull.days).toBe(2);
    expect(pull.contributions.map((c) => c.exerciseName)).toEqual([
      'Deadlift',
      'Barbell Row',
      'Pull-Up',
    ]);

    const upper = summary.byType.find((t) => t.name === 'upper')!;
    expect(upper.sets).toBe(6);
    expect(upper.days).toBe(2);

    const lower = summary.byType.find((t) => t.name === 'lower')!;
    expect(lower.sets).toBe(2);
    expect(lower.days).toBe(1);

    // Biceps: 3*0.5 + 3*0.5 = 3 sets across 2 days
    const biceps = summary.byMuscle.find((m) => m.name === 'Biceps')!;
    expect(biceps.sets).toBe(3);
    expect(biceps.days).toBe(2);
    expect(biceps.contributions).toEqual([
      { dayNumber: 1, exerciseName: 'Barbell Row', sets: 1.5, role: 'secondary' },
      { dayNumber: 2, exerciseName: 'Pull-Up', sets: 1.5, role: 'secondary' },
    ]);

    // Lats: Deadlift 2*0.5 (Day 1) + Row 3 (Day 1) + Pull-Up 3 (Day 2) = 7 sets across 2 days
    const lats = summary.byMuscle.find((m) => m.name === 'Lats')!;
    expect(lats.sets).toBe(7);
    expect(lats.days).toBe(2);
  });

  it('derives dynamic mesocycle week RPE hints from configured set percentages and fatigue decay', () => {
    // Round-trip inverse Epley single set
    expect(estimateRpeFromPercent(5, inverseEpleyPercent(5, 8))).toBe(8);
    expect(estimateRpeFromPercent(5, inverseEpleyPercent(5, 9.5))).toBe(9.5);

    // Default mesocycle weeks (5 reps, 3 sets) resolve to exact target RPEs
    const mesos = buildTierMesocycles(1, 5, 5, 3);
    const weeks = mesos[0].weeks;
    expect(formatWeekRpeHint(5, weeks[0].setSpecs)).toBe('RPE 6.5');
    expect(formatWeekRpeHint(5, weeks[1].setSpecs)).toBe('RPE 7.5');
    expect(formatWeekRpeHint(5, weeks[2].setSpecs)).toBe('RPE 8');
    expect(formatWeekRpeHint(5, weeks[3].setSpecs)).toBe('9.5+ / 6');

    // Editing percentages dynamically updates implied RPE
    expect(formatWeekRpeHint(5, parseSetPercentages('82, 82, 82'))).toBe('RPE 9.5');
    expect(formatWeekRpeHint(5, parseSetPercentages('81.1+, 74, 74'))).toBe('8+ / 4.5');
    expect(formatWeekRpeHint(5, parseSetPercentages('75, 80, 84.5'))).toBe('RPE 5–9.5');
  });
});
