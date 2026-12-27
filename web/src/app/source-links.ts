import { Component, effect, inject, signal } from '@angular/core';
import { VisitStore } from './visit-store';

/** Draws a stroke from the line somebody points at to each of its sources in the record. Only for wide screens. */
@Component({
  selector: 'app-source-links',
  template: `<svg class="links" aria-hidden="true">@for (path of paths(); track $index) { <path [attr.d]="path" pathLength="1" /> }</svg>`,
})
export class SourceLinks {
  private readonly store = inject(VisitStore);
  protected readonly paths = signal<string[]>([]);

  constructor() {
    effect((onCleanup) => {
      const active = this.store.active();
      this.paths.set([]);
      if (!active) return;
      const draw = () => this.paths.set(this.measure(active.key, active.sources));
      const frame = requestAnimationFrame(draw), end = new AbortController();
      // Both sheets scroll on their own, and that can only be heard on the way down
      addEventListener('scroll', draw, { capture: true, passive: true, signal: end.signal });
      addEventListener('resize', draw, { signal: end.signal });
      onCleanup(() => {
        cancelAnimationFrame(frame);
        end.abort();
      });
    });
  }

  private measure(key: string, sources: string[]): string[] {
    const line = document.querySelector(`[data-line="${CSS.escape(key)}"]`)?.getBoundingClientRect();
    const sheet = document.querySelector('.sheet.record')?.getBoundingClientRect();
    if (!line || !sheet || innerWidth < 1000) return [];

    const from = { x: line.left + 2, y: Math.max(line.top + 14, Math.min(line.top + 26, line.bottom - 8)) };
    return sources.flatMap((id) => {
      const element = document.querySelector(`[data-entry="${id}"] .marked`), mark = element?.getClientRects()[0];
      if (!mark || mark.top < sheet.top + 4 || mark.bottom > sheet.bottom - 4) return [];
      // What follows on the same line, such as "low", stays readable
      const rest = element!.nextElementSibling?.getBoundingClientRect(), right = rest && rest.top < mark.bottom && rest.right > mark.right ? rest.right : mark.right;
      const to = { x: right + 4, y: mark.top + mark.height / 2 }, bend = Math.max(40, (from.x - to.x) * 0.45);
      return [`M${from.x.toFixed(1)} ${from.y.toFixed(1)}C${(from.x - bend).toFixed(1)} ${from.y.toFixed(1)} ${(to.x + bend).toFixed(1)} ${to.y.toFixed(1)} ${to.x.toFixed(1)} ${to.y.toFixed(1)}`];
    });
  }
}
