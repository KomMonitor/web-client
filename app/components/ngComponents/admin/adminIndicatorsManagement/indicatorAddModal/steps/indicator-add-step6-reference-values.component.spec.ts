import { Component, Input, signal } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { AgGridAngular } from 'ag-grid-angular';
import { KommonitorIndicatorDataGridHelperService } from 'services/adminIndicatorUnit/kommonitor-data-grid-helper.service';
import { IndicatorAddFormStateService } from '../indicator-add-form-state.service';
import { RegionalReferenceValueRow } from '../regional-reference-values.model';
import { IndicatorAddStep6ReferenceValuesComponent } from './indicator-add-step6-reference-values.component';

@Component({ selector: 'ag-grid-angular', standalone: true, template: '' })
class AgGridStubComponent {
  @Input() gridOptions: unknown;
  @Input() rowData: unknown;
  @Input() columnDefs: unknown;
}

describe('IndicatorAddStep6ReferenceValuesComponent', () => {
  const COLUMNS = [{ field: 'referenceDate' }];
  const OPTIONS = { stopEditingWhenCellsLoseFocus: true };
  let fixture: ComponentFixture<IndicatorAddStep6ReferenceValuesComponent>;
  let rows: ReturnType<typeof signal<RegionalReferenceValueRow[]>>;

  const grid = () => fixture.debugElement.query(By.directive(AgGridStubComponent));

  beforeEach(() => {
    rows = signal<RegionalReferenceValueRow[]>([]);
    TestBed.configureTestingModule({
      imports: [IndicatorAddStep6ReferenceValuesComponent, TranslateModule.forRoot()],
      providers: [
        {
          provide: IndicatorAddFormStateService,
          useValue: {
            regionalReferenceValueRows: rows,
            previousStep: jest.fn(),
            nextStep: jest.fn(),
          },
        },
        {
          provide: KommonitorIndicatorDataGridHelperService,
          useValue: {
            buildDataGridColumnConfig_regionalReferenceValues: () => COLUMNS,
            buildRegionalReferenceValuesGridOptions: () => OPTIONS,
          },
        },
      ],
    });
    TestBed.overrideComponent(IndicatorAddStep6ReferenceValuesComponent, {
      remove: { imports: [AgGridAngular] },
      add: { imports: [AgGridStubComponent] },
    });
  });

  it('shows a hint instead of the grid when the indicator has no dates', () => {
    fixture = TestBed.createComponent(IndicatorAddStep6ReferenceValuesComponent);
    fixture.detectChanges();

    expect(grid()).toBeNull();
    expect(fixture.nativeElement.querySelector('.alert-info')?.textContent).toContain(
      'ADMIN_INDICATORS.STEP_REFERENCE_VALUES.NO_DATES'
    );
  });

  it('hands the state rows themselves to the grid, which edits them in place', () => {
    const stateRows = [{ referenceDate: '2022-12-31', regionalSum: 3500 }];
    rows.set(stateRows);
    fixture = TestBed.createComponent(IndicatorAddStep6ReferenceValuesComponent);
    fixture.detectChanges();

    expect(grid().componentInstance.rowData).toBe(stateRows);
    expect(grid().componentInstance.columnDefs).toBe(COLUMNS);
    expect(grid().componentInstance.gridOptions).toBe(OPTIONS);
    expect(fixture.nativeElement.querySelector('.alert-info')).toBeNull();
  });

  describe('CSV import', () => {
    const element = (selector: string): HTMLElement | null =>
      fixture.nativeElement.querySelector(selector);
    const applyButton = () =>
      element('#regionalReferenceValuesCsvApply') as HTMLButtonElement | null;

    /** What the file input hands over; jsdom cannot set `input.files` itself. */
    const chooseFile = async (content: string, name = 'werte.csv') => {
      const input = { files: [new File([content], name)], value: 'C:\\fakepath\\' + name };
      await fixture.componentInstance.onCsvFileSelected({ target: input } as unknown as Event);
      fixture.detectChanges();
      return input;
    };

    beforeEach(() => {
      rows.set([
        { referenceDate: '2021-12-31', regionalSum: 1, regionalAverage: 2 },
        { referenceDate: '2022-12-31' },
      ]);
      fixture = TestBed.createComponent(IndicatorAddStep6ReferenceValuesComponent);
      fixture.detectChanges();
    });

    it('prefills the column selects from the header and shows the file name', async () => {
      const input = await chooseFile('Datum;Summe;Mittelwert\n2021-12-31;3000;144,5\n');

      expect(fixture.componentInstance['csvMapping'].getRawValue()).toEqual({
        date: 'Datum',
        regionalSum: 'Summe',
        regionalAverage: 'Mittelwert',
        spatiallyUnassignable: null,
      });
      expect(fixture.nativeElement.textContent).toContain('werte.csv');
      // Cleared, so that the same file can be chosen again.
      expect(input.value).toBe('');
    });

    it('merges the file into the state rows and reports the counts', async () => {
      const before = rows();
      await chooseFile('Datum;Summe\n2022-12-31;3500\n2019-12-31;7\n');

      applyButton()!.click();
      fixture.detectChanges();

      expect(rows()).not.toBe(before);
      expect(rows()).toEqual([
        { referenceDate: '2021-12-31', regionalSum: 1, regionalAverage: 2 },
        { referenceDate: '2022-12-31', regionalSum: 3500 },
      ]);
      const result = element('#regionalReferenceValuesCsvResult')!.textContent;
      expect(result).toContain('ADMIN_INDICATORS.STEP_REFERENCE_VALUES.CSV_RESULT');
      expect(result).toContain('ADMIN_INDICATORS.STEP_REFERENCE_VALUES.CSV_UNMATCHED');
      expect(result).not.toContain('ADMIN_INDICATORS.STEP_REFERENCE_VALUES.CSV_INVALID');
    });

    it('cannot apply a file without a date column', async () => {
      await chooseFile('Gebiet;Wert\nA;1\n');

      expect(applyButton()!.disabled).toBe(true);
    });

    it('reports a file it cannot read as CSV', async () => {
      await chooseFile('');

      expect(element('.alert-danger')?.textContent).toContain(
        'ADMIN_INDICATORS.STEP_REFERENCE_VALUES.CSV_READ_ERROR'
      );
      expect(applyButton()).toBeNull();
    });
  });
});
