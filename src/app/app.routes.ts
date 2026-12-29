import { Routes } from '@angular/router';

export const routes: Routes = [
  {
    path: '',
    pathMatch: 'full',
    redirectTo: 'weekly-plan',
  },
  {
    path: 'weekly-plan',
    title: 'Weekly Plan · Hybrid Athlete',
    loadComponent: () =>
      import('./pages/weekly-plan/weekly-plan.component').then((m) => m.WeeklyPlanComponent),
  },
  {
    path: 'strength',
    title: 'Strength · Hybrid Athlete',
    loadComponent: () =>
      import('./pages/strength/strength.component').then((m) => m.StrengthComponent),
  },
  {
    path: 'workout-tracker',
    title: 'Workout Tracker · Hybrid Athlete',
    loadComponent: () =>
      import('./pages/workout-tracker/workout-tracker.component').then(
        (m) => m.WorkoutTrackerComponent,
      ),
  },
  {
    path: 'atp',
    title: 'ATP · Hybrid Athlete',
    loadComponent: () => import('./pages/atp/atp.component').then((m) => m.AtpComponent),
  },
  {
    path: 'tools',
    title: 'Tools · Hybrid Athlete',
    loadComponent: () => import('./pages/tools/tools.component').then((m) => m.ToolsComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'strength-levels' },
      {
        path: 'strength-levels',
        title: 'Strength Levels · Tools · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/tools/strength-levels/tools-strength-levels.component').then(
            (m) => m.ToolsStrengthLevelsComponent,
          ),
      },
      {
        path: 'strength-converter',
        title: 'Strength Converter · Tools · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/tools/strength-converter/tools-strength-converter.component').then(
            (m) => m.ToolsStrengthConverterComponent,
          ),
      },
      {
        path: 'fit-analyzer',
        title: 'FIT Analyzer · Tools · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/tools/fit-analyzer/tools-fit-analyzer.component').then(
            (m) => m.ToolsFitAnalyzerComponent,
          ),
      },
      {
        path: 'threshold-calculator',
        title: 'Threshold Calculator · Tools · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/tools/threshold-calculator/tools-threshold-calculator.component').then(
            (m) => m.ToolsThresholdCalculatorComponent,
          ),
      },
      {
        path: 'zones',
        redirectTo: '/settings/zones',
      },
      {
        path: 'training-load',
        title: 'Training Load · Tools · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/tools/training-load/tools-training-load.component').then(
            (m) => m.ToolsTrainingLoadComponent,
          ),
      },
    ],
  },
  {
    path: 'settings',
    title: 'Settings · Hybrid Athlete',
    loadComponent: () =>
      import('./pages/settings/settings.component').then((m) => m.SettingsComponent),
    children: [
      { path: '', pathMatch: 'full', redirectTo: 'exercises' },
      {
        path: 'exercises',
        title: 'Exercises · Settings · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/settings/exercises/settings-exercises.component').then(
            (m) => m.SettingsExercisesComponent,
          ),
      },
      {
        path: 'training-maxes',
        title: 'Training Maxes · Settings · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/settings/training-maxes/settings-training-maxes.component').then(
            (m) => m.SettingsTrainingMaxesComponent,
          ),
      },
      {
        path: 'units',
        title: 'Units · Settings · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/settings/units/settings-units.component').then(
            (m) => m.SettingsUnitsComponent,
          ),
      },
      {
        path: 'equipment',
        title: 'Equipment · Settings · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/settings/equipment/settings-equipment.component').then(
            (m) => m.SettingsEquipmentComponent,
          ),
      },
      {
        path: 'types',
        title: 'Weight Types · Settings · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/settings/types/settings-types.component').then(
            (m) => m.SettingsTypesComponent,
          ),
      },
      {
        path: 'zones',
        title: 'Zones & Caps · Settings · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/settings/zones/settings-zones.component').then(
            (m) => m.SettingsZonesComponent,
          ),
      },
      {
        path: 'sync',
        title: 'Cloud Sync · Settings · Hybrid Athlete',
        loadComponent: () =>
          import('./pages/settings/sync/settings-sync.component').then(
            (m) => m.SettingsSyncComponent,
          ),
      },
    ],
  },
  {
    path: '**',
    redirectTo: 'weekly-plan',
  },
];
