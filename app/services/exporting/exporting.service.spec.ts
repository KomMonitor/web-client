import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { EnvConfigService } from 'services/env-config-service/env-config.service';

import {
  ExportingService,
  MultipleExportParams,
  SingleExportParams,
  SpatialUnitExportParams,
} from './exporting.service';

describe.each(['http://localhost:8080/processes-api/', '/processes-api/'])(
  'ExportingService with configured base %s',
  (baseUrl) => {
    let service: ExportingService;
    let httpMock: HttpTestingController;

    beforeEach(() => {
      const config = { targetUrlToProcessesApi: '' };
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: EnvConfigService, useValue: config },
        ],
      });
      service = TestBed.inject(ExportingService);
      httpMock = TestBed.inject(HttpTestingController);
      // Runtime configuration can be populated after service construction.
      config.targetUrlToProcessesApi = baseUrl;
      jest.spyOn(console, 'log').mockImplementation(() => undefined);
    });

    afterEach(() => {
      httpMock.verify();
      jest.restoreAllMocks();
    });

    function expectExport(process: string, input: string, params: unknown): void {
      const request = httpMock.expectOne(`${baseUrl}processes/${process}/execution`);
      expect(request.request.method).toBe('POST');
      expect(request.request.headers.get('Content-Type')).toBe('application/json');
      expect(request.request.body).toEqual({ inputs: { [input]: { value: params } } });
      request.flush({ status: 'successful' });
    }

    it('sends a single export to the configured Processes API', () => {
      const params: SingleExportParams = {
        crs: 'EPSG:4326',
        georessources: [
          {
            georessource_id: 'resource-1',
            target_time: { mode: 'ALL' },
            download_format: ['GEOJSON'],
          },
        ],
      };

      service.executeSingleExport(params).subscribe();

      expectExport('SingleExport', 'single_export', params);
    });

    it('sends a spatial unit export to the configured Processes API', () => {
      const params: SpatialUnitExportParams = {
        crs: 'EPSG:4326',
        spatial_unit_id: 'spatial-unit-1',
        download_format: ['GEOPACKAGE'],
        indicators: [{ indicator_id: 'indicator-1', target_time: { mode: 'ALL' } }],
      };

      service.executeSpatialUnitExport(params).subscribe();

      expectExport('SpatialUnitExport', 'spatial_unit', params);
    });

    it('sends a multiple export to the configured Processes API', () => {
      const params: MultipleExportParams = {
        crs: 'EPSG:4326',
        indicators: [
          {
            indicator_id: 'indicator-1',
            spatial_unit_ids: ['spatial-unit-1'],
            target_time: { mode: 'ALL' },
          },
        ],
      };

      service.executeMultipleExport(params).subscribe();

      expectExport('MultipleExport', 'multiple_export', params);
    });
  }
);
