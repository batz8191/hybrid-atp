import { Component, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  EquipmentItem,
  EquipmentLoadType,
} from '../../../core/settings/equipment-settings.models';
import { EquipmentSettingsService } from '../../../core/settings/equipment-settings.service';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';

interface EquipmentFormState {
  editingId: string | null;
  name: string;
  type: EquipmentLoadType;
  baseWeight: number;
  sides: 1 | 2;
}

@Component({
  selector: 'app-settings-equipment',
  standalone: true,
  imports: [FormsModule],
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
  template: `
    <section class="panel">
      <div class="panel__header">
        <div>
          <h2 class="panel__title">Equipment ({{ equipment().length }})</h2>
          <p class="panel__subtitle">
            Define each implement's base weight, load type (plates, cable, fixed), and whether it
            loads on 1 or 2 sides.
          </p>
        </div>
        <div class="header-actions">
          <button type="button" class="btn btn--ghost btn--sm" (click)="resetDefaults()">
            Reset Defaults
          </button>
          <button type="button" class="btn btn--primary btn--sm" (click)="openNew()">
            + Add Equipment
          </button>
        </div>
      </div>

      <div class="eq-grid">
        @for (item of equipment(); track item.id) {
          <article class="eq-card">
            <div class="eq-card__top">
              <div>
                <strong class="eq-name">{{ item.name }}</strong>
                <div class="eq-badges">
                  <span class="pill pill--type">{{ item.type }}</span>
                  <span class="pill">{{ item.sides === 2 ? '2 sides' : '1 side' }}</span>
                  <span class="pill">{{ item.baseWeight }} {{ weightUnit() }}</span>
                </div>
              </div>
              <div class="eq-actions">
                <button type="button" class="btn btn--ghost btn--sm" (click)="openEdit(item)">
                  Edit
                </button>
                <button type="button" class="btn btn--danger btn--sm" (click)="remove(item.id)">
                  ×
                </button>
              </div>
            </div>
          </article>
        }
      </div>
    </section>

    @if (form(); as f) {
      <div class="modal-backdrop" (click)="close()">
        <form
          class="modal-dialog modal-dialog--sm"
          role="dialog"
          aria-modal="true"
          [attr.aria-label]="f.editingId ? 'Edit Equipment' : 'New Equipment'"
          (click)="$event.stopPropagation()"
          (ngSubmit)="save()"
        >
          <div class="editor-box__header">
            <h3>{{ f.editingId ? 'Edit Equipment' : 'New Equipment' }}</h3>
            <button type="button" class="btn btn--ghost btn--sm" (click)="close()">Cancel</button>
          </div>

          <div class="form-grid">
            <label class="field">
              <span class="field__label">Name</span>
              <input
                type="text"
                class="input"
                name="eqName"
                placeholder="e.g., Trap Bar, Safety Squat Bar, Cable"
                required
                [ngModel]="f.name"
                (ngModelChange)="patch('name', $event)"
              />
            </label>

            <label class="field">
              <span class="field__label">Base Weight ({{ weightUnit() }})</span>
              <input
                type="number"
                class="input"
                name="eqWeight"
                min="0"
                step="2.5"
                [ngModel]="f.baseWeight"
                (ngModelChange)="patch('baseWeight', +$event)"
              />
            </label>

            <div class="field">
              <span class="field__label">Load Type</span>
              <div class="seg-row" role="group" aria-label="Load type">
                @for (t of loadTypes; track t) {
                  <button
                    type="button"
                    class="seg-btn"
                    [class.seg-btn--active]="f.type === t"
                    (click)="patch('type', t)"
                  >
                    {{ t }}
                  </button>
                }
              </div>
            </div>

            <div class="field">
              <span class="field__label">Sides</span>
              <div class="seg-row" role="group" aria-label="Number of sides">
                <button
                  type="button"
                  class="seg-btn"
                  [class.seg-btn--active]="f.sides === 1"
                  (click)="patch('sides', 1)"
                >
                  1 Side
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.seg-btn--active]="f.sides === 2"
                  (click)="patch('sides', 2)"
                >
                  2 Sides
                </button>
              </div>
            </div>
          </div>

          <div class="editor-actions">
            <button type="button" class="btn btn--ghost" (click)="close()">Cancel</button>
            <button type="submit" class="btn btn--primary" [disabled]="!f.name.trim()">
              {{ f.editingId ? 'Save Changes' : 'Add Equipment' }}
            </button>
          </div>
        </form>
      </div>
    }
  `,
  styles: [
    `
      .header-actions {
        display: flex;
        gap: 6px;
      }

      .modal-dialog--sm {
        max-width: 540px;
      }

      .editor-box__header {
        display: flex;
        align-items: center;
        justify-content: space-between;

        h3 {
          font-size: 0.9rem;
          font-weight: 700;
        }
      }

      .form-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 10px;

        @media (min-width: 640px) {
          grid-template-columns: repeat(2, minmax(0, 1fr));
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
        text-transform: capitalize;
        cursor: pointer;

        &--active {
          background: var(--accent-primary-soft);
          border-color: var(--accent-primary);
          color: var(--accent-primary);
        }
      }

      .editor-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding-top: 8px;
        border-top: 1px solid var(--border-subtle);
      }

      .eq-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 8px;

        @media (min-width: 640px) {
          grid-template-columns: repeat(2, minmax(0, 1fr));
        }
      }

      .eq-card {
        padding: 11px 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .eq-card__top {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 8px;
      }

      .eq-name {
        font-size: 0.88rem;
        text-transform: capitalize;
      }

      .eq-badges {
        display: flex;
        flex-wrap: wrap;
        gap: 5px;
        margin-top: 5px;
      }

      .pill {
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 0.68rem;
        font-weight: 600;
        background: rgba(148, 163, 184, 0.14);
        color: var(--text-secondary);
        text-transform: capitalize;

        &--type {
          background: var(--accent-primary-soft);
          color: var(--accent-primary);
        }
      }

      .eq-actions {
        display: flex;
        gap: 5px;
      }
    `,
  ],
})
export class SettingsEquipmentComponent {
  private readonly equipmentService = inject(EquipmentSettingsService);
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly equipment = this.equipmentService.equipment;
  protected readonly weightUnit = this.trainingSettings.weightUnit;
  protected readonly loadTypes: readonly EquipmentLoadType[] = ['plates', 'cable', 'fixed'];

