import { Injectable, inject, signal } from '@angular/core';
import { SpatialAccessGrantInput, SpatialAccessGrantOverview } from 'models/data-management-api';
import {
  SpatialAccessGrantApiService,
  SpatialAccessGrantFilter,
} from './spatial-access-grant-api.service';

@Injectable({ providedIn: 'root' })
export class SpatialAccessGrantStore {
  private readonly api = inject(SpatialAccessGrantApiService);
  private readonly entries = signal<SpatialAccessGrantOverview[]>([]);
  private readonly currentFilter = signal<SpatialAccessGrantFilter>({});
  private readonly pending = signal(false);
  private generation = 0;

  readonly grants = this.entries.asReadonly();
  readonly filters = this.currentFilter.asReadonly();
  readonly loading = this.pending.asReadonly();

  async setFilters(filters: SpatialAccessGrantFilter): Promise<void> {
    this.currentFilter.set({ ...filters });
    await this.reload();
  }

  async reload(): Promise<void> {
    const generation = ++this.generation;
    this.pending.set(true);
    try {
      const grants = await this.api.getGrants(this.currentFilter());
      if (generation === this.generation) this.entries.set(grants);
    } finally {
      if (generation === this.generation) this.pending.set(false);
    }
  }

  async createGrant(input: SpatialAccessGrantInput): Promise<SpatialAccessGrantOverview> {
    const grant = await this.api.createGrant(input);
    await this.reload();
    return grant;
  }

  async updateGrant(
    id: string,
    input: SpatialAccessGrantInput
  ): Promise<SpatialAccessGrantOverview> {
    const grant = await this.api.updateGrant(id, input);
    await this.reload();
    return grant;
  }

  async deleteGrant(id: string): Promise<void> {
    await this.api.deleteGrant(id);
    await this.reload();
  }
}
