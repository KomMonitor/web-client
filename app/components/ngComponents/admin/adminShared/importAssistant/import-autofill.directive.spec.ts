import { Component } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { FormControl, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { ImportAutofill } from './import-autofill';
import { ImportAutofillDirective } from './import-autofill.directive';

@Component({
  imports: [FormsModule, ImportAutofillDirective],
  template: `<label
      >Source column<input
        aria-describedby="existing-error"
        class="is-invalid"
        [appImportAutofill]="origin"
        autofillField="column"
        [(ngModel)]="value"
    /></label>
    <span id="existing-error">Existing validation</span>`,
})
class Host {
  origin = new ImportAutofill();
  value = 'ID';
}
@Component({
  imports: [ReactiveFormsModule, ImportAutofillDirective],
  template: `<input [appImportAutofill]="origin" autofillField="column" [formControl]="control" />`,
})
class ReactiveHost {
  origin = new ImportAutofill();
  control = new FormControl('ID');
}
describe('ImportAutofillDirective provenance and accessibility', () => {
  it('clears equal reactive custom-control writes and permits explicit default and draft restoration', () => {
    const fixture = TestBed.createComponent(ReactiveHost);
    fixture.detectChanges();
    const host = fixture.componentInstance;
    host.origin.set('column', 'ID');
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    expect(input.classList.contains('import-autofill')).toBe(true);
    host.control.setValue('ID');
    fixture.detectChanges();
    expect(input.classList.contains('import-autofill')).toBe(false);
    host.control.setValue('NAME');
    host.origin.set('column', 'NAME', 'system');
    const draftOrigin = host.origin.snapshot();
    host.control.setValue('NAME');
    host.origin.restore(draftOrigin);
    expect(host.origin.isManual('column')).toBe(false);
    fixture.detectChanges();
    expect(input.classList.contains('import-autofill')).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('Automatisch vorbelegt');
    fixture.destroy();
  });
  it('associates a visible hint while preserving validation and removes it on equal manual input', async () => {
    const fixture = TestBed.createComponent(Host);
    fixture.componentInstance.origin.set('column', 'ID');
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    const input: HTMLInputElement = fixture.nativeElement.querySelector('input');
    const hint = fixture.nativeElement.querySelector('.import-autofill-hint');
    expect(input.classList.contains('import-autofill')).toBe(true);
    expect(input.classList.contains('is-invalid')).toBe(true);
    expect(input.classList.contains('import-autofill-recognized')).toBe(true);
    expect(input.style.outline).toBe('');
    expect(hint.querySelector('[aria-hidden="true"]')?.textContent).toBe('✓');
    expect(hint.querySelector('.import-autofill-label')?.textContent).toBe('Automatisch erkannt');
    expect(input.getAttribute('aria-describedby')).toContain(hint.id);
    expect(input.getAttribute('aria-describedby')).toContain('existing-error');
    input.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(input.classList.contains('import-autofill')).toBe(false);
    expect(input.classList.contains('import-autofill-recognized')).toBe(false);
    expect(input.getAttribute('aria-describedby')).toBe('existing-error');
    expect(fixture.nativeElement.querySelector('.import-autofill-hint')).toBeNull();
    fixture.destroy();
  });
  it('marks only explicitly stored nonempty matching values and distinguishes system defaults', () => {
    const origin = new ImportAutofill();
    expect(origin.label('format', 'text/csv')).toBe('');
    origin.set('format', '', 'system');
    expect(origin.label('format', '')).toBe('');
    origin.set('format', 'text/csv', 'system');
    expect(origin.label('format', 'text/csv')).toBe('Automatisch vorbelegt');
    expect(origin.label('format', 'application/json')).toBe('');
    origin.touch('format');
    expect(origin.label('format', 'text/csv')).toBe('');
  });
});
