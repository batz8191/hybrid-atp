import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import { StrengthStateService } from '../../../core/strength/strength-state.service';
import {
  STRENGTH_CLASS_TIERS,
  calculateDots,
  calculateWilks,
  classifyStrengthScore,
} from '../../../core/tools/tools-calculators';

@Component({
  selector: 'app-tools-strength-levels',
  standalone: true,
  imports: [FormsModule, RouterLink],
  template: `
    <div class="levels-page">
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">DOTS &amp; Wilks Strength Levels</h2>
            <p class="panel__subtitle">
              Pre-loaded from your stored 1RMs and
              <a class="inline-link" routerLink="/settings/training-maxes">Settings → Training Maxes</a>
              ({{ sex() === 'male' ? 'Male' : 'Female' }}, {{ bodyweight() }} {{ weightUnit() }}).
              Adjust below to test goal totals.
            </p>
          </div>
          <button type="button" class="btn btn--ghost btn--sm" (click)="syncFromSettings()">
            Sync from 1RMs
          </button>
        </div>

        <div class="lifts-grid">
          <label class="field">
            <span class="field__label">Squat 1RM ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="0"
              step="5"
              [ngModel]="squat()"
              (ngModelChange)="squat.set(+$event || 0)"
            />
            <span class="ratio">{{ ratioLabel(squat()) }}</span>
          </label>

          <label class="field">
            <span class="field__label">Bench Press 1RM ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="0"
              step="5"
              [ngModel]="bench()"
              (ngModelChange)="bench.set(+$event || 0)"
            />
            <span class="ratio">{{ ratioLabel(bench()) }}</span>
          </label>

          <label class="field">
            <span class="field__label">Deadlift 1RM ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="0"
              step="5"
              [ngModel]="deadlift()"
              (ngModelChange)="deadlift.set(+$event || 0)"
            />
            <span class="ratio">{{ ratioLabel(deadlift()) }}</span>
          </label>

          <div class="total-box">
            <span class="field__label">Powerlifting Total</span>
            <strong>{{ total() }} {{ weightUnit() }}</strong>
            <span class="ratio">{{ ratioLabel(total()) }}</span>
          </div>
        </div>

        <!-- Score Cards -->
        <div class="scores-grid">
          <article class="score-card score-card--dots">
            <div class="score-card__top">
              <span class="score-label">DOTS Score</span>
              <span class="class-pill">{{ dotsClass().tier.label }}</span>
            </div>
            <strong class="score-value">{{ dotsScore() }}</strong>
            <div class="progress-track">
              <div
                class="progress-fill progress-fill--dots"
                [style.width.%]="dotsClass().tierProgressPercent"
              ></div>
            </div>
            <p class="score-sub">
              @if (dotsClass().nextTier; as next) {
                {{ dotsClass().pointsToNext }} DOTS points to <strong>{{ next.label }}</strong> ({{
                  next.minScore
                }}+)
              } @else {
                Top classification achieved!
              }
            </p>
          </article>

          <article class="score-card score-card--wilks">
            <div class="score-card__top">
              <span class="score-label">Wilks Score</span>
              <span class="class-pill class-pill--wilks">{{ wilksClass().tier.label }}</span>
            </div>
            <strong class="score-value">{{ wilksScore() }}</strong>
            <div class="progress-track">
              <div
                class="progress-fill progress-fill--wilks"
                [style.width.%]="wilksClass().tierProgressPercent"
              ></div>
            </div>
            <p class="score-sub">
              @if (wilksClass().nextTier; as next) {
                {{ wilksClass().pointsToNext }} Wilks points to <strong>{{ next.label }}</strong> ({{
                  next.minScore
                }}+)
              } @else {
                Top classification achieved!
              }
            </p>
          </article>
        </div>
      </section>

      <!-- Classification Ladder -->
      <section class="panel">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Classification Ladder (DOTS / Wilks)</h2>
            <p class="panel__subtitle">Standard raw powerlifting score tiers.</p>
          </div>
        </div>

        <div class="ladder">
          @for (tier of tiers; track tier.label) {
            <div
              class="ladder-row"
              [class.ladder-row--active]="dotsClass().tier.label === tier.label"
            >
              <strong>{{ tier.label }}</strong>
              <span class="ladder-range">
                {{ tier.maxScore ? tier.minScore + ' – ' + (tier.maxScore - 1) : tier.minScore + '+' }}
              </span>
              @if (dotsClass().tier.label === tier.label) {
                <span class="you-pill">DOTS</span>
              }
              @if (wilksClass().tier.label === tier.label) {
                <span class="you-pill you-pill--wilks">Wilks</span>
              }
            </div>
          }
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .levels-page {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .inline-link {
        color: var(--accent-primary);
        font-weight: 600;
        text-decoration: underline;
      }

      .lifts-grid {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 10px;

        @media (min-width: 680px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .ratio {
        font-size: 0.7rem;
        color: var(--text-muted);
        font-variant-numeric: tabular-nums;
      }

      .total-box {
        display: flex;
        flex-direction: column;
        justify-content: center;
        gap: 4px;
        padding: 10px 12px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);

        strong {
          font-size: 1.25rem;
          color: var(--accent-strength);
          font-variant-numeric: tabular-nums;
        }
      }

      .scores-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 12px;

        @media (min-width: 640px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .score-card {
        display: flex;
        flex-direction: column;
        gap: 8px;
        padding: 15px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);

        &--dots {
          border-top: 3px solid var(--accent-primary);
        }

        &--wilks {
          border-top: 3px solid var(--accent-strength);
        }
      }

      .score-card__top {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
      }

      .score-label {
        font-size: 0.74rem;
        font-weight: 700;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        color: var(--text-secondary);
      }

      .class-pill {
        padding: 2px 8px;
        border-radius: 999px;
        background: var(--accent-primary-soft);
        color: var(--accent-primary);
        font-size: 0.7rem;
        font-weight: 700;

        &--wilks {
          background: var(--accent-strength-soft);
          color: var(--accent-strength);
        }
      }

      .score-value {
        font-size: 2rem;
        font-weight: 800;
        line-height: 1.1;
        font-variant-numeric: tabular-nums;
      }

      .progress-track {
        height: 7px;
        border-radius: 999px;
        background: var(--bg-app);
        overflow: hidden;
      }

      .progress-fill {
        height: 100%;
        border-radius: 999px;
        transition: width 220ms ease;

        &--dots {
          background: var(--accent-primary);
        }

        &--wilks {
          background: var(--accent-strength);
        }
      }

      .score-sub {
        font-size: 0.75rem;
        color: var(--text-secondary);

        strong {
          color: var(--text-primary);
        }
      }

      .ladder {
        display: grid;
        grid-template-columns: repeat(auto-fill, minmax(210px, 1fr));
        gap: 7px;
      }

      .ladder-row {
        display: flex;
        align-items: center;
        gap: 8px;
        padding: 8px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-size: 0.76rem;

        &--active {
          border-color: var(--accent-primary);
          background: rgba(56, 189, 248, 0.08);
        }
      }

      .ladder-range {
        margin-left: auto;
        color: var(--text-muted);
        font-variant-numeric: tabular-nums;
      }

      .you-pill {
        padding: 1px 6px;
        border-radius: 4px;
        background: var(--accent-primary);
        color: #0b0f17;
        font-size: 0.62rem;
        font-weight: 800;

        &--wilks {
          background: var(--accent-strength);
        }
      }
    `,
  ],
})
export class ToolsStrengthLevelsComponent {
  private readonly trainingSettings = inject(TrainingSettingsService);
  private readonly strengthState = inject(StrengthStateService);

