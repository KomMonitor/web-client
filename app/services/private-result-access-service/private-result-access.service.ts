import { HttpClient, HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, Subject, firstValueFrom, tap } from 'rxjs';
import { AuthService } from 'services/auth-service/auth.service';
import { CacheHelperServiceService } from 'services/cache-helper-service/cache-helper.service';
import { ChartDisplayStateService } from 'services/chart-display-state-service/chart-display-state.service';
import { FilterHelperService } from 'services/filter-helper-service/filter-helper.service';
import { IndicatorMetadataStoreService } from 'services/indicator-metadata-store-service/indicator-metadata-store.service';
import { MapService } from 'services/map-service/map.service';
import { SelectionStateService } from 'services/selection-state-service/selection-state.service';

/** Checks the existing DM read boundary. It neither decides source rights nor caches permission. */
@Injectable({ providedIn: 'root' })
export class PrivateResultAccessService {
  private http = inject(HttpClient);
  private auth = inject(AuthService);
  private cache = inject(CacheHelperServiceService);
  private indicators = inject(IndicatorMetadataStoreService);
  private selection = inject(SelectionStateService);
  private filters = inject(FilterHelperService);
  private map = inject(MapService);
  private chart = inject(ChartDisplayStateService);

  private epochs = new Map<string, number>();
  private resources = new Map<string, Set<any>>();
  private invalidated = new Subject<string>();
  readonly invalidated$ = this.invalidated.asObservable();

  constructor() {
    let context = this.auth.getAuthorizationContext();
    this.auth.authorizationContext$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((next) => {
        if (context === next) return;
        context = next;
        for (const id of this.resources.keys()) this.discard(id);
        this.resources.clear();
      });
  }

  private metadata(indicator: any): any {
    return typeof indicator === 'string'
      ? this.indicators.getIndicatorMetadataById(indicator)
      : indicator;
  }

  private spatialUnits(indicator: any): any[] {
    const metadata = this.metadata(indicator);
    // A report section can hold a copied marker. Also inspect the current store,
    // so a section made before a metadata reload cannot erase a known marker.
    const stored = this.indicators.getIndicatorMetadataById(metadata?.indicatorId ?? indicator);
    return [...(metadata?.applicableSpatialUnits ?? []), ...(stored?.applicableSpatialUnits ?? [])];
  }

  private matchesSpatialUnit(join: any, spatialUnit: any): boolean {
    const id = spatialUnit?.spatialUnitId;
    const name =
      typeof spatialUnit === 'string'
        ? spatialUnit
        : (spatialUnit?.spatialUnitName ?? spatialUnit?.spatialUnitLevel);
    return (
      (id != null && join.spatialUnitId === id) || (name != null && join.spatialUnitName === name)
    );
  }

  private joins(indicator: any, spatialUnit?: any): any[] {
    const joins = this.spatialUnits(indicator);
    return joins.filter(
      (join, index) =>
        (join.privateResultGeneration != null || join.privateResultState != null) &&
        (!spatialUnit || this.matchesSpatialUnit(join, spatialUnit)) &&
        joins.findIndex(
          (other) =>
            other.spatialUnitId === join.spatialUnitId &&
            (other.privateResultGeneration != null || other.privateResultState != null)
        ) === index
    );
  }

  isMarked(indicator: any, spatialUnit?: any): boolean {
    return this.joins(indicator, spatialUnit).length > 0;
  }

  /** An in-memory lifetime fence, not a permission grant. Use across every asynchronous effect. */
  capture(indicator: any): () => void {
    const metadata = this.metadata(indicator);
    const id = metadata?.indicatorId ?? (typeof indicator === 'string' ? indicator : undefined);
    const context = this.auth.getAuthorizationContext();
    const epoch = this.epochs.get(id) ?? 0;
    if (id && metadata && this.isMarked(metadata)) {
      const values = this.resources.get(id) ?? new Set();
      values.add(metadata);
      this.resources.set(id, values);
    }
    return () => {
      if (context !== this.auth.getAuthorizationContext() || epoch !== (this.epochs.get(id) ?? 0)) {
        throw new Error('Der Datenzugriff hat sich geändert. Bitte die Ansicht erneut öffnen.');
      }
    };
  }

