import { importDialogContract } from '../../adminShared/importAssistant/import-dialog-contract';
import { Component, EventEmitter, Input, NO_ERRORS_SCHEMA, Output } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import { TranslateModule } from '@ngx-translate/core';
import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { BatchUpdateService } from 'services/batch-update-service/batch-update.service';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { BehaviorSubject } from 'rxjs';

import { BroadcastService } from 'services/broadcast-service/broadcast.service';
import { CacheHelperServiceService } from 'services/cache-helper-service/cache-helper.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { FeatureTableDataGridHelperService } from 'services/feature-table-data-grid-helper-service/feature-table-data-grid-helper.service';
import { IndicatorValueService } from 'services/indicator-value-service/indicator-value.service';
import { KommonitorImporterHelperService } from 'services/adminSpatialUnit/kommonitor-importer-helper.service';
import { NotificationService } from 'components/ngComponents/common/notification/notification.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';

import { AgGridAngular } from 'ag-grid-angular';
import { SingleFeatureEditComponent } from 'components/ngComponents/common/single-feature-edit/single-feature-edit.component';

import { GeoresourceEditFeaturesModalComponent } from './georesource-edit-features-modal.component';

/**
 * Safety net for the PUT-body builder, the submit gate, the period-of-validity
 * flag and the attribute-mapping table, ahead of the planned typing /
 * Reactive-Forms rework. The file previously held a `should create` smoke test
 * only.
 *
 * Two tiers, like `indicatorEditFeaturesModal` and `spatialUnitEditFeaturesModal`:
 *
 * - The blocks below drive the component directly and never render.
 * - `describe('rendered batch step')` renders the importer step, the only tier
 *   that catches a `formControlName` without a control (`Cannot find control
 *   with name: …` at render time). This modal carries three such dictionaries:
 *   both parameter records and the bounding box group.
 *
 * Unlike its two siblings, all three fieldsets here are toggled with
 * `[style.display]`, so the overview step's grid and the single-feature editor
 * render whatever step is active — both are replaced by stubs below.
 *
 * `buildPutBody` is private; it is reached through `as any` on purpose — it is
 * the wire format this rework must not change, and there is no public seam.
 */

@Component({ selector: 'ag-grid-angular', standalone: true, template: '' })
class AgGridStubComponent {
  @Input() gridOptions: unknown;
  @Input() rowData: unknown;
  @Input() columnDefs: unknown;
  @Output() gridReady = new EventEmitter<unknown>();
  @Output() firstDataRendered = new EventEmitter<unknown>();
  @Output() columnResized = new EventEmitter<unknown>();
  @Output() cellValueChanged = new EventEmitter<unknown>();
}

@Component({ selector: 'app-single-feature-edit', standalone: true, template: '' })
class SingleFeatureEditStubComponent {}

const ATTRIBUTE_MAPPING_TYPES = [
  { displayName: 'Text', apiName: 'string' },
  { displayName: 'Ganzzahl', apiName: 'integer' },
];

const CONVERTER = {
  name: 'GeoJSON',
  type: 'geojson',
  mimeTypes: ['application/json'],
  encodings: ['UTF-8'],
  schemas: ['default'],
  parameters: [
    { name: 'CRS', mandatory: true },
    { name: 'comment', mandatory: false },
  ],
};

const FILE_DATASOURCE = { type: 'FILE', parameters: [{ name: 'path', mandatory: false }] };
const OGC_DATASOURCE = {
  type: 'OGCAPI_FEATURES',
  parameters: [
    { name: 'url', mandatory: true },
    { name: 'bbox', mandatory: false },
    // Synthetic: rendered by the bbox block, never as a plain parameter field.
    { name: 'bboxType', mandatory: false },
  ],
};
const HTTP_DATASOURCE = { type: 'HTTP', parameters: [{ name: 'url', mandatory: true }] };

/** Parameter-carrying converters for the rendered tier. */
const CSV_CONVERTER = {
  name: 'CSV',
  type: 'csv',
  mimeTypes: ['text/csv'],
  encodings: ['UTF-8'],
  parameters: [
    { name: 'delimiter', mandatory: true },
    { name: 'comment', mandatory: false },
  ],
};

/** Shares `delimiter` with CSV_CONVERTER, but not `comment`. */
const CSV_CONVERTER_COMPACT = {
  name: 'CSV kompakt',
  type: 'csv-compact',
  mimeTypes: ['text/csv'],
  encodings: ['UTF-8'],
  parameters: [{ name: 'delimiter', mandatory: true }],
};

const SPATIAL_UNITS = [
  { spatialUnitLevel: 'Stadtteile', spatialUnitId: 'su-1' },
  { spatialUnitLevel: 'Baublöcke', spatialUnitId: 'su-2' },
];

