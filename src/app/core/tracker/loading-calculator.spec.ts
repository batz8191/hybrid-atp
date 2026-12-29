import {
  createDefaultEquipment,
  createDefaultWeightTypes,
} from '../settings/equipment-settings.models';
import {
  adjustSetWeightFromSession1Rm,
  calculateEquipmentLoading,
  computeRpeAutoregulatedWeight,
  computeSessionE1RmFromRpe,
  evaluateDoubleProgression,
  findEquipment,
  generateWarmupSequence,
} from './loading-calculator';
import { resolveNextIncompleteCursor } from './workout-tracker.service';

describe('Workout Tracker Loading, Warmup, RPE Autoregulation & Double Progression', () => {
  const equipmentList = createDefaultEquipment();
  const weightTypes = createDefaultWeightTypes();

  it('computes per-side plate breakdown for two-sided barbell and cable division', () => {
    const barbell = findEquipment('barbell', equipmentList);
    // 315 lb on 45 lb barbell -> 135/side -> 3x45
    const load315 = calculateEquipmentLoading(315, barbell, weightTypes, 'lb');
    expect(load315.actualTotalWeight).toBe(315);
    expect(load315.platesPerSide).toEqual([{ weight: 45, count: 3 }]);

    // 285 lb -> 120/side -> 2x45 + 1x25 + 1x5
    const load285 = calculateEquipmentLoading(285, barbell, weightTypes, 'lb');
    expect(load285.actualTotalWeight).toBe(285);
    expect(load285.platesPerSide).toEqual([
      { weight: 45, count: 2 },
      { weight: 25, count: 1 },
      { weight: 5, count: 1 },
    ]);

    // 2-sided cable divides target weight by 2
    const dualCable = { id: 'c2', name: 'dual cable', type: 'cable' as const, baseWeight: 0, sides: 2 as const };
    const cableLoad = calculateEquipmentLoading(80, dualCable, weightTypes, 'lb');
    expect(cableLoad.actualTotalWeight).toBe(80);
    expect(cableLoad.summary).toContain('40 lb / side');
  });

  it('generates plate-change-minimizing warmups: empty bar -> 45s -> 25s', () => {
    const barbell = findEquipment('barbell', equipmentList);
    // Heavy: 385 lb -> 45 -> 135 -> 225 -> 315 -> 365 (zero plate removals!)
    const heavyWarmups = generateWarmupSequence(385, barbell, weightTypes, 'lb');
    expect(heavyWarmups.map((w) => w.weight)).toEqual([45, 135, 225, 315, 365]);

    // Light: 115 lb -> 2–3 warmup sets starting at empty bar
    const lightWarmups = generateWarmupSequence(115, barbell, weightTypes, 'lb');
    expect(lightWarmups.length).toBeGreaterThanOrEqual(2);
    expect(lightWarmups[0].weight).toBe(45);
  });

  it('autoregulates subsequent set weights down when actual RPE is higher and up when lower', () => {
    // Stored 1RM = 400, Set 1 = 310 x 8 (77.5%, expected RPE ~9.5)
    // User logs RPE 10 (harder) -> session e1RM drops -> remaining sets adjust down
    const harderE1Rm = computeSessionE1RmFromRpe(310, 8, 10);
    const lowerWeight = adjustSetWeightFromSession1Rm(harderE1Rm, 'percentage', 77.5, 8);
    expect(lowerWeight).toBeLessThan(310);

    // User logs RPE 8 (easier) -> session e1RM rises -> remaining sets adjust up
    const easierE1Rm = computeSessionE1RmFromRpe(310, 8, 8);
    const higherWeight = adjustSetWeightFromSession1Rm(easierE1Rm, 'percentage', 77.5, 8);
    expect(higherWeight).toBeGreaterThan(310);

    // Disparity-ratio autoregulation: exact match stays unchanged, harder lowers, easier raises
    expect(computeRpeAutoregulatedWeight(230, 230, 8, 9, 9)).toBe(230);
    expect(computeRpeAutoregulatedWeight(230, 230, 8, 9, 10)).toBeLessThan(230);
    expect(computeRpeAutoregulatedWeight(230, 230, 8, 9, 8)).toBeGreaterThan(230);
  });

  it('advances double progression accessories: +1 rep until maxReps, then bumps weight & resets to minReps', () => {
    const barbell = findEquipment('barbell', equipmentList);
    const cfg = { sets: 3, minReps: 8, maxReps: 12, targetRpe: 8 };

    const repBump = evaluateDoubleProgression(cfg, 135, 8, [8, 8, 8], barbell, weightTypes, 'lb');
    expect(repBump.action).toBe('increase-reps');
    expect(repBump.nextWeight).toBe(135);
    expect(repBump.nextTargetReps).toBe(9);

    const wtBump = evaluateDoubleProgression(cfg, 135, 12, [12, 12, 12], barbell, weightTypes, 'lb');
    expect(wtBump.action).toBe('increase-weight');
    expect(wtBump.nextWeight).toBeGreaterThan(135);
    expect(wtBump.nextTargetReps).toBe(8);

    // Weight adjusted DOWN on any set -> must hold even if all reps hit target or maxReps
    const dropSetHold = evaluateDoubleProgression(
      cfg,
      135,
      8,
      [8, 8, 8],
      barbell,
      weightTypes,
      'lb',
      [135, 130, 130],
    );
    expect(dropSetHold.action).toBe('hold');
    expect(dropSetHold.nextWeight).toBe(135);
    expect(dropSetHold.nextTargetReps).toBe(8);

    const dropAtMaxHold = evaluateDoubleProgression(
      cfg,
      135,
      12,
      [12, 12, 12],
      barbell,
      weightTypes,
      'lb',
      [125, 125, 125],
    );
    expect(dropAtMaxHold.action).toBe('hold');
    expect(dropAtMaxHold.nextWeight).toBe(135);
    expect(dropAtMaxHold.nextTargetReps).toBe(12);

    // Going HEAVIER on all sets -> allowed and advances using the heavier achieved weight
    const heavierRepBump = evaluateDoubleProgression(
      cfg,
      135,
      8,
      [8, 8, 8],
      barbell,
      weightTypes,
      'lb',
      [145, 145, 145],
    );
    expect(heavierRepBump.action).toBe('increase-reps');
    expect(heavierRepBump.nextWeight).toBe(145);
    expect(heavierRepBump.nextTargetReps).toBe(9);

    // Mixed target + heavier sets -> still advances at target weight (min achieved >= target)
    const mixedHeavier = evaluateDoubleProgression(
      cfg,
      135,
      8,
      [8, 8, 8],
      barbell,
      weightTypes,
      'lb',
      [145, 135, 135],
    );
    expect(mixedHeavier.action).toBe('increase-reps');
    expect(mixedHeavier.nextWeight).toBe(135);
    expect(mixedHeavier.nextTargetReps).toBe(9);
  });

  it('auto-selects the next incomplete workout day (rolling across weeks and mesocycles)', () => {
    const done = new Set(['m1-w1-d1']);
    const inspect = (c: { meso: number; week: number; day: number }) => ({
      totalSets: 12,
      isComplete: done.has(`m${c.meso}-w${c.week}-d${c.day}`),
    });

    // Day 1 complete -> advances to Day 2
    expect(resolveNextIncompleteCursor({ meso: 1, week: 1, day: 1 }, 3, inspect)).toEqual({
      meso: 1,
      week: 1,
      day: 2,
    });

    // Day 2 incomplete -> stays on Day 2
    expect(resolveNextIncompleteCursor({ meso: 1, week: 1, day: 2 }, 3, inspect)).toEqual({
      meso: 1,
      week: 1,
      day: 2,
    });

    // Day 4 complete -> rolls over to Week 2, Day 1
    done.add('m1-w1-d4');
    expect(resolveNextIncompleteCursor({ meso: 1, week: 1, day: 4 }, 3, inspect)).toEqual({
      meso: 1,
      week: 2,
      day: 1,
    });

    // Meso 1 Week 4 Day 4 complete -> rolls over to Meso 2 Week 1 Day 1
    done.add('m1-w4-d4');
    expect(resolveNextIncompleteCursor({ meso: 1, week: 4, day: 4 }, 3, inspect)).toEqual({
      meso: 2,
      week: 1,
      day: 1,
    });
  });
});
