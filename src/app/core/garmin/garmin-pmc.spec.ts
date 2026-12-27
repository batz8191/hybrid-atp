import { addDays } from '../atp/atp-calculator';
import { createDefaultTrainingSettings } from '../settings/training-settings.models';
import { computeGarminPmcAnalytics } from './garmin-pmc';
import { GarminActivityRecord } from './garmin-sync.models';

function makeActivity(
  overrides: Partial<GarminActivityRecord> & { activityId: string; date: string },
): GarminActivityRecord {
  return {
    activityName: 'Workout',
    rawTypeKey: 'road_biking',
    modality: 'bike',
    durationMinutes: 60,
    durationSeconds: 3600,
    trainingStressScore: 60,
    hrTimeInZones: null,
    averageSpeedMs: null,
    activityTrainingLoad: null,
    ...overrides,
  };
}

describe('Garmin 90-Day PMC Analytics', () => {
  const settings = createDefaultTrainingSettings();

  it('converges CTL and ATL to steady-state daily TSS with auto-14d seeding', () => {
    const endDate = '2026-12-27';
    const startDate = addDays(endDate, -89);
    const activities: GarminActivityRecord[] = [];
    for (let i = 0; i < 90; i++) {
      activities.push(
        makeActivity({
          activityId: `act-${i}`,
          date: addDays(startDate, i),
          trainingStressScore: 60,
        }),
      );
    }

    const result = computeGarminPmcAnalytics(activities, settings, {
      endDate,
      days: 90,
      seedMode: 'auto-14d',
    });

    expect(result.dailySeries.length).toBe(90);
    expect(result.seedCtl).toBe(60);
    expect(result.currentCtl).toBe(60);
    expect(result.currentAtl).toBe(60);
    expect(result.currentTsb).toBe(0);
    expect(result.acwr).toBe(1);
    expect(result.acwrStatus.tone).toBe('sweet');
    expect(result.consistencyPercent).toBe(100);
    expect(result.longestStreakDays).toBe(90);
    expect(result.currentStreakDays).toBe(90);
    expect(result.windows.last7.totalTss).toBe(420);
    expect(result.windows.last28.totalTss).toBe(1680);
    expect(result.windows.full.totalTss).toBe(5400);
  });

  it('computes negative TSB, elevated ACWR, and positive ramp rate after a heavy final week', () => {
    const endDate = '2026-12-27';
    const startDate = addDays(endDate, -89);
    const activities: GarminActivityRecord[] = [];
    for (let i = 0; i < 90; i++) {
      const tss = i >= 83 ? 110 : 50;
      activities.push(
        makeActivity({
          activityId: `ramp-${i}`,
          date: addDays(startDate, i),
          trainingStressScore: tss,
        }),
      );
    }

    const result = computeGarminPmcAnalytics(activities, settings, {
      endDate,
      days: 90,
      seedMode: 'auto-14d',
    });

    expect(result.currentAtl).toBeGreaterThan(result.currentCtl);
    expect(result.currentTsb).toBeLessThan(-10);
    expect(result.ctlDelta7d).toBeGreaterThan(5);
    expect(result.acwr).toBeGreaterThan(1.3);
    expect(result.biggestWeek?.tss).toBe(770);
  });

  it('deduplicates activityIds, computes modality splits, HR zones, and falls back to hrTSS', () => {
    const endDate = '2026-12-27';
    const activities: GarminActivityRecord[] = [
      makeActivity({
        activityId: 'bike-1',
        date: endDate,
        modality: 'bike',
        durationMinutes: 60,
        trainingStressScore: 80,
        hrTimeInZones: [0, 2400, 1200, 0, 0],
      }),
      // Duplicate ID should be ignored
      makeActivity({
        activityId: 'bike-1',
        date: endDate,
        modality: 'bike',
        durationMinutes: 60,
        trainingStressScore: 80,
      }),
      makeActivity({
        activityId: 'run-1',
        date: addDays(endDate, -1),
        modality: 'run',
        rawTypeKey: 'running',
        durationMinutes: 40,
        trainingStressScore: null,
        // 30m Z2 (26 TSS) + 10m Z4 (15.33 TSS) = ~41.3 hrTSS
        hrTimeInZones: [0, 1800, 0, 600, 0],
      }),
      makeActivity({
        activityId: 'str-1',
        date: addDays(endDate, -2),
        modality: 'strength',
        rawTypeKey: 'strength_training',
        durationMinutes: 50,
        trainingStressScore: null,
      }),
    ];

    const result = computeGarminPmcAnalytics(activities, settings, {
      endDate,
      days: 90,
      seedMode: 'zero',
    });

    expect(result.activitiesInWindow.length).toBe(3);
    expect(result.sourceCounts['garmin-tss']).toBe(1);
    expect(result.sourceCounts['hr-zones']).toBe(1);
    expect(result.sourceCounts['none']).toBe(1);
    expect(result.hrZoneActivityCount).toBe(2);
    expect(result.hrZones[1].minutes).toBe(70); // Z2: 40m + 30m
    expect(result.bikeRunSplit90d.hasData).toBeTrue();
    expect(result.bikeRunSplit90d.bikePercent).toBeGreaterThan(60);
    expect(result.bikeRunSplit90d.bikePercent + result.bikeRunSplit90d.runPercent).toBe(100);
    expect(result.currentStreakDays).toBe(3);
    expect(result.biggestDay?.date).toBe(endDate);
    expect(result.biggestDay?.tss).toBe(80);
  });
});
