import { ImportAutofill } from '../../adminShared/importAssistant/import-autofill';
import { ImportAutofillDirective } from '../../adminShared/importAssistant/import-autofill.directive';
import { targetReviewDetails } from '../../adminShared/importAssistant/target-review';
import { ImportWorkspaceComponent } from '../../adminShared/importAssistant/import-workspace.component';
import { applyAssistantDraft } from '../../adminShared/importAssistant/import-assistant-draft';
import type { AssistantTarget } from 'services/import-analysis/import-analysis.model';
import type { ImporterResponse } from 'services/resource-import-service/resource-import.model';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DestroyRef,
  ElementRef,
  EventEmitter,
  Input,
  OnInit,
  Output,
  ViewChild,
  inject,
  signal,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NgbActiveModal, NgbDatepicker } from '@ng-bootstrap/ng-bootstrap';
import { SpatialUnitHierarchyOverviewType } from 'models/data-management-api';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import {
  LABELED_LOI_DASH_ARRAY_OBJECTS,
  SPATIAL_UNIT_METADATA_STRUCTURE,
  buildMappingConfigExport,
  buildSpatialUnitMetadataExport,
} from 'services/adminSpatialUnit/spatial-unit-metadata.util';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { IndicatorValueService } from 'services/indicator-value-service/indicator-value.service';
import { MandantService } from 'services/mandant-service/mandant.service';
import { MetadataBootstrapService } from 'services/metadata-bootstrap-service/metadata-bootstrap.service';
import { SpatialUnitHierarchyApiService } from 'services/spatial-unit-hierarchy-service/spatial-unit-hierarchy-api.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { KommonitorImporterHelperService } from '../../../../../services/adminSpatialUnit/kommonitor-importer-helper.service';
import { OwnerOrganizationSelectComponent } from '../../adminShared/roleManagementPanel/owner-organization-select.component';
import { RoleManagementGridComponent } from '../../adminShared/roleManagementPanel/role-management-grid.component';
import { SpatialUnitRefreshRequest } from '../spatial-unit-refresh.model';

