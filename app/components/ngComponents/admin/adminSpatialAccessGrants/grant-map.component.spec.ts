import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import * as L from 'leaflet';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import {
  SpatialAccessGrantApiService,
  SpatialAccessGrantMapArea,
} from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { DualListBoxComponent } from '../../customElements/dual-list-box/dual-list-box.component';
import { GrantEditModalComponent } from './grant-edit-modal.component';
import { SpatialAccessGrantMapComponent } from './spatial-access-grant-map.component';
import { grantMapLabels } from './grant-map-labels';
import { grant, portMock, units } from './spatial-access-grants.fixture';
import { GrantOverview } from './spatial-access-grants.port';

jest.mock('leaflet', () => {
  const actual = jest.requireActual('leaflet');
  return {
    map: jest.fn(() => ({ fitBounds: jest.fn(), invalidateSize: jest.fn(), remove: jest.fn() })),
    geoJSON: jest.fn((input, options) => {
      const features = Array.isArray(input) ? input : [input];
      const entries = features.map((feature) => {
        const entry = {
          feature,
          handlers: {} as Record<string, () => void>,
          style: typeof options.style === 'function' ? options.style(feature) : options.style,
          latlng: actual.GeoJSON.coordsToLatLng(feature.geometry.coordinates[0][0]),
          bindTooltip: jest.fn(),
          on: jest.fn(),
        };
        entry.on.mockImplementation((event, callback) => {
          entry.handlers[event] = callback;
        });
        options.onEachFeature?.(feature, entry);
        return entry;
      });
      const layer = {
        entries,
        options,
        remove: jest.fn(),
        addTo: jest.fn(),
        setStyle: jest.fn(),
        getBounds: jest.fn(() => ({ isValid: () => features.length > 0, extend: jest.fn() })),
      };
      layer.addTo.mockReturnValue(layer);
      layer.setStyle.mockImplementation((style) =>
        entries.forEach((entry) => {
          entry.style = style(entry.feature);
        })
      );
      return layer;
    }),
  };
});

function area(id = 'SR1', name = 'Centre'): SpatialAccessGrantMapArea {
  return {
    id,
    name: `${name} (${id})`,
    feature: {
      type: 'Feature',
      id,
      properties: { CODE: id, TITLE: name, FROM: '2026-01-01' },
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
    },
  };
}
const response = (areas = [area('SR1'), area('SR2')]) => ({
  type: 'FeatureCollection',
  crs: { type: 'name', properties: { name: 'urn:ogc:def:crs:EPSG::4326' } },
  features: areas.map((value) => value.feature),
});
const lastLayer = () => (L.geoJSON as jest.Mock).mock.results.at(-1)!.value;
const targetLayer = () =>
  [...(L.geoJSON as jest.Mock).mock.results]
    .reverse()
    .find((result) => result.value.entries[0]?.feature.id === 'SR1')!.value;

