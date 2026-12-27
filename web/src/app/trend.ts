import { Component, computed, input } from '@angular/core';
import type { RecordEntry } from '../../../api/src/contract';

const WIDTH = 104, HEIGHT = 32, PAD = 5;

/** Small line of the earlier values with the goal. The values themselves are listed next to it, so it needs no labels. */
@Component({
  selector: 'app-trend',
  template: `
    <svg [attr.viewBox]="'0 0 ${WIDTH} ${HEIGHT}'" width="${WIDTH}" height="${HEIGHT}" role="img" [attr.aria-label]="label()">
      @if (goal() !== undefined) { <line class="goal" x1="0" x2="${WIDTH}" [attr.y1]="goal()" [attr.y2]="goal()" /> }
      <path class="past" [attr.d]="path()" />
      @for (point of points(); track point.id) {
        <circle [class.now]="$last" [class.pointed]="marked().includes(point.id)" [attr.cx]="point.x" [attr.cy]="point.y" [attr.r]="$last || marked().includes(point.id) ? 4 : 2" />
      }
    </svg>
  `,
})
export class Trend {
  /** Newest first, as in the record */
  readonly entries = input.required<RecordEntry[]>();
  readonly marked = input<string[]>([]);

  private readonly values = computed(() => this.entries().filter(({ value }) => value !== undefined).map((entry) => ({ ...entry, value: entry.value! })).reverse());
  /** 'below 7' and 'above 60' have one goal. A range such as '13.5 to 17.5' shows its lower end. */
  private readonly goalValue = computed(() => {
    const number = this.entries()[0]?.range?.match(/\d+(?:\.\d+)?/)?.[0];
    return number === undefined ? undefined : Number(number);
  });
  private readonly scale = computed(() => {
    const numbers = [...this.values().map(({ value }) => value), ...(this.goalValue() === undefined ? [] : [this.goalValue()!])];
    const low = Math.min(...numbers), high = Math.max(...numbers), middle = (low + high) / 2;
    // Small changes have to look small, so the full height is at least a fifth of the value
    const room = Math.max(high - low, high * 0.2);
    return (value: number) => Math.round((HEIGHT / 2 - ((value - middle) / room) * (HEIGHT - 2 * PAD)) * 10) / 10;
  });

  protected readonly goal = computed(() => (this.goalValue() === undefined ? undefined : this.scale()(this.goalValue()!)));
  protected readonly points = computed(() => {
    const times = this.values().map(({ date }) => Date.parse(date)), first = times[0], span = times[times.length - 1] - first || 1;
    return this.values().map(({ id, value }, position) => ({ id, x: Math.round((PAD + ((times[position] - first) / span) * (WIDTH - 2 * PAD)) * 10) / 10, y: this.scale()(value) }));
  });
  protected readonly path = computed(() => this.points().map(({ x, y }, position) => `${position ? 'L' : 'M'}${x} ${y}`).join(''));
  protected readonly label = computed(() => `From ${this.values()[0]?.text} to ${this.values().at(-1)?.text}`);
}
