import { Component, ElementRef, computed, input, output, signal, viewChild } from '@angular/core';
import { ExerciseDefinition } from '../../../core/strength/strength.models';

const MAX_VISIBLE_RESULTS = 60;

@Component({
  selector: 'app-exercise-picker',
  standalone: true,
  template: `
    <div class="picker" [class.picker--open]="isOpen()">
      <div class="picker__input-wrap">
        <input
          #searchInput
          type="text"
          class="input picker__input"
          [class.input--sm]="compact()"
          role="combobox"
          autocomplete="off"
          [attr.aria-expanded]="isOpen()"
          aria-autocomplete="list"
          [placeholder]="placeholder()"
          [value]="displayText()"
          (focus)="onFocus()"
          (input)="onInput($event)"
          (keydown)="onKeydown($event)"
          (blur)="onBlur()"
        />

        @if (isOpen() && displayText()) {
          <button
            type="button"
            class="picker__clear"
            aria-label="Clear search"
            (mousedown)="$event.preventDefault()"
            (click)="clearQuery()"
          >
            ×
          </button>
        } @else {
          <span class="picker__chevron" aria-hidden="true">▾</span>
        }
      </div>

      @if (isOpen()) {
        <div class="picker__menu" role="listbox">
          @if (filtered().matches.length === 0) {
            <div class="picker__empty">No exercises match "{{ query().trim() }}"</div>
          } @else {
            @for (ex of filtered().visible; track ex.name; let i = $index) {
              <button
                type="button"
                role="option"
                class="picker__option"
                [class.picker__option--selected]="ex.name === value()"
                [class.picker__option--active]="i === activeIndex()"
                [attr.aria-selected]="ex.name === value()"
                (mousedown)="$event.preventDefault()"
                (mouseenter)="activeIndex.set(i)"
                (click)="selectExercise(ex.name)"
              >
                <span class="picker__opt-top">
                  <strong>{{ ex.name }}</strong>
                  <span class="picker__equip">{{ ex.equipment }}</span>
                </span>
                @if (ex.primaryMuscles.length > 0) {
                  <span class="picker__muscles">{{ ex.primaryMuscles.join(', ') }}</span>
                }
              </button>
            }

            @if (filtered().matches.length > filtered().visible.length) {
              <div class="picker__more">
                Showing {{ filtered().visible.length }} of {{ filtered().matches.length }} — type to
                filter
              </div>
            }
          }
        </div>
      }
    </div>
  `,
  styles: [
    `
      :host {
        display: block;
        min-width: 0;
      }

      .picker {
        position: relative;
        width: 100%;
      }

      .picker__input-wrap {
        position: relative;
        display: flex;
        align-items: center;
      }

      .picker__input {
        padding-right: 2rem;
      }

      .picker__clear,
      .picker__chevron {
        position: absolute;
        right: 0.45rem;
        display: inline-flex;
        align-items: center;
        justify-content: center;
        width: 1.4rem;
        height: 1.4rem;
        color: var(--text-muted);
      }

      .picker__clear {
        border: none;
        background: none;
        font-size: 1rem;
        line-height: 1;
        border-radius: 4px;
        cursor: pointer;

        &:hover {
          color: var(--text-primary);
          background: var(--bg-surface-elevated);
        }
      }

      .picker__chevron {
        pointer-events: none;
        font-size: 0.75rem;
      }

      .picker__menu {
        position: absolute;
        left: 0;
        right: 0;
        top: calc(100% + 4px);
        z-index: 60;
        max-height: 15.5rem;
        overflow-y: auto;
        display: flex;
        flex-direction: column;
        padding: 4px;
        border-radius: var(--radius-md);
        background: var(--bg-surface-elevated);
        border: 1px solid var(--border-strong);
        box-shadow: 0 14px 32px rgba(0, 0, 0, 0.5);
      }

      .picker__option {
        display: flex;
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
        width: 100%;
        padding: 0.45rem 0.6rem;
        border: none;
        border-radius: var(--radius-sm);
        background: transparent;
        color: var(--text-primary);
        text-align: left;
        cursor: pointer;

        &:hover,
        &--active {
          background: var(--bg-surface-hover);
        }

        &--selected {
          background: var(--accent-primary-soft);

          strong {
            color: var(--accent-primary);
          }
        }
      }

      .picker__opt-top {
        width: 100%;
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;

        strong {
          font-size: 0.82rem;
          font-weight: 600;
          min-width: 0;
          overflow: hidden;
          text-overflow: ellipsis;
          white-space: nowrap;
        }
      }

      .picker__equip {
        flex-shrink: 0;
        padding: 1px 6px;
        border-radius: 999px;
        background: rgba(148, 163, 184, 0.14);
        color: var(--text-secondary);
        font-size: 0.64rem;
        font-weight: 600;
        text-transform: capitalize;
      }

      .picker__muscles {
        font-size: 0.68rem;
        color: var(--text-muted);
        white-space: nowrap;
        overflow: hidden;
        text-overflow: ellipsis;
        max-width: 100%;
      }

      .picker__empty,
      .picker__more {
        padding: 0.5rem 0.65rem;
        font-size: 0.72rem;
        color: var(--text-muted);
        text-align: center;
      }

      .picker__more {
        border-top: 1px solid var(--border-subtle);
        margin-top: 2px;
      }
    `,
  ],
})
export class ExercisePickerComponent {
  readonly exercises = input.required<readonly ExerciseDefinition[]>();
  readonly value = input<string>('');
  readonly placeholder = input<string>('Type to search exercises...');
  readonly compact = input<boolean>(false);

