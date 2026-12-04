import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { readFileSync } from 'fs';
import { join } from 'path';
import * as L from 'leaflet';
import { SpatialAccessGrantEffectiveType } from 'models/data-management-api';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { GrantPreviewComponent } from './grant-preview.component';
import { SpatialAccessGrantMapComponent } from './spatial-access-grant-map.component';
import { units } from './spatial-access-grants.fixture';

jest.mock('leaflet', () => ({
  map: jest.fn(() => ({ fitBounds: jest.fn(), invalidateSize: jest.fn(), remove: jest.fn() })),
  geoJSON: jest.fn((features, options) => {
    const entries = features.map((feature) => ({ feature, style: options.style(feature) }));
    return {
      entries,
      addTo() {
        return this;
      },
      remove: jest.fn(),
      setStyle: jest.fn((style) =>
        entries.forEach((entry) => {
          entry.style = style(entry.feature);
        })
      ),
      getBounds: () => ({ isValid: () => features.length > 0 }),
    };
  }),
}));

const BASE = '/data';
const URL = `${BASE}/v1/spatial-access-grants/effective`;
const MAP = `${BASE}/spatial-units/social/allFeatures`;
const collection = (ids = ['SR1', 'SR2', 'SR3', 'SR4']) => ({
  type: 'FeatureCollection',
  crs: { type: 'name', properties: { name: 'EPSG:4326' } },
  features: ids.map((id) => ({
    type: 'Feature',
    id: `record-${id}`,
    properties: { CODE: id, TITLE: id, FROM: '2026-01-01' },
    geometry: {
      type: 'Polygon',
      coordinates: [
        [
          [9, 51],
          [9.01, 51],
          [9.01, 51.01],
          [9, 51],
        ],
      ],
    },
  })),
});

