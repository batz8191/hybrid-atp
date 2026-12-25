import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { EquipmentSettingsService } from '../../../core/settings/equipment-settings.service';
import {
  COMMON_MUSCLES,
  EXERCISE_TYPES,
  ExerciseCatalogService,
} from '../../../core/settings/exercise-catalog.service';
import { ExerciseDefinition } from '../../../core/strength/strength.models';

interface ExerciseEditorState {
  originalName: string | null;
  name: string;
  equipment: string;
  types: string[];
  primaryMuscles: string[];
  secondaryMuscles: string[];
  customPrimaryInput: string;
  customSecondaryInput: string;
}

@Component({
  selector: 'app-settings-exercises',
  standalone: true,
  imports: [FormsModule],
  templateUrl: './settings-exercises.component.html',
  styleUrl: './settings-exercises.component.scss',
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class SettingsExercisesComponent {
  private readonly catalog = inject(ExerciseCatalogService);
  private readonly equipmentService = inject(EquipmentSettingsService);

  protected readonly exercises = this.catalog.exercises;
  protected readonly equipmentNames = this.equipmentService.equipmentNames;
  protected readonly allTypes = EXERCISE_TYPES;
  protected readonly commonMuscles = COMMON_MUSCLES;

  protected readonly searchQuery = signal('');
  protected readonly typeFilter = signal<string>('all');
  protected readonly editor = signal<ExerciseEditorState | null>(null);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly filteredExercises = computed(() => {
    const q = this.searchQuery().trim().toLowerCase();
    const tf = this.typeFilter();
    return this.exercises().filter((ex) => {
      const matchesType = tf === 'all' || ex.types.includes(tf);
      const matchesQuery =
        !q ||
        ex.name.toLowerCase().includes(q) ||
        ex.equipment.toLowerCase().includes(q) ||
        ex.primaryMuscles.some((m) => m.toLowerCase().includes(q)) ||
        ex.secondaryMuscles.some((m) => m.toLowerCase().includes(q));
      return matchesType && matchesQuery;
    });
  });

  protected openNew(): void {
    this.errorMessage.set(null);
    this.editor.set({
      originalName: null,
      name: '',
      equipment: this.equipmentNames()[0] ?? 'barbell',
      types: ['lower', 'pull'],
      primaryMuscles: [],
      secondaryMuscles: [],
      customPrimaryInput: '',
      customSecondaryInput: '',
    });
  }

  protected openEdit(ex: ExerciseDefinition): void {
    this.errorMessage.set(null);
    this.editor.set({
      originalName: ex.name,
      name: ex.name,
      equipment: ex.equipment,
      types: [...ex.types],
      primaryMuscles: [...ex.primaryMuscles],
      secondaryMuscles: [...ex.secondaryMuscles],
      customPrimaryInput: '',
      customSecondaryInput: '',
    });
  }

  protected closeEditor(): void {
    this.editor.set(null);
    this.errorMessage.set(null);
  }

  protected onEscape(): void {
    if (this.editor()) {
      this.closeEditor();
    }
  }

  protected patchEditor<K extends keyof ExerciseEditorState>(
    key: K,
    value: ExerciseEditorState[K],
  ): void {
    this.editor.update((curr) => (curr ? { ...curr, [key]: value } : null));
  }

  protected toggleType(type: string): void {
    this.editor.update((curr) => {
      if (!curr) return null;
      const exists = curr.types.includes(type);
      const next = exists ? curr.types.filter((t) => t !== type) : [...curr.types, type];
      return { ...curr, types: next };
    });
  }

  protected toggleMuscle(bucket: 'primaryMuscles' | 'secondaryMuscles', muscle: string): void {
    this.editor.update((curr) => {
      if (!curr) return null;
      const list = curr[bucket];
      const exists = list.includes(muscle);
      const next = exists ? list.filter((m) => m !== muscle) : [...list, muscle];
      return { ...curr, [bucket]: next };
    });
  }

  protected addCustomMuscle(bucket: 'primaryMuscles' | 'secondaryMuscles'): void {
    this.editor.update((curr) => {
      if (!curr) return null;
      const inputKey =
        bucket === 'primaryMuscles' ? 'customPrimaryInput' : 'customSecondaryInput';
      const raw = curr[inputKey].trim();
      if (!raw) return curr;
      const additions = raw
        .split(',')
        .map((s) => s.trim())
        .filter((s) => s.length > 0 && !curr[bucket].includes(s));
      return {
        ...curr,
        [bucket]: [...curr[bucket], ...additions],
        [inputKey]: '',
      };
    });
  }

  protected save(): void {
    const ed = this.editor();
    if (!ed) return;
    const trimmed = ed.name.trim();
    if (!trimmed) {
      this.errorMessage.set('Exercise name is required.');
      return;
    }
    if (ed.types.length === 0) {
      this.errorMessage.set('Select at least one type.');
      return;
    }

    const payload: ExerciseDefinition = {
      name: trimmed,
      equipment: ed.equipment,
      types: ed.types,
      primaryMuscles: ed.primaryMuscles,
      secondaryMuscles: ed.secondaryMuscles,
    };

    if (ed.originalName) {
      this.catalog.updateExercise(ed.originalName, payload);
      this.closeEditor();
    } else {
      const added = this.catalog.addExercise(payload);
      if (!added) {
        this.errorMessage.set(`An exercise named "${trimmed}" already exists.`);
        return;
      }
      this.closeEditor();
    }
  }

  protected remove(name: string): void {
    if (this.editor()?.originalName === name) {
      this.closeEditor();
    }
    this.catalog.removeExercise(name);
  }

  protected resetDefaults(): void {
    this.catalog.resetToDefaults();
    this.closeEditor();
  }
}
