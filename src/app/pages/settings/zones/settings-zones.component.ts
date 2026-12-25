import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IntervalDurationsMinutes,
  IntervalRecoveryMinutes,
  StrengthFatigueDecayPercents,
  WORKOUT_CAP_DEFINITIONS,
  WorkoutSlotId,
  ZoneDistributionPercents,
  ZoneIntensityPercents,
} from '../../../core/settings/training-settings.models';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';

@Component({
  selector: 'app-settings-zones',
  standalone: true,
  imports: [FormsModule],
  template: `
    <section class="panel">
      <div class="panel__header">
        <div>
          <h2 class="panel__title">Endurance Zones, Intervals &amp; Workout Caps</h2>
          <p class="panel__subtitle">
            Controls the Weekly Plan's intensity percentages, interval work/recovery durations, zone
            distribution, and per-workout duration caps.
          </p>
        </div>
        <button type="button" class="btn btn--ghost btn--sm" (click)="resetAll()">
          Reset Defaults
        </button>
      </div>

      <div class="groups-grid">
        <div class="group-card">
          <h3>Zone Intensities (% FTP / Threshold)</h3>
          <div class="mini-grid mini-grid--4">
            <label class="field">
              <span class="field__label">Endurance</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneIntensities.endurance"
                (ngModelChange)="updateZoneIntensity('endurance', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">Tempo</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneIntensities.tempo"
                (ngModelChange)="updateZoneIntensity('tempo', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">Threshold</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneIntensities.threshold"
                (ngModelChange)="updateZoneIntensity('threshold', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">VO2 Max</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneIntensities.vo2max"
                (ngModelChange)="updateZoneIntensity('vo2max', +$event)"
              />
            </label>
          </div>
        </div>

        <div class="group-card">
          <h3>Weekly Zone Distribution (% TSS)</h3>
          <div class="mini-grid mini-grid--4">
            <label class="field">
              <span class="field__label">Endurance</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneDistribution.endurance"
                (ngModelChange)="updateZoneDistribution('endurance', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">Tempo</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneDistribution.tempo"
                (ngModelChange)="updateZoneDistribution('tempo', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">Threshold</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneDistribution.threshold"
                (ngModelChange)="updateZoneDistribution('threshold', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">VO2 Max</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().zoneDistribution.vo2max"
                (ngModelChange)="updateZoneDistribution('vo2max', +$event)"
              />
            </label>
          </div>
        </div>

        <div class="group-card">
          <h3>Interval Work Duration (min)</h3>
          <div class="mini-grid mini-grid--3">
            <label class="field">
              <span class="field__label">Tempo</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().intervalDurations.tempo"
                (ngModelChange)="updateIntervalDuration('tempo', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">Threshold</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().intervalDurations.threshold"
                (ngModelChange)="updateIntervalDuration('threshold', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">VO2 Max</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().intervalDurations.vo2max"
                (ngModelChange)="updateIntervalDuration('vo2max', +$event)"
              />
            </label>
          </div>
        </div>

        <div class="group-card">
          <h3>Interval Recovery Duration (min)</h3>
          <div class="mini-grid mini-grid--3">
            <label class="field">
              <span class="field__label">Tempo</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().intervalRecovery.tempo"
                (ngModelChange)="updateIntervalRecovery('tempo', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">Threshold</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().intervalRecovery.threshold"
                (ngModelChange)="updateIntervalRecovery('threshold', +$event)"
              />
            </label>
            <label class="field">
              <span class="field__label">VO2 Max</span>
              <input
                type="number"
                class="input input--sm"
                [ngModel]="settings().intervalRecovery.vo2max"
                (ngModelChange)="updateIntervalRecovery('vo2max', +$event)"
              />
            </label>
          </div>
        </div>
      </div>

      <div class="group-card">
        <div>
          <h3>Strength Set Fatigue Decay (δ% per Set)</h3>
          <p class="group-sub">
            Scales default straight-set percentages on Weeks 1–3 by
            <code>(1 − δ)<sup>sets − 1</sup> × Epley %</code> so the final set lands on target RPE
            (Week 4 AMRAP and backoffs are un-decayed).
          </p>
        </div>
        <div class="decay-table-wrap">
          <table class="decay-table">
            <thead>
              <tr>
                <th>Rep Range</th>
                <th>Delta (δ %)</th>
                <th>3 Sets Multiplier</th>
                <th>4 Sets Multiplier</th>
              </tr>
            </thead>
            <tbody>
              @for (row of fatigueDecayRows; track row.key) {
                <tr>
                  <td><strong>{{ row.label }}</strong></td>
                  <td>
                    <input
                      type="number"
                      class="input input--sm decay-input"
                      min="0"
                      max="15"
                      step="0.25"
                      [ngModel]="settings().strengthFatigueDecay[row.key]"
                      (ngModelChange)="updateFatigueDecay(row.key, +$event)"
                    />
                  </td>
                  <td class="mult-cell">
                    {{ formatMultiplier(settings().strengthFatigueDecay[row.key], 3) }}
                  </td>
                  <td class="mult-cell">
                    {{ formatMultiplier(settings().strengthFatigueDecay[row.key], 4) }}
                  </td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </div>

      <div class="group-card">
        <h3>Maximum Workout Lengths (min)</h3>
        <div class="caps-grid">
          @for (cap of workoutCapDefs; track cap.id) {
            <label class="field">
              <span class="field__label">{{ cap.day }} · {{ cap.label }}</span>
              <input
                type="number"
                class="input input--sm"
                min="15"
                max="360"
                step="5"
                [ngModel]="settings().workoutMaxLengths[cap.id]"
                (ngModelChange)="updateCap(cap.id, +$event)"
              />
            </label>
          }
        </div>
      </div>
    </section>
  `,
  styles: [
    `
      .groups-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 10px;

        @media (min-width: 740px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .group-card {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);

        h3 {
          font-size: 0.82rem;
          font-weight: 700;
          color: var(--text-primary);
        }
      }

      .mini-grid {
        display: grid;
        gap: 8px;

        &--3 {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }

        &--4 {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .caps-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;

        @media (min-width: 680px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .group-sub {
        margin-top: 3px;
        font-size: 0.72rem;
        color: var(--text-secondary);
        line-height: 1.4;

        code {
          padding: 1px 5px;
          border-radius: 4px;
          background: var(--bg-app);
          color: var(--accent-primary);
          font-size: 0.7rem;
        }
      }

      .decay-table-wrap {
        width: 100%;
        overflow-x: auto;
      }

      .decay-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.78rem;
        font-variant-numeric: tabular-nums;

        th,
        td {
          padding: 7px 8px;
          text-align: left;
          border-bottom: 1px solid var(--border-subtle);
        }

        th {
          font-size: 0.68rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted);
        }

        tbody tr:last-child td {
          border-bottom: none;
        }
      }

      .decay-input {
        width: 96px;
      }

      .mult-cell {
        color: var(--text-secondary);
        font-weight: 600;
      }
    `,
  ],
})
export class SettingsZonesComponent {
  private readonly settingsService = inject(TrainingSettingsService);

