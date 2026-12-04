import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { KommonitorImporterHelperService } from './kommonitor-importer-helper.service';

describe('Existing importer catalog list and detail adapter', () => {
  let helper: KommonitorImporterHelperService;
  let http: HttpTestingController;
  async function settle() {
    for (let i = 0; i < 8; i++) await Promise.resolve();
  }
  beforeEach(() => {
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'log').mockImplementation(() => undefined);
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: EnvConfigService, useValue: { targetUrlToImporterService: '/importer/' } },
      ],
    });
    helper = TestBed.inject(KommonitorImporterHelperService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => {
    http.verify();
    jest.restoreAllMocks();
  });
  it('publishes full details atomically and excludes only the entry with failed details', async () => {
    http.expectOne('/importer/converters').flush([{ name: 'CSV Profil' }, { name: 'Defekt' }]);
    await settle();
    http.expectOne('/importer/datasourceTypes').flush([{ type: 'HTTP' }]);
    await settle();
    expect(helper.catalogState.value).toBe('loading');
    expect(helper.availableConverters).toEqual([]);
    http.expectOne('/importer/converters/CSV%20Profil').flush({
      name: 'CSV Profil',
      mimeTypes: ['text/csv'],
      encodings: ['UTF-8'],
      schemas: ['fachschema'],
      datasources: ['HTTP', 'FILE'],
      parameters: [{ name: 'Spalte', mandatory: true }],
    });
    await settle();
    expect(helper.availableConverters).toEqual([]);
    http
      .expectOne('/importer/converters/Defekt')
      .flush('missing', { status: 404, statusText: 'Not Found' });
    await settle();
    http
      .expectOne('/importer/datasourceTypes/HTTP')
      .flush({ type: 'HTTP', parameters: [{ name: 'URL', mandatory: true }] });
    await settle();
    expect(helper.catalogState.value).toBe('ready');
    expect(helper.availableConverters.map((item) => item.name)).toEqual(['CSV Profil']);
    expect(helper.availableConverters[0].parameters).toEqual([{ name: 'Spalte', mandatory: true }]);
    expect(helper.availableConverters[0].datasources).toEqual(['HTTP', 'FILE']);
    expect(helper.availableDatasourceTypes[0].parameters[0].name).toBe('URL');
    expect(helper.catalogErrors).toHaveLength(1);
    expect(helper.catalogErrors[0]).toContain('Defekt');
  });
  it('exposes a list failure and excludes a malformed detail response', async () => {
    http
      .expectOne('/importer/converters')
      .flush('offline', { status: 503, statusText: 'Unavailable' });
    await settle();
    expect(helper.catalogState.value).toBe('error');
    expect(helper.availableConverters).toEqual([]);
    const retry = helper.fetchResourcesFromImporter();
    http.expectOne('/importer/converters').flush([{ name: 'Kurzform' }]);
    await settle();
    http.expectOne('/importer/datasourceTypes').flush([{ type: 'FILE' }]);
    await settle();
    http.expectOne('/importer/converters/Kurzform').flush({ name: 'Kurzform' });
    await settle();
    http.expectOne('/importer/datasourceTypes/FILE').flush({ type: 'FILE', parameters: [] });
    await retry;
    expect(helper.availableConverters).toEqual([]);
    expect(helper.catalogErrors[0]).toContain('Kurzform');
    expect(helper.catalogState.value).toBe('ready');
  });
  it('normalizes absent parameters only after successful detail requests as the real encoder requires', async () => {
    http.expectOne('/importer/converters').flush([{ name: 'Ohne Parameter' }]);
    await settle();
    http.expectOne('/importer/datasourceTypes').flush([{ type: 'FILE' }]);
    await settle();
    http.expectOne('/importer/converters/Ohne%20Parameter').flush({
      name: 'Ohne Parameter',
      mimeTypes: ['text/csv'],
      encodings: ['UTF-8'],
      parameters: null,
      datasources: ['FILE'],
    });
    await settle();
    http.expectOne('/importer/datasourceTypes/FILE').flush({ type: 'FILE', parameters: null });
    await settle();
    expect(helper.catalogState.value).toBe('ready');
    expect(helper.catalogErrors).toEqual([]);
    expect(helper.availableConverters[0].parameters).toEqual([]);
    expect(helper.availableDatasourceTypes[0].parameters).toEqual([]);
  });
});
