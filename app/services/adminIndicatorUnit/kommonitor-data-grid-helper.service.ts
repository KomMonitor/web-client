import { Injectable, inject } from '@angular/core';
import { IndicatorsDataset } from 'components/ngComponents/models/indicators.models';
import { ColDef, GridOptions } from 'ag-grid-community';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { MetadataExportService } from 'services/metadata-export-service/metadata-export.service';
import { TopicMetadataStoreService } from 'services/topic-metadata-store-service/topic-metadata-store.service';
import { TopicHierarchyService } from '../topic-hierarchy-service/topic-hierarchy.service';
import { EnvConfigService } from '../env-config-service/env-config.service';
import { TranslateService } from '@ngx-translate/core';
import { HtmlCellRendererComponent } from 'components/ngComponents/admin/adminShared/htmlCellRenderer/html-cell-renderer.component';
import { textListCell, topicHierarchyCell } from 'util/grid-cell.util';

@Injectable({
  providedIn: 'root',
})
export class KommonitorIndicatorDataGridHelperService {
  private accessControlService = inject(AccessControlService);
  private metadataExportService = inject(MetadataExportService);
  private topicStore = inject(TopicMetadataStoreService);
  private topicHierarchyService = inject(TopicHierarchyService);
  private envConfigService = inject(EnvConfigService);
  private translate = inject(TranslateService);

  /**
   * Builds data grid for indicators - now returns column definitions and row data for AG Grid Angular
   */
  buildDataGrid_indicators(indicatorMetadataArray: IndicatorsDataset[]): {
    columnDefs: ColDef[];
    rowData: IndicatorsDataset[];
  } {
    const columnDefs = this.buildDataGridColumnConfig_indicators(indicatorMetadataArray);
    const rowData = this.buildDataGridRowData_indicators(indicatorMetadataArray);

    return { columnDefs, rowData };
  }

