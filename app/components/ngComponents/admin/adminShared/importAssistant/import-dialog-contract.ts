/** Shared OFFLINE contract scenarios, registered by the five existing modal suites.
 * Uses their real target adapters and the existing helper's HTTP writers. Only
 * the HTTP boundary is synthetic; this is not a backend conversion/live proof.
 */
import { TestBed } from '@angular/core/testing';
import { HttpClient } from '@angular/common/http';
import { HttpTestingController } from '@angular/common/http/testing';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { KommonitorImporterHelperService } from 'services/adminSpatialUnit/kommonitor-importer-helper.service';
import { ImportAssistantComponent } from './import-assistant.component';
import { buildAssignmentRow } from '../../adminSpatialUnitsManagement/hierarchyAssignment/hierarchy-assignment.model';
import { IndicatorMetadataStoreService } from 'services/indicator-metadata-store-service/indicator-metadata-store.service';

type Dialog = 'spatial-add' | 'spatial-update' | 'geo-add' | 'geo-update' | 'indicator-update';
const routes = {
  'spatial-add': ['registerNewSpatialUnit', 'spatial-units', 'spatialUnitPostBody'],
  'spatial-update': ['updateSpatialUnit', 'spatial-units/update', 'spatialUnitPutBody'],
  'geo-add': ['registerNewGeoresource', 'georesources', 'georesourcePostBody'],
  'geo-update': ['updateGeoresource', 'georesources/update', 'georesourcePutBody'],
  'indicator-update': ['updateIndicator', 'indicators/update', 'indicatorPutBody'],
} as const;
const formats = [
  { name: 'GeoJSON', mime: 'application/geo+json', file: 'gebiete.geojson' },
  {
    name: 'Shapefile (ZIP-Ordner mit .shp, .dbf, .prj)',
    mime: 'application/zip',
    file: 'gebiete.zip',
  },
  { name: 'WFS_v1', mime: 'application/xml', file: 'gebiete.xml' },
  { name: 'OGC API - Features', mime: 'application/geo+json', source: 'OGCAPI_FEATURES' },
  { name: 'table', mime: 'text/csv', file: 'werte.csv' },
  { name: 'table', mime: 'application/excel-spreadsheet', file: 'werte.xlsx' },
];

