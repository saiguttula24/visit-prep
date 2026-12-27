import { Component, ElementRef, inject, viewChild } from '@angular/core';
import { VisitStore } from './visit-store';

@Component({
  selector: 'app-about',
  templateUrl: './about.html',
})
export class About {
  protected readonly store = inject(VisitStore);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  open(): void {
    this.dialog().nativeElement.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  /** A click on the dialog itself, not on something inside it, is a click on the backdrop. */
  protected closeOutside(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}
