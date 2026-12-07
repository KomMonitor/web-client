import { CommonModule } from '@angular/common';
import { PrivateResultAccessService } from 'services/private-result-access-service/private-result-access.service';
import { TranslateService } from '@ngx-translate/core';
import { AuthService } from 'services/auth-service/auth.service';
import { Component, DestroyRef, effect, inject, OnInit, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import {
  NgbCollapseModule,
  NgbDate,
  NgbDatepickerModule,
  NgbDateStruct,
  NgbModal,
} from '@ng-bootstrap/ng-bootstrap';
import { ExpandableBoxComponent } from 'components/ngComponents/common/expandable-box/expandable-box.component';
import { InfoTooltipComponent } from 'components/ngComponents/customElements/info-tooltip/info-tooltip.component';
import {
  CATEGORICAL_OTHER_COLOR,
  ClassificationMapping,
} from 'components/ngComponents/models/classification.models';
import { SpatialUnitHierarchyOverviewType } from 'components/ngComponents/models/spatial-units.models';
import { CategoricalMappingType } from 'models/data-management-api';
import { ActiveWmsFilter } from 'pipes/active-wms-filter.pipe';
import { BroadcastMessage } from 'services/broadcast-service/broadcast-message';
import { BroadcastService } from 'services/broadcast-service/broadcast.service';
import { ChartDisplayStateService } from 'services/chart-display-state-service/chart-display-state.service';
import { ClassificationStateService } from 'services/classification-state-service/classification-state.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { FilterHelperService } from 'services/filter-helper-service/filter-helper.service';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import { GuidedTourService } from 'services/guided-tour-service/guided-tour.service';
import { IndicatorMetadataStoreService } from 'services/indicator-metadata-store-service/indicator-metadata-store.service';
import { IndicatorValueService } from 'services/indicator-value-service/indicator-value.service';
import { LabelService } from 'services/label-service/label.service';
import { LegendDisplayUpdate, MapService } from 'services/map-service/map.service';
import { MetadataExportService } from 'services/metadata-export-service/metadata-export.service';
import { OgcService } from 'services/ogcServices/ogc.service';
import { SelectionStateService } from 'services/selection-state-service/selection-state.service';
import { ShareHelperService } from 'services/share-helper-service/share-helper.service';
import { SpatialUnitHierarchyService } from 'services/spatial-unit-hierarchy-service/spatial-unit-hierarchy.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { IndicatorExportModalComponent } from '../exporting/indicator-export-modal/indicator-export-modal.component';
import { KommonitorClassificationComponent } from '../kommonitorClassification/kommonitor-classification.component';
import { KommonitorDataSetupService } from '../sidebar/kommonitorDataSetup/kommonitor-data-setup.service';
import { SpatialUnitNotificationModalComponent } from '../spatialUnitNotificationModal/spatial-unit-notification-modal.component';

@Component({
  selector: 'app-kommonitor-legend',
  templateUrl: './kommonitor-legend.component.html',
  styleUrls: ['./kommonitor-legend.component.scss'],
  standalone: true,
  imports: [
    NgbCollapseModule,
    CommonModule,
    FormsModule,
    NgbDatepickerModule,
    ActiveWmsFilter,
    KommonitorClassificationComponent,
    ExpandableBoxComponent,
    InfoTooltipComponent,
  ],
})
export class KommonitorLegendComponent implements OnInit {
  private privateAccess = inject(PrivateResultAccessService);

  toggleLegend(): void {
    if (this.legendVisible || !this.privateAccess.isMarked(this.selectionState.selectedIndicator)) {
      this.legendVisible = !this.legendVisible;
      return;
    }
    this.privateAccess
      .ensureAvailable(
        this.selectionState.selectedIndicator,
        this.selectionState.selectedSpatialUnit
      )
      .then((assertCurrent) => {
        assertCurrent();
        this.legendVisible = true;
      })
      .catch(() => {
        this.legendVisible = true;
      });
  }

  changeStatisticsVisibility(collapsed: boolean): void {
    if (collapsed || !this.privateAccess.isMarked(this.selectionState.selectedIndicator)) {
      this.isStatisticCollapsed = collapsed;
      return;
    }
    this.isStatisticCollapsed = true;
    this.privateAccess
      .ensureAvailable(
        this.selectionState.selectedIndicator,
        this.selectionState.selectedSpatialUnit
      )
      .then((assertCurrent) => {
        assertCurrent();
        this.isStatisticCollapsed = false;
      })
      .catch(() => undefined);
  }
  private authService = inject(AuthService);
  private translate = inject(TranslateService, { optional: true });
  protected get dataStatusText(): string {
    const english = this.translate?.currentLang === 'en';
    return this.selectionState.indicatorDataState() === 'empty'
      ? english
        ? 'No features available for this selection.'
        : 'Für diese Auswahl sind keine Raumeinheiten vorhanden.'
      : english
        ? 'The map data could not be loaded.'
        : 'Die Kartendaten konnten nicht geladen werden.';
  }
  protected chartDisplayState = inject(ChartDisplayStateService);
  private indicatorValueService = inject(IndicatorValueService);
  protected selectionState = inject(SelectionStateService);
  protected georesourceStore = inject(GeoresourceMetadataStoreService);
  protected spatialUnitStore = inject(SpatialUnitMetadataStoreService);
  protected indicatorStore = inject(IndicatorMetadataStoreService);
  protected metadataExportService = inject(MetadataExportService);
  protected labelService = inject(LabelService);
  private shareHelperService = inject(ShareHelperService);
  protected classificationState = inject(ClassificationStateService);
  protected filterHelperService = inject(FilterHelperService);
  private broadcastService = inject(BroadcastService);
  private modalService = inject(NgbModal);
  protected ogcService = inject(OgcService);
  private mapService = inject(MapService);
  protected envConfigService = inject(EnvConfigService);
  private dataSetupService = inject(KommonitorDataSetupService);
  private spatialUnitHierarchyService = inject(SpatialUnitHierarchyService);
  private guidedTourService = inject(GuidedTourService);
  private destroyRef = inject(DestroyRef);

  elementVisibilityData: any;
  visualStyleData: any;

  dateAsDate: Date | undefined;
  containsZeroValues!: any;
  containsNegativeValues!: any;
  containsOutliers_high!: any;
  containsOutliers_low!: any;
  outliers_high!: any;
  outliers_low!: any;
  containsNoData!: any;

  legendVisible = true;

  // Defaults mirror the expandable-box's previous static [collapsed] values.
  isExportCollapsed = false;
  isLegendCollapsed = false;
  isStatisticCollapsed = true;

  classificationCollapsed = true;

  /**
   * Force-opens the legend panel and the sub-box a guided tour step points at, so the
   * highlighted element is actually visible. Mirrors the old AngularJS tour's jQuery
   * `.click()` coordination, but reacting to GuidedTourService's shared signal instead.
   */
  private readonly applyGuidedTourStep = effect(() => {
    const stepId = this.guidedTourService.activeStepId();
    if (stepId === null || !stepId.startsWith('legend-')) {
      return;
    }
    untracked(() => {
      this.legendVisible = true;
      if (stepId === 'legend-export') this.isExportCollapsed = false;
      if (stepId === 'legend-symbology') this.isLegendCollapsed = false;
      if (stepId === 'legend-classification') this.classificationCollapsed = false;
    });
  });
  globalFilterActivated = false;
  actualSelectedSpatialUnitId = undefined;

  protected defaultColorForZeroValues = this.envConfigService.defaultColorForZeroValues;
  protected defaultColorForFilteredValues = this.envConfigService.defaultColorForFilteredValues;
  protected defaultBorderColorForFilteredValues =
    this.envConfigService.defaultBorderColorForFilteredValues;
  protected defaultColorForNoDataValues = this.envConfigService.defaultColorForNoDataValues;
  protected defaultBorderColorForNoDataValues =
    this.envConfigService.defaultBorderColorForNoDataValues;

  isDisabledDate;
  datePickerDate;

  /** hierarchyId of the currently active hierarchy filter, if any. */
  protected selectedHierarchyId: string | undefined;
  /** spatialUnitId -> hierarchyLevel of the active hierarchy's members, used to filter/order the Raumebene select. */
  private activeHierarchyMemberLevels: Map<string, number> | undefined;
  /** All hierarchies available for the legend's "Hierachie" buttons, fetched once on init. */
  private hierarchies: SpatialUnitHierarchyOverviewType[] = [];

  /**
   * Whether the "hierarchy" share-link param has already been applied (or found to be absent).
   * Guards `tryApplyInitialHierarchy()` against re-running on every indicator change - it must
   * only apply the shared hierarchy once, right after the initial selection is restored.
   */
  private initialHierarchyApplied = false;

  /** Per-class labels of the current indicator's default classification, index-aligned to the class positions. */
  protected get classificationLabels(): string[] {
    return this.selectionState.selectedIndicator?.defaultClassificationMapping?.labels ?? [];
  }

  /** Whether the current indicator's classification defines at least one non-empty label. */
  protected get hasClassificationLabels(): boolean {
    return this.classificationLabels.some((label) => !!label && label.length > 0);
  }

  /**
   * Whether the classification table should render the Labels column. True for
   * qualitative indicators (which always carry per-category labels) and for numeric
   * indicators that define at least one label. Used to keep the shared header /
   * no-data / outlier / filtered rows column-aligned with the class rows.
   */
  protected get showLabelsColumn(): boolean {
    return (
      (this.hasClassificationLabels || this.isQualitativeClassification) &&
      !this.chartDisplayState.isMeasureOfValueChecked &&
      !this.chartDisplayState.isBalanceChecked &&
      this.selectionState.selectedIndicator.defaultClassificationMapping.classificationMethod ==
        this.classificationState.classifyMethod.toUpperCase() &&
      this.selectionState.selectedIndicator.defaultClassificationMapping.numClasses ==
        this.classificationState.numClasses
    );
  }

  /** Fill color / legend swatch of the categorical "Sonstige" (unmatched) bucket. */
  protected readonly categoricalOtherColor = CATEGORICAL_OTHER_COLOR;

  /**
   * Striped legend swatch for the "untere Ausreißer" (low outlier) row, mirroring the
   * diagonal `L.StripePattern` (rotate(45)) the map uses for the same features via
   * `VisualStyleHelperServiceNew.outlierFillPattern_low`. Built with a CSS gradient here
   * instead of an SVG pattern since the legend only needs a static swatch, not a Leaflet fill.
   */
  protected get outlierLowSwatchStyle() {
    return this.stripedSwatchStyle(
      this.envConfigService.defaultColorForOutliers_low,
      this.envConfigService.defaultBorderColorForOutliers_low,
      45
    );
  }

  /** Same as {@link outlierLowSwatchStyle}, for "obere Ausreißer" (high outliers), rotate(-45) to mirror `outlierFillPattern_high`. */
  protected get outlierHighSwatchStyle() {
    return this.stripedSwatchStyle(
      this.envConfigService.defaultColorForOutliers_high,
      this.envConfigService.defaultBorderColorForOutliers_high,
      -45
    );
  }

  private stripedSwatchStyle(color: string, borderColor: string, angleDeg: number) {
    return {
      'background-image': `repeating-linear-gradient(${angleDeg}deg, ${color} 0, ${color} 2px, transparent 2px, transparent 6px)`,
      'background-color': 'transparent',
      border: '2px solid ' + borderColor,
      opacity: this.classificationState.currentIndicatorOpacity,
    };
  }

  /**
   * Whether the current indicator uses a qualitative (categorical) classification.
   *
   * Note this is stricter than `isQualitativeMapping()`, which the map and the
   * reporting pipeline use: it goes by the discriminator alone and does not treat
   * a mapping that merely carries `categoricalData` as qualitative. Kept that way
   * on purpose — widening it here would change what the legend renders for such
   * datasets. The two should be reconciled, but not as a side effect of typing.
   */
  protected get isQualitativeClassification(): boolean {
    const mapping = this.selectionState.selectedIndicator?.defaultClassificationMapping as
      | ClassificationMapping
      | undefined;
    return mapping?.classificationType === 'QUALITATIVE';
  }

  /** Category definitions (value/color/label) of the current qualitative classification. */
  protected get categoricalClassification(): CategoricalMappingType[] {
    const mapping = this.selectionState.selectedIndicator?.defaultClassificationMapping as
      | ClassificationMapping
      | undefined;
    return mapping?.classificationType === 'QUALITATIVE' ? mapping.categoricalData : [];
  }

  // Resolve the indicator precision from the current selection before
  // delegating to IndicatorValueService.
  protected getIndicatorValue_asFormattedText(indicatorValue, precision = undefined) {
    return this.indicatorValueService.getIndicatorValue_asFormattedText(
      indicatorValue,
      this.selectionState.resolveSelectedPrecision(precision)
    );
  }

  ngOnInit(): void {
    this.authService.getAuthorizationContext();
    this.authService.authorizationContext$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((context) => {
        this.hierarchies = [];
        this.selectedHierarchyId = undefined;
        this.activeHierarchyMemberLevels = undefined;
        this.actualSelectedSpatialUnitId = undefined;
        this.datePickerDate = undefined;
        this.dateAsDate = undefined;
        this.spatialUnitHierarchyService.fetchAllHierarchies().then((hierarchies) => {
          if (context !== this.authService.getAuthorizationContext()) return;
          this.hierarchies = hierarchies;
          this.tryApplyInitialHierarchy();
        });
      });

    $(document).ready(function () {
      $('.nav li.disabled a').click(function () {
        return false;
      });
    });

    this.mapService.mapCommand$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((command) => {
      if (command.type === 'onGlobalFilterChange') this.onGlobalFilterChange();
    });

    this.mapService.mapEvent$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((event) => {
      if (event.type === 'legendDisplayUpdated') this.updateLegendDisplay(event.update);
    });

    // todo del timeout
    setTimeout(() => {
      if (!this.selectionState.selectedDate) return;
      const dateComponents = this.selectionState.selectedDate.split('-');
      this.dateAsDate = new Date(
        Number(dateComponents[0]),
        Number(dateComponents[1]) - 1,
        Number(dateComponents[2])
      );
      this.datePickerDate = {
        year: this.dateAsDate.getFullYear(),
        month: this.dateAsDate.getMonth() + 1,
        day: this.dateAsDate.getDate(),
      };
    }, 2500);

    this.broadcastService.currentBroadcastMsg
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((broadcastMsg) => {
        const title = broadcastMsg.msg;
        const values: any = broadcastMsg.values;

        switch (title) {
          case BroadcastMessage.UpdateDatePickerAvailableDates:
            {
              this.onUpdateDatePicker(values);
            }
            break;
          case BroadcastMessage.UpdateDatePickerSelectedDate:
            {
              this.onUpdateDatePickerSelectedDate(values);
            }
            break;
          case BroadcastMessage.OnChangeSelectedIndicator:
            {
              // fires once the initial indicator/spatial unit selection (from a shared link
              // or the default startup pick) is in place - the earliest safe point to also
              // apply a shared link's hierarchy filter.
              this.tryApplyInitialHierarchy();
            }
            break;
        }
      });
  }

  onGlobalFilterChange() {
    this.actualSelectedSpatialUnitId = undefined;
    this.globalFilterActivated = true;
  }

  onUpdateDatePicker([dates]) {
    this.isDisabledDate = (date: NgbDateStruct, current: { month: number; year: number }) => {
      return dates.find((x) => new NgbDate(x.year, x.month, x.day).equals(date)) ? false : true;
    };
  }

  onUpdateDatePickerSelectedDate([date]) {
    this.datePickerDate = { year: date.year, month: date.month, day: date.day };
  }

  updateLegendDisplay(update: LegendDisplayUpdate) {
    this.containsZeroValues = update.containsZeroValues;
    this.containsNegativeValues = update.datasetContainsNegativeValues;
    this.containsOutliers_high = update.containsOutliers_high;
    this.containsOutliers_low = update.containsOutliers_low;
    this.outliers_high = update.outliers_high;
    this.outliers_low = update.outliers_low;
    this.containsNoData = update.containsNoDataValues;
    const dateComponents = update.selectedDate.split('-');
    this.dateAsDate = new Date(
      Number(dateComponents[0]),
      Number(dateComponents[1]) - 1,
      Number(dateComponents[2])
    );
  }

  /** Spatial units of the store that are available for the currently selected indicator, regardless of hierarchy filter. */
  private spatialUnitsForCurrentIndicator() {
    return this.spatialUnitStore.availableSpatialUnits.filter(
      (e) => this.selectionState.isAllowedSpatialUnitForCurrentIndicator(e) !== false
    );
  }

  /** hierarchyIds any spatial unit of the current indicator is a member of. */
  private applicableHierarchyIds(): Set<string> {
    const memberHierarchyIds = new Set<string>();
    for (const unit of this.spatialUnitsForCurrentIndicator()) {
      for (const membership of unit.hierarchies ?? []) {
        memberHierarchyIds.add(membership.hierarchyId);
      }
    }
    return memberHierarchyIds;
  }

  filteredSpatialUnits() {
    const allowedForIndicator = this.spatialUnitsForCurrentIndicator();

    // Ignore a hierarchy filter left over from a previous indicator selection that doesn't
    // apply here - e.g. the current indicator's spatial unit isn't part of any hierarchy at
    // all, in which case it must still show up unfiltered.
    if (
      !this.activeHierarchyMemberLevels ||
      !this.selectedHierarchyId ||
      !this.applicableHierarchyIds().has(this.selectedHierarchyId)
    ) {
      return allowedForIndicator;
    }

    const memberLevels = this.activeHierarchyMemberLevels;
    return allowedForIndicator
      .filter((e) => memberLevels.has(e.spatialUnitId))
      .sort((a, b) => memberLevels.get(a.spatialUnitId)! - memberLevels.get(b.spatialUnitId)!);
  }

  /**
   * All hierarchies any spatial unit of the current indicator is a member of, for the
   * legend's "Hierachie" buttons. A hierarchy is included once even if several of the
   * indicator's spatial units belong to it.
   */
  protected availableHierarchies(): SpatialUnitHierarchyOverviewType[] {
    const memberHierarchyIds = this.applicableHierarchyIds();
    return this.hierarchies.filter((hierarchy) => memberHierarchyIds.has(hierarchy.hierarchyId));
  }

  /** Fetches the hierarchy's members and activates it as the current hierarchy filter. */
  private async activateHierarchy(hierarchy: SpatialUnitHierarchyOverviewType): Promise<boolean> {
    const context = this.authService.getAuthorizationContext();
    const hierarchyMembers = await this.spatialUnitHierarchyService.fetchHierarchyMembers(
      hierarchy.hierarchyId
    );
    if (!hierarchyMembers || context !== this.authService.getAuthorizationContext()) {
      return false;
    }
    this.selectedHierarchyId = hierarchy.hierarchyId;
    this.activeHierarchyMemberLevels = new Map(
      hierarchyMembers.members.map((member) => [member.spatialUnitId, member.hierarchyLevel])
    );
    return true;
  }

  async onClickHierarchy(hierarchy: SpatialUnitHierarchyOverviewType) {
    if (this.selectedHierarchyId === hierarchy.hierarchyId) {
      // clicking the active hierarchy again clears the filter
      this.selectedHierarchyId = undefined;
      this.activeHierarchyMemberLevels = undefined;
    } else if (!(await this.activateHierarchy(hierarchy))) {
      return;
    }

    // the hierarchy filter just changed the applicable spatial units - always select the
    // first one and run the usual spatial-unit-change side effects (map update, notifications).
    const [firstApplicableSpatialUnit] = this.filteredSpatialUnits();
    if (firstApplicableSpatialUnit) {
      this.selectionState.selectedSpatialUnit = firstApplicableSpatialUnit;
      this.onChangeSelectedSpatialUnit();
    }
  }

  /**
   * Applies the "hierarchy" share-link param (`EnvConfigService.initialHierarchyId`), if any,
   * once both the hierarchy list and the initial indicator selection are available. Runs at
   * most once (see `initialHierarchyApplied`); safe to call from either readiness signal.
   */
  private async tryApplyInitialHierarchy(): Promise<void> {
    if (
      this.initialHierarchyApplied ||
      this.hierarchies.length === 0 ||
      !this.selectionState.selectedIndicator
    ) {
      return;
    }

    const hierarchyId = this.envConfigService.initialHierarchyId;
    this.initialHierarchyApplied = true;
    if (!hierarchyId) {
      return;
    }

    const hierarchy = this.availableHierarchies().find((h) => h.hierarchyId === hierarchyId);
    if (!hierarchy || !(await this.activateHierarchy(hierarchy))) {
      return;
    }

    // keep the spatial unit already restored from the "spu" share-link param if it still fits
    // this hierarchy; otherwise fall back to the hierarchy's first applicable member.
    const filtered = this.filteredSpatialUnits();
    const currentStillValid = filtered.some(
      (unit) => unit.spatialUnitId === this.selectionState.selectedSpatialUnit?.spatialUnitId
    );
    if (!currentStillValid && filtered[0]) {
      this.selectionState.selectedSpatialUnit = filtered[0];
      this.onChangeSelectedSpatialUnit();
    }
  }

  onChangeIndicatorDatepickerDate() {
    const dateString = `${this.datePickerDate.year}-${this.datePickerDate.month}-${this.datePickerDate.day}`;
    this.selectionState.setSelectedDate(dateString);
  }

  onChangeSelectedSpatialUnit() {
    /* 
      onChangeSelectedSpatialUnit changed to be called by on-click iso on-change
      on-change was triggerd as well by selecting a global filter. here in some occations the metadata-loading took longer, resulting in an error following this $broadcast("changeSpatialUnit")
      on-click needed some workaround to cover the actual change of selection iso just the initial click or the change by the global filter
    */

    if (!this.actualSelectedSpatialUnitId && this.globalFilterActivated) {
      // initial click, no change yet. Define currently selected spatial unit
      this.actualSelectedSpatialUnitId = this.selectionState.selectedSpatialUnit.spatialUnitId;
      this.globalFilterActivated = false;
    } else {
      if (
        this.selectionState.selectedSpatialUnit &&
        this.selectionState.selectedSpatialUnit.spatialUnitId != this.actualSelectedSpatialUnitId
      ) {
        this.actualSelectedSpatialUnitId = this.selectionState.selectedSpatialUnit.spatialUnitId;
        this.mapService.changeSpatialUnit();

        if (this.envConfigService.enableSpatialUnitNotificationSelection) {
          if (!(localStorage.getItem('hideKomMonitorSpatialUnitNotification') === 'true')) {
            const selectedSpatialUnitName =
              this.selectionState.selectedSpatialUnit.spatialUnitLevel;
            if (
              this.envConfigService.spatialUnitNotificationSelection.includes(
                selectedSpatialUnitName
              )
            ) {
              this.openSpatialunitModal();
            }
          }
        }
      }
    }

    // old, prior merge but past migration
    /*  this.broadcastService.broadcast("changeSpatialUnit");

    if(this.env.enableSpatialUnitNotificationSelection) {
      if(localStorage.getItem("hideKomMonitorSpatialUnitNotification") && localStorage.getItem("hideKomMonitorSpatialUnitNotification")=== "true") {
        let selectedSpatialUnitName = this.selectionState.selectedSpatialUnit.spatialUnitLevel;
        if(this.env.spatialUnitNotificationSelection.includes(selectedSpatialUnitName)) {

          this.openSpatialunitModal()
        }
      }
    }  */
  }

  spatialUnitNotificationModalEnabled() {
    if (this.envConfigService.enableSpatialUnitNotificationSelection) return true;

    return false;
  }

  showSpatialUnitNotificationModalIfEnabled() {
    if (this.envConfigService.enableSpatialUnitNotificationSelection) {
      this.openSpatialunitModal();
    }
  }

  openSpatialunitModal() {
    const modalRef = this.modalService.open(SpatialUnitNotificationModalComponent, {
      windowClass: 'modal-holder',
      centered: true,
    });
  }

  async onClickDownloadMetadata() {
    this.mapService.showLoadingIcon();
    try {
      // create PDF from currently selected/displayed indicator!
      const indicatorMetadata = this.selectionState.selectedIndicator;
      const pdfName = indicatorMetadata.indicatorName + '.pdf';
      // pass the hierarchy-filtered spatial units so "Raumbezug" matches the currently
      // active "Raumebene" filter instead of the indicator's full unfiltered spatial-unit list.
      const jspdf = await this.metadataExportService.generateIndicatorMetadataPdf(
        indicatorMetadata,
        pdfName,
        this.filteredSpatialUnits()
      );
      jspdf.save();
    } finally {
      this.mapService.hideLoadingIcon();
    }
  }

  openExportModal() {
    const indicator = this.dataSetupService.toExportIndicator(
      this.selectionState.selectedIndicator
    );
    const modalRef = this.modalService.open(IndicatorExportModalComponent, {
      windowClass: 'modal-holder',
      centered: true,
      size: 'lg',
    });
    modalRef.componentInstance.indicator = indicator;
    modalRef.componentInstance.preselectedSpatialUnitId =
      this.selectionState.selectedSpatialUnit?.spatialUnitId;
  }

  onClickShareLinkButton() {
    this.shareHelperService.generateCurrentShareLink(this.selectedHierarchyId);

    /* Copy to clipboard */
    if (navigator && navigator.clipboard) {
      navigator.clipboard.writeText(this.shareHelperService.currentShareLink);

      // Get the snackbar DIV
      const x = document.getElementById('snackbar');

      // Add the "show" class to DIV
      x!.className = 'show';

      // After 3 seconds, remove the show class from DIV
      setTimeout(function () {
        x!.className = x!.className.replace('show', '');
      }, 3000);
    } else {
      // open in new tab
      window.open(this.shareHelperService.currentShareLink, '_blank');
    }
  }

  makeOutliersLowLegendString(outliersArray) {
    if (outliersArray.length > 1)
      return (
        '(' +
        this.getIndicatorValue_asFormattedText(outliersArray[0]) +
        ' - ' +
        this.getIndicatorValue_asFormattedText(outliersArray[outliersArray.length - 1]) +
        ')'
      );
    else return '(' + this.getIndicatorValue_asFormattedText(outliersArray[0]) + ')';
  }

  makeOutliersHighLegendString(outliersArray) {
    if (outliersArray.length > 1)
      return (
        '(' +
        this.getIndicatorValue_asFormattedText(outliersArray[0]) +
        ' - ' +
        this.getIndicatorValue_asFormattedText(outliersArray[outliersArray.length - 1]) +
        ')'
      );
    else return '(' + this.getIndicatorValue_asFormattedText(outliersArray[0]) + ')';
  }

  keywordFilteredWmsDataset() {
    return this.georesourceStore.wmsDatasets_keywordFiltered.filter((e) => e.isSelected === true);
  }

  hasActiveWMSLayers() {
    return this.georesourceStore.wmsDatasets.filter((item) => item.isSelected).length > 0;
  }
}
