import { HttpClient, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AuthService } from 'services/auth-service/auth.service';
import { IndicatorMetadataStoreService } from 'services/indicator-metadata-store-service/indicator-metadata-store.service';
import { SelectionStateService } from 'services/selection-state-service/selection-state.service';
import { MapService } from 'services/map-service/map.service';
import { ReportingService } from 'services/reporting-service/reporting.service';
import { ExportingService } from 'services/exporting/exporting.service';
import { SidebarStateService } from 'services/sidebar-state-service/sidebar-state.service';
import { PrivateResultAccessService } from './private-result-access.service';
import { CacheHelperServiceService } from 'services/cache-helper-service/cache-helper.service';
import { GenerateReportComponent } from 'components/ngComponents/userInterface/reporting/generate-report/generate-report.component';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import * as docx from 'docx';
import { saveAs } from 'file-saver';

jest.mock('file-saver', () => ({ saveAs: jest.fn() }));

describe('private result action boundaries with real Angular HTTP and state', () => {
  let access: PrivateResultAccessService;
  let http: HttpTestingController;
  let target: any;
  let selection: SelectionStateService;
  let store: IndicatorMetadataStoreService;
  let auth: AuthService;
  let adapter: any;
  const unit = { spatialUnitId: 'K', spatialUnitName: 'Gebiet' };
  const dataset = (id: string, marked = true): any => ({
    indicatorId: id,
    indicatorName: id,
    applicableSpatialUnits: [
      { ...unit, ...(marked ? { privateResultGeneration: 1, privateResultState: 'ACTIVE' } : {}) },
    ],
    regionalReferenceValues: [{ regionalSum: 100 }],
    geoJSON: { type: 'FeatureCollection', features: [{ properties: { ID: 'T', DATE_2020: 100 } }] },
  });
  const probe = () =>
    http.expectOne((request) => request.url.endsWith('/indicators/T/K/without-geometry'));
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: NgbActiveModal, useValue: { close: jest.fn() } },
      ],
    });
    auth = TestBed.inject(AuthService);
    adapter = {
      authenticated: true,
      token: 'synthetic-only',
      tokenParsed: { sub: 'A', iss: 'synthetic', realm_access: { roles: ['reader'] } },
    };
    auth.auth = adapter;
    auth.getAuthorizationContext();
    access = TestBed.inject(PrivateResultAccessService);
    http = TestBed.inject(HttpTestingController);
    selection = TestBed.inject(SelectionStateService);
    store = TestBed.inject(IndicatorMetadataStoreService);
    target = dataset('T');
    store.setIndicators([target, dataset('U', false)]);
    selection.selectedIndicator = target;
    selection.selectedSpatialUnit = unit;
    selection.allFeaturesSum.set(100);
  });
  afterEach(() => http.verify());

  it('rechecks a filled 100 cache with the same person and target rights, discarding only denied data', async () => {
    const publicBefore = structuredClone(store.getIndicatorMetadataById('U'));
    const context = auth.getAuthorizationContext();
    const first = access.ensureAvailable(target, unit);
    const request = probe();
    expect(request.request.headers.get('Cache-Control')).toBe('no-cache');
    request.flush([{ DATE_2020: 100 }]);
    (await first)();
    const second = access.ensureAvailable(target, unit);
    probe().flush([{ DATE_2020: 100 }]);
    (await second)();
    expect(context).toBe(auth.getAuthorizationContext());
    expect(store.getIndicatorMetadataById('U')).toEqual(publicBefore);
  });

  it('rejects source revocation while keeping independent public values and the personal context', async () => {
    const originalContext = auth.getAuthorizationContext();
    const allowed = access.ensureAvailable(target, unit);
    probe().flush([{ ID: 'T', DATE_2020: 100 }]);
    (await allowed)();
    const denied = access.ensureAvailable(target, unit);
    const rejected = expect(denied).rejects.toThrow('nicht verfügbar');
    probe().flush({}, { status: 404, statusText: 'Unavailable' });
    await rejected;
    expect(auth.getAuthorizationContext()).toBe(originalContext);
    expect(auth.getToken()).toBe('synthetic-only');
    expect(target.geoJSON).toBeUndefined();
    expect(target.regionalReferenceValues).toBeUndefined();
    expect(selection.allFeaturesSum()).toBeUndefined();
    expect(selection.indicatorDataState()).toBe('error');
    expect(store.getIndicatorMetadataById('U')?.geoJSON.features[0].properties.DATE_2020).toBe(100);
    expect(TestBed.inject(MapService).latestDiagramsUpdate).toBeNull();
  });

  it.each([403, 503])(
    'fails closed for HTTP %s and discards regional/statistical caches',
    async (status) => {
      const pending = access.ensureAvailable(target);
      const rejected = expect(pending).rejects.toThrow();
      probe().flush({}, { status, statusText: 'Unavailable' });
      await rejected;
      expect(target.geoJSON).toBeUndefined();
      expect(target.regionalReferenceValues).toBeUndefined();
    }
  );

  it.each([[], { type: 'FeatureCollection', features: [] }])(
    'accepts an authorized empty response without inventing an access failure',
    async (body) => {
      const pending = access.ensureAvailable(target);
      probe().flush(body);
      (await pending)();
      expect(target.geoJSON.features).toEqual([]);
      expect(selection.indicatorDataState()).toBe('empty');
    }
  );

  it('does not treat login HTML or an unknown JSON body as successful availability', async () => {
    const pending = access.ensureAvailable(target);
    const rejected = expect(pending).rejects.toThrow();
    probe().flush({ login: true });
    await rejected;
    expect(target.geoJSON).toBeUndefined();
  });

  it('keeps historical 100 after additional rights and changed source numbers when DM still permits the target', async () => {
    const pending = access.ensureAvailable(target);
    probe().flush([{ ID: 'additional' }, { ID: 'T', DATE_2020: 105 }]);
    (await pending)();
    expect(target.geoJSON.features[0].properties.DATE_2020).toBe(100);
  });

  it('leaves unmarked legacy resources on their existing path without a new request', async () => {
    const legacy = store.getIndicatorMetadataById('U');
    (await access.ensureAvailable(legacy))();
    http.expectNone(() => true);
    expect(legacy?.geoJSON).toBeDefined();
  });

  it('rejects a delayed availability response after a newer denial', async () => {
    const old = access.ensureAvailable(target);
    const oldRequest = probe();
    const revoked = access.ensureAvailable(target);
    const rejected = expect(revoked).rejects.toThrow();
    probe().flush({}, { status: 404, statusText: 'Unavailable' });
    await rejected;
    const oldRejected = expect(old).rejects.toThrow('geändert');
    oldRequest.flush([{ DATE_2020: 100 }]);
    await oldRejected;
    expect(target.geoJSON).toBeUndefined();
  });

  it('prevents a delayed original values reply from filling a discarded target', async () => {
    const next = jest.fn();
    const error = jest.fn();
    access
      .read(target, TestBed.inject(HttpClient).get('/synthetic-values'))
      .subscribe({ next, error });
    const delayed = http.expectOne('/synthetic-values');
    const denied = access.ensureAvailable(target);
    const rejected = expect(denied).rejects.toThrow();
    probe().flush({}, { status: 404, statusText: 'Unavailable' });
    await rejected;
    delayed.flush([{ DATE_2020: 100 }]);
    expect(next).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('rejects old personal checks after the actual AuthService generation changes', async () => {
    const pending = access.ensureAvailable(target);
    const request = probe();
    adapter.tokenParsed.sub = 'C';
    auth.getAuthorizationContext();
    const rejected = expect(pending).rejects.toThrow('geändert');
    request.flush([{ DATE_2020: 100 }]);
    await rejected;
    expect(target.geoJSON).toBeUndefined();
  });

  it('rechecks before opening a cached statistical sidebar', async () => {
    const sidebar = TestBed.inject(SidebarStateService);
    const previousPanel = sidebar.activeElement();
    expect(previousPanel).not.toBe('sidebarDiagramsCollapse');
    const pending = sidebar.toggleActive('sidebarDiagramsCollapse');
    expect(sidebar.activeElement()).toBe(previousPanel);
    probe().flush({}, { status: 404, statusText: 'Unavailable' });
    await pending;
    expect(sidebar.activeElement()).toBe(previousPanel);
    expect(selection.allFeaturesSum()).toBeUndefined();
  });

  it('removes baked images and tables of a denied report while retaining an independent section', async () => {
    const reporting = TestBed.inject(ReportingService);
    const privateSection = {
      indicatorId: 'T',
      spatialUnitName: 'Gebiet',
      indicatorAreaKeys: ['id:T'],
    };
    const publicSection = {
      indicatorId: 'U',
      spatialUnitName: 'Gebiet',
      indicatorAreaKeys: ['id:U'],
    };
    const deniedPage: any = {
      id: 1,
      templateSection: privateSection,
      generatedData: { mapImage: 'synthetic-private-100', tableData: [[100]] },
      pageElements: [{ type: 'datatable', tableData: [[100]] }],
    };
    const publicPage = {
      id: 2,
      templateSection: publicSection,
      generatedData: { tableData: [[17]] },
      pageElements: [],
    };
    reporting.selectedTemplate = { pages: [deniedPage, publicPage] };
    reporting.setValue({
      ...reporting.currentValue,
      sections: { indicators: [privateSection, publicSection], georesources: [] },
    });
    const pending = reporting.validateForDisplay();
    const rejected = expect(pending).rejects.toThrow('Freigaben konnten nicht geprüft werden');
    probe().flush({}, { status: 404, statusText: 'Unavailable' });
    http
      .expectOne((request) => request.url.endsWith('/indicators/U/K/without-geometry'))
      .flush([{ ID: 'U' }]);
    await rejected;
    expect(reporting.workingTemplate.pages).toEqual([publicPage]);
    expect(deniedPage.generatedData).toBeUndefined();
    expect(deniedPage.pageElements[0].tableData).toBeUndefined();
    expect(reporting.templateSections.indicators).toEqual([publicSection]);
  });

  it('blocks an already prepared PA download before fetching any file bytes', async () => {
    const exports = TestBed.inject(ExportingService);
    const next = jest.fn(),
      error = jest.fn();
    exports
      .downloadResult('/synthetic-prepared.zip', [{ indicator_id: 'T', spatial_unit_ids: ['K'] }])
      .subscribe({ next, error });
    probe().flush({}, { status: 404, statusText: 'Unavailable' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    http.expectNone('/synthetic-prepared.zip');
    expect(next).not.toHaveBeenCalled();
    expect(error).toHaveBeenCalledTimes(1);
  });

  it('does not restore revoked regional values from a delayed metadata response', async () => {
    const cache = TestBed.inject(CacheHelperServiceService);
    const late = cache.fetchSingleIndicatorMetadata('T');
    const request = http.expectOne((req) => req.url.endsWith('/indicators/T'));
    access.discard('T');
    request.flush(dataset('T'));
    const result = await late;
    expect(result.regionalReferenceValues).toEqual([]);
    expect(result.geoJSON).toBeUndefined();
  });

  it('strips only the discarded indicator from a delayed metadata list response', async () => {
    const cache = TestBed.inject(CacheHelperServiceService);
    const pending = cache.fetchIndicatorsMetadata(['reader']);
    http
      .expectOne((req) => req.url.endsWith('/public/database/last-modification'))
      .flush({ indicators: 'fixed', 'access-control': 'fixed' });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const request = http.expectOne((req) => req.url.endsWith('/indicators'));
    access.discard('T');
    request.flush([dataset('T'), dataset('U', false)]);
    const results = await pending;
    expect(results[0].regionalReferenceValues).toBeUndefined();
    expect(results[0].geoJSON).toBeUndefined();
    expect(results[1].geoJSON.features[0].properties.DATE_2020).toBe(100);
  });

  it('does not let a deferred selection calculation restore cleared statistics', () => {
    jest.useFakeTimers();
    try {
      selection.selectedDate = '2020';
      selection.onRemovedFeatureFromSelection([
        new Map([['T', { properties: { DATE_2020: 100 } }]]),
      ]);
      access.discard('T');
      jest.runOnlyPendingTimers();
      expect(selection.selectedFeaturesSum()).toBeUndefined();
    } finally {
      jest.useRealTimers();
    }
  });

  it('does not download a fully serialized old DOCX when a concurrent action discovers revocation', async () => {
    const reporting = TestBed.inject(ReportingService);
    const section = {
      indicatorId: 'T',
      spatialUnitName: 'Gebiet',
      pageConfig: reporting.config,
      indicatorAreaKeys: ['id:T'],
    };
    reporting.setValue({
      ...reporting.currentValue,
      sections: { indicators: [section], georesources: [] },
    });
    reporting.selectedTemplate = {
      name: 'timestamp',
      pages: [
        {
          id: 1,
          orientation: 'landscape',
          templateSection: section,
          generatedData: { tableData: [['privat', '100']] },
          pageElements: [
            {
              type: 'datatable',
              columnNames: ['Gebiet', 'Wert'],
              dimensions: { left: '10px', top: '10px', width: '400px', height: '150px' },
            },
          ],
        },
      ],
    };
    const component = TestBed.runInInjectionContext(() => new GenerateReportComponent());
    component.deviceScreenDpi = 96;
    component.pxPerMilli = 96 / 25.4;
    let release!: () => void, entered!: () => void;
    const gate = new Promise<void>((resolve) => (release = resolve));
    const serialized = new Promise<void>((resolve) => (entered = resolve));
    const serializer = jest.spyOn(docx.Packer, 'toBlob').mockImplementation(async (document) => {
      const buffer = await docx.Packer.toBuffer(document);
      const blob = new Blob([new Uint8Array(buffer)]);
      entered();
      await gate;
      return blob;
    });
    const log = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    try {
      jest.mocked(saveAs).mockClear();
      const oldDownload = component.generateReport('docx');
      probe().flush([{ ID: 'T', DATE_2020: 100 }]);
      await Promise.race([
        serialized,
        oldDownload.then(() => {
          throw new Error('Serializer was not reached. ' + JSON.stringify(log.mock.calls));
        }),
      ]);
      const newerAction = component.generateReport('pdf');
      probe().flush({}, { status: 404, statusText: 'Unavailable' });
      await newerAction;
      release();
      await oldDownload;
      expect(saveAs).not.toHaveBeenCalled();
      expect(reporting.workingTemplate.pages).toEqual([]);
    } finally {
      serializer.mockRestore();
      log.mockRestore();
    }
  });
});