  protected readonly weightUnit = this.trainingSettings.weightUnit;
  protected readonly sex = computed(() => this.trainingSettings.athleteProfile().sex);
  protected readonly bodyweight = computed(() => this.trainingSettings.athleteProfile().bodyweight);
  protected readonly tiers = STRENGTH_CLASS_TIERS;

  protected readonly squat = signal(this.strengthState.getOneRepMax('Back Squat') ?? 345);
  protected readonly bench = signal(this.strengthState.getOneRepMax('Bench Press') ?? 265);
  protected readonly deadlift = signal(this.strengthState.getOneRepMax('Deadlift') ?? 405);

  protected readonly total = computed(
    () => Math.round((this.squat() + this.bench() + this.deadlift()) * 10) / 10,
  );

  protected readonly dotsScore = computed(() =>
    calculateDots(this.total(), this.bodyweight(), this.sex(), this.weightUnit()),
  );

  protected readonly wilksScore = computed(() =>
    calculateWilks(this.total(), this.bodyweight(), this.sex(), this.weightUnit()),
  );

  protected readonly dotsClass = computed(() => classifyStrengthScore(this.dotsScore()));
  protected readonly wilksClass = computed(() => classifyStrengthScore(this.wilksScore()));

  protected syncFromSettings(): void {
    this.squat.set(this.strengthState.getOneRepMax('Back Squat') ?? 0);
    this.bench.set(this.strengthState.getOneRepMax('Bench Press') ?? 0);
    this.deadlift.set(this.strengthState.getOneRepMax('Deadlift') ?? 0);
  }

  protected ratioLabel(weight: number): string {
    const bw = this.bodyweight();
    if (bw <= 0 || weight <= 0) return '—';
    return `${(weight / bw).toFixed(2)}× BW`;
  }
}
