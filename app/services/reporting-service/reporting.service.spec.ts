import { TestBed } from '@angular/core/testing';
import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { NotificationService } from 'components/ngComponents/common/notification/notification.service';
import { AuthService } from 'services/auth-service/auth.service';
import { AuthInterceptor } from 'util/interceptors/auth.interceptor';
import * as echarts from 'echarts';

import { ReportingService } from './reporting.service';

describe('ReportingService', () => {
  let service: ReportingService;
  let http: HttpTestingController;
  const section = () => ({
    indicatorId: 'population',
    indicatorName: 'Bevölkerung',
    spatialUnitName: 'Stadtteile',
    applicableSpatialUnits: [{ spatialUnitId: 'districts', spatialUnitName: 'Stadtteile' }],
    indicatorAreaKeys: ['id:center', 'id:east', 'id:north'],
  });
  const probe = (id = 'districts', indicatorId = 'population') =>
    http.expectOne((req) => req.url.endsWith(`/indicators/${indicatorId}/${id}/without-geometry`));

  function setReport(
    indicators: any[],
    pages = indicators.map((templateSection) => ({ templateSection }))
  ) {
    service.workingTemplate.pages = pages;
    service.setValue({
      ...service.currentValue,
      sections: { indicators, georesources: [] },
    });
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(withInterceptorsFromDi()),
        provideHttpClientTesting(),
        { provide: HTTP_INTERCEPTORS, useClass: AuthInterceptor, multi: true },
      ],
    });
    const auth = TestBed.inject(AuthService);
    jest.spyOn(auth, 'isAuthenticated').mockReturnValue(true);
    jest.spyOn(auth, 'ensureValidToken').mockResolvedValue('synthetic-only');
    service = TestBed.inject(ReportingService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('should be created', () => {
    expect(service).toBeTruthy();
  });

  it('discards the entire saved section after a partial spatial grant revocation', async () => {
    const districts = { ...section(), echartsRegisteredMapNames: ['district-overview'] };
    const city = {
      ...section(),
      spatialUnitName: 'Stadt',
      applicableSpatialUnits: [{ spatialUnitId: 'city', spatialUnitName: 'Stadt' }],
      indicatorAreaKeys: ['id:city'],
    };
    const cityPage = { templateSection: city };
    const leafletMap = { remove: jest.fn() };
    const overview: any = {
      templateSection: districts,
      generatedData: {
        tableData: [
          ['Stadtkern', 10],
          ['Ostviertel', 20],
          ['Nordviertel', 30],
        ],
      },
      pageElements: [{ leafletMap, echartsOptions: { series: [{ data: [10, 20, 30] }] } }],
    };
    setReport(
      [districts, city],
      [
        overview,
        ...['Stadtkern', 'Ostviertel', 'Nordviertel'].map((area) => ({
          area,
          templateSection: districts,
        })),
        cityPage,
      ]
    );
    echarts.registerMap('district-overview', {
      type: 'FeatureCollection',
      features: [
        {
          type: 'Feature',
          properties: { ID: 'east' },
          geometry: { type: 'Point', coordinates: [0, 0] },
        },
      ],
    });

    const validation = service.validateForDisplay();
    await Promise.resolve();
    const request = probe();
    expect(request.request.headers.get('Authorization')).toBe('Bearer synthetic-only');
    expect(request.request.headers.get('Cache-Control')).toBe('no-cache');
    request.flush([{ ID: 'center', NAME: 'Stadtkern' }]);
    probe('city').flush([{ ID: 'city' }]);

    (await validation)();
    expect(service.workingTemplate.pages).toEqual([cityPage]);
    expect(service.templateSections.indicators).toEqual([city]);
    expect(overview.generatedData).toBeUndefined();
    expect(overview.pageElements[0].echartsOptions).toBeUndefined();
    expect(leafletMap.remove).toHaveBeenCalledTimes(1);
    expect(echarts.getMap('district-overview')?.geoJson).toEqual({
      type: 'FeatureCollection',
      features: [],
    });
    expect(TestBed.inject(NotificationService).notifications()[0].content).toContain(
      'Die räumlichen Freigaben für Bevölkerung haben sich geändert.'
    );
  });

  it('keeps the baked pages for equal or greater access and matches saved names as a fallback', async () => {
    const districts = section();
    districts.indicatorAreaKeys = service.snapshotIndicatorAreas([
      { properties: { ID: 'center', NAME: 'Old name' } },
      { properties: { ID: 'east' } },
      { properties: { NAME: 'Nordviertel' } },
    ])!;
    setReport([districts]);
    const pages = service.workingTemplate.pages;
    const features = [
      { ID: 'center', NAME: 'Renamed' },
      { id: 'east' },
      { ID: 'north', NAME: 'Nordviertel' },
    ];
    for (const body of [features, [...features, { ID: 'west' }]]) {
      const validation = service.validateForDisplay();
      await Promise.resolve();
      probe().flush(body);
      (await validation)();
      expect(service.workingTemplate.pages).toBe(pages);
      expect(service.workingTemplate.pages).toEqual([{ templateSection: districts }]);
    }
    expect(TestBed.inject(NotificationService).notifications()).toEqual([]);
  });

  it.each([{ result: [] }, { result: { type: 'FeatureCollection', features: [] } }])(
    'removes the section when the authorized response is empty',
    async ({ result }) => {
      setReport([section()]);
      const validation = service.validateForDisplay();
      await Promise.resolve();
      probe().flush(result);
      (await validation)();
      expect(service.workingTemplate.pages).toEqual([]);
    }
  );

  it.each([
    [401, 'Unauthorized'],
    [403, 'Forbidden'],
    [404, 'Not Found'],
  ])(
    'removes an ordinary section on HTTP %i and keeps the remaining report usable',
    async (status, statusText) => {
      const revoked = section();
      const readable = {
        ...section(),
        indicatorId: 'employment',
        indicatorAreaKeys: ['id:center'],
      };
      const revokedPage: any = { templateSection: revoked, generatedData: { tableData: [[10]] } };
      const readablePage = { templateSection: readable };
      setReport([revoked, readable], [revokedPage, readablePage]);

      const validation = service.validateForDisplay();
      await Promise.resolve();
      probe().flush({}, { status, statusText });
      probe('districts', 'employment').flush([{ ID: 'center' }]);

      expect(await validation).not.toThrow();
      expect(service.workingTemplate.pages).toEqual([readablePage]);
      expect(service.templateSections.indicators).toEqual([readable]);
      expect(revokedPage.generatedData).toBeUndefined();
      expect(TestBed.inject(NotificationService).notifications()[0].content).toContain(
        'Die räumlichen Freigaben für Bevölkerung haben sich geändert.'
      );
    }
  );

  it('fails closed on HTTP 503 without discarding the section', async () => {
    const indicator = section();
    setReport([indicator]);

    const validation = service.validateForDisplay();
    const rejected = expect(validation).rejects.toThrow('Freigaben konnten nicht geprüft werden');
    await Promise.resolve();
    probe().flush({}, { status: 503, statusText: 'Service Unavailable' });

    await rejected;
    expect(service.templateSections.indicators).toEqual([indicator]);
    expect(service.workingTemplate.pages).toEqual([{ templateSection: indicator }]);
  });

  it('rechecks the indicator in a reachability section and keeps sections without an indicator', async () => {
    const overlay = { ...section(), georesourceId: 'schools' };
    const poi = { georesourceId: 'hospitals' };
    const overlayPage = { templateSection: overlay, generatedData: { mapImage: 'overlay' } };
    const poiPage = { templateSection: poi };
    setReport([], [overlayPage, poiPage]);
    service.setValue({
      ...service.currentValue,
      sections: { indicators: [], georesources: [overlay, poi] },
    });

    const validate = async (ids: string[]) => {
      const validation = service.validateForDisplay();
      await Promise.resolve();
      probe().flush(ids.map((id) => ({ ID: id })));
      (await validation)();
    };
    await validate(['center', 'east', 'north']);
    expect(service.workingTemplate.pages).toEqual([overlayPage, poiPage]);

    await validate(['center']);
    expect(service.workingTemplate.pages).toEqual([poiPage]);
    expect(service.templateSections.georesources).toEqual([poi]);
    expect(overlayPage.generatedData).toBeUndefined();
  });

  it.each([{ result: {} }, { result: [{ DATE_2020: 10 }] }, { result: null }])(
    'fails closed on an invalid response',
    async ({ result }) => {
      setReport([section()]);
      const validation = service.validateForDisplay();
      const rejected = expect(validation).rejects.toThrow('Freigaben konnten nicht geprüft werden');
      await Promise.resolve();
      probe().flush(result, { status: 200, statusText: 'OK' });
      await rejected;
    }
  );

  it('invalidates an older export guard when a later validation removes a section', async () => {
    setReport([section()]);
    const first = service.validateForDisplay();
    await Promise.resolve();
    probe().flush([{ ID: 'center' }, { ID: 'east' }, { ID: 'north' }]);
    const assertCurrent = await first;

    const second = service.validateForDisplay();
    await Promise.resolve();
    probe().flush([{ ID: 'replacement', NAME: 'Stadtkern' }]);
    (await second)();
    expect(assertCurrent).toThrow('Berichtsinhalt hat sich geändert');
  });
});
