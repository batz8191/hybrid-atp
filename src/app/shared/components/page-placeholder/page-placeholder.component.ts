import { Component, input } from '@angular/core';

export interface PlaceholderSection {
  title: string;
  description: string;
  tag: 'Strength' | 'Endurance' | 'Hybrid' | 'Utility' | 'System';
}

@Component({
  selector: 'app-page-placeholder',
  standalone: true,
  templateUrl: './page-placeholder.component.html',
  styleUrl: './page-placeholder.component.scss',
})
export class PagePlaceholderComponent {
  readonly badge = input.required<string>();
  readonly title = input.required<string>();
  readonly description = input.required<string>();
  readonly sections = input.required<readonly PlaceholderSection[]>();
}
