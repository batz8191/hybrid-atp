import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { AtpStateService } from '../../../core/atp/atp-state.service';
import { GarminConnectService } from '../../../core/garmin/garmin-connect.service';
import {
  DailyPmcPoint,
  GarminPmcAnalytics,
  PmcSeedMode,
  computeGarminPmcAnalytics,
} from '../../../core/garmin/garmin-pmc';
import { formatTssSourceLabel } from '../../../core/garmin/garmin-sync.models';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import { WorkoutModality } from '../../../core/weekly-plan/weekly-plan.models';

interface ChartGeometry {
  width: number;
  height: number;
  padLeft: number;
  padRight: number;
  padTop: number;
  padBottom: number;
  ctlPath: string;
  atlPath: string;
  tsbPath: string;
  zeroY: number;
  yTicks: { value: number; y: number }[];
  xTicks: { label: string; x: number }[];
  tssBars: { x: number; y: number; w: number; h: number; dayIndex: number }[];
  points: { dayIndex: number; x: number; ctlY: number; atlY: number; tsbY: number }[];
}

@Component({
  selector: 'app-tools-training-load',
  standalone: true,
  imports: [FormsModule, RouterLink],
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
  template: `
    <div class="load-page">
      <!-- Header & Sync Controls -->
      <section class="panel panel--compact">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Garmin 90-Day Training Load (PMC)</h2>
            <p class="panel__subtitle">
              Pulls the last 90 days of Garmin workouts to compute current CTL (42d Fitness), ATL
              (7d Fatigue), TSB (Form), ACWR, ramp rate, monotony, and modality/zone breakdowns.
            </p>
          </div>

          <div class="header-actions">
            <button
              type="button"
              class="btn btn--primary btn--sm"
              [disabled]="garmin.isSyncingHistory()"
              (click)="onPull90DaysClick()"
            >
              {{ garmin.isSyncingHistory() ? 'Pulling 90 Days…' : 'Pull Last 90 Days' }}
            </button>
            <button
              type="button"
              class="btn btn--ghost btn--sm"
              title="Configure Garmin proxy address and shared secret"
              (click)="openGarminModal()"
            >
              ⚙
            </button>
            @if (hasHistory()) {
              <button
                type="button"
                class="btn btn--ghost btn--sm"
                title="Set Current CTL & ATL on the ATP tab from today's Garmin values"
                (click)="applyToAtp()"
              >
                Apply to ATP
              </button>
            }
          </div>
        </div>

        <div class="controls-strip">
          <div class="seed-group" role="group" aria-label="Initial baseline seed">
            <span class="strip-label">Baseline seed</span>
            <button
              type="button"
              class="seg-btn"
              [class.seg-btn--active]="seedMode() === 'auto-14d'"
              (click)="seedMode.set('auto-14d')"
            >
              Auto (first 14d avg)
            </button>
            <button
              type="button"
              class="seg-btn"
              [class.seg-btn--active]="seedMode() === 'zero'"
              (click)="seedMode.set('zero')"
            >
              Start from 0
            </button>
            <button
              type="button"
              class="seg-btn"
              [class.seg-btn--active]="seedMode() === 'custom'"
              (click)="seedMode.set('custom')"
            >
              Custom
            </button>
            @if (seedMode() === 'custom') {
              <label class="seed-input-wrap">
                <span>CTL₀</span>
                <input
                  type="number"
                  class="input input--sm seed-input"
                  min="0"
                  max="200"
                  [ngModel]="customSeedCtl()"
                  (ngModelChange)="customSeedCtl.set(+$event || 0)"
                />
              </label>
            }
          </div>

          @if (history(); as hist) {
            <span class="sync-meta">
              {{ hist.startDate }} → {{ hist.endDate }} · {{ hist.activities.length }} workouts
              @if (hist.syncedAt) {
                · Synced {{ formatTimestamp(hist.syncedAt) }}
              }
            </span>
          }
        </div>

        @if (garmin.historyError(); as err) {
          <div class="banner banner--error" role="alert">
            <span>{{ err }}</span>
            <button type="button" class="banner-close" (click)="garmin.historyError.set(null)">
              ×
            </button>
          </div>
        }
        @if (garmin.historyStatusMessage(); as msg) {
          <div class="banner banner--ok" role="status">
            <span>{{ msg }}</span>
            <button
              type="button"
              class="banner-close"
              (click)="garmin.historyStatusMessage.set(null)"
            >
              ×
            </button>
          </div>
        }
        @if (applyBanner(); as applied) {
          <div class="banner banner--ok" role="status">
            <span>{{ applied }}</span>
            <button type="button" class="banner-close" (click)="applyBanner.set(null)">×</button>
          </div>
        }
      </section>

      @if (!hasHistory()) {
        <section class="panel">
          <div class="empty-state">
            <p class="empty-title">No 90-day Garmin history loaded yet.</p>
            <p class="empty-sub">
              Click <strong>Pull Last 90 Days</strong> above to fetch your recent workouts via your
              Garmin Connect proxy and calculate your live CTL, ATL, TSB, and training trends.
            </p>
            <div class="empty-actions">
              <button
                type="button"
                class="btn btn--primary"
                [disabled]="garmin.isSyncingHistory()"
                (click)="onPull90DaysClick()"
              >
                {{ garmin.isSyncingHistory() ? 'Pulling 90 Days…' : 'Pull Last 90 Days' }}
              </button>
              @if (!garmin.isConfigured()) {
                <button type="button" class="btn btn--ghost" (click)="openGarminModal()">
                  Configure Garmin Proxy
                </button>
              }
            </div>
          </div>
        </section>
      } @else {
        @let a = analytics();

        <!-- 1. Hero PMC & Readiness KPI Cards -->
        <section class="kpi-grid" aria-label="Current training load metrics">
          <article class="kpi-card kpi-card--ctl">
            <span class="kpi-label">CTL · Fitness (42d)</span>
            <strong class="kpi-value">{{ a.currentCtl }}</strong>
            <span class="kpi-sub">
              7d: {{ formatSigned(a.ctlDelta7d) }} · 28d: {{ formatSigned(a.ctlDelta28d) }}
            </span>
            <span class="kpi-meta">Peak {{ a.peakCtl.value }} ({{ formatShortDate(a.peakCtl.date) }})</span>
          </article>

          <article class="kpi-card kpi-card--atl">
            <span class="kpi-label">ATL · Fatigue (7d)</span>
            <strong class="kpi-value">{{ a.currentAtl }}</strong>
            <span class="kpi-sub">7d change: {{ formatSigned(a.atlDelta7d) }}</span>
            <span class="kpi-meta">Peak {{ a.peakAtl.value }} ({{ formatShortDate(a.peakAtl.date) }})</span>
          </article>

          <article class="kpi-card kpi-card--tsb">
            <span class="kpi-label">TSB · Form (CTL − ATL)</span>
            <strong class="kpi-value">{{ formatSigned(a.currentTsb) }}</strong>
            <span class="status-pill" [attr.data-tone]="a.formZone.tone">{{ a.formZone.label }}</span>
            <span class="kpi-meta">Lowest {{ formatSigned(a.lowestTsb.value) }} ({{ formatShortDate(a.lowestTsb.date) }})</span>
          </article>

          <article class="kpi-card">
            <span class="kpi-label">ACWR (ATL / CTL)</span>
            <strong class="kpi-value">{{ a.acwr !== null ? a.acwr.toFixed(2) : '—' }}</strong>
            <span class="status-pill" [attr.data-tone]="a.acwrStatus.tone">{{ a.acwrStatus.label }}</span>
            <span class="kpi-meta">0.80–1.30 sweet spot · &gt;1.50 high risk</span>
          </article>

          <article class="kpi-card">
            <span class="kpi-label">7-Day Ramp Rate</span>
            <strong class="kpi-value">{{ formatSigned(a.ctlDelta7d) }}</strong>
            <span class="kpi-sub">CTL pts / week</span>
            <span class="kpi-meta">{{ rampRateHint(a.ctlDelta7d) }}</span>
          </article>

          <article class="kpi-card">
            <span class="kpi-label">7d Monotony &amp; Strain</span>
            <strong class="kpi-value">
              {{ a.monotony7d !== null ? a.monotony7d.toFixed(2) : '—' }}
            </strong>
            <span class="kpi-sub">
              Strain: {{ a.strain7d !== null ? a.strain7d : '—' }}
            </span>
            <span class="kpi-meta">
              {{ a.monotony7d !== null && a.monotony7d > 2 ? 'High repetition (>2.0)' : 'Healthy variation (<2.0)' }}
            </span>
          </article>
        </section>

        <!-- 2. Interactive 90-Day PMC Chart -->
        <section class="panel">
          <div class="panel__header">
            <div>
              <h3 class="panel__title">90-Day Performance Management Chart</h3>
              <p class="panel__subtitle">
                Hover or tap any day to inspect daily TSS, CTL, ATL, and TSB (seed CTL₀ = {{ a.seedCtl }}).
              </p>
            </div>
            <div class="chart-legend">
              <span class="leg"><i class="dot dot--ctl"></i>CTL</span>
              <span class="leg"><i class="dot dot--atl"></i>ATL</span>
              <span class="leg"><i class="dot dot--tsb"></i>TSB</span>
              <span class="leg"><i class="dot dot--tss"></i>Daily TSS</span>
            </div>
          </div>

          @if (inspectedPoint(); as pt) {
            <div class="inspect-bar">
              <strong>{{ formatShortDate(pt.date) }}</strong>
              <span>TSS: <strong>{{ Math.round(pt.dailyTss) }}</strong></span>
              <span class="val--ctl">CTL {{ pt.ctl }}</span>
              <span class="val--atl">ATL {{ pt.atl }}</span>
              <span class="val--tsb">TSB {{ formatSigned(pt.tsb) }}</span>
              <span class="muted">
                @if (pt.activityCount > 0) {
                  {{ pt.activityCount }} {{ pt.activityCount === 1 ? 'session' : 'sessions' }} ·
                  {{ formatDuration(pt.durationMinutes) }}
                } @else {
                  Rest day
                }
              </span>
            </div>
          }

          @let g = chartGeom();
          <div class="chart-wrap">
            <svg
              class="pmc-svg"
              [attr.viewBox]="'0 0 ' + g.width + ' ' + g.height"
              role="img"
              aria-label="90-day CTL, ATL, TSB, and Daily TSS chart"
              (mouseleave)="hoveredDayIndex.set(null)"
            >
              <!-- Horizontal Gridlines -->
              @for (tick of g.yTicks; track tick.value) {
                <line
                  [attr.x1]="g.padLeft"
                  [attr.x2]="g.width - g.padRight"
                  [attr.y1]="tick.y"
                  [attr.y2]="tick.y"
                  class="grid-line"
                />
                <text [attr.x]="g.padLeft - 6" [attr.y]="tick.y + 3" class="axis-text axis-text--y">
                  {{ tick.value }}
                </text>
              }

              <!-- Zero line for TSB -->
              <line
                [attr.x1]="g.padLeft"
                [attr.x2]="g.width - g.padRight"
                [attr.y1]="g.zeroY"
                [attr.y2]="g.zeroY"
                class="zero-line"
              />

              <!-- Daily TSS Bars -->
              @for (bar of g.tssBars; track bar.dayIndex) {
                @if (bar.h > 0) {
                  <rect
                    [attr.x]="bar.x"
                    [attr.y]="bar.y"
                    [attr.width]="bar.w"
                    [attr.height]="bar.h"
                    rx="1.5"
                    class="tss-bar"
                    [class.tss-bar--active]="inspectedDayIndex() === bar.dayIndex"
                  />
                }
              }

              <!-- PMC Curves -->
              <path [attr.d]="g.tsbPath" class="line line--tsb" />
              <path [attr.d]="g.atlPath" class="line line--atl" />
              <path [attr.d]="g.ctlPath" class="line line--ctl" />

              <!-- Active Day Guide & Dots -->
              @if (g.points[inspectedDayIndex()]; as activePt) {
                <line
                  [attr.x1]="activePt.x"
                  [attr.x2]="activePt.x"
                  [attr.y1]="g.padTop"
                  [attr.y2]="g.height - g.padBottom"
                  class="guide-line"
                />
                <circle [attr.cx]="activePt.x" [attr.cy]="activePt.ctlY" r="3.5" class="pt pt--ctl" />
                <circle [attr.cx]="activePt.x" [attr.cy]="activePt.atlY" r="3.5" class="pt pt--atl" />
                <circle [attr.cx]="activePt.x" [attr.cy]="activePt.tsbY" r="3.5" class="pt pt--tsb" />
              }

              <!-- Invisible Hit Targets for Hover / Tap -->
              @for (bar of g.tssBars; track bar.dayIndex) {
                <rect
                  [attr.x]="bar.x - 1"
                  [attr.y]="g.padTop"
                  [attr.width]="bar.w + 2"
                  [attr.height]="g.height - g.padTop - g.padBottom"
                  fill="transparent"
                  class="hit-col"
                  (mouseenter)="hoveredDayIndex.set(bar.dayIndex)"
                  (click)="hoveredDayIndex.set(bar.dayIndex)"
                />
              }

              <!-- X Axis Labels -->
              @for (xt of g.xTicks; track xt.label) {
                <text [attr.x]="xt.x" [attr.y]="g.height - 6" class="axis-text axis-text--x">
                  {{ xt.label }}
                </text>
              }
            </svg>
          </div>
        </section>

        <!-- 3. Rolling Windows & Highlights -->
        <section class="panel">
          <h3 class="panel__title">Rolling Volume &amp; Consistency</h3>

          <div class="table-wrap">
            <table class="stats-table">
              <thead>
                <tr>
                  <th>Window</th>
                  <th>Total TSS</th>
                  <th>Avg / Week</th>
                  <th>Avg / Day</th>
                  <th>Duration</th>
                  <th>Workouts</th>
                  <th>Active Days</th>
                </tr>
              </thead>
              <tbody>
                @for (w of [a.windows.last7, a.windows.last28, a.windows.full]; track w.label) {
                  <tr>
                    <td><strong>{{ w.label }}</strong></td>
                    <td><strong>{{ w.totalTss }}</strong></td>
                    <td>{{ w.avgWeeklyTss }} TSS</td>
                    <td>{{ w.avgDailyTss }}</td>
                    <td>{{ formatDuration(w.totalMinutes) }}</td>
                    <td>{{ w.activityCount }}</td>
                    <td>{{ w.activeDays }} / {{ w.days }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          <div class="highlights-grid">
            <div class="hl-chip">
              <span>90d Consistency</span>
              <strong>{{ a.consistencyPercent }}%</strong>
              <em>{{ a.windows.full.activeDays }} of {{ a.days }} days</em>
            </div>
            <div class="hl-chip">
              <span>Current / Best Streak</span>
              <strong>{{ a.currentStreakDays }}d / {{ a.longestStreakDays }}d</strong>
              <em>consecutive active days</em>
            </div>
            <div class="hl-chip">
              <span>Biggest Day</span>
              @if (a.biggestDay; as bd) {
                <strong>{{ bd.tss }} TSS</strong>
                <em>{{ formatShortDate(bd.date) }} · {{ formatDuration(bd.minutes) }}</em>
              } @else {
                <strong>—</strong>
              }
            </div>
            <div class="hl-chip">
              <span>Peak 7-Day Load</span>
              @if (a.biggestWeek; as bw) {
                <strong>{{ bw.tss }} TSS</strong>
                <em>{{ formatShortDate(bw.startDate) }}–{{ formatShortDate(bw.endDate) }} · {{ formatDuration(bw.minutes) }}</em>
              } @else {
                <strong>—</strong>
              }
            </div>
          </div>
        </section>

        <!-- 4. Modality Split & HR Zone Breakdown -->
        <div class="two-col">
          <section class="panel">
            <div class="panel__header">
              <div>
                <h3 class="panel__title">Modality Breakdown</h3>
                <p class="panel__subtitle">Actual Bike / Run / Strength volume &amp; TSS split.</p>
              </div>
              <div class="mini-toggle" role="group" aria-label="Modality window">
                <button
                  type="button"
                  class="seg-btn"
                  [class.seg-btn--active]="modalityWindow() === '90d'"
                  (click)="modalityWindow.set('90d')"
                >
                  90d
                </button>
                <button
                  type="button"
                  class="seg-btn"
                  [class.seg-btn--active]="modalityWindow() === '28d'"
                  (click)="modalityWindow.set('28d')"
                >
                  28d
                </button>
              </div>
            </div>

            @let split = activeBikeRunSplit();
            @if (split.hasData) {
              <div class="split-summary">
                <div class="split-labels">
                  <span class="val--ctl">Bike {{ split.bikePercent }}%</span>
                  <span class="val--tsb">Run {{ split.runPercent }}%</span>
                </div>
                <div class="split-bar">
                  <div class="split-bar__bike" [style.width.%]="split.bikePercent"></div>
                  <div class="split-bar__run" [style.width.%]="split.runPercent"></div>
                </div>
              </div>
            }

            <div class="table-wrap">
              <table class="stats-table">
                <thead>
                  <tr>
                    <th>Modality</th>
                    <th>Sessions</th>
                    <th>Time</th>
                    <th>TSS</th>
                    <th>Endurance %</th>
                  </tr>
                </thead>
                <tbody>
                  @for (m of activeModalities(); track m.modality) {
                    <tr>
                      <td>
                        <span class="mod-pill" [attr.data-mod]="m.modality">{{ m.label }}</span>
                      </td>
                      <td>{{ m.sessions }}</td>
                      <td>{{ formatDuration(m.totalMinutes) }}</td>
                      <td><strong>{{ m.totalTss }}</strong></td>
                      <td>{{ m.modality === 'strength' ? '—' : m.enduranceTssSharePercent + '%' }}</td>
                    </tr>
                  }
                </tbody>
              </table>
            </div>
          </section>

          <section class="panel">
            <div>
              <h3 class="panel__title">HR Time in Zones &amp; TSS Sources</h3>
              <p class="panel__subtitle">
                @if (a.hrZoneActivityCount > 0) {
                  Aggregated across {{ a.hrZoneActivityCount }} activities with Garmin HR zone data.
                } @else {
                  No Garmin HR zone breakdowns found in these activities.
                }
              </p>
            </div>

            @if (a.hrZoneActivityCount > 0) {
              <div class="zone-bars">
                @for (z of a.hrZones; track z.zone) {
                  <div class="zone-row">
                    <span class="zone-row__label">{{ z.label }}</span>
                    <div class="zone-row__track">
                      <div
                        class="zone-row__fill"
                        [attr.data-zone]="z.zone"
                        [style.width.%]="z.percent"
                      ></div>
                    </div>
                    <span class="zone-row__val">{{ z.percent.toFixed(1) }}% ({{ formatDuration(z.minutes) }})</span>
                  </div>
                }
              </div>
            }

            <div class="sources-box">
              <span class="strip-label">TSS Calculation Sources (90d)</span>
              <div class="source-chips">
                <span class="src-chip">Garmin TSS: <strong>{{ a.sourceCounts['garmin-tss'] }}</strong></span>
                <span class="src-chip">hrTSS (HR zones): <strong>{{ a.sourceCounts['hr-zones'] }}</strong></span>
                <span class="src-chip">rTSS (pace): <strong>{{ a.sourceCounts['pace-rtss'] }}</strong></span>
                <span class="src-chip">Garmin Load est: <strong>{{ a.sourceCounts['training-load'] }}</strong></span>
                <span class="src-chip">No TSS / Strength: <strong>{{ a.sourceCounts['none'] }}</strong></span>
              </div>
            </div>
          </section>
        </div>

        <!-- 5. 90-Day Activity Log -->
        <section class="panel">
          <div class="panel__header">
            <div>
              <h3 class="panel__title">Activities ({{ filteredActivities().length }})</h3>
              <p class="panel__subtitle">Resolved TSS and duration for every synced workout in the window.</p>
            </div>
            <div class="log-filters">
              <input
                type="search"
                class="input input--sm log-search"
                placeholder="Search activities..."
                [ngModel]="activitySearch()"
                (ngModelChange)="activitySearch.set($event)"
              />
              <div class="mini-toggle" role="group" aria-label="Filter activities by modality">
                @for (opt of modalityFilters; track opt.value) {
                  <button
                    type="button"
                    class="seg-btn"
                    [class.seg-btn--active]="activityModalityFilter() === opt.value"
                    (click)="activityModalityFilter.set(opt.value)"
                  >
                    {{ opt.label }}
                  </button>
                }
              </div>
            </div>
          </div>

          <div class="table-wrap">
            <table class="stats-table">
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Activity</th>
                  <th>Type</th>
                  <th>Duration</th>
                  <th>TSS</th>
                  <th>Source</th>
                </tr>
              </thead>
              <tbody>
                @for (item of visibleActivities(); track item.activity.activityId) {
                  <tr>
                    <td class="nowrap">{{ formatShortDate(item.activity.date) }}</td>
                    <td><strong>{{ item.activity.activityName }}</strong></td>
                    <td>
                      <span class="mod-pill" [attr.data-mod]="item.activity.modality">
                        {{ item.activity.modality }}
                      </span>
                    </td>
                    <td class="nowrap">{{ formatDuration(item.activity.durationMinutes) }}</td>
                    <td class="nowrap">
                      @if (item.tss !== null) {
                        <strong>{{ item.isEstimated ? '~' : '' }}{{ Math.round(item.tss) }}</strong>
                      } @else {
                        <span class="muted">—</span>
                      }
                    </td>
                    <td class="muted nowrap">{{ formatSource(item.source) }}</td>
                  </tr>
                }
              </tbody>
            </table>
          </div>

          @if (filteredActivities().length > visibleActivities().length) {
            <div class="log-more">
              <button type="button" class="btn btn--ghost btn--sm" (click)="showAllActivities.set(true)">
                Show all {{ filteredActivities().length }} activities
              </button>
            </div>
          }
        </section>
      }
    </div>

    <!-- Garmin Proxy Config Modal -->
    @if (showGarminModal()) {
      <div class="modal-backdrop" (click)="closeGarminModal()">
        <form
          class="modal-dialog garmin-modal"
          role="dialog"
          aria-modal="true"
          aria-label="Garmin Proxy Configuration"
          (click)="$event.stopPropagation()"
          (ngSubmit)="saveGarminAndPull()"
        >
          <div class="modal-head">
            <div>
              <h2>Garmin Connect Proxy</h2>
              <p>
                Configure your Garmin proxy address and shared secret. Also editable in
                <a class="inline-link" routerLink="/settings/sync" (click)="closeGarminModal()"
                  >Settings → Cloud Sync</a
                >.
              </p>
            </div>
            <button type="button" class="btn btn--ghost btn--sm" (click)="closeGarminModal()">×</button>
          </div>

          <label class="field">
            <span class="field__label">Proxy Address</span>
            <input
              type="url"
              class="input"
              name="garminProxyUrl"
              placeholder="https://garmin-proxy.example.com"
              [ngModel]="garminProxyUrlDraft()"
              (ngModelChange)="garminProxyUrlDraft.set($event)"
            />
          </label>

          <label class="field">
            <span class="field__label">Shared Secret</span>
            <input
              type="password"
              class="input"
              name="garminSharedSecret"
              autocomplete="off"
              placeholder="Shared secret sent as Authorization: Bearer <secret>"
              [ngModel]="garminSecretDraft()"
              (ngModelChange)="garminSecretDraft.set($event)"
            />
          </label>

          <div class="modal-actions">
            <button type="button" class="btn btn--ghost btn--sm" (click)="closeGarminModal()">
              Cancel
            </button>
            <button
              type="submit"
              class="btn btn--primary btn--sm"
              [disabled]="
                !garminProxyUrlDraft().trim() ||
                !garminSecretDraft().trim() ||
                garmin.isSyncingHistory()
              "
            >
              {{ garmin.isSyncingHistory() ? 'Pulling…' : 'Save & Pull 90 Days' }}
            </button>
          </div>
        </form>
      </div>
    }
  `,
  styles: [
    `
      .load-page {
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

      .controls-strip {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
        flex-wrap: wrap;
        padding-top: 8px;
        border-top: 1px solid var(--border-subtle);
      }

      .seed-group {
        display: flex;
        align-items: center;
        gap: 5px;
        flex-wrap: wrap;
      }

      .strip-label {
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-muted);
      }

      .seg-btn {
        min-height: 1.8rem;
        padding: 0.2rem 0.55rem;
        border-radius: var(--radius-sm);
        border: 1px solid var(--border-subtle);
        background: var(--bg-surface-elevated);
        color: var(--text-secondary);
        font-size: 0.72rem;
        font-weight: 600;
        cursor: pointer;

        &--active {
          background: var(--accent-primary-soft);
          border-color: var(--accent-primary);
          color: var(--accent-primary);
        }
      }

      .seed-input-wrap {
        display: inline-flex;
        align-items: center;
        gap: 5px;
        font-size: 0.72rem;
        color: var(--text-secondary);
      }

      .seed-input {
        width: 4.5rem;
      }

      .sync-meta {
        font-size: 0.72rem;
        color: var(--text-muted);
        font-variant-numeric: tabular-nums;
      }

      .banner {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 8px 11px;
        border-radius: var(--radius-sm);
        font-size: 0.76rem;
        font-weight: 600;

        &--ok {
          background: var(--accent-endurance-soft);
          border: 1px solid rgba(16, 185, 129, 0.35);
          color: #6ee7b7;
        }

        &--error {
          background: rgba(244, 63, 94, 0.14);
          border: 1px solid rgba(244, 63, 94, 0.38);
          color: #fda4af;
        }
      }

      .banner-close {
        background: none;
        border: none;
        color: inherit;
        font-size: 1rem;
        cursor: pointer;
      }

      .empty-title {
        font-size: 0.95rem;
        font-weight: 700;
        color: var(--text-primary);
      }

      .empty-sub {
        margin-top: 6px;
        max-width: 520px;
        margin-inline: auto;
        line-height: 1.45;
      }

      .empty-actions {
        margin-top: 14px;
        display: flex;
        justify-content: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      /* KPI Cards */
      .kpi-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;

        @media (min-width: 720px) {
          grid-template-columns: repeat(3, minmax(0, 1fr));
        }

        @media (min-width: 1040px) {
          grid-template-columns: repeat(6, minmax(0, 1fr));
        }
      }

      .kpi-card {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
        border-top: 3px solid var(--border-strong);
        font-variant-numeric: tabular-nums;

        &--ctl {
          border-top-color: var(--accent-primary);

          .kpi-value {
            color: var(--accent-primary);
          }
        }

        &--atl {
          border-top-color: var(--accent-strength);

          .kpi-value {
            color: var(--accent-strength);
          }
        }

        &--tsb {
          border-top-color: var(--accent-endurance);

          .kpi-value {
            color: var(--accent-endurance);
          }
        }
      }

      .kpi-label {
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        color: var(--text-muted);
      }

      .kpi-value {
        font-size: 1.45rem;
        font-weight: 800;
        line-height: 1.15;
        color: var(--text-primary);
      }

      .kpi-sub {
        font-size: 0.72rem;
        color: var(--text-secondary);
      }

      .kpi-meta {
        margin-top: auto;
        padding-top: 4px;
        font-size: 0.66rem;
        color: var(--text-muted);
      }

      .status-pill {
        width: fit-content;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 0.66rem;
        font-weight: 700;
        background: rgba(148, 163, 184, 0.15);
        color: var(--text-secondary);

        &[data-tone='fresh'],
        &[data-tone='sweet'] {
          background: var(--accent-endurance-soft);
          color: var(--accent-endurance);
        }

        &[data-tone='optimal'] {
          background: var(--accent-primary-soft);
          color: var(--accent-primary);
        }

        &[data-tone='caution'],
        &[data-tone='detraining'] {
          background: var(--accent-strength-soft);
          color: var(--accent-strength);
        }

        &[data-tone='high'] {
          background: rgba(244, 63, 94, 0.16);
          color: #fb7185;
        }
      }

      /* Chart */
      .chart-legend {
        display: flex;
        align-items: center;
        gap: 10px;
        flex-wrap: wrap;
        font-size: 0.72rem;
        color: var(--text-secondary);
      }

      .leg {
        display: inline-flex;
        align-items: center;
        gap: 5px;
      }

      .dot {
        display: inline-block;
        width: 8px;
        height: 8px;
        border-radius: 50%;

        &--ctl {
          background: var(--accent-primary);
        }
        &--atl {
          background: var(--accent-strength);
        }
        &--tsb {
          background: var(--accent-endurance);
        }
        &--tss {
          background: rgba(148, 163, 184, 0.45);
          border-radius: 2px;
        }
      }

      .inspect-bar {
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 6px 12px;
        padding: 7px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-size: 0.76rem;
        font-variant-numeric: tabular-nums;
      }

      .val--ctl {
        color: var(--accent-primary);
        font-weight: 700;
      }

      .val--atl {
        color: var(--accent-strength);
        font-weight: 700;
      }

      .val--tsb {
        color: var(--accent-endurance);
        font-weight: 700;
      }

      .muted {
        color: var(--text-muted);
      }

      .chart-wrap {
        width: 100%;
        overflow-x: auto;
      }

      .pmc-svg {
        width: 100%;
        min-width: 480px;
        height: auto;
        display: block;
      }

      .grid-line {
        stroke: rgba(148, 163, 184, 0.14);
        stroke-width: 1;
      }

      .zero-line {
        stroke: rgba(148, 163, 184, 0.42);
        stroke-width: 1;
        stroke-dasharray: 4 3;
      }

      .guide-line {
        stroke: rgba(248, 250, 252, 0.3);
        stroke-width: 1;
        stroke-dasharray: 3 3;
      }

      .axis-text {
        fill: #64748b;
        font-size: 10px;
        font-variant-numeric: tabular-nums;

        &--y {
          text-anchor: end;
        }

        &--x {
          text-anchor: middle;
        }
      }

      .tss-bar {
        fill: rgba(148, 163, 184, 0.25);

        &--active {
          fill: rgba(56, 189, 248, 0.55);
        }
      }

      .line {
        fill: none;
        stroke-width: 2.1;
        stroke-linecap: round;
        stroke-linejoin: round;

        &--ctl {
          stroke: #38bdf8;
        }
        &--atl {
          stroke: #f97316;
        }
        &--tsb {
          stroke: #10b981;
          stroke-width: 1.7;
        }
      }

      .pt {
        stroke: #0b0f17;
        stroke-width: 1.5;

        &--ctl {
          fill: #38bdf8;
        }
        &--atl {
          fill: #f97316;
        }
        &--tsb {
          fill: #10b981;
        }
      }

      .hit-col {
        cursor: crosshair;
      }

      /* Tables & Breakdowns */
      .table-wrap {
        width: 100%;
        overflow-x: auto;
      }

      .stats-table {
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
          font-size: 0.67rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted);
          white-space: nowrap;
        }

        tbody tr:last-child td {
          border-bottom: none;
        }
      }

      .nowrap {
        white-space: nowrap;
      }

      .highlights-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;

        @media (min-width: 720px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .hl-chip {
        display: flex;
        flex-direction: column;
        gap: 2px;
        padding: 10px 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-variant-numeric: tabular-nums;

        span {
          font-size: 0.68rem;
          color: var(--text-muted);
          text-transform: uppercase;
          font-weight: 700;
        }

        strong {
          font-size: 1rem;
          color: var(--text-primary);
        }

        em {
          font-style: normal;
          font-size: 0.7rem;
          color: var(--text-secondary);
        }
      }

      .two-col {
        display: grid;
        grid-template-columns: 1fr;
        gap: 14px;

        @media (min-width: 820px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .mini-toggle {
        display: inline-flex;
        gap: 4px;
        flex-wrap: wrap;
      }

      .split-summary {
        display: flex;
        flex-direction: column;
        gap: 5px;
      }

      .split-labels {
        display: flex;
        justify-content: space-between;
        font-size: 0.76rem;
      }

      .split-bar {
        display: flex;
        height: 9px;
        border-radius: 999px;
        overflow: hidden;
        background: var(--bg-app);
      }

      .split-bar__bike {
        background: var(--accent-primary);
      }

      .split-bar__run {
        background: var(--accent-endurance);
      }

      .mod-pill {
        display: inline-block;
        padding: 2px 7px;
        border-radius: 999px;
        font-size: 0.68rem;
        font-weight: 700;
        text-transform: capitalize;
        background: rgba(148, 163, 184, 0.16);
        color: var(--text-secondary);

        &[data-mod='bike'] {
          background: var(--accent-primary-soft);
          color: var(--accent-primary);
        }

        &[data-mod='run'] {
          background: var(--accent-endurance-soft);
          color: var(--accent-endurance);
        }

        &[data-mod='strength'] {
          background: var(--accent-strength-soft);
          color: var(--accent-strength);
        }
      }

      /* HR Zones */
      .zone-bars {
        display: flex;
        flex-direction: column;
        gap: 7px;
      }

      .zone-row {
        display: grid;
        grid-template-columns: 6.2rem 1fr auto;
        align-items: center;
        gap: 8px;
        font-size: 0.74rem;
        font-variant-numeric: tabular-nums;
      }

      .zone-row__label {
        color: var(--text-secondary);
        font-weight: 600;
        white-space: nowrap;
      }

      .zone-row__track {
        height: 9px;
        border-radius: 999px;
        background: var(--bg-app);
        overflow: hidden;
      }

      .zone-row__fill {
        height: 100%;
        border-radius: 999px;

        &[data-zone='1'] {
          background: #64748b;
        }
        &[data-zone='2'] {
          background: #38bdf8;
        }
        &[data-zone='3'] {
          background: #10b981;
        }
        &[data-zone='4'] {
          background: #f59e0b;
        }
        &[data-zone='5'] {
          background: #f43f5e;
        }
      }

      .zone-row__val {
        color: var(--text-secondary);
        white-space: nowrap;
      }

      .sources-box {
        display: flex;
        flex-direction: column;
        gap: 6px;
        padding-top: 8px;
        border-top: 1px solid var(--border-subtle);
      }

      .source-chips {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
      }

      .src-chip {
        padding: 3px 8px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-size: 0.7rem;
        color: var(--text-secondary);

        strong {
          color: var(--text-primary);
        }
      }

      /* Activity Log Filters */
      .log-filters {
        display: flex;
        align-items: center;
        gap: 8px;
        flex-wrap: wrap;
      }

      .log-search {
        width: 11rem;
      }

      .log-more {
        display: flex;
        justify-content: center;
      }

      /* Modal */
      .garmin-modal {
        max-width: 500px;
      }

      .modal-head {
        display: flex;
        align-items: flex-start;
        justify-content: space-between;
        gap: 10px;

        h2 {
          font-size: 1rem;
          font-weight: 700;
        }

        p {
          margin-top: 4px;
          font-size: 0.74rem;
          color: var(--text-secondary);
          line-height: 1.4;
        }
      }

      .inline-link {
        color: var(--accent-primary);
        text-decoration: underline;
      }

      .modal-actions {
        display: flex;
        justify-content: flex-end;
        gap: 8px;
        padding-top: 8px;
        border-top: 1px solid var(--border-subtle);
      }
    `,
  ],
})
export class ToolsTrainingLoadComponent {
  protected readonly garmin = inject(GarminConnectService);
  private readonly settingsService = inject(TrainingSettingsService);
  private readonly atpState = inject(AtpStateService);
  protected readonly Math = Math;

