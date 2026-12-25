import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ExerciseCatalogService } from '../../../core/settings/exercise-catalog.service';
import {
  AthleteSex,
  formatPaceSeconds,
} from '../../../core/settings/training-settings.models';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import { StrengthStateService } from '../../../core/strength/strength-state.service';
import { classifyFtpWPerKg, classifyVdot } from '../../../core/tools/tools-calculators';

@Component({
  selector: 'app-settings-training-maxes',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="tm-page">
      <!-- Athlete Profile (Sex, Bodyweight, Resting HR, LTHR) -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Athlete Profile &amp; Heart Rate</h2>
            <p class="panel__subtitle">
              Sex and bodyweight power DOTS / Wilks calculations; LTHR &amp; Resting HR drive heart
              rate zones and threshold estimates.
            </p>
          </div>
        </div>

        <div class="profile-grid">
          <div class="field">
            <span class="field__label">Sex</span>
            <div class="seg-row" role="group" aria-label="Athlete sex">
              <button
                type="button"
                class="seg-btn"
                [class.seg-btn--active]="athleteProfile().sex === 'male'"
                (click)="updateSex('male')"
              >
                Male
              </button>
              <button
                type="button"
                class="seg-btn"
                [class.seg-btn--active]="athleteProfile().sex === 'female'"
                (click)="updateSex('female')"
              >
                Female
              </button>
            </div>
          </div>

          <label class="field">
            <span class="field__label">Bodyweight ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="40"
              max="500"
              step="0.5"
              [ngModel]="athleteProfile().bodyweight"
              (ngModelChange)="updateBodyweight(+$event)"
            />
          </label>

          <label class="field">
            <span class="field__label">Threshold HR / LTHR (bpm)</span>
            <input
              type="number"
              class="input"
              min="100"
              max="220"
              step="1"
              [ngModel]="enduranceMaxes().thresholdHrBpm"
              (ngModelChange)="updateThresholdHr(+$event)"
            />
          </label>

          <label class="field">
            <span class="field__label">Resting HR (bpm)</span>
            <input
              type="number"
              class="input"
              min="30"
              max="110"
              step="1"
              [ngModel]="athleteProfile().restingHrBpm"
              (ngModelChange)="updateRestingHr(+$event)"
            />
          </label>
        </div>
      </section>

      <!-- Endurance Benchmarks: FTP & Threshold Pace -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Endurance Thresholds</h2>
            <p class="panel__subtitle">
              Cycling FTP and running threshold pace used to calculate zone targets.
            </p>
          </div>
        </div>

        <div class="endurance-grid">
          <div class="bench-card">
            <label class="field">
              <span class="field__label">Cycling FTP (Watts)</span>
              <input
                type="number"
                class="input"
                min="50"
                max="600"
                step="1"
                [ngModel]="enduranceMaxes().ftpWatts"
                (ngModelChange)="updateFtp(+$event)"
              />
            </label>

            @let ftpStat = ftpRating();
            <div class="rating-strip">
              <div class="rating-metric">
                <span>Power-to-Weight</span>
                <strong>{{ ftpStat.score.toFixed(2) }} W/kg</strong>
              </div>
              <span
                class="rating-badge"
                [class.rating-badge--primary]="ftpStat.color === 'primary'"
                [class.rating-badge--endurance]="ftpStat.color === 'endurance'"
                [class.rating-badge--strength]="ftpStat.color === 'strength'"
                [class.rating-badge--violet]="ftpStat.color === 'violet'"
                [title]="athleteProfile().sex + ' range: ' + ftpStat.tierRange + ' W/kg'"
              >
                {{ ftpStat.tierLabel }}
              </span>
            </div>

            <div class="zone-strip">
              @for (z of bikeZones(); track z.label) {
                <div class="zone-pill">
                  <span>{{ z.label }} ({{ z.pct }}%)</span>
                  <strong>{{ z.watts }} W</strong>
                </div>
              }
            </div>
          </div>

          <div class="bench-card">
            <div class="field">
              <span class="field__label">Run Threshold Pace (min:sec / {{ distanceUnit() }})</span>
              <div class="pace-inputs">
                <div class="unit-box">
                  <input
                    type="number"
                    class="input"
                    min="3"
                    max="20"
                    [ngModel]="paceMinutes()"
                    (ngModelChange)="updatePace(+$event, paceSeconds())"
                  />
                  <span>min</span>
                </div>
                <span class="colon">:</span>
                <div class="unit-box">
                  <input
                    type="number"
                    class="input"
                    min="0"
                    max="59"
                    [ngModel]="paceSeconds()"
                    (ngModelChange)="updatePace(paceMinutes(), +$event)"
                  />
                  <span>sec</span>
                </div>
              </div>
            </div>

            @let runStat = vdotRating();
            <div class="rating-strip">
              <div class="rating-metric">
                <span>VDOT Score</span>
                <strong>{{ runStat.score.toFixed(1) }}</strong>
              </div>
              <span
                class="rating-badge"
                [class.rating-badge--primary]="runStat.color === 'primary'"
                [class.rating-badge--endurance]="runStat.color === 'endurance'"
                [class.rating-badge--strength]="runStat.color === 'strength'"
                [class.rating-badge--violet]="runStat.color === 'violet'"
                [title]="'VDOT range: ' + runStat.tierRange"
              >
                {{ runStat.tierLabel }}
              </span>
            </div>

            <div class="zone-strip">
              @for (z of runZones(); track z.label) {
                <div class="zone-pill">
                  <span>{{ z.label }} ({{ z.pct }}%)</span>
                  <strong>{{ z.pace }} /{{ distanceUnit() }}</strong>
                </div>
              }
            </div>
          </div>
        </div>
      </section>

      <!-- Strength 1RMs for All Exercises -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Exercise 1RMs ({{ weightUnit() }})</h2>
            <p class="panel__subtitle">
              Synced with your Strength program and updated automatically via Epley on AMRAP sets.
            </p>
          </div>
          <input
            type="search"
            class="input input--sm search-input"
            placeholder="Filter exercises..."
            [ngModel]="search()"
            (ngModelChange)="search.set($event)"
          />
        </div>

        <div class="onerm-list">
          @for (ex of filteredExercises(); track ex.name) {
            @let rec = oneRepMaxes()[ex.name];
            <div class="onerm-row">
              <div class="onerm-row__info">
                <strong>{{ ex.name }}</strong>
                <span class="sub">{{ ex.equipment }}</span>
                @if (rec?.source === 'amrap' && rec?.lastAmrap) {
                  <span class="badge badge--amrap">
                    Epley ({{ rec.lastAmrap!.weight }}×{{ rec.lastAmrap!.reps }})
                  </span>
                }
              </div>

              <div class="onerm-row__controls">
                <input
                  type="number"
                  class="input input--sm rm-input"
                  min="0"
                  step="2.5"
                  placeholder="—"
                  [ngModel]="rec?.oneRepMax ?? null"
                  (ngModelChange)="on1RmChange(ex.name, $event)"
                />
                <span class="unit-tag">{{ weightUnit() }}</span>
                @if (rec) {
                  <button
                    type="button"
                    class="btn btn--ghost btn--sm"
                    (click)="clear1Rm(ex.name)"
                  >
                    Clear
                  </button>
                }
              </div>
            </div>
          }
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .tm-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .profile-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;

        @media (min-width: 720px) {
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
        font-size: 0.8rem;
        font-weight: 700;
        cursor: pointer;

        &--active {
          background: var(--accent-primary-soft);
          border-color: var(--accent-primary);
          color: var(--accent-primary);
        }
      }

      .endurance-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 12px;

        @media (min-width: 720px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .bench-card {
        display: flex;
        flex-direction: column;
        gap: 10px;
        padding: 14px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .pace-inputs {
        display: flex;
        align-items: center;
        gap: 8px;
      }

      .unit-box {
        position: relative;
        flex: 1 1 0;

        .input {
          padding-right: 36px;
        }

        span {
          position: absolute;
          right: 10px;
          top: 50%;
          transform: translateY(-50%);
          font-size: 0.72rem;
          color: var(--text-muted);
        }
      }

      .colon {
        font-weight: 700;
        color: var(--text-muted);
      }

      .rating-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
      }

      .rating-metric {
        display: flex;
        align-items: baseline;
        gap: 6px;
        font-variant-numeric: tabular-nums;

        span {
          font-size: 0.7rem;
          color: var(--text-secondary);
        }

        strong {
          font-size: 0.92rem;
          font-weight: 800;
          color: var(--text-primary);
        }
      }

      .rating-badge {
        padding: 3px 9px;
        border-radius: 999px;
        font-size: 0.7rem;
        font-weight: 700;
        background: rgba(148, 163, 184, 0.16);
        color: var(--text-secondary);

        &--primary {
          background: var(--accent-primary-soft);
          color: var(--accent-primary);
        }

        &--endurance {
          background: var(--accent-endurance-soft);
          color: var(--accent-endurance);
        }

        &--strength {
          background: var(--accent-strength-soft);
          color: var(--accent-strength);
        }

        &--violet {
          background: rgba(168, 85, 247, 0.18);
          color: #c084fc;
        }
      }

      .zone-strip {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 6px;
      }

      .zone-pill {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 7px 9px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
        font-variant-numeric: tabular-nums;

        span {
          font-size: 0.66rem;
          color: var(--text-secondary);
        }

        strong {
          font-size: 0.84rem;
          color: var(--accent-primary);
        }
      }

      .search-input {
        width: 220px;
      }

      .onerm-list {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .onerm-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding: 8px 12px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .onerm-row__info {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;

        strong {
          font-size: 0.84rem;
        }
      }

      .sub {
        font-size: 0.7rem;
        color: var(--text-muted);
        text-transform: capitalize;
      }

      .badge--amrap {
        padding: 1px 6px;
        border-radius: 999px;
        background: var(--accent-strength-soft);
        color: var(--accent-strength);
        font-size: 0.66rem;
        font-weight: 600;
      }

      .onerm-row__controls {
        display: flex;
        align-items: center;
        gap: 6px;
      }

      .rm-input {
        width: 86px;
      }

      .unit-tag {
        font-size: 0.74rem;
        color: var(--text-muted);
        min-width: 18px;
      }
    `,
  ],
})
export class SettingsTrainingMaxesComponent {
  private readonly catalog = inject(ExerciseCatalogService);
  private readonly strengthState = inject(StrengthStateService);
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly exercises = this.catalog.exercises;
  protected readonly oneRepMaxes = this.strengthState.oneRepMaxes;
  protected readonly weightUnit = this.trainingSettings.weightUnit;
  protected readonly distanceUnit = this.trainingSettings.distanceUnit;
  protected readonly athleteProfile = this.trainingSettings.athleteProfile;
  protected readonly enduranceMaxes = this.trainingSettings.enduranceMaxes;
  protected readonly zoneIntensities = this.trainingSettings.zoneIntensities;

  protected readonly search = signal('');

  protected readonly filteredExercises = computed(() => {
    const q = this.search().trim().toLowerCase();
    return this.exercises().filter(
      (ex) => !q || ex.name.toLowerCase().includes(q) || ex.equipment.toLowerCase().includes(q),
    );
  });

  protected readonly paceMinutes = computed(() =>
    Math.floor(this.enduranceMaxes().thresholdPaceSeconds / 60),
  );
  protected readonly paceSeconds = computed(() =>
    Math.round(this.enduranceMaxes().thresholdPaceSeconds % 60),
  );

  protected readonly ftpRating = computed(() =>
    classifyFtpWPerKg(
      this.enduranceMaxes().ftpWatts,
      this.athleteProfile().bodyweight,
      this.weightUnit(),
      this.athleteProfile().sex,
    ),
  );

  protected readonly vdotRating = computed(() =>
    classifyVdot(this.enduranceMaxes().thresholdPaceSeconds, this.distanceUnit()),
  );

  protected readonly bikeZones = computed(() => {
    const ftp = this.enduranceMaxes().ftpWatts;
    const z = this.zoneIntensities();
    return [
      { label: 'Endurance', pct: z.endurance, watts: Math.round((ftp * z.endurance) / 100) },
      { label: 'Tempo', pct: z.tempo, watts: Math.round((ftp * z.tempo) / 100) },
      { label: 'Threshold', pct: z.threshold, watts: Math.round((ftp * z.threshold) / 100) },
      { label: 'VO2 Max', pct: z.vo2max, watts: Math.round((ftp * z.vo2max) / 100) },
    ];
  });

  protected readonly runZones = computed(() => {
    const threshSec = this.enduranceMaxes().thresholdPaceSeconds;
    const z = this.zoneIntensities();
    // Speed scales proportionally with % of threshold speed -> pace = threshSec / (pct / 100)
    const paceAt = (pct: number) => formatPaceSeconds(threshSec / (pct / 100));
    return [
      { label: 'Endurance', pct: z.endurance, pace: paceAt(z.endurance) },
      { label: 'Tempo', pct: z.tempo, pace: paceAt(z.tempo) },
      { label: 'Threshold', pct: z.threshold, pace: paceAt(z.threshold) },
      { label: 'VO2 Max', pct: z.vo2max, pace: paceAt(z.vo2max) },
    ];
  });

  protected updateSex(sex: AthleteSex): void {
    this.trainingSettings.updateAthleteProfile({ sex });
  }

  protected updateBodyweight(weight: number): void {
    if (Number.isFinite(weight) && weight > 0) {
      this.trainingSettings.updateAthleteProfile({ bodyweight: weight });
    }
  }

  protected updateRestingHr(bpm: number): void {
    if (Number.isFinite(bpm) && bpm >= 30 && bpm <= 110) {
      this.trainingSettings.updateAthleteProfile({ restingHrBpm: Math.round(bpm) });
    }
  }

  protected updateThresholdHr(bpm: number): void {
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

  protected on1RmChange(exerciseName: string, raw: number | null): void {
    if (raw === null || raw === undefined || !Number.isFinite(Number(raw)) || Number(raw) <= 0) {
      return;
    }
    this.strengthState.setManualOneRepMax(exerciseName, Number(raw));
  }

  protected clear1Rm(exerciseName: string): void {
    this.strengthState.removeOneRepMax(exerciseName);
  }
}
