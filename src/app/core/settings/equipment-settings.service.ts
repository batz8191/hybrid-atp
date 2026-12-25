import { Injectable, computed, effect, signal } from '@angular/core';
import {
  CableStackConfig,
  EquipmentItem,
  EquipmentSettingsState,
  FixedWeightCollection,
  PlateInventoryItem,
  createDefaultEquipment,
  createDefaultWeightTypes,
} from './equipment-settings.models';

const STORAGE_KEY = 'hybrid-athlete.equipment-settings.v1';

function makeId(prefix: string): string {
  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

function loadState(): EquipmentSettingsState {
  const defaults: EquipmentSettingsState = {
    equipment: createDefaultEquipment(),
    weightTypes: createDefaultWeightTypes(),
  };
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaults;
    const parsed = JSON.parse(raw) as Partial<EquipmentSettingsState>;
    return {
      equipment: Array.isArray(parsed.equipment) ? parsed.equipment : defaults.equipment,
      weightTypes: parsed.weightTypes
        ? {
            plates: Array.isArray(parsed.weightTypes.plates)
              ? parsed.weightTypes.plates
              : defaults.weightTypes.plates,
            cable: parsed.weightTypes.cable ?? defaults.weightTypes.cable,
            fixedCollections: Array.isArray(parsed.weightTypes.fixedCollections)
              ? parsed.weightTypes.fixedCollections
              : defaults.weightTypes.fixedCollections,
          }
        : defaults.weightTypes,
    };
  } catch {
    return defaults;
  }
}

@Injectable({
  providedIn: 'root',
})
export class EquipmentSettingsService {
  readonly state = signal<EquipmentSettingsState>(loadState());

  readonly equipment = computed(() => this.state().equipment);
  readonly weightTypes = computed(() => this.state().weightTypes);
  readonly equipmentNames = computed(() => this.equipment().map((e) => e.name));

  constructor() {
    effect(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(this.state()));
      } catch {
        // Ignore storage errors
      }
    });
  }

  // --- Equipment CRUD ---
  addEquipment(item: Omit<EquipmentItem, 'id'>): void {
    const name = item.name.trim();
    if (!name) return;
    this.state.update((s) => ({
      ...s,
      equipment: [
        ...s.equipment,
        {
          ...item,
          id: makeId('eq'),
          name,
          baseWeight: Math.max(0, Number(item.baseWeight) || 0),
        },
      ],
    }));
  }

  updateEquipment(id: string, patch: Partial<Omit<EquipmentItem, 'id'>>): void {
    this.state.update((s) => ({
      ...s,
      equipment: s.equipment.map((eq) => (eq.id === id ? { ...eq, ...patch } : eq)),
    }));
  }

  removeEquipment(id: string): void {
    this.state.update((s) => ({
      ...s,
      equipment: s.equipment.filter((eq) => eq.id !== id),
    }));
  }

  // --- Plates Inventory ---
  addPlate(weight: number, count: number): void {
    if (!Number.isFinite(weight) || weight <= 0) return;
    const cleanWeight = Math.round(weight * 100) / 100;
    const cleanCount = Math.max(0, Math.round(count));
    this.state.update((s) => {
      const existing = s.weightTypes.plates.find((p) => p.weight === cleanWeight);
      const nextPlates: PlateInventoryItem[] = existing
        ? s.weightTypes.plates.map((p) =>
            p.weight === cleanWeight ? { ...p, count: cleanCount } : p,
          )
        : [...s.weightTypes.plates, { id: makeId('pl'), weight: cleanWeight, count: cleanCount }];

      nextPlates.sort((a, b) => b.weight - a.weight);
      return { ...s, weightTypes: { ...s.weightTypes, plates: nextPlates } };
    });
  }

  updatePlateCount(id: string, count: number): void {
    if (!Number.isFinite(count)) return;
    this.state.update((s) => ({
      ...s,
      weightTypes: {
        ...s.weightTypes,
        plates: s.weightTypes.plates.map((p) =>
          p.id === id ? { ...p, count: Math.max(0, Math.round(count)) } : p,
        ),
      },
    }));
  }

  removePlate(id: string): void {
    this.state.update((s) => ({
      ...s,
      weightTypes: {
        ...s.weightTypes,
        plates: s.weightTypes.plates.filter((p) => p.id !== id),
      },
    }));
  }

  // --- Cable Stack ---
  updateCableConfig(patch: Partial<CableStackConfig>): void {
    this.state.update((s) => ({
      ...s,
      weightTypes: {
        ...s.weightTypes,
        cable: { ...s.weightTypes.cable, ...patch },
      },
    }));
  }

  // --- Fixed Weight Collections ---
  addFixedCollection(name: string, weights: number[]): void {
    const trimmed = name.trim();
    if (!trimmed) return;
    const next: FixedWeightCollection = {
      id: makeId('fx'),
      name: trimmed,
      weights: [...weights].sort((a, b) => a - b),
    };
    this.state.update((s) => ({
      ...s,
      weightTypes: {
        ...s.weightTypes,
        fixedCollections: [...s.weightTypes.fixedCollections, next],
      },
    }));
  }

  updateFixedCollection(id: string, patch: Partial<Omit<FixedWeightCollection, 'id'>>): void {
    this.state.update((s) => ({
      ...s,
      weightTypes: {
        ...s.weightTypes,
        fixedCollections: s.weightTypes.fixedCollections.map((c) =>
          c.id === id ? { ...c, ...patch } : c,
        ),
      },
    }));
  }

  removeFixedCollection(id: string): void {
    this.state.update((s) => ({
      ...s,
      weightTypes: {
        ...s.weightTypes,
        fixedCollections: s.weightTypes.fixedCollections.filter((c) => c.id !== id),
      },
    }));
  }

  resetDefaults(): void {
    this.state.set({
      equipment: createDefaultEquipment(),
      weightTypes: createDefaultWeightTypes(),
    });
  }

  reloadFromStorage(): void {
    this.state.set(loadState());
  }
}