  /**
   * Builds column configuration for indicators
   */
  buildDataGridColumnConfig_indicators(_indicatorMetadataArray: IndicatorsDataset[]): any[] {
    const columnDefs = [
      {
        headerName: this.translate.instant('ADMIN_SHARED.EDIT_FUNCTIONS'),
        pinned: 'left',
        maxWidth: 200,
        checkboxSelection: false,
        filter: false,
        sortable: false,
        cellRenderer: (params: any) => this.displayEditButtons_indicators(params),
      },
      {
        headerName: this.translate.instant('ADMIN_SHARED.ID'),
        field: 'indicatorId',
        pinned: 'left',
        maxWidth: 125,
      },
      {
        headerName: this.translate.instant('ADMIN_SHARED.NAME'),
        field: 'indicatorName',
        pinned: 'left',
        minWidth: 300,
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_UNIT'),
        field: 'unit',
        minWidth: 200,
      },
      // Free-text columns go through `valueGetter`, never a function
      // `cellRenderer` returning a string: AG Grid assigns such a string to
      // innerHTML unsanitized (see `util/grid-cell.util.ts`).
      {
        headerName: this.translate.instant('ADMIN_SHARED.DESCRIPTION'),
        minWidth: 400,
        valueGetter: (params: any) => params.data.metadata.description,
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_METHODOLOGY'),
        minWidth: 400,
        // Authored as HTML, so it is rendered through a sanitized binding.
        valueGetter: (params: any) => params.data.processDescription,
        cellRenderer: HtmlCellRendererComponent,
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_AVAILABLE_SPATIAL_UNITS'),
        field: 'applicableSpatialUnits',
        minWidth: 400,
        cellRenderer: (params: any) =>
          textListCell(
            (params.data.applicableSpatialUnits ?? []).map((unit: any) => unit.spatialUnitName),
            2
          ),
        filter: 'agTextColumnFilter',
        filterValueGetter: (params: any) => {
          if (params.data.applicableSpatialUnits && params.data.applicableSpatialUnits.length > 1) {
            return '' + JSON.stringify(params.data.applicableSpatialUnits);
          }
          return params.data.applicableSpatialUnits;
        },
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_AVAILABLE_TIMESTAMPS'),
        field: 'applicableDates',
        minWidth: 400,
        cellRenderer: (params: any) => textListCell(params.data.applicableDates, 5),
        filter: 'agTextColumnFilter',
        filterValueGetter: (params: any) => {
          if (params.data.applicableDates && params.data.applicableDates.length > 1) {
            return '' + JSON.stringify(params.data.applicableDates);
          }
          return params.data.applicableDates;
        },
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_ABBREVIATION'),
        field: 'abbreviation',
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_HEADLINE_INDICATOR'),
        field: 'isHeadlineIndicator',
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_INDICATOR_TYPE'),
        minWidth: 200,
        valueGetter: (params: any) =>
          this.metadataExportService.getIndicatorStringFromIndicatorType(params.data.indicatorType),
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_CHARACTERISTIC'),
        field: 'characteristicValue',
        minWidth: 200,
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_UPDATE_INTERVAL'),
        field: 'creationType',
        minWidth: 200,
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_TAGS'),
        field: 'tags',
        minWidth: 250,
      },
      {
        headerName: this.translate.instant('ADMIN_SHARED_UI.TOPICS.TITLE'),
        minWidth: 400,
        cellRenderer: (params: any) => topicHierarchyCell(this.topicNames(params.data)),
        filter: 'agTextColumnFilter',
        filterValueGetter: (params: any) => this.topicNames(params.data).join(' '),
      },
      {
        headerName: this.translate.instant('ADMIN_SHARED.DATASOURCE'),
        minWidth: 400,
        valueGetter: (params: any) => params.data.metadata.datasource,
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('ADMIN_SHARED.DATA_HOLDER_CONTACT'),
        minWidth: 400,
        valueGetter: (params: any) => params.data.metadata.contact,
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('COMMON.ROLES'),
        minWidth: 400,
        valueGetter: (params: any) =>
          this.accessControlService.getAllowedRolesString(params.data.permissions),
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('ADMIN_SHARED.PUBLIC_VISIBLE'),
        minWidth: 400,
        valueGetter: (params: any) => (params.data.isPublic ? 'ja' : 'nein'),
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('ADMIN_SHARED.OWNER'),
        minWidth: 400,
        valueGetter: (params: any) => this.accessControlService.getRoleTitle(params.data.ownerId),
        filter: 'agTextColumnFilter',
      },
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_DECIMALS'),
        minWidth: 200,
        valueGetter: (params: any) => params.data.precision,
        filter: 'agTextColumnFilter',
      },
    ];

