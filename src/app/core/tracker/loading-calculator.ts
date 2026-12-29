import {
  EquipmentItem,
  WeightTypesConfig,
} from '../settings/equipment-settings.models';
import { WeightUnit } from '../settings/training-settings.models';
import {
  DoubleProgressionConfig,
  calculateEpley1Rm,
  calculateWeightFromPercent,
  inverseEpleyPercent,
} from '../strength/strength.models';

export interface PlateChip {
  weight: number;
  count: number;
}

export interface EquipmentLoadingResult {
  equipmentName: string;
  loadType: 'plates' | 'cable' | 'fixed';
  sides: 1 | 2;
  /** Actual achievable total weight given the user's inventory */
  actualTotalWeight: number;
  /** Plates per side (when sides === 2) or total plates (when sides === 1) */
  platesPerSide: PlateChip[];
  /** Human-readable loading summary shown below the set */
  summary: string;
  /** True when target weight had to be snapped to the nearest available weight */
  wasRounded: boolean;
}

export interface WarmupSetStep {
  setNumber: number;
  weight: number;
  reps: number;
  loading: EquipmentLoadingResult;
}

/**
 * Finds the matching EquipmentItem for an exercise's equipment string.
 */
export function findEquipment(
  equipmentName: string,
  equipmentList: readonly EquipmentItem[],
): EquipmentItem {
  const lower = equipmentName.toLowerCase();
  const exact = equipmentList.find((e) => e.name.toLowerCase() === lower);
  if (exact) return exact;
  return {
    id: 'fallback',
    name: equipmentName || 'barbell',
    type: 'plates',
    baseWeight: 45,
    sides: 2,
  };
}

/**
 * Computes exact plate breakdown (respecting plate inventory), cable stack setting, or fixed weight
 * for a given target total weight and equipment item.
 */