describe('GeoresourceEditFeaturesModalComponent', () => {
  let component: GeoresourceEditFeaturesModalComponent;
  let fixture: ComponentFixture<GeoresourceEditFeaturesModalComponent>;

  /** `buildPutBody` is private — see the file comment. */
  const putBody = (): any => (component as any).buildPutBody();

  /** The parameter dictionaries are FormRecords now; fill them through the form. */
  const setConverterParameters = (values: Record<string, string>): void => {
    Object.entries(values).forEach(([name, value]) =>
      component.importerForm.controls.converterParameters.controls[name]?.setValue(value)
    );
  };
  const setDatasourceParameters = (values: Record<string, string>): void => {
    Object.entries(values).forEach(([name, value]) =>
      component.importerForm.controls.datasourceTypeParameters.controls[name]?.setValue(value)
    );
  };

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [GeoresourceEditFeaturesModalComponent, TranslateModule.forRoot()],
      providers: [
        {
          provide: GeoresourceMetadataStoreService,
          useValue: { availableGeoresources: [], getGeoresourceMetadataById: jest.fn() },
        },
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        NgbActiveModal,
        {
          provide: EnvConfigService,
          useValue: { targetUrlToImporterService: '/importer/', enableKeycloakSecurity: true },
        },
        {
          provide: SpatialUnitMetadataStoreService,
          useValue: { availableSpatialUnits: SPATIAL_UNITS },
        },
        { provide: CacheHelperServiceService, useValue: {} },
        { provide: IndicatorValueService, useValue: { syntaxHighlightJSON: () => '' } },
        {
          provide: NotificationService,
          useValue: { showError: jest.fn(), showSuccess: jest.fn() },
        },
        {
          // buildSpatialResourceFeatureTable runs in ngOnInit and the template
          // reads the result, so it must return grid options.
          provide: FeatureTableDataGridHelperService,
          useValue: {
            buildFeatureTableGrid: jest.fn(),
            buildSpatialResourceFeatureTable: jest
              .fn()
              .mockReturnValue({ columnDefs: [], rowData: [], defaultColDef: {} }),
          },
        },
        // Must be an observable: the constructor/ngOnInit subscribes.
        {
          provide: BroadcastService,
          useValue: { currentBroadcastMsg: new BehaviorSubject<any>({ msg: '' }) },
        },
        // Must be stubbed: the real service fires GETs from its constructor.
        {
          provide: KommonitorImporterHelperService,
          useValue: {
            mappingConfigStructure: {},
            attributeMapping_attributeTypes: ATTRIBUTE_MAPPING_TYPES,
            availableConverters: [CSV_CONVERTER, CSV_CONVERTER_COMPACT],
            availableDatasourceTypes: [HTTP_DATASOURCE, OGC_DATASOURCE, FILE_DATASOURCE],
            getAttributeMappingTypes: () => ATTRIBUTE_MAPPING_TYPES,
            getAvailableConverters: () => [CSV_CONVERTER, CSV_CONVERTER_COMPACT],
            getAvailableDatasourceTypes: () => [HTTP_DATASOURCE, OGC_DATASOURCE, FILE_DATASOURCE],
            filterConverters: () => () => true,
            fetchResourcesFromImporter: jest.fn().mockResolvedValue(undefined),
          },
        },
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });

    // Both children render on every step (the fieldsets use [style.display]).
    TestBed.overrideComponent(GeoresourceEditFeaturesModalComponent, {
      remove: { imports: [AgGridAngular, SingleFeatureEditComponent] },
      add: { imports: [AgGridStubComponent, SingleFeatureEditStubComponent] },
    });

    fixture = TestBed.createComponent(GeoresourceEditFeaturesModalComponent);
    component = fixture.componentInstance;
    component.expertImport = true; // Existing-form regression exercises the expert path.
  });

  importDialogContract('geo-update', () => component);

  it('keeps distinct validity groups and current metadata for two real parent targets through the existing batch service', async () => {
    const store = TestBed.inject(GeoresourceMetadataStoreService);
    const datasets = [
      {
        georesourceId: 'geo-a',
        datasetName: 'A',
        ownerId: 'owner-a',
        permissions: ['role-a'],
        isPublic: false,
      },
      {
        georesourceId: 'geo-b',
        datasetName: 'B',
        ownerId: 'owner-b',
        permissions: ['role-b'],
        isPublic: true,
      },
    ];
    store.availableGeoresources = datasets as any;
    (store.getGeoresourceMetadataById as jest.Mock).mockImplementation((id) =>
      datasets.find((item) => item.georesourceId === id)
    );
    const cache = TestBed.inject(CacheHelperServiceService);
    cache.fetchSingleGeoresourceMetadata = jest.fn(async (id) =>
      datasets.find((item) => item.georesourceId === id)
    ) as any;
    const helper = TestBed.inject(KommonitorImporterHelperService);
    helper.updateGeoresource = KommonitorImporterHelperService.prototype.updateGeoresource.bind({
      http: TestBed.inject(HttpClient),
      targetUrlToImporterService: '/importer/',
    });
    helper.importerResponseContainsErrors = (response) => !!response.errors?.length;
    const [first, second] = component.assistantChoices!;
    component.editForm.controls.periodOfValidity.patchValue({
      startDate: '2024-01-01',
      endDate: '2024-12-31',
    });
    component.editForm.controls.isPartialUpdate.setValue(true);
    const targetA = first.createTarget();
    component.editForm.controls.periodOfValidity.patchValue({
      startDate: '2025-01-01',
      endDate: '2025-12-31',
    });
    component.editForm.controls.isPartialUpdate.setValue(false);
    const targetB = second.createTarget();
    second.activate?.();
    const periodB = component.editForm.controls.periodOfValidity;
    first.activate?.();
    expect(component.editForm.controls.periodOfValidity).not.toBe(periodB);
    expect(component.editForm.controls.periodOfValidity.controls.startDate.value).toBe(
      '2024-01-01'
    );
    expect(targetA.validate()).toEqual([]);
    expect(targetB.validate()).toEqual([]);
    const rows = [targetA, targetB].map((target, index) => ({
      ...target.prepareBatchTarget!(),
      label: `geo-${index}`,
      converter: {} as any,
      datasource: {} as any,
      propertyMapping: {},
      definitions: {
        converter: { name: 'GeoJSON', mimeType: 'application/geo+json' },
        dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: `source-${index}` }] },
      },
    }));
    expect(rows.map((row) => row.targetState)).toEqual(
      datasets.map(({ ownerId, permissions, isPublic }) => ({ ownerId, permissions, isPublic }))
    );
    const http = TestBed.inject(HttpTestingController);
    const pending = TestBed.inject(BatchUpdateService).runBatchUpdate('georesource', rows, {
      beforeRow: async (row, index) => {
        const fresh = await [targetA, targetB][index].refreshBatchTarget!();
        expect(fresh).toEqual({
          resourceId: row.resourceId,
          putBody: row.putBody,
          targetState: row.targetState,
        });
      },
    });
    for (const [index, year] of [2024, 2025].entries()) {
      for (const dryRun of [true, false]) {
        await new Promise((resolve) => setTimeout(resolve, 0));
        const request = http.expectOne('/importer/georesources/update');
        expect(request.request.body.georesourceId).toBe(datasets[index].georesourceId);
        expect(request.request.body.georesourcePutBody.periodOfValidity).toEqual({
          startDate: `${year}-01-01`,
          endDate: `${year}-12-31`,
        });
        expect(request.request.body.georesourcePutBody.isPartialUpdate).toBe(index === 0);
        expect(request.request.body.dryRun).toBe(dryRun);
        request.flush({ errors: [], importedFeatures: ['001'] });
      }
    }
    expect((await pending).map((item) => item.status)).toEqual(['success', 'success']);
    expect(cache.fetchSingleGeoresourceMetadata).toHaveBeenNthCalledWith(1, 'geo-a');
    expect(cache.fetchSingleGeoresourceMetadata).toHaveBeenNthCalledWith(2, 'geo-b');
    http.verify();
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  // ---------------------------------------------------------------------------

  describe('buildPutBody — envelope', () => {
    beforeEach(() => {
      component.converter = CONVERTER;
      component.datasourceType = FILE_DATASOURCE;
      component.periodOfValidity = { startDate: '2026-01-01', endDate: '2026-12-31' };
      component.georesourceDataSourceIdProperty = 'id';
      component.georesourceDataSourceNameProperty = 'name';
    });

    it('carries the validity period and leaves the geometry to the importer', () => {
      const body = putBody();

      expect(body.geoJsonString).toBe('');
      expect(body.periodOfValidity).toEqual({ startDate: '2026-01-01', endDate: '2026-12-31' });
    });

    it('passes the validity dates through unnormalised', () => {
      component.periodOfValidity = { startDate: '01.01.2026', endDate: '' };

      expect(putBody().periodOfValidity).toEqual({ startDate: '01.01.2026', endDate: '' });
    });

    it('defaults to a full update', () => {
      expect(putBody().isPartialUpdate).toBe(false);
    });

    it('reports the partial-update flag', () => {
      component.isPartialUpdate = true;

      expect(putBody().isPartialUpdate).toBe(true);
    });

    it('carries nothing but what GeoresourcePUTInputType declares', () => {
      // Converter, data source and property mapping travel as siblings in the
      // importer envelope now, not folded into this body.
      expect(Object.keys(putBody()).sort()).toEqual([
        'geoJsonString',
        'isPartialUpdate',
        'periodOfValidity',
      ]);
    });
  });

  // ---------------------------------------------------------------------------

  /**
   * The three importer definitions come from the shared
   * `ResourceImportService.buildImporterObjects()` now — the modal only hands it
   * the form state. It used to build them by hand, with the parameters as a
   * dictionary instead of the `{name, value}` array every other caller sends;
   * nobody noticed because the request went to a data-management endpoint that
   * does not exist and answered 404.
   */
  describe('importerObjectsConfig', () => {
    const config = (): any => (component as any).importerObjectsConfig();

    beforeEach(() => {
      component.converter = CONVERTER;
      component.datasourceType = FILE_DATASOURCE;
    });

    it('hands over converter, schema, mime type and the parameter values', () => {
      setConverterParameters({ CRS: 'EPSG:25832' });

      const c = config();
      expect(c.converter).toBe(CONVERTER);
      expect(c.schema).toBe(CONVERTER.schemas[0]);
      expect(c.mimeType).toBe(CONVERTER.mimeTypes[0]);
      expect(c.converterParameterValues.CRS).toBe('EPSG:25832');
    });

    it('hands over the property names, keep flags and attribute mappings', () => {
      component.georesourceDataSourceIdProperty = 'id';
      component.georesourceDataSourceNameProperty = 'name';
      component.validityStartDate_perFeature = 'von';
      component.validityEndDate_perFeature = 'bis';
      component.keepAttributes = false;
      component.keepMissingValues = false;
      component.attributeMappings_adminView = [
        { sourceName: 'gen', destinationName: 'name', dataType: ATTRIBUTE_MAPPING_TYPES[0] },
      ];

      const c = config();
      expect(c.idProperty).toBe('id');
      expect(c.nameProperty).toBe('name');
      expect(c.validStartDate).toBe('von');
      expect(c.validEndDate).toBe('bis');
      expect(c.keepAttributes).toBe(false);
      expect(c.keepMissingValues).toBe(false);
      expect(c.attributeMappings).toHaveLength(1);
    });

    it('builds no parameter controls for a FILE data source', () => {
      // `NAME` is the uploaded file's server-side name; a required control for
      // it used to keep the whole form invalid.
      expect(
        Object.keys(component.importerForm.controls.datasourceTypeParameters.controls)
      ).toEqual([]);
      expect(config().datasourceTypeFormValues).toEqual({});
    });

    it('sends the reference spatial unit id for a ref bounding box', () => {
      component.datasourceType = OGC_DATASOURCE;
      component.bboxType = 'ref';
      component.bboxRefSpatialUnitId = 'su-42';

      const values = config().datasourceTypeFormValues;
      expect(values.bboxType).toBe('ref');
      expect(values.bboxRef).toBe('su-42');
    });

    it('hands the four corners over separately for a literal bounding box', () => {
      component.datasourceType = OGC_DATASOURCE;
      component.bboxType = 'literal';
      component.bboxMinX = '1';
      component.bboxMinY = '2';
      component.bboxMaxX = '3';
      component.bboxMaxY = '4';

      const values = config().datasourceTypeFormValues;
      expect(values.bbox_minx).toBe('1');
      expect(values.bbox_maxy).toBe('4');
    });

    it('never passes the synthetic bbox names as plain parameters', () => {
      component.datasourceType = OGC_DATASOURCE;
      setDatasourceParameters({ url: 'https://example.org' });

      const values = config().datasourceTypeFormValues;
      expect(values.url).toBe('https://example.org');
      expect(values.bbox).toBeUndefined();
    });
  });

  // ---------------------------------------------------------------------------

  describe('submit', () => {
    const fillRequired = () => {
      component.currentGeoresourceDataset = { datasetName: 'Spielplätze' };
      component.georesourceDataSourceIdProperty = 'id';
      component.georesourceDataSourceNameProperty = 'name';
      component.periodOfValidity = { startDate: '2026-01-01', endDate: '' };
      component.converter = CONVERTER;
      component.datasourceType = FILE_DATASOURCE;
      component.editForm.controls.selectedFile.setValue(new File(['{}'], 'features.csv'));
      // CRS is a mandatory converter parameter; see the stricter test below.
      setConverterParameters({ CRS: 'EPSG:25832' });
    };

    it('is invalid while nothing is filled', () => {
      expect(component.editForm.valid).toBe(false);
    });

    it('is valid once every required field is filled', () => {
      fillRequired();

      expect(component.editForm.valid).toBe(true);
    });

    it.each([
      ['id property', () => (component.georesourceDataSourceIdProperty = '')],
      ['name property', () => (component.georesourceDataSourceNameProperty = '')],
      ['start date', () => (component.periodOfValidity = { startDate: '', endDate: '' })],
      ['converter', () => (component.converter = undefined)],
      ['data source', () => (component.datasourceType = undefined)],
    ])('is invalid without the %s', (_label, clear) => {
      fillRequired();
      clear();

      expect(component.editForm.valid).toBe(false);
    });

    it('is invalid while the validity period is invalid', () => {
      fillRequired();
      component.periodOfValidity = { startDate: '2026-12-31', endDate: '2026-01-01' };
      component.checkPeriodOfValidity();

      expect(component.editForm.valid).toBe(false);
    });

    it('is invalid while a mandatory converter parameter is empty', () => {
      // The parameter controls carry `required`, so an empty mandatory
      // parameter no longer reaches the importer and fails there.
      fillRequired();
      setConverterParameters({ CRS: '' });

      expect(component.editForm.valid).toBe(false);
    });

    it('demands a file for a FILE data source', () => {
      fillRequired();
      component.editForm.controls.selectedFile.setValue(null);

      expect(component.editForm.hasError('fileRequired')).toBe(true);
    });

    it('does not demand a file for another data source', () => {
      fillRequired();
      component.datasourceType = HTTP_DATASOURCE;
      setDatasourceParameters(
        Object.fromEntries(
          (HTTP_DATASOURCE.parameters ?? []).map((p: any) => [p.name, 'https://example.org'])
        )
      );

      expect(component.editForm.hasError('fileRequired')).toBe(false);
    });

    it('drops the file when the data source type changes', () => {
      fillRequired();
      component.datasourceType = HTTP_DATASOURCE;

      expect(component.editForm.controls.selectedFile.value).toBeNull();
    });

    it('writes the chosen file into the form', () => {
      const file = new File(['{}'], 'features.csv');

      component.onDataSourceFileSelected({ target: { files: [file] } });

      expect(component.editForm.controls.selectedFile.value).toBe(file);
      expect(component.editForm.controls.selectedFile.touched).toBe(true);
    });

    it('keeps the button enabled for an incomplete form', () => {
      component.currentGeoresourceDataset = { datasetName: 'Spielplätze' };

      expect(component.canSubmitForm()).toBe(true);
    });

    it('disables the button without a dataset or while loading', () => {
      expect(component.canSubmitForm()).toBe(false);

      component.currentGeoresourceDataset = { datasetName: 'Spielplätze' };
      component.loadingData.set(true);

      expect(component.canSubmitForm()).toBe(false);
    });

    it('jumps to the batch step instead of posting while incomplete', () => {
      const post = jest.spyOn(component, 'editGeoresourceFeatures').mockResolvedValue(undefined);
      fillRequired();
      component.georesourceDataSourceIdProperty = '';
      component.stepper.goToKey('overview');

      component.onSubmit();

      expect(post).not.toHaveBeenCalled();
      expect(component.stepper.isActive('batch')).toBe(true);
      expect(component.importerForm.controls.idProperty.touched).toBe(true);
      expect(component.stepper.steps[2].invalid).toBe(true); // batch
    });

    it('posts once the form is complete', () => {
      const post = jest.spyOn(component, 'editGeoresourceFeatures').mockResolvedValue(undefined);
      fillRequired();

      component.onSubmit();

      expect(post).toHaveBeenCalledTimes(1);
    });

    it('marks the batch step only once it is left incomplete', () => {
      const batch = () => component.stepper.steps[2];
      component.stepper.goToKey('batch');
      expect(batch()?.invalid).toBe(false);

      component.stepper.previous();

      expect(batch()?.invalid).toBe(true);
    });
  });

  // ---------------------------------------------------------------------------

  describe('checkPeriodOfValidity', () => {
    it('accepts a start before the end', () => {
      component.periodOfValidity = { startDate: '2026-01-01', endDate: '2026-12-31' };

      component.checkPeriodOfValidity();

      expect(component.periodOfValidityInvalid).toBe(false);
    });

    it('rejects an end that is not after the start', () => {
      component.periodOfValidity = { startDate: '2026-12-31', endDate: '2026-01-01' };

      component.checkPeriodOfValidity();

      expect(component.periodOfValidityInvalid).toBe(true);
    });

    it('rejects an identical start and end date', () => {
      // Unlike the georesource *add* modal this one compares with `>=` and gets
      // it right, matching the spatial-unit twin.
      component.periodOfValidity = { startDate: '2026-01-01', endDate: '2026-01-01' };

      component.checkPeriodOfValidity();

      expect(component.periodOfValidityInvalid).toBe(true);
    });

    it('accepts an open-ended period', () => {
      component.periodOfValidity = { startDate: '2026-01-01', endDate: '' };

      component.checkPeriodOfValidity();

      expect(component.periodOfValidityInvalid).toBe(false);
    });

    it('clears a previous verdict on re-check', () => {
      component.periodOfValidity = { startDate: '2026-12-31', endDate: '2026-01-01' };
      component.checkPeriodOfValidity();

      component.periodOfValidity = { startDate: '2026-01-01', endDate: '2026-12-31' };
      component.checkPeriodOfValidity();

      expect(component.periodOfValidityInvalid).toBe(false);
    });
  });

  // ---------------------------------------------------------------------------

  describe('onChangeConverter', () => {
    it('seeds schema and mime type from the converter and clears the data source', () => {
      component.datasourceType = FILE_DATASOURCE;

      component.converter = CONVERTER;

      expect(component.schema).toBe(CONVERTER.schemas[0]);
      expect(component.mimeType).toBe(CONVERTER.mimeTypes[0]);
      expect(component.datasourceType).toBeFalsy();
    });

    it('leaves schema empty for a converter that declares none', () => {
      component.converter = { ...CONVERTER, schemas: undefined };

      expect(component.schema).toBe('');
      expect(component.mimeType).toBe(CONVERTER.mimeTypes[0]);
    });
  });

  // ---------------------------------------------------------------------------

  /**
   * The mapping-config import was a stub until 2026-08-31: it put the raw JSON
   * converter object into the control, looked for a `datasourceType` key that
   * the file format does not have, and assigned the whole `propertyMapping`
   * object to the attribute-mapping list. Everything else — schema, source
   * format, both parameter blocks, the property names, the keep flags and the
   * bounding box — was never applied.
   */
  describe('applyMappingConfig', () => {
    const parsed = (overrides: Record<string, unknown> = {}) => ({
      converter: CSV_CONVERTER,
      schema: 'default',
      mimeType: 'text/csv',
      converterParameters: { delimiter: ';' },
      datasourceType: OGC_DATASOURCE,
      datasourceTypeParameters: { url: 'https://example.org/ogcapi' },
      dataSourceParameters: [
        { name: 'url', value: 'https://example.org/ogcapi' },
        { name: 'bbox', value: '10,20,30,40' },
      ],
      idProperty: 'gid',
      nameProperty: 'gen',
      validStartDate: '',
      validEndDate: '',
      keepAttributes: false,
      keepMissingValues: false,
      attributeMappings: [
        { sourceName: 'EWZ', destinationName: 'Einwohner', dataType: ATTRIBUTE_MAPPING_TYPES[0] },
      ],
      periodOfValidity: { startDate: '2020-01-01', endDate: '' },
      ...overrides,
    });

    const apply = (config: unknown) =>
      (component as unknown as { applyMappingConfig: (c: unknown) => void }).applyMappingConfig(
        config
      );

    it('takes the converter from the catalogue, with schema and source format', () => {
      apply(parsed());

      expect(component.converter).toBe(CSV_CONVERTER);
      expect(component.schema).toBe('default');
      expect(component.mimeType).toBe('text/csv');
      expect(component.datasourceType).toBe(OGC_DATASOURCE);
    });

    it('fills both parameter records', () => {
      apply(parsed());

      expect(component.importerForm.controls.converterParameters.getRawValue()).toEqual({
        delimiter: ';',
        comment: '',
      });
      expect(component.importerForm.controls.datasourceTypeParameters.getRawValue()).toEqual({
        url: 'https://example.org/ogcapi',
      });
    });

    it('fills the property names and the keep flags', () => {
      apply(parsed());

      expect(component.georesourceDataSourceIdProperty).toBe('gid');
      expect(component.georesourceDataSourceNameProperty).toBe('gen');
      expect(component.keepAttributes).toBe(false);
      expect(component.keepMissingValues).toBe(false);
    });

    it('takes the attribute mappings from the attributes array', () => {
      apply(parsed());

      expect(component.attributeMappings_adminView).toEqual([
        { sourceName: 'EWZ', destinationName: 'Einwohner', dataType: ATTRIBUTE_MAPPING_TYPES[0] },
      ]);
    });

    it('infers a literal bounding box from the four corners', () => {
      apply(parsed());

      expect(component.bboxType).toBe('literal');
      expect(component.importerForm.controls.bbox.getRawValue()).toEqual({
        minx: '10',
        miny: '20',
        maxx: '30',
        maxy: '40',
      });
    });

    it('reads a single value as a reference spatial unit id', () => {
      apply(
        parsed({
          dataSourceParameters: [{ name: 'bbox', value: 'su-42' }],
        })
      );

      expect(component.bboxType).toBe('ref');
      expect(component.bboxRefSpatialUnitId).toBe('su-42');
    });

    it('leaves the bounding box alone for a non-OGCAPI data source', () => {
      apply(
        parsed({
          datasourceType: HTTP_DATASOURCE,
          dataSourceParameters: [{ name: 'bbox', value: '10,20,30,40' }],
        })
      );

      expect(component.bboxType).toBe('');
    });

    it('applies the period of validity', () => {
      apply(parsed());

      expect(component.periodOfValidity.startDate).toBe('2020-01-01');
    });
  });

  // ---------------------------------------------------------------------------

  describe('attribute mappings', () => {
    beforeEach(() => {
      component.attributeMapping_attributeType = ATTRIBUTE_MAPPING_TYPES[0];
    });

    it('adds the drafted row and clears the draft', () => {
      component.attributeMapping_sourceAttributeName = 'gen';
      component.attributeMapping_destinationAttributeName = 'name';

      component.onAddOrUpdateAttributeMapping();

      expect(component.attributeMappings_adminView).toEqual([
        { sourceName: 'gen', destinationName: 'name', dataType: ATTRIBUTE_MAPPING_TYPES[0] },
      ]);
      expect(component.attributeMapping_sourceAttributeName).toBe('');
      expect(component.attributeMapping_destinationAttributeName).toBe('');
    });

    it('ignores an incomplete draft', () => {
      component.attributeMapping_sourceAttributeName = 'gen';

      component.onAddOrUpdateAttributeMapping();

      expect(component.attributeMappings_adminView).toEqual([]);
    });

    it('replaces a row with the same source name instead of appending', () => {
      component.attributeMapping_sourceAttributeName = 'gen';
      component.attributeMapping_destinationAttributeName = 'name';
      component.onAddOrUpdateAttributeMapping();

      component.attributeMapping_sourceAttributeName = 'gen';
      component.attributeMapping_destinationAttributeName = 'bezeichnung';
      component.attributeMapping_attributeType = ATTRIBUTE_MAPPING_TYPES[1];
      component.onAddOrUpdateAttributeMapping();

      expect(component.attributeMappings_adminView).toEqual([
        {
          sourceName: 'gen',
          destinationName: 'bezeichnung',
          dataType: ATTRIBUTE_MAPPING_TYPES[1],
        },
      ]);
    });

    it('loads an existing row back into the draft for editing', () => {
      component.onClickEditAttributeMapping({
        sourceName: 'gen',
        destinationName: 'name',
        dataType: ATTRIBUTE_MAPPING_TYPES[1],
      });

      expect(component.attributeMapping_sourceAttributeName).toBe('gen');
      expect(component.attributeMapping_destinationAttributeName).toBe('name');
      expect(component.attributeMapping_attributeType).toBe(ATTRIBUTE_MAPPING_TYPES[1]);
    });

    it('removes a row', () => {
      const first = {
        sourceName: 'gen',
        destinationName: 'name',
        dataType: ATTRIBUTE_MAPPING_TYPES[0],
      };
      const second = {
        sourceName: 'ags',
        destinationName: 'id',
        dataType: ATTRIBUTE_MAPPING_TYPES[0],
      };
      component.attributeMappings_adminView = [first, second];

      component.onClickDeleteAttributeMapping(first);

      expect(component.attributeMappings_adminView).toEqual([second]);
    });
  });

  // ---------------------------------------------------------------------------

  /**
   * The rendered tier — see the file header. Everything goes through the real
   * widgets: picking a converter, data source or spatial filter dispatches a
   * `change` on its `<select>`, filling a field dispatches an `input`.
   */
  describe('rendered batch step', () => {
    /** Step 3 is 'batch', the importer step; ngOnInit is synchronous here. */
    const renderBatchStep = (): void => {
      component.stepper.goTo(3);
      fixture.detectChanges();
    };

    const query = <T extends HTMLElement>(selector: string): T | null =>
      fixture.nativeElement.querySelector(selector);

    /** Parameter fields carry no `formcontrolname` attribute — the binding is
     * dynamic — but their placeholder is the parameter name. */
    const parameterField = (name: string): HTMLElement | null => query(`[placeholder="${name}"]`);

    /** `formGroupName` is static markup, so it survives into the DOM. */
    const bboxField = (corner: string): HTMLInputElement | null =>
      query(`[formgroupname="bbox"] [formcontrolname="${corner}"]`);

    const dispatchOn = (select: HTMLSelectElement, value: string): void => {
      select.value = value;
      select.dispatchEvent(new Event('change'));
      fixture.detectChanges();
    };

    /** For `[ngValue]` selects, whose option keys the accessor owns. */
    const chooseOption = (selector: string, label: string): void => {
      const select = query<HTMLSelectElement>(selector);
      if (!select) {
        throw new Error(`no <select> for "${selector}"`);
      }
      const option = Array.from(select.options).find((o) => o.textContent?.trim() === label);
      if (!option) {
        throw new Error(`no option "${label}" in "${selector}"`);
      }
      dispatchOn(select, option.value);
    };

    /** For plain `[value]` selects such as the spatial filter. */
    const chooseValue = (selector: string, value: string): void => {
      const select = query<HTMLSelectElement>(selector);
      if (!select) {
        throw new Error(`no <select> for "${selector}"`);
      }
      dispatchOn(select, value);
    };

    const typeInto = (element: HTMLElement | null, value: string): void => {
      if (!element) {
        throw new Error('field not rendered');
      }
      (element as HTMLInputElement).value = value;
      element.dispatchEvent(new Event('input'));
      fixture.detectChanges();
    };

    const chooseConverter = (label: string): void =>
      chooseOption('select[formcontrolname="converter"]', label);
    const chooseDatasourceType = (label: string): void =>
      chooseOption('select[formcontrolname="datasourceType"]', label);

    it('renders a field per converter parameter', () => {
      renderBatchStep();

      // Without `formGroupName="converterParameters"` around the loop this
      // throws `Cannot find control with name: delimiter`.
      expect(() => chooseConverter('CSV')).not.toThrow();
      expect(parameterField('delimiter')).not.toBeNull();
      expect(parameterField('comment')).not.toBeNull();
    });

    it('writes what is typed into a parameter field to its control', () => {
      renderBatchStep();
      chooseConverter('CSV');

      typeInto(parameterField('delimiter'), ';');

      expect(component.importerForm.controls.converterParameters.controls['delimiter'].value).toBe(
        ';'
      );
    });

    it('swaps the fields on a converter switch and keeps the shared value', () => {
      renderBatchStep();
      chooseConverter('CSV');
      typeInto(parameterField('delimiter'), ';');

      chooseConverter('CSV kompakt');

      expect(parameterField('delimiter')).not.toBeNull();
      expect(parameterField('comment')).toBeNull();
      expect(component.converterParameterValues).toEqual({ delimiter: ';' });
    });

    it('renders a field per data source parameter', () => {
      renderBatchStep();
      chooseConverter('CSV');

      expect(() => chooseDatasourceType('HTTP')).not.toThrow();
      expect(parameterField('url')).not.toBeNull();
    });

    it('never renders the synthetic bbox parameters as plain fields', () => {
      renderBatchStep();
      chooseConverter('CSV');

      chooseDatasourceType('OGCAPI_FEATURES');

      // They have no control in the record — the bbox block renders them.
      expect(parameterField('bbox')).toBeNull();
      expect(parameterField('bboxType')).toBeNull();
      expect(parameterField('url')).not.toBeNull();
    });

    it('renders the manual bounding box inside its form group', () => {
      renderBatchStep();
      chooseConverter('CSV');
      chooseDatasourceType('OGCAPI_FEATURES');

      // Without `formGroupName="bbox"` this throws
      // `Cannot find control with name: minx`.
      expect(() => chooseValue('select[formcontrolname="bboxType"]', 'literal')).not.toThrow();
      expect(bboxField('minx')).not.toBeNull();
      expect(bboxField('maxy')).not.toBeNull();

      typeInto(bboxField('minx'), '7');

      // A number input hands the accessor a number, not the declared string.
      expect(`${component.importerForm.controls.bbox.controls.minx.value}`).toBe('7');
    });

    it('offers the reference spatial units for the other filter mode', () => {
      renderBatchStep();
      chooseConverter('CSV');
      chooseDatasourceType('OGCAPI_FEATURES');

      chooseValue('select[formcontrolname="bboxType"]', 'ref');
      chooseValue('select[formcontrolname="bboxRefSpatialUnitId"]', 'su-1');

      expect(bboxField('minx')).toBeNull();
      expect(component.importerForm.controls.bboxRefSpatialUnitId.value).toBe('su-1');
    });

    it('hides the bounding box when switching to a FILE upload', () => {
      renderBatchStep();
      chooseConverter('CSV');
      chooseDatasourceType('OGCAPI_FEATURES');
      chooseValue('select[formcontrolname="bboxType"]', 'literal');
      typeInto(bboxField('minx'), '7');

      chooseDatasourceType('FILE');

      expect(bboxField('minx')).toBeNull();
      expect(query('input[type="file"]')).not.toBeNull();
      // Documented difference to the spatial-unit twin, whose
      // `applyDatasourceTypeChange` also clears bboxType, the reference id, the
      // bbox group and the picked file. Here the values survive the switch.
      // Harmless for the wire format (the body keys off `bboxType` *and* the
      // OGCAPI type), but switching back to OGCAPI restores the old corners.
      expect(`${component.importerForm.controls.bbox.controls.minx.value}`).toBe('7');
      expect(component.bboxType).toBe('literal');
    });
  });
});
