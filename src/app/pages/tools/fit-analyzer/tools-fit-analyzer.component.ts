import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { formatPaceSeconds } from '../../../core/settings/training-settings.models';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import {
  FitAnalysisResult,
  FitIntervalMetrics,
  FitTimeRangeInput,
  computeFitIntervals,
  createSampleFitBuffer,
  createSampleRunFitBuffer,
  formatElapsedTime,
  isRunLikeSport,
  parseFitFile,
  parseTimeRangesInput,
  parseTimeToSeconds,
  speedMsToPaceSeconds,
} from '../../../core/tools/fit-parser';

function makeRangeId(): string {
  return `rng-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
}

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
              Upload any Garmin / Wahoo / Zwift <code>.fit</code> file to compute overall NP, IF,
              TSS, Calories, Power Std Dev, and optional per-interval splits locally in your browser.
            </p>
          </div>
          <div class="header-actions">
            <button type="button" class="btn btn--ghost btn--sm" (click)="loadSampleFit()">
              Sample Ride .FIT
            </button>
            <button type="button" class="btn btn--ghost btn--sm" (click)="loadSampleRunFit()">
              Sample Run .FIT
            </button>
          </div>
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
        <!-- Overall Workout Stats -->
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
            @if (isRun()) {
              <div class="kpi kpi--pace">
                <span>Avg Pace</span>
                <strong>{{ formatPaceFromSpeed(res.avgSpeedMs) }}</strong>
                <em>
                  @if (res.maxSpeedMs !== null) {
                    Fastest {{ formatPaceFromSpeed(res.maxSpeedMs) }}
                  } @else {
                    per {{ distanceUnit() }}
                  }
                </em>
              </div>
            } @else {
              <div class="kpi">
                <span>Normalized Power</span>
                <strong>{{ res.normalizedPower !== null ? res.normalizedPower + ' W' : '—' }}</strong>
                <em>30s rolling 4th-root</em>
              </div>
            }
            <div class="kpi">
              <span>Calories</span>
              <strong>{{ res.calories !== null ? res.calories + ' kcal' : '—' }}</strong>
              <em>{{ res.caloriesSource === 'fit-session' ? 'From FIT session' : res.caloriesSource === 'power-kj' ? 'Est. from kJ' : '—' }}</em>
            </div>

            @if (isRun() && res.normalizedPower !== null) {
              <div class="kpi">
                <span>Normalized Power</span>
                <strong>{{ res.normalizedPower }} W</strong>
                <em>30s rolling 4th-root</em>
              </div>
            }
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

        <!-- Interval Ranges Builder & Partitioned Breakdown -->
        <section class="panel">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">Interval Breakdown</h2>
              <p class="panel__subtitle">
                Add one or more time ranges (e.g. <code>10:01-20:01, 30:05-40:05</code>) within
                <code>0:00–{{ formatElapsed(res.durationSeconds) }}</code>. Warmup, recovery, and
                cooldown gaps are automatically included as intervals.
              </p>
            </div>
            <div class="header-actions">
              @if (isSampleFile()) {
                <button
                  type="button"
                  class="btn btn--ghost btn--sm"
                  (click)="loadSampleIntervals()"
                >
                  Sample 2×10m Ranges
                </button>
              }
              @if (ranges().length > 0) {
                <button type="button" class="btn btn--ghost btn--sm" (click)="clearRanges()">
                  Clear Ranges
                </button>
              }
            </div>
          </div>

          <!-- Quick multi-range paste/type bar -->
          <form class="quick-range-row" (ngSubmit)="addBulkRanges()">
            <label class="field quick-range-field">
              <span class="field__label">Quick Add Ranges (comma-separated)</span>
              <input
                type="text"
                class="input input--sm"
                name="bulkRanges"
                placeholder="e.g. 10:01-20:01, 30:05-40:05"
                [ngModel]="bulkRangeInput()"
                (ngModelChange)="bulkRangeInput.set($event)"
              />
            </label>
            <button
              type="submit"
              class="btn btn--primary btn--sm"
              [disabled]="!bulkRangeInput().trim()"
            >
              Add Ranges
            </button>
          </form>

          <!-- Individual Start / End / Label builder -->
          <form class="single-range-row" (ngSubmit)="addSingleRange()">
            <label class="field">
              <span class="field__label">Start (MM:SS)</span>
              <input
                type="text"
                class="input input--sm"
                name="startRange"
                placeholder="10:01"
                [ngModel]="startDraft()"
                (ngModelChange)="startDraft.set($event)"
              />
            </label>
            <label class="field">
              <span class="field__label">End (MM:SS)</span>
              <input
                type="text"
                class="input input--sm"
                name="endRange"
                placeholder="20:01"
                [ngModel]="endDraft()"
                (ngModelChange)="endDraft.set($event)"
              />
            </label>
            <label class="field">
              <span class="field__label">Label (optional)</span>
              <input
                type="text"
                class="input input--sm"
                name="labelRange"
                placeholder="e.g. Threshold 1"
                [ngModel]="labelDraft()"
                (ngModelChange)="labelDraft.set($event)"
              />
            </label>
            <button
              type="submit"
              class="btn btn--ghost btn--sm"
              [disabled]="!startDraft().trim() || !endDraft().trim()"
            >
              + Add Range
            </button>
          </form>

          @if (rangeError(); as rErr) {
            <div class="err-banner">{{ rErr }}</div>
          }

          @if (ranges().length > 0) {
            <div class="range-chips">
              @for (r of sortedRanges(); track r.id) {
                <span class="range-chip">
                  <strong>{{ r.label || 'Range' }}</strong>
                  <span>{{ formatElapsed(r.startSeconds) }}–{{ formatElapsed(r.endSeconds) }}</span>
                  <button
                    type="button"
                    class="chip-x"
                    aria-label="Remove range"
                    (click)="removeRange(r.id)"
                  >
                    ×
                  </button>
                </span>
              }
            </div>
          }

          @if (intervals().length > 0) {
            <!-- Proportional Timeline Bar -->
            <div class="timeline-wrap">
              <div class="timeline-bar" role="img" aria-label="Workout interval timeline">
                @for (iv of intervals(); track iv.id) {
                  <div
                    class="timeline-seg"
                    [class.timeline-seg--work]="iv.kind === 'work'"
                    [style.flex-grow]="iv.durationSeconds"
                    [title]="
                      iv.label +
                      ' (' +
                      formatElapsed(iv.startSeconds) +
                      '–' +
                      formatElapsed(iv.endSeconds) +
                      ')' +
                      (iv.avgPower !== null ? ' · ' + iv.avgPower + 'W' : '') +
                      (iv.avgHr !== null ? ' · ' + iv.avgHr + ' bpm' : '')
                    "
                  >
                    <span>{{ iv.label }}</span>
                  </div>
                }
              </div>
            </div>

            <!-- Work Intervals Aggregate Strip -->
            @if (workSummary(); as ws) {
              <div class="work-summary-strip">
                <div class="ws-chip">
                  <span>Work Intervals</span>
                  <strong>{{ ws.count }} ({{ formatDuration(ws.totalDuration) }})</strong>
                </div>
                @if (isRun() && ws.avgSpeedMs !== null) {
                  <div class="ws-chip">
                    <span>Avg Work Pace</span>
                    <strong class="val-pace">{{ formatPaceFromSpeed(ws.avgSpeedMs) }}</strong>
                  </div>
                }
                @if (ws.avgPower !== null) {
                  <div class="ws-chip">
                    <span>Avg Work Power</span>
                    <strong>
                      {{ ws.avgPower }} W
                      <em>({{ Math.round((ws.avgPower / res.ftpUsed) * 100) }}% FTP)</em>
                    </strong>
                  </div>
                }
                @if (ws.avgHr !== null) {
                  <div class="ws-chip">
                    <span>Avg Work HR</span>
                    <strong>{{ ws.avgHr }} bpm</strong>
                  </div>
                }
                @if (ws.totalTss !== null) {
                  <div class="ws-chip">
                    <span>Work TSS</span>
                    <strong>
                      {{ ws.totalTss }}
                      @if (res.tss && res.tss > 0) {
                        <em>({{ Math.round((ws.totalTss / res.tss) * 100) }}% of total)</em>
                      }
                    </strong>
                  </div>
                }
              </div>
            }

            <!-- Partitioned Intervals Table -->
            <div class="table-wrap">
              <table class="iv-table">
                <thead>
                  <tr>
                    <th>#</th>
                    <th>Interval</th>
                    <th>Range</th>
                    <th>Duration</th>
                    @if (isRun()) {
                      <th>Avg Pace</th>
                    }
                    <th>Avg Power</th>
                    <th>NP</th>
                    <th>Max / SD</th>
                    <th>Avg / Max HR</th>
                    <th>IF</th>
                    <th>TSS</th>
                    <th>Cal</th>
                    @if (res.distanceMeters > 0) {
                      <th>Dist</th>
                    }
                  </tr>
                </thead>
                <tbody>
                  @for (iv of intervals(); track iv.id) {
                    <tr [class.iv-row--work]="iv.kind === 'work'">
                      <td class="muted">{{ iv.index }}</td>
                      <td>
                        <span class="iv-badge" [class.iv-badge--work]="iv.kind === 'work'">
                          {{ iv.label }}
                        </span>
                      </td>
                      <td class="nowrap">
                        {{ formatElapsed(iv.startSeconds) }}–{{ formatElapsed(iv.endSeconds) }}
                      </td>
                      <td class="nowrap">{{ formatDuration(iv.durationSeconds) }}</td>
                      @if (isRun()) {
                        <td class="nowrap">
                          @if (iv.avgSpeedMs !== null) {
                            <strong class="val-pace">{{ formatPaceFromSpeed(iv.avgSpeedMs) }}</strong>
                          } @else {
                            <span class="muted">—</span>
                          }
                        </td>
                      }
                      <td class="nowrap">
                        @if (iv.avgPower !== null) {
                          <strong class="val-power">{{ iv.avgPower }} W</strong>
                          <span class="pct-sub">
                            ({{ Math.round((iv.avgPower / res.ftpUsed) * 100) }}%)
                          </span>
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td class="nowrap">
                        {{ iv.normalizedPower !== null ? iv.normalizedPower + ' W' : '—' }}
                      </td>
                      <td class="nowrap muted">
                        @if (iv.maxPower !== null) {
                          {{ iv.maxPower }}W / ±{{ iv.powerStdDev ?? 0 }}
                        } @else {
                          —
                        }
                      </td>
                      <td class="nowrap">
                        @if (iv.avgHr !== null) {
                          <span class="val-hr">{{ iv.avgHr }}</span> / {{ iv.maxHr ?? '—' }}
                        } @else {
                          <span class="muted">—</span>
                        }
                      </td>
                      <td class="nowrap">{{ iv.intensityFactor ?? '—' }}</td>
                      <td class="nowrap">
                        <strong>{{ iv.tss ?? '—' }}</strong>
                      </td>
                      <td class="nowrap muted">
                        {{ iv.calories !== null ? iv.calories : '—' }}
                      </td>
                      @if (res.distanceMeters > 0) {
                        <td class="nowrap muted">
                          {{ iv.distanceMeters > 0 ? formatDistance(iv.distanceMeters) : '—' }}
                        </td>
                      }
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          }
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

      .header-actions {
        display: flex;
        align-items: center;
        gap: 6px;
        flex-wrap: wrap;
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

        &--pace strong {
          color: var(--accent-endurance);
        }
      }

      /* Interval Range Controls */
      .quick-range-row {
        display: flex;
        align-items: flex-end;
        gap: 8px;
        flex-wrap: wrap;
      }

      .quick-range-field {
        flex: 1 1 240px;
      }

      .single-range-row {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
        align-items: end;

        @media (min-width: 640px) {
          grid-template-columns: 7.5rem 7.5rem 1fr auto;
        }
      }

      .range-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .range-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 9px;
        border-radius: 999px;
        background: var(--accent-primary-soft);
        border: 1px solid rgba(56, 189, 248, 0.35);
        color: var(--accent-primary);
        font-size: 0.74rem;
        font-variant-numeric: tabular-nums;

        strong {
          font-weight: 700;
        }
      }

      .chip-x {
        background: none;
        border: none;
        color: inherit;
        font-size: 0.95rem;
        line-height: 1;
        padding: 0 2px;
        cursor: pointer;
        opacity: 0.75;

        &:hover {
          opacity: 1;
        }
      }

      /* Timeline Bar */
      .timeline-wrap {
        width: 100%;
      }

      .timeline-bar {
        display: flex;
        gap: 2px;
        height: 1.65rem;
        border-radius: var(--radius-sm);
        overflow: hidden;
        background: var(--bg-app);
        padding: 2px;
        border: 1px solid var(--border-subtle);
      }

      .timeline-seg {
        display: flex;
        align-items: center;
        justify-content: center;
        min-width: 4px;
        padding: 0 4px;
        border-radius: 4px;
        background: rgba(148, 163, 184, 0.2);
        color: var(--text-secondary);
        font-size: 0.65rem;
        font-weight: 600;
        overflow: hidden;
        white-space: nowrap;

        span {
          overflow: hidden;
          text-overflow: ellipsis;
        }

        &--work {
          background: rgba(56, 189, 248, 0.28);
          border: 1px solid rgba(56, 189, 248, 0.55);
          color: #e0f2fe;
          font-weight: 700;
        }
      }

      /* Work Summary Strip */
      .work-summary-strip {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;

        @media (min-width: 680px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .ws-chip {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 9px 11px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-variant-numeric: tabular-nums;

        span {
          font-size: 0.66rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.03em;
          color: var(--text-muted);
        }

        strong {
          font-size: 0.92rem;
          color: var(--text-primary);
        }

        em {
          font-style: normal;
          font-size: 0.72rem;
          font-weight: 600;
          color: var(--text-secondary);
        }
      }

      /* Intervals Table */
      .table-wrap {
        width: 100%;
        overflow-x: auto;
        border-radius: var(--radius-md);
        border: 1px solid var(--border-subtle);
      }

      .iv-table {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.78rem;
        font-variant-numeric: tabular-nums;

        th,
        td {
          padding: 8px 9px;
          text-align: left;
          border-bottom: 1px solid var(--border-subtle);
        }

        thead th {
          background: var(--bg-surface-elevated);
          color: var(--text-secondary);
          font-size: 0.66rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          white-space: nowrap;
        }

        tbody tr:last-child td {
          border-bottom: none;
        }
      }

      .iv-row--work {
        background: rgba(56, 189, 248, 0.06);
      }

      .iv-badge {
        display: inline-block;
        padding: 2px 7px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.14);
        color: var(--text-secondary);
        font-size: 0.7rem;
        font-weight: 700;
        white-space: nowrap;

        &--work {
          background: var(--accent-primary-soft);
          color: var(--accent-primary);
        }
      }

      .nowrap {
        white-space: nowrap;
      }

      .muted {
        color: var(--text-muted);
      }

      .val-power {
        color: var(--accent-primary);
      }

      .val-pace {
        color: var(--accent-endurance);
      }

      .pct-sub {
        font-size: 0.68rem;
        color: var(--text-secondary);
        margin-left: 3px;
      }

      .val-hr {
        color: #fb7185;
        font-weight: 700;
      }
    `,
  ],
})
export class ToolsFitAnalyzerComponent {
  private readonly trainingSettings = inject(TrainingSettingsService);
  protected readonly Math = Math;

