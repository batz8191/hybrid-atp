import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import {
  ExerciseProgressSummary,
  StrengthProgressPoint,
  WeeklyTonnageBar,
  buildExerciseProgressSeries,
  buildWeeklyTonnageSeries,
  listTrackedExerciseNames,
} from '../../../core/strength/strength-progress';
import { StrengthStateService } from '../../../core/strength/strength-state.service';
import { WorkoutTrackerService } from '../../../core/tracker/workout-tracker.service';

interface ChartCoord {
  x: number;
  y: number;
  point: StrengthProgressPoint;
}

@Component({
  selector: 'app-tools-strength-progress',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="progress-page">
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Strength Progress &amp; 1RM Over Time</h2>
            <p class="panel__subtitle">
              Tracks stored/AMRAP 1RM milestones alongside retroactive RPE-adjusted e1RMs from your
              logged Workout Tracker sessions (synced to Google Drive).
            </p>
          </div>
          <button
            type="button"
            class="btn btn--ghost btn--sm"
            (click)="showLogForm.set(!showLogForm())"
          >
            {{ showLogForm() ? 'Close' : '+ Log 1RM Entry' }}
          </button>
        </div>

        <!-- Exercise Quick Chips + Dropdown -->
        <div class="selector-bar">
          @if (primaryLifts().length > 0) {
            <div class="quick-chips" role="group" aria-label="Primary lifts">
              @for (lift of primaryLifts(); track lift) {
                <button
                  type="button"
                  class="chip-btn"
                  [class.chip-btn--active]="selectedExercise() === lift"
                  (click)="selectExercise(lift)"
                >
                  {{ lift }}
                </button>
              }
            </div>
          }

          <label class="ex-select-wrap">
            <span>Exercise</span>
            <select
              class="input input--sm"
              [ngModel]="selectedExercise()"
              (ngModelChange)="selectExercise($event)"
            >
              @for (name of exerciseOptions(); track name) {
                <option [value]="name">{{ name }}</option>
              }
            </select>
          </label>
        </div>

        @if (showLogForm()) {
          <form class="log-form" (ngSubmit)="addManualHistoryEntry()">
            <label class="mini-field">
              <span>Date</span>
              <input
                type="date"
                class="input input--sm"
                name="histDate"
                [ngModel]="draftDate()"
                (ngModelChange)="draftDate.set($event)"
              />
            </label>
            <label class="mini-field">
              <span>1RM ({{ weightUnit() }})</span>
              <input
                type="number"
                class="input input--sm"
                name="histWeight"
                min="1"
                step="0.5"
                [ngModel]="draftWeight()"
                (ngModelChange)="draftWeight.set(+$event)"
              />
            </label>
            <label class="mini-field">
              <span>Source</span>
              <select
                class="input input--sm"
                name="histSource"
                [ngModel]="draftSource()"
                (ngModelChange)="draftSource.set($event)"
              >
                <option value="manual">Manual / Tested</option>
                <option value="amrap">AMRAP</option>
              </select>
            </label>
            <button type="submit" class="btn btn--primary btn--sm" [disabled]="!canAddDraft()">
              Save Point
            </button>
          </form>
        }

        @let prog = progress();

        <!-- KPI Strip -->
        <div class="kpi-grid">
          <div class="kpi-card">
            <span class="kpi-label">Current 1RM</span>
            <strong class="kpi-val kpi-val--strength">
              {{ prog.current1Rm !== null ? prog.current1Rm + ' ' + weightUnit() : '—' }}
            </strong>
            <span class="kpi-sub">
              @if (prog.bestStored1Rm !== null) {
                Best stored: {{ prog.bestStored1Rm }} {{ weightUnit() }}
              } @else {
                No stored 1RM yet
              }
            </span>
          </div>

          <div class="kpi-card">
            <span class="kpi-label">Best Session e1RM</span>
            <strong class="kpi-val kpi-val--endurance">
              {{ prog.bestSessionE1Rm !== null ? prog.bestSessionE1Rm + ' ' + weightUnit() : '—' }}
            </strong>
            <span class="kpi-sub">
              {{ prog.sessionsLogged }}
              {{ prog.sessionsLogged === 1 ? 'session' : 'sessions' }} logged
            </span>
          </div>

          <div class="kpi-card">
            <span class="kpi-label">Progress Change</span>
            <strong
              class="kpi-val"
              [class.kpi-val--up]="prog.deltaValue !== null && prog.deltaValue > 0"
              [class.kpi-val--down]="prog.deltaValue !== null && prog.deltaValue < 0"
            >
              @if (prog.deltaValue !== null) {
                {{ prog.deltaValue > 0 ? '+' : '' }}{{ prog.deltaValue }} {{ weightUnit() }}
              } @else {
                —
              }
            </strong>
            <span class="kpi-sub">
              @if (prog.deltaPercent !== null) {
                {{ prog.deltaPercent > 0 ? '+' : '' }}{{ prog.deltaPercent }}% since first entry
              } @else {
                Log 2+ points to track delta
              }
            </span>
          </div>

          <div class="kpi-card">
            <span class="kpi-label">Exercise Tonnage</span>
            <strong class="kpi-val">
              {{ prog.totalTonnage > 0 ? formatNumber(prog.totalTonnage) + ' ' + weightUnit() : '—' }}
            </strong>
            <span class="kpi-sub">Completed tracker working sets</span>
          </div>
        </div>

        <!-- 1RM Over Time SVG Chart -->
        @let chart = chartModel();
        <div class="chart-card">
          <div class="chart-card__header">
            <h3>{{ prog.exerciseName || 'Select an exercise' }} — 1RM Trend</h3>
            <div class="legend">
              <span class="legend-item">
                <span class="legend-dot legend-dot--stored"></span>
                Stored / AMRAP 1RM
              </span>
              <span class="legend-item">
                <span class="legend-dot legend-dot--session"></span>
                Session e1RM
              </span>
            </div>
          </div>

          @if (chart.allCoords.length === 0) {
            <div class="empty-chart">
              No 1RM entries or completed sessions recorded for
              <strong>{{ prog.exerciseName }}</strong> yet. Log sets in the
              <strong>Workout Tracker</strong> or click <strong>+ Log 1RM Entry</strong> above.
            </div>
          } @else {
            <div class="svg-wrap">
              <svg
                class="trend-svg"
                [attr.viewBox]="'0 0 ' + chartW + ' ' + chartH"
                role="img"
                [attr.aria-label]="prog.exerciseName + ' 1RM over time chart'"
              >
                <!-- Horizontal Grid Lines + Y Labels -->
                @for (tick of chart.yTicks; track tick.y) {
                  <line
                    [attr.x1]="padL"
                    [attr.x2]="chartW - padR"
                    [attr.y1]="tick.y"
                    [attr.y2]="tick.y"
                    class="grid-line"
                  />
                  <text [attr.x]="padL - 8" [attr.y]="tick.y + 4" class="axis-label axis-label--y">
                    {{ tick.value }}
                  </text>
                }

                <!-- X Axis Labels -->
                @for (tick of chart.xTicks; track tick.x) {
                  <text
                    [attr.x]="tick.x"
                    [attr.y]="chartH - 8"
                    class="axis-label axis-label--x"
                  >
                    {{ tick.label }}
                  </text>
                }

                <!-- Session e1RM Polyline (dashed emerald) -->
                @if (chart.sessionPolyline) {
                  <polyline
                    [attr.points]="chart.sessionPolyline"
                    class="series-line series-line--session"
                  />
                }

                <!-- Stored 1RM Polyline (solid orange) -->
                @if (chart.storedPolyline) {
                  <polyline
                    [attr.points]="chart.storedPolyline"
                    class="series-line series-line--stored"
                  />
                }

                <!-- Session e1RM Points -->
                @for (pt of chart.sessionCoords; track $index) {
                  <circle
                    [attr.cx]="pt.x"
                    [attr.cy]="pt.y"
                    r="4.5"
                    class="series-dot series-dot--session"
                    [class.series-dot--active]="activePoint() === pt.point"
                    (mouseenter)="activePoint.set(pt.point)"
                    (click)="activePoint.set(pt.point)"
                  >
                    <title>{{ pt.point.dateIso }} · {{ pt.point.value }} {{ weightUnit() }} ({{ pt.point.detail }})</title>
                  </circle>
                }

                <!-- Stored 1RM Points -->
                @for (pt of chart.storedCoords; track $index) {
                  <circle
                    [attr.cx]="pt.x"
                    [attr.cy]="pt.y"
                    r="5.5"
                    class="series-dot series-dot--stored"
                    [class.series-dot--active]="activePoint() === pt.point"
                    (mouseenter)="activePoint.set(pt.point)"
                    (click)="activePoint.set(pt.point)"
                  >
                    <title>{{ pt.point.dateIso }} · {{ pt.point.value }} {{ weightUnit() }} ({{ pt.point.detail }})</title>
                  </circle>
                }
              </svg>
            </div>

            @if (selectedReadoutPoint(); as pt) {
              <div class="point-readout">
                <span
                  class="source-pill"
                  [class.source-pill--stored]="pt.kind === 'stored'"
                  [class.source-pill--session]="pt.kind === 'session'"
                >
                  {{ pt.kind === 'stored' ? pt.label : 'Session e1RM' }}
                </span>
                <strong>{{ pt.value }} {{ weightUnit() }}</strong>
                <span class="readout-sep">·</span>
                <span>{{ formatDateShort(pt.dateIso) }}</span>
                <span class="readout-sep">·</span>
                <span class="readout-detail">{{ pt.detail }}</span>
              </div>
            }
          }
        </div>
      </section>

      <!-- Weekly Strength Tonnage Bar Chart -->
      @if (weeklyTonnage().length > 0) {
        <section class="panel">
          <div class="panel__header">
            <div>
              <h2 class="panel__title">Weekly Strength Tonnage</h2>
              <p class="panel__subtitle">
                Total completed working-set tonnage across all logged workouts per mesocycle week.
              </p>
            </div>
          </div>

          <div class="tonnage-bars">
            @for (bar of weeklyTonnage(); track bar.key) {
              <div class="tbar-col" [title]="bar.label + ': ' + formatNumber(bar.tonnage) + ' ' + weightUnit() + ' (' + bar.completedSets + ' sets)'">
                <span class="tbar-val">{{ formatCompact(bar.tonnage) }}</span>
                <div class="tbar-track">
                  <div
                    class="tbar-fill"
                    [class.tbar-fill--deload]="bar.week === 4"
                    [style.height.%]="barHeightPercent(bar.tonnage)"
                  ></div>
                </div>
                <span class="tbar-lbl">{{ bar.label }}</span>
                <span class="tbar-sub">{{ bar.completedSets }}s</span>
              </div>
            }
          </div>
        </section>
      }

      <!-- History Table -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Recorded Milestones &amp; Session Log</h2>
            <p class="panel__subtitle">
              Chronological entries for {{ prog.exerciseName }} (newest first).
            </p>
          </div>
        </div>

        @if (reversePoints().length === 0) {
          <p class="empty-msg">No entries recorded yet for this exercise.</p>
        } @else {
          <div class="table-wrap">
            <table class="hist-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Type</th>
                  <th>1RM / e1RM</th>
                  <th>Details</th>
                  <th>Tonnage</th>
                  <th></th>
                </tr>
              </thead>
              <tbody>
                @for (pt of reversePoints(); track $index) {
                  <tr>
                    <td class="nowrap">{{ formatDateShort(pt.dateIso) }}</td>
                    <td>
                      <span
                        class="source-pill"
                        [class.source-pill--stored]="pt.kind === 'stored'"
                        [class.source-pill--session]="pt.kind === 'session'"
                      >
                        {{ pt.kind === 'stored' ? pt.label : 'Session' }}
                      </span>
                    </td>
                    <td class="nowrap"><strong>{{ pt.value }} {{ weightUnit() }}</strong></td>
                    <td>{{ pt.detail }}</td>
                    <td class="nowrap">
                      {{ pt.tonnage ? formatNumber(pt.tonnage) + ' ' + weightUnit() : '—' }}
                    </td>
                    <td class="actions-cell">
                      @if (pt.kind === 'stored' && pt.historyIndex !== undefined) {
                        <button
                          type="button"
                          class="mini-del-btn"
                          title="Delete this 1RM history entry"
                          (click)="deleteHistoryEntry(pt.historyIndex)"
                        >
                          ×
                        </button>
                      }
                    </td>
                  </tr>
                }
              </tbody>
            </table>
          </div>
        }
      </section>
    </div>
  `,
  styles: [
    `
      .progress-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .selector-bar {
        display: flex;
        align-items: flex-end;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
        margin-bottom: 12px;
      }

      .quick-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .chip-btn {
        padding: 5px 10px;
        border-radius: 999px;
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-elevated);
        color: var(--text-secondary);
        font-size: 0.74rem;
        font-weight: 600;
        cursor: pointer;

        &:hover {
          color: var(--text-primary);
          border-color: var(--border-strong);
        }

        &--active {
          background: var(--accent-strength-soft);
          border-color: rgba(249, 115, 22, 0.55);
          color: var(--accent-strength);
        }
      }

      .ex-select-wrap {
        display: flex;
        flex-direction: column;
        gap: 3px;
        min-width: 200px;

        span {
          font-size: 0.66rem;
          font-weight: 700;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted);
        }
      }

      .log-form {
        display: flex;
        align-items: flex-end;
        gap: 10px;
        flex-wrap: wrap;
        padding: 10px 12px;
        margin-bottom: 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .mini-field {
        display: flex;
        flex-direction: column;
        gap: 3px;

        span {
          font-size: 0.66rem;
          font-weight: 600;
          color: var(--text-secondary);
        }
      }

      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;
        margin-bottom: 14px;

        @media (min-width: 720px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .kpi-card {
        display: flex;
        flex-direction: column;
        gap: 3px;
        padding: 11px 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .kpi-label {
        font-size: 0.66rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-muted);
      }

      .kpi-val {
        font-size: 1.15rem;
        font-weight: 800;
        font-variant-numeric: tabular-nums;
        color: var(--text-primary);

        &--strength {
          color: var(--accent-strength);
        }

        &--endurance {
          color: var(--accent-endurance);
        }

        &--up {
          color: var(--accent-endurance);
        }

        &--down {
          color: #f87171;
        }
      }

      .kpi-sub {
        font-size: 0.7rem;
        color: var(--text-secondary);
      }

      .chart-card {
        padding: 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
      }

      .chart-card__header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        flex-wrap: wrap;
        margin-bottom: 8px;

        h3 {
          font-size: 0.88rem;
          font-weight: 700;
        }
      }

      .legend {
        display: flex;
        gap: 12px;
        font-size: 0.72rem;
        color: var(--text-secondary);
      }

      .legend-item {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .legend-dot {
        width: 9px;
        height: 9px;
        border-radius: 50%;

        &--stored {
          background: var(--accent-strength);
        }

        &--session {
          background: var(--accent-endurance);
        }
      }

      .svg-wrap {
        width: 100%;
        overflow-x: auto;
      }

      .trend-svg {
        width: 100%;
        min-width: 340px;
        height: auto;
        display: block;
      }

      .grid-line {
        stroke: rgba(148, 163, 184, 0.14);
        stroke-width: 1;
      }

      .axis-label {
        fill: #94a3b8;
        font-size: 10.5px;
        font-variant-numeric: tabular-nums;

        &--y {
          text-anchor: end;
        }

        &--x {
          text-anchor: middle;
        }
      }

      .series-line {
        fill: none;
        stroke-linecap: round;
        stroke-linejoin: round;

        &--stored {
          stroke: #f97316;
          stroke-width: 2.5;
        }

        &--session {
          stroke: #10b981;
          stroke-width: 1.8;
          stroke-dasharray: 4 3;
        }
      }

      .series-dot {
        cursor: pointer;
        transition: r 120ms ease;

        &--stored {
          fill: #f97316;
          stroke: #0b0f17;
          stroke-width: 1.5;
        }

        &--session {
          fill: #10b981;
          stroke: #0b0f17;
          stroke-width: 1.5;
        }

        &--active {
          stroke: #f8fafc;
          stroke-width: 2.2;
        }
      }

      .point-readout {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px;
        margin-top: 8px;
        padding: 7px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface);
        font-size: 0.76rem;
        color: var(--text-primary);
      }

      .readout-sep {
        color: var(--text-muted);
      }

      .readout-detail {
        color: var(--text-secondary);
      }

      .source-pill {
        display: inline-block;
        padding: 1px 7px;
        border-radius: 999px;
        font-size: 0.64rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;

        &--stored {
          background: var(--accent-strength-soft);
          color: var(--accent-strength);
        }

        &--session {
          background: rgba(16, 185, 129, 0.16);
          color: var(--accent-endurance);
        }
      }

      .empty-chart,
      .empty-msg {
        padding: 18px 12px;
        text-align: center;
        font-size: 0.8rem;
        color: var(--text-secondary);
      }

      .tonnage-bars {
        display: flex;
        align-items: flex-end;
        gap: 10px;
        overflow-x: auto;
        padding: 8px 4px 2px;
      }

      .tbar-col {
        display: flex;
        flex-direction: column;
        align-items: center;
        gap: 4px;
        min-width: 48px;
        flex: 1 0 48px;
      }

      .tbar-val {
        font-size: 0.66rem;
        font-weight: 700;
        color: var(--text-secondary);
        font-variant-numeric: tabular-nums;
      }

      .tbar-track {
        width: 100%;
        max-width: 38px;
        height: 110px;
        border-radius: 6px;
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        display: flex;
        align-items: flex-end;
        overflow: hidden;
      }

      .tbar-fill {
        width: 100%;
        min-height: 4px;
        background: linear-gradient(180deg, #38bdf8, #0284c7);
        border-radius: 4px 4px 0 0;

        &--deload {
          background: linear-gradient(180deg, #34d399, #059669);
        }
      }

      .tbar-lbl {
        font-size: 0.68rem;
        font-weight: 700;
        color: var(--text-primary);
        white-space: nowrap;
      }

      .tbar-sub {
        font-size: 0.62rem;
        color: var(--text-muted);
      }

      .table-wrap {
        width: 100%;
        overflow-x: auto;
      }

      .hist-table {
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

        thead th {
          font-size: 0.66rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted);
        }

        tbody tr:last-child td {
          border-bottom: none;
        }
      }

      .nowrap {
        white-space: nowrap;
      }

      .actions-cell {
        text-align: right;
        width: 28px;
      }

      .mini-del-btn {
        width: 22px;
        height: 22px;
        border-radius: 4px;
        border: 1px solid var(--border-subtle);
        background: transparent;
        color: var(--text-muted);
        cursor: pointer;

        &:hover {
          border-color: rgba(248, 113, 113, 0.5);
          color: #f87171;
        }
      }
    `,
  ],
})
export class ToolsStrengthProgressComponent {
  private readonly strengthState = inject(StrengthStateService);
  private readonly trackerService = inject(WorkoutTrackerService);
  private readonly trainingSettings = inject(TrainingSettingsService);

  protected readonly weightUnit = this.trainingSettings.weightUnit;
  protected readonly chartW = 680;
  protected readonly chartH = 230;
  protected readonly padL = 48;
  protected readonly padR = 20;
  protected readonly padT = 18;
  protected readonly padB = 30;

  protected readonly showLogForm = signal(false);
  protected readonly draftDate = signal(new Date().toISOString().slice(0, 10));
  protected readonly draftWeight = signal<number>(225);
  protected readonly draftSource = signal<'manual' | 'amrap'>('manual');
  protected readonly activePoint = signal<StrengthProgressPoint | null>(null);

  protected readonly primaryLifts = computed<string[]>(() => {
    const names = new Set<string>();
    for (const day of this.strengthState.program().days) {
      for (const ex of day.exercises) {
        if (ex.tier === 'primary') {
          names.add(ex.exerciseName);
        }
      }
    }
    return Array.from(names);
  });

  protected readonly exerciseOptions = computed<string[]>(() => {
    const tracked = listTrackedExerciseNames(
      this.strengthState.oneRepMaxes(),
      this.trackerService.sessions(),
    );
    const merged = new Set<string>([...this.primaryLifts(), ...tracked]);
    return Array.from(merged).sort((a, b) => a.localeCompare(b));
  });

  protected readonly selectedExercise = signal<string>('');

  protected readonly progress = computed<ExerciseProgressSummary>(() =>
    buildExerciseProgressSeries(
      this.selectedExercise(),
      this.strengthState.oneRepMaxes(),
      this.trackerService.sessions(),
    ),
  );

  protected readonly reversePoints = computed(() => [...this.progress().combinedPoints].reverse());

  protected readonly weeklyTonnage = computed<WeeklyTonnageBar[]>(() =>
    buildWeeklyTonnageSeries(this.trackerService.sessions()),
  );

  protected readonly maxWeeklyTonnage = computed(() =>
    Math.max(1, ...this.weeklyTonnage().map((b) => b.tonnage)),
  );

  protected readonly selectedReadoutPoint = computed<StrengthProgressPoint | null>(() => {
    const hovered = this.activePoint();
    const all = this.progress().combinedPoints;
    if (hovered && all.includes(hovered)) return hovered;
    return all.length > 0 ? all[all.length - 1] : null;
  });

  protected readonly chartModel = computed(() => {
    const prog = this.progress();
    const all = prog.combinedPoints;
    if (all.length === 0) {
      return {
        allCoords: [] as ChartCoord[],
        storedCoords: [] as ChartCoord[],
        sessionCoords: [] as ChartCoord[],
        storedPolyline: '',
        sessionPolyline: '',
        yTicks: [] as { y: number; value: number }[],
        xTicks: [] as { x: number; label: string }[],
      };
    }

    const plotW = this.chartW - this.padL - this.padR;
    const plotH = this.chartH - this.padT - this.padB;

    const vals = all.map((p) => p.value);
    const rawMin = Math.min(...vals);
    const rawMax = Math.max(...vals);
    const span = Math.max(20, rawMax - rawMin);
    const yMin = Math.max(0, Math.floor((rawMin - span * 0.15) / 5) * 5);
    const yMax = Math.ceil((rawMax + span * 0.15) / 5) * 5;
    const ySpan = Math.max(10, yMax - yMin);

    const times = all.map((p) => p.timestampMs);
    const minT = Math.min(...times);
    const maxT = Math.max(...times);
    const tSpan = maxT - minT;

    const toCoord = (point: StrengthProgressPoint, fallbackIdx: number, count: number): ChartCoord => {
      const xRatio =
        tSpan > 0
          ? (point.timestampMs - minT) / tSpan
          : count <= 1
            ? 0.5
            : fallbackIdx / (count - 1);
      const yRatio = (point.value - yMin) / ySpan;
      return {
        x: Math.round((this.padL + xRatio * plotW) * 10) / 10,
        y: Math.round((this.padT + (1 - yRatio) * plotH) * 10) / 10,
        point,
      };
    };

    const allCoords = all.map((p, idx) => toCoord(p, idx, all.length));
    const storedCoords = allCoords.filter((c) => c.point.kind === 'stored');
    const sessionCoords = allCoords.filter((c) => c.point.kind === 'session');

    const storedPolyline =
      storedCoords.length >= 2 ? storedCoords.map((c) => `${c.x},${c.y}`).join(' ') : '';
    const sessionPolyline =
      sessionCoords.length >= 2 ? sessionCoords.map((c) => `${c.x},${c.y}`).join(' ') : '';

    const yTickCount = 4;
    const yTicks: { y: number; value: number }[] = [];
    for (let i = 0; i <= yTickCount; i++) {
      const frac = i / yTickCount;
      const value = Math.round(yMin + frac * ySpan);
      const y = Math.round((this.padT + (1 - frac) * plotH) * 10) / 10;
      yTicks.push({ y, value });
    }

    const xTicks: { x: number; label: string }[] = [];
    if (allCoords.length === 1) {
      xTicks.push({
        x: allCoords[0].x,
        label: this.formatDateShort(allCoords[0].point.dateIso),
      });
    } else {
      const indices = new Set<number>([
        0,
        Math.floor((allCoords.length - 1) / 2),
        allCoords.length - 1,
      ]);
      for (const idx of indices) {
        const c = allCoords[idx];
        xTicks.push({ x: c.x, label: this.formatDateShort(c.point.dateIso) });
      }
    }

    return {
      allCoords,
      storedCoords,
      sessionCoords,
      storedPolyline,
      sessionPolyline,
      yTicks,
      xTicks,
    };
  });

  constructor() {
    effect(() => {
      const opts = this.exerciseOptions();
      const curr = this.selectedExercise();
      if (!curr || !opts.includes(curr)) {
        const preferred = this.primaryLifts()[0] ?? opts[0] ?? '';
        if (preferred) {
          this.selectedExercise.set(preferred);
        }
      }
    });
  }

  protected selectExercise(name: string): void {
    this.selectedExercise.set(name);
    this.activePoint.set(null);
    const current = this.strengthState.getOneRepMax(name);
    if (current) {
      this.draftWeight.set(current);
    }
  }

  protected canAddDraft(): boolean {
    return (
      this.selectedExercise().length > 0 &&
      this.draftDate().length === 10 &&
      Number.isFinite(this.draftWeight()) &&
      this.draftWeight() > 0
    );
  }

  protected addManualHistoryEntry(): void {
    if (!this.canAddDraft()) return;
    const iso = `${this.draftDate()}T12:00:00.000Z`;
    this.strengthState.addOneRepMaxHistoryPoint(this.selectedExercise(), {
      oneRepMax: this.draftWeight(),
      recordedAt: iso,
      source: this.draftSource(),
    });
    this.showLogForm.set(false);
  }

  protected deleteHistoryEntry(index: number): void {
    this.strengthState.removeOneRepMaxHistoryPoint(this.selectedExercise(), index);
  }

  protected barHeightPercent(tonnage: number): number {
    return Math.max(6, Math.round((tonnage / this.maxWeeklyTonnage()) * 100));
  }

  protected formatNumber(value: number): string {
    return new Intl.NumberFormat('en-US').format(Math.round(value));
  }

  protected formatCompact(value: number): string {
    if (value >= 1000) {
      return `${(value / 1000).toFixed(1)}k`;
    }
    return String(Math.round(value));
  }

  protected formatDateShort(iso: string): string {
    const parsed = Date.parse(`${iso}T00:00:00Z`);
    if (Number.isNaN(parsed)) return iso;
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(new Date(parsed));
  }
}
