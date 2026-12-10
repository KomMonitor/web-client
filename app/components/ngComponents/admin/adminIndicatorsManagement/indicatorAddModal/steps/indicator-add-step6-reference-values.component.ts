import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { AgGridAngular } from 'ag-grid-angular';
import { KommonitorIndicatorDataGridHelperService } from 'services/adminIndicatorUnit/kommonitor-data-grid-helper.service';
import { readTextFile } from 'util/json-file.util';
import { IndicatorAddFormStateService } from '../indicator-add-form-state.service';
import {
  applyCsvToRegionalReferenceValueRows,
  guessCsvColumns,
  parseRegionalReferenceValuesCsv,
  RegionalReferenceValuesCsv,
  RegionalReferenceValuesCsvMapping,
  RegionalReferenceValuesCsvResult,
} from '../regional-reference-values-csv.model';

/**
 * Step 6, edit mode only: the regional reference values (sum, average and
 * spatially unassignable count) per indicator date. The rows live in the state
 * service, which sends them in the metadata PATCH. A CSV file can fill them;
 * its parsed content and column mapping only live while the step is open.
 */
@Component({
  selector: 'app-indicator-add-step6-reference-values',
  templateUrl: './indicator-add-step6-reference-values.component.html',
  styleUrls: ['../indicator-add-form.shared.scss'],
  imports: [TranslateModule, AgGridAngular, ReactiveFormsModule],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IndicatorAddStep6ReferenceValuesComponent {
  protected state = inject(IndicatorAddFormStateService);
  private gridHelper = inject(KommonitorIndicatorDataGridHelperService);

  protected readonly columnDefs =
    this.gridHelper.buildDataGridColumnConfig_regionalReferenceValues();
  protected readonly gridOptions = this.gridHelper.buildRegionalReferenceValuesGridOptions();

  /** The CSV column selects, labelled like the grid columns they fill. */
  protected readonly csvFields: { key: keyof RegionalReferenceValuesCsvMapping; label: string }[] =
    [
      { key: 'date', label: 'ADMIN_INDICATORS.GRID.COL_DATE' },
      { key: 'regionalSum', label: 'ADMIN_INDICATORS.GRID.COL_REGIONAL_SUM' },
      { key: 'regionalAverage', label: 'ADMIN_INDICATORS.GRID.COL_REGIONAL_AVERAGE' },
      { key: 'spatiallyUnassignable', label: 'ADMIN_INDICATORS.GRID.COL_SPATIALLY_UNASSIGNABLE' },
    ];

  protected readonly csvMapping = new FormGroup({
    date: new FormControl<string | null>(null, Validators.required),
    regionalSum: new FormControl<string | null>(null),
    regionalAverage: new FormControl<string | null>(null),
    spatiallyUnassignable: new FormControl<string | null>(null),
  });

  protected readonly csvFile = signal<(RegionalReferenceValuesCsv & { name: string }) | null>(null);
  protected readonly csvReadError = signal(false);
  protected readonly csvResult = signal<RegionalReferenceValuesCsvResult | null>(null);

  async onCsvFileSelected(event: Event): Promise<void> {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    // Cleared so that choosing the same file again fires another change event.
    input.value = '';
    if (!file) {
      return;
    }

    this.csvResult.set(null);
    try {
      const csv = parseRegionalReferenceValuesCsv(await readTextFile(file));
      if (csv.columns.length === 0) {
        throw new Error('The CSV file has no header row.');
      }
      this.csvMapping.reset(guessCsvColumns(csv.columns));
      this.csvFile.set({ ...csv, name: file.name });
      this.csvReadError.set(false);
    } catch {
      this.csvFile.set(null);
      this.csvReadError.set(true);
    }
  }

  applyCsv(): void {
    const csv = this.csvFile();
    if (!csv || this.csvMapping.invalid) {
      return;
    }
    const result = applyCsvToRegionalReferenceValueRows(
      this.state.regionalReferenceValueRows(),
      csv.rows,
      this.csvMapping.getRawValue()
    );
    // A new array, so the bound grid shows the merged values.
    this.state.regionalReferenceValueRows.set(result.rows);
    this.csvResult.set(result);
  }
}
