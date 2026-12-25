import {
  AtpConfig,
  AtpEvent,
  AtpEventSummary,
  AtpPlanResult,
  AtpWeekPlan,
} from './atp.models';

export const CTL_TIME_CONSTANT = 42;
export const ATL_TIME_CONSTANT = 7;

const LAMBDA_CTL = 1 - 1 / CTL_TIME_CONSTANT;
const LAMBDA_ATL = 1 - 1 / ATL_TIME_CONSTANT;

/**
 * Standard TrainingPeaks / Friel RPE (1–10) to approximate TSS per hour table.
 */
const RPE_TSS_PER_HOUR: readonly number[] = [
  20, // RPE 1 - Very easy
  30, // RPE 2 - Easy
  40, // RPE 3 - Moderate
  50, // RPE 4 - Somewhat hard
  60, // RPE 5 - Hard
  70, // RPE 6 - Hard+
  80, // RPE 7 - Very hard
  100, // RPE 8 - Threshold
  120, // RPE 9 - Very, very hard
  140, // RPE 10 - Maximal
];

export function estimateTssFromRpe(rpe: number, durationMinutes: number): number {
  if (!Number.isFinite(rpe) || !Number.isFinite(durationMinutes) || durationMinutes <= 0) {
    return 0;
  }

  const clampedRpe = Math.min(10, Math.max(1, rpe));
  const lowerIdx = Math.floor(clampedRpe) - 1;
  const upperIdx = Math.min(9, Math.ceil(clampedRpe) - 1);
  const fraction = clampedRpe - Math.floor(clampedRpe);

  const tssPerHour =
    RPE_TSS_PER_HOUR[lowerIdx] +
    (RPE_TSS_PER_HOUR[upperIdx] - RPE_TSS_PER_HOUR[lowerIdx]) * fraction;

  return Math.round((tssPerHour * durationMinutes) / 60);
}

export function getRpeLabel(rpe: number): string {
  if (rpe <= 1.5) return 'Recovery';
  if (rpe <= 2.5) return 'Easy Aerobic';
  if (rpe <= 3.5) return 'Endurance';
  if (rpe <= 4.5) return 'Steady';
  if (rpe <= 5.5) return 'Tempo';
  if (rpe <= 6.5) return 'Sub-Threshold';
  if (rpe <= 7.5) return 'Hard';
  if (rpe <= 8.5) return 'Threshold';
  if (rpe <= 9.5) return 'VO2 Max';
  return 'All-Out';
}

export function parseIsoDate(iso: string): Date {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, (m || 1) - 1, d || 1));
}

export function formatIsoDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDays(iso: string, days: number): string {
  const date = parseIsoDate(iso);
  date.setUTCDate(date.getUTCDate() + days);
  return formatIsoDate(date);
}

/**
 * Snaps any ISO date (YYYY-MM-DD) to the Monday of that week:
 * returns the date unchanged if already Monday, otherwise shifts back to the prior Monday.
 */
export function snapToPriorMonday(iso: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const date = parseIsoDate(iso);
  const utcDay = date.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offsetDays = (utcDay + 6) % 7;
  if (offsetDays > 0) {
    date.setUTCDate(date.getUTCDate() - offsetDays);
  }
  return formatIsoDate(date);
}

export function diffDays(startIso: string, endIso: string): number {
  const msPerDay = 86_400_000;
  return Math.round((parseIsoDate(endIso).getTime() - parseIsoDate(startIso).getTime()) / msPerDay);
}

interface PmcState {
  ctl: number;
  atl: number;
}

interface WeekSimulationResult {
  endCtl: number;
  endAtl: number;
  endTsb: number;
  minDailyTsb: number;
}

/**
 * Simulates 7 days of constant daily TSS = weeklyTss / 7 using standard PMC decay:
 *   CTL_t = CTL_{t-1} + (TSS_t - CTL_{t-1}) / 42
 *   ATL_t = ATL_{t-1} + (TSS_t - ATL_{t-1}) / 7
 *   TSB_t = CTL_t - ATL_t
 */
