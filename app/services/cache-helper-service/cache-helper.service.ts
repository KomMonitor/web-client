import { HttpClient } from '@angular/common/http';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { GeoresourcesDataset } from 'components/ngComponents/models/georesources.models';
import { IndicatorsDataset } from 'components/ngComponents/models/indicators.models';
import { WmsDataset } from 'components/ngComponents/models/services.models';
import {
  LastModificationOverviewType,
  OrganizationalUnitOverviewType,
  SpatialUnitOverviewType,
  TopicOverviewType,
} from 'models/data-management-api';
import { firstValueFrom } from 'rxjs';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { AuthService } from 'services/auth-service/auth.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';

@Injectable({
  providedIn: 'root',
})
export class CacheHelperServiceService {
  private authService = inject(AuthService);
  private http = inject(HttpClient);
  private envConfigService = inject(EnvConfigService);

  lastDatabaseModificationInfo: LastModificationOverviewType | undefined;
  private baseUrlToKomMonitorDataAPI =
    this.envConfigService.apiUrl + this.envConfigService.basePath;

  private localStorageKey_accessControl =
    this.envConfigService.localStoragePrefix + '_lastModification_accessControl';
  private localStorageKey_topics =
    this.envConfigService.localStoragePrefix + '_lastModification_topics';
  private localStorageKey_spatialUnits =
    this.envConfigService.localStoragePrefix + '_lastModification_spatialUnits';
  private localStorageKey_georesources =
    this.envConfigService.localStoragePrefix + '_lastModification_georesources';
  private localStorageKey_indicators =
    this.envConfigService.localStoragePrefix + '_lastModification_indicators';
  private localStorageKey_services =
    this.envConfigService.localStoragePrefix + '_lastModification_services';

  georesourcesPublicEndpoint = '/public/georesources';
  georesourcesProtectedEndpoint = '/georesources';
  spatialUnitsPublicEndpoint = '/public/spatial-units';
  spatialUnitsProtectedEndpoint = '/spatial-units';
  indicatorsPublicEndpoint = '/public/indicators';
  indicatorsProtectedEndpoint = '/indicators';
  topicsPublicEndpoint = '/public/topics';
  servicesPublicEndpoint = '/public/web-services';
  servicesProtectedEndpoint = '/web-services';
  // only resource that has no public endpoint
  accessControlEndpoint = '/organizationalUnits';

  georesourcesEndpoint = this.georesourcesProtectedEndpoint;
  spatialUnitsEndpoint = this.spatialUnitsProtectedEndpoint;
  indicatorsEndpoint = this.indicatorsProtectedEndpoint;
  servicesEndpoint = this.servicesProtectedEndpoint;
  spatialResourceGETUrlPath_forAuthentication = '/public';

  private readonly metadataCache = new Map<string, { timestamp: string; value: unknown }>();
  private readonly indicatorValueEpochs = new Map<string, number>();

  /** Remove only values derived from this indicator, preserving independent cached metadata. */
  discardIndicatorValues(indicatorId: string): void {
    this.indicatorValueEpochs.set(
      indicatorId,
      (this.indicatorValueEpochs.get(indicatorId) ?? 0) + 1
    );
    for (const entry of this.metadataCache.values()) {
      const resources = Array.isArray(entry.value) ? entry.value : [entry.value];
      for (const resource of resources) {
        if (resource?.indicatorId === indicatorId) {
          delete resource.geoJSON;
          delete resource.regionalReferenceValues;
        }
      }
    }
  }

  constructor() {
    // Remove the old role-shared persistent cache, including private data left by
    // previous versions. New metadata stays in memory, even for anonymous reads.
    this.clearLegacyMetadata();
    this.authService.authorizationContext$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe(() => {
        this.metadataCache.clear();
        this.lastDatabaseModificationInfo = undefined;
        this.lastModificationRequest = null;
        this.checkAuthentication();
      });
  }

  private clearLegacyMetadata(): void {
    [
      this.localStorageKey_accessControl,
      this.localStorageKey_topics,
      this.localStorageKey_spatialUnits,
      this.localStorageKey_georesources,
      this.localStorageKey_indicators,
      this.localStorageKey_services,
    ].forEach((key) => this.invalidateCache(key));
  }

