import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatPaceSeconds } from '../../../core/settings/training-settings.models';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import {
  estimateFtpFrom20MinTest,
  estimateFtpFromIntervals,
  estimateFtpFromRampTest,
  estimateThresholdPaceFromIntervals,
} from '../../../core/tools/tools-calculators';

interface PowerRow {
  id: number;
  durationMinutes: number;
  avgPowerWatts: number;
  avgHrBpm: number;
}

interface PaceRow {
  id: number;
  durationMinutes: number;
  paceMin: number;
  paceSec: number;
  avgHrBpm: number;
}

@Component({
  selector: 'app-tools-threshold-calculator',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="thresh-page">
      @if (savedBanner(); as msg) {
        <div class="flash-banner" role="status">
          <span>{{ msg }}</span>
          <button type="button" class="flash-close" (click)="savedBanner.set(null)">×</button>
        </div>
      }

      <!-- 1. Sub-Maximal / Threshold Interval Estimator -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Threshold Interval Estimator (HR-Scaled)</h2>
            <p class="panel__subtitle">
              Enter threshold intervals with their power (or pace) and average HR to project FTP or
              threshold pace at your LTHR.
            </p>
          </div>
          <div class="seg-row" role="tablist" aria-label="Modality">
            <button
              type="button"
              role="tab"
              class="seg-btn"
              [class.seg-btn--active]="modality() === 'bike'"
              (click)="modality.set('bike')"
            >
              Bike (FTP)
            </button>
            <button
              type="button"
              role="tab"
              class="seg-btn"
              [class.seg-btn--active]="modality() === 'run'"
              (click)="modality.set('run')"
            >
              Run (Pace)
            </button>
          </div>
        </div>

        <div class="hr-inputs">
          <label class="field">
            <span class="field__label">Threshold HR / LTHR (bpm)</span>
            <input
              type="number"
              class="input input--sm"
              min="100"
              max="220"
              [ngModel]="lthr()"
              (ngModelChange)="lthr.set(+$event || 169)"
            />
          </label>
          <label class="field">
            <span class="field__label">Resting HR (bpm)</span>
            <input
              type="number"
              class="input input--sm"
              min="30"
              max="100"
              [ngModel]="restingHr()"
              (ngModelChange)="restingHr.set(+$event || 55)"
            />
          </label>
        </div>

        @if (modality() === 'bike') {
          <div class="intervals-box">
            <div class="intervals-header">
              <span class="field__label">Threshold Intervals ({{ powerRows().length }})</span>
              <button type="button" class="btn btn--ghost btn--sm" (click)="addPowerRow()">
                + Add Interval
              </button>
            </div>

            <div class="rows">
              @for (row of powerRows(); track row.id; let idx = $index) {
                <div class="int-row">
                  <span class="int-num">#{{ idx + 1 }}</span>
                  <label class="mini-field">
                    <span>Duration (m)</span>
                    <input
                      type="number"
                      class="input input--sm"
                      min="1"
                      max="90"
                      [ngModel]="row.durationMinutes"
                      (ngModelChange)="patchPowerRow(row.id, 'durationMinutes', +$event)"
                    />
                  </label>
                  <label class="mini-field">
                    <span>Avg Power (W)</span>
                    <input
                      type="number"
                      class="input input--sm"
                      min="50"
                      max="800"
                      [ngModel]="row.avgPowerWatts"
                      (ngModelChange)="patchPowerRow(row.id, 'avgPowerWatts', +$event)"
                    />
                  </label>
                  <label class="mini-field">
                    <span>Avg HR (bpm)</span>
                    <input
                      type="number"
                      class="input input--sm"
                      min="80"
                      max="220"
                      [ngModel]="row.avgHrBpm"
                      (ngModelChange)="patchPowerRow(row.id, 'avgHrBpm', +$event)"
                    />
                  </label>
                  <button
                    type="button"
                    class="icon-x"
                    [disabled]="powerRows().length <= 1"
                    (click)="removePowerRow(row.id)"
                  >
                    ×
                  </button>
                </div>
              }
            </div>
          </div>

          @if (bikeEstimate(); as est) {
            <div class="result-card">
              <div class="result-card__main">
                <div>
                  <span class="result-label">Suggested Estimated FTP</span>
                  <strong class="result-value">{{ est.recommendedFtp }} W</strong>
                  <div class="result-range">
                    Range: {{ est.conservativeFtp }} W (direct HR) – {{ est.hrrEstimatedFtp }} W
                    (HR-Reserve)
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn--primary"
                  (click)="saveFtpToSettings(est.recommendedFtp)"
                >
                  Save {{ est.recommendedFtp }} W to Settings
                </button>
              </div>
              <div class="result-meta">
                <span>
                  {{ est.totalMinutes }}m avg: <strong>{{ est.weightedAvgPower }} W</strong> &#64;
                  <strong>{{ est.weightedAvgHr }} bpm</strong> ({{ est.hrRatioPercent }}% LTHR)
                </span>
                <span
                  class="conf-pill"
                  [class.conf-pill--high]="est.confidence === 'high'"
                  [class.conf-pill--mod]="est.confidence === 'moderate'"
                  [class.conf-pill--low]="est.confidence === 'low'"
                >
                  {{ est.confidence }} confidence
                </span>
              </div>
              <p class="result-note">{{ est.note }}</p>
            </div>
          }
        } @else {
          <div class="intervals-box">
            <div class="intervals-header">
              <span class="field__label">Threshold Run Intervals ({{ paceRows().length }})</span>
              <button type="button" class="btn btn--ghost btn--sm" (click)="addPaceRow()">
                + Add Interval
              </button>
            </div>

            <div class="rows">
              @for (row of paceRows(); track row.id; let idx = $index) {
                <div class="int-row">
                  <span class="int-num">#{{ idx + 1 }}</span>
                  <label class="mini-field">
                    <span>Duration (m)</span>
                    <input
                      type="number"
                      class="input input--sm"
                      min="1"
                      max="90"
                      [ngModel]="row.durationMinutes"
                      (ngModelChange)="patchPaceRow(row.id, 'durationMinutes', +$event)"
                    />
                  </label>
                  <label class="mini-field">
                    <span>Min / {{ distanceUnit() }}</span>
                    <input
                      type="number"
                      class="input input--sm"
                      min="3"
                      max="18"
                      [ngModel]="row.paceMin"
                      (ngModelChange)="patchPaceRow(row.id, 'paceMin', +$event)"
                    />
                  </label>
                  <label class="mini-field">
                    <span>Sec</span>
                    <input
                      type="number"
                      class="input input--sm"
                      min="0"
                      max="59"
                      [ngModel]="row.paceSec"
                      (ngModelChange)="patchPaceRow(row.id, 'paceSec', +$event)"
                    />
                  </label>
                  <label class="mini-field">
                    <span>Avg HR (bpm)</span>
                    <input
                      type="number"
                      class="input input--sm"
                      min="80"
                      max="220"
                      [ngModel]="row.avgHrBpm"
                      (ngModelChange)="patchPaceRow(row.id, 'avgHrBpm', +$event)"
                    />
                  </label>
                  <button
                    type="button"
                    class="icon-x"
                    [disabled]="paceRows().length <= 1"
                    (click)="removePaceRow(row.id)"
                  >
                    ×
                  </button>
                </div>
              }
            </div>
          </div>

          @if (runEstimate(); as est) {
            <div class="result-card result-card--run">
              <div class="result-card__main">
                <div>
                  <span class="result-label">Suggested Threshold Pace</span>
                  <strong class="result-value">
                    {{ formatPace(est.recommendedPaceSeconds) }} /{{ distanceUnit() }}
                  </strong>
                  <div class="result-range">
                    Range: {{ formatPace(est.conservativePaceSeconds) }} (direct HR) –
                    {{ formatPace(est.hrrEstimatedPaceSeconds) }} (HR-Reserve)
                  </div>
                </div>
                <button
                  type="button"
                  class="btn btn--primary"
                  (click)="savePaceToSettings(est.recommendedPaceSeconds)"
                >
                  Save to Settings
                </button>
              </div>
              <div class="result-meta">
                <span>
                  {{ est.totalMinutes }}m avg:
                  <strong>{{ formatPace(est.weightedAvgPaceSeconds) }} /{{ distanceUnit() }}</strong>
                  &#64; <strong>{{ est.weightedAvgHr }} bpm</strong> ({{ est.hrRatioPercent }}% LTHR)
                </span>
                <span
                  class="conf-pill"
                  [class.conf-pill--high]="est.confidence === 'high'"
                  [class.conf-pill--mod]="est.confidence === 'moderate'"
                  [class.conf-pill--low]="est.confidence === 'low'"
                >
                  {{ est.confidence }} confidence
                </span>
              </div>
              <p class="result-note">{{ est.note }}</p>
            </div>
          }
        }
      </section>

      <!-- 2. Ramp Test & 20-Min Test Calculators -->
      <div class="tests-grid">
        <section class="panel">
          <div>
            <h2 class="panel__title">Ramp Test FTP</h2>
            <p class="panel__subtitle">
              Standard 75% of best 1-minute power (MAP) from a graded ramp test.
            </p>
          </div>
          <label class="field">
            <span class="field__label">Best 1-Minute Power (W)</span>
            <input
              type="number"
              class="input"
              min="80"
              max="800"
              step="5"
              [ngModel]="ramp1MinWatts()"
              (ngModelChange)="ramp1MinWatts.set(+$event || 0)"
            />
          </label>
          <div class="mini-result">
            <div>
              <span>Estimated FTP (75%)</span>
              <strong>{{ rampResult().estimatedFtp }} W</strong>
              <em>Range (72–77%): {{ rampResult().lowFtp }}–{{ rampResult().highFtp }} W</em>
            </div>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              (click)="saveFtpToSettings(rampResult().estimatedFtp)"
            >
              Save FTP
            </button>
          </div>
        </section>

        <section class="panel">
          <div>
            <h2 class="panel__title">20-Minute FTP Test</h2>
            <p class="panel__subtitle">Classic 95% of maximal 20-minute average power.</p>
          </div>
          <label class="field">
            <span class="field__label">20-Minute Avg Power (W)</span>
            <input
              type="number"
              class="input"
              min="80"
              max="700"
              step="5"
              [ngModel]="test20MinWatts()"
              (ngModelChange)="test20MinWatts.set(+$event || 0)"
            />
          </label>
          <div class="mini-result">
            <div>
              <span>Estimated FTP (95%)</span>
              <strong>{{ ftp20Min() }} W</strong>
              <em>95% of {{ test20MinWatts() }} W</em>
            </div>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              (click)="saveFtpToSettings(ftp20Min())"
            >
              Save FTP
            </button>
          </div>
        </section>
      </div>
    </div>
  `,
  styles: [
    `
      .thresh-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .flash-banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 8px 12px;
        border-radius: var(--radius-sm);
        background: var(--accent-endurance-soft);
        border: 1px solid rgba(16, 185, 129, 0.35);
        color: #6ee7b7;
        font-size: 0.78rem;
        font-weight: 600;
      }

      .flash-close {
        background: none;
        border: none;
        color: inherit;
        font-size: 1rem;
        cursor: pointer;
      }

      .seg-row {
        display: flex;
        gap: 4px;
      }

      .seg-btn {
        min-height: 2.1rem;
        padding: 0.3rem 0.7rem;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-strong);
        background: var(--bg-surface-elevated);
        color: var(--text-secondary);
        font-size: 0.76rem;
        font-weight: 700;
        cursor: pointer;

        &--active {
          background: var(--accent-primary-soft);
          border-color: var(--accent-primary);
          color: var(--accent-primary);
        }
      }

      .hr-inputs {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 180px));
        gap: 10px;
      }

      .intervals-box {
        display: flex;
        flex-direction: column;
        gap: 8px;
      }

      .intervals-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
      }

      .rows {
        display: flex;
        flex-direction: column;
        gap: 6px;
      }

      .int-row {
        display: flex;
        align-items: flex-end;
        gap: 8px;
        flex-wrap: wrap;
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .int-num {
        padding-bottom: 6px;
        font-size: 0.76rem;
        font-weight: 700;
        color: var(--text-muted);
        min-width: 22px;
      }

      .mini-field {
        display: flex;
        flex-direction: column;
        gap: 3px;
        width: 100px;

        span {
          font-size: 0.65rem;
          color: var(--text-secondary);
        }
      }

      .icon-x {
        margin-left: auto;
        background: none;
        border: none;
        color: var(--text-muted);
        font-size: 1rem;
        cursor: pointer;

        &:hover:not(:disabled) {
          color: #fb7185;
        }

        &:disabled {
          opacity: 0.3;
          cursor: not-allowed;
        }
      }

      .result-card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 14px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-strong);
        border-left: 3px solid var(--accent-primary);

        &--run {
          border-left-color: var(--accent-endurance);

          .result-value {
            color: var(--accent-endurance);
          }
        }
      }

      .result-card__main {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
      }

      .result-label {
        display: block;
        font-size: 0.72rem;
        font-weight: 600;
        color: var(--text-secondary);
      }

      .result-value {
        display: block;
        font-size: 1.7rem;
        font-weight: 800;
        color: var(--accent-primary);
        font-variant-numeric: tabular-nums;
      }

      .result-range {
        font-size: 0.72rem;
        color: var(--text-muted);
        font-variant-numeric: tabular-nums;
      }

      .result-meta {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        font-size: 0.75rem;
        color: var(--text-secondary);
        padding-top: 6px;
        border-top: 1px solid var(--border-subtle);

        strong {
          color: var(--text-primary);
        }
      }

      .conf-pill {
        padding: 2px 8px;
        border-radius: 999px;
        font-size: 0.66rem;
        font-weight: 700;
        text-transform: capitalize;

        &--high {
          background: var(--accent-endurance-soft);
          color: var(--accent-endurance);
        }

        &--mod {
          background: rgba(250, 204, 21, 0.16);
          color: #facc15;
        }

        &--low {
          background: rgba(244, 63, 94, 0.16);
          color: #fb7185;
        }
      }

      .result-note {
        font-size: 0.73rem;
        color: var(--text-muted);
      }

      .tests-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 14px;

        @media (min-width: 680px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .mini-result {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        padding: 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);

        span {
          display: block;
          font-size: 0.7rem;
          color: var(--text-secondary);
        }

        strong {
          display: block;
          font-size: 1.35rem;
          font-weight: 800;
          color: var(--accent-primary);
          font-variant-numeric: tabular-nums;
        }

        em {
          font-style: normal;
          font-size: 0.7rem;
          color: var(--text-muted);
        }
      }
    `,
  ],
})
export class ToolsThresholdCalculatorComponent {
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly distanceUnit = this.trainingSettings.distanceUnit;
  protected readonly modality = signal<'bike' | 'run'>('bike');
  protected readonly lthr = signal(this.trainingSettings.enduranceMaxes().thresholdHrBpm);
  protected readonly restingHr = signal(this.trainingSettings.athleteProfile().restingHrBpm);
  protected readonly savedBanner = signal<string | null>(null);

  private nextRowId = 10;

  // Pre-filled with 3 x 10min @ 300W, HR 160 so the user can test immediately
  protected readonly powerRows = signal<PowerRow[]>([
    { id: 1, durationMinutes: 10, avgPowerWatts: 300, avgHrBpm: 160 },
    { id: 2, durationMinutes: 10, avgPowerWatts: 300, avgHrBpm: 160 },
    { id: 3, durationMinutes: 10, avgPowerWatts: 300, avgHrBpm: 160 },
  ]);

  protected readonly paceRows = signal<PaceRow[]>([
    { id: 4, durationMinutes: 10, paceMin: 7, paceSec: 15, avgHrBpm: 160 },
    { id: 5, durationMinutes: 10, paceMin: 7, paceSec: 15, avgHrBpm: 161 },
    { id: 6, durationMinutes: 10, paceMin: 7, paceSec: 15, avgHrBpm: 162 },
  ]);

  protected readonly ramp1MinWatts = signal(360);
  protected readonly test20MinWatts = signal(295);

  protected readonly bikeEstimate = computed(() =>
    estimateFtpFromIntervals(this.powerRows(), this.lthr(), this.restingHr()),
  );

  protected readonly runEstimate = computed(() =>
    estimateThresholdPaceFromIntervals(
      this.paceRows().map((r) => ({
        durationMinutes: r.durationMinutes,
        paceSeconds: r.paceMin * 60 + r.paceSec,
        avgHrBpm: r.avgHrBpm,
      })),
      this.lthr(),
      this.restingHr(),
    ),
  );

  protected readonly rampResult = computed(() => estimateFtpFromRampTest(this.ramp1MinWatts()));
  protected readonly ftp20Min = computed(() => estimateFtpFrom20MinTest(this.test20MinWatts()));

  protected addPowerRow(): void {
    const prev = this.powerRows()[this.powerRows().length - 1];
    this.powerRows.update((list) => [
      ...list,
      {
        id: this.nextRowId++,
        durationMinutes: prev?.durationMinutes ?? 10,
        avgPowerWatts: prev?.avgPowerWatts ?? 300,
        avgHrBpm: prev?.avgHrBpm ?? 160,
      },
    ]);
  }

  protected removePowerRow(id: number): void {
    this.powerRows.update((list) => (list.length > 1 ? list.filter((r) => r.id !== id) : list));
  }

  protected patchPowerRow(
    id: number,
    key: 'durationMinutes' | 'avgPowerWatts' | 'avgHrBpm',
    value: number,
  ): void {
    if (!Number.isFinite(value)) return;
    this.powerRows.update((list) =>
      list.map((r) => (r.id === id ? { ...r, [key]: value } : r)),
    );
  }

  protected addPaceRow(): void {
    const prev = this.paceRows()[this.paceRows().length - 1];
    this.paceRows.update((list) => [
      ...list,
      {
        id: this.nextRowId++,
        durationMinutes: prev?.durationMinutes ?? 10,
        paceMin: prev?.paceMin ?? 7,
        paceSec: prev?.paceSec ?? 15,
        avgHrBpm: prev?.avgHrBpm ?? 160,
      },
    ]);
  }

  protected removePaceRow(id: number): void {
    this.paceRows.update((list) => (list.length > 1 ? list.filter((r) => r.id !== id) : list));
  }

  protected patchPaceRow(
    id: number,
    key: 'durationMinutes' | 'paceMin' | 'paceSec' | 'avgHrBpm',
    value: number,
  ): void {
    if (!Number.isFinite(value)) return;
    this.paceRows.update((list) =>
      list.map((r) => (r.id === id ? { ...r, [key]: value } : r)),
    );
  }

  protected saveFtpToSettings(ftp: number): void {
    if (ftp <= 0) return;
    this.trainingSettings.updateEnduranceMaxes({ ftpWatts: ftp });
    this.savedBanner.set(`Saved Cycling FTP (${ftp} W) to Settings → Training Maxes.`);
  }

  protected savePaceToSettings(paceSec: number): void {
    if (paceSec <= 0) return;
    this.trainingSettings.updateEnduranceMaxes({ thresholdPaceSeconds: paceSec });
    this.savedBanner.set(
      `Saved Run Threshold Pace (${this.formatPace(paceSec)} /${this.distanceUnit()}) to Settings → Training Maxes.`,
    );
  }

  protected formatPace(sec: number): string {
    return formatPaceSeconds(sec);
  }
}
