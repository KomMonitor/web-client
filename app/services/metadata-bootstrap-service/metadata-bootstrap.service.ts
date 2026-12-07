import { DestroyRef, Injectable, inject } from '@angular/core';
import { KeycloakProfile } from 'keycloak-js';
import { BehaviorSubject } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { SelectionStateService } from 'services/selection-state-service/selection-state.service';
import { FilterHelperService } from 'services/filter-helper-service/filter-helper.service';
import { MapService } from 'services/map-service/map.service';
import { ChartDisplayStateService } from 'services/chart-display-state-service/chart-display-state.service';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { AuthService } from 'services/auth-service/auth.service';
import { CacheHelperServiceService } from 'services/cache-helper-service/cache-helper.service';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import { IndicatorMetadataStoreService } from 'services/indicator-metadata-store-service/indicator-metadata-store.service';
import { MapErrorNotificationService } from 'services/map-error-notification-service/map-error-notification.service';
import { MetadataFilterService } from 'services/metadata-filter-service/metadata-filter.service';
import { OptionTitleTooltipService } from 'services/option-title-tooltip-service/option-title-tooltip.service';
import { ProcessCatalogStoreService } from 'services/process-catalog-store-service/process-catalog-store.service';
import { ProcessScriptMetadataStoreService } from 'services/process-script-metadata-store-service/process-script-metadata-store.service';
import { ProcessesApiService } from 'services/processes-api-service/processes-api.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { TopicHierarchyStoreService } from 'services/topic-hierarchy-store-service/topic-hierarchy-store.service';
import { TopicMetadataStoreService } from 'services/topic-metadata-store-service/topic-metadata-store.service';

/** Loading state of the app-startup metadata orchestration (MetadataBootstrapService). */
export enum MetadataLoadingState {
  NONE,
  INPROGRESS,
  COMPLETE,
  ERROR,
}

/**
 * Initial metadata bootstrap orchestration. Extracted in the Prio 7 god-service split.
 *
 * Owns the app-startup metadata flow: auth/user-profile load, the parallel
 * fetch of topics/spatial-units/georesources/indicators/services into their
 * stores, the hierarchy (re)build and the loading-state signalling.
 */
@Injectable({
  providedIn: 'root',
})
export class MetadataBootstrapService {
  private authService = inject(AuthService);
  private cacheHelperService = inject(CacheHelperServiceService);
  private accessControlService = inject(AccessControlService);
  private mapErrorNotificationService = inject(MapErrorNotificationService);
  private topicHierarchyStore = inject(TopicHierarchyStoreService);
  private spatialUnitStore = inject(SpatialUnitMetadataStoreService);
  private processScriptStore = inject(ProcessScriptMetadataStoreService);
  private processesApiService = inject(ProcessesApiService);
  private processCatalogStore = inject(ProcessCatalogStoreService);
  private topicStore = inject(TopicMetadataStoreService);
  private indicatorStore = inject(IndicatorMetadataStoreService);
  private georesourceStore = inject(GeoresourceMetadataStoreService);
  private metadataFilterService = inject(MetadataFilterService);
  private optionTitleTooltipService = inject(OptionTitleTooltipService);

  private selectionState = inject(SelectionStateService);
  private filterHelper = inject(FilterHelperService);
  private mapService = inject(MapService);
  private chartDisplayState = inject(ChartDisplayStateService);
  private context = this.authService.getAuthorizationContext();

  constructor() {
    this.authService.authorizationContext$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((context) => {
        if (this.context === context) return;
        this.context = context;
        // Detach the old queue immediately. A slow response from the old person
        // must neither hold up nor populate the next person's bootstrap.
        this.inFlight = null;
        this.lastRequestedFilter = undefined;
        this.currentKeycloakUser = undefined;
        this.accessControlService.applyLoginStateFromToken(undefined);
        this.accessControlService.setAccessControl([]);
        this.topicStore.setTopics([]);
        this.spatialUnitStore.setSpatialUnits([]);
        this.georesourceStore.setServices([]);
        this.georesourceStore.setGeoresources([]);
        this.indicatorStore.setIndicators([]);
        this.indicatorStore.displayableIndicators = [];
        this.processScriptStore.setProcessScripts([]);
        this.processCatalogStore.invalidate();
        this.topicHierarchyStore.topicIndicatorHierarchy = [];
        this.topicHierarchyStore.headlineIndicatorHierarchy = [];
        this.topicHierarchyStore.computationIndicatorHierarchy = [];
        this.topicHierarchyStore.topicGeoresourceHierarchy = [];
        this.topicHierarchyStore.topicGeoresourceHierarchy_unmappedEntries = {};
        this.topicIndicatorHierarchy_forOrderView = [];
        this.metadataFilterService.displayableIndicators_keywordFiltered = [];
        this.selectionState.clearSelection();
        this.chartDisplayState.indicatorAndMetadataAsBalance = undefined;
        this.chartDisplayState.isBalanceChecked = false;
        this.chartDisplayState.isMeasureOfValueChecked = false;
        this.chartDisplayState.measureOfValue = undefined;
        this.filterHelper.clearSelectedFeatures();
        this.filterHelper.clearFilteredFeatures();
        this.mapService.resetMapRefreshState();
        this.setMetadataState(MetadataLoadingState.NONE);
      });
  }

