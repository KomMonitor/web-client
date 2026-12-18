import { AfterViewInit, Directive, ElementRef, NgZone, OnDestroy, inject } from '@angular/core';
import { bindPickerPanel } from './bounded-picker-panel';

@Directive({ selector: '[appBoundedPickerPanel]', standalone: true })
export class BoundedPickerPanelDirective implements AfterViewInit, OnDestroy {
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly zone = inject(NgZone);
  private cleanup: () => void = () => undefined;

  ngAfterViewInit(): void {
    this.zone.runOutsideAngular(() => {
      this.cleanup = bindPickerPanel(this.element.nativeElement);
    });
  }

  ngOnDestroy(): void {
    this.cleanup();
  }
}