  protected readonly distanceUnit = this.trainingSettings.distanceUnit;
  protected readonly ftpOverride = signal(this.trainingSettings.enduranceMaxes().ftpWatts);
  protected readonly lthrOverride = signal(this.trainingSettings.enduranceMaxes().thresholdHrBpm);

  protected readonly isDragging = signal(false);
  protected readonly errorMessage = signal<string | null>(null);

  protected readonly ranges = signal<FitTimeRangeInput[]>([]);
  protected readonly bulkRangeInput = signal('');
  protected readonly startDraft = signal('');
  protected readonly endDraft = signal('');
  protected readonly labelDraft = signal('');
  protected readonly rangeError = signal<string | null>(null);

  private readonly loadedBuffer = signal<{ buffer: ArrayBuffer; fileName: string } | null>(null);

  protected readonly isSampleFile = computed(() => {
    const name = this.loadedBuffer()?.fileName;
    return name === 'sample-2x10m-threshold.fit' || name === 'sample-2x10m-threshold-run.fit';
  });

  protected readonly analysis = computed<FitAnalysisResult | null>(() => {
    const loaded = this.loadedBuffer();
    if (!loaded) return null;
    try {
      return parseFitFile(loaded.buffer, loaded.fileName, this.ftpOverride(), this.lthrOverride());
    } catch {
      return null;
    }
  });

