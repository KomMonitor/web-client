import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { ImportAnalysisService } from './import-analysis.service';

describe('ImportAnalysisService additive contract', () => {
  let service: ImportAnalysisService;
  let http: HttpTestingController;
  const request = {
    converter: { name: 'CSV', encoding: 'UTF-8', mimeType: 'text/csv', parameters: [] },
  };
  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: EnvConfigService, useValue: { targetUrlToImporterService: '/importer/' } },
      ],
    });
    service = TestBed.inject(ImportAnalysisService);
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  it('sends real uploads as file plus typed JSON request part', () => {
    const file = new File(['ID;Wert\n001;3'], 'werte.csv');
    service.analyse(request, file).subscribe();
    const call = http.expectOne('/importer/analysis');
    expect(call.request.method).toBe('POST');
    expect(call.request.body.get('file').name).toBe(file.name);
    expect(call.request.body.get('file').size).toBe(file.size);
    expect(call.request.body.get('request').type).toBe('application/json');
    call.flush({});
  });
  it('sends service definitions only to the configured importer', () => {
    const dataSource = {
      type: 'HTTP',
      parameters: [{ name: 'URL', value: 'https://example.invalid/source' }],
    };
    service.analyse({ ...request, dataSource }).subscribe();
    const call = http.expectOne('/importer/analysis');
    expect(call.request.body.dataSource).toEqual(dataSource);
    call.flush({});
  });
  it('uses the additive preview and scoped deletion endpoints', () => {
    service
      .preview('a/b', {
        ...request,
        spatialPropertyMapping: {
          identifierProperty: 'ID',
          nameProperty: 'Name',
          keepAttributes: true,
          keepMissingOrNullValueAttributes: true,
          attributes: [],
        },
      })
      .subscribe();
    http.expectOne('/importer/analysis/a%2Fb/preview').flush({});
    service.remove('a/b').subscribe();
    const removal = http.expectOne('/importer/analysis/a%2Fb');
    expect(removal.request.method).toBe('DELETE');
    removal.flush(null);
  });
});
