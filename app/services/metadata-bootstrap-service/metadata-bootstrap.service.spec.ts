import { ProcessesApiService } from 'services/processes-api-service/processes-api.service';
import { ProcessCatalogStoreService } from 'services/process-catalog-store-service/process-catalog-store.service';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';

import { AccessControlService } from 'services/access-control-service/access-control.service';
import { AuthService } from 'services/auth-service/auth.service';
import { CacheHelperServiceService } from 'services/cache-helper-service/cache-helper.service';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import { IndicatorMetadataStoreService } from 'services/indicator-metadata-store-service/indicator-metadata-store.service';
import { MapErrorNotificationService } from 'services/map-error-notification-service/map-error-notification.service';
import { MetadataFilterService } from 'services/metadata-filter-service/metadata-filter.service';
import { OptionTitleTooltipService } from 'services/option-title-tooltip-service/option-title-tooltip.service';
import { ProcessScriptMetadataStoreService } from 'services/process-script-metadata-store-service/process-script-metadata-store.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { TopicHierarchyStoreService } from 'services/topic-hierarchy-store-service/topic-hierarchy-store.service';
import { TopicMetadataStoreService } from 'services/topic-metadata-store-service/topic-metadata-store.service';

import { MetadataBootstrapService, MetadataLoadingState } from './metadata-bootstrap.service';
import { SelectionStateService } from 'services/selection-state-service/selection-state.service';

