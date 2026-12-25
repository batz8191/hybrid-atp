import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { parseWeightList } from '../../../core/settings/equipment-settings.models';
import { EquipmentSettingsService } from '../../../core/settings/equipment-settings.service';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';

@Component({
  selector: 'app-settings-types',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="types-page">
      <!-- 1. Plates Inventory -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Plates Inventory ({{ weightUnit() }})</h2>
            <p class="panel__subtitle">
              Specify how many total plates of each weight you own (e.g., 6×45, 2×25, 4×10). Total
              plate weight: <strong>{{ totalPlateWeight() }} {{ weightUnit() }}</strong>.
            </p>
          </div>
        </div>

        <div class="plates-grid">
          @for (pl of weightTypes().plates; track pl.id) {
            <div class="plate-card">
              <div class="plate-card__top">
                <strong>{{ pl.weight }} {{ weightUnit() }}</strong>
                <button
                  type="button"
                  class="icon-x"
                  title="Remove plate size"
                  (click)="removePlate(pl.id)"
                >
                  ×
                </button>
              </div>
              <label class="plate-card__qty">
                <span>Count</span>
                <input
                  type="number"
                  class="input input--sm"
                  min="0"
                  max="40"
                  [ngModel]="pl.count"
                  (ngModelChange)="updatePlateCount(pl.id, +$event)"
                />
              </label>
            </div>
          }
        </div>

        <div class="add-row">
          <input
            type="number"
            class="input input--sm add-input"
            min="0.25"
            step="0.25"
            placeholder="Plate weight (e.g. 1.25)"
            [ngModel]="newPlateWeight()"
            (ngModelChange)="newPlateWeight.set(+$event)"
          />
          <input
            type="number"
            class="input input--sm add-qty"
            min="1"
            max="40"
            placeholder="Qty"
            [ngModel]="newPlateCount()"
            (ngModelChange)="newPlateCount.set(+$event)"
          />
          <button type="button" class="btn btn--primary btn--sm" (click)="addPlate()">
            + Add Plate
          </button>
        </div>
      </section>

      <!-- 2. Cable Stacks -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Cable Machine</h2>
            <p class="panel__subtitle">
              Specify whether your cable setup uses one stack or two, plus stack range and pin
              increment.
            </p>
          </div>
        </div>

        <div class="cable-grid">
          <div class="field">
            <span class="field__label">Weight Stacks</span>
            <div class="seg-row" role="group" aria-label="Cable stacks">
              <button
                type="button"
                class="seg-btn"
                [class.seg-btn--active]="weightTypes().cable.stacks === 1"
                (click)="updateCable('stacks', 1)"
              >
                1 Stack
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.seg-btn--active]="weightTypes().cable.stacks === 2"
                (click)="updateCable('stacks', 2)"
              >
                2 Stacks
              </button>
            </div>
          </div>

          <label class="field">
            <span class="field__label">Min Weight ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="0"
              step="2.5"
              [ngModel]="weightTypes().cable.minWeight"
              (ngModelChange)="updateCable('minWeight', +$event)"
            />
          </label>

          <label class="field">
            <span class="field__label">Max Weight / Stack ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="10"
              step="5"
              [ngModel]="weightTypes().cable.maxWeight"
              (ngModelChange)="updateCable('maxWeight', +$event)"
            />
          </label>

          <label class="field">
            <span class="field__label">Pin Increment ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="1"
              step="2.5"
              [ngModel]="weightTypes().cable.increment"
              (ngModelChange)="updateCable('increment', +$event)"
            />
          </label>
        </div>
      </section>

      <!-- 3. Fixed Weight Lists -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Fixed Weight Lists ({{ weightUnit() }})</h2>
            <p class="panel__subtitle">
              Comma-separated list of available fixed weights (e.g., 5, 10, 15, 20, …).
            </p>
          </div>
        </div>

        <div class="fixed-list">
          @for (col of weightTypes().fixedCollections; track col.id) {
            <article class="fixed-card">
              <div class="fixed-card__header">
                <strong>{{ col.name }}</strong>
                <button
                  type="button"
                  class="btn btn--danger btn--sm"
                  (click)="removeFixed(col.id)"
                >
                  Remove
                </button>
              </div>
              <input
                type="text"
                class="input input--sm"
                [ngModel]="col.weights.join(', ')"
                (change)="updateFixedWeights(col.id, $any($event.target).value)"
              />
              <div class="weight-chips">
                @for (w of col.weights; track w) {
                  <span class="w-chip">{{ w }}</span>
                }
              </div>
            </article>
          }
        </div>

        <div class="add-row">
          <input
            type="text"
            class="input input--sm add-name"
            placeholder="Collection name (e.g. Medicine Balls)"
            [ngModel]="newFixedName()"
            (ngModelChange)="newFixedName.set($event)"
          />
          <input
            type="text"
            class="input input--sm add-weights"
            placeholder="Weights: 10, 15, 20, 30"
            [ngModel]="newFixedWeights()"
            (ngModelChange)="newFixedWeights.set($event)"
          />
          <button
            type="button"
            class="btn btn--primary btn--sm"
            [disabled]="!newFixedName().trim()"
            (click)="addFixed()"
          >
            + Add List
          </button>
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .types-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .plates-grid {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(120px, 1fr));
        gap: 8px;
      }

      .plate-card {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding: 9px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .plate-card__top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 0.84rem;
      }

      .plate-card__qty {
        display: flex;
        flex-direction: column;
        gap: 3px;

        span {
          font-size: 0.66rem;
          color: var(--text-secondary);
        }
      }

      .icon-x {
        background: none;
        border: none;
        color: var(--text-muted);
        font-size: 1rem;
        cursor: pointer;

        &:hover {
          color: #fb7185;
        }
      }

      .add-row {
        display: flex;
        gap: 8px;
        flex-wrap: wrap;
        align-items: center;
      }

      .add-input {
        width: 170px;
      }

      .add-qty {
        width: 80px;
      }

      .add-name {
        flex: 1 1 180px;
      }

      .add-weights {
        flex: 2 1 240px;
      }

      .cable-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;

        @media (min-width: 680px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .seg-row {
        display: flex;
        gap: 6px;
      }

      .seg-btn {
        flex: 1 1 0;
        min-height: 2.4rem;
        padding: 0.35rem 0.5rem;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-strong);
        background: var(--bg-app);
        color: var(--text-secondary);
        font-size: 0.78rem;
        font-weight: 700;
        cursor: pointer;

        &--active {
          background: var(--accent-primary-soft);
          border-color: var(--accent-primary);
          color: var(--accent-primary);
        }
      }

      .fixed-list {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }

      .fixed-card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .fixed-card__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        font-size: 0.88rem;
      }

      .weight-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 4px;
      }

      .w-chip {
        padding: 2px 7px;
        border-radius: 5px;
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
        font-size: 0.7rem;
        font-weight: 600;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }
    `,
  ],
})
export class SettingsTypesComponent {
  private readonly equipmentService = inject(EquipmentSettingsService);
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly weightTypes = this.equipmentService.weightTypes;
  protected readonly weightUnit = this.trainingSettings.weightUnit;

  protected readonly newPlateWeight = signal<number>(1.25);
  protected readonly newPlateCount = signal<number>(2);
  protected readonly newFixedName = signal('');
  protected readonly newFixedWeights = signal('');

  protected readonly totalPlateWeight = computed(() =>
    this.weightTypes().plates.reduce((sum, p) => sum + p.weight * p.count, 0),
  );

  protected updatePlateCount(id: string, count: number): void {
    this.equipmentService.updatePlateCount(id, count);
  }

  protected addPlate(): void {
    this.equipmentService.addPlate(this.newPlateWeight(), this.newPlateCount());
  }

  protected removePlate(id: string): void {
    this.equipmentService.removePlate(id);
  }

  protected updateCable(field: 'stacks' | 'minWeight' | 'maxWeight' | 'increment', val: number): void {
    if (!Number.isFinite(val)) return;
    if (field === 'stacks') {
      this.equipmentService.updateCableConfig({ stacks: val === 2 ? 2 : 1 });
    } else {
      this.equipmentService.updateCableConfig({ [field]: Math.max(0, val) });
    }
  }

  protected updateFixedWeights(id: string, raw: string): void {
    const parsed = parseWeightList(raw);
    if (parsed.length > 0) {
      this.equipmentService.updateFixedCollection(id, { weights: parsed });
    }
  }

  protected addFixed(): void {
    const name = this.newFixedName().trim();
    if (!name) return;
    const weights = parseWeightList(this.newFixedWeights());
    this.equipmentService.addFixedCollection(name, weights.length > 0 ? weights : [10, 15, 20]);
    this.newFixedName.set('');
    this.newFixedWeights.set('');
  }

  protected removeFixed(id: string): void {
    this.equipmentService.removeFixedCollection(id);
  }
}
