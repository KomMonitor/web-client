import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { Feature } from 'geojson';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { SpatialAccessGrantApiService } from './spatial-access-grant-api.service';

describe('grant map geometry API', () => {
  let api: SpatialAccessGrantApiService;
  let http: HttpTestingController;
  const polygon = (id = '001', date = '2026-01-01', longitude = 9): Feature => ({
    type: 'Feature',
    id: 'physical-record',
    properties: { CODE: id, TITLE: 'Centre', FROM: date },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [longitude, 51],
          [longitude + 0.01, 51],
          [longitude + 0.01, 51.01],
          [longitude, 51],
        ],
      ],
    },
  });
  const collection = (features = [polygon()], name = 'urn:ogc:def:crs:EPSG::4326') => ({
    type: 'FeatureCollection',
    crs: { type: 'name', properties: { name } },
    features,
  });
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EnvConfigService,
          useValue: {
            baseUrlToKomMonitorDataAPI: 'http://dm/management',
            FEATURE_ID_PROPERTY_NAME: 'CODE',
            FEATURE_NAME_PROPERTY_NAME: 'TITLE',
            VALID_START_DATE_PROPERTY_NAME: 'FROM',
          },
        },
      ],
    });
    api = TestBed.inject(SpatialAccessGrantApiService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());

  it('requests server projection and preserves fixed longitude/latitude', async () => {
    // The fixed reference point is longitude 9, latitude 51. Source CRS belongs to the server.
    const pending = api.getMapAreas('source /');
    const request = http.expectOne(
      (req) => req.url === 'http://dm/management/spatial-units/source%20%2F/allFeatures'
    );
    expect(request.request.params.get('targetSrid')).toBe('4326');
    expect(request.request.params.get('simplifyGeometries')).toBe('medium');
    request.flush(collection());
    const areas = await pending;
    expect(areas[0].id).toBe('001');
    expect(areas[0].feature.id).toBe('001');
    expect(areas[0].feature.properties).toEqual({
      CODE: '001',
      TITLE: 'Centre',
      FROM: '2026-01-01',
    });
    expect((areas[0].feature.geometry as GeoJSON.Polygon).coordinates[0][0]).toEqual([9, 51]);
  });

  it('uses the newest date regardless of wire order and keeps business IDs equal to the unchanged list', async () => {
    const features = [
      polygon('001', '2020-01-01', 8),
      polygon('002'),
      polygon('001', '2026-01-01', 9),
      polygon('001', '2021-01-01', 7),
      polygon('0'),
    ];
    const listing = api.getAreas('level');
    const drawing = api.getMapAreas('level');
    const requests = http.match((req) => req.url.endsWith('/level/allFeatures'));
    requests.forEach((req) => req.flush(collection(features)));
    expect(requests.find((req) => !req.request.params.has('targetSrid'))).toBeDefined();
    const [list, areas] = await Promise.all([listing, drawing]);
    expect(areas.map((area) => area.id)).toEqual(list.map((area) => area.id));
    expect(areas).toHaveLength(3);
    expect((areas[0].feature.geometry as GeoJSON.Polygon).coordinates[0][0]).toEqual([9, 51]);
    expect(areas[0].feature.properties?.['FROM']).toBe('2026-01-01');
  });

  it.each([
    undefined,
    null,
    { type: 'name', properties: { name: 'EPSG:25832' } },
    { type: 'name', properties: { name: 'EPSG:999999' } },
    { type: 'name', properties: {} },
  ])('rejects missing or unprojected CRS %j', async (crs) => {
    const pending = api.getMapAreas('level');
    const assertion = expect(pending).rejects.toMatchObject({ reason: 'crs' });
    http.expectOne((req) => req.url.endsWith('/allFeatures')).flush({ ...collection(), crs });
    await assertion;
  });

  it.each([
    null,
    {
      type: 'Polygon',
      coordinates: [
        [
          [500000, 5649824],
          [500001, 5649824],
          [500001, 5649825],
          [500000, 5649824],
        ],
      ],
    },
    { type: 'Polygon', coordinates: [[[9, 51]]] },
    {
      type: 'Polygon',
      coordinates: [
        [
          [9, 51],
          [10, 51],
          [10, 52],
          [9, 52],
        ],
      ],
    },
  ])('rejects invalid geometry even if CRS claims 4326', async (geometry) => {
    const pending = api.getMapAreas('level');
    const assertion = expect(pending).rejects.toMatchObject({ reason: 'geometry' });
    http
      .expectOne((req) => req.url.endsWith('/allFeatures'))
      .flush(collection([{ ...polygon(), geometry } as Feature]));
    await assertion;
  });

  it('accepts MultiPolygon and numeric zero as a business ID', async () => {
    const feature = polygon();
    feature.properties!['CODE'] = 0;
    feature.geometry = {
      type: 'MultiPolygon',
      coordinates: [(feature.geometry as GeoJSON.Polygon).coordinates],
    };
    const pending = api.getMapAreas('level');
    http.expectOne((req) => req.url.endsWith('/allFeatures')).flush(collection([feature]));
    expect((await pending)[0].id).toBe('0');
  });

  it('propagates transformation errors rather than returning an apparently empty map', async () => {
    const pending = api.getMapAreas('level');
    const assertion = expect(pending).rejects.toMatchObject({ status: 400 });
    http
      .expectOne((req) => req.url.endsWith('/allFeatures'))
      .flush({}, { status: 400, statusText: 'Bad Request' });
    await assertion;
  });

  it('prepares 500 newest polygons from 1000 records', async () => {
    const pending = api.getMapAreas('level');
    const features = Array.from({ length: 500 }, (_, index) =>
      polygon(String(index), '2026-01-01')
    );
    const old = features.map((feature) => ({
      ...feature,
      properties: { ...feature.properties, FROM: '2020-01-01' },
    }));
    const start = performance.now();
    http
      .expectOne((req) => req.url.endsWith('/allFeatures'))
      .flush(collection([...old, ...features]));
    const areas = await pending;
    const duration = performance.now() - start;
    expect(areas).toHaveLength(500);
    expect(new Set(areas.map((area) => area.id)).size).toBe(500);
    expect(areas.every((area) => area.feature.properties?.['FROM'] === '2026-01-01')).toBe(true);
    expect(duration).toBeGreaterThanOrEqual(0);
    console.info(`M3 geometry preparation, 500 areas from 1000 records: ${duration.toFixed(2)} ms`);
  });

  it('returns an honestly empty projected collection', async () => {
    const pending = api.getMapAreas('level');
    http.expectOne((req) => req.url.endsWith('/allFeatures')).flush(collection([]));
    await expect(pending).resolves.toEqual([]);
  });
});