export function simulateWeek(startCtl: number, startAtl: number, weeklyTss: number): WeekSimulationResult {
  const dailyTss = Math.max(0, weeklyTss) / 7;
  let ctl = startCtl;
  let atl = startAtl;
  let minDailyTsb = Infinity;

  for (let day = 0; day < 7; day++) {
    ctl = ctl + (dailyTss - ctl) / CTL_TIME_CONSTANT;
    atl = atl + (dailyTss - atl) / ATL_TIME_CONSTANT;
    const tsb = ctl - atl;
    if (tsb < minDailyTsb) {
      minDailyTsb = tsb;
    }
  }

  return {
    endCtl: ctl,
    endAtl: atl,
    endTsb: ctl - atl,
    minDailyTsb,
  };
}

/**
 * Computes the exact maximum weekly TSS (distributed evenly across 7 days) such that
 * end-of-day TSB stays >= minTsb on every day k = 1..7 of the week.
 */
export function computeMaxSafeWeeklyTss(startCtl: number, startAtl: number, minTsb: number): number {
  let maxDailyTss = Infinity;

  for (let k = 1; k <= 7; k++) {
    const lc = Math.pow(LAMBDA_CTL, k);
    const la = Math.pow(LAMBDA_ATL, k);
    const denom = lc - la; // Always > 0 since 41/42 > 6/7
    const limitForDayK = (lc * startCtl - la * startAtl - minTsb) / denom;
    if (limitForDayK < maxDailyTss) {
      maxDailyTss = limitForDayK;
    }
  }

  return Math.max(0, maxDailyTss * 7);
}

interface BlockWeekDraft {
  weekNumber: number;
  isRecoveryWeek: boolean;
  weeklyTss: number;
  tsbCapped: boolean;
  startCtl: number;
  startAtl: number;
  endCtl: number;
  endAtl: number;
  endTsb: number;
  minDailyTsb: number;
}

interface BlockSimulation {
  weeks: BlockWeekDraft[];
  endCtl: number;
  endAtl: number;
  lastWeeklyTss: number;
}

function simulateBlock(
  startWeekNumber: number,
  endWeekNumber: number,
  startState: PmcState,
  prevWeekTssBeforeBlock: number,
  recoveryFactor: number,
  minTsb: number,
  rampSlope: number,
  roundWeeklyTss: boolean,
): BlockSimulation {
  const baseTss = Math.max(0, startState.ctl * 7);
  let ctl = startState.ctl;
  let atl = startState.atl;
  let prevWeekTss = prevWeekTssBeforeBlock;
  let buildStep = 0;

  const weeks: BlockWeekDraft[] = [];

  for (let w = startWeekNumber; w <= endWeekNumber; w++) {
    const isRecoveryWeek = w % 4 === 0;
    const rawMaxSafe = computeMaxSafeWeeklyTss(ctl, atl, minTsb);
    const maxSafe = roundWeeklyTss ? Math.floor(rawMaxSafe) : rawMaxSafe;

    let desiredTss: number;
    if (isRecoveryWeek) {
      desiredTss = Math.max(0, prevWeekTss * recoveryFactor);
    } else {
      buildStep += 1;
      desiredTss = Math.max(0, baseTss + rampSlope * buildStep);
    }

    const roundedDesired = roundWeeklyTss ? Math.round(desiredTss) : desiredTss;
    const tsbCapped = roundedDesired > maxSafe + (roundWeeklyTss ? 0 : 1e-6);
    const weeklyTss = Math.max(0, Math.min(roundedDesired, maxSafe));

    const sim = simulateWeek(ctl, atl, weeklyTss);
    weeks.push({
      weekNumber: w,
      isRecoveryWeek,
      weeklyTss,
      tsbCapped,
      startCtl: ctl,
      startAtl: atl,
      endCtl: sim.endCtl,
      endAtl: sim.endAtl,
      endTsb: sim.endTsb,
      minDailyTsb: sim.minDailyTsb,
    });

    ctl = sim.endCtl;
    atl = sim.endAtl;
    prevWeekTss = weeklyTss;
  }

  return {
    weeks,
    endCtl: ctl,
    endAtl: atl,
    lastWeeklyTss: prevWeekTss,
  };
}

