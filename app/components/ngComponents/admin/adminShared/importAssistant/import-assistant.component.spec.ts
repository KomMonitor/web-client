import { TestBed, ComponentFixture } from '@angular/core/testing';
import { TranslateModule } from '@ngx-translate/core';
import * as L from 'leaflet';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { KommonitorImporterHelperService } from 'services/adminSpatialUnit/kommonitor-importer-helper.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { ResourceImportService } from 'services/resource-import-service/resource-import.service';
import type {
  AnalysisResponse,
  AssistantTarget,
  PreviewResponse,
} from 'services/import-analysis/import-analysis.model';
import { ImportAssistantComponent } from './import-assistant.component';
import { ImportAnalysisService } from 'services/import-analysis/import-analysis.service';

const csv = {
  name: 'CSV',
  type: 'csv',
  mimeTypes: ['text/csv'],
  encodings: ['UTF-8'],
  parameters: [],
};
const shape = {
  name: 'Shapefile',
  type: 'shape',
  mimeTypes: ['application/zip'],
  encodings: ['UTF-8'],
  parameters: [{ name: 'CRS', mandatory: true }],
};
const excel = {
  name: 'Excel',
  type: 'excel',
  mimeTypes: ['application/excel-spreadsheet'],
  encodings: ['UTF-8'],
  parameters: [],
};
const geojson = {
  name: 'GeoJSON',
  type: 'geojson',
  mimeTypes: ['application/geo+json'],
  encodings: ['UTF-8'],
  parameters: [],
};
const wfs = {
  name: 'WFS_v1',
  type: 'wfs',
  mimeTypes: ['application/xml'],
  encodings: ['UTF-8'],
  schemas: ['http://schemas.opengis.net/wfs/1.1.0/wfs.xsd'],
  parameters: [{ name: 'CRS', mandatory: true }],
};
const analysis: AnalysisResponse = {
  analysisId: 'analysis-1',
  expiresAt: '2099-01-01T00:00:00Z',
  source: {
    filename: 'werte.csv',
    dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'owner-scoped-snapshot' }] },
  },
  mimeType: 'text/csv',
  encoding: 'UTF-8',
  separator: ';',
  selectedStructure: 'Daten',
  structures: [
    {
      name: 'Daten',
      rowCount: 2,
      columns: [
        { name: 'ID', type: 'string', examples: ['001'], nullable: false },
        { name: 'NAME', type: 'string', examples: ['Nord'], nullable: false },
        { name: 'VALUE', type: 'number', examples: [3.4], nullable: false },
        { name: 'TIME', type: 'string', examples: ['2026-01-01'], nullable: false },
      ],
    },
  ],
  sampleRows: [],
  suggestions: [
    {
      role: 'KEY',
      column: 'ID',
      reason: 'Schlüsselname und eindeutige Werte',
      confidence: 'NAME_AND_CONTENT',
    },
    { role: 'NAME', column: 'NAME', reason: 'Attributname', confidence: 'NAME' },
    { role: 'VALUE', column: 'VALUE', reason: 'Numerischer Inhalt', confidence: 'CONTENT' },
    { role: 'TIME', column: 'TIME', reason: 'ISO-Datumswerte', confidence: 'CONTENT' },
  ],
  findings: [],
  crsReason: '',
  geometryTypes: [],
  truncated: false,
};
const preview: PreviewResponse = {
  source: {
    dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'preview-staging' }] },
  },
  analysisId: 'analysis-1',
  configurationFingerprint: 'from-server',
  rows: [
    {
      sourcePosition: { structure: 'Daten', row: 2 },
      converted: { ID: '001', NAME: 'Nord', VALUE: 3.4, missing: null },
    },
  ],
  featureCollection: { type: 'FeatureCollection', features: [] },
  outputCrs: 'EPSG:4326',
  findings: [],
  truncated: false,
  checkedRows: 2,
};

