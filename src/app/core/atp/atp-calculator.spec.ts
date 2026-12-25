import {
  calculateAtpPlan,
  computeMaxSafeWeeklyTss,
  estimateTssFromRpe,
  simulateWeek,
} from './atp-calculator';
import { AtpConfig, AtpEvent } from './atp.models';

describe('ATP Calculator', () => {
  const baseConfig: AtpConfig = {
    startDate: '2026-12-28',
    initialCtl: 45,
    initialAtl: 50,
    initialTsb: -5,
    recoveryWeekPercent: 65,
    minTsb: -40,
  };

  it('estimates approximate TSS from RPE and duration', () => {
    expect(estimateTssFromRpe(8, 60)).toBe(100);
    expect(estimateTssFromRpe(7, 90)).toBe(120);
    expect(estimateTssFromRpe(8.5, 180)).toBe(330);
    expect(estimateTssFromRpe(3, 60)).toBe(40);
    expect(estimateTssFromRpe(8, 0)).toBe(0);
  });

  it('computes an exact TSB-bounded max weekly TSS', () => {
    const maxWeekly = computeMaxSafeWeeklyTss(50, 50, -40);
    const sim = simulateWeek(50, 50, Math.floor(maxWeekly));
    expect(sim.minDailyTsb).toBeGreaterThanOrEqual(-40);
    expect(sim.minDailyTsb).toBeLessThan(-39);
  });

  it('hits an achievable A-event target CTL while respecting 4-week recovery weeks and TSB >= -40', () => {
    const events: AtpEvent[] = [
      {
        id: 'a1',
        name: 'Marathon',
        date: '2027-03-20', // Week 12
        priority: 'A',
        rpe: 8,
        durationMinutes: 210,
        targetCtl: 68,
      },
    ];

    const result = calculateAtpPlan(baseConfig, events);
    expect(result.weeks.length).toBe(12);
    expect(result.anyTargetAdjusted).toBeFalse();
    expect(result.eventSummaries[0].status).toBe('scheduled');
    expect(result.eventSummaries[0].plannedCtl!).toBeCloseTo(68, 0);

    // Every week respects TSB >= -40
    for (const week of result.weeks) {
      expect(week.minDailyTsb).toBeGreaterThanOrEqual(-40);
    }

    // Weeks 4, 8, 12 are recovery weeks at 65% of prior week's TSS
    for (const weekNum of [4, 8, 12]) {
      const recWeek = result.weeks[weekNum - 1];
      const priorWeek = result.weeks[weekNum - 2];
      expect(recWeek.isRecoveryWeek).toBeTrue();
      expect(recWeek.plannedWeeklyTss).toBe(Math.round(priorWeek.plannedWeeklyTss * 0.65));
    }
  });

  it('bounds TSB to -40 and adjusts end CTL downward when target CTL is too aggressive', () => {
    const events: AtpEvent[] = [
      {
        id: 'a-aggressive',
        name: 'Aggressive Peak',
        date: '2027-02-20', // Week 8
        priority: 'A',
        rpe: 9,
        durationMinutes: 120,
        targetCtl: 115,
      },
    ];

    const result = calculateAtpPlan(baseConfig, events);
    expect(result.anyTargetAdjusted).toBeTrue();
    expect(result.eventSummaries[0].status).toBe('adjusted-tsb');
    expect(result.eventSummaries[0].plannedCtl!).toBeLessThan(115);

    for (const week of result.weeks) {
      expect(week.minDailyTsb).toBeGreaterThanOrEqual(-40);
    }
  });

  it('ignores C events for weekly TSS calculations while keeping them listed on their week', () => {
    const abEvents: AtpEvent[] = [
      {
        id: 'b1',
        name: 'Half Marathon',
        date: '2027-02-20', // Week 8
        priority: 'B',
        rpe: 8,
        durationMinutes: 100,
        targetCtl: 62,
      },
      {
        id: 'a1',
        name: 'Main Event',
        date: '2027-04-17', // Week 16
        priority: 'A',
        rpe: 8.5,
        durationMinutes: 180,
        targetCtl: 82,
      },
    ];

    const withCEvent: AtpEvent[] = [
      ...abEvents,
      {
        id: 'c1',
        name: 'Local 10K',
        date: '2027-01-30', // Week 5
        priority: 'C',
        rpe: 9,
        durationMinutes: 45,
        targetCtl: 99, // Must be ignored
      },
    ];

    const planWithoutC = calculateAtpPlan(baseConfig, abEvents);
    const planWithC = calculateAtpPlan(baseConfig, withCEvent);

    expect(planWithC.weeks.length).toBe(planWithoutC.weeks.length);
    for (let i = 0; i < planWithoutC.weeks.length; i++) {
      expect(planWithC.weeks[i].plannedWeeklyTss).toBe(planWithoutC.weeks[i].plannedWeeklyTss);
      expect(planWithC.weeks[i].endCtl).toBe(planWithoutC.weeks[i].endCtl);
    }

    const cSummary = planWithC.eventSummaries.find((s) => s.event.id === 'c1')!;
    expect(cSummary.status).toBe('ignored-c');
    expect(cSummary.weekNumber).toBe(5);
    expect(cSummary.expectedTss).toBe(90);
  });
});
