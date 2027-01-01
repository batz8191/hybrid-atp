import { appendOneRepMaxHistory, OneRepMaxMap } from './strength.models';
import {
  buildExerciseProgressSeries,
  buildWeeklyTonnageSeries,
  listTrackedExerciseNames,
} from './strength-progress';
import { DayWorkoutSession } from '../tracker/workout-tracker.service';

describe('Strength 1RM History & Progress Analytics', () => {
  it('seeds prior baseline and deduplicates same-day same-source 1RM edits', () => {
    const existing = {
      exerciseName: 'Deadlift',
      oneRepMax: 405,
      updatedAt: '2026-01-01T12:00:00.000Z',
      source: 'manual' as const,
    };

    const h1 = appendOneRepMaxHistory(existing, {
      oneRepMax: 420,
      recordedAt: '2026-02-01T12:00:00.000Z',
      source: 'amrap',
      weight: 345,
      reps: 6,
      rpe: 9.5,
    });
    expect(h1.length).toBe(2);
    expect(h1[0].oneRepMax).toBe(405);
    expect(h1[1].oneRepMax).toBe(420);

    // Same-day manual tweak replaces same-day manual entry instead of creating duplicates
    const h2 = appendOneRepMaxHistory(
      { ...existing, history: h1 },
      {
        oneRepMax: 410,
        recordedAt: '2026-01-01T18:00:00.000Z',
        source: 'manual',
      },
    );
    expect(h2.length).toBe(2);
    expect(h2[0].oneRepMax).toBe(410);
    expect(h2[1].oneRepMax).toBe(420);
  });

  it('combines stored 1RM history with retroactive tracker session e1RMs and weekly tonnage', () => {
    const oneRepMaxes: OneRepMaxMap = {
      'Bench Press': {
        exerciseName: 'Bench Press',
        oneRepMax: 275,
        updatedAt: '2026-02-15T12:00:00.000Z',
        source: 'amrap',
        history: [
          { oneRepMax: 265, recordedAt: '2026-01-05T12:00:00.000Z', source: 'manual' },
          {
            oneRepMax: 275,
            recordedAt: '2026-02-15T12:00:00.000Z',
            source: 'amrap',
            weight: 225,
            reps: 6,
            rpe: 9.5,
          },
        ],
      },
    };

    const sessions: Record<string, DayWorkoutSession> = {
      'm1-w1-d2': {
        sessionKey: 'm1-w1-d2',
        updatedAt: '2026-01-12T18:00:00.000Z',
        exercises: {
          'tpl-d2-1': {
            entryId: 'tpl-d2-1',
            exerciseName: 'Bench Press',
            completedWarmups: [],
            sets: [
              { setIndex: 0, weight: 185, reps: 8, expectedRpe: 6.5, actualRpe: 6.5, completed: true },
              { setIndex: 1, weight: 185, reps: 8, expectedRpe: 6.5, actualRpe: 7, completed: true },
            ],
          },
        },
      },
      'm1-w2-d2': {
        sessionKey: 'm1-w2-d2',
        updatedAt: '2026-01-19T18:00:00.000Z',
        exercises: {
          'tpl-d2-1': {
            entryId: 'tpl-d2-1',
            exerciseName: 'Bench Press',
            completedWarmups: [],
            sets: [
              { setIndex: 0, weight: 195, reps: 8, expectedRpe: 7.5, actualRpe: 7.5, completed: true },
            ],
          },
        },
      },
    };

    expect(listTrackedExerciseNames(oneRepMaxes, sessions)).toEqual(['Bench Press']);

    const progress = buildExerciseProgressSeries('Bench Press', oneRepMaxes, sessions);
    expect(progress.current1Rm).toBe(275);
    expect(progress.storedPoints.length).toBe(2);
    expect(progress.sessionPoints.length).toBe(2);
    expect(progress.sessionsLogged).toBe(2);
    expect(progress.deltaValue).toBe(10);
    expect(progress.totalTonnage).toBe(185 * 16 + 195 * 8);

    const weekly = buildWeeklyTonnageSeries(sessions);
    expect(weekly.length).toBe(2);
    expect(weekly[0].label).toBe('M1 W1');
    expect(weekly[0].tonnage).toBe(185 * 16);
    expect(weekly[1].label).toBe('M1 W2');
    expect(weekly[1].tonnage).toBe(195 * 8);
  });
});