  private isCurrent(context: number): boolean {
    return context === this.authService.getAuthorizationContext();
  }

  private metadataLoadingSubject = new BehaviorSubject<MetadataLoadingState>(
    MetadataLoadingState.NONE
  );
  metadataLoading$ = this.metadataLoadingSubject.asObservable();

  currentKeycloakUser: KeycloakProfile | undefined;

  topicIndicatorHierarchy_forOrderView: any[] = [];

  /**
   * Serializes overlapping loads. Multiple entry points (initial load, filter
   * re-apply, admin) can trigger fetchAllMetadata; running them concurrently
   * would interleave writes into the shared metadata stores. Chaining keeps
   * runs sequential so the last-requested filter ends up as the final state.
   */
  private inFlight: Promise<void> | null = null;

  /** Filter of the most recently requested load (undefined = unfiltered). */
  private lastRequestedFilter: any = undefined;

  setMetadataState(state: MetadataLoadingState) {
    this.metadataLoadingSubject.next(state);
  }

  get metadataLoadingState(): MetadataLoadingState {
    return this.metadataLoadingSubject.value;
  }

  /**
   * Loads the metadata only when the stores do not already hold the requested
   * state: skipped when a load with the same filter has completed, joined when
   * one is currently in flight, started otherwise. Route components use this
   * on init so switching between the map application and /administration does
   * not refetch everything (the admin entry passes no filter, so a previously
   * filter-narrowed load is correctly replaced by an unfiltered one).
   */
  ensureMetadataLoaded(filter = undefined): Promise<void> {
    this.authService.getAuthorizationContext();
    const sameFilter = JSON.stringify(filter) === JSON.stringify(this.lastRequestedFilter);
    // Join only a load that is really still running — after a settled run,
    // inFlight may linger until its finally-cleanup microtask executes.
    if (
      sameFilter &&
      this.inFlight &&
      this.metadataLoadingState === MetadataLoadingState.INPROGRESS
    ) {
      return this.inFlight;
    }
    if (sameFilter && this.metadataLoadingState === MetadataLoadingState.COMPLETE) {
      return Promise.resolve();
    }
    return this.fetchAllMetadata(filter);
  }

  fetchAllMetadata(filter = undefined): Promise<void> {
    this.authService.getAuthorizationContext();
    this.lastRequestedFilter = filter;
    return this.enqueue(() => this.runFetchAllMetadata(filter));
  }

  /**
   * Reloads the indicators, georesources and spatial units — the lists that
   * carry dataset permissions — and rebuilds what the app derives from them,
   * as a full load would. The dataset-permissions wizard uses it to work on
   * the stored rights rather than on those of the first load.
   *
   * Queued behind any running load, like `fetchAllMetadata`, and with the
   * filter of the last requested load. The stores are written only once all
   * three lists have arrived, so a failure leaves all of them as they were;
   * the returned promise then rejects. The loading state is left alone: the
   * pages keep showing their data while this runs.
   */
  reloadDatasetMetadata(): Promise<void> {
    return this.enqueue(() => this.runReloadDatasetMetadata());
  }

  /** Runs `run` after the load in flight, if any, and makes it the one in flight. */
  private enqueue(run: () => Promise<void>): Promise<void> {
    const context = this.authService.getAuthorizationContext();
    const guarded = () => (this.isCurrent(context) ? run() : Promise.resolve());
    const next = this.inFlight ? this.inFlight.then(guarded, guarded) : guarded();
    this.inFlight = next;
    // Only clear when no newer load has been chained on top of this one.
    const clear = () => {
      if (this.inFlight === next) {
        this.inFlight = null;
      }
    };
    // Handles the rejection on this side branch; the caller still gets it through `next`.
    next.then(clear, clear);
    return next;
  }