export function importDialogContract(dialog: Dialog, getHost: () => any): void {
  describe('B2 offline assistant to existing writer contract', () => {
    const cases = dialog.startsWith('spatial') ? formats.slice(0, 4) : formats;
    let host: any;
    let fixture: ReturnType<typeof TestBed.createComponent<ImportAssistantComponent>>;
    let assistant: ImportAssistantComponent;
    let http: HttpTestingController;
    const [method, route, bodyKey] = routes[dialog];

    beforeEach(() => {
      host = getHost();
      (TestBed.inject(EnvConfigService) as any).targetUrlToImporterService = '/importer/';
      const helper: any = TestBed.inject(KommonitorImporterHelperService);
      helper.availableConverters = formats.map((format) => ({
        name:
          format.name === 'table'
            ? dialog === 'indicator-update'
              ? 'Tabelle_Zeitreihe_zu_Indikator'
              : 'Tabelle_XY_Koordinate_zu_Punkt'
            : format.name,
        type: 'fixture',
        mimeTypes: [format.mime],
        encodings: ['UTF-8'],
        datasources: format.source ? [format.source, 'FILE'] : ['FILE', 'HTTP'],
        parameters: [],
      }));
      helper.availableDatasourceTypes = [
        { type: 'FILE', parameters: [] },
        { type: 'OGCAPI_FEATURES', parameters: [{ name: 'url', mandatory: true }] },
      ];
      helper.filterConverters = KommonitorImporterHelperService.prototype.filterConverters;
      helper[method] = KommonitorImporterHelperService.prototype[method].bind({
        http: TestBed.inject(HttpClient),
        targetUrlToImporterService: '/importer/',
      });
      helper.buildPutBody_indicators =
        KommonitorImporterHelperService.prototype.buildPutBody_indicators;
      if (host.addForm) {
        host.addForm.controls.metadata.patchValue(
          dialog === 'spatial-add'
            ? { spatialUnitLevel: 'B2 Offline Quartiere' }
            : { datasetName: 'B2 Offline Orte' }
        );
        host.metadataForm.patchValue({
          description: 'Offline fixture',
          datasource: 'Fixture',
          contact: 'Test',
          lastUpdate: '2026-01-01',
          updateInterval: { apiName: 'ARBITRARY', displayName: 'nach Bedarf' },
        });
        host.addForm.controls.security.patchValue({ ownerOrganization: 'offline-owner' });
        host.addForm.controls.data.controls.periodOfValidity.controls.startDate.setValue(
          '2026-01-01'
        );
        host.addForm.controls.topics?.controls.mainTopic.setValue({
          topicId: 'offline-topic',
          topicName: 'Offline',
        });
      } else if (dialog === 'indicator-update') {
        host.currentIndicatorDataset = {
          indicatorId: 'offline-indicator',
          indicatorName: 'Offline',
          ownerId: 'offline-owner',
          applicableSpatialUnits: [],
        };
        host.targetSpatialUnitMetadata = {
          spatialUnitId: 'offline-spatial',
          spatialUnitLevel: 'Offline Quartiere',
        };
      } else {
        if (dialog === 'spatial-update')
          host.currentSpatialUnitDataset = {
            spatialUnitId: 'offline-spatial',
            spatialUnitLevel: 'Offline Quartiere',
          };
        else
          host.currentGeoresourceDataset = {
            georesourceId: 'offline-geo',
            datasetName: 'Offline Orte',
          };
        host.editForm.controls.periodOfValidity.controls.startDate.setValue('2026-01-01');
      }
      expect(host.assistantTarget.validate()).toEqual([]);
      fixture = TestBed.createComponent(ImportAssistantComponent);
      fixture.componentRef.setInput('target', host.assistantTarget);
      assistant = fixture.componentInstance;
      http = TestBed.inject(HttpTestingController);
      fixture.detectChanges();
    });
    afterEach(() => {
      fixture?.destroy();
      http
        ?.match((request) => request.method === 'DELETE')
        .forEach((request) => request.flush(null));
      http?.verify({ ignoreCancelled: true });
    });

    async function analyse(format = cases[0]): Promise<void> {
      const name =
        format.name === 'table'
          ? dialog === 'indicator-update'
            ? 'Tabelle_Zeitreihe_zu_Indikator'
            : 'Tabelle_XY_Koordinate_zu_Punkt'
          : format.name;
      assistant.format = format.mime;
      assistant.converter = TestBed.inject(
        KommonitorImporterHelperService
      ).availableConverters.find(
        (item) => item.name === name && item.mimeTypes.includes(format.mime)
      );
      if (format.source) {
        assistant.sourceType = {
          type: format.source,
          parameters: [{ name: 'url', mandatory: true }],
        };
        assistant.selectSource();
        assistant.sourceParameters = {
          url: 'https://example.invalid/collections/test',
          bboxType: 'literal',
          bbox: '6,50,8,52',
        };
      } else
        assistant.selectFile({
          target: { files: [new File(['synthetic HTTP boundary'], format.file!)] },
        } as unknown as Event);
      await assistant.analyse();
      expect(assistant.error).toBe('');
      const request = http.expectOne('/importer/analysis');
      const selected = assistant.converter!.name;
      expect(selected).toBe(
        format.name === 'table'
          ? dialog === 'indicator-update'
            ? 'Tabelle_Zeitreihe_zu_Indikator'
            : 'Tabelle_XY_Koordinate_zu_Punkt'
          : format.name
      );
      if (format.source) expect(request.request.body.dataSource.type).toBe(format.source);
      else expect(request.request.body).toBeInstanceOf(FormData);
      request.flush({
        analysisId: 'offline-session',
        expiresAt: '2099-01-01T00:00:00Z',
        source: {
          dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'owner-snapshot' }] },
        },
        mimeType: format.mime,
        encoding: 'UTF-8',
        selectedStructure: 'Daten',
        structures: [
          {
            name: 'Daten',
            rowCount: 1,
            columns: ['ID', 'NAME', 'VALUE', 'TIME'].map((name) => ({
              name,
              type: 'string',
              examples: [],
              nullable: false,
            })),
          },
        ],
        sampleRows: [],
        suggestions: ['KEY', 'NAME', 'VALUE', 'TIME'].map((role, index) => ({
          role,
          column: ['ID', 'NAME', 'VALUE', 'TIME'][index],
          reason: 'fixture',
          confidence: 'NAME',
        })),
        findings: [],
        crs: 'EPSG:4326',
        crsReason: 'fixture',
        geometryTypes: ['Polygon'],
        truncated: false,
      });
      fixture.detectChanges();
    }
    function preview(): any {
      assistant.crsConfirmed = true;
      assistant.preview();
      const request = http.expectOne('/importer/analysis/offline-session/preview');
      request.flush({
        analysisId: 'offline-session',
        configurationFingerprint: 'server-fixture',
        source: {
          dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'owner-snapshot' }] },
        },
        rows: [],
        featureCollection: { type: 'FeatureCollection', features: [] },
        outputCrs: 'EPSG:4326',
        findings: [],
        truncated: false,
        checkedRows: 1,
      });
      fixture.detectChanges();
      return request.request.body;
    }
    async function dryRun(): Promise<any> {
      const pending = assistant.dryRun();
      const request = http.expectOne('/importer/' + route);
      expect(request.request.method).toBe('POST');
      expect(request.request.body.dryRun).toBe(true);
      request.flush({ errors: [] });
      await pending;
      fixture.detectChanges();
      return request.request.body;
    }

    it.each(cases)(
      'keeps the $name / $mime contract through preview, confirmation and existing writer',
      async (format) => {
        await analyse(format);
        if (dialog !== 'indicator-update') {
          assistant.preview();
          http.expectNone('/importer/analysis/offline-session/preview');
          expect(assistant.error).toContain('Koordinatenreferenzsystem');
        }
        const previewBody = preview();
        expect(previewBody.target).toEqual({
          resourceType: dialog.startsWith('spatial')
            ? 'SPATIAL_UNIT'
            : dialog.startsWith('geo')
              ? 'GEORESOURCE'
              : 'INDICATOR',
          resourceId: dialog.endsWith('add')
            ? null
            : dialog === 'indicator-update'
              ? 'offline-indicator'
              : dialog === 'spatial-update'
                ? 'offline-spatial'
                : 'offline-geo',
          spatialUnitId: dialog === 'indicator-update' ? 'offline-spatial' : null,
        });
        const dryBody = await dryRun();
        expect(dryBody.converter).toEqual(previewBody.converter);
        expect(dryBody.propertyMapping).toEqual(
          previewBody.indicatorPropertyMapping ?? previewBody.spatialPropertyMapping
        );
        expect(dryBody.dataSource).toEqual({
          type: 'FILE',
          parameters: [{ name: 'NAME', value: 'owner-snapshot' }],
        });
        const snapshot: any = host.assistantTarget.snapshot();
        expect(dryBody[bodyKey]).toEqual(snapshot.body ?? snapshot);
        if (snapshot.id) expect(Object.values(dryBody)).toContain(snapshot.id);
        expect(assistant.canImport).toBe(false);
        http.expectNone('/importer/' + route);
        const confirmation = fixture.nativeElement.querySelector(
          '.assistant-confirm input'
        ) as HTMLInputElement;
        confirmation.click();
        await fixture.whenStable();
        fixture.detectChanges();
        expect(assistant.canImport).toBe(true);
        const pending = assistant.import();
        const final = http.expectOne('/importer/' + route);
        expect(final.request.body).toEqual({ ...dryBody, dryRun: false });
        final.flush({ errors: [], importedFeatures: ['001'] });
        await pending;
        await assistant.import();
        http.expectNone('/importer/' + route);
        expect(assistant.state.outcome).toBe('success');
      }
    );

    if (dialog !== 'indicator-update') {
      const publicationMessage =
        'Data commit completed; OGC publication failed. Do not repeat creation. Reconcile with PUT /private-catalog-path using the existing permissions and isPublic value.';
      it.each([
        { status: 503, code: 503, message: publicationMessage, outcome: 'publicationFailed' },
        { status: 503, code: 503, message: 'Service unavailable', outcome: 'unknown' },
        { status: 500, code: 500, message: publicationMessage, outcome: 'unknown' },
      ])('describes the final publication response as $outcome', async (response) => {
        await analyse();
        preview();
        const dryBody = await dryRun();
        assistant.state.confirmed = true;
        const completed = jest.spyOn(assistant.completed, 'emit');
        const pending = assistant.import();
        const final = http.expectOne('/importer/' + route);
        expect(final.request.body).toEqual({ ...dryBody, dryRun: false });
        final.flush(
          { code: response.code, message: response.message },
          { status: response.status, statusText: 'Import error' }
        );
        await pending;
        fixture.detectChanges();

        expect(assistant.state.outcome).toBe(response.outcome);
        expect(assistant.canImport).toBe(false);
        expect(completed).not.toHaveBeenCalled();
        expect(fixture.nativeElement.textContent).not.toContain('/private-catalog-path');
        if (response.outcome === 'publicationFailed') {
          expect(fixture.nativeElement.textContent).toContain(
            'Daten gespeichert, Veröffentlichung fehlgeschlagen'
          );
          expect(fixture.nativeElement.textContent).not.toContain('Importausgang unbekannt');
          expect(fixture.nativeElement.textContent).not.toContain('0 übernommene Objekte gemeldet');
        } else {
          expect(assistant.error).toContain('Importausgang ist unbekannt');
        }
        await assistant.import();
        http.expectNone('/importer/' + route);
        fixture.destroy();
        if (response.outcome === 'publicationFailed') {
          http.expectOne({ method: 'DELETE', url: '/importer/analysis/offline-session' }).flush(null);
        } else {
          http.expectNone((request) => request.method === 'DELETE');
        }
      });
    }

    it('revokes the checked configuration when the existing target changes', async () => {
      await analyse();
      preview();
      await dryRun();
      assistant.state.confirmed = true;
      if (host.addForm) host.addForm.controls.security.controls.isPublic.setValue(true);
      else if (dialog === 'indicator-update')
        host.targetSpatialUnitMetadata = { spatialUnitId: 'other', spatialUnitLevel: 'Other' };
      else host.editForm.controls.periodOfValidity.controls.startDate.setValue('2026-02-01');
      fixture.detectChanges();
      expect(assistant.canImport).toBe(false);
      await assistant.import();
      http.expectNone('/importer/' + route);
    });

    it('retains source and mappings through the actual expert form and requires a new check', async () => {
      await analyse();
      preview();
      await dryRun();
      const file = assistant.file;
      assistant.toggleExpert();
      assistant.toggleExpert();
      expect(assistant.file).toBe(file);
      expect(assistant.keyColumn).toBe('ID');
      expect(assistant.isIndicator ? assistant.valueColumn : assistant.nameColumn).toBe(
        assistant.isIndicator ? 'VALUE' : 'NAME'
      );
      expect(assistant.state.dryRun).toBeUndefined();
      await assistant.import();
      http.expectNone('/importer/' + route);
    });

    it('transfers changed source, schema, parameters and mapping repeatedly through the actual expert adapter', () => {
      const helper = TestBed.inject(KommonitorImporterHelperService);
      const converter = {
        ...helper.availableConverters[0],
        schemas: ['first', 'second'],
        parameters: [
          { name: 'CRS', mandatory: false },
          { name: 'option', mandatory: false },
        ],
      };
      helper.availableConverters = [converter];
      assistant.converter = converter;
      assistant.format = converter.mimeTypes[0];
      assistant.schema = 'first';
      assistant.crs = 'EPSG:4326';
      assistant.converterParameters = { option: 'guided' };
      assistant.encoding = 'UTF-8';
      assistant.file = new File(['fixture'], 'first.csv');
      assistant.keyColumn = 'guided-id';
      assistant.nameColumn = 'guided-name';
      assistant.valueColumn = 'guided-value';
      assistant.timestamp = '2026-01-01';
      const snapshot = host.assistantTarget.snapshot();
      for (let round = 0; round < 2; round++) {
        assistant.toggleExpert();
        const form = host.importerForm ?? host.editForm;
        expect(form.controls.converter.value.name).toBe(converter.name);
        expect(form.controls.schema.value).toBe(round ? 'second' : 'first');
        expect(form.controls.converterParameters.controls.option.value).toBe(
          round ? 'guided-again' : 'guided'
        );
        expect(form.controls.converterParameters.controls.CRS.value).toBe(round ? '' : 'EPSG:4326');
        form.controls.schema.setValue('second');
        form.controls.converterParameters.patchValue({ CRS: 'EPSG:25832', option: 'expert' });
        const id = form.controls.idProperty ?? form.controls.spatialUnitRefKeyProperty;
        id.setValue('expert-id');
        if (dialog === 'indicator-update') {
          form.controls.timeseriesMappings.setValue([
            { indicatorValueProperty: 'expert-value', timestampProperty: 'expert-time' },
          ]);
          form.controls.keepMissingValues.setValue(false);
        } else {
          form.controls.nameProperty.setValue('expert-name');
          form.controls.validStartDateProperty.setValue('start');
          form.controls.validEndDateProperty.setValue('end');
          form.controls.keepAttributes.setValue(false);
          host.attributeMappings_adminView = [
            { sourceName: 'source', destinationName: 'destination', dataType: 'STRING' },
          ];
        }
        const file = new File(['changed'], 'second.csv');
        (
          host.addForm?.controls.data.controls.selectedFile ?? host.editForm.controls.selectedFile
        ).setValue(file);
        assistant.toggleExpert();
        expect(assistant.file).toBe(file);
        expect(assistant.keyColumn).toBe('expert-id');
        expect(assistant.schema).toBe('second');
        expect(assistant.crs).toBe('EPSG:25832');
        expect(assistant.converterParameters.option).toBe('expert');
        expect(assistant.encoding).toBe('UTF-8');
        if (dialog === 'indicator-update') {
          expect(assistant.valueColumn).toBe('expert-value');
          expect(assistant.timeColumn).toBe('expert-time');
          expect(assistant.keepMissing).toBe(false);
        } else {
          expect(assistant.nameColumn).toBe('expert-name');
          expect(assistant.validStartColumn).toBe('start');
          expect(assistant.validEndColumn).toBe('end');
          expect(assistant.keepAttributes).toBe(false);
          expect(assistant.attributeMappings).toEqual([
            { sourceName: 'source', destinationName: 'destination', dataType: 'STRING' },
          ]);
        }
        expect(host.assistantTarget.snapshot()).toEqual(snapshot);
        assistant.converterParameters.option = 'guided-again';
        assistant.crs = '';
      }
    });

    it.each(['literal', 'ref'])(
      'retains and edits the OGC %s filter in both directions',
      (bboxType) => {
        const source = {
          type: 'OGCAPI_FEATURES',
          parameters: ['url', 'bboxType', 'bbox'].map((name) => ({ name, mandatory: true })),
        };
        assistant.sourceType = source;
        assistant.sourceParameters = {
          url: 'https://example.invalid/collections/test',
          bboxType,
          bbox: bboxType === 'ref' ? 'unit-a' : '6,50,8,52',
        };
        assistant.toggleExpert();
        const form = host.importerForm ?? host.editForm;
        if (host.importerForm) {
          expect(form.controls.bboxType.value).toBe(bboxType);
          if (bboxType === 'ref') form.controls.bboxRefSpatialUnitId.setValue('unit-b');
          else form.controls.bbox.patchValue({ minx: '7', miny: '49', maxx: '9', maxy: '51' });
        } else
          form.controls.datasourceTypeParameters.controls.bbox.setValue(
            bboxType === 'ref' ? 'unit-b' : '7,49,9,51'
          );
        assistant.toggleExpert();
        expect(assistant.sourceParameters).toMatchObject({
          bboxType,
          bbox: bboxType === 'ref' ? 'unit-b' : '7,49,9,51',
        });
        assistant.toggleExpert();
        assistant.toggleExpert();
        expect(assistant.sourceParameters.bbox).toBe(bboxType === 'ref' ? 'unit-b' : '7,49,9,51');
      }
    );

    it('preserves an explicitly cleared expert MIME through repeated switches and blocks analysis until a format is selected', async () => {
      const helper = TestBed.inject(KommonitorImporterHelperService);
      assistant.converter = helper.availableConverters[0];
      assistant.format = assistant.converter.mimeTypes[0];
      assistant.file = new File(['fixture'], 'source.csv');
      assistant.toggleExpert();
      const form = host.importerForm ?? host.editForm;
      form.controls.mimeType.setValue('');
      assistant.toggleExpert();
      expect(assistant.format).toBe('');
      await assistant.analyse();
      http.expectNone('/importer/analysis');
      expect(assistant.state.analysis).toBeUndefined();
      expect(assistant.error).not.toBe('');
      assistant.toggleExpert();
      expect(form.controls.mimeType.value).toBe('');
      assistant.toggleExpert();
      expect(assistant.format).toBe('');
    });

    it('transfers an HTTP address and the return to a file through the actual expert fields', () => {
      const source = { type: 'HTTP', parameters: [{ name: 'url', mandatory: true }] };
      assistant.sourceType = source;
      assistant.sourceParameters = { url: 'https://example.invalid/first' };
      assistant.toggleExpert();
      const form = host.importerForm ?? host.editForm;
      expect(form.controls.datasourceTypeParameters.controls.url.value).toBe(
        'https://example.invalid/first'
      );
      form.controls.datasourceTypeParameters.controls.url.setValue(
        'https://example.invalid/second'
      );
      assistant.toggleExpert();
      expect(assistant.sourceParameters).toEqual({ url: 'https://example.invalid/second' });
      assistant.toggleExpert();
      form.controls.datasourceType.setValue({ type: 'FILE', parameters: [] });
      const file = new File(['fixture'], 'replacement.csv');
      (
        host.addForm?.controls.data.controls.selectedFile ?? host.editForm.controls.selectedFile
      ).setValue(file);
      assistant.toggleExpert();
      expect(assistant.sourceType?.type).toBe('FILE');
      expect(assistant.file).toBe(file);
    });

    it('blocks the existing writer when target metadata or target selection is missing', async () => {
      await analyse();
      preview();
      if (host.addForm) host.metadataForm.controls.description.setValue('');
      else if (dialog === 'indicator-update') host.targetSpatialUnitMetadata = undefined;
      else if (dialog === 'spatial-update') host.currentSpatialUnitDataset = null;
      else host.currentGeoresourceDataset = undefined;
      await assistant.dryRun();
      http.expectNone('/importer/' + route);
      expect(assistant.error).not.toBe('');
      expect(assistant.canImport).toBe(false);
    });
    it('blocks the existing writer after an explicit target access refusal', async () => {
      await analyse();
      assistant.crsConfirmed = true;
      assistant.preview();
      http
        .expectOne('/importer/analysis/offline-session/preview')
        .flush({ message: 'Access denied' }, { status: 403, statusText: 'Forbidden' });
      await assistant.dryRun();
      http.expectNone('/importer/' + route);
      expect(assistant.canImport).toBe(false);
    });
    if (dialog === 'indicator-update') {
      it('keeps distinct aggregation target names and IDs and blocks writing on a failed backend reference lookup', async () => {
        const metadata = {
          ...host.currentIndicatorDataset,
          permissions: ['existing-editor'],
          ownerId: 'owner',
          isPublic: false,
        };
        TestBed.inject(IndicatorMetadataStoreService).getIndicatorMetadataById = () => metadata;
        host.spatialUnitStore.availableSpatialUnits = [
          { spatialUnitId: 'target-distinct-id', spatialUnitLevel: 'Different readable name' },
        ];
        fixture.componentRef.setInput('route', 'aggregation');
        fixture.componentRef.setInput('aggregationChoices', host.assistantChoices);
        await analyse();
        assistant.aggregationRows = [
          { targetId: 'target-distinct-id', key: 'NAME', function: 'SUM' },
        ];
        fixture.detectChanges();
        assistant.preview();
        const request = http.expectOne('/importer/analysis/offline-session/preview');
        expect(assistant.aggregationRows[0].targetId).toBe('target-distinct-id');
        expect(request.request.body.aggregations[0].indicatorPutBody.applicableSpatialUnit).toBe(
          'Different readable name'
        );
        request.flush(
          { code: 'UNKNOWN_SPATIAL_UNIT', message: 'Target reference lookup failed' },
          { status: 422, statusText: 'Unprocessable Entity' }
        );
        await assistant.dryRun();
        assistant.state.confirmed = true;
        await assistant.import();
        expect(assistant.state.preview).toBeUndefined();
        expect(assistant.canImport).toBe(false);
        http.expectNone('/importer/indicators/update');
      });
      it('sends identical complete aggregation definitions through the actual parent and helper HTTP writer', async () => {
        const metadata = {
          ...host.currentIndicatorDataset,
          permissions: ['existing-editor'],
          isPublic: false,
          applicableSpatialUnits: [
            {
              spatialUnitId: 'target-a',
              permissions: ['role-a'],
              ownerId: 'owner-a',
              isPublic: false,
            },
            {
              spatialUnitId: 'target-b',
              permissions: ['role-b'],
              ownerId: 'owner-b',
              isPublic: true,
            },
          ],
        };
        host.currentIndicatorDataset = metadata;
        TestBed.inject(IndicatorMetadataStoreService).getIndicatorMetadataById = () => metadata;
        host.spatialUnitStore.availableSpatialUnits = [
          { spatialUnitId: 'target-a', spatialUnitLevel: 'Districts' },
          { spatialUnitId: 'target-b', spatialUnitLevel: 'Cities' },
        ];
        fixture.componentRef.setInput('route', 'aggregation');
        fixture.componentRef.setInput('aggregationChoices', host.assistantChoices);
        await analyse();
        assistant.aggregationRows = [
          { targetId: 'target-a', key: 'NAME', function: 'SUM' },
          { targetId: 'target-b', key: 'TIME', function: 'MEDIAN' },
        ];
        fixture.detectChanges();
        assistant.preview();
        const previewRequest = http.expectOne('/importer/analysis/offline-session/preview');
        const definitions = previewRequest.request.body.aggregations;
        expect(definitions.map((item: any) => item.indicatorPutBody)).toEqual([
          expect.objectContaining({
            applicableSpatialUnit: 'Districts',
            permissions: ['role-a'],
            ownerId: 'owner-a',
            isPublic: false,
          }),
          expect.objectContaining({
            applicableSpatialUnit: 'Cities',
            permissions: ['role-b'],
            ownerId: 'owner-b',
            isPublic: true,
          }),
        ]);
        previewRequest.flush({
          analysisId: 'offline-session',
          configurationFingerprint: 'server-aggregates',
          source: {
            dataSource: {
              type: 'FILE',
              parameters: [{ name: 'NAME', value: 'checked-aggregate-source' }],
            },
          },
          rows: [],
          featureCollection: { type: 'FeatureCollection', features: [] },
          outputCrs: 'EPSG:4326',
          findings: [],
          checkedRows: 2,
          truncated: false,
          aggregations: definitions.map((item: any, index: number) => ({
            target: {
              resourceType: 'INDICATOR',
              resourceId: 'offline-indicator',
              spatialUnitId: ['target-a', 'target-b'][index],
            },
            aggregateFunction: item.aggregateFunction,
            spatialReferenceKeyProperty: item.spatialReferenceKeyProperty,
            rows: [],
            findings: [],
            checkedRows: 2,
            totalRows: 1,
            truncated: false,
          })),
        });
        fixture.detectChanges();
        const response = {
          errors: [],
          importedFeatures: ['001'],
          importedAggregations: [
            { spatialUnit: 'Districts', importedFeatures: ['01'] },
            { spatialUnit: 'Cities', importedFeatures: ['001'] },
          ],
        };
        const dryPending = assistant.dryRun();
        const dry = http.expectOne('/importer/indicators/update');
        expect(dry.request.body.aggregations).toEqual(definitions);
        expect(dry.request.body.indicatorId).toBe('offline-indicator');
        expect(dry.request.body.dataSource.parameters[0].value).toBe('checked-aggregate-source');
        dry.flush(response);
        await dryPending;
        assistant.state.confirmed = true;
        const finalPending = assistant.import();
        const final = http.expectOne('/importer/indicators/update');
        expect(final.request.body).toEqual({ ...dry.request.body, dryRun: false });
        final.flush({
          ...response,
          importedAggregations: [response.importedAggregations[0]],
          errors: ['monitor city failed'],
        });
        await finalPending;
        expect(assistant.state.outcome).toBe('partial');
        expect(assistant.state.result?.errors).toContain('monitor city failed');
        await assistant.import();
        http.expectNone('/importer/indicators/update');
      });
    }
    if (dialog.endsWith('add')) {
      it('uses complete existing POST metadata and rights and appends the selected hierarchy', async () => {
        host.roleGrid = { getSelectedRoleIds: () => ['existing-editor-role'] };
        if (dialog === 'spatial-add') {
          host.allHierarchies = [
            {
              hierarchyId: 'h-existing',
              name: 'Existing',
              members: [{ spatialUnitId: 'parent-unit', hierarchyLevel: 0 }],
            },
          ];
          host.addForm.controls.metadata.controls.hierarchyAssignments.push(
            buildAssignmentRow({ hierarchyId: 'h-existing' })
          );
        }
        await analyse();
        preview();
        const body = (await dryRun())[bodyKey];
        expect(body.ownerId).toBe('offline-owner');
        expect(body.permissions).toEqual(['existing-editor-role']);
        expect(body.metadata.description).toBe('Offline fixture');
        expect(body.periodOfValidity.startDate).toBe('2026-01-01');
        if (dialog === 'spatial-add')
          expect(body.hierarchies).toEqual([
            { hierarchyId: 'h-existing', nextUpperSpatialUnitId: 'parent-unit' },
          ]);
        else expect(body.topicReference).toBe('offline-topic');
      });
    }
  });
}