describe('grant preview against the r6 HTTP contract', () => {
  let fixture: ComponentFixture<GrantPreviewComponent>;
  let component: GrantPreviewComponent;
  let http: HttpTestingController;
  let translate: TranslateService;
  const text = () => fixture.nativeElement.textContent.replace(/\s+/g, ' ');
  const map = () => fixture.debugElement.query(By.directive(SpatialAccessGrantMapComponent));
  const detect = () => {
    fixture.changeDetectorRef.markForCheck();
    fixture.detectChanges();
  };
  const choose = (unit = 'social', group = 'child') => {
    component.select(unit, group);
    detect();
  };
  async function respond(result: SpatialAccessGrantEffectiveType, ids?: string[]) {
    const pending = component.load();
    const request = http.expectOne((r) => r.url === URL);
    expect(request.request.params.get('spatialUnitId')).toBe('social');
    expect(request.request.params.get('organizationalUnitId')).toBe('child');
    request.flush(result);
    await Promise.resolve();
    await Promise.resolve();
    if (result.resultType !== 'KEIN_LESERECHT') {
      const geometry = http.expectOne((r) => r.url === MAP);
      expect(geometry.request.params.get('targetSrid')).toBe('4326');
      expect(geometry.request.params.get('simplifyGeometries')).toBe('medium');
      geometry.flush(collection(ids));
    }
    await pending;
    detect();
  }

  beforeEach(async () => {
    jest.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [GrantPreviewComponent, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: EnvConfigService,
          useValue: {
            baseUrlToKomMonitorDataAPI: BASE,
            FEATURE_ID_PROPERTY_NAME: 'CODE',
            FEATURE_NAME_PROPERTY_NAME: 'TITLE',
            VALID_START_DATE_PROPERTY_NAME: 'FROM',
          },
        },
      ],
    }).compileComponents();
    translate = TestBed.inject(TranslateService);
    for (const lang of ['de', 'en']) {
      translate.setTranslation(
        lang,
        JSON.parse(readFileSync(join(__dirname, '../../../../assets/i18n', `${lang}.json`), 'utf8'))
      );
    }
    translate.use('de');
    http = TestBed.inject(HttpTestingController);
    fixture = TestBed.createComponent(GrantPreviewComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('units', [units[0]]);
    fixture.componentRef.setInput('groups', [
      { id: 'child', name: 'Mandant / Kommune' },
      { id: 'other', name: 'Other group' },
    ]);
    fixture.detectChanges();
  });
  afterEach(() => {
    http.verify();
    fixture.destroy();
  });

  it('offers labelled keyboard controls and requires both selections without initial requests', async () => {
    expect(text()).toContain('Raumebene und Organisationseinheit wählen');
    expect(fixture.nativeElement.querySelector('button').disabled).toBe(true);
    expect(fixture.nativeElement.querySelector('label[for="preview-unit"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('label[for="preview-group"]')).not.toBeNull();
    const unit: HTMLSelectElement = fixture.nativeElement.querySelector('#preview-unit');
    unit.value = 'social';
    unit.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    detect();
    expect(component.spatialUnitId()).toBe('social');
    expect(fixture.nativeElement.querySelector('button').disabled).toBe(true);
    const group: HTMLSelectElement = fixture.nativeElement.querySelector('#preview-group');
    group.value = 'child';
    group.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    detect();
    expect(fixture.nativeElement.querySelector('button').disabled).toBe(false);
    expect(text()).toContain('Mandant / Kommune');
    expect(text()).toContain('Joinrechten');
    expect(text()).toContain('Administrationsrollen');
    http.expectNone((r) => r.url === URL);
  });

  it('shows loading and hides the previous result until the current request completes', async () => {
    choose();
    const pending = component.load();
    detect();
    expect(text()).toContain('Die wirksame Freigabe wird geladen.');
    expect(fixture.nativeElement.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(fixture.nativeElement.querySelector('button').disabled).toBe(true);
    expect(map()).toBeNull();
    http
      .expectOne((r) => r.url === URL)
      .flush({ resultType: 'KEIN_LESERECHT', contributingGrantIds: [] });
    await pending;
    detect();
    expect(component.loading()).toBe(false);
  });

  it('colours exactly the server subset, shows 2 of 4 and uses the map in read only mode', async () => {
    choose();
    await respond({
      resultType: 'TEILMENGE',
      featureIds: ['SR1', 'SR2'],
      contributingGrantIds: ['grant-1'],
    });
    expect(text()).toContain('Zugriff auf eine Teilmenge.');
    expect(text()).toContain('2 von 4 Gebieten');
    expect(text()).toContain('Die Karte zeigt den wirksamen Zugriff und ist nur lesend.');
    expect(text()).not.toContain('Referenzgebiet');
    expect(map().componentInstance.highlight).toEqual(['SR1', 'SR2']);
    expect(map().componentInstance.readonly).toBe(true);
    const entries = (L.geoJSON as jest.Mock).mock.results.at(-1)!.value.entries;
    expect(entries.map((entry) => entry.style.fillColor)).toEqual([
      '#0072b2',
      '#0072b2',
      '#b5bdc5',
      '#b5bdc5',
    ]);
  });

  it.each(['de', 'en'])(
    'distinguishes unrestricted, empty subset and no read access in %s',
    async (lang) => {
      translate.use(lang);
      choose();
      await respond({ resultType: 'UNBESCHRAENKT', contributingGrantIds: [] });
      expect(text()).toContain(lang === 'de' ? 'Unbeschränkter Zugriff' : 'Unrestricted access');
      expect(component.highlighted()).toEqual(['SR1', 'SR2', 'SR3', 'SR4']);
      expect(text()).toContain(lang === 'de' ? '4 von 4' : '4 of 4');
      await respond({
        resultType: 'TEILMENGE',
        featureIds: [],
        contributingGrantIds: ['empty-grant'],
      });
      expect(text()).toContain(lang === 'de' ? 'Die Teilmenge ist leer.' : 'The subset is empty.');
      expect(text()).toContain(lang === 'de' ? '0 von 4' : '0 of 4');
      expect(component.highlighted()).toEqual([]);
      expect(map()).not.toBeNull();
      await respond({ resultType: 'KEIN_LESERECHT', contributingGrantIds: [] });
      expect(text()).toContain(lang === 'de' ? 'kein Leserecht' : 'no read permission');
      expect(map()).toBeNull();
      http.expectNone((r) => r.url === MAP);
    }
  );

  it('renders an empty spatial unit honestly as zero of zero', async () => {
    choose();
    await respond({ resultType: 'UNBESCHRAENKT', contributingGrantIds: [] }, []);
    expect(text()).toContain('0 von 0');
    expect(text()).toContain('Keine Gebietsgeometrien vorhanden.');
  });

  it.each(['de', 'en'])(
    'explains unrestricted owner and public access in the result without inferring a reason in %s',
    async (lang) => {
      translate.use(lang);
      choose();
      expect(fixture.nativeElement.querySelector('.preview-unrestricted-hint')).toBeNull();
      const ids = Array.from({ length: 9 }, (_, index) => String(index + 1));
      await respond({ resultType: 'UNBESCHRAENKT', contributingGrantIds: [] }, ids);
      const hint = fixture.nativeElement.querySelector('.preview-unrestricted-hint');
      expect(hint).not.toBeNull();
      expect(hint.textContent).toContain(
        lang === 'de' ? 'Öffentliche Raumebenen' : 'Public spatial units'
      );
      expect(hint.textContent).toContain(lang === 'de' ? 'Eigentümergruppe' : 'owner group');
      expect(hint.textContent).toContain(
        lang === 'de' ? 'ohne Administrationsrollen' : 'without administrator roles'
      );
      expect(hint.textContent).toContain(
        lang === 'de'
          ? 'gespeicherte Auswahl vom wirksamen Zugriff abweichen'
          : 'saved selection may differ from effective access'
      );
      expect(text()).toContain(lang === 'de' ? '9 von 9' : '9 of 9');
      expect(component.highlighted()).toEqual(ids);
      await respond(
        { resultType: 'TEILMENGE', featureIds: ['3', '7'], contributingGrantIds: [] },
        ids
      );
      expect(fixture.nativeElement.querySelector('.preview-unrestricted-hint')).toBeNull();
      expect(component.highlighted()).toEqual(['3', '7']);
      await respond({ resultType: 'KEIN_LESERECHT', contributingGrantIds: [] });
      expect(fixture.nativeElement.querySelector('.preview-unrestricted-hint')).toBeNull();
    }
  );

  it.each([400, 403, 404, 500])(
    'shows a safe distinct error for HTTP %s and permits retry',
    async (status) => {
      choose();
      const pending = component.load();
      http
        .expectOne((r) => r.url === URL)
        .flush({ message: '<secret>foreign group</secret>' }, { status, statusText: 'Failure' });
      await pending;
      detect();
      const message = {
        400: 'Vorschauabfrage ist ungültig',
        403: 'fehlt das Verwaltungsrecht',
        404: 'ist nicht verfügbar',
        500: 'konnte nicht geladen werden',
      }[status];
      expect(text()).toContain(message);
      expect(text()).not.toContain('foreign group');
      expect(fixture.nativeElement.querySelector('[role="alert"]')).not.toBeNull();
      expect(fixture.nativeElement.querySelector('button').disabled).toBe(false);
      expect(map()).toBeNull();
      await respond({ resultType: 'KEIN_LESERECHT', contributingGrantIds: [] });
      expect(component.error()).toBe('');
    }
  );

  it.each(['http', 'crs', 'geometry'])(
    'retains the access result when the map fails with %s',
    async (failure) => {
      choose();
      const pending = component.load();
      http
        .expectOne((r) => r.url === URL)
        .flush({ resultType: 'TEILMENGE', featureIds: ['SR1'], contributingGrantIds: [] });
      await Promise.resolve();
      await Promise.resolve();
      const request = http.expectOne((r) => r.url === MAP);
      if (failure === 'http')
        request.flush({}, { status: 400, statusText: 'Transformation failed' });
      else if (failure === 'crs') request.flush({ ...collection(), crs: undefined });
      else
        request.flush({
          ...collection(),
          features: [{ properties: { CODE: 'SR1' }, geometry: null }],
        });
      await pending;
      detect();
      expect(text()).toContain('Zugriff auf eine Teilmenge.');
      expect(text()).toContain(
        'Anzahl zugänglicher Gebiete 1. Die Gesamtzahl ist derzeit nicht verfügbar.'
      );
      expect(text()).not.toContain('1 von 0');
      expect(text()).toContain('Das Rechteergebnis bleibt gültig.');
      expect(map()).toBeNull();
      expect(component.mapError()).toBe(
        failure === 'http' ? 'PREVIEW_MAP_FAILED' : `PREVIEW_MAP_${failure.toUpperCase()}`
      );
    }
  );

  it('discards a late effective response after a group change', async () => {
    choose();
    const old = component.load();
    const oldRequest = http.expectOne((r) => r.url === URL);
    choose('social', 'other');
    oldRequest.flush({ resultType: 'TEILMENGE', featureIds: ['SR1'], contributingGrantIds: [] });
    await old;
    detect();
    expect(component.result()).toBeNull();
    expect(component.loading()).toBe(false);
    http.expectNone((r) => r.url === MAP);
  });

  it('discards late map geometry and errors after changing selection', async () => {
    choose();
    const old = component.load();
    http
      .expectOne((r) => r.url === URL)
      .flush({ resultType: 'UNBESCHRAENKT', contributingGrantIds: [] });
    await Promise.resolve();
    await Promise.resolve();
    const oldMap = http.expectOne((r) => r.url === MAP);
    choose('social', 'other');
    oldMap.flush({}, { status: 400, statusText: 'Failure' });
    await old;
    detect();
    expect(component.result()).toBeNull();
    expect(component.mapError()).toBe('');
    expect(component.areas()).toEqual([]);
    expect(map()).toBeNull();
  });

  it('ignores responses after destruction and never accepts a level outside the offered set', async () => {
    choose('district');
    await component.load();
    http.expectNone((r) => r.url === URL);
    choose();
    const old = component.load();
    const request = http.expectOne((r) => r.url === URL);
    fixture.destroy();
    request.flush({ resultType: 'UNBESCHRAENKT', contributingGrantIds: [] });
    await old;
    expect(component.result()).toBeNull();
    http.expectNone((r) => r.url === MAP);
  });
});