  private async runFetchAllMetadata(filter = undefined): Promise<void> {
    const context = this.authService.getAuthorizationContext();
    this.setMetadataState(MetadataLoadingState.INPROGRESS);

    try {
      await this.cacheHelperService.init();
      if (!this.isCurrent(context)) return;
      console.log('fetching all metadata from management component');

      if (this.authService.isAuthenticated()) {
        this.accessControlService.applyLoginStateFromToken(this.authService.getTokenParsed());
        const loadUser$ = this.authService.loadUserProfile();
        if (loadUser$) {
          await loadUser$
            .then((profile) => {
              if (!this.isCurrent(context)) return;
              // set user profile
              this.currentKeycloakUser = profile;
            })
            .catch(function () {
              console.log('Failed to load user profile');
            });
          if (!this.isCurrent(context)) return;
          await this.fetchAccessControlMetadata(
            this.accessControlService.currentKeycloakLoginRoles
          );
        } else {
          // Continue with whatever roles are set instead of leaving the app
          // stuck in INPROGRESS with no data.
          console.log('User profile is not available');
        }
      }

      if (!this.isCurrent(context)) return;
      // revise metadata fetching for protected endpoints
      const roles = this.accessControlService.currentKeycloakLoginRoles;
      await Promise.all([
        this.fetchIndicatorScriptsMetadata(),
        this.fetchTopicsMetadata(roles),
        this.fetchSpatialUnitsMetadata(roles),
        // fetchServices must resolve first: setGeoresources() derives the WMS-filtered
        // alphabetical-list data from availableWmsDatasets, which setServices() populates.
        // Racing them independently meant that whichever settled first won, so on an
        // unlucky ordering the georesource metadata snapshot would bake in an empty WMS
        // list that never got rebuilt once the services fetch caught up.
        this.fetchServices(roles, filter).then(async () => {
          if (this.isCurrent(context)) await this.fetchGeoresourcesMetadata(roles, filter);
        }),
        this.fetchIndicatorsMetadata(roles, filter),
      ]);

      if (!this.isCurrent(context)) return;
      this.rebuildDerivedMetadata(filter);

      console.log('Metadata fetched. Call initialize event.');

      this.setMetadataState(MetadataLoadingState.COMPLETE);
      this.onMetadataLoadingCompleted();
    } catch {
      if (!this.isCurrent(context)) return;
      this.setMetadataState(MetadataLoadingState.ERROR);
      this.mapErrorNotificationService.displayMapApplicationError(
        'Beim Laden der erforderlichen Anwendungsdaten ist ein Fehler aufgetreten. Bitte wenden Sie sich an Ihren Administrator.'
      );
    }
  }

  private async runReloadDatasetMetadata(): Promise<void> {
    const context = this.authService.getAuthorizationContext();
    const filter = this.lastRequestedFilter;
    const roles = this.accessControlService.currentKeycloakLoginRoles;
    const [spatialUnits, georesources, indicators] = await Promise.all([
      this.cacheHelperService.fetchSpatialUnitsMetadata(roles),
      this.cacheHelperService.fetchGeoresourceMetadata(roles, filter),
      this.cacheHelperService.fetchIndicatorsMetadata(roles, filter),
    ]);
    if (!this.isCurrent(context)) return;
    this.spatialUnitStore.setSpatialUnits(spatialUnits);
    this.georesourceStore.setGeoresources(georesources);
    this.indicatorStore.setIndicators(indicators);
    this.rebuildDerivedMetadata(filter);
  }

  /** What a load derives from the fetched lists: the timeseries filter and the hierarchies. */
  private rebuildDerivedMetadata(filter: any = undefined): void {
    this.modifyIndicatorApplicableSpatialUnitsForLoginRoles();

    this.buildHeadlineIndicatorHierarchy();
    this.buildTopicIndicatorHierarchy();
    this.topicIndicatorHierarchy_forOrderView = JSON.parse(
      JSON.stringify(this.topicHierarchyStore.topicIndicatorHierarchy)
    );
    this.buildComputationIndicatorHierarchy();

    this.buildTopicGeoresourceHierarchy(filter);
  }

  async fetchTopicsMetadata(keycloakRolesArray) {
    const context = this.authService.getAuthorizationContext();
    const data = await this.cacheHelperService.fetchTopicsMetadata(keycloakRolesArray);
    if (this.isCurrent(context)) this.topicStore.setTopics(data);
  }

