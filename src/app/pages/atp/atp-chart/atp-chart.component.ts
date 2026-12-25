import { Component, computed, input, signal } from '@angular/core';
import { AtpWeekPlan } from '../../../core/atp/atp.models';

interface ChartBar {
  week: AtpWeekPlan;
  x: number;
  width: number;
  y: number;
  height: number;
  centerX: number;
}

@Component({
  selector: 'app-atp-chart',
  standalone: true,
  templateUrl: './atp-chart.component.html',
  styleUrl: './atp-chart.component.scss',
})
export class AtpChartComponent {
  readonly weeks = input.required<readonly AtpWeekPlan[]>();
  readonly minTsbFloor = input<number>(-40);

  protected readonly selectedWeekNumber = signal<number | null>(null);

  protected readonly viewWidth = 760;
  protected readonly viewHeight = 280;
  protected readonly padTop = 34;
  protected readonly padRight = 46;
  protected readonly padBottom = 34;
  protected readonly padLeft = 46;

  protected readonly plotWidth = this.viewWidth - this.padLeft - this.padRight;
  protected readonly plotHeight = this.viewHeight - this.padTop - this.padBottom;

  protected readonly selectedWeek = computed<AtpWeekPlan | null>(() => {
    const list = this.weeks();
    if (list.length === 0) return null;
    const target = this.selectedWeekNumber();
    return list.find((w) => w.weekNumber === target) ?? list[list.length - 1];
  });

  protected readonly chartModel = computed(() => {
    const list = this.weeks();
    const floor = this.minTsbFloor();

    if (list.length === 0) {
      return null;
    }

    const maxTss = Math.max(
      100,
      Math.ceil(Math.max(...list.map((w) => w.plannedWeeklyTss)) / 100) * 100,
    );

    const pmcValues: number[] = [floor, 0];
    for (const w of list) {
      pmcValues.push(w.endCtl, w.endAtl, w.endTsb, w.minDailyTsb);
    }
    const rawMinPmc = Math.min(...pmcValues);
    const rawMaxPmc = Math.max(...pmcValues);
    const minPmc = Math.floor((rawMinPmc - 8) / 10) * 10;
    const maxPmc = Math.max(20, Math.ceil((rawMaxPmc + 10) / 10) * 10);
    const pmcSpan = Math.max(1, maxPmc - minPmc);

    const yForPmc = (val: number) =>
      this.padTop + this.plotHeight - ((val - minPmc) / pmcSpan) * this.plotHeight;

    const yForTss = (tss: number) =>
      this.padTop + this.plotHeight - (tss / maxTss) * this.plotHeight;

    const stepX = this.plotWidth / list.length;
    const barWidth = Math.max(4, Math.min(28, stepX * 0.62));

    const bars: ChartBar[] = list.map((week, idx) => {
      const centerX = this.padLeft + stepX * idx + stepX / 2;
      const y = yForTss(week.plannedWeeklyTss);
      return {
        week,
        x: centerX - barWidth / 2,
        width: barWidth,
        y,
        height: Math.max(0, this.padTop + this.plotHeight - y),
        centerX,
      };
    });

    const buildPath = (selector: (w: AtpWeekPlan) => number) =>
      bars
        .map((bar, i) => `${i === 0 ? 'M' : 'L'} ${bar.centerX.toFixed(1)} ${yForPmc(selector(bar.week)).toFixed(1)}`)
        .join(' ');

    const ctlPath = buildPath((w) => w.endCtl);
    const atlPath = buildPath((w) => w.endAtl);
    const tsbPath = buildPath((w) => w.endTsb);

    const floorY = yForPmc(floor);
    const zeroY = yForPmc(0);

    // Y-axis ticks (5 evenly spaced)
    const tickCount = 4;
    const leftTicks = Array.from({ length: tickCount + 1 }, (_, i) => {
      const value = Math.round(minPmc + (pmcSpan * i) / tickCount);
      return { value, y: yForPmc(value) };
    });

    const rightTicks = Array.from({ length: tickCount + 1 }, (_, i) => {
      const value = Math.round((maxTss * i) / tickCount);
      return { value, y: yForTss(value) };
    });

    const labelStep = Math.max(1, Math.ceil(list.length / 10));

    return {
      bars,
      ctlPath,
      atlPath,
      tsbPath,
      floorY,
      zeroY,
      leftTicks,
      rightTicks,
      labelStep,
      yForPmc,
    };
  });

  protected selectWeek(weekNumber: number): void {
    this.selectedWeekNumber.set(weekNumber);
  }
}