  protected readonly history = this.garmin.history90d;
  protected readonly hasHistory = computed(() => this.history() !== null);

  protected readonly seedMode = signal<PmcSeedMode>('auto-14d');
  protected readonly customSeedCtl = signal<number>(45);
  protected readonly modalityWindow = signal<'90d' | '28d'>('90d');
  protected readonly hoveredDayIndex = signal<number | null>(null);
  protected readonly applyBanner = signal<string | null>(null);

  protected readonly activitySearch = signal('');
  protected readonly activityModalityFilter = signal<'all' | WorkoutModality | 'other'>('all');
  protected readonly showAllActivities = signal(false);

  protected readonly showGarminModal = signal(false);
  protected readonly garminProxyUrlDraft = signal(this.garmin.config().proxyUrl);
  protected readonly garminSecretDraft = signal(this.garmin.config().sharedSecret);

  protected readonly modalityFilters: readonly {
    value: 'all' | WorkoutModality | 'other';
    label: string;
  }[] = [
    { value: 'all', label: 'All' },
    { value: 'bike', label: 'Bike' },
    { value: 'run', label: 'Run' },
    { value: 'strength', label: 'Strength' },
    { value: 'other', label: 'Other' },
  ];

  protected readonly analytics = computed<GarminPmcAnalytics>(() => {
    const hist = this.history();
    return computeGarminPmcAnalytics(hist?.activities ?? [], this.settingsService.settings(), {
      endDate: hist?.endDate,
      days: 90,
      seedMode: this.seedMode(),
      customSeedCtl: this.customSeedCtl(),
      customSeedAtl: this.customSeedCtl(),
    });
  });