export function calculateEquipmentLoading(
  targetTotalWeight: number,
  equipment: EquipmentItem,
  weightTypes: WeightTypesConfig,
  unit: WeightUnit,
): EquipmentLoadingResult {
  const safeTarget = Math.max(0, Number.isFinite(targetTotalWeight) ? targetTotalWeight : 0);

  if (equipment.name.toLowerCase() === 'bodyweight') {
    return {
      equipmentName: equipment.name,
      loadType: 'fixed',
      sides: 1,
      actualTotalWeight: safeTarget,
      platesPerSide: [],
      summary: safeTarget > 0 ? `Bodyweight + ${safeTarget} ${unit}` : 'Bodyweight',
      wasRounded: false,
    };
  }

  if (equipment.type === 'plates') {
    const base = Math.max(0, equipment.baseWeight);
    const sides = equipment.sides;
    const weightToLoad = Math.max(0, safeTarget - base);
    const targetPerSide = weightToLoad / sides;

    const sortedPlates = [...weightTypes.plates]
      .filter((p) => p.weight > 0 && p.count > 0)
      .sort((a, b) => b.weight - a.weight);

    const availablePerSidePlates = sortedPlates.filter((p) =>
      sides === 2 ? p.count >= 2 : p.count >= 1,
    );
    const smallestPlate = availablePerSidePlates[availablePerSidePlates.length - 1]?.weight ?? 0;
    let remaining =
      smallestPlate > 0
        ? round2(Math.round(targetPerSide / smallestPlate) * smallestPlate)
        : targetPerSide;
    const used: PlateChip[] = [];

    for (const plate of sortedPlates) {
      const maxPerSide = sides === 2 ? Math.floor(plate.count / 2) : plate.count;
      if (maxPerSide <= 0) continue;
      const needed = Math.floor((remaining + 1e-6) / plate.weight);
      const take = Math.min(maxPerSide, needed);
      if (take > 0) {
        used.push({ weight: plate.weight, count: take });
        remaining = round2(remaining - take * plate.weight);
      }
    }

    const loadedPerSide = used.reduce((sum, p) => sum + p.weight * p.count, 0);
    const actualTotal = round2(base + loadedPerSide * sides);
    const wasRounded = Math.abs(actualTotal - safeTarget) >= 0.5;

    let summary: string;
    if (used.length === 0) {
      summary = `Empty ${equipment.name} (${base} ${unit})`;
    } else {
      const plateStr = used
        .map((p) => (p.count > 1 ? `${p.count}x${p.weight}` : `${p.weight}`))
        .join(' + ');
      summary =
        sides === 2
          ? `Per side: ${plateStr} (bar ${base} → ${actualTotal} ${unit})`
          : `Plates: ${plateStr} (${actualTotal} ${unit})`;
    }

    return {
      equipmentName: equipment.name,
      loadType: 'plates',
      sides,
      actualTotalWeight: actualTotal,
      platesPerSide: used,
      summary,
      wasRounded,
    };
  }

  if (equipment.type === 'cable') {
    const cfg = weightTypes.cable;
    const sides = equipment.sides;
    const inc = Math.max(1, cfg.increment || 5);
    const targetPerSide = safeTarget / sides;
    const clamped = Math.min(cfg.maxWeight, Math.max(cfg.minWeight, targetPerSide));
    const snappedPerSide = round2(
      cfg.minWeight + Math.round((clamped - cfg.minWeight) / inc) * inc,
    );
    const actualTotal = round2(snappedPerSide * sides);
    const wasRounded = Math.abs(actualTotal - safeTarget) >= 0.5;

    const summary =
      sides === 2
        ? `Cable (2 sides): ${snappedPerSide} ${unit} / side (${actualTotal} ${unit} total)`
        : `Cable stack: ${snappedPerSide} ${unit}`;

    return {
      equipmentName: equipment.name,
      loadType: 'cable',
      sides,
      actualTotalWeight: actualTotal,
      platesPerSide: [],
      summary,
      wasRounded,
    };
  }

  // Fixed weights (dumbbells, kettlebells, sandbags, etc.)
  const eqLower = equipment.name.toLowerCase();
  const collection =
    weightTypes.fixedCollections.find(
      (c) =>
        c.name.toLowerCase().includes(eqLower) || eqLower.includes(c.name.toLowerCase().replace(/s$/, '')),
    ) ?? weightTypes.fixedCollections[0];

  const available = collection?.weights ?? [];
  const sides = equipment.sides;
  const targetPerImplement = safeTarget / sides;

  let chosenPerImplement = round2(targetPerImplement);
  if (available.length > 0) {
    chosenPerImplement = available.reduce((best, cur) =>
      Math.abs(cur - targetPerImplement) < Math.abs(best - targetPerImplement) ? cur : best,
    );
  }

  const actualTotal = round2(chosenPerImplement * sides);
  const wasRounded = Math.abs(actualTotal - safeTarget) >= 0.5;
  const label = collection?.name ?? equipment.name;
  const summary =
    sides === 2
      ? `${label}: 2 × ${chosenPerImplement} ${unit} (${actualTotal} ${unit} total)`
      : `${label}: ${chosenPerImplement} ${unit}`;

  return {
    equipmentName: equipment.name,
    loadType: 'fixed',
    sides,
    actualTotalWeight: actualTotal,
    platesPerSide: [],
    summary,
    wasRounded,
  };
}

/**
 * Finds the next heavier loadable weight step for double-progression accessories.
 */