  private assertCurrent(context: number): void {
    if (context !== this.authService.getAuthorizationContext()) {
      throw new Error('Authorization context changed');
    }
  }

  checkAuthentication() {
    if (this.authService.isAuthenticated()) {
      this.georesourcesEndpoint = this.georesourcesProtectedEndpoint;
      this.spatialUnitsEndpoint = this.spatialUnitsProtectedEndpoint;
      this.indicatorsEndpoint = this.indicatorsProtectedEndpoint;
      this.servicesEndpoint = this.servicesProtectedEndpoint;
      this.spatialResourceGETUrlPath_forAuthentication = '';
    } else {
      this.georesourcesEndpoint = this.georesourcesPublicEndpoint;
      this.spatialUnitsEndpoint = this.spatialUnitsPublicEndpoint;
      this.indicatorsEndpoint = this.indicatorsPublicEndpoint;
      this.servicesEndpoint = this.servicesPublicEndpoint;
      this.spatialResourceGETUrlPath_forAuthentication = '/public';
    }
  }

  /**
   * Base URL for spatial-resource GET requests against the Data Management API,
   * combining the configured API base URL with the auth-dependent path
   * (`/public` vs ``). Owns this because the auth path lives here.
   */
  getBaseUrlToKomMonitorDataAPI_spatialResource(): string {
    this.authService.getAuthorizationContext();
    this.checkAuthentication();
    return (
      this.envConfigService.baseUrlToKomMonitorDataAPI +
      this.spatialResourceGETUrlPath_forAuthentication
    );
  }

  private lastModificationRequest: Promise<void> | null = null;

  /**
   * Refreshes `lastDatabaseModificationInfo`. Concurrent callers share one
   * request: the metadata bootstrap fetches six resources in parallel, and each
   * of them revalidates its cache entry through this call.
   */
  fetchLastDatabaseModificationObject(): Promise<void> {
    const context = this.authService.getAuthorizationContext();
    if (!this.lastModificationRequest) {
      const request = firstValueFrom(
        this.http.get<LastModificationOverviewType>(
          this.baseUrlToKomMonitorDataAPI + '/public/database/last-modification'
        )
      )
        .then((info) => {
          this.assertCurrent(context);
          this.lastDatabaseModificationInfo = info;
        })
        .catch(() => {
          if (context === this.authService.getAuthorizationContext())
            this.lastDatabaseModificationInfo = undefined;
          console.error('Unable to load last modification date');
        })
        .finally(() => {
          if (this.lastModificationRequest === request) this.lastModificationRequest = null;
        });
      this.lastModificationRequest = request;
    }
    return this.lastModificationRequest;
  }

  async fetchResource_fromCacheOrServer<T>(
    localStorageKey: string,
    resourceEndpoint: string,
    lastModificationResourceName: keyof LastModificationOverviewType,
    keycloakRolesArray: string[] | undefined,
    filter: any = undefined
  ): Promise<T> {
    const context = this.authService.getAuthorizationContext();
    const indicatorEpochs = new Map(this.indicatorValueEpochs);
    this.checkAuthentication();
    await this.fetchLastDatabaseModificationObject();
    this.assertCurrent(context);

    // Roles alone cannot identify a person or a server-side grant. The context
    // generation is memory-only, and access-control changes revalidate every list.
    const key = localStorageKey + ':' + resourceEndpoint + ':' + JSON.stringify(keycloakRolesArray);
    const timestamp = this.lastDatabaseModificationInfo
      ? JSON.stringify([
          this.lastDatabaseModificationInfo[lastModificationResourceName],
          this.lastDatabaseModificationInfo['access-control'],
        ])
      : undefined;
    const cached = this.metadataCache.get(key);
    if (!filter && timestamp && cached?.timestamp === timestamp) {
      return structuredClone(cached.value) as T;
    }
    const response = await firstValueFrom(
      filter
        ? this.http.post<T>(this.baseUrlToKomMonitorDataAPI + resourceEndpoint + '/filter', filter)
        : this.http.get<T>(this.baseUrlToKomMonitorDataAPI + resourceEndpoint)
    );
    this.assertCurrent(context);
    for (const resource of Array.isArray(response) ? response : [response]) {
      const id = resource?.indicatorId;
      if (id && (indicatorEpochs.get(id) ?? 0) !== (this.indicatorValueEpochs.get(id) ?? 0)) {
        delete resource.geoJSON;
        delete resource.regionalReferenceValues;
      }
    }
    if (!filter && timestamp)
      this.metadataCache.set(key, { timestamp, value: structuredClone(response) });
    return response;
  }