  protected readonly inspectedDayIndex = computed(() => {
    const series = this.analytics().dailySeries;
    const hovered = this.hoveredDayIndex();
    if (hovered !== null && hovered >= 0 && hovered < series.length) {
      return hovered;
    }
    return Math.max(0, series.length - 1);
  });

  protected readonly inspectedPoint = computed<DailyPmcPoint | null>(() => {
    const series = this.analytics().dailySeries;
    return series[this.inspectedDayIndex()] ?? null;
  });

  protected readonly activeModalities = computed(() =>
    this.modalityWindow() === '28d'
      ? this.analytics().modalities28d
      : this.analytics().modalities90d,
  );

  protected readonly activeBikeRunSplit = computed(() =>
    this.modalityWindow() === '28d'
      ? this.analytics().bikeRunSplit28d
      : this.analytics().bikeRunSplit90d,
  );

  protected readonly filteredActivities = computed(() => {
    const q = this.activitySearch().trim().toLowerCase();
    const mod = this.activityModalityFilter();
    return this.analytics().activitiesInWindow.filter((item) => {
      if (mod !== 'all' && item.activity.modality !== mod) return false;
      if (!q) return true;
      return (
        item.activity.activityName.toLowerCase().includes(q) ||
        item.activity.date.includes(q) ||
        item.activity.rawTypeKey.toLowerCase().includes(q)
      );
    });
  });

