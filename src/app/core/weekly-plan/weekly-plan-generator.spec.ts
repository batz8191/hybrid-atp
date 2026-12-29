import { createDefaultTrainingSettings } from '../settings/training-settings.models';
import { generateWeeklyPlan } from './weekly-plan-generator';

describe('Weekly Plan Generator', () => {
  const defaultSettings = createDefaultTrainingSettings();

  it('schedules Monday through Sunday with exact workouts, percentages, and interval prescriptions on odd weeks', () => {
    const schedule = generateWeeklyPlan(
      {
        weekNumber: 1,
        startDate: '2026-12-28',
        endDate: '2027-01-03',
        isRecoveryWeek: false,
        plannedWeeklyTss: 600,
        events: [],
        eventTssTotal: 0,
      },
      defaultSettings,
    );

    expect(schedule.isOddWeek).toBeTrue();
    expect(schedule.tuesdayRunFocus).toBe('Threshold');
    expect(schedule.fridayBikeFocus).toBe('VO2 Max');
    expect(schedule.days.map((d) => d.dayName)).toEqual([
      'Monday',
      'Tuesday',
      'Wednesday',
      'Thursday',
      'Friday',
      'Saturday',
      'Sunday',
    ]);

    expect(schedule.days[0].workouts.map((w) => w.title)).toEqual(['Deadlift', 'Easy Bike']);
    expect(schedule.days[1].workouts.map((w) => w.title)).toEqual(['Hard Run', 'Bench']);
    expect(schedule.days[2].workouts.map((w) => w.title)).toEqual(['Long Ride', 'Short Run']);
    expect(schedule.days[3].workouts.map((w) => w.title)).toEqual(['Squat', 'Medium Run']);
    expect(schedule.days[4].workouts.map((w) => w.title)).toEqual(['Log Press', 'Long Bike']);
    expect(schedule.days[5].workouts.map((w) => w.title)).toEqual(['Long Ride', 'Long Run']);

    // Check structured warmup + interval + recovery + cooldown format on a 600 TSS odd week
    const tueRun = schedule.days[1].workouts[0];
    const friBike = schedule.days[4].workouts[1];
    const satRide = schedule.days[5].workouts[0];
    const satRun = schedule.days[5].workouts[1];

    expect(tueRun.prescriptionText).toMatch(/^10m 70%, 2 x \(10m 97%, 5m 70%\), \d+m 70%$/);
    expect(friBike.prescriptionText).toMatch(/^10m 70%, 2 x \(4m 106%, 3m 70%\), \d+m 70%$/);
    // Saturday Long Ride carries the Tempo intervals; Saturday Long Run is pure endurance (70%)
    expect(satRide.prescriptionText).toContain('3 x (20m 89%');
    expect(satRun.zone).toBe('endurance');
    expect(satRun.prescriptionText).toMatch(/^\d+m 70%$/);

    // Run progression: Short < Medium <= Long
    const wedShortRun = schedule.days[2].workouts[1];
    const thuMedRun = schedule.days[3].workouts[1];
    expect(wedShortRun.uncappedMinutes).toBeLessThan(thuMedRun.uncappedMinutes);
    expect(thuMedRun.uncappedMinutes).toBeLessThan(satRun.uncappedMinutes);

    // Sum of warmup + intervals + recovery + cooldown equals plannedMinutes
    const rx = tueRun.intervalPrescription!;
    expect(rx.warmupMinutes + rx.count * (rx.durationMinutes + rx.recoveryMinutes) + rx.cooldownMinutes).toBe(
      tueRun.plannedMinutes,
    );

    // Wed & Fri remain uncapped on a 600 TSS week with 90m caps (Saturday absorbs primary long volume)
    expect(schedule.days[2].workouts[0].wasCapped).toBeFalse();
    expect(schedule.days[4].workouts[1].wasCapped).toBeFalse();

    // Pure endurance stays simple (e.g. "52m 70%")
    expect(schedule.days[0].workouts[1].intensityPercent).toBe(70);
    expect(schedule.days[0].workouts[1].prescriptionText).toMatch(/^\d+m 70%$/);
  });

  it('spills Mon–Fri overflow to Saturday first and only spills to Sunday once Saturday hits its cap', () => {
    const customSettings = createDefaultTrainingSettings();
    customSettings.workoutMaxLengths['wed-long-ride'] = 45;
    customSettings.workoutMaxLengths['sat-long-ride'] = 210;
    customSettings.workoutMaxLengths['sat-long-run'] = 150;

    const schedule = generateWeeklyPlan(
      {
        weekNumber: 1,
        startDate: '2026-12-28',
        endDate: '2027-01-03',
        isRecoveryWeek: false,
        plannedWeeklyTss: 500,
        events: [],
        eventTssTotal: 0,
      },
      customSettings,
    );

    const wedRide = schedule.days[2].workouts[0];
    const satRide = schedule.days[5].workouts[0];
    expect(wedRide.wasCapped).toBeTrue();
    expect(wedRide.spilloverTarget).toBe('Sat');
    expect(satRide.absorbedSpilloverTss).toBeGreaterThan(0);
    expect(schedule.hasSpillover).toBeFalse();
    expect(schedule.days[6].workouts.length).toBe(0);
  });

  it('flips Tuesday Hard Run to VO2 Max (106%) and Friday Long Bike to Threshold (97%) on even weeks', () => {
    const schedule = generateWeeklyPlan(
      {
        weekNumber: 2,
        startDate: '2027-01-04',
        endDate: '2027-01-10',
        isRecoveryWeek: false,
        plannedWeeklyTss: 600,
        events: [],
        eventTssTotal: 0,
      },
      defaultSettings,
    );

    expect(schedule.isOddWeek).toBeFalse();
    expect(schedule.tuesdayRunFocus).toBe('VO2 Max');
    expect(schedule.fridayBikeFocus).toBe('Threshold');
    expect(schedule.days[1].workouts[0].prescriptionText).toMatch(/^10m 70%, 2 x \(4m 106%, 3m 70%\), \d+m 70%$/);
    expect(schedule.days[4].workouts[1].prescriptionText).toMatch(/^10m 70%, 2 x \(10m 97%, 5m 70%\), \d+m 70%$/);
  });

  it('enforces 90m workout caps and routes excess bike/run TSS to Sunday spillover at 70%', () => {
    const schedule = generateWeeklyPlan(
      {
        weekNumber: 11,
        startDate: '2027-03-08',
        endDate: '2027-03-14',
        isRecoveryWeek: false,
        plannedWeeklyTss: 820,
        events: [],
        eventTssTotal: 0,
      },
      defaultSettings,
    );

    expect(schedule.hasSpillover).toBeTrue();
    for (const day of schedule.days) {
      for (const workout of day.workouts) {
        expect(workout.plannedMinutes).toBeLessThanOrEqual(90);
      }
    }

    const sundayWorkouts = schedule.days[6].workouts;
    expect(sundayWorkouts.map((w) => w.title)).toEqual(['Spillover Bike', 'Spillover Run']);
    expect(sundayWorkouts[0].prescriptionText).toContain('70%');
    expect(sundayWorkouts[1].prescriptionText).toContain('70%');
  });

  it('subtracts event TSS from ATP target TSS and attaches the event to its calendar weekday', () => {
    const schedule = generateWeeklyPlan(
      {
        weekNumber: 5,
        startDate: '2027-01-25',
        endDate: '2027-01-31',
        isRecoveryWeek: false,
        plannedWeeklyTss: 500,
        eventTssTotal: 83,
        events: [
          {
            event: {
              id: 'evt-c-10k',
              name: '10K Tune-Up Race',
              date: '2027-01-30', // Saturday
              priority: 'C',
              rpe: 8.5,
              durationMinutes: 45,
              targetCtl: null,
            },
            expectedTss: 83,
            weekNumber: 5,
            status: 'ignored-c',
            requestedCtl: null,
            plannedCtl: 54.7,
            ctlDelta: null,
          },
        ],
      },
      defaultSettings,
    );

    expect(schedule.trainingTssBudget).toBe(417);
    expect(schedule.days[5].events.length).toBe(1);
    expect(schedule.days[5].events[0].event.name).toBe('10K Tune-Up Race');
  });

  it('schedules cycling-only (100% bike / 0% run) with zero run workouts and all quality workouts on bike', () => {
    const bikeOnlySettings = createDefaultTrainingSettings();
    bikeOnlySettings.modalityDistribution = { bike: 100, run: 0 };

    const schedule = generateWeeklyPlan(
      {
        weekNumber: 1,
        startDate: '2026-12-28',
        endDate: '2027-01-03',
        isRecoveryWeek: false,
        plannedWeeklyTss: 600,
        events: [],
        eventTssTotal: 0,
      },
      bikeOnlySettings,
    );

    const allWorkouts = schedule.days.flatMap((d) => d.workouts);
    const runWorkouts = allWorkouts.filter((w) => w.modality === 'run');
    const bikeWorkouts = allWorkouts.filter((w) => w.modality === 'bike');

    expect(schedule.qualityModalityMode).toBe('bike-only');
    expect(runWorkouts.length).toBe(0);
    expect(bikeWorkouts.some((w) => w.zone === 'threshold')).toBeTrue();
    expect(bikeWorkouts.some((w) => w.zone === 'vo2max')).toBeTrue();
    expect(bikeWorkouts.some((w) => w.zone === 'tempo')).toBeTrue();
  });

  it('schedules running-only (0% bike / 100% run) with zero bike workouts and all quality workouts on run', () => {
    const runOnlySettings = createDefaultTrainingSettings();
    runOnlySettings.modalityDistribution = { bike: 0, run: 100 };

    const schedule = generateWeeklyPlan(
      {
        weekNumber: 2,
        startDate: '2027-01-04',
        endDate: '2027-01-10',
        isRecoveryWeek: false,
        plannedWeeklyTss: 600,
        events: [],
        eventTssTotal: 0,
      },
      runOnlySettings,
    );

    const allWorkouts = schedule.days.flatMap((d) => d.workouts);
    const bikeWorkouts = allWorkouts.filter((w) => w.modality === 'bike');
    const runWorkouts = allWorkouts.filter((w) => w.modality === 'run');

    expect(schedule.qualityModalityMode).toBe('run-only');
    expect(bikeWorkouts.length).toBe(0);
    expect(runWorkouts.some((w) => w.zone === 'threshold')).toBeTrue();
    expect(runWorkouts.some((w) => w.zone === 'vo2max')).toBeTrue();
    expect(runWorkouts.some((w) => w.zone === 'tempo')).toBeTrue();
  });

  it('assigns all main quality workouts to bike when run share is below 25% (e.g. 85/15) while keeping easy runs', () => {
    const settings = createDefaultTrainingSettings();
    settings.modalityDistribution = { bike: 85, run: 15 };

    const schedule = generateWeeklyPlan(
      {
        weekNumber: 1,
        startDate: '2026-12-28',
        endDate: '2027-01-03',
        isRecoveryWeek: false,
        plannedWeeklyTss: 600,
        events: [],
        eventTssTotal: 0,
      },
      settings,
    );

    const allWorkouts = schedule.days.flatMap((d) => d.workouts);
    const bikeWorkouts = allWorkouts.filter((w) => w.modality === 'bike');
    const runWorkouts = allWorkouts.filter((w) => w.modality === 'run');

    expect(schedule.qualityModalityMode).toBe('bike-focused');
    expect(bikeWorkouts.some((w) => w.zone === 'threshold')).toBeTrue();
    expect(bikeWorkouts.some((w) => w.zone === 'vo2max')).toBeTrue();
    expect(bikeWorkouts.some((w) => w.zone === 'tempo')).toBeTrue();
    expect(runWorkouts.length).toBeGreaterThan(0);
    expect(runWorkouts.every((w) => w.zone === 'endurance')).toBeTrue();
  });

  it('assigns all main quality workouts to run when bike share is below 25% (e.g. 15/85) while keeping easy rides', () => {
    const settings = createDefaultTrainingSettings();
    settings.modalityDistribution = { bike: 15, run: 85 };

    const schedule = generateWeeklyPlan(
      {
        weekNumber: 1,
        startDate: '2026-12-28',
        endDate: '2027-01-03',
        isRecoveryWeek: false,
        plannedWeeklyTss: 600,
        events: [],
        eventTssTotal: 0,
      },
      settings,
    );

    const allWorkouts = schedule.days.flatMap((d) => d.workouts);
    const bikeWorkouts = allWorkouts.filter((w) => w.modality === 'bike');
    const runWorkouts = allWorkouts.filter((w) => w.modality === 'run');

    expect(schedule.qualityModalityMode).toBe('run-focused');
    expect(runWorkouts.some((w) => w.zone === 'threshold')).toBeTrue();
    expect(runWorkouts.some((w) => w.zone === 'vo2max')).toBeTrue();
    expect(runWorkouts.some((w) => w.zone === 'tempo')).toBeTrue();
    expect(bikeWorkouts.length).toBeGreaterThan(0);
    expect(bikeWorkouts.every((w) => w.zone === 'endurance')).toBeTrue();
  });

  it('puts Saturday Tempo on Long Run in hybrid mode when run share exceeds bike share (e.g. 35/65)', () => {
    const settings = createDefaultTrainingSettings();
    settings.modalityDistribution = { bike: 35, run: 65 };

    const schedule = generateWeeklyPlan(
      {
        weekNumber: 1,
        startDate: '2026-12-28',
        endDate: '2027-01-03',
        isRecoveryWeek: false,
        plannedWeeklyTss: 600,
        events: [],
        eventTssTotal: 0,
      },
      settings,
    );

    const satRide = schedule.days[5].workouts.find((w) => w.modality === 'bike')!;
    const satRun = schedule.days[5].workouts.find((w) => w.modality === 'run')!;

    expect(schedule.qualityModalityMode).toBe('hybrid');
    expect(satRide.zone).toBe('endurance');
    expect(satRun.zone).toBe('tempo');
  });
});
