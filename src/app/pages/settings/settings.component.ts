import { Component } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

interface SettingsSubTab {
  path: string;
  label: string;
}

@Component({
  selector: 'app-settings',
  standalone: true,
  imports: [RouterLink, RouterLinkActive, RouterOutlet],
  template: `
    <div class="settings-shell">
      <nav class="settings-nav" aria-label="Settings sections">
        @for (tab of subTabs; track tab.path) {
          <a
            class="settings-tab"
            [routerLink]="tab.path"
            routerLinkActive="settings-tab--active"
          >
            {{ tab.label }}
          </a>
        }
      </nav>

      <div class="settings-content">
        <router-outlet />
      </div>
    </div>
  `,
  styles: [
    `
      .settings-shell {
        display: flex;
        flex-direction: column;
        gap: 14px;
      }

      .settings-nav {
        display: flex;
        gap: 6px;
        overflow-x: auto;
        padding: 4px;
        border-radius: var(--radius-md);
        background: var(--bg-surface);
        border: 1px solid var(--border-subtle);
      }

      .settings-tab {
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
export class SettingsComponent {
  protected readonly subTabs: readonly SettingsSubTab[] = [
    { path: 'exercises', label: 'Exercises' },
    { path: 'training-maxes', label: 'Training Maxes' },
    { path: 'units', label: 'Units' },
    { path: 'equipment', label: 'Equipment' },
    { path: 'types', label: 'Weight Types' },
    { path: 'zones', label: 'Zones & Caps' },
    { path: 'sync', label: 'Cloud Sync' },
  ];
}
