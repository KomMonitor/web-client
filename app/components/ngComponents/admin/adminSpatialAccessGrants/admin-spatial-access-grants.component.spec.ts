import { SpatialAccessGrantApiService } from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { TestBed, ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import { AdminModalService } from '../adminShared/modal/admin-modal.service';
import { AdminSpatialAccessGrantsComponent } from './admin-spatial-access-grants.component';
import { GrantEditModalComponent } from './grant-edit-modal.component';
import { GrantDeleteModalComponent } from './grant-delete-modal.component';
import { SPATIAL_ACCESS_GRANTS } from './spatial-access-grants.port';
import { grant, portMock, units } from './spatial-access-grants.fixture';
import { GrantPreviewComponent } from './grant-preview.component';

export function metadataProviders() {
  return [
    { provide: SpatialUnitMetadataStoreService, useValue: { availableSpatialUnits: units } },
    {
      provide: GeoresourceMetadataStoreService,
      useValue: { availableGeoresources: [{ georesourceId: 'G1', datasetName: 'Parks' }] },
    },
    {
      provide: AccessControlService,
      useValue: {
        accessControl: [
          { organizationalUnitId: 'root', name: 'Mandant' },
          { organizationalUnitId: 'child', name: 'Kommune', parentId: 'root' },
        ],
      },
    },
  ];
}

describe('AdminSpatialAccessGrantsComponent with V2 contract mock', () => {
  let fixture: ComponentFixture<AdminSpatialAccessGrantsComponent>;
  let component: AdminSpatialAccessGrantsComponent;
  let port: ReturnType<typeof portMock>;
  let modals: { open: jest.Mock };
  beforeEach(async () => {
    port = portMock();
    modals = { open: jest.fn().mockResolvedValue(undefined) };
    port.grants.set([
      grant(),
      grant({
        id: 'g2',
        name: 'District grant',
        spatialUnitId: 'district',
        organizationalUnitId: 'root',
      }),
    ]);
    await TestBed.configureTestingModule({
      imports: [AdminSpatialAccessGrantsComponent, TranslateModule.forRoot()],
      providers: [
        ...metadataProviders(),
        { provide: SpatialAccessGrantApiService, useValue: {} },
        { provide: SPATIAL_ACCESS_GRANTS, useValue: port },
        { provide: AdminModalService, useValue: modals },
      ],
    })
      .overrideComponent(AdminSpatialAccessGrantsComponent, {
        set: { providers: [{ provide: SPATIAL_ACCESS_GRANTS, useValue: port }] },
      })
      .compileComponents();
    fixture = TestBed.createComponent(AdminSpatialAccessGrantsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  });

  it('renders API rows, counts and full group paths then filters by level and group', async () => {
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(2);
    expect(fixture.nativeElement.textContent).toContain('Mandant / Kommune');
    expect(fixture.nativeElement.textContent).toContain('Sozialräume');
    const select: HTMLSelectElement = fixture.nativeElement.querySelector('#grant-spatial-filter');
    select.value = 'social';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
    expect(port.reload).toHaveBeenLastCalledWith({
      spatialUnitId: 'social',
      organizationalUnitId: undefined,
    });
    expect(fixture.nativeElement.querySelectorAll('tbody tr').length).toBe(1);
    component.groupFilter.set('root');
    await component.reload();
    fixture.detectChanges();
    expect(component.grants()).toHaveLength(0);
  });

  it('binds preview choices to manageable levels and the existing visible group paths', () => {
    const preview = fixture.debugElement.query(
      By.directive(GrantPreviewComponent)
    ).componentInstance;
    expect(preview.units).toEqual([units[0]]);
    expect(preview.groups).toEqual([
      { id: 'root', name: 'Mandant' },
      { id: 'child', name: 'Mandant / Kommune' },
    ]);
    expect(preview.result()).toBeNull();
  });

  it('keeps the page usable after list read failure', async () => {
    port.reload.mockRejectedValue(new Error('offline'));
    await component.reload();
    fixture.detectChanges();
    expect(component.grants()).toEqual([]);
    expect(fixture.nativeElement.textContent).toContain('ADMIN_SPATIAL_ACCESS_GRANTS.EMPTY');
    expect(fixture.nativeElement.querySelector('#grant-spatial-filter').disabled).toBe(false);
  });

  it('offers compact actions with translated accessible names and tooltips', async () => {
    const buttons: HTMLButtonElement[] = [
      ...fixture.nativeElement.querySelectorAll('tbody tr:first-child .grant-actions button'),
    ];
    const actions = ['EDIT', 'DELETE'];
    expect(buttons).toHaveLength(2);
    buttons.forEach((button, index) => {
      const label = `ADMIN_SPATIAL_ACCESS_GRANTS.${actions[index]}`;
      expect(button.getAttribute('aria-label')).toBe(label);
      expect(button.title).toBe(label);
      expect(button.textContent?.trim()).toBe('');
      expect(button.querySelector('i')?.getAttribute('aria-hidden')).toBe('true');
    });
    buttons[0].click();
    await fixture.whenStable();
    expect(modals.open).toHaveBeenLastCalledWith(
      GrantEditModalComponent,
      expect.anything(),
      expect.objectContaining({ grant: port.grants()[0] })
    );
    buttons[1].click();
    await fixture.whenStable();
    expect(modals.open).toHaveBeenLastCalledWith(
      GrantDeleteModalComponent,
      expect.anything(),
      expect.objectContaining({ grant: port.grants()[0] })
    );
  });

  it('only offers creator levels and disables edit/delete on viewer levels', async () => {
    const rows = fixture.nativeElement.querySelectorAll('tbody tr');
    expect(rows[0].querySelector('button').disabled).toBe(false);
    expect(rows[1].querySelector('button').disabled).toBe(true);
    await component.edit();
    expect(modals.open).toHaveBeenCalledWith(
      GrantEditModalComponent,
      expect.anything(),
      expect.objectContaining({ units: [units[0]], referenceUnits: units })
    );
    modals.open.mockClear();
    await component.edit(port.grants()[1]);
    await component.remove(port.grants()[1]);
    expect(modals.open).not.toHaveBeenCalled();
  });

  it('supports all levels when V2 grants administration permission', async () => {
    port.canManage.mockReturnValue(true);
    // Permissions are signal-derived in V2; rebuild page to model a new login.
    fixture.destroy();
    fixture = TestBed.createComponent(AdminSpatialAccessGrantsComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(component.manageableUnits()).toHaveLength(2);
    expect(
      [...fixture.nativeElement.querySelectorAll('tbody button')].every(
        (button: HTMLButtonElement) => !button.disabled
      )
    ).toBe(true);
  });

  it('opens delete with the saved grant and cancellation triggers no write', async () => {
    await component.remove(port.grants()[0]);
    expect(modals.open).toHaveBeenCalledWith(
      GrantDeleteModalComponent,
      expect.anything(),
      expect.objectContaining({ grant: port.grants()[0] })
    );
    expect(port.delete).not.toHaveBeenCalled();
  });

  it('shows loading state instead of stale table rows', () => {
    port.loading.set(true);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('table')).toBeNull();
    expect(fixture.nativeElement.textContent).toContain('ADMIN_SPATIAL_ACCESS_GRANTS.LOADING');
  });

  it('shows reloaded computed counts and highlighted r6 error statuses', async () => {
    port.reload.mockImplementation(async () => {
      port.grants.set([
        grant({
          referenceSpatialUnitId: 'district',
          referenceFeatureId: 'D1',
          assignmentStatus: 'AKTUELL',
        }),
        grant({
          id: 'failed',
          referenceSpatialUnitId: 'district',
          referenceFeatureId: 'D2',
          featureIds: [],
          assignmentStatus: 'FEHLER',
          assignmentMessage: 'Calculation unavailable',
        }),
        grant({
          id: 'missing',
          referenceSpatialUnitId: 'deleted',
          referenceFeatureId: 'D3',
          featureIds: [],
          assignmentStatus: 'REFERENZ_FEHLT',
        }),
      ]);
    });
    await component.reload();
    fixture.detectChanges();
    const rows = fixture.nativeElement.querySelectorAll('tbody tr');
    expect(rows[0].querySelectorAll('td')[3].textContent).toContain('2');
    expect(rows[0].querySelector('.text-bg-success').textContent).toContain('STATUS_AKTUELL');
    expect(rows[1].querySelector('.text-bg-danger').textContent).toContain('STATUS_FEHLER');
    expect(rows[1].textContent).toContain('Calculation unavailable');
    expect(rows[2].querySelector('.text-bg-warning').textContent).toContain(
      'STATUS_REFERENZ_FEHLT'
    );
  });
});