  async fetchServices(keycloakRolesArray: string[] | undefined, _filter): Promise<WmsDataset[]> {
    this.checkAuthentication();
    /*  if (filter) {
      const filterBody = {
        topicIds: filter.indicatorTopics + geores,
        ids: filter.indicators + geores
      }
    } */

    return await this.fetchResource_fromCacheOrServer<WmsDataset[]>(
      this.localStorageKey_services,
      this.servicesEndpoint,
      'web-services',
      keycloakRolesArray
    );
  }

  async fetchAccessControlMetadata(
    keycloakRolesArray: string[] | undefined
  ): Promise<OrganizationalUnitOverviewType[]> {
    this.checkAuthentication();
    return await this.fetchResource_fromCacheOrServer<OrganizationalUnitOverviewType[]>(
      this.localStorageKey_accessControl,
      this.accessControlEndpoint,
      'access-control',
      keycloakRolesArray
    );
  }

  async fetchTopicsMetadata(
    keycloakRolesArray: string[] | undefined
  ): Promise<TopicOverviewType[]> {
    this.checkAuthentication();
    return await this.fetchResource_fromCacheOrServer<TopicOverviewType[]>(
      this.localStorageKey_topics,
      this.topicsPublicEndpoint,
      'topics',
      keycloakRolesArray
    );
  }

  /**
   * Drop the cached topics metadata so the next fetch hits the server. Needed after a topics
   * CRUD operation, since the timestamp-based cache is otherwise only invalidated at startup
   * and would keep serving the pre-mutation list.
   */
  invalidateTopicsCache(): void {
    this.invalidateCache(this.localStorageKey_topics);
  }

  async fetchSpatialUnitsMetadata(
    keycloakRolesArray: string[] | undefined
  ): Promise<SpatialUnitOverviewType[]> {
    this.checkAuthentication();
    return await this.fetchResource_fromCacheOrServer<SpatialUnitOverviewType[]>(
      this.localStorageKey_spatialUnits,
      this.spatialUnitsEndpoint,
      'spatial-units',
      keycloakRolesArray
    );
  }

  /**
   * Drop the cached spatial-units metadata so the next fetch hits the server. Needed after a
   * spatial-unit-hierarchy CRUD operation: each spatial unit carries its own hierarchy
   * memberships (`hierarchies`), and the timestamp-based cache would otherwise keep serving the
   * pre-mutation list to the map's legend.
   */
  invalidateSpatialUnitsCache(): void {
    this.invalidateCache(this.localStorageKey_spatialUnits);
  }

