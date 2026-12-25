export type EquipmentLoadType = 'plates' | 'cable' | 'fixed';

export interface EquipmentItem {
  id: string;
  name: string;
  type: EquipmentLoadType;
  /** Unloaded base weight of the bar/implement (e.g. 45 lb barbell, 85 lb log, 0 for cable/fixed) */
  baseWeight: number;
  /** 1 = single-sided / single implement, 2 = two-sided (e.g. barbell with plates on both sides) */
  sides: 1 | 2;
}

export interface PlateInventoryItem {
  id: string;
  weight: number;
  /** Total number of plates of this denomination available */
  count: number;
}

export interface CableStackConfig {
  /** Number of independent weight stacks: 1 or 2 */
  stacks: 1 | 2;
  minWeight: number;
  maxWeight: number;
  increment: number;
}

export interface FixedWeightCollection {
  id: string;
  name: string;
  weights: number[];
}

export interface WeightTypesConfig {
  plates: PlateInventoryItem[];
  cable: CableStackConfig;
  fixedCollections: FixedWeightCollection[];
}

export interface EquipmentSettingsState {
  equipment: EquipmentItem[];
  weightTypes: WeightTypesConfig;
}

export function createDefaultEquipment(): EquipmentItem[] {
  return [
    { id: 'eq-barbell', name: 'barbell', type: 'plates', baseWeight: 45, sides: 2 },
    { id: 'eq-log', name: 'log', type: 'plates', baseWeight: 85, sides: 2 },
    { id: 'eq-handles', name: 'handles', type: 'plates', baseWeight: 25, sides: 2 },
    { id: 'eq-cable', name: 'cable', type: 'cable', baseWeight: 0, sides: 1 },
    { id: 'eq-dumbbell', name: 'dumbbell', type: 'fixed', baseWeight: 0, sides: 2 },
    { id: 'eq-kettlebell', name: 'kettlebell', type: 'fixed', baseWeight: 0, sides: 1 },
    { id: 'eq-sandbag', name: 'sandbag', type: 'fixed', baseWeight: 0, sides: 1 },
    { id: 'eq-bodyweight', name: 'bodyweight', type: 'fixed', baseWeight: 0, sides: 1 },
  ];
}

export function createDefaultWeightTypes(): WeightTypesConfig {
  return {
    plates: [
      { id: 'pl-45', weight: 45, count: 6 },
      { id: 'pl-35', weight: 35, count: 2 },
      { id: 'pl-25', weight: 25, count: 2 },
      { id: 'pl-10', weight: 10, count: 4 },
      { id: 'pl-5', weight: 5, count: 4 },
      { id: 'pl-2.5', weight: 2.5, count: 4 },
    ],
    cable: {
      stacks: 1,
      minWeight: 10,
      maxWeight: 200,
      increment: 10,
    },
    fixedCollections: [
      {
        id: 'fx-dumbbells',
        name: 'Dumbbells',
        weights: [5, 10, 15, 20, 25, 30, 35, 40, 45, 50, 55, 60, 65, 70, 75, 80],
      },
      {
        id: 'fx-kettlebells',
        name: 'Kettlebells',
        weights: [18, 26, 35, 44, 53, 62, 70],
      },
      {
        id: 'fx-sandbags',
        name: 'Sandbags',
        weights: [100, 150, 200],
      },
    ],
  };
}

export function parseWeightList(raw: string): number[] {
  const unique = new Set<number>();
  for (const token of raw.split(/[,\s]+/)) {
    const val = Number(token.trim());
    if (Number.isFinite(val) && val > 0) {
      unique.add(Math.round(val * 100) / 100);
    }
  }
  return Array.from(unique).sort((a, b) => a - b);
}