  protected readonly visibleActivities = computed(() => {
    const all = this.filteredActivities();
    return this.showAllActivities() ? all : all.slice(0, 25);
  });

  protected readonly chartGeom = computed<ChartGeometry>(() => {
    const width = 760;
    const height = 240;
    const padLeft = 38;
    const padRight = 14;
    const padTop = 14;
    const padBottom = 26;
    const plotW = width - padLeft - padRight;
    const plotH = height - padTop - padBottom;

    const series = this.analytics().dailySeries;
    const n = Math.max(1, series.length);

    let minVal = -15;
    let maxVal = 40;
    let maxDailyTss = 60;

    for (const pt of series) {
      if (pt.ctl > maxVal) maxVal = pt.ctl;
      if (pt.atl > maxVal) maxVal = pt.atl;
      if (pt.tsb > maxVal) maxVal = pt.tsb;
      if (pt.tsb < minVal) minVal = pt.tsb;
      if (pt.dailyTss > maxDailyTss) maxDailyTss = pt.dailyTss;
    }

    minVal = Math.floor(minVal / 10) * 10 - 5;
    maxVal = Math.ceil(maxVal / 10) * 10 + 5;
    const span = Math.max(10, maxVal - minVal);

    const xFor = (i: number) => padLeft + (n === 1 ? plotW / 2 : (i / (n - 1)) * plotW);
    const yFor = (val: number) => padTop + ((maxVal - val) / span) * plotH;

    const zeroY = yFor(0);
    const barW = Math.max(2, plotW / n - 1.5);
    const maxBarH = plotH * 0.45;

    const points = series.map((pt, i) => ({
      dayIndex: i,
      x: Math.round(xFor(i) * 10) / 10,
      ctlY: Math.round(yFor(pt.ctl) * 10) / 10,
      atlY: Math.round(yFor(pt.atl) * 10) / 10,
      tsbY: Math.round(yFor(pt.tsb) * 10) / 10,
    }));

    const buildPath = (key: 'ctlY' | 'atlY' | 'tsbY') =>
      points
        .map((p, idx) => `${idx === 0 ? 'M' : 'L'}${p.x},${p[key]}`)
        .join(' ');

    const tssBars = series.map((pt, i) => {
      const h = pt.dailyTss > 0 ? Math.max(2, (pt.dailyTss / maxDailyTss) * maxBarH) : 0;
      const cx = xFor(i);
      return {
        dayIndex: i,
        x: Math.round((cx - barW / 2) * 10) / 10,
        y: Math.round((padTop + plotH - h) * 10) / 10,
        w: Math.round(barW * 10) / 10,
        h: Math.round(h * 10) / 10,
      };
    });

    const step = span <= 60 ? 15 : span <= 120 ? 25 : 40;
    const yTicks: { value: number; y: number }[] = [];
    const firstTick = Math.ceil(minVal / step) * step;
    for (let v = firstTick; v <= maxVal; v += step) {
      yTicks.push({ value: v, y: Math.round(yFor(v) * 10) / 10 });
    }

    const xTicks: { label: string; x: number }[] = [];
    const labelStep = Math.max(1, Math.floor((n - 1) / 5));
    for (let i = 0; i < n; i += labelStep) {
      xTicks.push({ label: this.formatShortDate(series[i].date), x: Math.round(xFor(i) * 10) / 10 });
    }
    if (n > 1 && (n - 1) % labelStep > labelStep / 2) {
      xTicks.push({
        label: this.formatShortDate(series[n - 1].date),
        x: Math.round(xFor(n - 1) * 10) / 10,
      });
    }

    return {
      width,
      height,
      padLeft,
      padRight,
      padTop,
      padBottom,
      ctlPath: buildPath('ctlY'),
      atlPath: buildPath('atlY'),
      tsbPath: buildPath('tsbY'),
      zeroY: Math.round(zeroY * 10) / 10,
      yTicks,
      xTicks,
      tssBars,
      points,
    };
  });