  /** Removes every cached entry (timestamp and metadata, for all role variants) under the key. */
  private invalidateCache(localStorageKey: string): void {
    for (const key of this.metadataCache.keys()) {
      if (key.startsWith(localStorageKey + ':')) this.metadataCache.delete(key);
    }
    const keysToRemove: string[] = [];
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i);
      if (key && key.startsWith(localStorageKey)) {
        keysToRemove.push(key);
      }
    }
    keysToRemove.forEach((key) => localStorage.removeItem(key));
  }

  async fetchIndicatorsMetadata(
    keycloakRolesArray: string[] | undefined,
    filter: any = undefined
  ): Promise<IndicatorsDataset[]> {
    this.checkAuthentication();
    if (filter) {
      const filterBody = {
        topicIds: filter.indicatorTopics,
        ids: filter.indicators,
      };
      return await this.fetchResource_fromCacheOrServer<IndicatorsDataset[]>(
        this.localStorageKey_indicators,
        this.indicatorsEndpoint,
        'indicators',
        keycloakRolesArray,
        filterBody
      );
    } else {
      return await this.fetchResource_fromCacheOrServer<IndicatorsDataset[]>(
        this.localStorageKey_indicators,
        this.indicatorsEndpoint,
        'indicators',
        keycloakRolesArray
      );
    }
  }

  async fetchGeoresourceMetadata(
    keycloakRolesArray: string[] | undefined,
    filter: any = undefined
  ): Promise<GeoresourcesDataset[]> {
    this.checkAuthentication();
    if (filter) {
      const filterBody = {
        topicIds: filter.georesourceTopics,
        ids: filter.georesources,
      };
      return await this.fetchResource_fromCacheOrServer<GeoresourcesDataset[]>(
        this.localStorageKey_georesources,
        this.georesourcesEndpoint,
        'georesources',
        keycloakRolesArray,
        filterBody
      );
    } else {
      return await this.fetchResource_fromCacheOrServer<GeoresourcesDataset[]>(
        this.localStorageKey_georesources,
        this.georesourcesEndpoint,
        'georesources',
        keycloakRolesArray
      );
    }
  }

  // Single-resource fetchers. These used to return the .subscribe()
  // Subscription instead of the payload, so callers that awaited/then-ed them
  // wrote Subscription objects into their stores; they also kicked off a
  // hidden full-list refetch that raced the caller's targeted store update.
  // They now resolve with the fetched resource and nothing else.

  fetchSingleAccessControlMetadata(targetId: string): Promise<OrganizationalUnitOverviewType> {
    const context = this.authService.getAuthorizationContext();
    this.checkAuthentication();
    return firstValueFrom(
      this.http.get<OrganizationalUnitOverviewType>(
        this.baseUrlToKomMonitorDataAPI + this.accessControlEndpoint + '/' + targetId
      )
    ).then((response) => {
      this.assertCurrent(context);
      return response;
    });
  }

  fetchSingleSpatialUnitMetadata(targetSpatialUnitId: string): Promise<SpatialUnitOverviewType> {
    const context = this.authService.getAuthorizationContext();
    this.checkAuthentication();
    return firstValueFrom(
      this.http.get<SpatialUnitOverviewType>(
        this.baseUrlToKomMonitorDataAPI + this.spatialUnitsEndpoint + '/' + targetSpatialUnitId
      )
    ).then((response) => {
      this.assertCurrent(context);
      return response;
    });
  }

  fetchSingleGeoresourceMetadata(targetGeoresourceId: string): Promise<GeoresourcesDataset> {
    const context = this.authService.getAuthorizationContext();
    this.checkAuthentication();
    return firstValueFrom(
      this.http.get<GeoresourcesDataset>(
        this.baseUrlToKomMonitorDataAPI + this.georesourcesEndpoint + '/' + targetGeoresourceId
      )
    ).then((response) => {
      this.assertCurrent(context);
      return response;
    });
  }

  fetchSingleIndicatorMetadata(targetIndicatorId: string): Promise<IndicatorsDataset> {
    const context = this.authService.getAuthorizationContext();
    const epoch = this.indicatorValueEpochs.get(targetIndicatorId) ?? 0;
    this.checkAuthentication();
    return firstValueFrom(
      this.http.get<IndicatorsDataset>(
        this.baseUrlToKomMonitorDataAPI + this.indicatorsEndpoint + '/' + targetIndicatorId
      )
    ).then((response) => {
      this.assertCurrent(context);
      if (epoch !== (this.indicatorValueEpochs.get(targetIndicatorId) ?? 0)) {
        delete response.geoJSON;
        response.regionalReferenceValues = [];
      }
      return response;
    });
  }

  fetchSingleGeoresourceSchema(targetGeoresourceId: string): Promise<unknown> {
    const context = this.authService.getAuthorizationContext();
    this.checkAuthentication();
    return firstValueFrom(
      this.http.get(
        this.baseUrlToKomMonitorDataAPI +
          this.georesourcesEndpoint +
          '/' +
          targetGeoresourceId +
          '/schema'
      )
    ).then((response) => {
      this.assertCurrent(context);
      return response;
    });
  }

  fetchSingleGeoresourceWithoutGeometry(targetGeoresourceId: string): Promise<unknown> {
    const context = this.authService.getAuthorizationContext();
    this.checkAuthentication();
    return firstValueFrom(
      this.http.get(
        this.baseUrlToKomMonitorDataAPI +
          this.georesourcesEndpoint +
          '/' +
          targetGeoresourceId +
          '/allFeatures/without-geometry'
      )
    ).then((response) => {
      this.assertCurrent(context);
      return response;
    });
  }

  async init() {
    this.checkAuthentication();

    await this.fetchLastDatabaseModificationObject();
  }
}
