import { NO_ERRORS_SCHEMA } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideRouter } from '@angular/router';
import { provideNoopAnimations } from '@angular/platform-browser/animations';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { MapErrorNotificationService } from 'services/map-error-notification-service/map-error-notification.service';
import { ReportingService } from 'services/reporting-service/reporting.service';

import { GenerateReportComponent } from './generate-report.component';

describe('GenerateReportComponent', () => {
  let component: GenerateReportComponent;
  let fixture: ComponentFixture<GenerateReportComponent>;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [GenerateReportComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([]),
        provideNoopAnimations(),
        NgbActiveModal,
      ],
      schemas: [NO_ERRORS_SCHEMA],
    });
    fixture = TestBed.createComponent(GenerateReportComponent);
    component = fixture.componentInstance;
  });

  it('should create', () => {
    expect(component).toBeTruthy();
  });

  it.each([
    { status: 503, statusText: 'Unavailable', message: 'Freigaben konnten nicht geprüft werden' },
    { status: 200, statusText: 'OK', message: 'Keine aktuell verfügbaren Berichtsseiten.' },
  ])(
    'does not generate a PDF after a spatial access check with HTTP $status',
    async ({ status, statusText, message }) => {
      const reporting = TestBed.inject(ReportingService);
      const section = {
        indicatorId: 'population',
        spatialUnitName: 'Stadtteile',
        applicableSpatialUnits: [{ spatialUnitId: 'districts', spatialUnitName: 'Stadtteile' }],
        indicatorAreaKeys: ['id:center'],
      };
      reporting.workingTemplate.pages = [{ templateSection: section }];
      const generatePdf = jest.spyOn(component, 'generatePdfReport');
      const notify = jest.spyOn(
        TestBed.inject(MapErrorNotificationService),
        'displayMapApplicationError'
      );
      const consoleError = jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const http = TestBed.inject(HttpTestingController);
      try {
        const pending = component.generateReport('pdf');
        http
          .expectOne((req) => req.url.endsWith('/indicators/population/districts/without-geometry'))
          .flush([], { status, statusText });
        await pending;
        expect(generatePdf).not.toHaveBeenCalled();
        expect(notify).toHaveBeenCalledWith(expect.stringContaining(message));
        http.verify();
      } finally {
        consoleError.mockRestore();
      }
    }
  );
});
