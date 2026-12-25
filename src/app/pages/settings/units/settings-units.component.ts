import { Component, inject } from '@angular/core';
import {
  DistanceUnit,
  UI_SCALE_OPTIONS,
  UiScale,
  WeightUnit,
} from '../../../core/settings/training-settings.models';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';

@Component({
  selector: 'app-settings-units',
  standalone: true,
  template: `
    <div class="units-page">
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Measurement Units</h2>
            <p class="panel__subtitle">
              Choose preferred weight and distance units across strength, equipment, and endurance
              views.
            </p>
          </div>
        </div>

        <div class="unit-groups">
          <div class="unit-card">
            <h3>Weight Unit</h3>
            <p>
              Used for 1RMs, working weights, equipment base weights, plates, and fixed weights.
            </p>
            <div class="toggle-pair" role="group" aria-label="Weight unit">
              <button
                type="button"
                class="unit-btn"
                [class.unit-btn--active]="weightUnit() === 'lb'"
                (click)="setWeightUnit('lb')"
              >
                <strong>lb</strong>
                <span>Pounds (Imperial)</span>
              </button>
              <button
                type="button"
                class="unit-btn"
                [class.unit-btn--active]="weightUnit() === 'kg'"
                (click)="setWeightUnit('kg')"
              >
                <strong>kg</strong>
                <span>Kilograms (Metric)</span>
              </button>
            </div>
          </div>

          <div class="unit-card">
            <h3>Distance &amp; Pace Unit</h3>
            <p>Used for running threshold pace and endurance splits.</p>
            <div class="toggle-pair" role="group" aria-label="Distance unit">
              <button
                type="button"
                class="unit-btn"
                [class.unit-btn--active]="distanceUnit() === 'mi'"
                (click)="setDistanceUnit('mi')"
              >
                <strong>mi</strong>
                <span>Miles (min/mi)</span>
              </button>
              <button
                type="button"
                class="unit-btn"
                [class.unit-btn--active]="distanceUnit() === 'km'"
                (click)="setDistanceUnit('km')"
              >
                <strong>km</strong>
                <span>Kilometers (min/km)</span>
              </button>
            </div>
          </div>
        </div>
      </section>

      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Display Scale</h2>
            <p class="panel__subtitle">
              Adjust text and control size for this device. Saved locally per device and not
              overwritten by Cloud Sync.
            </p>
          </div>
        </div>

        <div class="unit-card">
          <h3>UI Scaling</h3>
          <p>
            Auto adapts automatically for phones and high-DPI touch tablets, or pick an explicit
            scale override for this browser.
          </p>
          <div class="scale-grid" role="group" aria-label="Display scale">
            @for (opt of uiScaleOptions; track opt.value) {
              <button
                type="button"
                class="unit-btn"
                [class.unit-btn--active]="uiScale() === opt.value"
                (click)="setUiScale(opt.value)"
              >
                <strong>{{ opt.label }}</strong>
                <span>{{ opt.description }}</span>
              </button>
            }
          </div>
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .units-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .unit-groups {
        display: grid;
        grid-template-columns: 1fr;
        gap: 12px;

        @media (min-width: 640px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .unit-card {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);

        h3 {
          font-size: 0.92rem;
          font-weight: 700;
        }

        p {
          font-size: 0.76rem;
          color: var(--text-secondary);
          line-height: 1.4;
        }
      }

      .toggle-pair {
        display: grid;
        grid-template-columns: 1fr 1fr;
        gap: 8px;
      }

      .scale-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;

        @media (min-width: 520px) {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }

        @media (min-width: 860px) {
          grid-template-columns: repeat(6, minmax(0, 1fr));
        }
      }

      .unit-btn {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        padding: 0.7rem 0.75rem;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-strong);
        background: var(--bg-app);
        color: var(--text-secondary);
        cursor: pointer;
        text-align: left;

        strong {
          font-size: 1rem;
          color: var(--text-primary);
        }

        span {
          font-size: 0.7rem;
        }

        &--active {
          background: var(--accent-primary-soft);
          border-color: var(--accent-primary);
          color: var(--accent-primary);

          strong {
            color: var(--accent-primary);
          }
        }
      }
    `,
  ],
})
export class SettingsUnitsComponent {
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly weightUnit = this.trainingSettings.weightUnit;
  protected readonly distanceUnit = this.trainingSettings.distanceUnit;
  protected readonly uiScale = this.trainingSettings.uiScale;
  protected readonly uiScaleOptions = UI_SCALE_OPTIONS;

  protected setWeightUnit(unit: WeightUnit): void {
    this.trainingSettings.setWeightUnit(unit);
  }

  protected setDistanceUnit(unit: DistanceUnit): void {
    this.trainingSettings.setDistanceUnit(unit);
  }

  protected setUiScale(scale: UiScale): void {
    this.trainingSettings.setUiScale(scale);
  }
}
