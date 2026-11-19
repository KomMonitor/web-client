import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Feature, FeatureCollection } from 'geojson';
import { operations } from 'models/data-management-api.generated';
import {
  SpatialAccessGrantEffectiveType,
  SpatialAccessGrantInput,
  SpatialAccessGrantOverview,
} from 'models/data-management-api';
import { firstValueFrom } from 'rxjs';
import { EnvConfigService } from 'services/env-config-service/env-config.service';

export interface SpatialAccessGrantFilter {
  spatialUnitId?: string;
  organizationalUnitId?: string;
}

/** The name includes the ID because dual-list-box identifies entries by name. */
export interface SpatialAccessGrantArea {
  id: string;
  name: string;
}

export interface SpatialAccessGrantMapArea extends SpatialAccessGrantArea {
  feature: Feature;
}

export class GrantMapGeometryError extends Error {
  constructor(readonly reason: 'crs' | 'geometry') {
    super(reason);
  }
}

@Injectable({ providedIn: 'root' })
export class SpatialAccessGrantApiService {
  private readonly http = inject(HttpClient);
  private readonly env = inject(EnvConfigService);

  private get baseUrl(): string {
    return `${this.env.baseUrlToKomMonitorDataAPI}/v1/spatial-access-grants`;
  }

  async getGrants(filter: SpatialAccessGrantFilter = {}): Promise<SpatialAccessGrantOverview[]> {
    let params = new HttpParams();
    if (filter.spatialUnitId) params = params.set('spatialUnitId', filter.spatialUnitId);
    if (filter.organizationalUnitId) {
      params = params.set('organizationalUnitId', filter.organizationalUnitId);
    }
    try {
      return (
        (await firstValueFrom(
          this.http.get<SpatialAccessGrantOverview[]>(this.baseUrl, { params })
        )) ?? []
      );
    } catch {
      return [];
    }
  }

  async getGrant(id: string): Promise<SpatialAccessGrantOverview | null> {
    try {
      return await firstValueFrom(
        this.http.get<SpatialAccessGrantOverview>(`${this.baseUrl}/${encodeURIComponent(id)}`)
      );
    } catch {
      return null;
    }
  }

  // Preserve HttpErrorResponse, including its status and structured server body.
  async createGrant(input: SpatialAccessGrantInput): Promise<SpatialAccessGrantOverview> {
    return await firstValueFrom(this.http.post<SpatialAccessGrantOverview>(this.baseUrl, input));
  }

  async updateGrant(
    id: string,
    input: SpatialAccessGrantInput
  ): Promise<SpatialAccessGrantOverview> {
    return await firstValueFrom(
      this.http.put<SpatialAccessGrantOverview>(`${this.baseUrl}/${encodeURIComponent(id)}`, input)
    );
  }

  async deleteGrant(id: string): Promise<void> {
    await firstValueFrom(this.http.delete(`${this.baseUrl}/${encodeURIComponent(id)}`));
  }

  async getEffectiveGrant(
    spatialUnitId: string,
    organizationalUnitId: string
  ): Promise<SpatialAccessGrantEffectiveType | null> {
    try {
      return await firstValueFrom(
        this.http.get<SpatialAccessGrantEffectiveType>(`${this.baseUrl}/effective`, {
          params: { spatialUnitId, organizationalUnitId },
        })
      );
    } catch {
      return null;
    }
  }

  /** Display projection only. List IDs continue to come from the unchanged getAreas path. */
  async getMapAreas(spatialUnitId: string): Promise<SpatialAccessGrantMapArea[]> {
    const params = {
      simplifyGeometries: 'medium',
      targetSrid: 4326,
    } satisfies NonNullable<operations['getAllSpatialUnitFeaturesById']['parameters']['query']>;
    const collection = await firstValueFrom(
      this.http.get<
        FeatureCollection & { crs?: { type?: string; properties?: { name?: string } } }
      >(
        `${this.env.baseUrlToKomMonitorDataAPI}/spatial-units/${encodeURIComponent(spatialUnitId)}/allFeatures`,
        { params }
      )
    );
    // Do not guess a missing source CRS or relabel unprojected coordinates.
    const crs = collection?.crs;
    if (
      crs?.type !== 'name' ||
      !/^(?:EPSG:4326|urn:ogc:def:crs:EPSG::4326|http:\/\/www\.opengis\.net\/def\/crs\/EPSG\/0\/4326)$/.test(
        crs.properties?.name ?? ''
      )
    )
      throw new GrantMapGeometryError('crs');
    if (collection.type !== 'FeatureCollection' || !Array.isArray(collection.features))
      throw new GrantMapGeometryError('geometry');
    const latest = new Map<string, { feature: Feature; date: number }>();
    for (const feature of collection.features) {
      const raw = feature.properties?.[this.env.FEATURE_ID_PROPERTY_NAME];
      if (raw === undefined || raw === null || raw === '') continue;
      const id = String(raw);
      const parsed = Date.parse(
        feature.properties?.[this.env.VALID_START_DATE_PROPERTY_NAME ?? 'validStartDate']
      );
      const date = Number.isFinite(parsed) ? parsed : -Infinity;
      if (!latest.has(id) || date > latest.get(id)!.date) latest.set(id, { feature, date });
    }
    return [...latest].map(([id, { feature }]) => {
      this.validateMapGeometry(feature);
      const name = feature.properties?.[this.env.FEATURE_NAME_PROPERTY_NAME];
      return { id, name: `${name ?? id} (${id})`, feature: { ...feature, id } };
    });
  }

  private validateMapGeometry(feature: Feature): void {
    const geometry = feature.geometry;
    const position = (point: number[]) =>
      Array.isArray(point) &&
      point.length >= 2 &&
      point.every(Number.isFinite) &&
      Math.abs(point[0]) <= 180 &&
      Math.abs(point[1]) <= 90;
    const ring = (points: number[][]) =>
      Array.isArray(points) &&
      points.length >= 4 &&
      points.every(position) &&
      points[0][0] === points[points.length - 1][0] &&
      points[0][1] === points[points.length - 1][1];
    const polygon = (rings: number[][][]) =>
      Array.isArray(rings) && rings.length > 0 && rings.every(ring);
    if (
      !geometry ||
      !(geometry.type === 'Polygon'
        ? polygon(geometry.coordinates)
        : geometry.type === 'MultiPolygon' &&
          geometry.coordinates.length > 0 &&
          geometry.coordinates.every(polygon))
    )
      throw new GrantMapGeometryError('geometry');
  }

  /** All historical versions contribute IDs; the first name of each ID is retained. */
  async getAreas(spatialUnitId: string): Promise<SpatialAccessGrantArea[]> {
    try {
      const collection = await firstValueFrom(
        this.http.get<FeatureCollection>(
          `${this.env.baseUrlToKomMonitorDataAPI}/spatial-units/${encodeURIComponent(spatialUnitId)}/allFeatures`,
          { params: { simplifyGeometries: 'strong' } }
        )
      );
      const areas = new Map<string, SpatialAccessGrantArea>();
      for (const feature of collection?.features ?? []) {
        const properties = feature.properties;
        const rawId = properties?.[this.env.FEATURE_ID_PROPERTY_NAME];
        if (rawId === undefined || rawId === null || rawId === '') continue;
        const id = String(rawId);
        if (areas.has(id)) continue;
        const name = properties?.[this.env.FEATURE_NAME_PROPERTY_NAME];
        areas.set(id, { id, name: `${name ?? id} (${id})` });
      }
      return [...areas.values()];
    } catch {
      return [];
    }
  }
}
