import { Component, computed, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import {
  buildFullSixZones,
  buildWorkoutTargetZones,
} from '../../../core/tools/tools-calculators';

@Component({
  selector: 'app-zones-reference',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="zones-page">
      <!-- Benchmark Inputs (live-synced with Settings -> Training Maxes) -->
      <section class="panel panel--compact">
        <div class="bench-inputs">
          <label class="field">
            <span class="field__label">Threshold HR / LTHR (bpm)</span>
            <input
              type="number"
              class="input input--sm"
              min="100"
              max="220"
              [ngModel]="enduranceMaxes().thresholdHrBpm"
              (ngModelChange)="updateLthr(+$event)"
            />
          </label>

          <label class="field">
            <span class="field__label">Cycling FTP (W)</span>
            <input
              type="number"
              class="input input--sm"
              min="50"
              max="600"
              [ngModel]="enduranceMaxes().ftpWatts"
              (ngModelChange)="updateFtp(+$event)"
            />
          </label>

          <div class="field">
            <span class="field__label">Run Threshold Pace (/{{ distanceUnit() }})</span>
            <div class="pace-row">
              <input
                type="number"
                class="input input--sm"
                min="3"
                max="20"
                [ngModel]="paceMin()"
                (ngModelChange)="updatePace(+$event, paceSec())"
              />
              <span>:</span>
              <input
                type="number"
                class="input input--sm"
                min="0"
                max="59"
                [ngModel]="paceSec()"
                (ngModelChange)="updatePace(paceMin(), +$event)"
              />
            </div>
          </div>
        </div>
      </section>

      <!-- 1. Weekly Plan Workout Targets -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Weekly Plan Workout Targets</h2>
            <p class="panel__subtitle">
              Exact targets for your configured Endurance, Tempo, Threshold, and VO2 Max workouts.
            </p>
          </div>
        </div>

        <div class="table-wrap">
          <table class="zones-table">
            <thead>
              <tr>
                <th>Workout Type</th>
                <th>Bike Power</th>
                <th>Run Pace (/{{ distanceUnit() }})</th>
                <th>Heart Rate</th>
                <th>Focus</th>
              </tr>
            </thead>
            <tbody>
              @for (z of workoutTargets(); track z.name) {
                <tr>
                  <td>
                    <span class="z-badge">{{ z.zone }}</span>
                    <strong>{{ z.name }}</strong>
                  </td>
                  <td class="val-power">{{ z.powerRange }}</td>
                  <td class="val-pace">{{ z.paceRange }}</td>
                  <td class="val-hr">{{ z.hrRange }}</td>
                  <td class="desc">{{ z.description }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>

      <!-- 2. Full 6-Zone Training Table -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Full 6-Zone Reference Chart</h2>
            <p class="panel__subtitle">
              Coggan power zones, threshold-based running pace zones, and Friel LTHR heart-rate
              zones.
            </p>
          </div>
        </div>

        <div class="table-wrap">
          <table class="zones-table">
            <thead>
              <tr>
                <th>Zone</th>
                <th>Bike Power</th>
                <th>Run Pace (/{{ distanceUnit() }})</th>
                <th>Heart Rate</th>
                <th>Description</th>
              </tr>
            </thead>
            <tbody>
              @for (z of fullZones(); track z.zone) {
                <tr>
                  <td>
                    <span class="z-badge z-badge--muted">{{ z.zone }}</span>
                    <strong>{{ z.name }}</strong>
                  </td>
                  <td class="val-power">{{ z.powerRange }}</td>
                  <td class="val-pace">{{ z.paceRange }}</td>
                  <td class="val-hr">{{ z.hrRange }}</td>
                  <td class="desc">{{ z.description }}</td>
                </tr>
              }
            </tbody>
          </table>
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .zones-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .bench-inputs {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 10px;

        @media (max-width: 560px) {
          grid-template-columns: 1fr;
        }
      }

      .pace-row {
        display: flex;
        align-items: center;
        gap: 6px;

        span {
          font-weight: 700;
          color: var(--text-muted);
        }
      }

      .table-wrap {
        width: 100%;
        overflow-x: auto;
        border-radius: var(--radius-md);
        border: 1px solid var(--border-subtle);
      }

      .zones-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.8rem;
        font-variant-numeric: tabular-nums;

        th,
        td {
          padding: 9px 10px;
          text-align: left;
          border-bottom: 1px solid var(--border-subtle);
          white-space: nowrap;
        }

        thead th {
          background: var(--bg-surface-elevated);
          color: var(--text-secondary);
          font-size: 0.68rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
        }

        tbody tr:last-child td {
          border-bottom: none;
        }
      }

      .z-badge {
        display: inline-block;
        margin-right: 6px;
        padding: 1px 6px;
        border-radius: 5px;
        background: var(--accent-primary-soft);
        color: var(--accent-primary);
        font-size: 0.68rem;
        font-weight: 700;

        &--muted {
          background: rgba(148, 163, 184, 0.14);
          color: var(--text-secondary);
        }
      }

      .val-power {
        color: var(--accent-primary);
        font-weight: 600;
      }

      .val-pace {
        color: var(--accent-endurance);
        font-weight: 600;
      }

      .val-hr {
        color: #fb7185;
        font-weight: 600;
      }

      .desc {
        white-space: normal !important;
        color: var(--text-secondary);
        font-size: 0.74rem;
      }
    `,
  ],
})
export class ZonesReferenceComponent {
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly distanceUnit = this.trainingSettings.distanceUnit;
  protected readonly enduranceMaxes = this.trainingSettings.enduranceMaxes;
  protected readonly zoneIntensities = this.trainingSettings.zoneIntensities;

  protected readonly paceMin = computed(() =>
    Math.floor(this.enduranceMaxes().thresholdPaceSeconds / 60),
  );
  protected readonly paceSec = computed(() =>
    Math.round(this.enduranceMaxes().thresholdPaceSeconds % 60),
  );

  protected readonly workoutTargets = computed(() =>
    buildWorkoutTargetZones(
      this.enduranceMaxes().ftpWatts,
      this.enduranceMaxes().thresholdPaceSeconds,
      this.enduranceMaxes().thresholdHrBpm,
      this.zoneIntensities(),
    ),
  );

  protected readonly fullZones = computed(() =>
    buildFullSixZones(
      this.enduranceMaxes().ftpWatts,
      this.enduranceMaxes().thresholdPaceSeconds,
      this.enduranceMaxes().thresholdHrBpm,
    ),
  );

  protected updateLthr(bpm: number): void {
    if (Number.isFinite(bpm) && bpm >= 100 && bpm <= 220) {
      this.trainingSettings.updateEnduranceMaxes({ thresholdHrBpm: Math.round(bpm) });
    }
  }

  protected updateFtp(watts: number): void {
    if (Number.isFinite(watts) && watts >= 50 && watts <= 600) {
      this.trainingSettings.updateEnduranceMaxes({ ftpWatts: Math.round(watts) });
    }
  }

  protected updatePace(mins: number, secs: number): void {
    const m = Math.min(20, Math.max(3, Math.round(Number(mins) || 0)));
    const s = Math.min(59, Math.max(0, Math.round(Number(secs) || 0)));
    this.trainingSettings.updateEnduranceMaxes({ thresholdPaceSeconds: m * 60 + s });
  }
}
