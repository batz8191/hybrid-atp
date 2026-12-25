import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  IntervalDurationsMinutes,
  IntervalRecoveryMinutes,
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
    `,
  ],
})
export class SettingsZonesComponent {
  private readonly settingsService = inject(TrainingSettingsService);

  protected readonly settings = this.settingsService.settings;
  protected readonly workoutCapDefs = WORKOUT_CAP_DEFINITIONS;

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
