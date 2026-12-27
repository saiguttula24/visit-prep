import { Component, computed, ElementRef, inject, input, signal, viewChild } from '@angular/core';
import { keepUnits, nameSources } from './format';
import { type Line, VisitStore } from './visit-store';

const KINDS = { safety: 'Safety', watch: 'Watch', overdue: 'Overdue' };

/** One line of the brief: its text, its sources, and what the person decides about it */
@Component({
  selector: 'app-line-row',
  templateUrl: './line-row.html',
  host: {
    class: 'line',
    '[attr.data-line]': 'line().key',
    '[class.approved]': `line().decision === 'approved'`,
    '[class.removed]': `line().decision === 'removed'`,
    '[class.safety]': `line().finding?.kind === 'safety'`,
    '[class.pointed]': 'store.active()?.key === line().key',
    '(mouseenter)': 'store.pointed.set(line())',
    '(mouseleave)': 'store.pointed.set(null)',
    '(focusin)': 'store.pointed.set(line())',
    '(focusout)': 'store.pointed.set(null)',
  },
})
export class LineRow {
  protected readonly store = inject(VisitStore);
  readonly line = input.required<Line>();
  protected readonly isEditing = signal(false);
  protected readonly text = computed(() => keepUnits(this.line().text));
  protected readonly kind = computed(() => (this.line().finding ? KINDS[this.line().finding!.kind] : ''));
  protected readonly isLocked = computed(() => !!this.store.visit().saved);
  protected readonly sources = computed(() => nameSources(this.line().sources.flatMap((id) => this.store.entries().get(id) ?? [])));
  private readonly editor = viewChild<ElementRef<HTMLTextAreaElement>>('editor');

  protected toggle(): void {
    this.store.decide(this.line().key, this.line().decision === 'approved' ? 'open' : 'approved');
  }

  protected edit(): void {
    this.isEditing.set(true);
    setTimeout(() => this.editor()?.nativeElement.focus());
  }

  protected finish(text: string): void {
    this.isEditing.set(false);
    this.store.rewrite(this.line().key, text);
  }
}
