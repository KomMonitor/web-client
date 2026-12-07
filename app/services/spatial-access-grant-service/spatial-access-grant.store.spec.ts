import { TestBed } from '@angular/core/testing';
import { SpatialAccessGrantInput, SpatialAccessGrantOverview } from 'models/data-management-api';
import { SpatialAccessGrantApiService } from './spatial-access-grant-api.service';
import { SpatialAccessGrantStore } from './spatial-access-grant.store';

describe('SpatialAccessGrantStore', () => {
  const input: SpatialAccessGrantInput = {
    spatialUnitId: 'level',
    organizationalUnitId: 'group',
    name: 'Grant',
    featureIds: [],
    georesourceIds: [],
  };
  const grant: SpatialAccessGrantOverview = {
    ...input,
    id: 'grant',
    featureIds: [],
    createdAt: 'today',
    updatedAt: 'today',
  };
  let store: SpatialAccessGrantStore;
  let api: {
    getGrants: jest.Mock;
    createGrant: jest.Mock;
    updateGrant: jest.Mock;
    deleteGrant: jest.Mock;
  };
  beforeEach(() => {
    api = {
      getGrants: jest.fn().mockResolvedValue([grant]),
      createGrant: jest.fn().mockResolvedValue(grant),
      updateGrant: jest.fn().mockResolvedValue(grant),
      deleteGrant: jest.fn().mockResolvedValue(undefined),
    };
    TestBed.configureTestingModule({
      providers: [{ provide: SpatialAccessGrantApiService, useValue: api }],
    });
    store = TestBed.inject(SpatialAccessGrantStore);
  });

  it('starts empty and tracks loading until the list arrives', async () => {
    let resolve!: (value: SpatialAccessGrantOverview[]) => void;
    api.getGrants.mockReturnValue(
      new Promise((r) => {
        resolve = r;
      })
    );
    expect(store.grants()).toEqual([]);
    expect(store.filters()).toEqual({});
    expect(store.loading()).toBe(false);
    const pending = store.reload();
    expect(store.loading()).toBe(true);
    resolve([grant]);
    await pending;
    expect(store.grants()).toEqual([grant]);
    expect(store.loading()).toBe(false);
  });

  it('copies the filter and reloads using it', async () => {
    const filter = { spatialUnitId: 'level', organizationalUnitId: 'group' };
    await store.setFilters(filter);
    filter.spatialUnitId = 'changed';
    expect(store.filters().spatialUnitId).toBe('level');
    expect(api.getGrants).toHaveBeenCalledWith({
      spatialUnitId: 'level',
      organizationalUnitId: 'group',
    });
  });

  it('ignores an old filter response and preserves loading for the latest request', async () => {
    const resolvers: ((value: SpatialAccessGrantOverview[]) => void)[] = [];
    api.getGrants.mockImplementation(() => new Promise((resolve) => resolvers.push(resolve)));
    const old = store.setFilters({ spatialUnitId: 'old' });
    const latest = store.setFilters({ spatialUnitId: 'new' });
    resolvers[0]([grant]);
    await old;
    expect(store.grants()).toEqual([]);
    expect(store.loading()).toBe(true);
    resolvers[1]([]);
    await latest;
    expect(store.grants()).toEqual([]);
    expect(store.loading()).toBe(false);
  });

  for (const method of ['createGrant', 'updateGrant', 'deleteGrant'] as const) {
    it(`reloads the active filter after ${method}, without optimistic changes`, async () => {
      await store.setFilters({ spatialUnitId: 'level' });
      api.getGrants.mockClear();
      let resolve!: (value: SpatialAccessGrantOverview[]) => void;
      api.getGrants.mockReturnValue(
        new Promise((r) => {
          resolve = r;
        })
      );
      const pending =
        method === 'createGrant'
          ? store.createGrant(input)
          : method === 'updateGrant'
            ? store.updateGrant('grant', input)
            : store.deleteGrant('grant');
      expect(api.getGrants).not.toHaveBeenCalled();
      await Promise.resolve();
      expect(api.getGrants).toHaveBeenCalledWith({ spatialUnitId: 'level' });
      expect(store.grants()).toEqual([grant]);
      resolve([]);
      await pending;
      expect(store.grants()).toEqual([]);
    });

    it(`propagates ${method} failure and keeps the current list`, async () => {
      await store.reload();
      api.getGrants.mockClear();
      const error = { status: 403, error: { message: 'Forbidden' } };
      api[method].mockRejectedValue(error);
      const pending =
        method === 'createGrant'
          ? store.createGrant(input)
          : method === 'updateGrant'
            ? store.updateGrant('grant', input)
            : store.deleteGrant('grant');
      await expect(pending).rejects.toBe(error);
      expect(api.getGrants).not.toHaveBeenCalled();
      expect(store.grants()).toEqual([grant]);
    });
  }
});
