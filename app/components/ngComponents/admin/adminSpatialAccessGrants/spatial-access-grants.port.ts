import { InjectionToken, Signal } from '@angular/core';
import { SpatialUnitOverviewType } from 'models/data-management-api';

/** SpatialAccessGrantsAdapter connects the UI to the grant store, API and access checks. */
export interface GrantInput {
  spatialUnitId: string;
  organizationalUnitId: string;
  name: string;
  featureIds?: string[];
  georesourceIds: string[];
  referenceSpatialUnitId?: string;
  referenceFeatureId?: string;
}

export interface GrantOverview extends GrantInput {
  id: string;
  featureIds: string[];
  createdAt: string;
  updatedAt: string;
  assignmentStatus?: 'AKTUELL' | 'FEHLER' | 'REFERENZ_FEHLT';
  assignmentComputedAt?: string;
  assignmentMessage?: string;
}

export interface GrantFilter {
  spatialUnitId?: string;
  organizationalUnitId?: string;
}

export interface GrantArea {
  id: string;
  name: string;
}

export interface SpatialAccessGrantsPort {
  readonly grants: Signal<readonly GrantOverview[]>;
  readonly loading: Signal<boolean>;
  reload(filter: GrantFilter): Promise<void>;
  /** Writes reject on failure and reload the current filtered list on success. */
  create(input: GrantInput): Promise<unknown>;
  update(id: string, input: GrantInput): Promise<unknown>;
  delete(id: string): Promise<unknown>;
  /** Deduplified by ID across all versions; name is the unique display text Name (ID). */
  loadAreas(spatialUnitId: string): Promise<readonly GrantArea[]>;
  canManage(spatialUnit: SpatialUnitOverviewType): boolean;
}

export const SPATIAL_ACCESS_GRANTS = new InjectionToken<SpatialAccessGrantsPort>(
  'SPATIAL_ACCESS_GRANTS'
);