  protected readonly settings = this.settingsService.settings;
  protected readonly workoutCapDefs = WORKOUT_CAP_DEFINITIONS;
  protected readonly fatigueDecayRows: readonly {
    key: keyof StrengthFatigueDecayPercents;
    label: string;
  }[] = [
    { key: 'reps1To3', label: '1–3 reps' },
    { key: 'reps4To7', label: '4–7 reps' },
    { key: 'reps8Plus', label: '8+ reps' },
  ];

  protected updateFatigueDecay(key: keyof StrengthFatigueDecayPercents, value: number): void {
    if (Number.isFinite(value) && value >= 0 && value <= 15) {
      const clean = Math.round(value * 100) / 100;
      this.settingsService.updateStrengthFatigueDecay({ [key]: clean });
    }
  }

  protected formatMultiplier(deltaPercent: number, sets: number): string {
    const d = Math.max(0, Math.min(20, Number(deltaPercent) || 0)) / 100;
    const mult = Math.pow(1 - d, Math.max(0, sets - 1));
    return `×${mult.toFixed(4)} (${(mult * 100).toFixed(1)}%)`;
  }

  protected updateZoneIntensity(key: keyof ZoneIntensityPercents, value: number): void {
    if (Number.isFinite(value) && value >= 40 && value <= 150) {
      this.settingsService.updateZoneIntensities({ [key]: Math.round(value) });
    }
  }

  protected updateZoneDistribution(key: keyof ZoneDistributionPercents, value: number): void {
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      this.settingsService.updateZoneDistribution({ [key]: Math.round(value) });
    }
  }

  protected updateIntervalDuration(key: keyof IntervalDurationsMinutes, value: number): void {
    if (Number.isFinite(value) && value >= 1 && value <= 60) {
      this.settingsService.updateIntervalDurations({ [key]: Math.round(value) });
    }
  }

  protected updateIntervalRecovery(key: keyof IntervalRecoveryMinutes, value: number): void {
    if (Number.isFinite(value) && value >= 1 && value <= 30) {
      this.settingsService.updateIntervalRecovery({ [key]: Math.round(value) });
    }
  }

  protected updateCap(slotId: WorkoutSlotId, minutes: number): void {
    if (Number.isFinite(minutes)) {
      this.settingsService.setWorkoutMaxLength(slotId, minutes);
    }
  }

  protected resetAll(): void {
    this.settingsService.resetAllSettings();
  }
}
