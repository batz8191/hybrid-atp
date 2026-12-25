import { Component, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TrainingSettingsService } from '../../../core/settings/training-settings.service';
import { StrengthStateService } from '../../../core/strength/strength-state.service';
import {
  convertWeightForNewReps,
  estimateOneRmWithRpe,
  weightForRepsAndRpe,
} from '../../../core/tools/tools-calculators';

@Component({
  selector: 'app-tools-strength-converter',
  standalone: true,
  imports: [FormsModule],
  template: `
    <div class="converter-grid">
      <!-- 1. 1RM Calculator -->
      <section class="panel">
        <div>
          <h2 class="panel__title">1RM Calculator</h2>
          <p class="panel__subtitle">Estimate 1RM from weight and reps (Epley primary).</p>
        </div>

        <div class="inputs-2">
          <label class="field">
            <span class="field__label">Weight ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="1"
              step="2.5"
              [ngModel]="rmWeight()"
              (ngModelChange)="rmWeight.set(+$event || 0)"
            />
          </label>
          <label class="field">
            <span class="field__label">Reps</span>
            <input
              type="number"
              class="input"
              min="1"
              max="30"
              [ngModel]="rmReps()"
              (ngModelChange)="rmReps.set(+$event || 1)"
            />
          </label>
        </div>

        <div class="hero-result">
          <span>Epley Estimated 1RM</span>
          <strong>{{ oneRmResult().epley }} {{ weightUnit() }}</strong>
          <div class="alt-formulas">
            <span>Brzycki: {{ oneRmResult().brzycki }}</span>
            <span>·</span>
            <span>Lombardi: {{ oneRmResult().lombardi }}</span>
          </div>
        </div>

        <div class="pct-grid">
          @for (row of pctTable(); track row.pct) {
            <div class="pct-chip">
              <span>{{ row.pct }}%</span>
              <strong>{{ row.weight }}</strong>
            </div>
          }
        </div>
      </section>

      <!-- 2. Compute Weight for Reps & RPE -->
      <section class="panel">
        <div>
          <h2 class="panel__title">Weight for Reps &amp; RPE</h2>
          <p class="panel__subtitle">
            Inverse-Epley target load from a stored or custom 1RM.
          </p>
        </div>

        <div class="field">
          <span class="field__label">Quick-fill from Stored 1RM</span>
          <select
            class="input input--sm"
            [ngModel]="''"
            (ngModelChange)="pickStored1Rm($event, 'target')"
          >
            <option value="" disabled>Select stored 1RM…</option>
            @for (rec of stored1RmList(); track rec.exerciseName) {
              <option [value]="rec.oneRepMax">
                {{ rec.exerciseName }} ({{ rec.oneRepMax }} {{ weightUnit() }})
              </option>
            }
          </select>
        </div>

        <div class="inputs-3">
          <label class="field">
            <span class="field__label">1RM ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="1"
              step="2.5"
              [ngModel]="target1Rm()"
              (ngModelChange)="target1Rm.set(+$event || 0)"
            />
          </label>
          <label class="field">
            <span class="field__label">Target Reps</span>
            <input
              type="number"
              class="input"
              min="1"
              max="30"
              [ngModel]="targetReps()"
              (ngModelChange)="targetReps.set(+$event || 1)"
            />
          </label>
          <label class="field">
            <span class="field__label">Target RPE</span>
            <input
              type="number"
              class="input"
              min="5"
              max="10"
              step="0.5"
              [ngModel]="targetRpe()"
              (ngModelChange)="targetRpe.set(+$event || 8)"
            />
          </label>
        </div>

        <div class="hero-result hero-result--primary">
          <span>Prescribed Load ({{ rpeLoadResult().percentOf1Rm }}% of 1RM)</span>
          <strong>{{ rpeLoadResult().rounded }} {{ weightUnit() }}</strong>
          <div class="alt-formulas">Exact: {{ rpeLoadResult().exact }} {{ weightUnit() }}</div>
        </div>

        <div class="pct-grid">
          @for (row of rpeLadder(); track row.rpe) {
            <div class="pct-chip" [class.pct-chip--hl]="row.rpe === targetRpe()">
              <span>RPE {{ row.rpe }}</span>
              <strong>{{ row.rounded }}</strong>
            </div>
          }
        </div>
      </section>

      <!-- 3. Rep-to-Rep Converter (Computes RPE from 1RM + Weight + Reps) -->
      <section class="panel panel--full">
        <div class="panel__header">
          <div>
            <h2 class="panel__title">Rep-to-Rep Weight Converter (Keeping Computed RPE)</h2>
            <p class="panel__subtitle">
              Computes the RPE of your current set from your 1RM, then suggests a weight for the new
              rep count at that same RPE.
            </p>
          </div>
          <select
            class="input input--sm stored-picker"
            [ngModel]="''"
            (ngModelChange)="pickStored1Rm($event, 'conv')"
          >
            <option value="" disabled>Fill 1RM from stored…</option>
            @for (rec of stored1RmList(); track rec.exerciseName) {
              <option [value]="rec.oneRepMax">
                {{ rec.exerciseName }} ({{ rec.oneRepMax }} {{ weightUnit() }})
              </option>
            }
          </select>
        </div>

        <div class="inputs-4">
          <label class="field">
            <span class="field__label">1RM ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="1"
              step="2.5"
              [ngModel]="conv1Rm()"
              (ngModelChange)="conv1Rm.set(+$event || 0)"
            />
          </label>
          <label class="field">
            <span class="field__label">Current Weight ({{ weightUnit() }})</span>
            <input
              type="number"
              class="input"
              min="1"
              step="2.5"
              [ngModel]="convWeight()"
              (ngModelChange)="convWeight.set(+$event || 0)"
            />
          </label>
          <label class="field">
            <span class="field__label">Current Reps</span>
            <input
              type="number"
              class="input"
              min="1"
              max="30"
              [ngModel]="convCurrReps()"
              (ngModelChange)="convCurrReps.set(+$event || 1)"
            />
          </label>
          <label class="field">
            <span class="field__label">New Reps</span>
            <input
              type="number"
              class="input"
              min="1"
              max="30"
              [ngModel]="convNewReps()"
              (ngModelChange)="convNewReps.set(+$event || 1)"
            />
          </label>
        </div>

        <div class="hero-result hero-result--endurance">
          <div class="conv-result-row">
            <div>
              <span>
                Suggested Weight for {{ convNewReps() }} reps &#64; Computed RPE
                {{ repConvResult().computedRpe }}
              </span>
              <strong>{{ repConvResult().rounded }} {{ weightUnit() }}</strong>
            </div>

            <div class="computed-rpe-badge">
              <span>Computed RPE</span>
              <strong>{{ repConvResult().computedRpe }}</strong>
              <em>{{ repConvResult().computedRir }} RIR</em>
            </div>
          </div>

          <div class="alt-formulas">
            <span>Exact: {{ repConvResult().exact }} {{ weightUnit() }}</span>
            <span>·</span>
            <span>
              {{ repConvResult().percentDiff >= 0 ? '+' : '' }}{{ repConvResult().percentDiff }}%
              vs {{ convWeight() }}
            </span>
            @if (repConvResult().exceeds1Rm) {
              <span>·</span>
              <span class="warn-text">Current set exceeds entered 1RM (clamped to RPE 10)</span>
            }
          </div>
        </div>
      </section>
    </div>
  `,
  styles: [
    `
      .converter-grid {
        display: grid;
        grid-template-columns: 1fr;
        gap: 14px;

        @media (min-width: 820px) {
          grid-template-columns: 1fr 1fr;
        }
      }

      .panel--full {
        @media (min-width: 820px) {
          grid-column: span 2;
        }
      }

      .stored-picker {
        width: auto;
        min-width: 200px;
      }

      .inputs-2 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;
      }

      .inputs-3 {
        display: grid;
        grid-template-columns: repeat(3, minmax(0, 1fr));
        gap: 8px;
      }

      .inputs-4 {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 8px;

        @media (min-width: 620px) {
          grid-template-columns: repeat(4, minmax(0, 1fr));
        }
      }

      .hero-result {
        display: flex;
        flex-direction: column;
        gap: 4px;
        padding: 13px 14px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        border-left: 3px solid var(--accent-strength);

        span {
          font-size: 0.74rem;
          color: var(--text-secondary);
        }

        strong {
          font-size: 1.55rem;
          font-weight: 800;
          color: var(--accent-strength);
          font-variant-numeric: tabular-nums;
        }

        &--primary {
          border-left-color: var(--accent-primary);

          strong {
            color: var(--accent-primary);
          }
        }

        &--endurance {
          border-left-color: var(--accent-endurance);

          strong {
            color: var(--accent-endurance);
          }
        }
      }

      .conv-result-row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 12px;
        flex-wrap: wrap;
      }

      .computed-rpe-badge {
        display: flex;
        flex-direction: column;
        align-items: flex-end;
        padding: 6px 10px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);

        span {
          font-size: 0.64rem;
          text-transform: uppercase;
          letter-spacing: 0.04em;
          color: var(--text-muted);
        }

        strong {
          font-size: 1.15rem !important;
          color: #c084fc !important;
          line-height: 1.15;
        }

        em {
          font-style: normal;
          font-size: 0.68rem;
          color: var(--text-secondary);
        }
      }

      .alt-formulas {
        display: flex;
        flex-wrap: wrap;
        gap: 6px;
        font-size: 0.72rem;
        color: var(--text-muted);
        font-variant-numeric: tabular-nums;
      }

      .warn-text {
        color: var(--accent-strength);
        font-weight: 600;
      }

      .pct-grid {
        display: grid;
        grid-template-columns: repeat(4, minmax(0, 1fr));
        gap: 6px;
      }

      .pct-chip {
        display: flex;
        flex-direction: column;
        align-items: center;
        padding: 6px 4px;
        border-radius: var(--radius-sm);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-subtle);
        font-variant-numeric: tabular-nums;

        span {
          font-size: 0.65rem;
          color: var(--text-muted);
        }

        strong {
          font-size: 0.82rem;
          color: var(--text-primary);
        }

        &--hl {
          border-color: var(--accent-primary);
          background: var(--accent-primary-soft);
        }
      }
    `,
  ],
})
export class ToolsStrengthConverterComponent {
  private readonly trainingSettings = inject(TrainingSettingsService);
  private readonly strengthState = inject(StrengthStateService);

