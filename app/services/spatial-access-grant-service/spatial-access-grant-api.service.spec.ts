import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { SpatialAccessGrantInput } from 'models/data-management-api';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { SpatialAccessGrantApiService } from './spatial-access-grant-api.service';

describe('SpatialAccessGrantApiService', () => {
  const BASE = 'http://dm-api/management';
  const URL = `${BASE}/v1/spatial-access-grants`;
  const input: SpatialAccessGrantInput = {
    spatialUnitId: 'level',
    organizationalUnitId: 'group',
    name: 'Grant',
    featureIds: ['001'],
    georesourceIds: ['geo'],
  };
  const grant = { ...input, id: 'grant', createdAt: '2026-11-19', updatedAt: '2026-11-19' };
  let api: SpatialAccessGrantApiService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EnvConfigService,
          useValue: {
            baseUrlToKomMonitorDataAPI: BASE,
            FEATURE_ID_PROPERTY_NAME: 'CODE',
            FEATURE_NAME_PROPERTY_NAME: 'TITLE',
          },
        },
      ],
    });
    api = TestBed.inject(SpatialAccessGrantApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('lists grants at the versioned URL and encodes both optional filters', async () => {
    const pending = api.getGrants({ spatialUnitId: 'space / &', organizationalUnitId: 'group &' });
    const request = http.expectOne((r) => r.url === URL);
    expect(request.request.method).toBe('GET');
    expect(request.request.params.get('spatialUnitId')).toBe('space / &');
    expect(request.request.params.get('organizationalUnitId')).toBe('group &');
    request.flush([grant]);
    await expect(pending).resolves.toEqual([grant]);
  });

  it('omits absent filters and treats a null list as empty', async () => {
    const pending = api.getGrants();
    const request = http.expectOne(URL);
    expect(request.request.params.keys()).toEqual([]);
    request.flush(null);
    await expect(pending).resolves.toEqual([]);
  });

  it.each([401, 403, 500])('returns an empty list for read failure %s', async (status) => {
    const pending = api.getGrants();
    http.expectOne(URL).flush({}, { status, statusText: 'Failure' });
    await expect(pending).resolves.toEqual([]);
  });

  it('reads one grant on the versioned path', async () => {
    const pending = api.getGrant('grant');
    http.expectOne(`${URL}/grant`).flush(grant);
    await expect(pending).resolves.toEqual(grant);
  });

  it('returns null for an inaccessible single grant', async () => {
    const pending = api.getGrant('grant');
    http.expectOne(`${URL}/grant`).flush({}, { status: 404, statusText: 'Not Found' });
    await expect(pending).resolves.toBeNull();
  });

  it('posts the unchanged input and returns the server record', async () => {
    const pending = api.createGrant(input);
    const request = http.expectOne(URL);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual(input);
    request.flush(grant, { status: 201, statusText: 'Created' });
    await expect(pending).resolves.toEqual(grant);
  });

  it('puts reference mode without adding explicit feature IDs', async () => {
    const reference: SpatialAccessGrantInput = {
      spatialUnitId: 'level',
      organizationalUnitId: 'group',
      name: 'Reference',
      georesourceIds: ['invisible-saved'],
      referenceSpatialUnitId: 'boundary',
      referenceFeatureId: 'B1',
    };
    const pending = api.updateGrant('grant', reference);
    const request = http.expectOne(`${URL}/grant`);
    expect(request.request.method).toBe('PUT');
    expect(request.request.body).toEqual(reference);
    request.flush(grant);
    await expect(pending).resolves.toEqual(grant);
  });

  it('deletes at the versioned path and accepts 204', async () => {
    const pending = api.deleteGrant('grant');
    const request = http.expectOne(`${URL}/grant`);
    expect(request.request.method).toBe('DELETE');
    request.flush(null, { status: 204, statusText: 'No Content' });
    await expect(pending).resolves.toBeUndefined();
  });

  for (const method of ['create', 'update', 'delete'] as const) {
    it.each([400, 403, 404, 500])(
      `preserves status and server message for ${method} failure %s`,
      async (status) => {
        const pending =
          method === 'create'
            ? api.createGrant(input)
            : method === 'update'
              ? api.updateGrant('grant', input)
              : api.deleteGrant('grant');
        const error = { code: 'GRANT_ERROR', message: 'Die Freigabe enthält unzulässige Angaben.' };
        const assertion = expect(pending).rejects.toMatchObject({ status, error });
        http
          .expectOne(method === 'create' ? URL : `${URL}/grant`)
          .flush(error, { status, statusText: 'Failure' });
        await assertion;
      }
    );
  }

  it('uses the fixed versioned effective path and both required parameters', async () => {
    const pending = api.getEffectiveGrant('level', 'group');
    const request = http.expectOne((r) => r.url === `${URL}/effective`);
    expect(request.request.params.get('spatialUnitId')).toBe('level');
    expect(request.request.params.get('organizationalUnitId')).toBe('group');
    const result = { resultType: 'KEIN_LESERECHT', contributingGrantIds: [] };
    request.flush(result);
    await expect(pending).resolves.toEqual(result);
  });

  it.each([400, 403, 404, 500])('preserves preview HTTP error %s', async (status) => {
    const pending = api.getEffectiveGrant('level', 'group');
    const assertion = expect(pending).rejects.toMatchObject({ status, error: { code: 'SAFE' } });
    http
      .expectOne((r) => r.url === `${URL}/effective`)
      .flush({ code: 'SAFE' }, { status, statusText: 'Failure' });
    await assertion;
  });

  it('loads all versions on the unchanged resource path and deduplicates configured IDs', async () => {
    const pending = api.getAreas('level /');
    const request = http.expectOne(
      `${BASE}/spatial-units/level%20%2F/allFeatures?simplifyGeometries=strong`
    );
    request.flush({
      type: 'FeatureCollection',
      features: [
        { properties: { CODE: '001', TITLE: 'Mitte' } },
        { properties: { CODE: '001', TITLE: 'Alter Name' } },
        { properties: { CODE: '002', TITLE: 'Mitte' } },
        { properties: { CODE: 'historic', TITLE: 'Historisch' } },
        { properties: { CODE: 0 } },
        { properties: { TITLE: 'Missing ID' } },
        { properties: null },
      ],
    });
    await expect(pending).resolves.toEqual([
      { id: '001', name: 'Mitte (001)' },
      { id: '002', name: 'Mitte (002)' },
      { id: 'historic', name: 'Historisch (historic)' },
      { id: '0', name: '0 (0)' },
    ]);
  });

  it('deduplicates 500 areas in two versions', async () => {
    const pending = api.getAreas('level');
    const features = Array.from({ length: 500 }, (_, i) => ({
      properties: { CODE: String(i), TITLE: 'Gebiet' },
    }));
    const start = performance.now();
    http
      .expectOne((r) => r.url.endsWith('/allFeatures'))
      .flush({ type: 'FeatureCollection', features: [...features, ...features] });
    const areas = await pending;
    const duration = performance.now() - start;
    expect(areas).toHaveLength(500);
    expect(new Set(areas.map((area) => area.name)).size).toBe(500);
    expect(areas[499]).toEqual({ id: '499', name: 'Gebiet (499)' });
    console.info(`500 areas, two versions: ${duration.toFixed(2)} ms (HTTP mock and processing)`);
  });

  it('returns an empty area list on failure', async () => {
    const pending = api.getAreas('level');
    http
      .expectOne((r) => r.url.endsWith('/allFeatures'))
      .flush({}, { status: 500, statusText: 'Failure' });
    await expect(pending).resolves.toEqual([]);
  });
});
