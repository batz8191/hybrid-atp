import { Injectable, computed, effect, signal } from '@angular/core';
import { addDays, calculateAtpPlan, formatIsoDate, snapToPriorMonday } from './atp-calculator';
import { AtpConfig, AtpEvent, AtpPlanResult } from './atp.models';

const STORAGE_KEY = 'hybrid-athlete.atp.v1';

interface StoredAtpState {
  config: AtpConfig;
  events: AtpEvent[];
}

function getNextMondayIso(): string {
  const now = new Date();
  const utc = new Date(Date.UTC(now.getFullYear(), now.getMonth(), now.getDate()));
  const day = utc.getUTCDay(); // 0=Sun..6=Sat
  const daysUntilMonday = day === 1 ? 0 : (8 - day) % 7;
  utc.setUTCDate(utc.getUTCDate() + daysUntilMonday);
  return formatIsoDate(utc);
}

function createDefaultState(): StoredAtpState {
  const startDate = getNextMondayIso();
  return {
    config: {
      startDate,
      initialCtl: 45,
      initialAtl: 50,
      initialTsb: -5,
      recoveryWeekPercent: 65,
      minTsb: -40,
    },
    events: [
      {
        id: 'evt-c-10k',
        name: '10K Tune-Up Race',
        date: addDays(startDate, 33), // Week 5
        priority: 'C',
        rpe: 8.5,
        durationMinutes: 45,
        targetCtl: null,
      },
      {
        id: 'evt-b-half',
        name: 'Spring Half Marathon',
        date: addDays(startDate, 54), // Week 8
        priority: 'B',
        rpe: 8,
        durationMinutes: 105,
        targetCtl: 64,
      },
      {
        id: 'evt-a-hybrid',
        name: 'A-Priority Hybrid Endurance Peak',
        date: addDays(startDate, 110), // Week 16
        priority: 'A',
        rpe: 8.5,
        durationMinutes: 180,
        targetCtl: 85,
      },
    ],
  };
}

function loadInitialState(): StoredAtpState {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return createDefaultState();
    const parsed = JSON.parse(raw) as Partial<StoredAtpState>;
    if (!parsed.config || !Array.isArray(parsed.events)) {
      return createDefaultState();
    }
    const mergedConfig = {
      ...createDefaultState().config,
      ...parsed.config,
    };
    mergedConfig.startDate = snapToPriorMonday(mergedConfig.startDate);
    return {
      config: mergedConfig,
      events: parsed.events,
    };
  } catch {
    return createDefaultState();
  }
}

@Injectable({
  providedIn: 'root',
})
export class AtpStateService {
  private readonly initial = loadInitialState();

  readonly config = signal<AtpConfig>(this.initial.config);
  readonly events = signal<AtpEvent[]>(this.initial.events);

  readonly plan = computed<AtpPlanResult>(() => calculateAtpPlan(this.config(), this.events()));

  constructor() {
    effect(() => {
      const payload: StoredAtpState = {
        config: this.config(),
        events: this.events(),
      };
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // Ignore storage quota / private mode failures
      }
    });
  }

  updateConfig(patch: Partial<AtpConfig>): void {
    this.config.update((current) => {
      const next = { ...current, ...patch };
      if ('startDate' in patch && next.startDate) {
        next.startDate = snapToPriorMonday(next.startDate);
      }
      // Keep TSB = CTL - ATL synchronized
      if ('initialCtl' in patch || 'initialAtl' in patch) {
        next.initialTsb = Math.round((next.initialCtl - next.initialAtl) * 10) / 10;
      } else if ('initialTsb' in patch) {
        next.initialAtl = Math.max(0, Math.round((next.initialCtl - next.initialTsb) * 10) / 10);
      }
      return next;
    });
  }

  addEvent(event: Omit<AtpEvent, 'id'>): void {
    const id = `evt-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    this.events.update((list) => [...list, { ...event, id }]);
  }

  updateEvent(id: string, patch: Partial<Omit<AtpEvent, 'id'>>): void {
    this.events.update((list) =>
      list.map((item) => (item.id === id ? { ...item, ...patch } : item)),
    );
  }

  removeEvent(id: string): void {
    this.events.update((list) => list.filter((item) => item.id !== id));
  }

  resetToSample(): void {
    const sample = createDefaultState();
    this.config.set(sample.config);
    this.events.set(sample.events);
  }

  reloadFromStorage(): void {
    const fresh = loadInitialState();
    this.config.set(fresh.config);
    this.events.set(fresh.events);
  }
}