  async fetchSpatialUnitsMetadata(keycloakRolesArray) {
    const context = this.authService.getAuthorizationContext();
    const data = await this.cacheHelperService.fetchSpatialUnitsMetadata(keycloakRolesArray);
    if (this.isCurrent(context)) this.spatialUnitStore.setSpatialUnits(data);
  }

  async fetchGeoresourcesMetadata(keycloakRolesArray, filter: any = undefined) {
    const context = this.authService.getAuthorizationContext();
    const data = await this.cacheHelperService.fetchGeoresourceMetadata(keycloakRolesArray, filter);
    if (this.isCurrent(context)) this.georesourceStore.setGeoresources(data);
  }

  async fetchIndicatorsMetadata(keycloakRolesArray, filter: any = undefined) {
    const context = this.authService.getAuthorizationContext();
    const data = await this.cacheHelperService.fetchIndicatorsMetadata(keycloakRolesArray, filter);
    if (this.isCurrent(context)) this.indicatorStore.setIndicators(data);
  }

  /**
   * Schedules from the Processes API, plus the process catalogue needed to
   * resolve their `processID`. Both resolve with an empty result on error, so a
   * 401 on `schedules` — expected while KomMonitor starts without a login —
   * does not fail the surrounding `Promise.all`.
   */
  async fetchIndicatorScriptsMetadata() {
    const context = this.authService.getAuthorizationContext();
    const [schedules] = await Promise.all([
      this.processesApiService.fetchSchedules(),
      this.processCatalogStore.loadCatalogue(),
    ]);
    if (this.isCurrent(context)) this.processScriptStore.setProcessScripts(schedules);
  }

  async fetchServices(keycloakRolesArray, filter = undefined) {
    const context = this.authService.getAuthorizationContext();
    const data = await this.cacheHelperService.fetchServices(keycloakRolesArray, filter);
    if (this.isCurrent(context)) this.georesourceStore.setServices(data);
  }

  async reinitServices(): Promise<void> {
    await this.fetchServices(this.accessControlService.currentKeycloakLoginRoles);
  }

  async fetchAccessControlMetadata(keycloakRolesArray) {
    const context = this.authService.getAuthorizationContext();
    const data = await this.cacheHelperService.fetchAccessControlMetadata(keycloakRolesArray);
    if (!this.isCurrent(context)) return;
    this.accessControlService.setAccessControl(data);
    this.accessControlService.setCurrentKomMonitorLoginRoleNames();
    this.accessControlService.setCurrentKomMonitorLoginOrganizationalUnits();
  }

  onMetadataLoadingCompleted() {
    this.optionTitleTooltipService.applyToAllOptions();
  }

  modifyIndicatorApplicableSpatialUnitsForLoginRoles() {
    this.indicatorStore.modifyIndicatorApplicableSpatialUnitsForLoginRoles(
      this.spatialUnitStore.availableSpatialUnits
    );
    this.metadataFilterService.displayableIndicators_keywordFiltered = JSON.parse(
      JSON.stringify(this.indicatorStore.displayableIndicators)
    );
  }

  private buildTopicGeoresourceHierarchy(filter: any = undefined) {
    this.topicHierarchyStore.buildTopicGeoresourceHierarchy(
      this.topicStore.availableTopics,
      this.georesourceStore.displayableGeoresources_keywordFiltered,
      this.georesourceStore.wmsDatasets_keywordFiltered,
      this.georesourceStore.wfsDatasets_keywordFiltered,
      this.georesourceStore.georesourceMapKey_forUnmappedTopicReferences,
      filter
    );
  }

  private buildComputationIndicatorHierarchy() {
    this.topicHierarchyStore.buildComputationIndicatorHierarchy(
      this.metadataFilterService.displayableIndicators_keywordFiltered,
      this.processScriptStore.availableProcessScripts
    );
  }

  private buildTopicIndicatorHierarchy() {
    this.topicHierarchyStore.buildTopicIndicatorHierarchy(
      this.topicStore.availableTopics,
      this.metadataFilterService.displayableIndicators_keywordFiltered,
      this.georesourceStore.getAvailableIndiWmsDatasets()
    );
  }

  private buildHeadlineIndicatorHierarchy() {
    this.topicHierarchyStore.buildHeadlineIndicatorHierarchy(
      this.metadataFilterService.displayableIndicators_keywordFiltered,
      this.processScriptStore.availableProcessScripts
    );
  }
}
