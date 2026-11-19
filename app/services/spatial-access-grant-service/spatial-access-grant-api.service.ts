import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { FeatureCollection } from 'geojson';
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
