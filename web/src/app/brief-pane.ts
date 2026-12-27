import { Component, computed, effect, ElementRef, inject, viewChild } from '@angular/core';
import { explainIds, formatDate } from './format';
import { LineRow } from './line-row';
import { getGroups, VisitStore } from './visit-store';

@Component({
  selector: 'app-brief-pane',
  imports: [LineRow],
  templateUrl: './brief-pane.html',
})
export class BriefPane {
  protected readonly store = inject(VisitStore);
  protected readonly explainIds = explainIds;
  protected readonly formatDate = formatDate;
  private readonly sheet = viewChild.required<ElementRef<HTMLElement>>('sheet');

  protected readonly groups = computed(() => {
    const lines = this.store.visit().lines;
    return getGroups(this.store.firstName()).map((group) => ({ ...group, lines: lines.filter((line) => line.group === group.id) }));
  });

  constructor() {
    effect(() => {
      this.store.selected();
      this.store.visit().state;
      this.sheet().nativeElement.scrollTop = 0;
    });
  }
}
