import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { AgGridAngular } from 'ag-grid-angular';
import { KommonitorIndicatorDataGridHelperService } from 'services/adminIndicatorUnit/kommonitor-data-grid-helper.service';
import { IndicatorAddFormStateService } from '../indicator-add-form-state.service';

/**
 * Step 6, edit mode only: the regional reference values (sum, average and
 * spatially unassignable count) per indicator date. The rows live in the state
 * service, which sends them in the metadata PATCH.
 */
@Component({
  selector: 'app-indicator-add-step6-reference-values',
  templateUrl: './indicator-add-step6-reference-values.component.html',
  styleUrls: ['../indicator-add-form.shared.scss'],
  imports: [TranslateModule, AgGridAngular],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IndicatorAddStep6ReferenceValuesComponent {
  protected state = inject(IndicatorAddFormStateService);
  private gridHelper = inject(KommonitorIndicatorDataGridHelperService);

  protected readonly columnDefs =
    this.gridHelper.buildDataGridColumnConfig_regionalReferenceValues();
  protected readonly gridOptions = this.gridHelper.buildRegionalReferenceValuesGridOptions();
}