  private async requestSpatialUnitFeatures(id: string, spatialUnitId: string): Promise<any[]> {
    const response: any = await firstValueFrom(
      this.http.get(
        this.cache.getBaseUrlToKomMonitorDataAPI_spatialResource() +
          '/indicators/' +
          encodeURIComponent(id) +
          '/' +
          encodeURIComponent(spatialUnitId) +
          '/without-geometry',
        { headers: new HttpHeaders({ 'Cache-Control': 'no-cache' }) }
      )
    );
    if (Array.isArray(response)) return response;
    if (response?.type === 'FeatureCollection' && Array.isArray(response.features))
      return response.features;
    throw new Error('Ungültige Datenantwort');
  }

  /** Read the areas this report section can currently use, including ordinary indicators. */
  async readSpatialUnitFeatures(
    section: any
  ): Promise<{ features: any[]; assertCurrent: () => void }> {
    const assertCurrent = this.capture(section);
    const unit = this.spatialUnits(section).find(
      (join) => join.spatialUnitId && this.matchesSpatialUnit(join, section.spatialUnitName)
    );
    try {
      if (!unit) throw new Error('Die Raumebene ist aktuell nicht verfügbar.');
      const features = await this.requestSpatialUnitFeatures(
        section.indicatorId,
        unit.spatialUnitId
      );
      assertCurrent();
      return { features, assertCurrent };
    } catch (error) {
      assertCurrent();
      if (this.isMarked(section, section.spatialUnitName)) {
        this.discard(section.indicatorId);
      } else if (error instanceof HttpErrorResponse && [401, 403, 404].includes(error.status)) {
        return { features: [], assertCurrent };
      }
      throw error;
    }
  }

  /** Every action performs a fresh authenticated read, including when all values/images are cached. */
  async ensureAvailable(indicator: any, spatialUnit?: any): Promise<() => void> {
    const metadata = this.metadata(indicator);
    const id = metadata?.indicatorId ?? indicator;
    const assertCurrent = this.capture(indicator);
    let joins = this.joins(indicator, spatialUnit);
    let authorizedEmpty = false;
    if (!joins.length && spatialUnit && this.isMarked(indicator)) {
      if (
        !this.spatialUnits(indicator).some((unit) => this.matchesSpatialUnit(unit, spatialUnit))
      ) {
        joins = this.joins(indicator);
      }
    }
    await Promise.all(
      joins.map(async (join) => {
        try {
          const features = await this.requestSpatialUnitFeatures(id, join.spatialUnitId);
          assertCurrent();
          if (features.length === 0) authorizedEmpty = true;
        } catch {
          assertCurrent();
          this.discard(id);
          throw new Error('Private Ergebnisdaten sind aktuell nicht verfügbar.');
        }
      })
    );
    assertCurrent();
    if (authorizedEmpty) {
      this.discard(id, true);
      return this.capture(indicator);
    }
    return assertCurrent;
  }

  /** Fresh DM values already cross the server gate; reject late replies after a local discard/person change. */
  read<T>(indicator: any, request: Observable<T>): Observable<T> {
    const assertCurrent = this.capture(indicator);
    return request.pipe(
      tap({
        next: () => assertCurrent(),
        error: () => {
          try {
            assertCurrent();
          } catch {
            return;
          }
          if (this.isMarked(indicator))
            this.discard(this.metadata(indicator)?.indicatorId ?? indicator);
        },
      })
    );
  }

  discard(id: string, authorizedEmpty = false): void {
    this.epochs.set(id, (this.epochs.get(id) ?? 0) + 1);
    const resources = this.resources.get(id) ?? new Set<any>();
    const stored = this.indicators.getIndicatorMetadataById(id);
    if (stored) resources.add(stored);
    if (this.selection.selectedIndicator?.indicatorId === id)
      resources.add(this.selection.selectedIndicator);
    for (const resource of resources) {
      if (authorizedEmpty) resource.geoJSON = { type: 'FeatureCollection', features: [] };
      else delete resource.geoJSON;
      delete resource.regionalReferenceValues;
    }
    this.cache.discardIndicatorValues(id);
    if (this.selection.selectedIndicator?.indicatorId === id) {
      this.selection.clearFeatureProperties();
      this.selection.indicatorDataState.set(authorizedEmpty ? 'empty' : 'error');
      this.filters.clearSelectedFeatures();
      this.filters.clearFilteredFeatures();
      this.map.resetMapRefreshState();
      this.map.command({ type: 'clearIndicator' });
      this.chart.indicatorAndMetadataAsBalance = undefined;
      this.chart.isBalanceChecked = false;
    }
    this.invalidated.next(id);
  }
}
