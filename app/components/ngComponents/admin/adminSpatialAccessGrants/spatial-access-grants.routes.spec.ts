import { NO_ERRORS_SCHEMA } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, RouterLink, RouterLinkActive, RouterOutlet, provideRouter } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { routes } from '../../../../app.routes';
import { AuthService } from 'services/auth-service/auth.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { MetadataBootstrapService } from 'services/metadata-bootstrap-service/metadata-bootstrap.service';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import { AdminComponent } from '../admin.component';
import { AdminModalService } from '../adminShared/modal/admin-modal.service';
import { AdminSpatialAccessGrantsComponent } from './admin-spatial-access-grants.component';
import { SPATIAL_ACCESS_GRANTS } from './spatial-access-grants.port';
import { grant, units } from './spatial-access-grants.fixture';
import { SpatialAccessGrantsAdapter } from './spatial-access-grants.adapter';
import { SpatialAccessGrantApiService } from 'services/spatial-access-grant-service/spatial-access-grant-api.service';

// The map application is outside this route's boundary and must not bootstrap in this test.
jest.mock('../../userInterface/user-interface.component', () => ({
  UserInterfaceComponent: class {},
}));

describe('spatial access grant admin route', () => {
  it('navigates directly through the existing guard and follows the real navigation link', async () => {
    const getGrants = jest.fn().mockResolvedValue([grant()]);
    await TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        provideRouter(routes),
        { provide: SpatialAccessGrantApiService, useValue: { getGrants } },
        { provide: SpatialUnitMetadataStoreService, useValue: { availableSpatialUnits: units } },
        { provide: GeoresourceMetadataStoreService, useValue: { availableGeoresources: [] } },
        {
          provide: AccessControlService,
          useValue: { accessControl: [], canManageSpatialAccessGrantsOf: () => true },
        },
        { provide: AdminModalService, useValue: { open: jest.fn() } },
        { provide: MetadataBootstrapService, useValue: { ensureMetadataLoaded: jest.fn() } },
        { provide: EnvConfigService, useValue: { enableKeycloakSecurity: true } },
        {
          provide: AuthService,
          useValue: {
            isAuthenticated: () => true,
            getTokenParsed: () => ({ realm_access: { roles: ['kommune-editor'] } }),
          },
        },
      ],
    })
      .overrideComponent(AdminComponent, {
        set: {
          imports: [TranslateModule, RouterOutlet, RouterLink, RouterLinkActive],
          schemas: [NO_ERRORS_SCHEMA],
        },
      })
      .compileComponents();
    const harness = await RouterTestingHarness.create();
    const admin = await harness.navigateByUrl(
      '/administration/spatial-access-grants',
      AdminComponent
    );
    harness.detectChanges();
    await harness.fixture.whenStable();
    harness.detectChanges();
    const page = harness.fixture.debugElement.query(
      By.directive(AdminSpatialAccessGrantsComponent)
    );
    expect(page.injector.get(SPATIAL_ACCESS_GRANTS)).toBeInstanceOf(SpatialAccessGrantsAdapter);
    expect(getGrants).toHaveBeenCalledTimes(1);
    expect(page.componentInstance.grants()).toEqual([grant()]);
    expect(
      harness.routeNativeElement?.querySelector('app-admin-spatial-access-grants')
    ).not.toBeNull();
    expect(admin.isGeodataMgmtExpanded()).toBe(true);
    const link = harness.routeNativeElement!.querySelector<HTMLAnchorElement>(
      'a[href="/administration/spatial-access-grants"]'
    )!;
    expect(link).not.toBeNull();
    expect(link.classList.contains('active')).toBe(true);
    expect(link.parentElement!.classList.contains('d-none')).toBe(false);
    const router = TestBed.inject(Router);
    await router.navigateByUrl('/administration/spatial-access-grants?from=test');
    // Return through the existing nav entry; its routerLink is relative to administration.
    link.click();
    await harness.fixture.whenStable();
    harness.detectChanges();
    expect(router.url).toBe('/administration/spatial-access-grants');
    expect(
      harness.routeNativeElement!.querySelector('app-admin-spatial-access-grants')
    ).not.toBeNull();
    expect(
      await routes[0].children!.find((route) => route.path === 'spatial-access-grants')!
        .loadComponent!()
    ).toBe(AdminSpatialAccessGrantsComponent);
  });
});