export function getNextWeightStep(
  currentTotalWeight: number,
  equipment: EquipmentItem,
  weightTypes: WeightTypesConfig,
  unit: WeightUnit,
): number {
  if (equipment.type === 'cable') {
    const inc = Math.max(1, weightTypes.cable.increment || 5);
    return round2(currentTotalWeight + inc * equipment.sides);
  }

  if (equipment.type === 'fixed') {
    const eqLower = equipment.name.toLowerCase();
    const collection = weightTypes.fixedCollections.find(
      (c) =>
        c.name.toLowerCase().includes(eqLower) || eqLower.includes(c.name.toLowerCase().replace(/s$/, '')),
    );
    const weights = collection?.weights ?? [];
    if (weights.length > 0) {
      const curPerSide = currentTotalWeight / equipment.sides;
      const next = weights.find((w) => w > curPerSide + 0.1);
      if (next !== undefined) {
        return round2(next * equipment.sides);
      }
    }
    return round2(currentTotalWeight + (unit === 'kg' ? 2.5 : 5));
  }

  // Plates: add smallest available plate pair (or 5 lb / 2.5 kg)
  const smallest = [...weightTypes.plates]
    .filter((p) => p.weight > 0 && p.count >= equipment.sides)
    .sort((a, b) => a.weight - b.weight)[0];
  const step = smallest ? smallest.weight * equipment.sides : unit === 'kg' ? 2.5 : 5;
  return round2(currentTotalWeight + step);
}

/**
 * Generates a plate-change-minimizing warmup sequence:
 *   - Plate equipment: starts with empty bar, adds 45 lb (or 20 kg) plates per step while well below
 *     working weight, then transitions to 25 lb (or 10 kg) plates when getting close. Produces 2–3 sets
 *     for lighter weights and scales naturally for heavy working weights.
 *   - Cable / Fixed: 2 ramp-up sets (~50% x 8, ~75% x 4).
 */
export function generateWarmupSequence(
  workingWeight: number,
  equipment: EquipmentItem,
  weightTypes: WeightTypesConfig,
  unit: WeightUnit,
): WarmupSetStep[] {
  if (workingWeight <= 0 || equipment.name.toLowerCase() === 'bodyweight') {
    return [];
  }

  if (equipment.type !== 'plates') {
    const w1 = calculateEquipmentLoading(workingWeight * 0.55, equipment, weightTypes, unit);
    const w2 = calculateEquipmentLoading(workingWeight * 0.78, equipment, weightTypes, unit);
    const steps: WarmupSetStep[] = [];
    if (w1.actualTotalWeight < workingWeight) {
      steps.push({ setNumber: 1, weight: w1.actualTotalWeight, reps: 8, loading: w1 });
    }
    if (
      w2.actualTotalWeight < workingWeight &&
      w2.actualTotalWeight > (steps[0]?.weight ?? 0)
    ) {
      steps.push({ setNumber: steps.length + 1, weight: w2.actualTotalWeight, reps: 4, loading: w2 });
    }
    return steps;
  }

  const base = Math.max(0, equipment.baseWeight);
  const sides = equipment.sides;
  if (workingWeight <= base) {
    return [];
  }

  const bigPlate = unit === 'kg' ? 20 : 45;
  const medPlate = unit === 'kg' ? 10 : 25;
  const smallPlate = unit === 'kg' ? 5 : 10;

  const bigStep = bigPlate * sides;
  const medStep = medPlate * sides;
  const smallStep = smallPlate * sides;

  const weights: number[] = [base];
  let current = base;

  // 1. Add big plates (45 lb / 20 kg per side) while staying safely below working weight (~88%)
  while (current + bigStep <= workingWeight * 0.88) {
    current = round2(current + bigStep);
    weights.push(current);
  }

  // 2. When getting close, move to 25 lb / 10 kg plates (minimizing plate removals)
  if (current + medStep <= workingWeight * 0.95 && current < workingWeight * 0.86) {
    current = round2(current + medStep);
    weights.push(current);
  }

  // 3. For lighter working weights where only the empty bar was added so far, add a clean intermediate step
  if (weights.length === 1 && workingWeight - base >= smallStep * 1.5) {
    const midCandidate =
      base + medStep <= workingWeight * 0.88
        ? base + medStep
        : base + smallStep <= workingWeight * 0.88
          ? base + smallStep
          : round2(base + (workingWeight - base) * 0.55);
    if (midCandidate > base && midCandidate < workingWeight) {
      weights.push(midCandidate);
      current = midCandidate;
    }
  }

  // 4. Optional final primer if still a large gap (>20% below working weight)
  if (weights.length >= 2 && current < workingWeight * 0.78) {
    const primer = round2(current + smallStep);
    if (primer > current && primer <= workingWeight * 0.92) {
      weights.push(primer);
    }
  }

  // Deduplicate and compute reps (8 -> 5 -> 3 -> 2 -> 1) and exact plate loading
  const uniqueWeights = Array.from(new Set(weights)).filter((w) => w < workingWeight);
  const repSchedule = (idx: number, total: number): number => {
    if (idx === 0) return 8;
    if (idx === total - 1 && total >= 4) return 1;
    if (idx === total - 1 && total === 3) return 3;
    if (idx === 1) return 5;
    if (idx === 2) return 3;
    return 2;
  };

  return uniqueWeights.map((w, idx) => ({
    setNumber: idx + 1,
    weight: w,
    reps: repSchedule(idx, uniqueWeights.length),
    loading: calculateEquipmentLoading(w, equipment, weightTypes, unit),
  }));
}

