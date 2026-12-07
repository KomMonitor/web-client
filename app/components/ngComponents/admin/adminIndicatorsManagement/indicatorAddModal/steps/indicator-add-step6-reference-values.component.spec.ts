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
});
