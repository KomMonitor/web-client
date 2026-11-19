import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { SpatialAccessGrantStore } from 'services/spatial-access-grant-service/spatial-access-grant.store';
import { SpatialAccessGrantsAdapter } from './spatial-access-grants.adapter';
import { grant, units } from './spatial-access-grants.fixture';

describe('SpatialAccessGrantsAdapter with the real V2 store and API', () => {
  const base = '/api/v1/spatial-access-grants';
  let adapter: SpatialAccessGrantsAdapter;
  let http: HttpTestingController;
  let canManage: jest.Mock;

  beforeEach(() => {
    canManage = jest.fn().mockReturnValue(false);
    TestBed.configureTestingModule({
      providers: [
        SpatialAccessGrantsAdapter,
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EnvConfigService,
          useValue: {
            baseUrlToKomMonitorDataAPI: '/api',
            FEATURE_ID_PROPERTY_NAME: 'ID',
            FEATURE_NAME_PROPERTY_NAME: 'NAME',
          },
        },
        {
          provide: AccessControlService,
          useValue: { canManageSpatialAccessGrantsOf: canManage },
        },
      ],
    });
    adapter = TestBed.inject(SpatialAccessGrantsAdapter);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  async function loadFiltered(entry = grant()) {
    const pending = adapter.reload({ spatialUnitId: 'social', organizationalUnitId: 'child' });
    const request = http.expectOne(
      (req) => req.url === base && req.params.get('spatialUnitId') === 'social'
    );
    expect(request.request.params.get('organizationalUnitId')).toBe('child');
    request.flush([entry]);
    await pending;
  }

  it('exposes the store signals and issues exactly one request on a filter change', async () => {
    const store = TestBed.inject(SpatialAccessGrantStore);
    expect(adapter.grants).toBe(store.grants);
    expect(adapter.loading).toBe(store.loading);
    const pending = loadFiltered(
      grant({
        assignmentStatus: 'FEHLER',
        assignmentComputedAt: '2026-11-19T20:00:00Z',
        assignmentMessage: 'Assignment failed',
      })
    );
    expect(adapter.loading()).toBe(true);
    await pending;
    expect(adapter.loading()).toBe(false);
    expect(adapter.grants()).toEqual([
      grant({
        assignmentStatus: 'FEHLER',
        assignmentComputedAt: '2026-11-19T20:00:00Z',
        assignmentMessage: 'Assignment failed',
      }),
    ]);
  });

  for (const operation of ['create', 'update', 'delete'] as const) {
    it(`forwards ${operation} and waits for exactly one reload of the active filter`, async () => {
      await loadFiltered();
      const input = {
        spatialUnitId: 'social',
        organizationalUnitId: 'child',
        name: 'Updated',
        georesourceIds: ['G7'],
        referenceSpatialUnitId: 'reference',
        referenceFeatureId: 'R1',
      };
      const pending =
        operation === 'create'
          ? adapter.create(input)
          : operation === 'update'
            ? adapter.update('grant-1', input)
            : adapter.delete('grant-1');
      let finished = false;
      const completion = pending.then(() => (finished = true));
      const write = http.expectOne(operation === 'create' ? base : `${base}/grant-1`);
      expect(write.request.method).toBe(
        operation === 'create' ? 'POST' : operation === 'update' ? 'PUT' : 'DELETE'
      );
      if (operation !== 'delete') expect(write.request.body).toBe(input);
      write.flush(operation === 'delete' ? null : grant());
      await Promise.resolve();
      await Promise.resolve();
      expect(finished).toBe(false);
      expect(adapter.grants()).toEqual([grant()]);
      const reload = http.expectOne((req) => req.url === base && req.method === 'GET');
      expect(reload.request.params.get('spatialUnitId')).toBe('social');
      expect(reload.request.params.get('organizationalUnitId')).toBe('child');
      reload.flush([]);
      await completion;
      expect(finished).toBe(true);
      expect(adapter.grants()).toEqual([]);
    });

    it(`preserves ${operation} errors without reloading or changing the list`, async () => {
      await loadFiltered();
      const pending =
        operation === 'create'
          ? adapter.create(grant())
          : operation === 'update'
            ? adapter.update('grant-1', grant())
            : adapter.delete('grant-1');
      const result = expect(pending).rejects.toMatchObject({
        status: 403,
        error: { message: 'Forbidden' },
      } satisfies Partial<HttpErrorResponse>);
      http
        .expectOne(operation === 'create' ? base : `${base}/grant-1`)
        .flush({ message: 'Forbidden' }, { status: 403, statusText: 'Forbidden' });
      await result;
      http.expectNone((req) => req.method === 'GET');
      expect(adapter.grants()).toEqual([grant()]);
    });
  }

  it('loads areas through V2 and delegates both permission outcomes to AccessControlService', async () => {
    const pending = adapter.loadAreas('social');
    http.expectOne('/api/spatial-units/social/allFeatures?simplifyGeometries=strong').flush({
      type: 'FeatureCollection',
      features: [
        { properties: { ID: 'SR1', NAME: 'Mitte' } },
        { properties: { ID: 'SR1', NAME: 'Mitte alt' } },
      ],
    });
    await expect(pending).resolves.toEqual([{ id: 'SR1', name: 'Mitte (SR1)' }]);
    expect(adapter.canManage(units[0])).toBe(false);
    expect(canManage).toHaveBeenLastCalledWith(units[0]);
    canManage.mockReturnValue(true);
    expect(adapter.canManage(units[1])).toBe(true);
    expect(canManage).toHaveBeenLastCalledWith(units[1]);
  });
});