  protected readonly weightUnit = this.trainingSettings.weightUnit;
  protected readonly stored1RmList = computed(() =>
    Object.values(this.strengthState.oneRepMaxes()).sort((a, b) =>
      a.exerciseName.localeCompare(b.exerciseName),
    ),
  );

  // Card 1: 1RM Calculator (Weight + Reps -> 1RM)
  protected readonly rmWeight = signal(315);
  protected readonly rmReps = signal(5);
  protected readonly oneRmResult = computed(() =>
    estimateOneRmWithRpe(this.rmWeight(), this.rmReps(), 10),
  );
  protected readonly pctTable = computed(() => {
    const rm = this.oneRmResult().epley;
    return [95, 90, 85, 80, 75, 70, 65, 60].map((pct) => ({
      pct,
      weight: Math.round((rm * (pct / 100)) / 2.5) * 2.5,
    }));
  });

  // Card 2: Weight for Reps & RPE
  protected readonly target1Rm = signal(this.strengthState.getOneRepMax('Deadlift') ?? 405);
  protected readonly targetReps = signal(5);
  protected readonly targetRpe = signal(8);
  protected readonly rpeLoadResult = computed(() =>
    weightForRepsAndRpe(this.target1Rm(), this.targetReps(), this.targetRpe()),
  );
  protected readonly rpeLadder = computed(() =>
    [6, 7, 8, 9].map((rpe) => ({
      rpe,
      ...weightForRepsAndRpe(this.target1Rm(), this.targetReps(), rpe),
    })),
  );

  // Card 3: Rep-to-Rep Converter (1RM + Weight + Reps -> Computed RPE -> New Weight)
  protected readonly conv1Rm = signal(this.strengthState.getOneRepMax('Bench Press') ?? 300);
  protected readonly convWeight = signal(225);
  protected readonly convCurrReps = signal(8);
  protected readonly convNewReps = signal(5);
  protected readonly repConvResult = computed(() =>
    convertWeightForNewReps(
      this.conv1Rm(),
      this.convWeight(),
      this.convCurrReps(),
      this.convNewReps(),
    ),
  );

  protected pickStored1Rm(raw: string, which: 'target' | 'conv'): void {
    const num = Number(raw);
    if (!Number.isFinite(num) || num <= 0) return;
    if (which === 'target') {
      this.target1Rm.set(num);
    } else {
      this.conv1Rm.set(num);
    }
  }
}
