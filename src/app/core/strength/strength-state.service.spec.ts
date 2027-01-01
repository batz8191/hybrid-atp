import { TestBed } from '@angular/core/testing';
import { TrainingSettingsService } from '../settings/training-settings.service';
import { StrengthStateService } from './strength-state.service';
import { StrengthComponent } from '../../pages/strength/strength.component';

describe('StrengthStateService & StrengthComponent fatigue decay refill', () => {
  const SETTINGS_KEY = 'hybrid-athlete.settings.v2';
  const PROGRAM_KEY = 'hybrid-athlete.strength-program.v4';
  const CURSOR_KEY = 'hybrid-athlete.strength-cursor.v1';

  beforeEach(() => {
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(PROGRAM_KEY);
    localStorage.removeItem(CURSOR_KEY);
    TestBed.configureTestingModule({});
  });

  afterEach(() => {
    localStorage.removeItem(SETTINGS_KEY);
    localStorage.removeItem(PROGRAM_KEY);
    localStorage.removeItem(CURSOR_KEY);
  });

  it('refills Meso 1 W3 from 71.7% to 72.8% when 8+ reps delta changes from 2.25% to 1.5% (3 sets)', () => {
    const settings = TestBed.inject(TrainingSettingsService);
    const strength = TestBed.inject(StrengthStateService);

    // Default (3 sets, 8 reps, 2.25% decay) -> W3 = 71.7%
    expect(strength.program().primaryProgression.defaultSets).toBe(3);
    expect(strength.program().primaryProgression.mesocycles[0].reps).toBe(8);
    expect(
      strength.program().primaryProgression.mesocycles[0].weeks[2].setSpecs.map((s) => s.percent),
    ).toEqual([71.7, 71.7, 71.7]);

    // Change 8+ reps delta to 1.5% and refill Meso 1
    settings.updateStrengthFatigueDecay({ reps8Plus: 1.5 });
    strength.refillMesocycleDefaults('primary', 1);

    expect(
      strength.program().primaryProgression.mesocycles[0].weeks[2].setSpecs.map((s) => s.percent),
    ).toEqual([72.8, 72.8, 72.8]);

    // With 4 sets at 1.5% decay, 75 * 0.985^3 = 71.675 -> 71.7%
    strength.updateTierBounds('primary', { defaultSets: 4 });
    strength.refillMesocycleDefaults('primary', 1);
    expect(
      strength.program().primaryProgression.mesocycles[0].weeks[2].setSpecs.map((s) => s.percent),
    ).toEqual([71.7, 71.7, 71.7, 71.7]);
  });

  it('updates the StrengthComponent input DOM value when Default % is clicked', async () => {
    const settings = TestBed.inject(TrainingSettingsService);
    const fixture = TestBed.createComponent(StrengthComponent);
    fixture.detectChanges();

    // Open Mesocycle Progression zippy
    const toggleBtn = fixture.nativeElement.querySelector('.zippy-toggle') as HTMLButtonElement;
    toggleBtn.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const inputsBefore = Array.from(
      fixture.nativeElement.querySelectorAll('.cell-input--pcts'),
    ) as HTMLInputElement[];
    expect(inputsBefore[2].value).toBe('71.7, 71.7, 71.7');

    // Update 8+ reps delta to 1.5% and click the first mesocycle's Default % button
    settings.updateStrengthFatigueDecay({ reps8Plus: 1.5 });
    const mesoDefaultBtn = fixture.nativeElement.querySelector(
      '.meso-card__controls button',
    ) as HTMLButtonElement;
    mesoDefaultBtn.click();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const inputsAfter = Array.from(
      fixture.nativeElement.querySelectorAll('.cell-input--pcts'),
    ) as HTMLInputElement[];
    expect(inputsAfter[2].value).toBe('72.8, 72.8, 72.8');
  });
});