/**
 * Solves weekly TSS across a block [startWeekNumber..endWeekNumber] to hit targetCtl
 * while keeping daily TSB >= minTsb and setting every 4th week to recoveryFactor * priorWeekTss.
 */
function solveBlock(
  startWeekNumber: number,
  endWeekNumber: number,
  startState: PmcState,
  prevWeekTssBeforeBlock: number,
  targetCtl: number,
  recoveryFactor: number,
  minTsb: number,
): { simulation: BlockSimulation; adjustment: 'none' | 'tsb-capped' | 'decay-floor' } {
  const baseTss = Math.max(0, startState.ctl * 7);

  // Lower bound: rampSlope low enough that all build weeks are 0 TSS
  const minSlope = -Math.max(baseTss, 1000);
  const minSim = simulateBlock(
    startWeekNumber,
    endWeekNumber,
    startState,
    prevWeekTssBeforeBlock,
    recoveryFactor,
    minTsb,
    minSlope,
    false,
  );

  if (targetCtl <= minSim.endCtl + 1e-6) {
    const finalSim = simulateBlock(
      startWeekNumber,
      endWeekNumber,
      startState,
      prevWeekTssBeforeBlock,
      recoveryFactor,
      minTsb,
      minSlope,
      true,
    );
    return {
      simulation: finalSim,
      adjustment: targetCtl < minSim.endCtl - 0.5 ? 'decay-floor' : 'none',
    };
  }

  // Upper bound: rampSlope high enough that every build week hits its TSB-bounded ceiling
  const maxSlope = 100_000;
  const maxSim = simulateBlock(
    startWeekNumber,
    endWeekNumber,
    startState,
    prevWeekTssBeforeBlock,
    recoveryFactor,
    minTsb,
    maxSlope,
    false,
  );

  if (targetCtl >= maxSim.endCtl - 1e-6) {
    const finalSim = simulateBlock(
      startWeekNumber,
      endWeekNumber,
      startState,
      prevWeekTssBeforeBlock,
      recoveryFactor,
      minTsb,
      maxSlope,
      true,
    );
    return {
      simulation: finalSim,
      adjustment: targetCtl > finalSim.endCtl + 0.5 ? 'tsb-capped' : 'none',
    };
  }

  // Monotonic binary search for the rampSlope that hits targetCtl
  let lo = minSlope;
  let hi = maxSlope;
  for (let i = 0; i < 60; i++) {
    const mid = (lo + hi) / 2;
    const sim = simulateBlock(
      startWeekNumber,
      endWeekNumber,
      startState,
      prevWeekTssBeforeBlock,
      recoveryFactor,
      minTsb,
      mid,
      false,
    );
    if (sim.endCtl < targetCtl) {
      lo = mid;
    } else {
      hi = mid;
    }
  }

  const solvedSlope = (lo + hi) / 2;
  const finalSim = simulateBlock(
    startWeekNumber,
    endWeekNumber,
    startState,
    prevWeekTssBeforeBlock,
    recoveryFactor,
    minTsb,
    solvedSlope,
    true,
  );

  return {
    simulation: finalSim,
    adjustment: 'none',
  };
}

