import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { TranslateModule } from '@ngx-translate/core';
import { ShareHelperService } from 'services/share-helper-service/share-helper.service';
import { SidebarStateService } from 'services/sidebar-state-service/sidebar-state.service';
import { GlobalFilterHelperService } from 'services/global-filter-helper-service/global-filter-helper.service';
import { MetadataBootstrapService } from 'services/metadata-bootstrap-service/metadata-bootstrap.service';

import { UserInterfaceComponent } from './user-interface.component';

describe('UserInterfaceComponent', () => {
  let component: UserInterfaceComponent;
  let fixture: ComponentFixture<UserInterfaceComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      // app-user-login renders the translate pipe, which needs a TranslateStore.
      imports: [UserInterfaceComponent, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(UserInterfaceComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it('opens the georesource selection when the share link contains georesources', () => {
    const shareHelper = TestBed.inject(ShareHelperService);
    jest.spyOn(shareHelper, 'init').mockImplementation(() => {
      shareHelper.sharedGeoresourceIds = ['g-1'];
    });
    jest
      .spyOn(TestBed.inject(GlobalFilterHelperService), 'init')
      .mockImplementation(() => undefined);
    jest
      .spyOn(TestBed.inject(MetadataBootstrapService), 'ensureMetadataLoaded')
      .mockResolvedValue();
    const setActive = jest.spyOn(TestBed.inject(SidebarStateService), 'setActive');

    component.ngOnInit();

    expect(setActive).toHaveBeenCalledWith('sidebarPoiCollapse');
  });
});
