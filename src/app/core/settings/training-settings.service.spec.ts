import { DOCUMENT } from '@angular/common';
import { TestBed } from '@angular/core/testing';
import { TrainingSettingsService } from './training-settings.service';

describe('TrainingSettingsService (UI scale)', () => {
  const UI_SCALE_KEY = 'hybrid-athlete.ui-scale.v1';

  beforeEach(() => {
    localStorage.removeItem(UI_SCALE_KEY);
    document.documentElement.removeAttribute('data-ui-scale');
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    localStorage.removeItem(UI_SCALE_KEY);
    document.documentElement.removeAttribute('data-ui-scale');
  });

  it('defaults to auto with no data-ui-scale attribute', () => {
    const service = TestBed.inject(TrainingSettingsService);
    const doc = TestBed.inject(DOCUMENT);

    expect(service.uiScale()).toBe('auto');
    expect(doc.documentElement.getAttribute('data-ui-scale')).toBeNull();
  });

  it('applies data-ui-scale and persists per-device scale overrides', () => {
    const service = TestBed.inject(TrainingSettingsService);
    const doc = TestBed.inject(DOCUMENT);

    service.setUiScale('150');
    TestBed.flushEffects();

    expect(service.uiScale()).toBe('150');
    expect(doc.documentElement.getAttribute('data-ui-scale')).toBe('150');
    expect(localStorage.getItem(UI_SCALE_KEY)).toBe('150');

    service.setUiScale('200');
    TestBed.flushEffects();

    expect(doc.documentElement.getAttribute('data-ui-scale')).toBe('200');
    expect(localStorage.getItem(UI_SCALE_KEY)).toBe('200');

    service.setUiScale('auto');
    TestBed.flushEffects();

    expect(doc.documentElement.getAttribute('data-ui-scale')).toBeNull();
    expect(localStorage.getItem(UI_SCALE_KEY)).toBe('auto');
  });

  it('preserves per-device uiScale when resetting synced training settings', () => {
    const service = TestBed.inject(TrainingSettingsService);
    service.setUiScale('175');
    TestBed.flushEffects();

    service.resetAllSettings();
    TestBed.flushEffects();

    expect(service.uiScale()).toBe('175');
  });
});
