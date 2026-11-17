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
