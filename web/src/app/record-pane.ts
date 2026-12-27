import { Component, computed, effect, ElementRef, inject, viewChild } from '@angular/core';
import type { ChartNote, RecordEntry, Section } from '../../../api/src/contract';
import { findPassage, formatDate, formatStart, keepUnits } from './format';
import { Trend } from './trend';
import { getGroups, VisitStore } from './visit-store';

const TITLES: Record<Section, string> = {
  problems: 'Problems and history', medicines: 'Medicines', allergies: 'Allergies', results: 'Results',
  prevention: 'Prevention', visits: 'Visits and calls', documents: 'Letters',
};

@Component({
  selector: 'app-record-pane',
  imports: [Trend],
  templateUrl: './record-pane.html',
})
export class RecordPane {
  protected readonly store = inject(VisitStore);
  protected readonly formatDate = formatDate;
  protected readonly keepUnits = keepUnits;
  private readonly sheet = viewChild.required<ElementRef<HTMLElement>>('sheet');

  protected readonly sections = computed(() => (Object.keys(TITLES) as Section[])
    .map((id) => ({ id, title: TITLES[id], entries: this.store.visit().record.filter((entry) => entry.section === id && !this.isRefill(entry)) }))
    .filter(({ entries }) => entries.length > 0));
  protected readonly refills = computed(() => this.store.visit().record.filter((entry) => this.isRefill(entry)));
  /** Earlier values of the same test belong together, newest first */
  protected readonly tests = computed(() => {
    const tests = new Map<string, RecordEntry[]>();
    for (const entry of this.store.visit().record) {
      if (entry.section === 'results') tests.set(entry.title, [...(tests.get(entry.title) ?? []), entry]);
    }
    return [...tests].map(([title, entries]) => ({ title, entries, range: entries[0].range }));
  });
  protected readonly marked = computed(() => this.store.active()?.sources ?? []);

  constructor() {
    // Whoever rests on a line sees its first source. Passing over a line does not move the record.
    effect((onCleanup) => {
      const line = this.store.pointed(), source = line?.sources[0];
      if (!line || !source) return;
      const rest = setTimeout(() => {
        const hasOpenedOne = this.store.pinned()?.key === line.key;
        if (!hasOpenedOne && !this.isVisible(source)) this.scrollTo(source);
      }, 160);
      onCleanup(() => clearTimeout(rest));
    });
    effect(() => {
      const shown = this.store.shown();
      if (shown) requestAnimationFrame(() => this.scrollTo(shown.entry));
    });
    effect(() => {
      this.store.selected();
      this.sheet().nativeElement.scrollTop = 0;
    });
  }

  /** What stands in front of a line that is neither a result nor a visit */
  protected when({ section, code, status, date }: RecordEntry): string {
    // 'Never smoked' and 'No known allergies' carry the day somebody asked
    if (section === 'prevention' || code === 'no-known-allergies' || code === 'smoking-never') return formatDate(date);
    if (status === 'resolved' || status === 'stopped') return formatStart(date);
    return `${code === 'smoking-former' ? 'quit' : 'since'} ${formatStart(date)}`;
  }

  protected groupLines({ lines }: ChartNote) {
    return getGroups(this.store.firstName())
      .map(({ id, title }) => ({ title, lines: lines.filter(({ group }) => group === id) }))
      .filter((group) => group.lines.length > 0);
  }

  protected isMarked(id: string): boolean {
    return this.marked().includes(id);
  }

  /** Before, matching and after part of a note. Only the match gets marked, or the title if nothing matches. */
  protected split(entry: RecordEntry): [string, string, string] {
    const active = this.store.active(), text = keepUnits(entry.note ?? entry.text);
    return active && this.isMarked(entry.id) ? findPassage(text, active.text) : [text, '', ''];
  }

  private isRefill({ code }: RecordEntry): boolean {
    return !!code?.endsWith('-refill');
  }

  private find(id: string): HTMLElement | null {
    return this.sheet().nativeElement.querySelector(`[data-entry="${id}"]`);
  }

  private isVisible(id: string): boolean {
    const box = this.find(id)?.getBoundingClientRect(), sheet = this.sheet().nativeElement.getBoundingClientRect();
    return !!box && box.top >= sheet.top + 8 && box.top <= sheet.bottom - 40;
  }

  private scrollTo(id: string): void {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    this.find(id)?.scrollIntoView({ block: 'center', behavior: calm ? 'auto' : 'smooth' });
  }
}
