import { Injectable, inject } from '@angular/core';
import { SpatialUnitOverviewType } from 'models/data-management-api';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { SpatialAccessGrantApiService } from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { SpatialAccessGrantStore } from 'services/spatial-access-grant-service/spatial-access-grant.store';
import { GrantFilter, GrantInput, SpatialAccessGrantsPort } from './spatial-access-grants.port';

@Injectable()
export class SpatialAccessGrantsAdapter implements SpatialAccessGrantsPort {
  private readonly store = inject(SpatialAccessGrantStore);
  private readonly api = inject(SpatialAccessGrantApiService);
  private readonly access = inject(AccessControlService);

  readonly grants = this.store.grants;
  readonly loading = this.store.loading;

  reload(filter: GrantFilter): Promise<void> {
    return this.store.setFilters(filter);
  }

  create(input: GrantInput): Promise<unknown> {
    return this.store.createGrant(input);
  }

  update(id: string, input: GrantInput): Promise<unknown> {
    return this.store.updateGrant(id, input);
  }

  delete(id: string): Promise<void> {
    return this.store.deleteGrant(id);
  }

  loadAreas(spatialUnitId: string) {
    return this.api.getAreas(spatialUnitId);
  }

  canManage(spatialUnit: SpatialUnitOverviewType): boolean {
    return this.access.canManageSpatialAccessGrantsOf(spatialUnit);
  }
}