  protected async onPull90DaysClick(): Promise<void> {
    if (!this.garmin.isConfigured()) {
      this.openGarminModal();
      return;
    }
    this.showAllActivities.set(false);
    await this.garmin.syncLast90Days(90);
  }

  protected applyToAtp(): void {
    const a = this.analytics();
    const ctl = Math.round(a.currentCtl * 10) / 10;
    const atl = Math.round(a.currentAtl * 10) / 10;
    this.atpState.updateConfig({ initialCtl: ctl, initialAtl: atl });
    this.applyBanner.set(
      `Applied CTL ${ctl} & ATL ${atl} (TSB ${this.formatSigned(a.currentTsb)}) to your ATP configuration.`,
    );
  }

  protected openGarminModal(): void {
    const cfg = this.garmin.config();
    this.garminProxyUrlDraft.set(cfg.proxyUrl);
    this.garminSecretDraft.set(cfg.sharedSecret);
    this.showGarminModal.set(true);
  }

  protected closeGarminModal(): void {
    this.showGarminModal.set(false);
  }

  protected async saveGarminAndPull(): Promise<void> {
    const url = this.garminProxyUrlDraft().trim();
    const secret = this.garminSecretDraft().trim();
    if (!url || !secret) return;
    this.garmin.saveProxyConfig(url, secret);
    this.showGarminModal.set(false);
    this.showAllActivities.set(false);
    await this.garmin.syncLast90Days(90);
  }

  protected onEscape(): void {
    if (this.showGarminModal()) {
      this.closeGarminModal();
    }
  }

  protected rampRateHint(delta: number): string {
    if (delta > 8) return 'Aggressive ramp (>8/wk)';
    if (delta >= 3) return 'Optimal build (3–7/wk)';
    if (delta >= -2) return 'Maintenance / steady';
    return 'Tapering / recovery';
  }

  protected formatSigned(val: number): string {
    const rounded = Math.round(val * 10) / 10;
    return rounded > 0 ? `+${rounded}` : `${rounded}`;
  }

  protected formatDuration(totalMinutes: number): string {
    const mins = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  }

  protected formatShortDate(iso: string): string {
    const date = new Date(`${iso}T00:00:00Z`);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  protected formatTimestamp(iso: string): string {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return iso;
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  }

  protected formatSource(source: Parameters<typeof formatTssSourceLabel>[0]): string {
    return formatTssSourceLabel(source);
  }
}
