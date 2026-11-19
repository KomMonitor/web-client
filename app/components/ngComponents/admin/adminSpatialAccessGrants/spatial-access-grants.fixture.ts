import { signal } from '@angular/core';
import { SpatialUnitOverviewType } from 'models/data-management-api';
import { GrantOverview, SpatialAccessGrantsPort } from './spatial-access-grants.port';

export const units = [
  { spatialUnitId: 'social', spatialUnitLevel: 'Sozialräume', userPermissions: ['creator'] },
  { spatialUnitId: 'district', spatialUnitLevel: 'Stadtteile', userPermissions: ['viewer'] },
] as SpatialUnitOverviewType[];

export function grant(overrides: Partial<GrantOverview> = {}): GrantOverview {
  return {
    id: 'grant-1',
    spatialUnitId: 'social',
    organizationalUnitId: 'child',
    name: 'Grant one',
    featureIds: ['SR1', 'SR2'],
    georesourceIds: ['G7'],
    createdAt: '',
    updatedAt: '',
    ...overrides,
  };
}

export function portMock() {
  return {
    grants: signal<readonly GrantOverview[]>([grant()]),
    loading: signal(false),
    reload: jest.fn().mockResolvedValue(undefined),
    create: jest.fn().mockResolvedValue(grant()),
    update: jest.fn().mockResolvedValue(grant()),
    delete: jest.fn().mockResolvedValue(undefined),
    loadAreas: jest.fn().mockResolvedValue([
      { id: 'SR1', name: 'Mitte (SR1)' },
      { id: 'SR2', name: 'Mitte (SR2)' },
      { id: 'SR3', name: 'West (SR3)' },
    ]),
    canManage: jest.fn(
      (unit: SpatialUnitOverviewType) => unit.userPermissions?.includes('creator') ?? false
    ),
  } satisfies SpatialAccessGrantsPort;
}
