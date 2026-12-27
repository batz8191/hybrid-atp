import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ExerciseDefinition } from '../../../core/strength/strength.models';
import { ExercisePickerComponent } from './exercise-picker.component';

const SAMPLE_EXERCISES: ExerciseDefinition[] = [
  {
    name: 'Back Squat',
    equipment: 'barbell',
    types: ['lower', 'push'],
    primaryMuscles: ['Quads', 'Glutes'],
    secondaryMuscles: ['Hamstrings'],
  },
  {
    name: 'Incline Dumbbell Press',
    equipment: 'dumbbell',
    types: ['upper', 'push'],
    primaryMuscles: ['Upper Chest', 'Anterior Deltoids'],
    secondaryMuscles: ['Triceps'],
  },
  {
    name: 'Suitcase Carry',
    equipment: 'handles',
    types: ['lower', 'core'],
    primaryMuscles: ['Obliques', 'Abs'],
    secondaryMuscles: ['Glutes'],
  },
  {
    name: 'Cable Hammer Curl',
    equipment: 'cable',
    types: ['upper', 'pull'],
    primaryMuscles: ['Biceps'],
    secondaryMuscles: ['Forearms'],
  },
];

describe('ExercisePickerComponent', () => {
  let fixture: ComponentFixture<ExercisePickerComponent>;
  let component: ExercisePickerComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ExercisePickerComponent],
    }).compileComponents();

    fixture = TestBed.createComponent(ExercisePickerComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('exercises', SAMPLE_EXERCISES);
    fixture.componentRef.setInput('value', 'Back Squat');
    fixture.detectChanges();
  });

  it('displays the selected exercise value when closed', () => {
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    expect(input.value).toBe('Back Squat');
    expect(fixture.nativeElement.querySelector('.picker__menu')).toBeNull();
  });

  it('filters exercises by substring and multi-word tokens when typing', () => {
    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.dispatchEvent(new Event('focus'));
    fixture.detectChanges();

    input.value = 'carry';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    let options = Array.from(
      fixture.nativeElement.querySelectorAll('.picker__option strong'),
    ).map((el) => (el as HTMLElement).textContent?.trim());
    expect(options).toEqual(['Suitcase Carry']);

    input.value = 'incline dumb';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    options = Array.from(
      fixture.nativeElement.querySelectorAll('.picker__option strong'),
    ).map((el) => (el as HTMLElement).textContent?.trim());
    expect(options).toEqual(['Incline Dumbbell Press']);
  });

  it('emits valueChange when an option is clicked', () => {
    const emitted: string[] = [];
    component.valueChange.subscribe((val) => emitted.push(val));

    const input = fixture.nativeElement.querySelector('input') as HTMLInputElement;
    input.dispatchEvent(new Event('focus'));
    input.value = 'curl';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();

    const optBtn = fixture.nativeElement.querySelector('.picker__option') as HTMLButtonElement;
    optBtn.click();
    fixture.detectChanges();

    expect(emitted).toEqual(['Cable Hammer Curl']);
    expect(fixture.nativeElement.querySelector('.picker__menu')).toBeNull();
  });
});
