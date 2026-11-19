import { TestBed } from '@angular/core/testing';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { readFileSync } from 'fs';
import { join } from 'path';
import { GrantAssignmentStatusComponent } from './grant-assignment-status.component';
import { grant } from './spatial-access-grants.fixture';

describe('r6 calculation status translations', () => {
  it.each([
    ['de', 'AKTUELL', 'Aktuell', 'text-bg-success'],
    ['de', 'FEHLER', 'Berechnung fehlgeschlagen', 'text-bg-danger'],
    ['de', 'REFERENZ_FEHLT', 'Referenz fehlt', 'text-bg-warning'],
    ['en', 'AKTUELL', 'Current', 'text-bg-success'],
    ['en', 'FEHLER', 'Calculation failed', 'text-bg-danger'],
    ['en', 'REFERENZ_FEHLT', 'Reference missing', 'text-bg-warning'],
  ] as const)(
    'renders %s %s with text and emphasis',
    async (language, assignmentStatus, text, css) => {
      await TestBed.configureTestingModule({
        imports: [GrantAssignmentStatusComponent, TranslateModule.forRoot()],
      }).compileComponents();
      const translate = TestBed.inject(TranslateService);
      translate.setTranslation(
        language,
        JSON.parse(
          readFileSync(join(__dirname, '../../../../assets/i18n', `${language}.json`), 'utf8')
        )
      );
      translate.use(language);
      const fixture = TestBed.createComponent(GrantAssignmentStatusComponent);
      fixture.componentRef.setInput(
        'grant',
        grant({
          referenceSpatialUnitId: 'district',
          referenceFeatureId: 'D1',
          assignmentStatus,
          assignmentComputedAt: '2026-11-19T12:00:00Z',
          assignmentMessage: 'Saved calculation',
        })
      );
      fixture.detectChanges();
      expect(fixture.nativeElement.querySelector('.' + css).textContent.trim()).toBe(text);
      expect(fixture.nativeElement.textContent).toContain('Saved calculation');
      expect(fixture.nativeElement.querySelector('time').getAttribute('datetime')).toBe(
        '2026-11-19T12:00:00Z'
      );
    }
  );

  it('keeps list grants free of calculation details', async () => {
    await TestBed.configureTestingModule({
      imports: [GrantAssignmentStatusComponent, TranslateModule.forRoot()],
    }).compileComponents();
    const fixture = TestBed.createComponent(GrantAssignmentStatusComponent);
    fixture.componentRef.setInput('grant', grant());
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('STATUS_LIST');
    expect(fixture.nativeElement.querySelector('.badge,time')).toBeNull();
  });
});
