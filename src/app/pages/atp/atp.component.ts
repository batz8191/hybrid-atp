import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import {
  addDays,
  estimateTssFromRpe,
  getRpeLabel,
  snapToPriorMonday,
} from '../../core/atp/atp-calculator';
import { AtpEvent, EventPriority } from '../../core/atp/atp.models';
import { AtpStateService } from '../../core/atp/atp-state.service';
import { AtpChartComponent } from './atp-chart/atp-chart.component';

interface EventFormState {
  name: string;
  date: string;
  priority: EventPriority;
  hours: number;
  minutes: number;
  rpe: number;
  targetCtl: number;
}

@Component({
  selector: 'app-atp',
  standalone: true,
  imports: [FormsModule, AtpChartComponent],
  templateUrl: './atp.component.html',
  styleUrl: './atp.component.scss',
})
export class AtpComponent {
  private readonly atpState = inject(AtpStateService);

  protected readonly config = this.atpState.config;
  protected readonly plan = this.atpState.plan;

  protected readonly recoveryPresets = [55, 65, 75] as const;
  protected readonly priorities: readonly EventPriority[] = ['A', 'B', 'C'];

  protected readonly isFormOpen = signal(false);
  protected readonly editingEventId = signal<string | null>(null);
  protected readonly startDateAdjustedNote = signal<string | null>(null);

  protected readonly form = signal<EventFormState>(this.createBlankForm());

  protected readonly formDurationMinutes = computed(() => {
    const f = this.form();
    return Math.max(0, (Number(f.hours) || 0) * 60 + (Number(f.minutes) || 0));
  });

  protected readonly formEstimatedTss = computed(() =>
    estimateTssFromRpe(this.form().rpe, this.formDurationMinutes()),
  );

  protected readonly formRpeLabel = computed(() => getRpeLabel(this.form().rpe));

  protected readonly adjustedEvents = computed(() =>
    this.plan().eventSummaries.filter(
      (s) => s.status === 'adjusted-tsb' || s.status === 'adjusted-decay',
    ),
  );

  protected onStartDateChange(value: string, inputEl?: HTMLInputElement): void {
    if (!value) return;
    const monday = snapToPriorMonday(value);
    if (monday !== value) {
      this.startDateAdjustedNote.set(`Adjusted to prior Monday (${monday})`);
      if (inputEl) {
        inputEl.value = monday;
      }
    } else {
      this.startDateAdjustedNote.set(null);
    }
    this.atpState.updateConfig({ startDate: monday });
  }

  protected onInitialCtlChange(value: number): void {
    if (Number.isFinite(value)) {
      this.atpState.updateConfig({ initialCtl: Math.max(0, value) });
    }
  }

  protected onInitialAtlChange(value: number): void {
    if (Number.isFinite(value)) {
      this.atpState.updateConfig({ initialAtl: Math.max(0, value) });
    }
  }

  protected onInitialTsbChange(value: number): void {
    if (Number.isFinite(value)) {
      this.atpState.updateConfig({ initialTsb: value });
    }
  }

  protected onRecoveryPercentChange(value: number): void {
    if (Number.isFinite(value)) {
      this.atpState.updateConfig({
        recoveryWeekPercent: Math.min(100, Math.max(20, value)),
      });
    }
  }

  protected onMinTsbChange(value: number): void {
    if (Number.isFinite(value)) {
      this.atpState.updateConfig({
        minTsb: Math.min(0, Math.max(-80, value)),
      });
    }
  }

  protected resetSample(): void {
    this.atpState.resetToSample();
    this.closeForm();
  }

  protected openAddEvent(): void {
    this.editingEventId.set(null);
    this.form.set(this.createBlankForm());
    this.isFormOpen.set(true);
  }

  protected openEditEvent(event: AtpEvent): void {
    const hours = Math.floor(event.durationMinutes / 60);
    const minutes = event.durationMinutes % 60;
    this.editingEventId.set(event.id);
    this.form.set({
      name: event.name,
      date: event.date,
      priority: event.priority,
      hours,
      minutes,
      rpe: event.rpe,
      targetCtl: event.targetCtl ?? Math.round(this.config().initialCtl + 15),
    });
    this.isFormOpen.set(true);
  }

  protected closeForm(): void {
    this.isFormOpen.set(false);
    this.editingEventId.set(null);
  }

  protected patchForm<K extends keyof EventFormState>(key: K, value: EventFormState[K]): void {
    this.form.update((curr) => ({ ...curr, [key]: value }));
  }

  protected saveEvent(): void {
    const f = this.form();
    const trimmedName = f.name.trim();
    if (!trimmedName || !f.date) {
      return;
    }

    const durationMinutes = Math.max(1, this.formDurationMinutes());
    const payload: Omit<AtpEvent, 'id'> = {
      name: trimmedName,
      date: f.date,
      priority: f.priority,
      rpe: Math.min(10, Math.max(1, Number(f.rpe) || 7)),
      durationMinutes,
      targetCtl: f.priority === 'C' ? null : Math.max(0, Number(f.targetCtl) || 0),
    };

    const editingId = this.editingEventId();
    if (editingId) {
      this.atpState.updateEvent(editingId, payload);
    } else {
      this.atpState.addEvent(payload);
    }
    this.closeForm();
  }

  protected deleteEvent(id: string): void {
    if (this.editingEventId() === id) {
      this.closeForm();
    }
    this.atpState.removeEvent(id);
  }

  protected formatDuration(totalMinutes: number): string {
    const h = Math.floor(totalMinutes / 60);
    const m = totalMinutes % 60;
    if (h === 0) return `${m}m`;
    if (m === 0) return `${h}h`;
    return `${h}h ${m}m`;
  }

  protected formatShortDateRange(startIso: string, endIso: string): string {
    const start = new Date(`${startIso}T00:00:00Z`);
    const end = new Date(`${endIso}T00:00:00Z`);
    const fmt = new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      timeZone: 'UTC',
    });
    return `${fmt.format(start)} – ${fmt.format(end)}`;
  }

  protected formatShortDate(iso: string): string {
    const date = new Date(`${iso}T00:00:00Z`);
    return new Intl.DateTimeFormat('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric',
      timeZone: 'UTC',
    }).format(date);
  }

  protected getRpeEffortLabel(rpe: number): string {
    return getRpeLabel(rpe);
  }

  private createBlankForm(): EventFormState {
    const cfg = this.config();
    return {
      name: '',
      date: addDays(cfg.startDate, 84), // 12 weeks out
      priority: 'A',
      hours: 2,
      minutes: 0,
      rpe: 8,
      targetCtl: Math.round(cfg.initialCtl + 20),
    };
  }
}