export function calculateAtpPlan(config: AtpConfig, events: readonly AtpEvent[]): AtpPlanResult {
  const startDate = snapToPriorMonday(config.startDate);
  const recoveryFactor = Math.min(1, Math.max(0.1, config.recoveryWeekPercent / 100));
  const minTsb = Number.isFinite(config.minTsb) ? config.minTsb : -40;
  const initialCtl = Math.max(0, Number.isFinite(config.initialCtl) ? config.initialCtl : 0);
  const initialAtl = Math.max(0, Number.isFinite(config.initialAtl) ? config.initialAtl : 0);

  const sortedEvents = [...events].sort((a, b) => a.date.localeCompare(b.date));

  const eventSummariesMap = new Map<string, AtpEventSummary>();
  const milestonesByWeek = new Map<number, AtpEvent>();
  const eventsByWeek = new Map<number, AtpEventSummary[]>();

  for (const event of sortedEvents) {
    const expectedTss = estimateTssFromRpe(event.rpe, event.durationMinutes);
    const daysFromStart = diffDays(startDate, event.date);

    if (daysFromStart < 0) {
      eventSummariesMap.set(event.id, {
        event,
        expectedTss,
        weekNumber: null,
        status: 'before-start',
        requestedCtl: event.priority === 'C' ? null : event.targetCtl,
        plannedCtl: null,
        ctlDelta: null,
      });
      continue;
    }

    const weekNumber = Math.floor(daysFromStart / 7) + 1;

    if (event.priority === 'C') {
      const summary: AtpEventSummary = {
        event,
        expectedTss,
        weekNumber,
        status: 'ignored-c',
        requestedCtl: null,
        plannedCtl: null,
        ctlDelta: null,
      };
      eventSummariesMap.set(event.id, summary);
      const list = eventsByWeek.get(weekNumber) ?? [];
      list.push(summary);
      eventsByWeek.set(weekNumber, list);
      continue;
    }

    const requestedCtl = Math.max(0, event.targetCtl ?? initialCtl);
    const summary: AtpEventSummary = {
      event,
      expectedTss,
      weekNumber,
      status: 'scheduled',
      requestedCtl,
      plannedCtl: null,
      ctlDelta: null,
    };
    eventSummariesMap.set(event.id, summary);
    const list = eventsByWeek.get(weekNumber) ?? [];
    list.push(summary);
    eventsByWeek.set(weekNumber, list);

    // If multiple A/B events fall in the same week, prioritize A over B, then higher target CTL.
    const existing = milestonesByWeek.get(weekNumber);
    if (
      !existing ||
      (event.priority === 'A' && existing.priority !== 'A') ||
      (event.priority === existing.priority && requestedCtl > (existing.targetCtl ?? 0))
    ) {
      milestonesByWeek.set(weekNumber, event);
    }
  }

  const milestoneWeeks = Array.from(milestonesByWeek.keys()).sort((a, b) => a - b);

  if (milestoneWeeks.length === 0) {
    return {
      weeks: [],
      mesocycleCount: 0,
      eventSummaries: sortedEvents.map((e) => eventSummariesMap.get(e.id)!),
      peakWeeklyTss: 0,
      peakCtl: round1(initialCtl),
      lowestTsb: round1(initialCtl - initialAtl),
      recoveryWeekCount: 0,
      anyTargetAdjusted: false,
    };
  }

  const weekPlans: AtpWeekPlan[] = [];
  let currentState: PmcState = { ctl: initialCtl, atl: initialAtl };
  let prevWeekTss = initialCtl * 7;
  let nextWeekStart = 1;
  let anyTargetAdjusted = false;

  for (const milestoneWeek of milestoneWeeks) {
    const milestoneEvent = milestonesByWeek.get(milestoneWeek)!;
    const targetCtl = Math.max(0, milestoneEvent.targetCtl ?? initialCtl);

    const { simulation, adjustment } = solveBlock(
      nextWeekStart,
      milestoneWeek,
      currentState,
      prevWeekTss,
      targetCtl,
      recoveryFactor,
      minTsb,
    );

    for (const draft of simulation.weeks) {
      const weekEvents = eventsByWeek.get(draft.weekNumber) ?? [];
      const weekStart = addDays(startDate, (draft.weekNumber - 1) * 7);
      const weekEnd = addDays(weekStart, 6);

      weekPlans.push({
        weekNumber: draft.weekNumber,
        mesocycleNumber: Math.floor((draft.weekNumber - 1) / 4) + 1,
        weekInMesocycle: (((draft.weekNumber - 1) % 4) + 1) as 1 | 2 | 3 | 4,
        startDate: weekStart,
        endDate: weekEnd,
        isRecoveryWeek: draft.isRecoveryWeek,
        plannedWeeklyTss: draft.weeklyTss,
        dailyTss: round1(draft.weeklyTss / 7),
        tsbCapped: draft.tsbCapped,
        startCtl: round1(draft.startCtl),
        startAtl: round1(draft.startAtl),
        startTsb: round1(draft.startCtl - draft.startAtl),
        endCtl: round1(draft.endCtl),
        endAtl: round1(draft.endAtl),
        endTsb: round1(draft.endTsb),
        minDailyTsb: round1(draft.minDailyTsb),
        events: weekEvents,
        eventTssTotal: weekEvents.reduce((sum, item) => sum + item.expectedTss, 0),
      });
    }

    // Update summaries for all A/B events in this milestone week
    const weekEndCtl = round1(simulation.endCtl);
    const weekEvents = eventsByWeek.get(milestoneWeek) ?? [];
    for (const item of weekEvents) {
      if (item.event.priority === 'C') {
        item.plannedCtl = weekEndCtl;
        continue;
      }

      const req = item.requestedCtl ?? targetCtl;
      item.plannedCtl = weekEndCtl;
      item.ctlDelta = round1(weekEndCtl - req);

      if (adjustment === 'tsb-capped' && weekEndCtl < req - 0.5) {
        item.status = 'adjusted-tsb';
        anyTargetAdjusted = true;
      } else if (adjustment === 'decay-floor' && weekEndCtl > req + 0.5) {
        item.status = 'adjusted-decay';
        anyTargetAdjusted = true;
      } else if (weekEndCtl < req - 0.5) {
        item.status = 'adjusted-tsb';
        anyTargetAdjusted = true;
      } else {
        item.status = 'scheduled';
      }
    }

    currentState = { ctl: simulation.endCtl, atl: simulation.endAtl };
    prevWeekTss = simulation.lastWeeklyTss;
    nextWeekStart = milestoneWeek + 1;
  }

  // Fill in plannedCtl for C events that fell inside the ATP window
  for (const week of weekPlans) {
    for (const item of week.events) {
      if (item.event.priority === 'C') {
        item.plannedCtl = week.endCtl;
      }
    }
  }

  let peakWeeklyTss = 0;
  let peakCtl = initialCtl;
  let lowestTsb = initialCtl - initialAtl;
  let recoveryWeekCount = 0;

  for (const week of weekPlans) {
    if (week.plannedWeeklyTss > peakWeeklyTss) peakWeeklyTss = week.plannedWeeklyTss;
    if (week.endCtl > peakCtl) peakCtl = week.endCtl;
    if (week.minDailyTsb < lowestTsb) lowestTsb = week.minDailyTsb;
    if (week.isRecoveryWeek) recoveryWeekCount += 1;
  }

  return {
    weeks: weekPlans,
    mesocycleCount: weekPlans.length > 0 ? Math.ceil(weekPlans.length / 4) : 0,
    eventSummaries: sortedEvents.map((e) => eventSummariesMap.get(e.id)!),
    peakWeeklyTss,
    peakCtl: round1(peakCtl),
    lowestTsb: round1(lowestTsb),
    recoveryWeekCount,
    anyTargetAdjusted,
  };
}

function round1(value: number): number {
  return Math.round(value * 10) / 10;
}
