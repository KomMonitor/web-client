import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { APP_BASE_HREF, PlatformLocation } from '@angular/common';
import { MOCK_PLATFORM_LOCATION_CONFIG, MockPlatformLocation } from '@angular/common/testing';
import { convertToParamMap } from '@angular/router';

import { ShareHelperService } from './share-helper.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { PoiPresentationService } from 'services/poi-presentation-service/poi-presentation.service';

describe('ShareHelperService', () => {
  let service: ShareHelperService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    service = TestBed.inject(ShareHelperService);
  });

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  describe('setShareLinkParam_currentHierarchyId', () => {
    it('adds the hierarchy param when a hierarchy id is given', () => {
      service.setShareLinkParam_currentHierarchyId('some-hierarchy-id');

      expect(service.queryParamMap.get(service.paramName_hierarchyId)).toBe('some-hierarchy-id');
    });

    it('removes a previously set hierarchy param when no hierarchy is selected', () => {
      service.setShareLinkParam_currentHierarchyId('some-hierarchy-id');
      service.setShareLinkParam_currentHierarchyId(undefined);

      expect(service.queryParamMap.has(service.paramName_hierarchyId)).toBe(false);
    });

    it('parses comma-separated georesource ids from a share link', () => {
      service.applyQueryParams(convertToParamMap({ georesources: 'id1, id2,,id3 ' }));

      expect(service.sharedGeoresourceIds).toEqual(['id1', 'id2', 'id3']);
    });

    it('shows POI labels for shared georesources when symbolStyle is symbols_labels', () => {
      service.applyQueryParams(
        convertToParamMap({ georesources: 'id1,id2', symbolStyle: 'symbols_labels' })
      );
      const presentation = TestBed.inject(PoiPresentationService);

      expect(presentation.isPoiLabelVisible('id1')).toBe(true);
      expect(presentation.isPoiLabelVisible('id2')).toBe(true);
    });

    it('hides POI labels for shared georesources when symbolStyle is symbols', () => {
      const presentation = TestBed.inject(PoiPresentationService);
      presentation.setPoiLabelVisibility('id1', true);
      presentation.setPoiLabelVisibility('id2', true);

      service.applyQueryParams(
        convertToParamMap({ georesources: 'id1,id2', symbolStyle: 'symbols' })
      );

      expect(presentation.isPoiLabelVisible('id1')).toBe(false);
      expect(presentation.isPoiLabelVisible('id2')).toBe(false);
    });

    it('applies hideIndicator=true as a startup option', () => {
      service.applyQueryParams(convertToParamMap({ hideIndicator: 'true' }));

      expect(TestBed.inject(EnvConfigService).hideIndicator).toBe(true);
    });

    it('adds and clears georesource ids in generated share-link parameters', () => {
      service.setShareLinkParam_currentGeoresourceIds(['id1', 'id2']);
      expect(service.queryParamMap.get('georesources')).toBe('id1,id2');

      service.setShareLinkParam_currentGeoresourceIds([]);
      expect(service.queryParamMap.has('georesources')).toBe(false);
    });
  });
});

// Regression: the link used to be built as origin + '/' + route, which drops the
// sub-path the app is deployed under (e.g. /v6/ui/), so shared links led nowhere.
describe('ShareHelperService under a sub-path', () => {
  it('keeps the base href in the share link', () => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        { provide: APP_BASE_HREF, useValue: '/v6/ui/' },
        { provide: PlatformLocation, useClass: MockPlatformLocation },
        {
          provide: MOCK_PLATFORM_LOCATION_CONFIG,
          useValue: { startUrl: 'http://localhost/v6/ui/', appBaseHref: '/v6/ui/' },
        },
      ],
    });
    const service = TestBed.inject(ShareHelperService);
    jest.spyOn(service, 'setShareLinkParam_mapExtent').mockImplementation(() => undefined);
    jest.spyOn(service, 'setShareLinkParam_currentIndicatorId').mockImplementation(() => undefined);
    jest
      .spyOn(service, 'setShareLinkParam_currentSpatialUnitName')
      .mockImplementation(() => undefined);
    service.setShareLinkParam('ind', 'abc');

    service.generateCurrentShareLink();

    expect(service.currentShareLink).toBe(`${window.location.origin}/v6/ui/?share=true&ind=abc`);
  });
});
