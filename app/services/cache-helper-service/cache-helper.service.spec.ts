import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';

import { CacheHelperServiceService } from './cache-helper.service';
import { AuthService } from 'services/auth-service/auth.service';

const API = 'http://dm/';
const LAST_MOD_URL = API + 'management/public/database/last-modification';
const SPATIAL_UNITS_URL = API + 'management/spatial-units';

/** Lets the chained awaits inside the service run up to the next HTTP request. */
const flushMicrotasks = () => new Promise((resolve) => setTimeout(resolve));

describe('CacheHelperServiceService', () => {
  let service: CacheHelperServiceService;
  let http: HttpTestingController;
  let previousEnv: any;

  beforeEach(() => {
    previousEnv = (window as any).__env;
    (window as any).__env = {
      ...previousEnv,
      apiUrl: API,
      basePath: 'management',
      localStoragePrefix: 'spec',
      keycloakKomMonitorAdminRoleName: 'kommonitor-creator',
    };
    localStorage.clear();

    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    (TestBed.inject(AuthService) as any).auth = {
      authenticated: true,
      tokenParsed: { iss: 'synthetic', sub: 'default' },
    };
    service = TestBed.inject(CacheHelperServiceService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
    (window as any).__env = previousEnv;
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('purges filled legacy role-key metadata before a denied person or anonymous reader can reuse it', async () => {
    TestBed.resetTestingModule();
    const roles = ['kommonitor-viewer'];
    const legacyKeys = [
      'accessControl',
      'topics',
      'spatialUnits',
      'georesources',
      'indicators',
      'services',
    ].flatMap((resource) =>
      ['metadata', 'timestamp'].map(
        (kind) => `spec_lastModification_${resource}_${kind}_${JSON.stringify(roles)}`
      )
    );
    legacyKeys.forEach((key) =>
      localStorage.setItem(
        key,
        JSON.stringify(key.includes('_metadata_') ? [{ name: 'legacy-private-P02' }] : 't1')
      )
    );
    const preferences = {
      spec_layerState: '{"legendOpen":true}',
      spec_language: 'en',
      otherApp_lastModification_indicators_metadata_public: '["unrelated"]',
    };
    Object.entries(preferences).forEach(([key, value]) => localStorage.setItem(key, value));
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting()],
    });
    const auth = TestBed.inject(AuthService);
    (auth as any).auth = {
      authenticated: true,
      tokenParsed: { iss: 'fixture', sub: 'P05' },
      logout: jest.fn(),
    };
    service = TestBed.inject(CacheHelperServiceService);
    http = TestBed.inject(HttpTestingController);
    legacyKeys.forEach((key) => expect(localStorage.getItem(key)).toBeNull());
    const denied = service.fetchIndicatorsMetadata(roles);
    const result = denied.then(
      () => 'cached',
      () => 'denied'
    );
    http.expectOne(LAST_MOD_URL).flush({ indicators: 't1' });
    await flushMicrotasks();
    http
      .expectOne(API + 'management/indicators')
      .flush({}, { status: 403, statusText: 'Forbidden' });
    expect(await result).toBe('denied');
    auth.logout();
    const anonymous = service.fetchIndicatorsMetadata(undefined);
    http.expectOne(LAST_MOD_URL).flush({ indicators: 't1' });
    await flushMicrotasks();
    http.expectOne(API + 'management/public/indicators').flush([]);
    expect(await anonymous).toEqual([]);
    legacyKeys.forEach((key) => expect(localStorage.getItem(key)).toBeNull());
    Object.entries(preferences).forEach(([key, value]) =>
      expect(localStorage.getItem(key)).toBe(value)
    );
  });

  it('PERSON-01 fetches the next person with the same roles from the server', async () => {
    const adapter = { authenticated: true, tokenParsed: { iss: 'synthetic', sub: 'P02' } };
    (TestBed.inject(AuthService) as any).auth = adapter;
    const roles = ['kommonitor-viewer'];
    const first = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush([{ spatialUnitLevel: 'Private P02' }]);
    await first;
    adapter.tokenParsed.sub = 'P05';
    const next = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    await flushMicrotasks();
    const requests = http.match(SPATIAL_UNITS_URL);
    requests.forEach((request) => request.flush([], { status: 403, statusText: 'Forbidden' }));
    const outcome = await next.then(
      () => 'cached',
      () => 'denied'
    );
    expect(outcome).toBe('denied');
    expect(requests).toHaveLength(1);
    expect(Object.values(localStorage).join('')).not.toContain('Private P02');
  });

  it('rejects a late old response and never caches it for a returning person', async () => {
    const adapter = { authenticated: true, tokenParsed: { iss: 'fixture', sub: 'P02' } };
    const auth = TestBed.inject(AuthService);
    (auth as any).auth = adapter;
    const old = service.fetchSpatialUnitsMetadata(['viewer']);
    const observed = old.then(
      () => false,
      () => true
    );
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    await flushMicrotasks();
    const pending = http.expectOne(SPATIAL_UNITS_URL);
    adapter.tokenParsed.sub = 'P05';
    auth.getAuthorizationContext();
    adapter.tokenParsed.sub = 'P02';
    auth.getAuthorizationContext();
    pending.flush([{ spatialUnitLevel: 'old-private' }]);
    expect(await observed).toBe(true);
    const fresh = service.fetchSpatialUnitsMetadata(['viewer']);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush([{ spatialUnitLevel: 'fresh' }]);
    expect((await fresh)[0].spatialUnitLevel).toBe('fresh');
    expect(localStorage.length).toBe(0);
  });

  it('invalidates metadata when the server signals access-control narrowing', async () => {
    const first = service.fetchSpatialUnitsMetadata(['viewer']);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1', 'access-control': 'a1' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush([{ spatialUnitLevel: 'allowed' }]);
    await first;
    const narrowed = service.fetchSpatialUnitsMetadata(['viewer']);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1', 'access-control': 'a2' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush([]);
    expect(await narrowed).toEqual([]);
  });

  it('shares one last-modification request between concurrent callers', async () => {
    const first = service.fetchLastDatabaseModificationObject();
    const second = service.fetchLastDatabaseModificationObject();

    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    await Promise.all([first, second]);

    expect(service.lastDatabaseModificationInfo?.['spatial-units']).toBe('t1');
  });

  it('refetches a resource list once the server reports a newer modification', async () => {
    const roles = ['kommonitor-creator'];

    // First load: nothing cached, so the list comes from the server.
    const initial = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush([{ spatialUnitLevel: 'Testquartiere' }]);
    expect((await initial).map((unit) => unit.spatialUnitLevel)).toEqual(['Testquartiere']);

    // Unchanged timestamp: served from localStorage, no list request.
    const cached = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    expect((await cached).map((unit) => unit.spatialUnitLevel)).toEqual(['Testquartiere']);

    // A spatial unit was registered: the new timestamp forces a server fetch.
    const refreshed = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't2' });
    await flushMicrotasks();
    http
      .expectOne(SPATIAL_UNITS_URL)
      .flush([{ spatialUnitLevel: 'Testquartiere 2' }, { spatialUnitLevel: 'Testquartiere' }]);
    expect((await refreshed).map((unit) => unit.spatialUnitLevel)).toEqual([
      'Testquartiere 2',
      'Testquartiere',
    ]);
  });

  it('refetches after a failed list request instead of serving the old list as current', async () => {
    const roles = ['kommonitor-creator'];
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    const initial = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't1' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush([{ spatialUnitLevel: 'Alt' }]);
    await initial;

    // The list changed (t2), but fetching it fails.
    const failed = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't2' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush(null, { status: 503, statusText: 'Unavailable' });
    await expect(failed).rejects.toBeTruthy();

    // Still t2: the cache must not pair it with the old list.
    const retried = service.fetchSpatialUnitsMetadata(roles);
    http.expectOne(LAST_MOD_URL).flush({ 'spatial-units': 't2' });
    await flushMicrotasks();
    http.expectOne(SPATIAL_UNITS_URL).flush([{ spatialUnitLevel: 'Neu' }]);
    expect((await retried).map((unit) => unit.spatialUnitLevel)).toEqual(['Neu']);
    jest.restoreAllMocks();
  });

  it('invalidates one resource cache at a time, with all its role variants', () => {
    const keys = [
      'spec_lastModification_spatialUnits_timestamp_kommonitor-creator',
      'spec_lastModification_spatialUnits_metadata_public',
      'spec_lastModification_topics_metadata_kommonitor-creator',
      'spec_lastModification_indicators_metadata_public',
    ];
    keys.forEach((key) => localStorage.setItem(key, '"x"'));

    service.invalidateSpatialUnitsCache();
    expect(keys.filter((key) => localStorage.getItem(key) !== null)).toEqual([keys[2], keys[3]]);

    service.invalidateTopicsCache();
    expect(keys.filter((key) => localStorage.getItem(key) !== null)).toEqual([keys[3]]);
  });
});