/** Minimal manually-resolvable promise for controlling async timing in tests. */
function deferred<T = void>() {
  let resolve!: (value: T) => void;
  let reject!: (reason?: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('MetadataBootstrapService', () => {
  let service: MetadataBootstrapService;

  let authService: {
    authorizationContext$: any;
    getAuthorizationContext: jest.Mock;
    isAuthenticated: jest.Mock;
    loadUserProfile: jest.Mock;
    getTokenParsed: jest.Mock;
  };
  let cacheHelper: {
    init: jest.Mock;
    fetchTopicsMetadata: jest.Mock;
    fetchSpatialUnitsMetadata: jest.Mock;
    fetchGeoresourceMetadata: jest.Mock;
    fetchIndicatorsMetadata: jest.Mock;
    fetchServices: jest.Mock;
    fetchAccessControlMetadata: jest.Mock;
  };
  let mapError: jest.Mock;
  let tooltip: { applyToAllOptions: jest.Mock };

  beforeEach(() => {
    const changes = new BehaviorSubject(0);
    let fingerprint: string | undefined;
    authService = {
      authorizationContext$: changes.asObservable(),
      getAuthorizationContext: jest.fn(() => {
        const current = JSON.stringify(
          authService.isAuthenticated() ? authService.getTokenParsed() : null
        );
        if (current !== fingerprint) {
          fingerprint = current;
          changes.next(changes.value + 1);
        }
        return changes.value;
      }),
      isAuthenticated: jest.fn().mockReturnValue(false),
      loadUserProfile: jest.fn(),
      getTokenParsed: jest.fn().mockReturnValue({}),
    };
    cacheHelper = {
      init: jest.fn().mockResolvedValue(undefined),
      fetchTopicsMetadata: jest.fn().mockResolvedValue([]),
      fetchSpatialUnitsMetadata: jest.fn().mockResolvedValue([]),
      fetchGeoresourceMetadata: jest.fn().mockResolvedValue([]),
      fetchIndicatorsMetadata: jest.fn().mockResolvedValue([]),
      fetchServices: jest.fn().mockResolvedValue([]),
      fetchAccessControlMetadata: jest.fn().mockResolvedValue([]),
    };
    mapError = jest.fn();
    tooltip = { applyToAllOptions: jest.fn() };

    TestBed.configureTestingModule({
      providers: [
        MetadataBootstrapService,
        {
          provide: ProcessesApiService,
          useValue: { fetchSchedules: jest.fn().mockResolvedValue([]) },
        },
        {
          provide: ProcessCatalogStoreService,
          useValue: { loadCatalogue: jest.fn().mockResolvedValue([]), invalidate: jest.fn() },
        },
        { provide: AuthService, useValue: authService },
        { provide: CacheHelperServiceService, useValue: cacheHelper },
        {
          provide: MapErrorNotificationService,
          useValue: { displayMapApplicationError: mapError },
        },
        { provide: OptionTitleTooltipService, useValue: tooltip },
        {
          provide: AccessControlService,
          useValue: {
            currentKeycloakLoginRoles: [],
            applyLoginStateFromToken: jest.fn(),
            setAccessControl: jest.fn(),
            setCurrentKomMonitorLoginRoleNames: jest.fn(),
            setCurrentKomMonitorLoginOrganizationalUnits: jest.fn(),
          },
        },
        {
          provide: SpatialUnitMetadataStoreService,
          useValue: { setSpatialUnits: jest.fn(), availableSpatialUnits: [] },
        },
        {
          provide: ProcessScriptMetadataStoreService,
          useValue: { setProcessScripts: jest.fn(), availableProcessScripts: [] },
        },
        {
          provide: TopicMetadataStoreService,
          useValue: { setTopics: jest.fn(), availableTopics: [] },
        },
        {
          provide: IndicatorMetadataStoreService,
          useValue: {
            setIndicators: jest.fn(),
            modifyIndicatorApplicableSpatialUnitsForLoginRoles: jest.fn(),
            displayableIndicators: [],
          },
        },
        {
          provide: GeoresourceMetadataStoreService,
          useValue: {
            setGeoresources: jest.fn(),
            setServices: jest.fn(),
            displayableGeoresources_keywordFiltered: [],
            wmsDatasets_keywordFiltered: [],
            wfsDatasets_keywordFiltered: [],
            georesourceMapKey_forUnmappedTopicReferences: {},
            getAvailableIndiWmsDatasets: jest.fn().mockReturnValue([]),
          },
        },
        {
          provide: MetadataFilterService,
          useValue: { displayableIndicators_keywordFiltered: [] },
        },
        {
          provide: TopicHierarchyStoreService,
          useValue: {
            buildTopicGeoresourceHierarchy: jest.fn(),
            buildComputationIndicatorHierarchy: jest.fn(),
            buildTopicIndicatorHierarchy: jest.fn(),
            buildHeadlineIndicatorHierarchy: jest.fn(),
            topicIndicatorHierarchy: [],
          },
        },
      ],
    });

    service = TestBed.inject(MetadataBootstrapService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('PERSON-01 reloads completed metadata for a different subject with identical roles', async () => {
    authService.isAuthenticated.mockReturnValue(true);
    authService.getTokenParsed.mockReturnValue({
      iss: 'synthetic',
      sub: 'P02',
      realm_access: { roles: ['viewer'] },
    });
    await service.fetchAllMetadata();
    authService.getTokenParsed.mockReturnValue({
      iss: 'synthetic',
      sub: 'P05',
      realm_access: { roles: ['viewer'] },
    });
    await service.ensureMetadataLoaded();
    expect(cacheHelper.fetchIndicatorsMetadata).toHaveBeenCalledTimes(2);
  });

  it('drops late metadata from the previous person without blocking the next load', async () => {
    authService.isAuthenticated.mockReturnValue(true);
    authService.getTokenParsed.mockReturnValue({ iss: 'fixture', sub: 'P02' });
    const old = deferred<any[]>();
    cacheHelper.fetchIndicatorsMetadata.mockReturnValueOnce(old.promise);
    const previous = service.fetchAllMetadata();
    await new Promise((r) => setTimeout(r, 0));
    const indicators = TestBed.inject(IndicatorMetadataStoreService);
    jest.mocked(indicators.setIndicators).mockClear();
    authService.getTokenParsed.mockReturnValue({ iss: 'fixture', sub: 'P05' });
    const current = service.ensureMetadataLoaded();
    await new Promise((r) => setTimeout(r, 0));
    const nextLoadStarted = cacheHelper.fetchIndicatorsMetadata.mock.calls.length === 2;
    if (!nextLoadStarted) old.resolve([{ indicatorId: 'old-private' }]);
    await current;
    expect(nextLoadStarted).toBe(true);
    expect(service.metadataLoadingState).toBe(MetadataLoadingState.COMPLETE);
    old.resolve([{ indicatorId: 'old-private' }]);
    await previous;
    expect(indicators.setIndicators).not.toHaveBeenCalledWith([{ indicatorId: 'old-private' }]);
    expect(service.metadataLoadingState).toBe(MetadataLoadingState.COMPLETE);
  });

  it('clears old selections and metadata synchronously when logout becomes anonymous', async () => {
    authService.isAuthenticated.mockReturnValue(true);
    authService.getTokenParsed.mockReturnValue({ iss: 'fixture', sub: 'P02' });
    await service.fetchAllMetadata();
    const selection = TestBed.inject(SelectionStateService);
    selection.selectedIndicator = { indicatorId: 'private' };
    selection.selectedSpatialUnit = { spatialUnitId: 'private-unit' };
    selection.allFeaturesSum.set(30691);
    authService.isAuthenticated.mockReturnValue(false);
    authService.getAuthorizationContext();
    expect(selection.selectedIndicator).toBeUndefined();
    expect(selection.selectedSpatialUnit).toBeUndefined();
    expect(selection.allFeaturesSum()).toBeUndefined();
    expect(service.currentKeycloakUser).toBeUndefined();
    expect(TestBed.inject(IndicatorMetadataStoreService).setIndicators).toHaveBeenLastCalledWith(
      []
    );
    expect(service.metadataLoadingState).toBe(MetadataLoadingState.NONE);
    await service.ensureMetadataLoaded();
    expect(service.metadataLoadingState).toBe(MetadataLoadingState.COMPLETE);
  });

  it('resolves only after all source fetches complete and signals COMPLETE', async () => {
    const states: MetadataLoadingState[] = [];
    service.metadataLoading$.subscribe((s) => states.push(s));

    await service.fetchAllMetadata();

    expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(1);
    expect(cacheHelper.fetchIndicatorsMetadata).toHaveBeenCalledTimes(1);
    expect(states).toEqual([
      MetadataLoadingState.NONE,
      MetadataLoadingState.INPROGRESS,
      MetadataLoadingState.COMPLETE,
    ]);
    expect(tooltip.applyToAllOptions).toHaveBeenCalledTimes(1);
  });

  it('transitions to ERROR when a fetch rejects', async () => {
    cacheHelper.fetchIndicatorsMetadata.mockRejectedValueOnce(new Error('boom'));
    const states: MetadataLoadingState[] = [];
    service.metadataLoading$.subscribe((s) => states.push(s));

    await service.fetchAllMetadata();

    expect(states).toContain(MetadataLoadingState.ERROR);
    expect(states).not.toContain(MetadataLoadingState.COMPLETE);
    expect(mapError).toHaveBeenCalledTimes(1);
    expect(tooltip.applyToAllOptions).not.toHaveBeenCalled();
  });

  it('loads the user profile and access control only when authenticated', async () => {
    authService.isAuthenticated.mockReturnValue(true);
    authService.loadUserProfile.mockReturnValue(Promise.resolve({ email: 'a@b.de' }));

    await service.fetchAllMetadata();

    expect(authService.loadUserProfile).toHaveBeenCalledTimes(1);
    expect(cacheHelper.fetchAccessControlMetadata).toHaveBeenCalledTimes(1);
    expect(service.currentKeycloakUser).toEqual({ email: 'a@b.de' });
  });

  it('serializes overlapping loads instead of running them concurrently', async () => {
    const gate1 = deferred();
    const gate2 = deferred();
    cacheHelper.fetchTopicsMetadata
      .mockReturnValueOnce(gate1.promise)
      .mockReturnValueOnce(gate2.promise);

    const flush = () => new Promise((r) => setTimeout(r, 0));

    const p1 = service.fetchAllMetadata();
    const p2 = service.fetchAllMetadata();

    // Let pending tasks settle; the second run must not have started yet
    // because the first one is still blocked on its topics fetch.
    await flush();
    expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(1);

    gate1.resolve(undefined);
    await p1;
    await flush();
    // First run finished; the chained second run has now begun.
    expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(2);

    gate2.resolve(undefined);
    await p2;
  });

  describe('reloadDatasetMetadata', () => {
    const stores = () => ({
      spatialUnits: TestBed.inject(SpatialUnitMetadataStoreService) as unknown as {
        setSpatialUnits: jest.Mock;
      },
      georesources: TestBed.inject(GeoresourceMetadataStoreService) as unknown as {
        setGeoresources: jest.Mock;
      },
      indicators: TestBed.inject(IndicatorMetadataStoreService) as unknown as {
        setIndicators: jest.Mock;
        modifyIndicatorApplicableSpatialUnitsForLoginRoles: jest.Mock;
      },
      hierarchies: TestBed.inject(TopicHierarchyStoreService) as unknown as {
        buildTopicIndicatorHierarchy: jest.Mock;
        buildTopicGeoresourceHierarchy: jest.Mock;
      },
    });

    it('reloads the three dataset lists and rebuilds what derives from them', async () => {
      cacheHelper.fetchSpatialUnitsMetadata.mockResolvedValueOnce(['su']);
      cacheHelper.fetchGeoresourceMetadata.mockResolvedValueOnce(['geo']);
      cacheHelper.fetchIndicatorsMetadata.mockResolvedValueOnce(['ind']);
      const states: MetadataLoadingState[] = [];
      service.metadataLoading$.subscribe((s) => states.push(s));

      await service.reloadDatasetMetadata();

      const { spatialUnits, georesources, indicators, hierarchies } = stores();
      expect(spatialUnits.setSpatialUnits).toHaveBeenCalledWith(['su']);
      expect(georesources.setGeoresources).toHaveBeenCalledWith(['geo']);
      expect(indicators.setIndicators).toHaveBeenCalledWith(['ind']);
      expect(indicators.modifyIndicatorApplicableSpatialUnitsForLoginRoles).toHaveBeenCalled();
      expect(hierarchies.buildTopicIndicatorHierarchy).toHaveBeenCalled();
      expect(hierarchies.buildTopicGeoresourceHierarchy).toHaveBeenCalled();
      expect(cacheHelper.fetchTopicsMetadata).not.toHaveBeenCalled();
      // The pages keep showing their data: no loading state is signalled.
      expect(states).toEqual([MetadataLoadingState.NONE]);
    });

    it('writes no store and rejects when one of the lists fails', async () => {
      cacheHelper.fetchGeoresourceMetadata.mockRejectedValueOnce(new Error('offline'));

      await expect(service.reloadDatasetMetadata()).rejects.toThrow('offline');

      const { spatialUnits, georesources, indicators } = stores();
      expect(spatialUnits.setSpatialUnits).not.toHaveBeenCalled();
      expect(georesources.setGeoresources).not.toHaveBeenCalled();
      expect(indicators.setIndicators).not.toHaveBeenCalled();
    });

    it('waits for a running load and uses its filter', async () => {
      const gate = deferred();
      cacheHelper.fetchTopicsMetadata.mockReturnValueOnce(gate.promise);
      const filter = { indicators: ['i1'] } as any;

      const load = service.fetchAllMetadata(filter);
      const reload = service.reloadDatasetMetadata();
      await new Promise((r) => setTimeout(r, 0));
      expect(cacheHelper.fetchIndicatorsMetadata).toHaveBeenCalledTimes(1);

      gate.resolve(undefined);
      await Promise.all([load, reload]);
      expect(cacheHelper.fetchIndicatorsMetadata).toHaveBeenCalledTimes(2);
      expect(cacheHelper.fetchIndicatorsMetadata).toHaveBeenLastCalledWith([], filter);
    });

    it('lets a load queued behind a failed reload run', async () => {
      cacheHelper.fetchSpatialUnitsMetadata.mockRejectedValueOnce(new Error('offline'));

      const reload = service.reloadDatasetMetadata();
      const load = service.fetchAllMetadata();

      await expect(reload).rejects.toThrow('offline');
      await load;
      expect(service.metadataLoadingState).toBe(MetadataLoadingState.COMPLETE);
    });
  });

  describe('ensureMetadataLoaded', () => {
    it('skips the fetch when a load with the same filter already completed', async () => {
      await service.fetchAllMetadata();
      expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(1);

      await service.ensureMetadataLoaded();
      expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(1);
    });

    it('joins an in-flight load with the same filter instead of chaining a new one', async () => {
      const gate = deferred();
      cacheHelper.fetchTopicsMetadata.mockReturnValueOnce(gate.promise);

      const first = service.fetchAllMetadata();
      const joined = service.ensureMetadataLoaded();

      gate.resolve(undefined);
      await Promise.all([first, joined]);
      expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(1);
    });

    it('refetches when the requested filter differs from the last load', async () => {
      await service.fetchAllMetadata({ keywords: ['a'] });
      expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(1);

      // admin entry requests the unfiltered state
      await service.ensureMetadataLoaded();
      expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(2);
    });

    it('fetches when nothing was loaded yet', async () => {
      await service.ensureMetadataLoaded();
      expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(1);
    });

    it('retries after a failed load instead of treating it as loaded', async () => {
      cacheHelper.fetchTopicsMetadata.mockRejectedValueOnce(new Error('boom'));
      await service.fetchAllMetadata();

      await service.ensureMetadataLoaded();
      expect(cacheHelper.fetchTopicsMetadata).toHaveBeenCalledTimes(2);
    });
  });
});