    return columnDefs;
  }

  private topicNames(indicator: IndicatorsDataset): string[] {
    return this.topicHierarchyService.getTopicHierarchyNames(
      this.topicStore.availableTopics,
      indicator.topicReference
    );
  }

  /**
   * Builds row data for indicators
   */
  buildDataGridRowData_indicators(
    indicatorMetadataArray: IndicatorsDataset[]
  ): IndicatorsDataset[] {
    return indicatorMetadataArray;
  }

  /**
   * Display edit buttons component for indicators
   */
  displayEditButtons_indicators = (params: any) => {
    // Safety check for data
    if (!params.data || !params.data.indicatorId) {
      return '<div class="btn-group btn-group-sm">No data</div>';
    }

    const disabledEditButtons = !(
      params.data.userPermissions &&
      Array.isArray(params.data.userPermissions) &&
      params.data.userPermissions.includes('editor')
    );
    const editMetadataButtonId = 'btn_indicator_editMetadata_' + params.data.indicatorId;
    const editFeaturesButtonId = 'btn_indicator_editFeatures_' + params.data.indicatorId;

    let html = '<div class="btn-group btn-group-sm">';
    html +=
      '<button id="' +
      editMetadataButtonId +
      '" class="btn btn-warning btn-sm indicatorEditMetadataBtn disabled" type="button" title="' +
      this.translate.instant('ADMIN_SHARED_UI.GRID.EDIT_METADATA_TITLE') +
      '" disabled><i class="fas fa-pencil-alt"></i></button>';
    html +=
      '<button id="' +
      editFeaturesButtonId +
      '" class="btn btn-warning btn-sm indicatorEditFeaturesBtn disabled" type="button" title="' +
      this.translate.instant('ADMIN_SHARED.EDIT_FEATURES') +
      '" disabled><i class="fas fa-draw-polygon"></i></button>';

    if (!disabledEditButtons) {
      html = html.replaceAll('disabled', ''); // enabled
    }

    if (this.envConfigService.enableKeycloakSecurity) {
      const disabled = !(
        params.data.userPermissions &&
        Array.isArray(params.data.userPermissions) &&
        params.data.userPermissions.includes('creator')
      );
      html +=
        '<button id="btn_indicator_editRoleBasedAccess_' +
        params.data.indicatorId +
        '"class="btn btn-warning btn-sm indicatorEditRoleBasedAccessBtn ';

      if (disabled) {
        html += 'disabled" disabled';
      }

      html +=
        ' type="button" title="' +
        this.translate.instant('ADMIN_SHARED_UI.GRID.EDIT_ACCESS_TITLE') +
        '"><i class="fas fa-user-lock"></i></button>';
    }

    // Delete Button — gated on the global delete permission and, like spatial
    // units, on the per-dataset 'creator' permission.
    const disableDelete =
      !this.accessControlService.checkDeletePermission() ||
      !(
        params.data.userPermissions &&
        Array.isArray(params.data.userPermissions) &&
        params.data.userPermissions.includes('creator')
      );
    html +=
      '<button id="btn_indicator_deleteIndicator_' +
      params.data.indicatorId +
      '" class="btn btn-danger btn-sm indicatorDeleteBtn" type="button" title="' +
      this.translate.instant('ADMIN_INDICATORS.GRID.DELETE_TITLE') +
      '" ' +
      (disableDelete ? 'disabled' : '') +
      '><i class="fas fa-trash"></i></button>';

    html += '</div>';

    return html;
  };

  /**
   * Columns of the regional reference values grid (indicator wizard, edit mode):
   * the date is fixed, the three values are editable numbers.
   */
  buildDataGridColumnConfig_regionalReferenceValues(): ColDef[] {
    const numberColumn = (field: string, headerKey: string): ColDef => ({
      headerName: this.translate.instant(headerKey),
      field,
      cellDataType: 'number',
      // No `precision`: it would round a stored value with more decimals as
      // soon as its cell is edited.
      cellEditor: 'agNumberCellEditor',
      cellEditorParams: { step: 0.01, showStepperButtons: true },
      tooltipValueGetter: () => this.translate.instant('ADMIN_SHARED_UI.GRID.CONFIRM_WITH_ENTER'),
    });

    return [
      {
        headerName: this.translate.instant('ADMIN_INDICATORS.GRID.COL_DATE'),
        field: 'referenceDate',
        pinned: 'left',
        cellDataType: 'text',
        editable: false,
        cellClass: 'grid-non-editable',
        maxWidth: 150,
      },
      numberColumn('regionalSum', 'ADMIN_INDICATORS.GRID.COL_REGIONAL_SUM'),
      numberColumn('regionalAverage', 'ADMIN_INDICATORS.GRID.COL_REGIONAL_AVERAGE'),
      numberColumn('spatiallyUnassignable', 'ADMIN_INDICATORS.GRID.COL_SPATIALLY_UNASSIGNABLE'),
    ];
  }

  /**
   * Options of the regional reference values grid. The grid edits the row
   * objects in place. `stopEditingWhenCellsLoseFocus` commits an open cell when
   * the user clicks elsewhere (next step, save) instead of discarding it.
   */
  buildRegionalReferenceValuesGridOptions(): GridOptions {
    return {
      defaultColDef: {
        editable: true,
        sortable: true,
        resizable: true,
        flex: 1,
        minWidth: 150,
        wrapHeaderText: true,
        autoHeaderHeight: true,
      },
      stopEditingWhenCellsLoseFocus: true,
      undoRedoCellEditing: true,
      undoRedoCellEditingLimit: 10,
      enableCellTextSelection: true,
      ensureDomOrder: true,
    };
  }
}