describe('grant map with mocked Leaflet', () => {
  let fixture: ComponentFixture<SpatialAccessGrantMapComponent>;
  beforeEach(async () => {
    jest.clearAllMocks();
    await TestBed.configureTestingModule({
      imports: [SpatialAccessGrantMapComponent, TranslateModule.forRoot()],
    }).compileComponents();
    fixture = TestBed.createComponent(SpatialAccessGrantMapComponent);
  });

  it('renders canonical IDs, fixed axis order and a safe tooltip without a base map', () => {
    fixture.componentRef.setInput('areas', [area('001', '<img src=x>')]);
    fixture.detectChanges();
    const entry = lastLayer().entries[0];
    expect(entry.feature.id).toBe('001');
    // Actual Leaflet coordinate conversion is retained in this mock.
    expect(entry.latlng.lng).toBeCloseTo(9, 7);
    expect(entry.latlng.lat).toBeCloseTo(51, 7);
    const tooltip = entry.bindTooltip.mock.calls[0][0] as HTMLElement;
    expect(tooltip.textContent).toBe('<img src=x> (001)');
    expect(tooltip.querySelector('img')).toBeNull();
    expect(L.map).toHaveBeenCalledWith(expect.any(HTMLElement), {
      attributionControl: false,
      preferCanvas: true,
    });
  });

  it('emits the business ID and updates styling after list selection without rebuilding geometries', () => {
    fixture.componentRef.setInput('areas', [area('001'), area('002')]);
    fixture.detectChanges();
    const layer = lastLayer();
    const selected: string[] = [];
    fixture.componentInstance.areaClick.subscribe((id) => selected.push(id));
    layer.entries[0].handlers.click();
    expect(selected).toEqual(['001']);
    const before = layer.entries[1].style;
    const draws = (L.geoJSON as jest.Mock).mock.calls.length;
    fixture.componentRef.setInput('selection', ['002']);
    fixture.detectChanges();
    expect(layer.entries[1].style.weight).toBe(3);
    expect(layer.entries[1].style).not.toEqual(before);
    expect(L.geoJSON).toHaveBeenCalledTimes(draws);
  });

  it('highlights computed areas and a separate reference boundary while forbidding clicks', () => {
    fixture.componentRef.setInput('areas', [area()]);
    fixture.componentRef.setInput('highlight', ['SR1']);
    fixture.componentRef.setInput('reference', area('R1'));
    fixture.componentRef.setInput('readonly', true);
    fixture.detectChanges();
    const clicked = jest.fn();
    fixture.componentInstance.areaClick.subscribe(clicked);
    targetLayer().entries[0].handlers.click();
    expect(clicked).not.toHaveBeenCalled();
    expect(targetLayer().entries[0].style.weight).toBe(3);
    expect(lastLayer().options.interactive).toBe(false);
    expect(lastLayer().options.style.dashArray).toBe('8 5');
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.de.readonly);
  });

  it('cleans old layers, reacts to resize and removes the map on destruction', () => {
    const original = globalThis.ResizeObserver;
    let notify!: () => void;
    const disconnect = jest.fn();
    globalThis.ResizeObserver = jest.fn().mockImplementation((callback) => {
      notify = callback;
      return { observe: jest.fn(), disconnect };
    });
    try {
      fixture.componentRef.setInput('areas', [area()]);
      fixture.detectChanges();
      const layer = lastLayer();
      const map = (L.map as jest.Mock).mock.results[0].value;
      fixture.componentRef.setInput('areas', [area('new')]);
      fixture.detectChanges();
      expect(layer.remove).toHaveBeenCalled();
      notify();
      expect(map.invalidateSize).toHaveBeenCalled();
      fixture.destroy();
      expect(disconnect).toHaveBeenCalled();
      expect(map.remove).toHaveBeenCalledTimes(1);
    } finally {
      globalThis.ResizeObserver = original;
    }
  });

  it('offers complete local labels in German and English and updates an open map', async () => {
    expect(Object.keys(grantMapLabels.de)).toEqual(Object.keys(grantMapLabels.en));
    fixture.detectChanges();
    TestBed.inject(TranslateService).use('en');
    await fixture.whenStable();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.en.empty);
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.en.hint);
  });

  it('prepares 500 interactive geometries exactly once each', () => {
    fixture.componentRef.setInput(
      'areas',
      Array.from({ length: 500 }, (_, i) => area(String(i)))
    );
    const start = performance.now();
    fixture.detectChanges();
    const duration = performance.now() - start;
    expect(lastLayer().entries).toHaveLength(500);
    expect(lastLayer().entries.every((entry) => entry.handlers.click)).toBe(true);
    console.info(`M3 Leaflet mock preparation, 500 areas: ${duration.toFixed(2)} ms`);
  });
});

