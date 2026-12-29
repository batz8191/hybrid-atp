import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

interface ToolsSubTab {
  path: string;
  label: string;
}

@Component({
  selector: 'app-tools',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="tools-shell">
      <nav class="tools-nav" aria-label="Training tools">
        @for (tab of subTabs; track tab.path) {
          <a
            class="tools-tab"
            [routerLink]="tab.path"
            routerLinkActive="tools-tab--active"
          >
            {{ tab.label }}
          </a>
        }
      </nav>

      <div class="tools-content">
        <router-outlet />
      </div>
    </div>
  `,
  styles: [
    `
      .tools-shell {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .tools-nav {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        padding: 4px;
        border-radius: var(--radius-md);
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
      }

      .tools-tab {
        flex: 0 0 auto;
        padding: 7px 12px;
        border-radius: var(--radius-sm);
        font-size: 0.78rem;
        font-weight: 600;
        color: var(--text-secondary);
        white-space: nowrap;
        transition: all 140ms ease;

        &:hover {
          color: var(--text-primary);
          background: var(--bg-surface-elevated);
        }

        &--active {
          background: var(--accent-primary-soft);
          color: var(--accent-primary);
        }
      }
    `,
  ],
})
export class ToolsComponent {
  protected readonly subTabs: readonly ToolsSubTab[] = [
    { path: 'strength-levels', label: 'Strength Levels' },
    { path: 'strength-converter', label: 'Strength Converter' },
    { path: 'training-load', label: 'Training Load' },
    { path: 'fit-analyzer', label: 'FIT Analyzer' },
    { path: 'threshold-calculator', label: 'Threshold Calculator' },
  ];
}
