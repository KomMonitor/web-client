import {
  AfterViewInit,
  Directive,
  ElementRef,
  Input,
  OnChanges,
  OnDestroy,
  inject,
} from '@angular/core';
import { DualListBoxComponent } from '../../customElements/dual-list-box/dual-list-box.component';

/** Add labels and keyboard transfers without changing the shared legacy control. */
@Directive({ selector: 'app-dual-list-box[appGrantAccessible]', standalone: true })
export class GrantDualListAccessibilityDirective implements AfterViewInit, OnChanges, OnDestroy {
  @Input('appGrantAccessible') grantAccessible = '';
  @Input() availableLabel = '';
  @Input() selectedLabel = '';
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly dual = inject(DualListBoxComponent);
  private readonly keydown = (event: KeyboardEvent) => {
    if (event.key !== 'Enter' && event.key !== ' ') return;
    const selects = Array.from(this.element.nativeElement.querySelectorAll('select'));
    const select = event.target as HTMLSelectElement;
    const side = selects.indexOf(select);
    if (side < 0 || select.matches(':disabled')) return;
    const item = (
      side === 0 ? this.dual.displayedAvailableElements : this.dual.displayedSelectedElements
    )[select.selectedIndex];
    if (!item) return;
    event.preventDefault();
    if (side === 0) this.dual.onAvailableElementClick(item);
    else this.dual.onSelectedElementClick(item);
  };
  ngAfterViewInit(): void {
    this.label();
    this.element.nativeElement.addEventListener('keydown', this.keydown);
  }
  ngOnChanges(): void {
    this.label();
  }
  ngOnDestroy(): void {
    this.element.nativeElement.removeEventListener('keydown', this.keydown);
  }
  private label(): void {
    for (const selector of ['select', 'input']) {
      this.element.nativeElement.querySelectorAll(selector).forEach((element, index) => {
        element.setAttribute(
          'aria-label',
          `${this.grantAccessible}, ${index === 0 ? this.availableLabel : this.selectedLabel}`
        );
      });
    }
  }
}