describe('grant map integrated into the edit dialog', () => {
  let fixture: ComponentFixture<GrantEditModalComponent>;
  let component: GrantEditModalComponent;
  let http: HttpTestingController;
  let port: ReturnType<typeof portMock>;
  beforeEach(async () => {
    jest.clearAllMocks();
    port = portMock();
    await TestBed.configureTestingModule({
      imports: [GrantEditModalComponent, TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: NgbActiveModal, useValue: { close: jest.fn(), dismiss: jest.fn() } },
        {
          provide: EnvConfigService,
          useValue: {
            baseUrlToKomMonitorDataAPI: 'http://dm/management',
            FEATURE_ID_PROPERTY_NAME: 'CODE',
            FEATURE_NAME_PROPERTY_NAME: 'TITLE',
            VALID_START_DATE_PROPERTY_NAME: 'FROM',
          },
        },
      ],
    }).compileComponents();
    http = TestBed.inject(HttpTestingController);
  });
  afterEach(() => http.verify());
  const pending = (unit = 'social', projected = true) =>
    http.expectOne(
      (req) =>
        req.url.endsWith(`/spatial-units/${unit}/allFeatures`) &&
        req.params.has('targetSrid') === projected
    );
  async function open(saved: GrantOverview | undefined = undefined) {
    fixture = TestBed.createComponent(GrantEditModalComponent);
    component = fixture.componentInstance;
    Object.assign(component, {
      port,
      grant: saved,
      units: [units[0]],
      referenceUnits: units,
      groups: [{ id: 'child', name: 'Town' }],
    });
    fixture.detectChanges();
    return pending();
  }
  async function settle() {
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('synchronizes click, second click and real dual-list selection using identical IDs', async () => {
    (await open()).flush(response());
    await settle();
    const layer = targetLayer();
    layer.entries[0].handlers.click();
    fixture.detectChanges();
    let dual = fixture.debugElement.queryAll(By.directive(DualListBoxComponent))[0]
      .componentInstance as DualListBoxComponent;
    expect(dual.selectedElements.map((entry) => entry.id)).toEqual(['SR1']);
    expect(layer.entries[0].style.weight).toBe(3);
    layer.entries[0].handlers.click();
    fixture.detectChanges();
    expect(component.mapSelection).toEqual([]);
    expect(layer.entries[0].style.weight).toBe(1);
    dual = fixture.debugElement.queryAll(By.directive(DualListBoxComponent))[0].componentInstance;
    dual.onAvailableElementClick(dual.availableElements.find((entry) => entry.id === 'SR2')!);
    fixture.detectChanges();
    expect(component.mapSelection).toEqual(['SR2']);
    expect(layer.entries[1].style.weight).toBe(3);
    component.name = 'Map selection';
    component.organizationalUnitId = 'child';
    await component.save();
    expect(port.create).toHaveBeenCalledWith(expect.objectContaining({ featureIds: ['SR2'] }));
  });

  it('keeps unknown saved IDs while toggling a known polygon', async () => {
    (await open(grant({ featureIds: ['missing'] }))).flush(response());
    await settle();
    targetLayer().entries[0].handlers.click();
    expect(component.mapSelection).toEqual(['missing', 'SR1']);
    await component.save();
    expect(port.update).toHaveBeenCalledWith(
      'grant-1',
      expect.objectContaining({ featureIds: ['missing', 'SR1'] })
    );
  });

  // Fixed independent source controls from SpatialAccessGrantPreviewTest.
  // The server performs the transform; these client tests check the two HTTP contracts and final Leaflet axes.
  it.each([
    { srid: 4326, x: 9, y: 51 },
    { srid: 25832, x: 500000, y: 5649824.888131557 },
    { srid: 4258, x: 9, y: 51 },
    { srid: 3857, x: 1001875.4171394621, y: 6621293.722740169 },
  ])(
    'checks fixed position and axis oracle for source EPSG $srid in target, reference and the unchanged list',
    async ({ srid, x, y }) => {
      port.loadAreas.mockImplementation((id?: string) =>
        TestBed.inject(SpatialAccessGrantApiService).getAreas(id!)
      );
      const target = await open(
        grant({ referenceSpatialUnitId: 'district', referenceFeatureId: 'R1' })
      );
      const reference = pending('district');
      const raw = (ids: string[]) => ({
        ...response(ids.map((id) => area(id))),
        crs: { type: 'name', properties: { name: `EPSG:${srid}` } },
        features: ids.map((id) => ({
          ...area(id).feature,
          geometry: {
            type: 'Polygon',
            coordinates: [
              [
                [x, y],
                [x + 1, y],
                [x + 1, y + 1],
                [x, y],
              ],
            ],
          },
        })),
      });
      for (const unit of ['social', 'district']) {
        const listing = pending(unit, false);
        expect(listing.request.params.has('targetSrid')).toBe(false);
        listing.flush(raw(unit === 'social' ? ['SR1', 'SR2'] : ['R1']));
      }
      for (const req of [target, reference]) {
        expect(req.request.params.get('targetSrid')).toBe('4326');
        expect(req.request.params.get('simplifyGeometries')).toBe('medium');
      }
      // The server projects each named source CRS to this independent fixed 9E/51N control.
      target.flush(response());
      reference.flush(response([area('R1')]));
      await settle();
      expect(component.mapAreas().map((entry) => entry.id)).toEqual(['SR1', 'SR2']);
      expect(component.mapAreas().map((entry) => entry.id)).toEqual(
        component.areaData.items.map((entry) => entry.id)
      );
      for (const layer of [targetLayer(), lastLayer()]) {
        expect(layer.entries[0].latlng.lng).toBeCloseTo(9, 7);
        expect(layer.entries[0].latlng.lat).toBeCloseTo(51, 7);
      }
      const before = component.mapSelection;
      targetLayer().entries[0].handlers.click();
      component.toggleMapArea('SR2');
      expect(component.mapSelection).toEqual(before);
      await component.save();
      const input = port.update.mock.calls[0][1];
      expect(input.referenceFeatureId).toBe('R1');
      expect(input).not.toHaveProperty('featureIds');
    }
  );

  it.each(['target', 'reference'])(
    'shows a separate CRS failure for %s and leaves list editing usable',
    async (failed) => {
      const target = await open(
        grant({ referenceSpatialUnitId: 'district', referenceFeatureId: 'R1' })
      );
      const reference = pending('district');
      if (failed === 'target') {
        target.flush({ ...response(), crs: undefined });
        reference.flush(response([area('R1')]));
      } else {
        target.flush(response());
        reference.flush({}, { status: 400, statusText: 'Bad Request' });
      }
      await settle();
      expect(fixture.nativeElement.textContent).toContain(grantMapLabels.de.crs);
      expect(fixture.debugElement.query(By.directive(SpatialAccessGrantMapComponent))).toBeNull();
      expect(failed === 'target' ? component.mapError() : component.referenceMapError()).toBe(
        'crs'
      );
      component.mode = 'list';
      component.selectAreas([{ id: 'SR2', name: 'West' }]);
      await component.save();
      expect(port.update).toHaveBeenCalledWith(
        'grant-1',
        expect.objectContaining({ featureIds: ['SR2'] })
      );
    }
  );

  it('distinguishes missing reference geometry and never draws a stale saved border', async () => {
    (await open(grant({ referenceSpatialUnitId: 'district', referenceFeatureId: 'gone' }))).flush(
      response()
    );
    pending('district').flush(response([area('R1')]));
    await settle();
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.de.missingReference);
    expect(fixture.debugElement.query(By.directive(SpatialAccessGrantMapComponent))).toBeNull();
  });

  it('preserves both drafts through mode changes and highlights only saved reference results', async () => {
    (
      await open(
        grant({ referenceSpatialUnitId: 'district', referenceFeatureId: 'R1', featureIds: ['SR1'] })
      )
    ).flush(response());
    pending('district').flush(response([area('R1')]));
    await settle();
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.de.saved);
    const mode: HTMLSelectElement = fixture.nativeElement.querySelector('#grant-mode');
    mode.value = 'list';
    mode.dispatchEvent(new Event('change'));
    await settle();
    expect(component.mode).toBe('list');
    const dual = fixture.debugElement.queryAll(By.directive(DualListBoxComponent))[0]
      .componentInstance as DualListBoxComponent;
    dual.onSelectedElementClick(dual.selectedElements.find((entry) => entry.id === 'SR1')!);
    dual.onAvailableElementClick(dual.availableElements.find((entry) => entry.id === 'SR2')!);
    await settle();
    expect(
      fixture.debugElement.query(By.directive(SpatialAccessGrantMapComponent)).componentInstance
        .selection
    ).toEqual(['SR2']);
    expect(targetLayer().entries[1].style.weight).toBe(3);
    mode.value = 'reference';
    mode.dispatchEvent(new Event('change'));
    await settle();
    expect(targetLayer().entries[0].style.weight).toBe(3);
    expect(targetLayer().entries[1].style.weight).toBe(1);
    expect(component.mapSelection).toEqual(['SR2']);
  });

  it('ignores late responses for both sources and after destruction', async () => {
    const old = await open();
    component.spatialUnitId = 'district';
    const loading = component.loadAreas();
    pending('district').flush(response([area('new')]));
    await loading;
    old.flush(response([area('stale')]));
    await settle();
    expect(component.mapAreas().map((entry) => entry.id)).toEqual(['new']);
    component.referenceSpatialUnitId = 'first';
    void component.loadReferenceMapAreas();
    const first = pending('first');
    component.referenceSpatialUnitId = '';
    await component.loadReferenceMapAreas();
    first.flush(response([area('stale')]));
    await settle();
    expect(component.referenceMapAreas()).toEqual([]);
    void component.loadMapAreas();
    const dying = pending('district');
    fixture.destroy();
    dying.flush(response([area('after-destroy')]));
    await Promise.resolve();
    expect(component.mapAreas()).toEqual([]);
  });

  it('shows loading, recovers from an HTTP failure and displays the empty state', async () => {
    const request = await open();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.de.loading);
    request.flush({}, { status: 500, statusText: 'Failure' });
    await settle();
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.de.failed);
    component.retryMap();
    pending().flush(response([]));
    await settle();
    expect(fixture.nativeElement.textContent).toContain(grantMapLabels.de.empty);
    expect(component.mapError()).toBe('');
  });
});
