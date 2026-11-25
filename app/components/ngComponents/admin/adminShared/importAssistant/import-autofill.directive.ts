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
  @Input({ required: true }) appImportAutofill?: ImportAutofill;
  @Input({ required: true }) autofillField = '';
  @Input() autofillValue?: unknown;
  private readonly control = inject(NgControl, { self: true, optional: true });
  private readonly host = inject(ElementRef<HTMLElement>).nativeElement;
  private readonly renderer = inject(Renderer2);
  private hint?: HTMLElement;
  private icon?: HTMLElement;
  private hintText?: HTMLElement;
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
    this.appImportAutofill?.touch(this.autofillField);
    this.render('');
  }
  ngDoCheck(): void {
    this.renderer.setAttribute(this.host, 'data-autofill-field', this.autofillField);
    // NgModel has the bound value before it updates its form control asynchronously.
    const value = this.control ? this.control.value : this.autofillValue;
    const modelValue = this.control instanceof NgModel ? this.control.model : value;
    this.render(
      this.appImportAutofill?.label(this.autofillField, modelValue) ?? '',
      this.appImportAutofill?.source(this.autofillField, modelValue) === 'analysis'
    );
  }
  private render(label: string, recognized = false): void {
    if (label) {
      if (!this.hint && this.host.parentNode) {
        this.hint = this.renderer.createElement('small');
        this.icon = this.renderer.createElement('span');
        this.hintText = this.renderer.createElement('span');
        this.renderer.setAttribute(this.icon, 'aria-hidden', 'true');
        this.renderer.setStyle(this.icon, 'margin-inline-end', '0.35em');
        this.renderer.setProperty(this.icon, 'textContent', '✓');
        this.renderer.setAttribute(this.hintText, 'class', 'import-autofill-label');
        this.renderer.appendChild(this.hint, this.icon);
        this.renderer.appendChild(this.hint, this.hintText);
        this.renderer.setAttribute(this.hint, 'id', this.hintId);
        this.renderer.setAttribute(this.hint, 'class', 'import-autofill-hint');
        this.renderer.setStyle(this.hint, 'display', 'block');
        this.renderer.setStyle(this.hint, 'font-size', '12px');
        this.renderer.setStyle(this.hint, 'font-weight', '400');
        this.renderer.setStyle(this.hint, 'line-height', '1.5');
        this.renderer.insertBefore(this.host.parentNode, this.hint, this.host.nextSibling);
      }
      if (!this.hint) return;
      this.renderer.setProperty(this.hintText, 'textContent', label);
      this.renderer.setProperty(this.icon, 'hidden', !recognized);
      this.renderer.setStyle(this.hint, 'color', recognized ? '#24683d' : '#176d8d');
      this.renderer.addClass(this.host, 'import-autofill');
      if (recognized) {
        this.renderer.addClass(this.host, 'import-autofill-recognized');
      } else {
        this.renderer.removeClass(this.host, 'import-autofill-recognized');
      }
      this.renderer.setStyle(this.host, 'background-color', '#edf6f9');
      const descriptions = new Set(
        (this.host.getAttribute('aria-describedby') ?? '').split(' ').filter(Boolean)
      );
      descriptions.add(this.hintId);
      this.renderer.setAttribute(this.host, 'aria-describedby', [...descriptions].join(' '));
    } else {
      this.renderer.removeClass(this.host, 'import-autofill');
      this.renderer.removeClass(this.host, 'import-autofill-recognized');
      this.renderer.removeStyle(this.host, 'background-color');
      if (this.hint?.parentNode) this.renderer.removeChild(this.hint.parentNode, this.hint);
      this.hint = undefined;
      this.icon = undefined;
      this.hintText = undefined;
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