  protected readonly form = signal<EquipmentFormState | null>(null);

  protected openNew(): void {
    this.form.set({
      editingId: null,
      name: '',
      type: 'plates',
      baseWeight: 45,
      sides: 2,
    });
  }

  protected openEdit(item: EquipmentItem): void {
    this.form.set({
      editingId: item.id,
      name: item.name,
      type: item.type,
      baseWeight: item.baseWeight,
      sides: item.sides,
    });
  }

  protected close(): void {
    this.form.set(null);
  }

  protected onEscape(): void {
    if (this.form()) {
      this.close();
    }
  }

  protected patch<K extends keyof EquipmentFormState>(key: K, value: EquipmentFormState[K]): void {
    this.form.update((curr) => (curr ? { ...curr, [key]: value } : null));
  }

  protected save(): void {
    const f = this.form();
    if (!f || !f.name.trim()) return;
    const payload = {
      name: f.name.trim(),
      type: f.type,
      baseWeight: Math.max(0, Number(f.baseWeight) || 0),
      sides: f.sides,
    };
    if (f.editingId) {
      this.equipmentService.updateEquipment(f.editingId, payload);
    } else {
      this.equipmentService.addEquipment(payload);
    }
    this.close();
  }

  protected remove(id: string): void {
    if (this.form()?.editingId === id) this.close();
    this.equipmentService.removeEquipment(id);
  }

  protected resetDefaults(): void {
    this.equipmentService.resetDefaults();
    this.close();
  }
}