/**
 * Computes expected RPE for a prescribed set (weight x reps) given stored 1RM via inverse Epley.
 */
export function computeExpectedRpe(oneRepMax: number, weight: number, reps: number): number {
  if (oneRepMax <= 0 || weight <= 0 || reps <= 0) return 8;
  const maxReps = weight >= oneRepMax ? 1 : 30 * (oneRepMax / weight - 1);
  const rir = Math.max(0, maxReps - reps);
  return Math.round(Math.min(10, Math.max(5, 10 - rir)) * 2) / 2;
}

/**
 * Given a completed set's (actualWeight, actualReps, actualRpe), estimates today's session 1RM
 * and computes the adjusted weight for a subsequent set at `targetPercent` (or `targetReps @ targetRpe`).
 * - Higher actual RPE -> lower session e1RM -> adjusts subsequent weight DOWN.
 * - Lower actual RPE -> higher session e1RM -> adjusts subsequent weight UP.
 */
export function computeSessionE1RmFromRpe(
  actualWeight: number,
  actualReps: number,
  actualRpe: number,
): number {
  if (actualWeight <= 0 || actualReps <= 0) return 0;
  const rir = Math.max(0, 10 - Math.min(10, Math.max(5, actualRpe)));
  return calculateEpley1Rm(actualWeight, actualReps + rir);
}

export function adjustSetWeightFromSession1Rm(
  sessionE1Rm: number,
  intensityMode: 'percentage' | 'rpe',
  intensityValue: number,
  targetReps: number,
): number {
  if (sessionE1Rm <= 0) return 0;
  if (intensityMode === 'percentage') {
    return calculateWeightFromPercent(sessionE1Rm, intensityValue);
  }
  const pct = inverseEpleyPercent(targetReps, intensityValue);
  return calculateWeightFromPercent(sessionE1Rm, pct);
}

/**
 * Autoregulates a subsequent set's base weight using the RPE disparity on the performed set:
 * - actualRpe > expectedRpe -> scales weight DOWN
 * - actualRpe < expectedRpe -> scales weight UP
 * - actualRpe === expectedRpe -> preserves exact base weight
 */
export function computeRpeAutoregulatedWeight(
  targetBaseWeight: number,
  performedWeight: number,
  performedReps: number,
  expectedRpe: number,
  actualRpe: number,
): number {
  if (targetBaseWeight <= 0 || performedWeight <= 0 || performedReps <= 0) {
    return targetBaseWeight;
  }
  if (Math.abs(actualRpe - expectedRpe) < 1e-6) {
    return targetBaseWeight;
  }
  const baselineE1Rm = computeSessionE1RmFromRpe(performedWeight, performedReps, expectedRpe);
  const actualE1Rm = computeSessionE1RmFromRpe(performedWeight, performedReps, actualRpe);
  if (baselineE1Rm <= 0 || actualE1Rm <= 0) return targetBaseWeight;
  return round2(targetBaseWeight * (actualE1Rm / baselineE1Rm));
}

