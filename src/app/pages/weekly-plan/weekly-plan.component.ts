import { Component, computed, effect, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { addDays } from '../../core/atp/atp-calculator';
import { AtpWeekPlan } from '../../core/atp/atp.models';
import { AtpStateService } from '../../core/atp/atp-state.service';
import { GarminConnectService } from '../../core/garmin/garmin-connect.service';
import {
  GarminActivityRecord,
  MatchedWorkoutGarminResult,
  formatTssSourceLabel,
  getTodayLocalIso,
  matchWorkoutWithGarmin,
  pickDefaultWeekStartDate,
  resolveActivityTss,
} from '../../core/garmin/garmin-sync.models';
import {
  IntervalDurationsMinutes,
  IntervalRecoveryMinutes,
  WORKOUT_CAP_DEFINITIONS,
  WorkoutSlotId,
  ZoneDistributionPercents,
  ZoneIntensityPercents,
} from '../../core/settings/training-settings.models';
import { TrainingSettingsService } from '../../core/settings/training-settings.service';
import { generateWeeklyPlan } from '../../core/weekly-plan/weekly-plan-generator';
import { PlannedDay, PlannedWorkout, WeeklySchedule } from '../../core/weekly-plan/weekly-plan.models';

interface SelectableWeekOption {
  startDate: string;
  weekNumber: number;
  label: string;
  weekPlan: Pick<
    AtpWeekPlan,
    'weekNumber' | 'startDate' | 'endDate' | 'isRecoveryWeek' | 'plannedWeeklyTss' | 'events' | 'eventTssTotal'
  >;
}

const SELECTED_WEEK_STORAGE_KEY = 'hybrid-athlete.weekly-plan.selected-week.v1';

function loadSelectedWeekStartDate(): string {
  try {
    return localStorage.getItem(SELECTED_WEEK_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

@Component({
  selector: 'app-weekly-plan',
  standalone: true,
  imports: [FormsModule, RouterLink],
  templateUrl: './weekly-plan.component.html',
  styleUrl: './weekly-plan.component.scss',
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class WeeklyPlanComponent {
  private readonly atpState = inject(AtpStateService);
  private readonly settingsService = inject(TrainingSettingsService);
  protected readonly garmin = inject(GarminConnectService);

  protected readonly workoutCapDefs = WORKOUT_CAP_DEFINITIONS;
  protected readonly modalityPresets: readonly { label: string; bike: number }[] = [
    { label: 'Bike Only', bike: 100 },
    { label: '80/20', bike: 80 },
    { label: '60/40', bike: 60 },
    { label: '50/50', bike: 50 },
    { label: '20/80', bike: 20 },
    { label: 'Run Only', bike: 0 },
  ];
  protected readonly settings = this.settingsService.settings;
  protected readonly showConfigPanel = signal(false);

  // Garmin proxy pop-in state
  protected readonly showGarminModal = signal(false);
  protected readonly garminProxyUrlDraft = signal(this.garmin.config().proxyUrl);
  protected readonly garminSecretDraft = signal(this.garmin.config().sharedSecret);

  protected readonly hasAtpWeeks = computed(() => this.atpState.plan().weeks.length > 0);

  protected readonly weekOptions = computed<SelectableWeekOption[]>(() => {
    const atpWeeks = this.atpState.plan().weeks;
    if (atpWeeks.length > 0) {
      return atpWeeks.map((wk) => {
        const flags: string[] = [];
        if (wk.isRecoveryWeek) flags.push('Recovery');
        if (wk.events.length > 0) {
          flags.push(wk.events.map((e) => `${e.event.priority}: ${e.event.name}`).join(', '));
        }
        const suffix = flags.length > 0 ? ` · ${flags.join(' · ')}` : '';
        return {
          startDate: wk.startDate,
          weekNumber: wk.weekNumber,
          label: `Wk ${wk.weekNumber} · ${this.formatDateOption(wk.startDate)} (${wk.plannedWeeklyTss} TSS${suffix})`,
          weekPlan: wk,
        };
      });
    }

    const baseStart = this.atpState.config().startDate;
    return Array.from({ length: 8 }, (_, idx) => {
      const startDate = addDays(baseStart, idx * 7);
      const endDate = addDays(startDate, 6);
      const weekNumber = idx + 1;
      const isRecoveryWeek = weekNumber % 4 === 0;
      const plannedWeeklyTss = isRecoveryWeek ? 300 : 480;
      return {
        startDate,
        weekNumber,
        label: `Wk ${weekNumber} · ${this.formatDateOption(startDate)} (Default ${plannedWeeklyTss} TSS${isRecoveryWeek ? ' · Recovery' : ''})`,
        weekPlan: {
          weekNumber,
          startDate,
          endDate,
          isRecoveryWeek,
          plannedWeeklyTss,
          events: [],
          eventTssTotal: 0,
        },
      };
    });
  });

  protected readonly defaultWeekStartDate = computed(() => {
    const options = this.weekOptions();
    return pickDefaultWeekStartDate(
      options.map((o) => ({ startDate: o.weekPlan.startDate, endDate: o.weekPlan.endDate })),
      getTodayLocalIso(),
    );
  });

  protected readonly selectedStartDate = signal<string>(loadSelectedWeekStartDate());

  protected readonly selectedOptionIndex = computed(() => {
    const options = this.weekOptions();
    const current = this.selectedStartDate();
    const idx = options.findIndex((o) => o.startDate === current);
    if (idx >= 0) return idx;
    const defIdx = options.findIndex((o) => o.startDate === this.defaultWeekStartDate());
    return defIdx >= 0 ? defIdx : 0;
  });

  protected readonly selectedOption = computed<SelectableWeekOption>(() => {
    const options = this.weekOptions();
    return options[this.selectedOptionIndex()] ?? options[0];
  });

  protected readonly schedule = computed<WeeklySchedule>(() =>
    generateWeeklyPlan(this.selectedOption().weekPlan, this.settings()),
  );

  protected readonly weekGarminActivities = computed<GarminActivityRecord[]>(() =>
    this.garmin.getActivitiesForWeek(this.schedule().startDate),
  );

  protected readonly weeklyCompletedTss = computed<{
    total: number;
    hasData: boolean;
    hasEstimated: boolean;
    status: 'on-target' | 'off-target';
  }>(() => {
    const acts = this.weekGarminActivities();
    const settings = this.settings();
    const resolved = acts
      .map((a) => resolveActivityTss(a, settings))
      .filter((r) => r.tss !== null);
    const total = Math.round(resolved.reduce((sum, r) => sum + (r.tss ?? 0), 0));
    const target = this.schedule().scheduledTrainingTss;
    const offByMoreThan20 = target > 0 && Math.abs(total - target) / target > 0.2;
    return {
      total,
      hasData: acts.length > 0,
      hasEstimated: resolved.some((r) => r.isEstimated),
      status: offByMoreThan20 ? 'off-target' : 'on-target',
    };
  });

  constructor() {
    effect(() => {
      const options = this.weekOptions();
      const current = this.selectedStartDate();
      if (options.length > 0 && !options.some((o) => o.startDate === current)) {
        this.selectedStartDate.set(this.defaultWeekStartDate() || options[0].startDate);
      }
    });

    effect(() => {
      const current = this.selectedStartDate();
      if (!current) return;
      try {
        localStorage.setItem(SELECTED_WEEK_STORAGE_KEY, current);
      } catch {
        // Ignore storage errors
      }
    });
  }

  protected onSelectStartDate(startDate: string): void {
    this.selectedStartDate.set(startDate);
  }

  protected jumpToCurrentWeek(): void {
    const target = this.defaultWeekStartDate();
    if (target) {
      this.selectedStartDate.set(target);
    }
  }

  protected stepWeek(delta: -1 | 1): void {
    const options = this.weekOptions();
    const nextIdx = this.selectedOptionIndex() + delta;
    if (nextIdx >= 0 && nextIdx < options.length) {
      this.selectedStartDate.set(options[nextIdx].startDate);
    }
  }

  // --- Garmin Proxy Sync ---
  protected async onSyncGarminClick(): Promise<void> {
    if (!this.garmin.isConfigured()) {
      this.openGarminModal();
      return;
    }
    const sched = this.schedule();
    await this.garmin.syncWeek(sched.startDate, sched.endDate);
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

  protected async saveGarminAndSync(): Promise<void> {
    const url = this.garminProxyUrlDraft().trim();
    const secret = this.garminSecretDraft().trim();
    if (!url || !secret) return;
    this.garmin.saveProxyConfig(url, secret);
    this.showGarminModal.set(false);
    const sched = this.schedule();
    await this.garmin.syncWeek(sched.startDate, sched.endDate);
  }

  protected clearGarminConfig(): void {
    this.garmin.clearProxyConfig();
    this.garminProxyUrlDraft.set('');
    this.garminSecretDraft.set('');
    this.showGarminModal.set(false);
  }

  protected getGarminMatch(
    dayDate: string,
    workout: PlannedWorkout,
  ): MatchedWorkoutGarminResult | null {
    return matchWorkoutWithGarmin(
      dayDate,
      workout.modality,
      workout.plannedTss,
      this.weekGarminActivities(),
      this.settings(),
    );
  }

  protected getActivityDisplayTss(activity: GarminActivityRecord): {
    tss: number | null;
    isEstimated: boolean;
  } {
    const r = resolveActivityTss(activity, this.settings());
    return {
      tss: r.tss !== null ? Math.round(r.tss) : null,
      isEstimated: r.isEstimated,
    };
  }

  protected getUnmatchedActivitiesForDay(day: PlannedDay): GarminActivityRecord[] {
    const plannedModalities = new Set(day.workouts.map((w) => w.modality));
    return this.weekGarminActivities().filter(
      (a) => a.date === day.date && (a.modality === 'other' || !plannedModalities.has(a.modality)),
    );
  }

  protected formatMatchTooltip(match: MatchedWorkoutGarminResult): string {
    const settings = this.settings();
    return match.activities
      .map((a) => {
        const res = resolveActivityTss(a, settings);
        const tssText =
          res.tss !== null
            ? `${res.isEstimated ? '~' : ''}${Math.round(res.tss)} TSS (${formatTssSourceLabel(res.source)})`
            : 'no TSS';
        return `${a.activityName} (${a.durationMinutes}m · ${tssText})`;
      })
      .join('\n');
  }

  protected onEscape(): void {
    if (this.showGarminModal()) {
      this.closeGarminModal();
    }
  }

  // --- Config Drawer ---
  protected toggleConfigPanel(): void {
    this.showConfigPanel.update((v) => !v);
  }

  protected updateCap(slotId: WorkoutSlotId, minutes: number): void {
    if (Number.isFinite(minutes)) {
      this.settingsService.setWorkoutMaxLength(slotId, minutes);
    }
  }

  protected updateZoneIntensity(key: keyof ZoneIntensityPercents, value: number): void {
    if (Number.isFinite(value) && value >= 40 && value <= 150) {
      this.settingsService.updateZoneIntensities({ [key]: Math.round(value) });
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

  protected updateZoneDistribution(key: keyof ZoneDistributionPercents, value: number): void {
    if (Number.isFinite(value) && value >= 0 && value <= 100) {
      this.settingsService.updateZoneDistribution({ [key]: Math.round(value) });
    }
  }

  protected setBikeShare(bikePercent: number): void {
    if (Number.isFinite(bikePercent)) {
      this.settingsService.setModalityDistribution(bikePercent);
    }
  }

  protected setRunShare(runPercent: number): void {
    if (Number.isFinite(runPercent)) {
      this.settingsService.setModalityDistribution(100 - runPercent);
    }
  }

  protected modalityModeHint(): string {
    const { bike, run } = this.settings().modalityDistribution;
    if (run === 0) {
      return 'Cycling only — no run workouts; all quality workouts move to Bike.';
    }
    if (bike === 0) {
      return 'Running only — no bike workouts; all quality workouts move to Run.';
    }
    if (run < 25) {
      return 'Bike-focused — Run < 25%, so Tempo, Threshold, and VO2 Max all move to Bike.';
    }
    if (bike < 25) {
      return 'Run-focused — Bike < 25%, so Tempo, Threshold, and VO2 Max all move to Run.';
    }
    return 'Hybrid — Threshold & VO2 Max alternate between Run and Bike; Tempo goes on the higher modality.';
  }

  protected resetDefaults(): void {
    this.settingsService.resetAllSettings();
  }

  protected formatDuration(totalMinutes: number): string {
    const mins = Math.max(0, Math.round(totalMinutes));
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  }

  protected formatDayDate(iso: string): string {
    const date = new Date(`${iso}T00:00:00Z`);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  private formatDateOption(iso: string): string {
    const date = new Date(`${iso}T00:00:00Z`);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }
}