describe('ImportAssistantComponent integrated API and confirmation flow', () => {
  let fixture: ComponentFixture<ImportAssistantComponent>;
  let component: ImportAssistantComponent;
  let http: HttpTestingController;
  let metadata: string;
  let execute: jest.Mock;
  let target: AssistantTarget;
  beforeEach(async () => {
    metadata = 'Ziel A';
    execute = jest.fn().mockResolvedValue({ errors: [], importedFeatures: ['001'] });
    target = {
      resourceType: 'georesource',
      operation: 'create',
      analysisTarget: () => ({
        resourceType: 'GEORESOURCE',
        resourceId: null,
        spatialUnitId: null,
      }),
      label: 'Georessource Nord anlegen',
      snapshot: () => ({ name: metadata }),
      validate: () => [],
      execute,
    };
    await TestBed.configureTestingModule({
      imports: [ImportAssistantComponent, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: EnvConfigService, useValue: { targetUrlToImporterService: '/importer/' } },
        {
          provide: KommonitorImporterHelperService,
          useValue: {
            availableConverters: [csv, shape, excel, wfs, geojson],
            availableDatasourceTypes: [],
            filterConverters: () => () => true,
            getAttributeMappingTypes: () => [{ apiName: 'string', displayName: 'Text' }],
          },
        },
        {
          provide: ResourceImportService,
          useValue: { downloadJson: jest.fn(), readJsonFile: jest.fn() },
        },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ImportAssistantComponent);
    fixture.componentRef.setInput('target', target);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });
  it('shows visible provenance for automatically mapped columns', async () => {
    await analyseSource();
    component.step = 2;
    fixture.detectChanges();
    await fixture.whenStable();
    const field = fixture.nativeElement.querySelector('[data-autofill-field="keyColumn"]');
    expect(field?.classList.contains('import-autofill')).toBe(true);
    expect(field?.parentElement.textContent).toContain('Automatisch erkannt');
    const summary = fixture.nativeElement.querySelector('.mapping-autofill-summary');
    expect(summary?.textContent.trim()).toBe('2 Felder automatisch erkannt. Bitte kurz prüfen.');
    field.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(summary?.textContent.trim()).toBe('1 Feld automatisch erkannt. Bitte kurz prüfen.');
    const nameField = fixture.nativeElement.querySelector('[data-autofill-field="nameColumn"]');
    nameField.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(summary?.textContent.trim()).toBe('');
  });
  it('highlights all automatically mapped indicator fields when the mapping first opens', async () => {
    fixture.componentRef.setInput('target', { ...target, resourceType: 'indicator' });
    fixture.componentRef.setInput('workspaceMode', true);
    fixture.detectChanges();

    component.acceptFiles([new File(['ID;VALUE;TIME\n001;3.4;2026-01-01'], 'werte.csv')]);
    await component.analyse();
    http.expectOne('/importer/analysis').flush(structuredClone(analysis));
    component.go(2);
    fixture.detectChanges();

    expect(component.step).toBe(2);
    expect([component.keyColumn, component.valueColumn, component.timeColumn]).toEqual([
      'ID',
      'VALUE',
      'TIME',
    ]);
    const mapping = fixture.nativeElement.querySelector('.mapping-autofill-fields') as HTMLElement;
    const fields = ['keyColumn', 'valueColumn', 'timeColumn'].map(
      (field) => mapping.querySelector(`[data-autofill-field="${field}"]`) as HTMLSelectElement
    );
    expect(fields.map((field) => field.classList.contains('import-autofill-recognized'))).toEqual([
      true,
      true,
      true,
    ]);
    for (const field of fields) {
      expect(field.style.backgroundColor).toBeTruthy();
      expect(field.parentElement?.querySelector('.import-autofill-label')?.textContent).toBe(
        'Automatisch erkannt'
      );
    }
    await fixture.whenStable();
    expect(fields.map((field) => field.value)).toEqual(['ID', 'VALUE', 'TIME']);
  });
  it('removes provenance on an equal manual change and restores it only when suggestions are reapplied', async () => {
    await analyseSource();
    component.step = 2;
    fixture.detectChanges();
    await fixture.whenStable();
    const field = fixture.nativeElement.querySelector(
      '[data-autofill-field="keyColumn"]'
    ) as HTMLSelectElement;
    field.dispatchEvent(new Event('change', { bubbles: true }));
    fixture.detectChanges();
    expect(component.keyColumn).toBe('ID');
    expect(field.classList.contains('import-autofill')).toBe(false);
    expect(field.parentElement?.querySelector('.import-autofill-hint')).toBeNull();
    component.applySuggestions(false);
    fixture.detectChanges();
    expect(field.classList.contains('import-autofill')).toBe(false);
    component.applySuggestions(true);
    fixture.detectChanges();
    expect(field.classList.contains('import-autofill')).toBe(true);
  });
  it('keeps automatic and manually cleared provenance across the actual draft adapter round trip', async () => {
    await analyseSource();
    let draft: any;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => draft;
    component.toggleExpert();
    expect(component.autofill.label('keyColumn', draft.idProperty)).toBe('Automatisch erkannt');
    // The shared expert directive records an input event even if its value stays equal.
    component.autofill.touch('keyColumn');
    component.toggleExpert();
    expect(component.keyColumn).toBe('ID');
    expect(component.autofill.label('keyColumn', component.keyColumn)).toBe('');
    expect(component.autofill.label('nameColumn', component.nameColumn)).toBe(
      'Automatisch erkannt'
    );
  });
  it('does not relabel a manually chosen interpretation when analysis echoes it', async () => {
    await analyseSource();
    component.autofill.touch('encoding');
    const pending = component.analyse();
    http.expectOne((request) => request.method === 'DELETE').flush(null);
    await pending;
    http.expectOne('/importer/analysis').flush(structuredClone(analysis));
    expect(component.encoding).toBe('UTF-8');
    expect(component.autofill.label('encoding', component.encoding)).toBe('');
    expect(component.autofill.label('separator', component.separator)).toBe('Automatisch erkannt');
  });
  it('marks a newly analysed sheet after a source replacement while preserving retained manual interpretation', async () => {
    await analyseSource();
    const sheet = fixture.nativeElement.querySelector(
      '[data-autofill-field="sheet"]'
    ) as HTMLSelectElement;
    sheet.dispatchEvent(new Event('change', { bubbles: true }));
    component.autofill.touch('encoding');
    component.autofill.touch('separator');
    component.crs = 'EPSG:4326';
    component.autofill.touch('crs');
    fixture.detectChanges();
    expect(component.autofill.isManual('sheet')).toBe(true);
    const next = structuredClone(analysis);
    next.selectedStructure = 'Neue Daten';
    next.structures[0].name = 'Neue Daten';
    next.crs = 'EPSG:4326';
    const pending = analyseSource(next, 'neu.csv');
    http.expectOne((request) => request.method === 'DELETE').flush(null);
    await pending;
    fixture.detectChanges();
    await fixture.whenStable();
    expect(component.sheet).toBe('Neue Daten');
    expect(component.autofill.isManual('sheet')).toBe(false);
    const newSheet = fixture.nativeElement.querySelector(
      '[data-autofill-field="sheet"]'
    ) as HTMLSelectElement;
    expect(newSheet.classList.contains('import-autofill')).toBe(true);
    expect(newSheet.parentElement?.textContent).toContain('Automatisch erkannt');
    for (const field of ['encoding', 'separator', 'crs'] as const) {
      expect(component.autofill.isManual(field)).toBe(true);
      expect(component.autofill.label(field, component[field])).toBe('');
    }
  });
  it('clears source provenance and does not treat an arbitrary imported draft as analysis', async () => {
    await analyseSource();
    const draft = (component as any).exportDraft();
    component.sourceChanged();
    http.expectOne((request) => request.method === 'DELETE').flush(null);
    (component as any).importDraft(draft);
    expect(component.autofill.label('keyColumn', component.keyColumn)).toBe('');
    expect(component.autofill.label('encoding', component.encoding)).toBe('');
  });
  it('keeps date-format provenance explicit and removes it on manual parameter editing', async () => {
    target.resourceType = 'indicator';
    const dated = structuredClone(analysis);
    Object.assign(dated.structures[0].columns.find((column) => column.name === 'TIME')!, {
      dateFormat: 'yyyy-MM-dd',
    });
    await analyseSource(dated);
    expect(
      component.autofill.label(
        'parameter.Datumsformat',
        component.converterParameters['Datumsformat']
      )
    ).toBe('Automatisch erkannt');
    component.converterParameterChanged('Datumsformat');
    component.applySuggestions(true);
    expect(component.converterParameters['Datumsformat']).toBe('yyyy-MM-dd');
    expect(
      component.autofill.label(
        'parameter.Datumsformat',
        component.converterParameters['Datumsformat']
      )
    ).toBe('');
  });
  it('fills the date converter parameter from structured detection and preserves a manual edit', async () => {
    target.resourceType = 'indicator';
    const dated = structuredClone(analysis);
    Object.assign(dated.structures[0].columns.find((column) => column.name === 'TIME')!, {
      dateFormat: 'yyyy-MM-dd',
    });
    await analyseSource(dated);
    expect(component.converterParameters['Datumsformat']).toBe('yyyy-MM-dd');
    component.converterParameters['Datumsformat'] = 'd.M.yyyy';
    component.applySuggestions(true);
    expect(component.converterParameters['Datumsformat']).toBe('d.M.yyyy');
  });
  it('clears automatic dates for incompatible mapped columns and retains explicit user choices', () => {
    target.resourceType = 'indicator';
    component.state.analysis = structuredClone(analysis);
    Object.assign(
      component.state.analysis.structures[0].columns.find((column) => column.name === 'TIME')!,
      { dateFormat: 'yyyy-MM-dd' }
    );
    Object.assign(
      component.state.analysis.structures[0].columns.find((column) => column.name === 'NAME')!,
      { dateFormat: 'd.M.yyyy' }
    );
    component.timeColumn = 'TIME';
    component.dateMappingChanged();
    expect(component.converterParameters['Datumsformat']).toBe('yyyy-MM-dd');
    component.additionalTimeseries = [
      { indicatorValueProperty: 'VALUE', timestampProperty: 'NAME' },
    ];
    component.dateMappingChanged();
    expect(component.converterParameters['Datumsformat']).toBeUndefined();
    component.additionalTimeseries = [];
    component.dateMappingChanged();
    component.converterParameterChanged('Datumsformat');
    component.timeColumn = 'NAME';
    component.dateMappingChanged();
    expect(component.converterParameters['Datumsformat']).toBe('yyyy-MM-dd');
  });
  it('detects the new date format after a manual CSV format and automatic Excel profile change', async () => {
    target.resourceType = 'indicator';
    const csvAnalysis = structuredClone(analysis);
    Object.assign(csvAnalysis.structures[0].columns.find((column) => column.name === 'TIME')!, {
      dateFormat: 'yyyy-MM-dd',
    });
    await analyseSource(csvAnalysis);
    component.converterParameters['Datumsformat'] = 'dd.MM.yyyy';
    component.converterParameterChanged('Datumsformat');
    const excelAnalysis = structuredClone(csvAnalysis);
    excelAnalysis.mimeType = 'application/excel-spreadsheet';
    Object.assign(excelAnalysis.structures[0].columns.find((column) => column.name === 'TIME')!, {
      dateFormat: 'd.M.yyyy',
    });
    const replacing = analyseSource(excelAnalysis, 'werte.xlsx');
    http.expectOne((request) => request.method === 'DELETE').flush(null);
    await replacing;
    expect(component.converter?.name).toBe('Excel');
    expect(component.converterParameters['Datumsformat']).toBe('d.M.yyyy');
  });
  it.each(['expert', 'mapping'] as const)(
    'protects an explicit %s date format equal to the earlier automatic value',
    async (origin) => {
      target.resourceType = 'indicator';
      const dated = structuredClone(analysis);
      Object.assign(dated.structures[0].columns.find((column) => column.name === 'TIME')!, {
        dateFormat: 'yyyy-MM-dd',
      });
      await analyseSource(dated);
      if (origin === 'expert') {
        let draft: any;
        target.writeExpert = (value) => {
          draft = value;
        };
        target.readExpert = () => draft;
        component.toggleExpert();
        component.toggleExpert();
      } else {
        const helper = TestBed.inject(KommonitorImporterHelperService);
        helper.availableDatasourceTypes = [{ type: 'FILE', parameters: [] }];
        (TestBed.inject(ResourceImportService).readJsonFile as jest.Mock).mockResolvedValue({
          converter: {
            name: 'CSV',
            mimeType: 'text/csv',
            parameters: [{ name: 'Datumsformat', value: 'yyyy-MM-dd' }],
          },
          dataSource: { type: 'FILE', parameters: [] },
          propertyMapping: {
            spatialReferenceKeyProperty: 'ID',
            timeseriesMappings: [{ indicatorValueProperty: 'VALUE', timestampProperty: 'TIME' }],
          },
        });
        await component.loadMapping({
          target: { files: [new File(['{}'], 'mapping.json')] },
        } as unknown as Event);
        component.state.analysis = dated;
      }
      Object.assign(dated.structures[0].columns.find((column) => column.name === 'TIME')!, {
        dateFormat: 'd.M.yyyy',
      });
      component.state.analysis = dated;
      component.dateMappingChanged();
      expect(component.converterParameters['Datumsformat']).toBe('yyyy-MM-dd');
    }
  );
  it('hides the converter choice for an unambiguous format', async () => {
    await analyseSource();
    fixture.detectChanges();
    const labels = [...fixture.nativeElement.querySelectorAll('label')] as HTMLElement[];
    expect(
      labels
        .filter((label) => label.textContent?.includes('Fachlicher Konverter'))
        .every((label) => label.hidden)
    ).toBe(true);
  });
  afterEach(() => {
    fixture.destroy();
    http.match((request) => request.method === 'DELETE').forEach((request) => request.flush(null));
    http.verify({ ignoreCancelled: true });
  });
  async function analyseSource(result = analysis, filename = 'werte.csv') {
    component.selectFile({
      target: { files: [new File(['ID;NAME\n001;Nord'], filename)] },
    } as unknown as Event);
    await component.analyse();
    expect(component.error).toBe('');
    http.expectOne('/importer/analysis').flush(structuredClone(result));
    fixture.detectChanges();
  }
  it('uses the explicit parent presentation for create and update without reading snapshot shapes', () => {
    for (const snapshot of [{ ownerId: 'raw-id' }, { body: { ownerId: 'raw-id' } }]) {
      target.snapshot = () => snapshot;
      target.reviewDetails = () => [{ label: 'Eigentümer', value: 'Stadtplanung' }];
      expect(component.targetReview).toEqual([{ label: 'Eigentümer', value: 'Stadtplanung' }]);
    }
    delete target.reviewDetails;
    expect(JSON.stringify(component.targetReview)).not.toContain('raw-id');
  });
  function createPreview(result = preview) {
    component.preview();
    const request = http.expectOne('/importer/analysis/analysis-1/preview');
    request.flush(structuredClone(result));
    fixture.detectChanges();
    return request.request.body;
  }
  async function aggregationSetup() {
    target.resourceType = 'indicator';
    target.operation = 'update';
    target.analysisTarget = () => ({
      resourceType: 'INDICATOR',
      resourceId: 'same-indicator',
      spatialUnitId: 'base',
    });
    const body = (id: string) => ({
      applicableSpatialUnit: `${id} readable name`,
      indicatorValues: [],
      ownerId: metadata,
      permissions: ['existing-role'],
      isPublic: false,
    });
    component.aggregationChoices = ['district', 'city'].map((id) => ({
      id,
      name: id,
      createTarget: () => ({
        ...target,
        snapshot: () => body(id),
        prepareBatchTarget: () => ({ resourceId: 'same-indicator', putBody: body(id) }),
      }),
    }));
    fixture.componentRef.setInput('route', 'aggregation');
    const source = structuredClone(analysis);
    source.structures[0].columns.push(
      ...['districtKey', 'cityKey'].map((name) => ({
        name,
        type: 'string',
        examples: ['001'],
        nullable: false,
      }))
    );
    await analyseSource(source);
    component.aggregationRows = [
      { targetId: 'district', key: 'districtKey', function: 'SUM' },
      { targetId: 'city', key: 'cityKey', function: 'MEDIAN' },
    ];
    fixture.detectChanges();
  }
  function aggregatePreview() {
    return {
      ...structuredClone(preview),
      aggregations: component.aggregationRows.map((row) => ({
        target: {
          resourceType: 'INDICATOR' as const,
          resourceId: 'same-indicator',
          spatialUnitId: row.targetId,
        },
        aggregateFunction: row.function as 'SUM',
        spatialReferenceKeyProperty: row.key,
        rows: [
          {
            sourcePositions: [
              { structure: 'Daten', row: 2 },
              { structure: 'Daten', row: 3 },
            ],
            converted: {
              spatialReferenceKey: '001',
              timeSeriesValueList: [
                { timestamp: '2024-12-31', value: 3 },
                { timestamp: '2025-12-31', value: null },
              ],
            },
          },
        ],
        findings: [
          {
            severity: 'NOTE' as const,
            category: 'AGGREGATION',
            code: 'AGGREGATION_CALCULATED',
            message: 'Berechnet, nicht gespeichert',
            method: 'Calculator',
            scope: 'begrenzte Quelle',
          },
        ],
        checkedRows: 2,
        totalRows: 3,
        truncated: true,
      })),
    };
  }
  const aggregateResult = {
    errors: [],
    importedFeatures: ['001'],
    importedAggregations: [
      { spatialUnit: 'district readable name', importedFeatures: ['001'] },
      { spatialUnit: 'city readable name', importedFeatures: ['001'] },
    ],
  };
  it('renders actual aggregate values as localized dated rows with their key and provenance', async () => {
    await aggregationSetup();
    const result = aggregatePreview();
    result.aggregations[0].rows[0].converted.timeSeriesValueList[0].value = 4321.5;
    createPreview(result);
    const table = fixture.nativeElement.querySelector(
      '[aria-label="Aggregationswerte district"]'
    ) as HTMLElement;
    expect(table.textContent).toContain('4.321,5');
    expect(table.textContent).toContain('2024-12-31');
    expect(table.textContent).toContain('001');
    expect(table.textContent).toContain('Daten');
    expect(table.textContent).not.toContain('"value"');
  });
  it.each(['COUNT', 'MEAN', 'MAX', 'MIN', 'SUM', 'MEDIAN'] as const)(
    'transports explicit %s definitions unchanged through preview, dry run and commit',
    async function (fn) {
      await aggregationSetup();
      component.aggregationRows[0].function = fn;
      fixture.detectChanges();
      const request = createPreview(aggregatePreview());
      expect(request.aggregations).toHaveLength(2);
      expect(request.aggregations[0].aggregateFunction).toBe(fn);
      expect(request.aggregations[0].indicatorPutBody.permissions).toEqual(['existing-role']);
      expect(fixture.nativeElement.textContent).toContain('abgeschnitten');
      expect(fixture.nativeElement.textContent).toContain('2025-12-31');
      expect(fixture.nativeElement.textContent).toContain('001');
      execute.mockResolvedValue(aggregateResult);
      await component.dryRun();
      component.state.confirmed = true;
      expect(component.canImport).toBe(true);
      await component.import();
      expect(execute).toHaveBeenCalledTimes(2);
      for (const [definitions] of execute.mock.calls) {
        expect(definitions.aggregations).toEqual(request.aggregations);
        expect(definitions.dataSource).toEqual(preview.source!.dataSource);
      }
      expect(component.state.outcome).toBe('success');
    }
  );
  it.each([
    'duplicate-target',
    'duplicate-key',
    'missing-function',
    'base-target',
    'missing-target',
  ] as const)('rejects invalid aggregation %s before preview', async (mode) => {
    await aggregationSetup();
    if (mode === 'duplicate-target') component.aggregationRows[1].targetId = 'district';
    if (mode === 'duplicate-key') component.aggregationRows[1].key = 'districtKey';
    if (mode === 'missing-function') component.aggregationRows[0].function = '';
    if (mode === 'base-target') component.aggregationRows[0].targetId = 'base';
    if (mode === 'missing-target')
      component.aggregationChoices = component.aggregationChoices.slice(1);
    component.preview();
    http.expectNone('/importer/analysis/analysis-1/preview');
    expect(component.error).not.toBe('');
    expect(execute).not.toHaveBeenCalled();
  });
  it('revokes aggregated checks after current target metadata, function or target availability changes', async () => {
    await aggregationSetup();
    createPreview(aggregatePreview());
    execute.mockResolvedValue(aggregateResult);
    await component.dryRun();
    component.state.confirmed = true;
    metadata = 'changed owner';
    expect(component.canImport).toBe(false);
    fixture.detectChanges();
    expect(component.state.preview).toBeUndefined();
    createPreview(aggregatePreview());
    component.aggregationRows[0].function = 'COUNT';
    expect(component.canImport).toBe(false);
    await component.dryRun();
    expect(execute).toHaveBeenCalledTimes(1);
    component.aggregationChoices = component.aggregationChoices.slice(1);
    fixture.detectChanges();
    expect(component.state.preview).toBeUndefined();
  });
  it('blocks missing aggregation responses and target error findings', async () => {
    await aggregationSetup();
    const missing = aggregatePreview();
    missing.aggregations.pop();
    createPreview(missing);
    await component.dryRun();
    expect(execute).not.toHaveBeenCalled();
    const denied = aggregatePreview();
    denied.aggregations[0].findings[0].severity = 'ERROR' as any;
    createPreview(denied);
    await component.dryRun();
    expect(execute).not.toHaveBeenCalled();
    expect(component.canImport).toBe(false);
  });
  it('rejects a readable target name instead of the real spatial unit ID in an aggregation preview', async () => {
    await aggregationSetup();
    const wrongIdentity = aggregatePreview();
    wrongIdentity.aggregations[0].target.spatialUnitId = 'district readable name';
    createPreview(wrongIdentity);
    await component.dryRun();
    expect(component.aggregationPreviewProblem).toContain('unvollständig');
    expect(execute).not.toHaveBeenCalled();
  });
  it.each(['partial', 'missing', 'unknown'] as const)(
    'preserves actual aggregation %s outcomes without retry',
    async (mode) => {
      await aggregationSetup();
      createPreview(aggregatePreview());
      execute.mockResolvedValueOnce(aggregateResult);
      await component.dryRun();
      if (mode === 'unknown') execute.mockRejectedValueOnce(new Error('lost response'));
      else
        execute.mockResolvedValueOnce({
          ...aggregateResult,
          importedAggregations: [aggregateResult.importedAggregations[0]],
          errors: mode === 'partial' ? ['monitor aggregation failed city'] : [],
        });
      component.state.confirmed = true;
      await component.import();
      expect(component.state.outcome).toBe(mode === 'unknown' ? 'unknown' : 'partial');
      expect(component.state.dryRun?.importedAggregations).toHaveLength(2);
      await component.import();
      expect(execute).toHaveBeenCalledTimes(2);
    }
  );
  it.each(['UTF-8', 'windows-1252', 'ISO-8859-1'])(
    'preserves explicit %s interpretation through analysis, expert draft, preview and both executions',
    async (encoding) => {
      const analyse = jest.spyOn(TestBed.inject(ImportAnalysisService), 'analyse');
      component.encoding = encoding;
      component.selectFile({
        target: { files: [new File(['source'], 'grenzen.zip')] },
      } as unknown as Event);
      await component.analyse();
      const request = http.expectOne('/importer/analysis');
      request.flush({ ...analysis, mimeType: 'application/zip', encoding, crs: 'EPSG:25832' });
      let draft: any;
      target.writeExpert = (value) => {
        draft = value;
      };
      // Existing expert forms do not have an encoding field. An omitted value must retain the checked selection.
      target.readExpert = () => ({ ...draft, encoding: undefined });
      component.toggleExpert();
      component.toggleExpert();
      component.crsConfirmed = true;
      const previewConverter = createPreview().converter;
      await component.dryRun();
      component.state.confirmed = true;
      await component.import();
      expect(
        execute.mock.calls.map(([definitions, dryRun]) => [
          definitions.converter.encoding,
          definitions.converter.encodingMethod,
          dryRun,
        ])
      ).toEqual([
        [encoding, 'manual', true],
        [encoding, 'manual', false],
      ]);
      expect(analyse.mock.calls[0][0]).toMatchObject({
        encoding,
        converter: { encoding, encodingMethod: 'manual' },
      });
      expect(previewConverter).toMatchObject({ encoding, encodingMethod: 'manual' });
    }
  );
  it.each([
    [csv, 'werte.csv'],
    [shape, 'grenzen.zip'],
    [geojson, 'grenzen.geojson'],
  ])(
    'freezes the automatically detected charset for %s preview and both executions',
    async (converter, filename) => {
      const analyse = jest.spyOn(TestBed.inject(ImportAnalysisService), 'analyse');
      await analyseSource(
        {
          ...analysis,
          mimeType: converter.mimeTypes[0],
          crs: 'EPSG:25832',
          encoding: 'windows-1252',
        },
        filename
      );
      component.crsConfirmed = true;
      const previewConverter = createPreview().converter;
      await component.dryRun();
      component.state.confirmed = true;
      await component.import();
      expect(execute.mock.calls.map(([definitions]) => definitions.converter)).toEqual([
        expect.objectContaining({ encoding: 'windows-1252', encodingMethod: 'manual' }),
        expect.objectContaining({ encoding: 'windows-1252', encodingMethod: 'manual' }),
      ]);
      expect(analyse.mock.calls[0][0]).toMatchObject({ converter: { encodingMethod: 'auto' } });
      expect(analyse.mock.calls[0][0].encoding).toBeUndefined();
      expect(previewConverter).toMatchObject({
        encoding: 'windows-1252',
        encodingMethod: 'manual',
      });
    }
  );
  it('invalidates a changed expert charset and uses it for the new analysis and executions', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    let draft: any;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => ({ ...draft, encoding: 'ISO-8859-1' });
    component.toggleExpert();
    component.toggleExpert();
    expect(component.state.analysis).toBeUndefined();
    expect(component.canImport).toBe(false);
    http.expectOne('/importer/analysis/analysis-1').flush(null);
    const analyse = jest.spyOn(TestBed.inject(ImportAnalysisService), 'analyse');
    await component.analyse();
    http.expectOne('/importer/analysis').flush({ ...analysis, encoding: 'ISO-8859-1' });
    createPreview();
    await component.dryRun();
    component.state.confirmed = true;
    await component.import();
    expect(
      execute.mock.calls
        .slice(1)
        .map(([definitions, dryRun]) => [
          definitions.converter.encoding,
          definitions.converter.encodingMethod,
          dryRun,
        ])
    ).toEqual([
      ['ISO-8859-1', 'manual', true],
      ['ISO-8859-1', 'manual', false],
    ]);
    expect(analyse.mock.calls[0][0]).toMatchObject({
      encoding: 'ISO-8859-1',
      converter: { encoding: 'ISO-8859-1', encodingMethod: 'manual' },
    });
  });
  it.each(['success', 'partial', 'failed'])(
    'defers snapshot deletion until a destroyed final import has a known %s result',
    async (outcome) => {
      await analyseSource();
      createPreview();
      await component.dryRun();
      component.state.confirmed = true;
      let resolve!: (result: any) => void;
      execute.mockImplementationOnce(
        () =>
          new Promise((done) => {
            resolve = done;
          })
      );
      const pending = component.import();
      fixture.destroy();
      http.expectNone((request) => request.method === 'DELETE');
      const cdr = jest.spyOn((component as any).cdr, 'markForCheck');
      const completed = jest.spyOn(component.completed, 'emit');
      resolve({
        errors: outcome === 'success' ? [] : ['failure'],
        importedFeatures: outcome === 'failed' ? [] : ['001'],
      });
      await pending;
      http.expectOne('/importer/analysis/analysis-1').flush(null);
      expect(component.state.outcome).toBe(outcome);
      expect(cdr).not.toHaveBeenCalled();
      expect(completed).not.toHaveBeenCalled();
    }
  );
  it('retains the snapshot on an unknown final outcome even after destruction', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    component.state.confirmed = true;
    let reject!: (error: unknown) => void;
    execute.mockImplementationOnce(
      () =>
        new Promise((_done, fail) => {
          reject = fail;
        })
    );
    const pending = component.import();
    fixture.destroy();
    http.expectNone((request) => request.method === 'DELETE');
    const cdr = jest.spyOn((component as any).cdr, 'markForCheck');
    reject({ status: 0 });
    await pending;
    expect(component.state.outcome).toBe('unknown');
    http.expectNone((request) => request.method === 'DELETE');
    expect(cdr).not.toHaveBeenCalled();
  });
  it('defers source cleanup requested through another lifecycle path while final execution is pending', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    component.state.confirmed = true;
    let resolve!: (result: any) => void;
    execute.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    const pending = component.import();
    component.sourceChanged();
    fixture.destroy();
    http.expectNone((request) => request.method === 'DELETE');
    resolve({ errors: [] });
    await pending;
    http.expectOne('/importer/analysis/analysis-1').flush(null);
  });
  it('does not delete an uncertain snapshot when the dialog is closed after a transport failure', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    component.state.confirmed = true;
    execute.mockRejectedValueOnce({ status: 0 });
    await component.import();
    expect(component.error).toContain('Importausgang ist unbekannt');
    fixture.destroy();
    http.expectNone((request) => request.method === 'DELETE');
  });
  it('renders the three steps and retains the expert fallback', () => {
    let draft: AssistantDraft;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => draft;
    const text = fixture.nativeElement.textContent;
    expect(text).toContain('Analysieren');
    expect(text).toContain('Zuordnen');
    expect(text).toContain('Prüfen');
    component.toggleExpert();
    expect(component.expert).toBe(true);
    component.toggleExpert();
    expect(component.expert).toBe(false);
  });
  it('hides unavailable expert routes while retaining a disabled button for temporary busy state', () => {
    const expertButton = () =>
      [...fixture.nativeElement.querySelectorAll('button')].find((button: any) =>
        button.textContent.includes('Expertenmodus')
      ) as HTMLButtonElement | undefined;
    expect(expertButton()).toBeUndefined();
    component.toggleExpert();
    expect(component.expert).toBe(false);
    let draft: AssistantDraft;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => draft;
    for (const route of ['batch', 'aggregation'] as const) {
      fixture.componentRef.setInput('route', route);
      fixture.detectChanges();
      expect(component.expertAvailable).toBe(false);
      expect(expertButton()).toBeUndefined();
      component.toggleExpert();
      expect(component.expert).toBe(false);
    }
    delete target.readExpert;
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
    expect(expertButton()).toBeUndefined();
  });
  it('keeps an available expert button disabled during a pending analysis', async () => {
    let draft: AssistantDraft;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => draft;
    fixture.componentRef.setInput('target', { ...target });
    fixture.detectChanges();
    component.selectFile({
      target: { files: [new File(['id;name'], 'pending.csv')] },
    } as unknown as Event);
    await component.analyse();
    fixture.detectChanges();
    const button = fixture.nativeElement.querySelector(
      '.assistant-toolbar button'
    ) as HTMLButtonElement;
    expect(component.expertAvailable).toBe(true);
    expect(component.state.busy).toBe(true);
    expect(button.disabled).toBe(true);
    http.expectOne('/importer/analysis').flush(structuredClone(analysis));
    fixture.detectChanges();
    expect(button.disabled).toBe(false);
  });
  it('automatically analyses an accepted file and preserves it after an invalid drop', async () => {
    component.selectFile({
      target: { files: [new File(['ID;NAME'], 'quelle.csv')] },
    } as unknown as Event);
    await Promise.resolve();
    http.expectOne('/importer/analysis').flush(structuredClone(analysis));
    const accepted = component.file;
    (component as any).dropFile({
      preventDefault: jest.fn(),
      dataTransfer: { files: [new File(['x'], 'bad.exe')] },
    });
    expect(component.file).toBe(accepted);
    expect(component.state.analysis?.analysisId).toBe('analysis-1');
    expect(component.error).toContain('Dateiformat');
  });
  it('requires an explicit converter when compatible profiles are ambiguous', async () => {
    TestBed.inject(KommonitorImporterHelperService).availableConverters.push({
      ...csv,
      name: 'CSV zweites Profil',
    });
    component.selectFile({
      target: { files: [new File(['ID;NAME'], 'quelle.csv')] },
    } as unknown as Event);
    await Promise.resolve();
    await component.analyse();
    http.expectNone('/importer/analysis');
    expect(component.converter).toBeUndefined();
    expect(component.error).toContain('Konverter');
  });
  it('renders actual converted values with leading zero keys and German number formatting', async () => {
    await analyseSource();
    createPreview();
    expect(fixture.nativeElement.textContent).toContain('001');
    expect(fixture.nativeElement.textContent).toContain('3,4');
    expect(fixture.nativeElement.textContent).toContain('Kein Wert');
    expect(fixture.nativeElement.querySelector('td.numeric')?.textContent.trim()).toBe('3,4');
  });
  it('shows only meaningful upper area references in the indicator preview and row details', async () => {
    fixture.componentRef.setInput('target', { ...target, resourceType: 'indicator' });
    await analyseSource();
    const indicatorRows = [false, true].map((withReferences, index) => ({
      sourcePosition: { structure: 'Daten', row: index + 2 },
      converted: {
        spatialReferenceKey: '00' + (index + 1),
        timeSeriesValueList: [{ timestamp: '2026-01-01', value: 3.4 }],
        upperSpatialUnitReferences: withReferences ? { Stadtbezirk: 'IV' } : {},
      },
    }));
    createPreview({ ...preview, rows: indicatorRows.slice(0, 1) });
    expect(component.previewColumns).not.toContain('Raumbezüge');
    expect(fixture.nativeElement.querySelector('.converted-values').textContent).not.toContain(
      '{}'
    );

    createPreview({ ...preview, rows: indicatorRows });
    expect(component.previewColumns).toContain('Raumbezüge');
    const table = fixture.nativeElement.querySelector('.converted-values table');
    expect(table.textContent).toContain('Stadtbezirk: IV');
    expect(table.textContent).not.toContain('{}');
    table.querySelector('tbody button').click();
    fixture.detectChanges();
    const rowDetail = fixture.nativeElement.querySelector('.converted-values details[open]');
    expect(rowDetail.textContent).toContain('Kein Wert');
    expect(rowDetail.textContent).not.toContain('{}');
  });
  it('binds the real target and imports only the successful preview staging source', async () => {
    await analyseSource();
    component.preview();
    const request = http.expectOne('/importer/analysis/analysis-1/preview');
    expect(request.request.body.target).toEqual({
      resourceType: 'GEORESOURCE',
      resourceId: null,
      spatialUnitId: null,
    });
    request.flush(structuredClone(preview));
    await component.dryRun();
    expect(execute.mock.calls[0][0].dataSource).toEqual(preview.source!.dataSource);
  });

  it('rejects a preview without a final staging source before calling the writer', async () => {
    await analyseSource();
    createPreview({ ...preview, source: undefined });
    await component.dryRun();
    expect(execute).not.toHaveBeenCalled();
    expect(component.error).toContain('Vorschauquelle');
  });

  it('calls the existing importer with dryRun true and never auto-imports', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    expect(execute).toHaveBeenCalledTimes(1);
    expect(execute.mock.calls[0][1]).toBe(true);
    expect(execute.mock.calls[0][0].dataSource).toEqual(preview.source!.dataSource);
    expect(component.canImport).toBe(false);
  });
  it('requires native checkbox confirmation before one final existing-importer call', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    fixture.detectChanges();
    const confirmation = fixture.nativeElement.querySelector(
      '.assistant-confirm input'
    ) as HTMLInputElement;
    confirmation.click();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.canImport).toBe(true);
    await component.import();
    await component.import();
    expect(execute.mock.calls.map((call) => call[1])).toEqual([true, false]);
    expect(component.state.outcome).toBe('success');
  });
  it('revokes successful dryRun on target metadata change', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    component.state.confirmed = true;
    metadata = 'Ziel B';
    fixture.detectChanges();
    expect(component.canImport).toBe(false);
    expect(component.state.preview).toBeUndefined();
  });
  it('ignores a failed old dryRun after a source or mapping revision', async () => {
    await analyseSource();
    createPreview();
    let reject!: (error: unknown) => void;
    execute.mockImplementationOnce(
      () =>
        new Promise((_resolve, fail) => {
          reject = fail;
        })
    );
    const pending = component.dryRun();
    component.invalidate();
    component.message = 'Aktueller Entwurf';
    reject({ status: 403 });
    await pending;
    expect(component.state.analysis?.analysisId).toBe('analysis-1');
    expect(component.error).toBe('');
  });
  it('blocks HTTP200 errors and retains known partial results', async () => {
    await analyseSource();
    createPreview();
    const rawError = 'FeatureDecoder rejected field ISO_LOCAL_DATE at source position 4';
    const rawWarning = 'JTS validation returned non-simple geometry';
    function expectCollapsedFeedback(inScope: ParentNode) {
      const feedback = inScope.querySelector('.importer-feedback');
      expect(feedback).not.toBeNull();
      const paragraphs = Array.from(feedback!.querySelectorAll('p')).map(
        (item) => item.textContent
      );
      expect(paragraphs.join(' ')).toMatch(/Fehler.*Warnung|Warnung.*Fehler/);
      expect(paragraphs.join()).not.toMatch(/FeatureDecoder|ISO_LOCAL_DATE|JTS/);
      const details = feedback!.querySelector('details');
      expect(details?.open).toBe(false);
      expect(details?.textContent).toContain(rawError);
      expect(details?.textContent).toContain(rawWarning);
    }
    execute.mockResolvedValueOnce({ errors: [rawError], warnings: [rawWarning] });
    await component.dryRun();
    fixture.detectChanges();
    expectCollapsedFeedback(fixture.nativeElement);
    component.state.confirmed = true;
    expect(component.canImport).toBe(false);
    execute.mockResolvedValueOnce({ errors: [] });
    await component.dryRun();
    component.state.confirmed = true;
    execute.mockResolvedValueOnce({
      errors: [rawError],
      warnings: [rawWarning],
      importedFeatures: ['001'],
    });
    await component.import();
    fixture.detectChanges();
    expect(component.state.outcome).toBe('partial');
    expect(component.state.result?.errors).toContain(rawError);
    expectCollapsedFeedback(fixture.nativeElement.querySelector('.assistant-result'));
  });
  it('offers only the effective caller expectation and preserves server reference findings in the UI and report', async () => {
    await analyseSource();
    component.expectedGeometryCount = 2;
    const findings = [
      {
        severity: 'NOTE' as const,
        category: 'KEY',
        code: 'NOT_CHECKABLE',
        message: 'Keine Feature-IDs einer bestehenden Ziel-Raumebene vorhanden.',
        method: 'Kein ausreichender Bestand bzw. Sollbezug',
        scope: 'FULL',
        count: 0,
        reference: 'Kein ausreichender Bestand bzw. Sollbezug',
      },
      {
        severity: 'NOTE' as const,
        category: 'OUTLIER',
        code: 'CHECKED_OK',
        message: 'Werte außerhalb der bisherigen Spannweite 0.',
        method: 'Bestandsspannweite [1, 9], Toleranz 2',
        scope: 'FULL',
        count: 0,
        reference: 'Bestandsspannweite [1, 9], Toleranz 2',
      },
      {
        severity: 'NOTE' as const,
        category: 'TIME_GAP',
        code: 'CHECKED_OK',
        message:
          'Fehlende Bestandszeitpunkte und zusätzliche Lücken in Bestand einschließlich Quelle 0.',
        method: 'Bestandsreihe je Feature-ID aus Data Management, Intervall 12 Monate',
        scope: 'FULL',
        count: 0,
        reference: 'Bestandsreihe je Feature-ID aus Data Management, Intervall 12 Monate',
      },
      {
        severity: 'NOTE' as const,
        category: 'GEOMETRY_COUNT',
        code: 'CHECKED_OK',
        message: 'Nichtleere konvertierte Geometrien 2.',
        scope: 'SAMPLE',
        count: 0,
      },
    ];
    const request = createPreview({ ...preview, findings });
    expect(request.checks).toEqual({
      expectedGeometryCount: 2,
    });
    component.step = 1;
    fixture.detectChanges();
    const controls = Array.from(fixture.nativeElement.querySelectorAll('input, textarea')).map(
      (element: any) => element.parentElement.textContent
    );
    expect(controls.some((label: string) => label.includes('Erwartete Geometrieanzahl'))).toBe(
      true
    );
    expect(
      controls.some((label: string) =>
        /Zulässige Gebietsschlüssel|Erwartetes Zeitintervall|IQR-Faktor/.test(label)
      )
    ).toBe(false);
    component.step = 2;
    fixture.detectChanges();
    expect(component.categoryStatus('KEY')).toBe('Nicht prüfbar');
    const findingsPanel = fixture.nativeElement.querySelector('.assistant-findings') as HTMLElement;
    const summaries = Array.from(findingsPanel.querySelectorAll('.finding > p')).map(
      (item) => item.textContent
    );
    expect(summaries[0]).toContain('Nicht prüfbar');
    expect(summaries[0]).toContain('Gebietsschlüssel');
    expect(summaries[0]).toContain('prüfen Sie');
    expect(summaries[1]).toContain('Alle geprüften Zahlenwerte');
    expect(summaries[3]).toContain('Stichprobe in Ordnung');
    expect(summaries[3]).not.toContain('stimmt mit Ihrer Erwartung überein');
    expect(component.categoryStatus('GEOMETRY_COUNT')).toBe('Stichprobe in Ordnung');
    expect(summaries.join()).not.toMatch(/Bestandsspannweite|Data Management|Prüfumfang FULL/);
    const details = Array.from(findingsPanel.querySelectorAll('details'));
    expect(details).toHaveLength(4);
    expect(details.every((item) => !item.open)).toBe(true);
    expect(details[1].textContent).toContain('Bestandsspannweite [1, 9], Toleranz 2');
    expect(details[2].textContent).toContain('Intervall 12 Monate');
    expect(details[0].textContent).toContain('Prüfumfang FULL');
    component.report();
    const report = (TestBed.inject(ResourceImportService).downloadJson as jest.Mock).mock.calls.at(
      -1
    )[1];
    expect(report.findings).toEqual(findings);
    expect(report.configurationFingerprint).toBe('from-server');
  });
  it('keeps missing references explicitly not checked', async () => {
    await analyseSource();
    const request = createPreview();
    expect(request.checks).toEqual({});
    expect(component.categoryStatus('KEY')).toBe('Nicht geprüft');
  });
  it.each([
    [shape, 'grenzen.zip'],
    [excel, 'werte.xlsx'],
    [wfs, 'dienst.xml'],
  ])('resolves the actual advertised initial converter for %s', async (converter, filename) => {
    component.selectFile({
      target: { files: [new File(['source'], filename)] },
    } as unknown as Event);
    await component.analyse();
    const request = http.expectOne('/importer/analysis');
    expect(component.converter?.name).toBe(converter.name);
    expect(component.format).toBe(converter.mimeTypes[0]);
    request.flush({ ...analysis, mimeType: converter.mimeTypes[0] });
  });
  it.each([false, true])(
    'uses the OGC converter and its MIME type for a service source after a previous file converter (%s)',
    async (previousFile) => {
      const ogc = {
        ...geojson,
        name: 'OGC API - Features',
        datasources: ['OGCAPI_FEATURES', 'FILE'],
      };
      TestBed.inject(KommonitorImporterHelperService).availableConverters.push(ogc);
      if (previousFile) {
        component.converter = geojson;
        component.format = 'application/geo+json';
      }
      component.sourceType = {
        type: 'OGCAPI_FEATURES',
        parameters: [{ name: 'url', mandatory: true }],
      };
      TestBed.inject(KommonitorImporterHelperService).availableDatasourceTypes.push(
        component.sourceType
      );
      component.selectSource();
      component.sourceParameters = {
        url: 'https://example.invalid/collections/test',
        bboxType: 'literal',
        bbox: '6,50,8,52',
      };
      component.format = 'application/geo+json';
      component.converter = ogc;
      await component.analyse();
      const request = http.expectOne('/importer/analysis');
      expect(request.request.body).toMatchObject({
        converter: { name: 'OGC API - Features', mimeType: 'application/geo+json' },
        dataSource: {
          type: 'OGCAPI_FEATURES',
          parameters: [
            { name: 'url', value: 'https://example.invalid/collections/test' },
            { name: 'bboxType', value: 'literal' },
            { name: 'bbox', value: '6,50,8,52' },
          ],
        },
      });
      request.flush({ ...analysis, mimeType: 'application/geo+json' });
      expect(component.converter?.name).toBe('OGC API - Features');
    }
  );
  it('uses the GeoJSON file converter even when OGC supports staged FILE snapshots', async () => {
    const ogc = { ...geojson, name: 'OGC API - Features', datasources: ['OGCAPI_FEATURES', 'FILE'] };
    TestBed.inject(KommonitorImporterHelperService).availableConverters.push(ogc);
    component.converter = ogc;
    await analyseSource({ ...analysis, mimeType: 'application/geo+json' }, 'gebiete.geojson');
    expect(component.converter?.name).toBe('GeoJSON');
    expect(component.compatibleConverters.map((converter) => converter.name)).toEqual(['GeoJSON']);
  });
  it.each([
    ['WEB_SOURCE_FETCH_FAILED', 'Der Webdienst konnte nicht abgerufen werden.'],
    ['ANALYSIS_FAILED', 'Die Antwort des Webdienstes konnte nicht verarbeitet werden.'],
  ])('explains the web source failure %s before any import', async (code, expected) => {
    const source = { type: 'HTTP', parameters: [{ name: 'URL', mandatory: true }] };
    TestBed.inject(KommonitorImporterHelperService).availableDatasourceTypes.push(source);
    component.sourceType = source;
    component.sourceParameters = { URL: 'https://example.invalid/wfs' };
    component.format = 'application/xml';
    component.converter = wfs;
    component.schema = wfs.schemas[0];

    await component.analyse();
    http
      .expectOne('/importer/analysis')
      .flush(
        { code, message: 'transport detail should stay hidden' },
        { status: 400, statusText: 'Bad Request' }
      );

    expect(component.error).toContain(expected);
    expect(component.error).not.toContain('transport detail');
    expect(component.canImport).toBe(false);
    expect(execute).not.toHaveBeenCalled();
  });
  it('keeps the existing GeoPackage converter in the expert path instead of treating the file as CSV', async () => {
    component.selectFile({
      target: { files: [new File(['not a CSV'], 'gebiete.gpkg')] },
    } as unknown as Event);
    http.expectNone('/importer/analysis');
    expect(component.error).toContain('Dateiformat');
    expect(component.file).toBeUndefined();
    expect(component.canImport).toBe(false);
  });
  it('releases the old session before reanalysis', async () => {
    await analyseSource();
    const pending = component.analyse();
    http.expectNone('/importer/analysis');
    http.expectOne('/importer/analysis/analysis-1').flush(null);
    await pending;
    http.expectOne('/importer/analysis').flush({ ...analysis, analysisId: 'analysis-2' });
  });
  it('cancels outdated previews when the mapping changes', async () => {
    await analyseSource();
    component.preview();
    const request = http.expectOne('/importer/analysis/analysis-1/preview');
    component.keyColumn = 'NAME';
    component.invalidate();
    expect(request.cancelled).toBe(true);
    expect(component.state.preview).toBeUndefined();
  });
  it('shares picker and drop validation, retains a good source after multiple files and supports cancellation', async () => {
    await analyseSource();
    const previous = component.file;
    component.dropFile({
      preventDefault: jest.fn(),
      dataTransfer: { files: [new File(['a'], 'a.csv'), new File(['b'], 'b.csv')] },
    } as unknown as DragEvent);
    expect(component.file).toBe(previous);
    expect(component.state.analysis?.analysisId).toBe('analysis-1');
    component.dropFile({
      preventDefault: jest.fn(),
      dataTransfer: { files: [new File(['id;value'], 'neu.csv')] },
    } as unknown as DragEvent);
    http.expectOne('/importer/analysis/analysis-1').flush(null);
    await component.analyse();
    const request = http.expectOne('/importer/analysis');
    component.cancelAnalysis();
    expect(request.cancelled).toBe(true);
    expect(component.state.analysis).toBeUndefined();
    expect(component.canImport).toBe(false);
    expect(component.file?.name).toBe('neu.csv');
  });
  it('ignores obsolete analysis callbacks and removes their unused session', async () => {
    const callbacks: any[] = [];
    jest.spyOn(TestBed.inject(ImportAnalysisService), 'analyse').mockImplementation(
      () =>
        ({
          subscribe: (observer: any) => {
            callbacks.push(observer);
            return { unsubscribe: jest.fn() };
          },
        }) as any
    );
    component.selectFile({ target: { files: [new File(['x'], 'alt.csv')] } } as unknown as Event);
    await component.analyse();
    component.selectFile({ target: { files: [new File(['x'], 'neu.csv')] } } as unknown as Event);
    await component.analyse();
    callbacks[0].next({ ...analysis, analysisId: 'alt' });
    http.expectOne('/importer/analysis/alt').flush(null);
    callbacks[0].error({ status: 403 });
    expect(component.error).toBe('');
    expect(component.state.analysis).toBeUndefined();
    callbacks[1].next({ ...analysis, analysisId: 'neu' });
    expect(component.state.analysis?.analysisId).toBe('neu');
    expect(component.analysisStale).toBe(false);
  });
  it('binds exact required converter and source parameter names before analysis', async () => {
    const profile = {
      ...csv,
      name: 'Pflichtprofil',
      datasources: ['HTTP'],
      schemas: ['Schema A', 'Schema B'],
      parameters: [{ name: 'Wertspalte', mandatory: true }],
    };
    const source = { type: 'HTTP', parameters: [{ name: 'URL', mandatory: true }] };
    const helper = TestBed.inject(KommonitorImporterHelperService);
    helper.availableConverters = [profile];
    helper.availableDatasourceTypes = [source];
    component.sourceType = source;
    component.converter = profile;
    fixture.detectChanges();
    const mandatoryLabel = [...fixture.nativeElement.querySelectorAll('label')].find((label: any) =>
      label.textContent.includes('Wertspalte')
    ) as HTMLElement;
    expect(mandatoryLabel).toBeDefined();
    expect(mandatoryLabel.closest('details')).toBeNull();
    component.sourceParameters = { url: 'https://example.invalid/data' };
    await component.analyse();
    http.expectNone('/importer/analysis');
    expect(component.error).toContain('URL');
    component.sourceParameters = { URL: 'https://example.invalid/data' };
    await component.analyse();
    http.expectNone('/importer/analysis');
    expect(component.error).toContain('Wertspalte');
    component.converterParameters = { Wertspalte: 'VALUE' };
    await component.analyse();
    http.expectNone('/importer/analysis');
    expect(component.error).toContain('Konverterschema');
    component.schema = 'Schema B';
    await component.analyse();
    const request = http.expectOne('/importer/analysis');
    expect(request.request.body).toMatchObject({
      converter: {
        name: 'Pflichtprofil',
        schema: 'Schema B',
        parameters: [{ name: 'Wertspalte', value: 'VALUE' }],
      },
      dataSource: {
        type: 'HTTP',
        parameters: [{ name: 'URL', value: 'https://example.invalid/data' }],
      },
    });
    request.flush(analysis);
  });
  it('keeps mandatory worksheet configuration visible and validates it through the existing converter', () => {
    const helper = TestBed.inject(KommonitorImporterHelperService);
    const profile = { ...csv, parameters: [{ name: 'Arbeitsblatt', mandatory: true }] };
    helper.availableConverters = [profile];
    component.converter = profile;
    fixture.detectChanges();
    const label = [...fixture.nativeElement.querySelectorAll('label')].find((item: any) =>
      item.textContent.includes('Tabellenblatt (Pflichtfeld)')
    ) as HTMLElement;
    expect(label.querySelector('input')).not.toBeNull();
    expect(label.closest('details')).toBeNull();
    expect(() => (component as any).converterDefinition()).toThrow('Arbeitsblatt');
    component.sheet = 'Daten';
    expect((component as any).converterDefinition().parameters).toContainEqual({
      name: 'Arbeitsblatt',
      value: 'Daten',
    });
  });
  const geographicPreview: PreviewResponse = {
    ...preview,
    featureCollection: {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { ID: '001' },
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [7, 51],
                [7.1, 51],
                [7.1, 51.1],
                [7, 51],
              ],
            ],
          },
        },
      ],
    },
  };

  async function analyseIndicatorMap() {
    fixture.componentRef.setInput('target', {
      ...target,
      resourceType: 'indicator',
      operation: 'update',
      analysisTarget: () => ({
        resourceType: 'INDICATOR',
        resourceId: 'indicator',
        spatialUnitId: 'districts',
      }),
    });
    await analyseSource();
  }

  it('opens the indicator area map above findings without opening the converted values', async () => {
    await analyseIndicatorMap();
    const showMap = jest.spyOn(component, 'showMap').mockImplementation(() => undefined);
    createPreview({
      ...geographicPreview,
      findings: [
        {
          severity: 'WARNING',
          category: 'KEY',
          code: 'UNKNOWN_KEY',
          message: 'Unbekannte Gebietsschlüssel 1.',
          count: 1,
        },
        {
          severity: 'NOTE',
          category: 'MAP',
          code: 'INDICATOR_MAP_INCOMPLETE',
          message: 'Technischer Befund zur Geometrie.',
        },
        {
          severity: 'NOTE',
          category: 'MAP',
          code: 'INDICATOR_MAP_TRUNCATED',
          message: 'Technischer Befund zum Kartenumfang.',
        },
      ],
    });

    const host = fixture.nativeElement as HTMLElement;
    const mapSection = host.querySelector(
      'section[aria-label="Kartenvorschau der Indikatorwerte"]'
    );
    const findings = host.querySelector('.assistant-findings');
    const converted = host.querySelector<HTMLDetailsElement>('.converted-values');
    expect(mapSection).not.toBeNull();
    expect(
      mapSection!.compareDocumentPosition(findings!) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(findings?.textContent).toContain('Ein Datensatz passt zu keinem Gebiet');
    expect(findings?.textContent).toContain('keine darstellbaren Umrisse verfügbar');
    expect(findings?.textContent).toContain('einen Ausschnitt der verfügbaren Gebietsgrenzen');
    expect(mapSection?.textContent).toContain('Zeitständen können sich überlagern');
    expect(converted?.open).toBe(false);
    expect(converted?.querySelector('.assistant-map')).toBeNull();

    const button = mapSection!.querySelector('button')!;
    expect(button.textContent?.trim()).toBe('Betroffene Gebiete anzeigen');
    button.click();
    expect(showMap).toHaveBeenCalledWith(mapSection!.querySelector('.assistant-map'));
    expect(converted?.open).toBe(false);
  });

  it.each([
    { scenario: 'empty geometries', result: preview },
    { scenario: 'unsupported CRS', result: { ...geographicPreview, outputCrs: 'EPSG:25832' } },
  ])('shows an indicator-specific map status with $scenario', async ({ result }) => {
    await analyseIndicatorMap();
    createPreview(result);
    const mapSection = fixture.nativeElement.querySelector(
      'section[aria-label="Kartenvorschau der Indikatorwerte"]'
    );
    expect(mapSection?.querySelector('button')).toBeNull();
    expect(mapSection?.textContent).toContain('Keine Karte der betroffenen Gebiete verfügbar');
  });

  it('keeps the georesource map inside the converted values', async () => {
    await analyseSource();
    const showMap = jest.spyOn(component, 'showMap').mockImplementation(() => undefined);
    createPreview(geographicPreview);
    const host = fixture.nativeElement as HTMLElement;
    const converted = host.querySelector<HTMLDetailsElement>('.converted-values');
    expect(
      host.querySelector('section[aria-label="Kartenvorschau der Indikatorwerte"]')
    ).toBeNull();
    expect(converted?.open).toBe(false);
    const button = [...converted!.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === 'Geometrien anzeigen'
    )!;
    button.click();
    expect(showMap).toHaveBeenCalledWith(converted!.querySelector('.assistant-map'));
  });

  it.each([
    { kind: 'indicator', layerType: 'TILE_LAYER' },
    { kind: 'georesource', layerType: 'WMS' },
  ])(
    'identifies $kind preview features above its configured $layerType base map',
    async ({ kind, layerType }) => {
      if (kind === 'indicator') await analyseIndicatorMap();
      else await analyseSource();
      const name = '<img src=x> Nord';
      const area = geographicPreview.featureCollection.features[0];
      Object.assign(TestBed.inject(EnvConfigService), {
        baseLayers: [
          { layerType: 'constructor', url: '/ignored' },
          {
            name: 'Hintergrundkarte',
            layerType,
            url: layerType === 'WMS' ? '/test-wms' : '/tiles/{z}/{x}/{y}.png',
            layerName_WMS: 'districts',
            attribution_html: 'Hintergrundquelle',
            minZoomLevel: 3,
            maxZoomLevel: 12,
          },
        ],
      });
      createPreview({
        ...geographicPreview,
        featureCollection: {
          type: 'FeatureCollection',
          features: [
            { ...area, id: '001', properties: { name } },
            {
              type: 'Feature',
              id: 0,
              properties: null,
              geometry: { type: 'Point', coordinates: [7.05, 51.2] },
            },
          ],
        },
      });
      const host = fixture.nativeElement as HTMLElement;
      const container = host.querySelector<HTMLElement>('.assistant-map')!;
      const converted = container.closest('details');
      if (converted) converted.open = true;
      Object.defineProperty(container, 'clientWidth', { value: 640 });
      Object.defineProperty(container, 'clientHeight', { value: 300 });

      const svgSupported = L.Browser.svg;
      L.Browser.svg = true;
      try {
        container.previousElementSibling?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        const named = container.querySelector<SVGElement>(
          'path[role="button"][aria-label$="ID 001"]'
        )!;
        const fallback = container.querySelector<SVGElement>(
          'path[role="button"][aria-label="0"]'
        )!;
        expect(named.getAttribute('tabindex')).toBe('0');
        expect(fallback.getAttribute('tabindex')).toBe('0');
        expect(container.querySelector('.leaflet-control-attribution')?.textContent).toContain(
          'Hintergrundquelle'
        );
        const tile = container.querySelector<HTMLImageElement>('.leaflet-tile-pane img')!;
        expect(tile.src).toContain(layerType === 'WMS' ? 'layers=districts' : '/tiles/');
        let baseLayer: L.TileLayer | undefined;
        component['map']?.eachLayer((item) => {
          if (item instanceof L.TileLayer) baseLayer = item;
        });
        expect(baseLayer?.options).toMatchObject({ minZoom: 3, maxZoom: 12 });

        named.dispatchEvent(new MouseEvent('mouseover', { bubbles: true }));
        const tooltip = container.querySelector('.leaflet-tooltip')!;
        expect(tooltip.textContent).toBe(name);
        expect(tooltip.querySelector('img')).toBeNull();

        named.dispatchEvent(new MouseEvent('click', { bubbles: true }));
        const content = () => container.querySelector('.leaflet-popup-content')!;
        expect(content().textContent).toBe(name + 'ID 001');
        expect(content().querySelector('img')).toBeNull();
        expect(container.querySelector('.leaflet-tooltip')).toBeNull();

        for (const key of ['Enter', ' ']) {
          const event = new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true });
          fallback.dispatchEvent(event);
          expect(event.defaultPrevented).toBe(true);
          expect(content().textContent).toBe('0');
        }
      } finally {
        L.Browser.svg = svgSupported;
      }
    }
  );

  it('identifies every part of a geometry collection without a usable base map', async () => {
    await analyseSource();
    Object.assign(TestBed.inject(EnvConfigService), { baseLayers: { invalid: true } });
    createPreview({
      ...geographicPreview,
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            id: 'mixed-geometry',
            properties: null,
            geometry: {
              type: 'GeometryCollection',
              geometries: [
                { type: 'Point', coordinates: [7.05, 51.2] },
                {
                  type: 'LineString',
                  coordinates: [
                    [7, 51],
                    [7.1, 51.1],
                  ],
                },
              ],
            },
          },
        ],
      },
    });
    const container = fixture.nativeElement.querySelector('.assistant-map') as HTMLElement;
    const svgSupported = L.Browser.svg;
    L.Browser.svg = true;
    try {
      component.showMap(container);
      expect(
        container.querySelectorAll('path[tabindex="0"][aria-label="mixed-geometry"]')
      ).toHaveLength(2);
      expect(container.querySelector('.leaflet-tile-pane img')).toBeNull();
      expect(container.querySelector('.leaflet-control-attribution')).toBeNull();
    } finally {
      L.Browser.svg = svgSupported;
    }
  });

  it('retains stable feature provenance and suppresses maps in unknown output CRS', async () => {
    await analyseSource();
    createPreview({
      ...preview,
      outputCrs: 'EPSG:25832',
      featureCollection: {
        type: 'FeatureCollection',
        features: [
          {
            type: 'Feature',
            properties: { ID: '001' },
            geometry: { type: 'Point', coordinates: [350000, 5700000] },
          },
        ],
      },
    });
    expect(fixture.nativeElement.querySelector('.assistant-map')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('Daten, Zeile 2');
  });
  it('invalidates grants and explains forbidden access', async () => {
    await analyseSource();
    component.preview();
    http
      .expectOne('/importer/analysis/analysis-1/preview')
      .flush({}, { status: 403, statusText: 'Forbidden' });
    http.expectOne('/importer/analysis/analysis-1').flush(null);
    expect(component.error).toContain('Berechtigungen');
    expect(component.state.analysis).toBeUndefined();
  });
  it('renders columns from the selected Excel sheet', async () => {
    await analyseSource({
      ...analysis,
      selectedStructure: 'Blatt B',
      structures: [
        analysis.structures[0],
        {
          name: 'Blatt B',
          rowCount: 1,
          columns: [{ name: 'Richtige Spalte', type: 'string', examples: ['A'], nullable: false }],
        },
      ],
    });
    expect(component.selectedStructure?.name).toBe('Blatt B');
    expect(fixture.nativeElement.textContent).toContain('Richtige Spalte');
  });
  it('copies the draft through the existing expert form without losing the selected file', async () => {
    await analyseSource();
    createPreview();
    await component.dryRun();
    let draft: any;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => ({ ...draft, nameProperty: 'ID' });
    component.toggleExpert();
    expect(draft.selectedFile).toBe(component.file);
    expect(draft.idProperty).toBe('ID');
    component.toggleExpert();
    expect(component.nameColumn).toBe('ID');
    expect(component.state.dryRun).toBeUndefined();
    expect(component.state.analysis?.analysisId).toBe('analysis-1');
  });
  it('does not export an obsolete analysed MIME type after an assistant format edit', async () => {
    await analyseSource();
    component.format = 'application/geo+json';
    component.optionChanged();
    let draft: any;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => draft;
    component.toggleExpert();
    expect(draft.mimeType).toBe('application/geo+json');
  });
  it('clears obsolete interpretation parameters after an expert converter change', () => {
    component.converter = shape;
    component.crs = 'EPSG:4326';
    component.sheet = 'old-sheet';
    component.separator = ';';
    let draft: any;
    target.writeExpert = (value) => {
      draft = value;
    };
    target.readExpert = () => ({ ...draft, converter: geojson, converterParameterValues: {} });
    component.toggleExpert();
    component.toggleExpert();
    expect(component.crs).toBe('');
    expect(component.sheet).toBe('');
    expect(component.separator).toBe('');
  });
  it('expands real grouped indicator time values without losing their provenance', async () => {
    fixture.componentRef.setInput('target', { ...target, resourceType: 'indicator' });
    await analyseSource();
    createPreview({
      ...preview,
      rows: [
        {
          sourcePosition: { structure: 'Daten', row: 2 },
          sourcePositions: [
            { structure: 'Daten', row: 2 },
            { structure: 'Daten', row: 3 },
          ],
          converted: {
            spatialReferenceKey: '001',
            timeSeriesValueList: [
              { timestamp: '2025-01-01', value: 3.4 },
              { timestamp: '2026-01-01', value: null },
            ],
            upperSpatialUnitReferences: {},
          },
        },
      ],
    });
    expect(component.rows).toHaveLength(2);
    expect(component.rows[0].converted).toMatchObject({
      Gebietsschlüssel: '001',
      Zeitpunkt: '2025-01-01',
      Wert: 3.4,
    });
    expect(component.rows[0].sourcePositions).toHaveLength(2);
    expect(component.rows[1].converted['Wert']).toBeNull();
  });
  it('sends additional existing-editor time mappings without replacing the first mapping', async () => {
    fixture.componentRef.setInput('target', { ...target, resourceType: 'indicator' });
    await analyseSource();
    component.additionalTimeseries = [{ indicatorValueProperty: 'VALUE', timestamp: '2025-01-01' }];
    const request = createPreview();
    expect(request.indicatorPropertyMapping.timeseriesMappings).toEqual([
      { indicatorValueProperty: 'VALUE', timestampProperty: 'TIME' },
      { indicatorValueProperty: 'VALUE', timestamp: '2025-01-01' },
    ]);
  });
  it('accepts multiple DATE suggestions only explicitly and never sends source-only indicator attributes', async () => {
    fixture.componentRef.setInput('target', { ...target, resourceType: 'indicator' });
    const input = structuredClone(analysis);
    input.structures[0].columns.push(
      ...['DATE_2024-12-31', 'DATE_2025-12-31'].map((name) => ({
        name,
        type: 'number',
        nullable: false,
        examples: [2],
      }))
    );
    input.timeseriesSuggestions = [
      { indicatorValueProperty: 'DATE_2024-12-31', timestamp: '2024-12-31' },
      { indicatorValueProperty: 'DATE_2025-12-31', timestamp: '2025-12-31' },
    ];
    await analyseSource(input);
    expect(component.valueColumn).toBe('VALUE');
    component.acceptTimeseriesSuggestions();
    (component as any).attributeMappings = [
      {
        sourceName: 'NAME',
        destinationName: 'Notiz',
        dataType: { apiName: 'string', displayName: 'Text' },
      },
    ];
    const request = createPreview();
    expect(request.indicatorPropertyMapping.timeseriesMappings).toEqual(
      input.timeseriesSuggestions
    );
    expect(request.indicatorPropertyMapping).not.toHaveProperty('attributes');
    expect(request.indicatorPropertyMapping).not.toHaveProperty('attributeMappings');
    await component.dryRun();
    expect(execute.mock.calls[0][0].propertyMapping).not.toHaveProperty('attributes');
    component.report();
    const report = (TestBed.inject(ResourceImportService).downloadJson as jest.Mock).mock.calls.at(
      -1
    )[1];
    expect(report.sourceAttributeMappings[0].sourceName).toBe('NAME');
    expect(report.indicatorAttributePurpose).toContain('keine Speicherung');
  });
  it.each(['edit', 'delete'] as const)(
    'keeps the other automatic additional DATE mapping after manual %s',
    async (action) => {
      fixture.componentRef.setInput('target', { ...target, resourceType: 'indicator' });
      const input = structuredClone(analysis);
      const dates = ['2024-12-31', '2025-12-31', '2026-12-31'];
      const suggestions = dates.map((timestamp) => ({
        indicatorValueProperty: 'DATE_' + timestamp,
        timestamp,
      }));
      input.structures[0].columns.push(
        ...suggestions.map(({ indicatorValueProperty }) => ({
          name: indicatorValueProperty,
          type: 'number',
          nullable: false,
          examples: [2],
        }))
      );
      input.timeseriesSuggestions = suggestions;
      await analyseSource(input);
      component.step = 2;
      component.acceptTimeseriesSuggestions();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();

      const editor = fixture.nativeElement.querySelector(
        'app-timeseries-mapping-form'
      ) as HTMLElement;
      const affected = editor.querySelector('.series-entry')!;
      const count = () =>
        fixture.nativeElement.querySelector('.mapping-autofill-summary').textContent.trim();
      expect(count()).toBe('5 Felder automatisch erkannt. Bitte kurz prüfen.');
      const getMarkedRows = () =>
        Array.from(editor.querySelectorAll('.series-entry.import-autofill-recognized'));
      expect(getMarkedRows()).toHaveLength(2);
      const rowHint = editor.querySelector('#' + affected.getAttribute('aria-describedby'));
      expect(rowHint?.textContent).toContain('Automatisch erkannt');
      expect(affected.getAttribute('aria-label')).toContain('DATE_2025-12-31');

      const [edit, remove] = affected.querySelectorAll('button');
      if (action === 'edit') {
        edit.click();
        fixture.detectChanges();
        (editor.querySelector('.series-editor button') as HTMLButtonElement).click();
      } else {
        remove.click();
      }
      fixture.detectChanges();
      expect(count()).toBe('4 Felder automatisch erkannt. Bitte kurz prüfen.');
      expect(getMarkedRows().map((item) => item.getAttribute('aria-label'))).toEqual([
        expect.stringContaining('DATE_2026-12-31'),
      ]);
      expect(component.additionalTimeseries).toHaveLength(action === 'edit' ? 2 : 1);
    }
  );
  it.each([true, false])(
    'replaces prior decoder options with loaded mapping values through the actual analysis, preview and executions (parameters present %s)',
    async (withParameters) => {
      const helper = TestBed.inject(KommonitorImporterHelperService);
      helper.availableDatasourceTypes = [{ type: 'FILE', parameters: [] }];
      component.crs = 'EPSG:25832';
      component.separator = ';';
      component.sheet = 'Alt';
      component.encoding = 'windows-1252';
      const parameters = withParameters
        ? [
            { name: 'CRS', value: 'EPSG:4326' },
            { name: 'Trennzeichen', value: ',' },
          ]
        : [];
      (TestBed.inject(ResourceImportService).readJsonFile as jest.Mock).mockResolvedValue({
        converter: { name: 'CSV', mimeType: 'text/csv', encoding: 'UTF-8', parameters },
        dataSource: { type: 'FILE', parameters: [] },
        propertyMapping: { identifierProperty: 'ID', nameProperty: 'NAME' },
      });
      await component.loadMapping({
        target: { files: [new File(['{}'], 'mapping.json')] },
      } as unknown as Event);
      component.selectFile({
        target: { files: [new File(['ID,NAME\n001,Nord'], 'werte.csv')] },
      } as unknown as Event);
      await component.analyse();
      const sent = http.expectOne('/importer/analysis');
      const body = await new Promise<string>((resolve) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result));
        reader.readAsText(sent.request.body.get('request'));
      });
      const request = JSON.parse(body);
      expect(request.crs).toBe(withParameters ? 'EPSG:4326' : undefined);
      expect(request.separator).toBe(withParameters ? ',' : undefined);
      expect(request.sheet).toBeUndefined();
      expect(request.converter.parameters).toEqual(parameters);
      expect(request.converter.encoding).toBe('UTF-8');
      sent.flush({
        ...analysis,
        separator: withParameters ? ',' : undefined,
        crs: withParameters ? 'EPSG:4326' : undefined,
      });
      const converted = createPreview().converter;
      expect(converted.parameters).toEqual(expect.arrayContaining(parameters));
      expect(converted.parameters).not.toContainEqual({ name: 'CRS', value: 'EPSG:25832' });
      expect(converted.parameters).not.toContainEqual({ name: 'Trennzeichen', value: ';' });
      await component.dryRun();
      component.state.confirmed = true;
      await component.import();
      expect(execute).toHaveBeenCalledTimes(2);
      for (const [definitions] of execute.mock.calls)
        expect(definitions.converter).toEqual(converted);
    }
  );
  it('loads portable mappings without files, targets or approvals and retains unknown expert fields for export', async () => {
    const helper = TestBed.inject(KommonitorImporterHelperService);
    helper.availableDatasourceTypes = [{ type: 'FILE', parameters: [] }];
    const mapping = {
      converter: { name: 'CSV', mimeType: 'text/csv', encoding: 'UTF-8', parameters: [] },
      dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'old-upload' }] },
      propertyMapping: {
        identifierProperty: 'ID',
        nameProperty: 'NAME',
        futureExpertOption: { mode: 'v2' },
      },
      permissions: ['other-owner'],
      analysisId: 'old',
      confirmed: true,
    };
    const downloads = TestBed.inject(ResourceImportService);
    (downloads.readJsonFile as jest.Mock).mockResolvedValue(mapping);
    await analyseSource();
    await component.loadMapping({
      target: { files: [new File(['{}'], 'mapping.json')] },
    } as unknown as Event);
    expect(component.file).toBeUndefined();
    expect(component.state.analysis).toBeUndefined();
    expect(component.state.confirmed).toBe(false);
    expect(component.mappingBlockers).toContain('propertyMapping.futureExpertOption');
    component.saveMapping();
    const saved = (downloads.downloadJson as jest.Mock).mock.calls.at(-1)[1];
    expect(saved.propertyMapping.futureExpertOption).toEqual({ mode: 'v2' });
    expect(saved.dataSource.parameters).toEqual([]);
    expect(saved).not.toHaveProperty('permissions');
    expect(saved).not.toHaveProperty('analysisId');
  });
});
