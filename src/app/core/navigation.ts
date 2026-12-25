export type NavIconId = 'weekly-plan' | 'strength' | 'workout-tracker' | 'atp' | 'tools' | 'settings';

export interface NavTab {
  path: string;
  label: string;
  ariaLabel: string;
  headerTitle: string;
  subtitle: string;
  icon: NavIconId;
}

export const NAV_TABS: readonly NavTab[] = [
  {
    path: '/weekly-plan',
    label: 'Weekly Plan',
    ariaLabel: 'Weekly Plan',
    headerTitle: 'Weekly Plan',
    subtitle: 'Strength & endurance schedule',
    icon: 'weekly-plan',
  },
  {
    path: '/workout-tracker',
    label: 'Tracker',
    ariaLabel: 'Workout Tracker',
    headerTitle: 'Workout Tracker',
    subtitle: 'Log sessions, sets & splits',
    icon: 'workout-tracker',
  },
  {
    path: '/strength',
    label: 'Strength',
    ariaLabel: 'Strength Program',
    headerTitle: 'Strength Program',
    subtitle: '4-week × 4-day workouts, AMRAP & 1RM tracking',
    icon: 'strength',
  },
  {
    path: '/atp',
    label: 'ATP',
    ariaLabel: 'Annual Training Plan',
    headerTitle: 'Annual Training Plan',
    subtitle: 'Macrocycles, blocks & peak events',
    icon: 'atp',
  },
  {
    path: '/tools',
    label: 'Tools',
    ariaLabel: 'Training Tools',
    headerTitle: 'Tools',
    subtitle: 'Calculators, zones & pacing',
    icon: 'tools',
  },
  {
    path: '/settings',
    label: 'Settings',
    ariaLabel: 'Settings',
    headerTitle: 'Settings',
    subtitle: 'Profile, units & preferences',
    icon: 'settings',
  },
] as const;
