import { Component, computed, effect, inject, signal } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { NavigationEnd, Router, RouterOutlet } from '@angular/router';
import { filter, map, startWith } from 'rxjs';
import { NAV_TABS, NavTab } from './core/navigation';
import { DriveScopeMode } from './core/storage/drive-snapshot';
import { GoogleDriveSyncService } from './core/storage/google-drive-sync.service';
import { BottomNavComponent } from './layout/bottom-nav/bottom-nav.component';

@Component({
  selector: 'app-root',
  standalone: true,
  imports: [RouterOutlet, FormsModule, BottomNavComponent],
  templateUrl: './app.component.html',
  styleUrl: './app.component.scss',
  host: {
    '(document:keydown.escape)': 'onEscape()',
  },
})
export class AppComponent {
  private readonly router = inject(Router);
  protected readonly driveSync = inject(GoogleDriveSyncService);

  protected readonly clientIdDraft = signal(this.driveSync.config().clientId);
  protected readonly scopeDraft = signal<DriveScopeMode>(this.driveSync.config().scopeMode);
  protected readonly isSubmittingDrive = signal(false);

  private readonly currentUrl = toSignal(
    this.router.events.pipe(
      filter((event): event is NavigationEnd => event instanceof NavigationEnd),
      map((event) => event.urlAfterRedirects),
      startWith(this.router.url),
    ),
    { initialValue: this.router.url },
  );

  protected readonly activeTab = computed<NavTab>(() => {
    const url = this.currentUrl();
    return NAV_TABS.find((tab) => url.startsWith(tab.path)) ?? NAV_TABS[0];
  });

  protected readonly syncBadgeLabel = computed(() => {
    switch (this.driveSync.status()) {
      case 'synced':
        return this.driveSync.hasPendingChanges() ? 'Drive · Pending' : 'Drive Synced';
      case 'syncing':
        return 'Syncing…';
      case 'connecting':
        return 'Connecting…';
      case 'disconnected':
        return 'Connect Drive';
      case 'error':
        return 'Sync Error';
      case 'local-only':
        return 'Local Storage';
      default:
        return 'Setup Drive';
    }
  });

  constructor() {
    effect(() => {
      if (this.driveSync.isSetupModalOpen()) {
        this.clientIdDraft.set(this.driveSync.config().clientId);
        this.scopeDraft.set(this.driveSync.config().scopeMode);
      }
    });
  }

  protected onSyncBadgeClick(): void {
    const status = this.driveSync.status();
    if (status === 'unconfigured' || status === 'local-only') {
      this.driveSync.openSetupModal();
      return;
    }
    if (status === 'disconnected') {
      void this.driveSync.connectAndSync(true);
      return;
    }
    void this.router.navigate(['/settings/sync']);
  }

  protected async submitStartupDriveSetup(): Promise<void> {
    if (this.isSubmittingDrive()) return;
    this.isSubmittingDrive.set(true);
    try {
      await this.driveSync.saveAndConnect(this.clientIdDraft(), this.scopeDraft());
    } finally {
      this.isSubmittingDrive.set(false);
    }
  }

  protected saveClientIdOnly(): void {
    const trimmed = this.clientIdDraft().trim();
    if (!trimmed) return;
    this.driveSync.saveConfig(trimmed, this.scopeDraft());
    this.driveSync.isSetupModalOpen.set(false);
  }

  protected dismissSetup(): void {
    this.driveSync.dismissStartupPrompt();
  }

  protected onEscape(): void {
    if (this.driveSync.isSetupModalOpen()) {
      this.dismissSetup();
    }
  }
}
