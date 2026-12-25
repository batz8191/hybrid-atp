import { Injectable, effect, signal } from '@angular/core';

export interface LoggedSetEntry {
  setIndex: number;
  weight: number;
  reps: number;
  expectedRpe: number;
  actualRpe: number;
  completed: boolean;
  rpeAdjusted?: boolean;
  weightDelta?: number;
}

export interface LoggedExerciseSession {
  entryId: string;
  exerciseName: string;
  sets: LoggedSetEntry[];
  completedWarmups: number[];
  amrapApplied?: boolean;
  progressionSaved?: boolean;
}

export interface DayWorkoutSession {
  sessionKey: string; // e.g. "m1-w1-d1"
  exercises: Record<string, LoggedExerciseSession>;
  updatedAt: string;
}

export interface AccessoryProgressionState {
  exerciseName: string;
  currentWeight: number;
  currentTargetReps: number;
  updatedAt: string;
}

const SESSIONS_STORAGE_KEY = 'hybrid-athlete.tracker-sessions.v1';
const ACCESSORY_PROG_STORAGE_KEY = 'hybrid-athlete.accessory-progression.v1';

function loadSessions(): Record<string, DayWorkoutSession> {
  try {
    const raw = localStorage.getItem(SESSIONS_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, DayWorkoutSession>;
  } catch {
    return {};
  }
}

function loadAccessoryProgressions(): Record<string, AccessoryProgressionState> {
  try {
    const raw = localStorage.getItem(ACCESSORY_PROG_STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as Record<string, AccessoryProgressionState>;
  } catch {
    return {};
  }
}

@Injectable({
  providedIn: 'root',
})
export class WorkoutTrackerService {
  readonly sessions = signal<Record<string, DayWorkoutSession>>(loadSessions());
  readonly accessoryProgressions = signal<Record<string, AccessoryProgressionState>>(
    loadAccessoryProgressions(),
  );

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(SESSIONS_STORAGE_KEY, JSON.stringify(this.sessions()));
      } catch {
        // Ignore storage errors
      }
    });

    effect(() => {
      try {
        localStorage.setItem(
          ACCESSORY_PROG_STORAGE_KEY,
          JSON.stringify(this.accessoryProgressions()),
        );
      } catch {
        // Ignore storage errors
      }
    });
  }

  makeSessionKey(meso: number, week: number, dayNumber: number): string {
    return `m${meso}-w${week}-d${dayNumber}`;
  }

  getExerciseLog(sessionKey: string, entryId: string): LoggedExerciseSession | undefined {
    return this.sessions()[sessionKey]?.exercises[entryId];
  }

  saveExerciseLog(sessionKey: string, exerciseLog: LoggedExerciseSession): void {
    this.sessions.update((all) => {
      const existing = all[sessionKey] ?? {
        sessionKey,
        exercises: {},
        updatedAt: new Date().toISOString(),
      };
      return {
        ...all,
        [sessionKey]: {
          ...existing,
          exercises: {
            ...existing.exercises,
            [exerciseLog.entryId]: exerciseLog,
          },
          updatedAt: new Date().toISOString(),
        },
      };
    });
  }

  clearSession(sessionKey: string): void {
    this.sessions.update((all) => {
      const next = { ...all };
      delete next[sessionKey];
      return next;
    });
  }

  getAccessoryState(exerciseName: string): AccessoryProgressionState | undefined {
    return this.accessoryProgressions()[exerciseName];
  }

  saveAccessoryState(exerciseName: string, currentWeight: number, currentTargetReps: number): void {
    this.accessoryProgressions.update((map) => ({
      ...map,
      [exerciseName]: {
        exerciseName,
        currentWeight,
        currentTargetReps,
        updatedAt: new Date().toISOString(),
      },
    }));
  }

  reloadFromStorage(): void {
    this.sessions.set(loadSessions());
    this.accessoryProgressions.set(loadAccessoryProgressions());
  }
}