  protected readonly isRun = computed(() => {
    const res = this.analysis();
    return res ? isRunLikeSport(res.sport) : false;
  });

  protected readonly sortedRanges = computed(() =>
    [...this.ranges()].sort(
      (a, b) => a.startSeconds - b.startSeconds || a.endSeconds - b.endSeconds,
    ),
  );

  protected readonly intervals = computed<FitIntervalMetrics[]>(() => {
    const res = this.analysis();
    if (!res || this.ranges().length === 0) return [];
    return computeFitIntervals(res, this.ranges());
  });

  protected readonly workSummary = computed(() => {
    const work = this.intervals().filter((iv) => iv.kind === 'work');
    if (work.length === 0) return null;

    const totalDuration = work.reduce((s, iv) => s + iv.durationSeconds, 0);

    let powerWeightedSum = 0;
    let powerDuration = 0;
    let hrWeightedSum = 0;
    let hrDuration = 0;
    let speedWeightedSum = 0;
    let speedDuration = 0;
    let tssSum = 0;
    let hasTss = false;

    for (const iv of work) {
      if (iv.avgPower !== null) {
        powerWeightedSum += iv.avgPower * iv.durationSeconds;
        powerDuration += iv.durationSeconds;
      }
      if (iv.avgHr !== null) {
        hrWeightedSum += iv.avgHr * iv.durationSeconds;
        hrDuration += iv.durationSeconds;
      }
      if (iv.avgSpeedMs !== null) {
        speedWeightedSum += iv.avgSpeedMs * iv.durationSeconds;
        speedDuration += iv.durationSeconds;
      }
      if (iv.tss !== null) {
        tssSum += iv.tss;
        hasTss = true;
      }
    }

    return {
      count: work.length,
      totalDuration,
      avgPower: powerDuration > 0 ? Math.round(powerWeightedSum / powerDuration) : null,
      avgHr: hrDuration > 0 ? Math.round(hrWeightedSum / hrDuration) : null,
      avgSpeedMs: speedDuration > 0 ? speedWeightedSum / speedDuration : null,
      totalTss: hasTss ? Math.round(tssSum) : null,
    };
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
    this.rangeError.set(null);
    const buffer = createSampleFitBuffer();
    this.loadedBuffer.set({ buffer, fileName: 'sample-2x10m-threshold.fit' });
    this.ranges.set([]);
  }

  protected loadSampleRunFit(): void {
    this.errorMessage.set(null);
    this.rangeError.set(null);
    const buffer = createSampleRunFitBuffer();
    this.loadedBuffer.set({ buffer, fileName: 'sample-2x10m-threshold-run.fit' });
    this.ranges.set([]);
  }

  protected formatPaceFromSpeed(speedMs: number | null): string {
    const sec = speedMsToPaceSeconds(speedMs, this.distanceUnit());
    if (sec === null) return '—';
    return `${formatPaceSeconds(sec)} /${this.distanceUnit()}`;
  }

  protected loadSampleIntervals(): void {
    this.rangeError.set(null);
    this.ranges.set([
      { id: makeRangeId(), startSeconds: 600, endSeconds: 1200, label: 'Threshold 1' },
      { id: makeRangeId(), startSeconds: 1500, endSeconds: 2100, label: 'Threshold 2' },
    ]);
  }

  protected addBulkRanges(): void {
    this.rangeError.set(null);
    const raw = this.bulkRangeInput().trim();
    if (!raw) return;

    const parsed = parseTimeRangesInput(raw);
    if (parsed.errors.length > 0) {
      this.rangeError.set(parsed.errors[0]);
      if (parsed.ranges.length === 0) return;
    }

    const total = this.analysis()?.durationSeconds ?? Infinity;
    const additions: FitTimeRangeInput[] = [];
    for (const r of parsed.ranges) {
      if (r.startSeconds >= total) {
        this.rangeError.set(
          `Range ${formatElapsedTime(r.startSeconds)}–${formatElapsedTime(r.endSeconds)} starts after workout end (${formatElapsedTime(total)}).`,
        );
        continue;
      }
      additions.push({
        id: makeRangeId(),
        startSeconds: r.startSeconds,
        endSeconds: Math.min(r.endSeconds, total),
        label: r.label,
      });
    }

    if (additions.length > 0) {
      this.ranges.update((curr) => [...curr, ...additions]);
      this.bulkRangeInput.set('');
    }
  }

  protected addSingleRange(): void {
    this.rangeError.set(null);
    const startSec = parseTimeToSeconds(this.startDraft());
    const endSec = parseTimeToSeconds(this.endDraft());
    if (startSec === null || endSec === null) {
      this.rangeError.set('Enter valid start and end times using MM:SS or H:MM:SS (e.g. 10:01).');
      return;
    }
    if (endSec <= startSec) {
      this.rangeError.set('End time must be after start time.');
      return;
    }
    const total = this.analysis()?.durationSeconds ?? Infinity;
    if (startSec >= total) {
      this.rangeError.set(
        `Start time must be before workout end (${formatElapsedTime(total)}).`,
      );
      return;
    }

    this.ranges.update((curr) => [
      ...curr,
      {
        id: makeRangeId(),
        startSeconds: startSec,
        endSeconds: Math.min(endSec, total),
        label: this.labelDraft().trim() || undefined,
      },
    ]);
    this.startDraft.set('');
    this.endDraft.set('');
    this.labelDraft.set('');
  }

  protected removeRange(id: string): void {
    this.ranges.update((curr) => curr.filter((r) => r.id !== id));
  }

  protected clearRanges(): void {
    this.ranges.set([]);
    this.rangeError.set(null);
  }

  protected formatElapsed(sec: number): string {
    return formatElapsedTime(sec);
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
    this.rangeError.set(null);
    try {
      const buffer = await file.arrayBuffer();
      // Validate immediately so errors surface cleanly
      parseFitFile(buffer, file.name, this.ftpOverride(), this.lthrOverride());
      this.loadedBuffer.set({ buffer, fileName: file.name });
      this.ranges.set([]);
    } catch (err) {
      this.loadedBuffer.set(null);
      this.errorMessage.set(
        err instanceof Error ? err.message : 'Unable to parse the selected FIT file.',
      );
    }
  }
}
