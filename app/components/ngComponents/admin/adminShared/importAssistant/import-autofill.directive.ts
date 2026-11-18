import {
  Directive,
  DoCheck,
  ElementRef,
  HostListener,
  Input,
  OnDestroy,
  OnInit,
  Renderer2,
  inject,
} from '@angular/core';
import { NgControl, NgModel } from '@angular/forms';
import { Subscription } from 'rxjs';
import { ImportAutofill } from './import-autofill';

let nextHint = 0;

/** Adds a visible, associated provenance hint without changing labels or validation. */
@Directive({ selector: '[appImportAutofill]', standalone: true })
export class ImportAutofillDirective implements DoCheck, OnInit, OnDestroy {
  @Input({ required: true }) appImportAutofill!: ImportAutofill;
  @Input({ required: true }) autofillField = '';
  @Input() autofillValue?: unknown;
  private readonly control = inject(NgControl, { self: true, optional: true });
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly renderer = inject(Renderer2);
  private hint?: HTMLElement;
  private readonly hintId = `import-autofill-${++nextHint}`;
  private changes?: Subscription;

  ngOnInit(): void {
    // Reactive custom controls need no native input/change event. Programmatic
    // default writers set provenance after writing, and draft adapters restore it.
    // NgModel writes asynchronously, so its view events are handled below instead.
    if (this.control && !(this.control instanceof NgModel))
      this.changes = this.control.valueChanges?.subscribe(() => this.manual());
  }

  @HostListener('input')
  @HostListener('change')
  manual(): void {
    this.appImportAutofill.touch(this.autofillField);
    this.render('');
  }
  ngDoCheck(): void {
    this.renderer.setAttribute(this.host, 'data-autofill-field', this.autofillField);
    this.render(
      this.appImportAutofill.label(
        this.autofillField,
        this.control ? this.control.value : this.autofillValue
      )
    );
  }
  private render(label: string): void {
    if (label) {
      if (!this.hint && this.host.parentNode) {
        this.hint = this.renderer.createElement('small');
        this.renderer.setAttribute(this.hint, 'id', this.hintId);
        this.renderer.setAttribute(this.hint, 'class', 'import-autofill-hint');
        this.renderer.setStyle(this.hint, 'display', 'block');
        this.renderer.setStyle(this.hint, 'color', '#176d8d');
        this.renderer.setStyle(this.hint, 'font-size', '12px');
        this.renderer.setStyle(this.hint, 'font-weight', '400');
        this.renderer.setStyle(this.hint, 'line-height', '1.5');
        this.renderer.insertBefore(this.host.parentNode, this.hint, this.host.nextSibling);
      }
      this.renderer.setProperty(this.hint, 'textContent', label);
      this.renderer.addClass(this.host, 'import-autofill');
      // Preserve validation borders and the existing keyboard focus ring.
      this.renderer.setStyle(this.host, 'background-color', '#edf6f9');
      const descriptions = new Set(
        (this.host.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
      );
      descriptions.add(this.hintId);
      this.renderer.setAttribute(this.host, 'aria-describedby', [...descriptions].join(' '));
    } else {
      this.renderer.removeClass(this.host, 'import-autofill');
      this.renderer.removeStyle(this.host, 'background-color');
      if (this.hint?.parentNode) this.renderer.removeChild(this.hint.parentNode, this.hint);
      this.hint = undefined;
      const descriptions = (this.host.getAttribute('aria-describedby') ?? '')
        .split(' ')
        .filter((id) => id && id !== this.hintId);
      if (descriptions.length)
        this.renderer.setAttribute(this.host, 'aria-describedby', descriptions.join(' '));
      else this.renderer.removeAttribute(this.host, 'aria-describedby');
    }
  }
  ngOnDestroy(): void {
    this.changes?.unsubscribe();
    this.render('');
  }
}
