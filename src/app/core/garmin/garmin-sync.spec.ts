import {
  buildGarminProxyActivitiesUrl,
  mapGarminTypeToModality,
  matchWorkoutWithGarmin,
  normalizeGarminActivities,
  pickDefaultWeekStartDate,
  resolveActivityTss,
} from './garmin-sync.models';

describe('Garmin Proxy Sync Models & Matcher', () => {
  it('builds proxy activities URL keeping Garmin activitylist-service path', () => {
    expect(
      buildGarminProxyActivitiesUrl('https://proxy.example.com/', '2026-12-20', '2026-12-26'),
    ).toBe(
      'https://proxy.example.com/activitylist-service/activities/search/activities?startDate=2026-12-20&endDate=2026-12-26',
    );

    expect(
      buildGarminProxyActivitiesUrl(
        'https://proxy.example.com/activitylist-service/activities/search/activities',
        '2026-12-20',
        '2026-12-26',
      ),
    ).toBe(
      'https://proxy.example.com/activitylist-service/activities/search/activities?startDate=2026-12-20&endDate=2026-12-26',
    );
  });

  it('maps Garmin activity types into bike, run, strength, and other modalities', () => {
    expect(mapGarminTypeToModality('road_biking')).toBe('bike');
    expect(mapGarminTypeToModality('indoor_cycling')).toBe('bike');
    expect(mapGarminTypeToModality('running')).toBe('run');
    expect(mapGarminTypeToModality('treadmill_running')).toBe('run');
    expect(mapGarminTypeToModality('strength_training')).toBe('strength');
    expect(mapGarminTypeToModality('yoga')).toBe('other');
  });

  it('normalizes Garmin activity payloads and evaluates ±20% TSS green/red compliance', () => {
    const raw = [
      {
        activityId: 101,
        activityName: 'Morning Threshold Ride',
        startTimeLocal: '2026-12-20 07:15:00',
        activityType: { typeKey: 'indoor_cycling' },
        duration: 3600,
        trainingStressScore: 84.4,
      },
      {
        activityId: 102,
        activityName: 'Easy Run',
        startTimeLocal: '2026-12-20 17:00:00',
        activityType: { typeKey: 'running' },
        duration: 2400,
        trainingStressScore: 30,
      },
    ];

    const normalized = normalizeGarminActivities(raw);
    expect(normalized.length).toBe(2);
    expect(normalized[0].date).toBe('2026-12-20');
    expect(normalized[0].modality).toBe('bike');

    const bikeMatch = matchWorkoutWithGarmin('2026-12-20', 'bike', 100, normalized);
    expect(bikeMatch?.completedTss).toBe(84);
    expect(bikeMatch?.status).toBe('on-target');

    const runMatch = matchWorkoutWithGarmin('2026-12-20', 'run', 50, normalized);
    expect(runMatch?.completedTss).toBe(30);
    expect(runMatch?.status).toBe('off-target');
  });

  it('falls back through hrTimeInZone_1..5 -> rTSS -> 0.65 * activityTrainingLoad when TSS is missing', () => {
    const ctx = { distanceUnit: 'mi' as const, thresholdPaceSeconds: 420 }; // 7:00 /mi

    // 1. hrTimeInZone_1..5 (% LTHR): 30m Z2 (52/hr) + 30m Z4 (92/hr) = 26 + 46 = 72 hrTSS
    const [hrRun] = normalizeGarminActivities([
      {
        activityId: 201,
        activityName: 'Threshold Run',
        startTimeLocal: '2026-12-21 07:00:00',
        activityType: { typeKey: 'running' },
        duration: 3600,
        trainingStressScore: null,
        hrTimeInZone_1: 0,
        hrTimeInZone_2: 1800,
        hrTimeInZone_3: 0,
        hrTimeInZone_4: 1800,
        hrTimeInZone_5: 0,
        averageSpeed: 3.5,
        activityTrainingLoad: 150,
      },
    ]);
    const hrRes = resolveActivityTss(hrRun, ctx);
    expect(hrRes.source).toBe('hr-zones');
    expect(hrRes.isEstimated).toBeTrue();
    expect(hrRes.tss).toBe(72);

    // 2. No HR zones -> pace rTSS: 1 hr at exact threshold pace (1609.344 / 420 m/s) -> 100 rTSS
    const [paceRun] = normalizeGarminActivities([
      {
        activityId: 202,
        activityName: 'No-HR Tempo Run',
        startTimeLocal: '2026-12-22 07:00:00',
        activityType: { typeKey: 'running' },
        duration: 3600,
        trainingStressScore: null,
        averageSpeed: 1609.344 / 420,
        activityTrainingLoad: 140,
      },
    ]);
    const paceRes = resolveActivityTss(paceRun, ctx);
    expect(paceRes.source).toBe('pace-rtss');
    expect(paceRes.tss).toBe(100);

    // 3. Neither HR zones nor pace -> 0.65 * activityTrainingLoad
    const [loadRun] = normalizeGarminActivities([
      {
        activityId: 203,
        activityName: 'Treadmill Run',
        startTimeLocal: '2026-12-23 07:00:00',
        activityType: { typeKey: 'treadmill_running' },
        duration: 1800,
        trainingStressScore: null,
        activityTrainingLoad: 100,
      },
    ]);
    const loadRes = resolveActivityTss(loadRun, ctx);
    expect(loadRes.source).toBe('training-load');
    expect(loadRes.tss).toBe(65);
  });

  it('picks current week containing today, or next available week if before start date', () => {
    const weeks = [
      { startDate: '2026-12-28', endDate: '2027-01-03' },
      { startDate: '2027-01-04', endDate: '2027-01-10' },
      { startDate: '2027-01-11', endDate: '2027-01-17' },
    ];

    expect(pickDefaultWeekStartDate(weeks, '2026-12-24')).toBe('2026-12-28');
    expect(pickDefaultWeekStartDate(weeks, '2027-01-07')).toBe('2027-01-04');
    expect(pickDefaultWeekStartDate(weeks, '2027-02-01')).toBe('2027-01-11');
  });
});
