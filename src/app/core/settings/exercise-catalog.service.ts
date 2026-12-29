import { Injectable, effect, signal } from '@angular/core';
import defaultExercisesData from '../../../data/exercises.json';
import { ExerciseDefinition } from '../strength/strength.models';

const STORAGE_KEY = 'hybrid-athlete.exercises.v1';

export const EXERCISE_TYPES = ['core', 'pull', 'push', 'upper', 'lower'] as const;

export const COMMON_MUSCLES: readonly string[] = [
  'Abductors',
  'Abs',
  'Adductors',
  'Anterior Deltoids',
  'Biceps',
  'Calves',
  'Chest',
  'Core',
  'Deltoids',
  'Forearms',
  'Glutes',
  'Hamstrings',
  'Hip Flexors',
  'Lats',
  'Lower Back',
  'Mid Traps',
  'Obliques',
  'Quads',
  'Rear Deltoids',
  'Rhomboids',
  'Traps',
  'Triceps',
  'Upper Back',
  'Upper Chest',
];

function sortExercises(list: ExerciseDefinition[]): ExerciseDefinition[] {
  return [...list].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
}

function cloneDefaults(): ExerciseDefinition[] {
  const rawList = Array.isArray(defaultExercisesData)
    ? (defaultExercisesData as ExerciseDefinition[])
    : ((defaultExercisesData as { exercises?: ExerciseDefinition[] }).exercises ?? []);
  return sortExercises(
    rawList.map((ex) => ({
      ...ex,
      types: [...ex.types],
      primaryMuscles: [...ex.primaryMuscles],
      secondaryMuscles: [...ex.secondaryMuscles],
    })),
  );
}

function loadExercises(): ExerciseDefinition[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return cloneDefaults();
    const parsed = JSON.parse(raw) as ExerciseDefinition[];
    if (!Array.isArray(parsed) || parsed.length === 0) return cloneDefaults();
    return sortExercises(parsed);
  } catch {
    return cloneDefaults();
  }
}

@Injectable({
  providedIn: 'root',
})
export class ExerciseCatalogService {
  readonly exercises = signal<ExerciseDefinition[]>(loadExercises());

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.exercises()));
      } catch {
        // Ignore storage errors
      }
    });
  }

  getByName(name: string): ExerciseDefinition | undefined {
    return this.exercises().find((e) => e.name.toLowerCase() === name.toLowerCase());
  }

  addExercise(exercise: ExerciseDefinition): boolean {
    const trimmed = exercise.name.trim();
    if (!trimmed) return false;
    if (this.getByName(trimmed)) return false;

    const clean: ExerciseDefinition = {
      name: trimmed,
      equipment: exercise.equipment.trim() || 'barbell',
      types: exercise.types.length > 0 ? [...exercise.types] : ['upper'],
      primaryMuscles: [...exercise.primaryMuscles],
      secondaryMuscles: [...exercise.secondaryMuscles],
    };
    this.exercises.update((list) => sortExercises([...list, clean]));
    return true;
  }

  updateExercise(originalName: string, updated: ExerciseDefinition): void {
    const trimmed = updated.name.trim();
    if (!trimmed) return;
    this.exercises.update((list) =>
      sortExercises(
        list.map((ex) =>
          ex.name === originalName
            ? {
                name: trimmed,
                equipment: updated.equipment.trim() || ex.equipment,
                types: updated.types.length > 0 ? [...updated.types] : ex.types,
                primaryMuscles: [...updated.primaryMuscles],
                secondaryMuscles: [...updated.secondaryMuscles],
              }
            : ex,
        ),
      ),
    );
  }

  removeExercise(name: string): void {
    this.exercises.update((list) => list.filter((ex) => ex.name !== name));
  }

  resetToDefaults(): void {
    this.exercises.set(cloneDefaults());
  }

  reloadFromStorage(): void {
    this.exercises.set(loadExercises());
  }
}