  readonly valueChange = output<string>();

  private readonly searchInput = viewChild<ElementRef<HTMLInputElement>>('searchInput');

  protected readonly isOpen = signal(false);
  protected readonly isTyping = signal(false);
  protected readonly query = signal('');
  protected readonly activeIndex = signal(0);

  protected readonly displayText = computed(() =>
    this.isOpen() ? this.query() : this.value(),
  );

  protected readonly filtered = computed(() => {
    const all = this.exercises();
    const raw = this.isTyping() ? this.query().trim().toLowerCase() : '';

    if (!raw) {
      return {
        matches: all,
        visible: all.slice(0, MAX_VISIBLE_RESULTS),
      };
    }

    const tokens = raw.split(/\s+/).filter(Boolean);
    const scored: { ex: ExerciseDefinition; score: number }[] = [];

    for (const ex of all) {
      const nameLower = ex.name.toLowerCase();
      const haystack = `${nameLower} ${ex.equipment.toLowerCase()} ${ex.primaryMuscles.join(' ').toLowerCase()}`;

      let allMatch = true;
      for (const tok of tokens) {
        if (!haystack.includes(tok)) {
          allMatch = false;
          break;
        }
      }
      if (!allMatch) continue;

      // Prioritize exact / starts-with / name substring matches over equipment/muscle-only matches
      let score = 4;
      if (nameLower === raw) {
        score = 0;
      } else if (nameLower.startsWith(raw)) {
        score = 1;
      } else if (nameLower.includes(raw)) {
        score = 2;
      } else if (tokens.every((t) => nameLower.includes(t))) {
        score = 3;
      }
      scored.push({ ex, score });
    }

    scored.sort(
      (a, b) =>
        a.score - b.score ||
        a.ex.name.localeCompare(b.ex.name, undefined, { sensitivity: 'base' }),
    );

    const matches = scored.map((s) => s.ex);
    return {
      matches,
      visible: matches.slice(0, MAX_VISIBLE_RESULTS),
    };
  });

  protected onFocus(): void {
    this.query.set(this.value());
    this.isTyping.set(false);
    this.isOpen.set(true);
    this.activeIndex.set(0);
    const el = this.searchInput()?.nativeElement;
    if (el && el.value) {
      queueMicrotask(() => el.select());
    }
  }

  protected onInput(event: Event): void {
    const target = event.target as HTMLInputElement;
    this.query.set(target.value);
    this.isTyping.set(true);
    this.isOpen.set(true);
    this.activeIndex.set(0);
  }

  protected clearQuery(): void {
    this.query.set('');
    this.isTyping.set(true);
    this.isOpen.set(true);
    this.activeIndex.set(0);
    this.searchInput()?.nativeElement.focus();
  }

  protected onKeydown(event: KeyboardEvent): void {
    const visible = this.filtered().visible;

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      if (!this.isOpen()) {
        this.isOpen.set(true);
        this.activeIndex.set(0);
        return;
      }
      if (visible.length > 0) {
        this.activeIndex.set((this.activeIndex() + 1) % visible.length);
      }
      return;
    }

    if (event.key === 'ArrowUp') {
      event.preventDefault();
      if (visible.length > 0) {
        this.activeIndex.set((this.activeIndex() - 1 + visible.length) % visible.length);
      }
      return;
    }

    if (event.key === 'Enter') {
      if (this.isOpen()) {
        event.preventDefault();
        const chosen = visible[this.activeIndex()] ?? visible[0];
        if (chosen) {
          this.selectExercise(chosen.name);
        }
      }
      return;
    }

    if (event.key === 'Escape' && this.isOpen()) {
      event.preventDefault();
      event.stopPropagation();
      this.close();
    }
  }

  protected onBlur(): void {
    this.close();
  }

  protected selectExercise(name: string): void {
    this.valueChange.emit(name);
    this.query.set(name);
    this.isTyping.set(false);
    this.isOpen.set(false);
  }

  private close(): void {
    this.isOpen.set(false);
    this.isTyping.set(false);
    this.query.set(this.value());
  }
}