import { FormsModule, ReactiveFormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { NotificationService } from 'components/ngComponents/common/notification/notification.service';
import { LinePatternOption } from '../../../customElements/line-pattern-picker/km-line-pattern-picker.component';

import { TranslateService } from '@ngx-translate/core';
import { LoadingOverlayComponent } from 'components/ngComponents/common/loading-overlay/loading-overlay.component';
import { WizardStepper } from 'components/ngComponents/common/stepper/wizard-stepper';
import type {
  AttributeMappingRow,
  DatasourceType,
  ImporterObjectsConfig,
  MappingConfigImport,
} from 'services/resource-import-service/resource-import.model';
import { ResourceImportService } from 'services/resource-import-service/resource-import.service';
import { KmDatePickerComponent } from '../../../customElements/date-picker/km-date-picker.component';
import { KmEpsgPickerComponent } from '../../../customElements/epsg-picker/km-epsg-picker.component';
import {
  attributeMappingDraftToRow,
  buildAttributeMappingDraftForm,
  patchAttributeMappingDraft,
  resetAttributeMappingDraft,
} from '../../adminShared/attributeMappingDraftForm/attribute-mapping-draft-form.model';
import { FormControlAriaDirective } from '../../adminShared/formError/form-control-aria.directive';
import { FormErrorComponent } from '../../adminShared/formError/form-error.component';
import { controlInvalidSignal } from '../../adminShared/forms/control-state';
import {
  BboxType,
  ImporterFormGroup,
  SYNTHETIC_DATASOURCE_PARAMETERS,
  importerFormToConfig,
  patchBboxFromDataSourceParameters,
  patchImporterFormFromMappingConfig,
  syncConverterParameterControls,
  syncDatasourceParameterControls,
} from '../../adminShared/importerForm/importer-form.model';
import { patchPeriodOfValidityForm } from '../../adminShared/periodOfValidityForm/period-of-validity-form.model';
import { ResourceMetadataFormComponent } from '../../adminShared/resourceMetadataForm/resource-metadata-form.component';
import {
  ResourceMetadataFormGroup,
  ResourceMetadataFormValue,
  patchMetadataFormFromApi,
} from '../../adminShared/resourceMetadataForm/resource-metadata-form.model';
import { membershipsForRows } from '../hierarchyAssignment/hierarchy-assignment.model';
import {
  addOrUpdateAttributeMapping,
  getErrorMessage,
  removeAttributeMapping,
} from '../spatial-unit-import.util';
import { SpatialUnitMetadataStepComponent } from './metadataStep/spatial-unit-metadata-step.component';
import {
  DEFAULT_OUTLINE_COLOR,
  DEFAULT_OUTLINE_WIDTH,
  SpatialUnitAddPostBody,
  buildSpatialUnitAddForm,
  spatialUnitAddFormToApi,
} from './spatial-unit-add-form.model';

// Removed in favor of standalone km-date-picker component providers

/** Wizard steps in stepper order; each names its child group of `addForm`. */
const STEP_KEYS = ['metadata', 'general', 'security', 'data'] as const;

@Component({
  selector: 'app-spatial-unit-add-modal',
  templateUrl: './spatial-unit-add-modal.component.html',
  styleUrls: ['./spatial-unit-add-modal.component.scss'],
  imports: [
    ImportAutofillDirective,
    ImportWorkspaceComponent,
    FormsModule,
    ReactiveFormsModule,
    LoadingOverlayComponent,
    KmDatePickerComponent,
    KmEpsgPickerComponent,
    SpatialUnitMetadataStepComponent,
    ResourceMetadataFormComponent,
    FormErrorComponent,
    FormControlAriaDirective,
    RoleManagementGridComponent,
    OwnerOrganizationSelectComponent,
    TranslateModule,
  ],
  standalone: true,
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SpatialUnitAddModalComponent implements OnInit {
  readonly importAutofill = new ImportAutofill();
  expertImport = false;
  get assistantTarget(): AssistantTarget {
    return {
      resourceType: 'spatialUnit',
      operation: 'create',
      analysisTarget: () => ({
        resourceType: 'SPATIAL_UNIT',
        resourceId: null,
        spatialUnitId: null,
      }),
      label: `Raumebene ${this.addForm.controls.metadata.controls.spatialUnitLevel.value || '(noch ohne Namen)'} anlegen`,
      snapshot: () => this.buildPostBody_spatialUnits(),
      reviewDetails: () =>
        targetReviewDetails(
          this.buildPostBody_spatialUnits(),
          this.accessControlService.accessControl ?? [],
          this.buildPostBody_spatialUnits().periodOfValidity
        ),
      autofill: this.importAutofill,
      readExpert: () => this.importerObjectsConfig(),
      writeExpert: (draft) => {
        const provenance = this.importAutofill.snapshot();
        applyAssistantDraft(this.importerForm, draft);
        this.addForm.controls.data.controls.selectedFile.setValue(draft.selectedFile);
        this.attributeMappings_adminView = draft.attributeMappings;
        this.importAutofill.restore(provenance);
      },
      validate: () => {
        const missing = ['metadata', 'general', 'security'].filter(
          (key) => this.addForm.get(key)?.invalid
        );
        if (this.addForm.controls.data.controls.periodOfValidity.invalid)
          missing.push('Gültigkeitszeitraum');
        this.addForm.markAllAsTouched();
        return missing.length
          ? [
              'Bitte vervollständigen Sie Metadaten, Rechte und Gültigkeitszeitraum in den bestehenden Formularschritten.',
            ]
          : [];
      },
      execute: (definitions, dryRun) =>
        this.kommonitorImporterHelperService.registerNewSpatialUnit(
          definitions.converter,
          definitions.dataSource,
          definitions.propertyMapping as any,
          this.buildPostBody_spatialUnits() as any,
          dryRun
        ),
    };
  }
  onAssistantCompleted(response: ImporterResponse): void {
    this.refreshRequested.emit({ crudType: 'add', targetSpatialUnitId: response.uri });
  }
  activeModal = inject(NgbActiveModal);
  protected envConfigService = inject(EnvConfigService);
  private accessControlService = inject(AccessControlService);
  private metadataBootstrap = inject(MetadataBootstrapService);
  private indicatorValueService = inject(IndicatorValueService);
  private spatialUnitStore = inject(SpatialUnitMetadataStoreService);
  private hierarchyApi = inject(SpatialUnitHierarchyApiService);
  private mandantService = inject(MandantService);
  kommonitorImporterHelperService = inject(KommonitorImporterHelperService);
  private notificationService = inject(NotificationService);
  private translate = inject(TranslateService);
  private resourceImportService = inject(ResourceImportService);
  private cdr = inject(ChangeDetectorRef);
  private destroyRef = inject(DestroyRef);

  /**
   * The tenant the new level must belong to, set by a caller that has one on
   * screen already — the hierarchies page opens this wizard out of a tenant's
   * view. Empty from the spatial units page, where the tenant is chosen here.
   *
   * Given, it is also fixed: the caller's view would no longer show what was
   * created if the wizard moved it somewhere else.
   */
  @Input() lockedMandantId = '';

  /** Emitted after a spatial unit was added so the parent refreshes its table. */
  @Output() refreshRequested = new EventEmitter<SpatialUnitRefreshRequest>();

  @ViewChild('metadataImportFile', { static: false }) metadataImportFile!: ElementRef;
  @ViewChild('mappingConfigImportFile', { static: false }) mappingConfigImportFile!: ElementRef;
  @ViewChild('spatialUnitDataSourceInput', { static: false })
  spatialUnitDataSourceInput!: ElementRef;
  @ViewChild(RoleManagementGridComponent) roleGrid?: RoleManagementGridComponent;
  // datepickers handled by km-date-picker
  @ViewChild('lastUpdateDatepicker', { static: false }) lastUpdateDatepicker!: NgbDatepicker;

  // Form data — signal: toggled across await boundaries (OnPush).
  loadingData = signal(false);

  /**
   * Typed model of the whole wizard, one child group per stepper step. The
   * fields below are being migrated onto it step by step; until that is
   * finished they stay as plain properties.
   */
  readonly addForm = buildSpatialUnitAddForm({
    withSecurity: this.envConfigService.enableKeycloakSecurity,
    existingLevelNames: () =>
      (this.availableSpatialUnits ?? []).map((unit: any) => unit.spatialUnitLevel),
  });

  // Per-step validity for the stepper marking. Reading these signals from the
  // template re-renders this OnPush host, which in turn hands <app-stepper> a
  // new steps array.
  private readonly metadataStepInvalid = controlInvalidSignal(this.addForm.controls.metadata, {
    whenTouched: true,
  });
  private readonly generalStepInvalid = controlInvalidSignal(this.addForm.controls.general, {
    whenTouched: true,
  });
  private readonly securityStepInvalid = controlInvalidSignal(this.addForm.controls.security, {
    whenTouched: true,
  });
  private readonly dataStepInvalid = controlInvalidSignal(this.addForm.controls.data, {
    whenTouched: true,
  });

  // Multi-step form; the security step is only present when Keycloak is
  // enabled, mirroring the conditional fieldset in the template.
  readonly stepper = new WizardStepper([
    {
      key: 'metadata',
      label: 'ADMIN_SHARED_UI.STEP_LABELS.SPATIAL_UNIT_METADATA',
      invalid: this.metadataStepInvalid,
      onLeave: () => this.addForm.controls.metadata.markAllAsTouched(),
    },
    {
      key: 'general',
      label: 'ADMIN_SHARED_UI.STEP_LABELS.GENERAL_METADATA',
      invalid: this.generalStepInvalid,
      onLeave: () => this.addForm.controls.general.markAllAsTouched(),
    },
    {
      key: 'security',
      label: 'ADMIN_SHARED_UI.SECURITY.ACCESS_OWNERSHIP_TITLE',
      when: () => this.envConfigService.enableKeycloakSecurity,
      invalid: this.securityStepInvalid,
      onLeave: () => this.addForm.controls.security.markAllAsTouched(),
    },
    {
      key: 'data',
      label: 'ADMIN_SHARED_UI.STEP_LABELS.SPATIAL_DATASET',
      invalid: this.dataStepInvalid,
      onLeave: () => this.addForm.controls.data.markAllAsTouched(),
    },
  ]);

  get spatialUnitLevelInvalid(): boolean {
    return this.addForm.controls.metadata.controls.spatialUnitLevel.hasError('uniqueName');
  }

  /**
   * The shared "Allgemeine Metadaten" block. Returns the same instance on every
   * call — never rebuild it here, or `<app-resource-metadata-form>` would
   * rebind a fresh group on each change-detection pass.
   */
  get metadataForm(): ResourceMetadataFormGroup {
    return this.addForm.controls.general;
  }

  /** Read-only view of the metadata form value for post-body/export building. */
  get metadata(): ResourceMetadataFormValue {
    return this.metadataForm.getRawValue();
  }

  get periodOfValidityInvalid(): boolean {
    return this.addForm.controls.data.controls.periodOfValidity.hasError('periodOfValidity');
  }

  // Available options
  availableSpatialUnits: any[] = [];

  /** Every hierarchy the user may see; the metadata step narrows them by tenant. */
  allHierarchies: SpatialUnitHierarchyOverviewType[] = [];
  updateIntervalOptions: any[] = [];
  availableDatasourceTypes: DatasourceType[] = [];
  availableLoiDashArrayObjects: any[] = [];

  // Importer functionality — the shared typed sub-form.
  get importerForm(): ImporterFormGroup {
    return this.addForm.controls.data.controls.importer;
  }

  /**
   * Parameter names the template must skip: they have no control in
   * `datasourceTypeParameters` because the bbox block renders them.
   */
  readonly syntheticDatasourceParameters = SYNTHETIC_DATASOURCE_PARAMETERS;

  get selectedDataSourceFile(): File | null {
    return this.addForm.controls.data.controls.selectedFile.value;
  }

  // Attribute mapping
  /**
   * Staging row above the mapping table. Deliberately *not* part of `addForm`:
   * it is not submitted, and its required rules must not gate the wizard.
   */
  readonly attributeMappingDraft = buildAttributeMappingDraftForm();
  attributeMappings_adminView: AttributeMappingRow[] = [];

  // Import/Export functionality
  metadataImportSettings: any = null;
  // Signals: written from async import callbacks (OnPush).
  spatialUnitMetadataImportError = signal('');
  spatialUnitMappingConfigImportError = signal('');

  // Import result data — signals: written after importer responses (OnPush).
  importerErrors = signal<any[]>([]);
  importedFeatures = signal<any[]>([]);

  // Importer objects
  converterDefinition: any = null;
  datasourceTypeDefinition: any = null;
  propertyMappingDefinition: any = null;
  postBody_spatialUnits: any = null;

  // Missing properties from original component
  get outlineColor(): string {
    return this.addForm.controls.metadata.controls.outlineColor.value;
  }
  set outlineColor(value: string) {
    this.addForm.controls.metadata.controls.outlineColor.setValue(value || DEFAULT_OUTLINE_COLOR);
  }
  get selectedOutlineDashArrayObject(): LinePatternOption | null {
    return this.addForm.controls.metadata.controls.outlineDashArray.value;
  }
  set selectedOutlineDashArrayObject(value: LinePatternOption | null) {
    this.addForm.controls.metadata.controls.outlineDashArray.setValue(value ?? null);
  }
  spatialUnitMetadataStructure_pretty: string = '';
  spatialUnitMappingConfigStructure: any = {};

  // Role form visibility
  showRoleForm = false;

  // Color picker handled by km-color-picker
  // Line pattern picker handled by km-line-pattern-picker

  // Built once: a getter would hand out fresh objects on every change-detection
  // pass, which breaks reference identity with the selected option (and makes
  // the picker's ngOnChanges fire forever).
  readonly availableLinePatternOptions: LinePatternOption[] = (
    LABELED_LOI_DASH_ARRAY_OBJECTS || []
  ).map((option) => ({
    label: option.label,
    dashArrayValue: option.dashArrayValue,
    svgString: option.svgString,
  }));

  ngOnInit() {
    if (this.lockedMandantId) {
      this.addForm.controls.metadata.controls.mandantId.setValue(this.lockedMandantId);
    }
    this.loadInitialData();
    this.initializeOutlineLayerSettings();
    this.initializeMetadataStructures();

    // Side effects of picking an owning organization; the value itself lives in
    // the form now.
    this.addForm.controls.security.controls.ownerOrganization.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((ownerOrganization) => this.applyOwnerOrganization(ownerOrganization));

    // The tenant chosen in the first step decides what the rest may refer to:
    // hierarchies of another tenant are refused by the backend, and so is an
    // owner outside it. A switch therefore takes both choices with it rather
    // than leaving a combination behind that can only fail on submit.
    this.addForm.controls.metadata.controls.mandantId.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.applyMandantChange());

    // The importer selects no longer carry (change) handlers; their dependent
    // fields and parameter controls are rebuilt from the form instead.
    this.importerForm.controls.converter.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => this.onChangeConverter());
    this.importerForm.controls.datasourceType.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((datasourceType) => this.applyDatasourceTypeChange(datasourceType));
  }

  /** The tenant the first step names; the owner select is narrowed to it. */
  get chosenMandantId(): string {
    return this.addForm.controls.metadata.controls.mandantId.value;
  }

  /**
   * Clears what the previous tenant decided: the hierarchy rows name its
   * hierarchies, the owner is one of its organizations. Both would be refused
   * as they stand, and neither can be translated into the new tenant.
   */
  private applyMandantChange(): void {
    this.addForm.controls.metadata.controls.hierarchyAssignments.clear();
    // Re-enters the subscription above, which clears the role grid with it.
    this.addForm.controls.security.controls.ownerOrganization.setValue('');
    this.cdr.markForCheck();
  }

  /** Seeds the role grid and reveals the permission block for a chosen owner. */
  private applyOwnerOrganization(ownerOrganization: string): void {
    this.roleGrid?.applyOwner(ownerOrganization);
    this.showRoleForm = !!ownerOrganization;
    this.cdr.markForCheck();
  }

  private async loadInitialData() {
    this.loadingData.set(true);

    // Load available spatial units
    if (this.spatialUnitStore.availableSpatialUnits) {
      this.availableSpatialUnits = this.spatialUnitStore.availableSpatialUnits;
    }

    // Not awaited on purpose: the hierarchy field is optional and sits in the
    // first step, while the importer resources below gate the data step. Making
    // the wizard wait for a list it does not need to render would delay it for
    // nothing.
    void this.hierarchyApi.getHierarchies().then((hierarchies) => {
      this.allHierarchies = hierarchies;
      this.cdr.markForCheck();
    });

    // Load update interval options
    if (this.envConfigService.updateIntervalOptions) {
      this.updateIntervalOptions = this.envConfigService.updateIntervalOptions;
    } else {
      // no branch action required
    }

    // Initialize attribute mapping types
    const attributeMappingTypes = this.kommonitorImporterHelperService.getAttributeMappingTypes();
    if (attributeMappingTypes && attributeMappingTypes.length > 0) {
      this.attributeMappingDraft.controls.dataType.setValue(attributeMappingTypes[0]);
    }

    // Ensure importer resources are fetched before reading converters/datasource types
    try {
      await this.kommonitorImporterHelperService.fetchResourcesFromImporter();
    } catch {
      // best-effort: ignore resource fetch errors
    }

    // Load datasource types from importer helper after fetch
    this.loadDatasourceTypes();

    // Load access control data and prepare creator list
    this.loadAccessControlData();

    // Initialize metadata structures
    this.spatialUnitMappingConfigStructure =
      this.kommonitorImporterHelperService.mappingConfigStructure;

    // Several select options above are assigned after awaiting the importer
    // resources — mark the OnPush view once instead of signalling each field.
    this.cdr.markForCheck();
  }

  private loadAccessControlData() {
    // The role grid / owner select load their own access-control data; this
    // only keeps the modal's loading overlay in sync.
    if (
      this.accessControlService.accessControl &&
      this.accessControlService.accessControl.length > 0
    ) {
      this.seedOwnMandant();
      this.loadingData.set(false);
    } else {
      this.metadataBootstrap
        .fetchAccessControlMetadata(this.accessControlService.currentKeycloakLoginRoles)
        .finally(() => {
          this.seedOwnMandant();
          this.loadingData.set(false);
        });
    }
  }

  /**
   * Starts on the user's own tenant, which is the one almost everybody works
   * in. Only while the field is still empty: the access control metadata may
   * arrive after the dialog is on screen, and it must not overwrite a choice
   * made in the meantime. Setting it fires the cascade above, which at this
   * point has nothing to clear.
   */
  private seedOwnMandant(): void {
    if (this.lockedMandantId) {
      return;
    }
    const own = this.mandantService.ownMandantRef?.id ?? '';
    const control = this.addForm.controls.metadata.controls.mandantId;
    if (own && !control.value) {
      control.setValue(own);
    }
    this.cdr.markForCheck();
  }

  private loadDatasourceTypes(): void {
    const datasourceTypes = this.kommonitorImporterHelperService.getAvailableDatasourceTypes();
    this.availableDatasourceTypes = datasourceTypes || [];
  }

  private initializeOutlineLayerSettings() {
    this.selectedOutlineDashArrayObject = this.defaultOutlineDashArray();
    this.availableLoiDashArrayObjects = LABELED_LOI_DASH_ARRAY_OBJECTS || [];
  }

  private initializeMetadataStructures() {
    this.spatialUnitMetadataStructure_pretty = this.indicatorValueService.syntaxHighlightJSON(
      SPATIAL_UNIT_METADATA_STRUCTURE
    );
    this.spatialUnitMappingConfigStructure =
      this.kommonitorImporterHelperService.mappingConfigStructure;
  }

  /**
   * Kept as an entry point for callers that used to trigger the check by hand;
   * the rule itself is `uniqueNameValidator` on the control now.
   */
  checkSpatialUnitName() {
    this.addForm.controls.metadata.controls.spatialUnitLevel.updateValueAndValidity();
  }

  /** See `checkSpatialUnitName` — the rule is `periodOfValidityValidator`. */
  checkPeriodOfValidity() {
    this.addForm.controls.data.controls.periodOfValidity.updateValueAndValidity();
  }

  // Attribute mapping methods
  onAddOrUpdateAttributeMapping() {
    this.attributeMappings_adminView = addOrUpdateAttributeMapping(
      this.attributeMappings_adminView,
      attributeMappingDraftToRow(this.attributeMappingDraft)
    );

    resetAttributeMappingDraft(this.attributeMappingDraft, this.defaultAttributeMappingType());
  }

  onClickEditAttributeMapping(attributeMappingEntry: any) {
    patchAttributeMappingDraft(this.attributeMappingDraft, attributeMappingEntry);
  }

  /** First attribute-mapping type offered by the importer, if it has loaded. */
  private defaultAttributeMappingType(): any {
    return this.kommonitorImporterHelperService.getAttributeMappingTypes()?.[0] ?? null;
  }

  onClickDeleteAttributeMapping(attributeMappingEntry: any) {
    this.attributeMappings_adminView = removeAttributeMapping(
      this.attributeMappings_adminView,
      attributeMappingEntry.sourceName
    );
  }

  /** Seeds schema/mime type and rebuilds the parameter controls for a converter. */
  onChangeConverter(_schema?: any) {
    this.importAutofill.clear();
    const converter = this.importerForm.controls.converter.value;
    this.importerForm.controls.schema.setValue(converter?.schemas ? converter.schemas[0] : '');
    this.importerForm.controls.mimeType.setValue(
      converter?.mimeTypes ? converter.mimeTypes[0] : ''
    );
    syncConverterParameterControls(this.importerForm, converter);
    this.importAutofill.set('schema', this.importerForm.controls.schema.value, 'system');
    this.importAutofill.set('format', this.importerForm.controls.mimeType.value, 'system');
  }

  /**
   * Clears everything that depends on the data source type. Called from the
   * control's `valueChanges`, so it must not write the control back.
   */
  private applyDatasourceTypeChange(datasourceType: any): void {
    this.addForm.controls.data.controls.selectedFile.setValue(null);
    this.importerForm.controls.idProperty.setValue('');
    this.importerForm.controls.nameProperty.setValue('');
    this.importerForm.controls.bboxType.setValue('' as BboxType);
    this.importerForm.controls.bboxRefSpatialUnitId.setValue('');
    this.importerForm.controls.bbox.reset();
    syncDatasourceParameterControls(this.importerForm, datasourceType);
  }

  onSpatialUnitFileSelected(event: any) {
    const file = event?.target?.files?.[0] as File | undefined;
    const control = this.addForm.controls.data.controls.selectedFile;
    control.setValue(file ?? null);
    control.markAsTouched();
  }

  onChangeOutlineDashArray(outlineDashArrayObject: LinePatternOption | null) {
    this.selectedOutlineDashArrayObject = outlineDashArrayObject;
  }

  // Color picker logic removed; handled by km-color-picker

  // Date picker methods
  // Datepicker toggling handled by km-date-picker

  // Ensure valid date or set to today's date on blur
  // Date normalization handled by km-date-picker

  // Importer object building methods
  /** Snapshot of the current form state passed to the shared import service. */
  private importerObjectsConfig(): ImporterObjectsConfig {
    // importerFormToConfig() covers converter, schema, mime type, both
    // parameter records, the data source type incl. the always-present bbox
    // fields, the property names and the two keep flags.
    const importer = this.importerForm.getRawValue();
    return {
      ...importerFormToConfig(this.importerForm),
      selectedFile: this.selectedDataSourceFile,
      fileInputElement: this.spatialUnitDataSourceInput?.nativeElement,
      validStartDate: importer.validStartDateProperty,
      validEndDate: importer.validEndDateProperty,
      attributeMappings: this.attributeMappings_adminView,
    };
  }

  async buildImporterObjects() {
    try {
      const definitions = await this.resourceImportService.buildImporterObjects(
        this.importerObjectsConfig()
      );
      this.converterDefinition = definitions.converterDefinition;
      this.datasourceTypeDefinition = definitions.datasourceTypeDefinition;
      this.propertyMappingDefinition = definitions.propertyMappingDefinition;
      this.postBody_spatialUnits = this.buildPostBody_spatialUnits();

      return !!(
        this.converterDefinition &&
        this.datasourceTypeDefinition &&
        this.propertyMappingDefinition &&
        this.postBody_spatialUnits
      );
    } catch (error: any) {
      this.notificationService.showError(
        this.translate.instant('ADMIN_SPATIAL_UNITS.ADD_MODAL.MSG.DATASOURCE_BUILD_FAILED', {
          error: getErrorMessage(error),
        })
      );
      this.loadingData.set(false);
      return false;
    }
  }

  /** POST body for the importer; the role grid stays imperative. */
  buildPostBody_spatialUnits(): SpatialUnitAddPostBody {
    // A new level has no memberships yet, so the placement is always an append.
    const hierarchies = membershipsForRows(
      this.addForm.controls.metadata.controls.hierarchyAssignments.getRawValue(),
      this.allHierarchies
    );
    return spatialUnitAddFormToApi(
      this.addForm,
      this.roleGrid?.getSelectedRoleIds() ?? [],
      hierarchies
    );
  }

  async addSpatialUnit() {
    this.loadingData.set(true);
    this.importerErrors.set([]);

    const allDataSpecified = await this.buildImporterObjects();

    if (!allDataSpecified) {
      // TODO: Add form validation here
      this.loadingData.set(false);
      return;
    } else {
      let newSpatialUnitResponse_dryRun: any = undefined;
      try {
        newSpatialUnitResponse_dryRun =
          await this.kommonitorImporterHelperService.registerNewSpatialUnit(
            this.converterDefinition,
            this.datasourceTypeDefinition,
            this.propertyMappingDefinition,
            this.postBody_spatialUnits,
            true // isDryRun
          );

        if (
          !this.kommonitorImporterHelperService.importerResponseContainsErrors(
            newSpatialUnitResponse_dryRun
          )
        ) {
          // all good, really execute the request to import data against data management API
          const newSpatialUnitResponse =
            await this.kommonitorImporterHelperService.registerNewSpatialUnit(
              this.converterDefinition,
              this.datasourceTypeDefinition,
              this.propertyMappingDefinition,
              this.postBody_spatialUnits,
              false // isDryRun
            );

          this.refreshRequested.emit({
            crudType: 'add',
            targetSpatialUnitId:
              this.kommonitorImporterHelperService.getIdFromImporterResponse(
                newSpatialUnitResponse
              ),
          });

          const importedFeatures =
            this.kommonitorImporterHelperService.getImportedFeaturesFromImporterResponse(
              newSpatialUnitResponse
            );
          this.importedFeatures.set(importedFeatures || []);

          this.loadingData.set(false);
          const featureCount = this.importedFeatures().length;
          this.notificationService.showSuccess(
            featureCount > 0
              ? this.translate.instant(
                  'ADMIN_SPATIAL_UNITS.ADD_MODAL.MSG.REGISTERED_WITH_FEATURES',
                  { name: this.postBody_spatialUnits.spatialUnitLevel, count: featureCount }
                )
              : this.translate.instant('ADMIN_SPATIAL_UNITS.ADD_MODAL.MSG.REGISTERED', {
                  name: this.postBody_spatialUnits.spatialUnitLevel,
                })
          );
          this.activeModal.close({ action: 'added' });
        } else {
          // Dry-run reported import errors: keep the modal open and list the
          // affected feature IDs inline; summarise via a toast.
          const errors = this.kommonitorImporterHelperService.getErrorsFromImporterResponse(
            newSpatialUnitResponse_dryRun
          );
          this.importerErrors.set(errors || []);

          this.loadingData.set(false);
          this.notificationService.showError(
            this.translate.instant('ADMIN_SPATIAL_UNITS.ADD_MODAL.MSG.CRITICAL_FEATURE_ERRORS')
          );
        }
      } catch (error: any) {
        if (newSpatialUnitResponse_dryRun) {
          const errors = this.kommonitorImporterHelperService.getErrorsFromImporterResponse(
            newSpatialUnitResponse_dryRun
          );
          this.importerErrors.set(errors || []);
        }

        this.loadingData.set(false);
        this.notificationService.showError(
          this.translate.instant('ADMIN_SPATIAL_UNITS.ADD_MODAL.MSG.REGISTRATION_FAILED', {
            error: getErrorMessage(error),
          })
        );
      }
    }
  }

  /**
   * The submit button stays clickable: on an incomplete form it reveals every
   * step marking and field hint and jumps to the first step that needs input,
   * instead of sitting disabled without saying why.
   */
  onSubmit() {
    if (!this.expertImport) {
      this.stepper.goToKey('data');
      return;
    }
    if (this.addForm.valid) {
      this.addSpatialUnit();
      return;
    }
    this.addForm.markAllAsTouched();
    const firstInvalidStep = STEP_KEYS.find((key) => this.addForm.controls[key].invalid);
    if (firstInvalidStep) {
      this.stepper.goToKey(firstInvalidStep);
    }
  }

  // Import/Export functionality
  onImportSpatialUnitAddMetadata() {
    this.spatialUnitMetadataImportError.set('');
    if (this.metadataImportFile) {
      this.metadataImportFile.nativeElement.click();
    }
  }

  onImportSpatialUnitAddMappingConfig() {
    this.spatialUnitMappingConfigImportError.set('');
    if (this.mappingConfigImportFile) {
      this.mappingConfigImportFile.nativeElement.click();
    }
  }

  onMetadataFileSelected(event: any) {
    const file = event.target.files[0];
    if (file) {
      this.parseMetadataFromFile(file);
    }
  }

  async onMappingConfigFileSelected(event: any) {
    const file = event?.target?.files?.[0];
    if (!file) {
      return;
    }
    this.spatialUnitMappingConfigImportError.set('');
    try {
      const json = await this.resourceImportService.readJsonFile(file);
      this.applyMappingConfig(this.resourceImportService.parseMappingConfig(json));
    } catch (error) {
      this.spatialUnitMappingConfigImportError.set(getErrorMessage(error));
    }
    // The import rewrites many ngModel-bound fields after an await — mark the
    // OnPush view once instead of converting each field to a signal.
    this.cdr.markForCheck();
  }

  parseMetadataFromFile(file: File) {
    const fileReader = new FileReader();

    fileReader.onload = (event: any) => {
      try {
        this.parseFromMetadataFile(event);
      } catch {
        this.spatialUnitMetadataImportError.set(
          'Uploaded Metadata File cannot be parsed correctly'
        );
      }
      // Same bulk-rewrite situation as the mapping-config import above.
      this.cdr.markForCheck();
    };

    fileReader.readAsText(file);
  }

  parseFromMetadataFile(event: any) {
    const metadata = this.addForm.controls.metadata;
    this.metadataImportSettings = JSON.parse(event.target.result);

    if (!this.metadataImportSettings.metadata) {
      this.spatialUnitMetadataImportError.set(
        'Struktur der Datei stimmt nicht mit erwartetem Muster überein.'
      );
      return;
    }

    // Parse metadata; use the same array instance as the select options to
    // ensure object identity matches
    const intervalOptions =
      this.updateIntervalOptions && this.updateIntervalOptions.length
        ? this.updateIntervalOptions
        : this.envConfigService.updateIntervalOptions;
    patchMetadataFormFromApi(
      this.metadataForm,
      this.metadataImportSettings.metadata,
      intervalOptions
    );

    // Parse role management (changed from allowedRoles to permissions)
    this.roleGrid?.applyPermissions(this.metadataImportSettings.permissions || []);

    // Parse outline layer settings
    metadata.controls.isOutlineLayer.setValue(!!this.metadataImportSettings.isOutlineLayer);
    this.outlineColor = this.metadataImportSettings.outlineColor || '#000000';
    metadata.controls.outlineWidth.setValue(
      this.metadataImportSettings.outlineWidth || DEFAULT_OUTLINE_WIDTH
    );

    LABELED_LOI_DASH_ARRAY_OBJECTS?.forEach((option: any) => {
      if (option.dashArrayValue === this.metadataImportSettings.outlineDashArrayString) {
        this.selectedOutlineDashArrayObject = {
          label: option.label,
          dashArrayValue: option.dashArrayValue,
          svgString: option.svgString,
        };
        this.onChangeOutlineDashArray(this.selectedOutlineDashArrayObject);
      }
    });

    // Line pattern picker will handle the display automatically

    metadata.controls.spatialUnitLevel.setValue(this.metadataImportSettings.spatialUnitLevel ?? '');
    this.addForm.controls.security.patchValue({
      ownerOrganization: this.metadataImportSettings.ownerId ?? '',
      isPublic: !!this.metadataImportSettings.isPublic,
    });

    // Initialize metadata structures
    this.spatialUnitMappingConfigStructure =
      this.kommonitorImporterHelperService.mappingConfigStructure;
  }

  /** Applies a parsed mapping-config onto this modal's form fields. */
  private applyMappingConfig(parsed: MappingConfigImport): void {
    // Covers converter/schema/mime type, both parameter records, the data
    // source, the property names, the keep flags and the bbox.
    patchImporterFormFromMappingConfig(this.importerForm, parsed);

    this.attributeMappings_adminView = parsed.attributeMappings;

    if (parsed.periodOfValidity) {
      patchPeriodOfValidityForm(
        this.addForm.controls.data.controls.periodOfValidity,
        parsed.periodOfValidity
      );
    }

    this.spatialUnitMappingConfigStructure =
      this.kommonitorImporterHelperService.mappingConfigStructure;
    this.importAutofill.clear();
  }

  /** Add-modal bbox interpretation: reads a dedicated bboxType parameter. */
  private applyBbox(dsParams: { name: string; value: string }[]): void {
    patchBboxFromDataSourceParameters(this.importerForm, dsParams);
  }

  onExportSpatialUnitAddMetadataTemplate() {
    this.resourceImportService.downloadJson(
      'Raumebene_Metadaten_Vorlage_Export.json',
      SPATIAL_UNIT_METADATA_STRUCTURE
    );
  }

  onExportSpatialUnitAddMetadata() {
    const metadata = this.addForm.controls.metadata.getRawValue();
    const security = this.addForm.controls.security.getRawValue();

    // Use service method to build export structure
    const metadataExport = buildSpatialUnitMetadataExport(
      this.metadata,
      metadata.spatialUnitLevel,
      metadata.isOutlineLayer,
      this.outlineColor,
      metadata.outlineWidth,
      this.selectedOutlineDashArrayObject?.dashArrayValue || null
    );

    // Add component-specific properties
    metadataExport.permissions = this.roleGrid?.getSelectedRoleIds() ?? [];

    // Add owner properties
    metadataExport.ownerId = security.ownerOrganization;
    metadataExport.isPublic = security.isPublic;

    const name = metadata.spatialUnitLevel;
    const fileName = `Raumebene_Metadaten_Export${name ? '-' + name : ''}.json`;
    this.resourceImportService.downloadJson(fileName, metadataExport);
  }

  async onExportSpatialUnitAddMappingConfig() {
    const definitions = await this.resourceImportService.buildImporterObjects(
      this.importerObjectsConfig()
    );

    // Use service method to build export structure
    const mappingConfigExport = buildMappingConfigExport(
      definitions.converterDefinition,
      definitions.datasourceTypeDefinition,
      definitions.propertyMappingDefinition,
      this.addForm.controls.data.controls.periodOfValidity.getRawValue()
    );

    const name = this.addForm.controls.metadata.controls.spatialUnitLevel.value;
    const fileName = `KomMonitor-Import-Mapping-Konfiguration_Export${name ? '-' + name : ''}.json`;
    this.resourceImportService.downloadJson(fileName, mappingConfigExport);
  }

  // Metadata structure for export
  get spatialUnitMetadataStructure() {
    return SPATIAL_UNIT_METADATA_STRUCTURE;
  }

  get spatialUnitMappingConfigStructure_pretty() {
    return this.indicatorValueService.syntaxHighlightJSON(
      this.kommonitorImporterHelperService.mappingConfigStructure
    );
  }

  resetForm() {
    this.stepper.reset();

    // One reset for the whole wizard: every scalar control is nonNullable with
    // its real default, so this restores '#000000', width 3, the keep flags and
    // SRID 4326 rather than nulling them.
    this.addForm.reset();
    // `reset()` blanks a FormArray's rows but keeps them; without this the
    // panel would come back with as many empty rows as it had assignments.
    this.addForm.controls.metadata.controls.hierarchyAssignments.clear();
    syncConverterParameterControls(this.importerForm, null);
    syncDatasourceParameterControls(this.importerForm, null);
    // Runtime default: the pattern options are not known at construction time.
    this.selectedOutlineDashArrayObject = this.defaultOutlineDashArray();
    resetAttributeMappingDraft(this.attributeMappingDraft, this.defaultAttributeMappingType());

    this.attributeMappings_adminView = [];
    this.importerErrors.set([]);
    this.importedFeatures.set([]);
    this.converterDefinition = null;
    this.datasourceTypeDefinition = null;
    this.propertyMappingDefinition = null;
    this.postBody_spatialUnits = null;

    this.showRoleForm = false;
    this.roleGrid?.reset();

    this.metadataImportSettings = null;
    this.spatialUnitMetadataImportError.set('');
    this.spatialUnitMappingConfigImportError.set('');
    this.spatialUnitMappingConfigStructure = {};
    this.spatialUnitMetadataStructure_pretty = '';
  }

  /** First available outline pattern, or null while the options are empty. */
  private defaultOutlineDashArray(): LinePatternOption | null {
    return this.availableLinePatternOptions[0] ?? null;
  }

  hideMetadataErrorAlert() {
    this.spatialUnitMetadataImportError.set('');
  }

  hideMappingConfigErrorAlert() {
    this.spatialUnitMappingConfigImportError.set('');
  }

  cancel() {
    this.activeModal.dismiss('cancel');
  }
}
