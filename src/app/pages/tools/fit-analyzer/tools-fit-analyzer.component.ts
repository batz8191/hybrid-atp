import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import {
  FitAnalysisResult,
  createSampleFitBuffer,
  parseFitFile,
} from '../../../core/tools/fit-parser';

@Component({
  selector: 'app-tools-fit-analyzer',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="fit-page">
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">FIT File Analyzer</h2>
            <p class="panel__subtitle">
              Upload any Garmin / Wahoo / Zwift <code>.fit</code> file to compute NP, IF, TSS,
              Calories, Power Std Dev, and Power/HR summary locally in your browser.
            </p>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" (click)="loadSampleFit()">
            Load Sample .FIT
          </button>
        </div>

        <div class="controls-row">
          <label class="field">
            <span class="field__label">FTP for IF / TSS (W)</span>
            <input
              type="number"
              class="input input--sm"
              min="50"
              max="600"
              [ngModel]="ftpOverride()"
              (ngModelChange)="onFtpChange(+$event)"
            />
          </label>
          <label class="field">
            <span class="field__label">Threshold HR (bpm)</span>
            <input
              type="number"
              class="input input--sm"
              min="100"
              max="220"
              [ngModel]="lthrOverride()"
              (ngModelChange)="onLthrChange(+$event)"
            />
          </label>
        </div>

        <label
          class="dropzone"
          [class.dropzone--drag]="isDragging()"
          (dragover)="onDragOver($event)"
          (dragleave)="isDragging.set(false)"
          (drop)="onDrop($event)"
        >
          <input type="file" accept=".fit,.FIT" class="sr-only" (change)="onFileSelected($event)" />
          <strong>Drop a .FIT file here or click to browse</strong>
          <span>Processed 100% locally — nothing is uploaded to a server.</span>
        </label>

        @if (errorMessage(); as err) {
          <div class="err-banner">{{ err }}</div>
        }
      </section>

      @if (analysis(); as res) {
        <section class="panel">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">{{ res.fileName }}</h2>
              <p class="panel__subtitle">
                {{ res.sport }} · {{ formatDuration(res.durationSeconds) }}
                @if (res.distanceMeters > 0) {
                  · {{ formatDistance(res.distanceMeters) }}
                }
                · {{ res.recordCount }} samples
              </p>
            </div>
            <span class="source-pill">
              FTP {{ res.ftpUsed }}W · LTHR {{ res.lthrUsed }} bpm
            </span>
          </div>

          <div class="kpi-grid">
            <div class="kpi kpi--accent">
              <span>TSS</span>
              <strong>{{ res.tss ?? '—' }}</strong>
              <em>{{ res.tssSource === 'power' ? 'Power TSS' : res.tssSource === 'hr' ? 'HR-based' : '—' }}</em>
            </div>
            <div class="kpi kpi--accent">
              <span>IF</span>
              <strong>{{ res.intensityFactor ?? '—' }}</strong>
              <em>Intensity Factor</em>
            </div>
            <div class="kpi">
              <span>Normalized Power</span>
              <strong>{{ res.normalizedPower !== null ? res.normalizedPower + ' W' : '—' }}</strong>
              <em>30s rolling 4th-root</em>
            </div>
            <div class="kpi">
              <span>Calories</span>
              <strong>{{ res.calories !== null ? res.calories + ' kcal' : '—' }}</strong>
              <em>{{ res.caloriesSource === 'fit-session' ? 'From FIT session' : res.caloriesSource === 'power-kj' ? 'Est. from kJ' : '—' }}</em>
            </div>

            <div class="kpi">
              <span>Avg Power</span>
              <strong>{{ res.avgPower !== null ? res.avgPower + ' W' : '—' }}</strong>
              <em>Mean watts</em>
            </div>
            <div class="kpi">
              <span>Max Power</span>
              <strong>{{ res.maxPower !== null ? res.maxPower + ' W' : '—' }}</strong>
              <em>Peak watt sample</em>
            </div>
            <div class="kpi">
              <span>Power Std Dev</span>
              <strong>{{ res.powerStdDev !== null ? res.powerStdDev + ' W' : '—' }}</strong>
              <em>Pacing variability</em>
            </div>
            <div class="kpi">
              <span>Avg / Max HR</span>
              <strong>
                {{ res.avgHr !== null ? res.avgHr : '—' }} / {{ res.maxHr !== null ? res.maxHr : '—' }}
              </strong>
              <em>bpm</em>
            </div>
          </div>
        </section>
      }
    </div>
  `,
  styles: [
    `
      .fit-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .controls-row {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 180px));
        gap: 10px;
      }

      .dropzone {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 5px;
        padding: 26px 16px;
        border-radius: var(--radius-md);
        border: 2px dashed var(--border-strong);
        background: var(--bg-surface-elevated);
        cursor: pointer;
        text-align: center;
        transition: border-color 140ms ease, background-color 140ms ease;

        strong {
          font-size: 0.9rem;
          color: var(--text-primary);
        }

        span {
          font-size: 0.74rem;
          color: var(--text-secondary);
        }

        &:hover,
        &--drag {
          border-color: var(--accent-primary);
          background: rgba(56, 189, 248, 0.08);
        }
      }

      .err-banner {
        padding: 9px 11px;
        border-radius: var(--radius-sm);
        background: rgba(244, 63, 94, 0.14);
        border: 1px solid rgba(244, 63, 94, 0.35);
        color: #fda4af;
        font-size: 0.78rem;
      }

      .source-pill {
        padding: 3px 9px;
        border-radius: 999px;
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-size: 0.72rem;
        color: var(--text-secondary);
      }

      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;

        @media (min-width: 640px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .kpi {
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-variant-numeric: tabular-nums;

        span {
          font-size: 0.68rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-secondary);
        }

        strong {
          font-size: 1.25rem;
          font-weight: 800;
          color: var(--text-primary);
        }

        em {
          font-style: normal;
          font-size: 0.68rem;
          color: var(--text-muted);
        }

        &--accent strong {
          color: var(--accent-primary);
        }
      }
    `,
  ],
})
export class ToolsFitAnalyzerComponent {
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly distanceUnit = this.trainingSettings.distanceUnit;
  protected readonly ftpOverride = signal(this.trainingSettings.enduranceMaxes().ftpWatts);
  protected readonly lthrOverride = signal(this.trainingSettings.enduranceMaxes().thresholdHrBpm);

  protected readonly isDragging = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  private readonly loadedBuffer = signal<{ buffer: ArrayBuffer; fileName: string } | null>(null);

  protected readonly analysis = computed<FitAnalysisResult | null>(() => {
    const loaded = this.loadedBuffer();
    if (!loaded) return null;
    try {
      return parseFitFile(loaded.buffer, loaded.fileName, this.ftpOverride(), this.lthrOverride());
    } catch {
      return null;
    }
  });

  protected onFtpChange(val: number): void {
    if (Number.isFinite(val) && val >= 50) this.ftpOverride.set(Math.round(val));
  }

  protected onLthrChange(val: number): void {
    if (Number.isFinite(val) && val >= 100) this.lthrOverride.set(Math.round(val));
  }

  protected onDragOver(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(true);
  }

  protected onDrop(event: DragEvent): void {
    event.preventDefault();
    this.isDragging.set(false);
    const file = event.dataTransfer?.files?.[0];
    if (file) {
      void this.readFile(file);
    }
  }

  protected onFileSelected(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    if (file) {
      void this.readFile(file);
    }
  }

  protected loadSampleFit(): void {
    this.errorMessage.set(null);
    const buffer = createSampleFitBuffer();
    this.loadedBuffer.set({ buffer, fileName: 'sample-2x10m-threshold.fit' });
  }

  protected formatDuration(totalSec: number): string {
    const h = Math.floor(totalSec / 3600);
    const m = Math.floor((totalSec % 3600) / 60);
    const s = totalSec % 60;
    if (h > 0) return `${h}h ${m}m ${s}s`;
    return `${m}m ${s}s`;
  }

  protected formatDistance(meters: number): string {
    if (this.distanceUnit() === 'mi') {
      return `${(meters / 1609.344).toFixed(2)} mi`;
    }
    return `${(meters / 1000).toFixed(2)} km`;
  }

  private async readFile(file: File): Promise<void> {
    this.errorMessage.set(null);
    try {
      const buffer = await file.arrayBuffer();
      // Validate immediately so errors surface cleanly
      parseFitFile(buffer, file.name, this.ftpOverride(), this.lthrOverride());
      this.loadedBuffer.set({ buffer, fileName: file.name });
    } catch (err) {
      this.loadedBuffer.set(null);
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Unable to parse the selected FIT file.',
      );
    }
  }
}
