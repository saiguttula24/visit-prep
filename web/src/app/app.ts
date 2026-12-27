import { Component, effect, inject } from '@angular/core';
import { About } from './about';
import { BriefPane } from './brief-pane';
import { RecordPane } from './record-pane';
import { SourceLinks } from './source-links';
import { VisitStore } from './visit-store';

@Component({
  selector: 'app-root',
  imports: [About, BriefPane, RecordPane, SourceLinks],
  templateUrl: './app.html',
  host: { '(window:hashchange)': 'openFromAddress()', '(window:keydown.escape)': 'store.release()' },
})
export class App {
  protected readonly store = inject(VisitStore);

  constructor() {
    this.store.start(location.hash.slice(1));

    effect(() => {
      const patient = this.store.patient();
      if (!patient) return;
      document.title = `${patient.name} | VisitPrep`;
      requestAnimationFrame(() => document.querySelector('.schedule [aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'center' }));
    });

    // On phones both sheets share the scrolling of the page, so each one gets its own place back
    let shown = this.store.view(), places = { brief: 0, record: 0 }, patient = '';
    effect(() => {
      const view = this.store.view(), selected = this.store.selected();
      if (selected !== patient) places = { brief: 0, record: 0 };
      else if (view !== shown) {
        places[shown] = scrollY;
        requestAnimationFrame(() => scrollTo(0, places[view]));
      }
      shown = view;
      patient = selected;
    });
  }

  protected reload(): void {
    location.reload();
  }

  protected openFromAddress(): void {
    const id = location.hash.slice(1);
    if (id !== this.store.selected() && this.store.patients().some((patient) => patient.id === id)) this.store.select(id);
  }
}