export interface DoubleProgressionOutcome {
  action: 'increase-weight' | 'increase-reps' | 'hold';
  nextWeight: number;
  nextTargetReps: number;
  message: string;
}

/**
 * Evaluates a completed double-progression accessory exercise:
 * - Every set must be completed at >= targetWeight (going heavier is allowed, lighter holds).
 * - All sets >= targetWeight AND >= maxReps -> bump to next loadable weight above the
 *   achieved working weight and reset target reps to minReps.
 * - All sets >= targetWeight AND >= currentTargetReps (and < maxReps) -> bump target reps
 *   by +1 at the achieved working weight.
 * - Otherwise -> hold current target weight & target reps.
 */
export function evaluateDoubleProgression(
  config: DoubleProgressionConfig,
  targetWeight: number,
  currentTargetReps: number,
  completedSetReps: readonly number[],
  equipment: EquipmentItem,
  weightTypes: WeightTypesConfig,
  unit: WeightUnit,
  completedSetWeights?: readonly number[],
): DoubleProgressionOutcome {
  const weights =
    completedSetWeights && completedSetWeights.length > 0
      ? completedSetWeights
      : completedSetReps.map(() => targetWeight);

  const effectiveTargetWeight = targetWeight > 0 ? targetWeight : (weights[0] ?? 0);
  const hasEnoughSets =
    completedSetReps.length >= config.sets && weights.length >= config.sets;
  const allMetTargetWeight =
    hasEnoughSets && weights.every((w) => w + 1e-6 >= effectiveTargetWeight);

  if (hasEnoughSets && !allMetTargetWeight) {
    return {
      action: 'hold',
      nextWeight: effectiveTargetWeight,
      nextTargetReps: currentTargetReps,
      message: `At least one set was below target weight (${effectiveTargetWeight} ${unit}). Hold ${effectiveTargetWeight} ${unit} × ${currentTargetReps} until all ${config.sets} sets are completed at ${effectiveTargetWeight} ${unit}+.`,
    };
  }

  const achievedWeight =
    weights.length > 0
      ? Math.max(effectiveTargetWeight, Math.min(...weights))
      : effectiveTargetWeight;

  const allHitMax =
    allMetTargetWeight && completedSetReps.every((r) => r >= config.maxReps);

  if (allHitMax) {
    const nextWeight = getNextWeightStep(achievedWeight, equipment, weightTypes, unit);
    return {
      action: 'increase-weight',
      nextWeight,
      nextTargetReps: config.minReps,
      message: `All ${config.sets} sets hit ${config.maxReps}+ reps at ${achievedWeight} ${unit}+! Next session: ${nextWeight} ${unit} × ${config.minReps}`,
    };
  }

  const allHitCurrent =
    allMetTargetWeight && completedSetReps.every((r) => r >= currentTargetReps);

  if (allHitCurrent && currentTargetReps < config.maxReps) {
    const nextReps = Math.min(config.maxReps, currentTargetReps + 1);
    return {
      action: 'increase-reps',
      nextWeight: achievedWeight,
      nextTargetReps: nextReps,
      message: `Target (${achievedWeight} ${unit} × ${currentTargetReps}) hit on all sets! Next session: ${achievedWeight} ${unit} × ${nextReps}`,
    };
  }

  return {
    action: 'hold',
    nextWeight: effectiveTargetWeight,
    nextTargetReps: currentTargetReps,
    message: `Keep ${effectiveTargetWeight} ${unit} × ${currentTargetReps} next session until all ${config.sets} sets hit target.`,
  };
}

function round2(value: number): number {
  return Math.round(value * 100) / 100;
}
