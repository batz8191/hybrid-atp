export type EventPriority = 'A' | 'B' | 'C';

export interface AtpEvent {
  id: string;
  name: string;
  /** ISO date string YYYY-MM-DD */
  date: string;
  priority: EventPriority;
  /** Perceived exertion on a 1–10 scale */
  rpe: number;
  /** Expected event duration in minutes */
  durationMinutes: number;
  /** Desired CTL at the event's week (used for A and B events; ignored for C events) */
  targetCtl: number | null;
}

export interface AtpConfig {
  /** ISO date string YYYY-MM-DD for Week 1 start */
  startDate: string;
  initialCtl: number;
  initialAtl: number;
  initialTsb: number;
  /** Percent of prior week's TSS used on every 4th week (e.g. 65) */
  recoveryWeekPercent: number;
  /** Minimum allowable daily TSB (default -40) */
  minTsb: number;
}

export interface AtpEventSummary {
  event: AtpEvent;
  expectedTss: number;
  weekNumber: number | null;
  status: 'scheduled' | 'adjusted-tsb' | 'adjusted-decay' | 'ignored-c' | 'before-start';
  requestedCtl: number | null;
  plannedCtl: number | null;
  ctlDelta: number | null;
}

export interface AtpWeekPlan {
  weekNumber: number;
  /** 1-based 4-week mesocycle index (W1-4 = Meso 1, W5-8 = Meso 2, ...) */
  mesocycleNumber: number;
  /** 1..4 week position within the 4-week mesocycle (4 = recovery/deload) */
  weekInMesocycle: 1 | 2 | 3 | 4;
  /** ISO date string YYYY-MM-DD */
  startDate: string;
  /** ISO date string YYYY-MM-DD (inclusive end of 7-day week) */
  endDate: string;
  isRecoveryWeek: boolean;
  plannedWeeklyTss: number;
  dailyTss: number;
  /** True when the weekly TSS had to be limited to keep TSB >= minTsb */
  tsbCapped: boolean;
  startCtl: number;
  startAtl: number;
  startTsb: number;
  endCtl: number;
  endAtl: number;
  endTsb: number;
  /** Lowest end-of-day TSB experienced across the 7 days of this week */
  minDailyTsb: number;
  events: AtpEventSummary[];
  /** Sum of expected TSS for events in this week */
  eventTssTotal: number;
}

export interface AtpPlanResult {
  weeks: AtpWeekPlan[];
  mesocycleCount: number;
  eventSummaries: AtpEventSummary[];
  peakWeeklyTss: number;
  peakCtl: number;
  lowestTsb: number;
  recoveryWeekCount: number;
  anyTargetAdjusted: boolean;
}
