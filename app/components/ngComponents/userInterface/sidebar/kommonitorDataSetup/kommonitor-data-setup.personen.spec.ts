import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { of } from 'rxjs';
import { MapService } from 'services/map-service/map.service';
import { PrivateResultAccessService } from 'services/private-result-access-service/private-result-access.service';
import { SelectionStateService } from 'services/selection-state-service/selection-state.service';
import { KommonitorMapComponent } from '../../kommonitorMap/kommonitor-map.component';
import { KommonitorDataSetupComponent } from './kommonitor-data-setup.component';
import { KommonitorDataSetupService } from './kommonitor-data-setup.service';

describe('KommonitorDataSetupComponent personal date responses', () => {
  let component: KommonitorDataSetupComponent;
  let selection: SelectionStateService;
  let map: MapService;
  const feature = (id: string) => ({ properties: { ID: id, 'DATE_2024-01-01': 10 } });

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideHttpClient(), provideHttpClientTesting(), provideRouter([])],
    });
    component = TestBed.runInInjectionContext(() => new KommonitorDataSetupComponent());
    selection = TestBed.inject(SelectionStateService);
    selection.selectedIndicator = {
      indicatorId: 'synthetic',
      geoJSON: { type: 'FeatureCollection', features: [feature('1'), feature('2')] },
    };
    selection.selectedSpatialUnit = { spatialUnitId: 'synthetic-unit', spatialUnitLevel: 'Test' };
    selection.selectedDate = '2025-12-31';
    selection.indicatorDataState.set('ready');
    component.date = selection.selectedDate;
    map = TestBed.inject(MapService);
    jest.spyOn(map, 'setMapRefreshValues');
    jest.spyOn(map, 'changeDate');
  });

  it('PERSON-02 replaces old date features with an authorized empty collection', () => {
    jest
      .spyOn(TestBed.inject(KommonitorDataSetupService), 'fetchIndicatorGeoJson')
      .mockReturnValue(of({ type: 'FeatureCollection', features: [] }));
    component.tryUpdateMeasureOfValueBarForIndicator();
    expect(selection.selectedIndicator.geoJSON.features).toEqual([]);
    expect(map.setMapRefreshValues).toHaveBeenCalledWith(
      expect.objectContaining({ indicator: selection.selectedIndicator })
    );
  });

  it('drops revoked IDs while preserving the objects of still permitted features', () => {
    const retained = selection.selectedIndicator.geoJSON.features[0];
    jest.spyOn(TestBed.inject(KommonitorDataSetupService), 'fetchIndicatorGeoJson').mockReturnValue(
      of({
        type: 'FeatureCollection',
        features: [{ properties: { ID: '1', 'DATE_2025-12-31': 20 } }],
      })
    );
    component.tryUpdateMeasureOfValueBarForIndicator();
    expect(selection.selectedIndicator.geoJSON.features).toHaveLength(1);
    expect(selection.selectedIndicator.geoJSON.features[0]).toBe(retained);
    expect(retained.properties['DATE_2025-12-31']).toBe(20);
    expect(map.setMapRefreshValues).toHaveBeenCalled();
  });

  it('renders a nonempty date response after an empty collection', () => {
    selection.selectedIndicator.geoJSON.features = [];
    jest
      .spyOn(TestBed.inject(KommonitorDataSetupService), 'fetchIndicatorGeoJson')
      .mockReturnValue(of({ type: 'FeatureCollection', features: [feature('1')] }));
    component.tryUpdateMeasureOfValueBarForIndicator();
    expect(selection.selectedIndicator.geoJSON.features).toHaveLength(1);
    expect(map.setMapRefreshValues).toHaveBeenCalled();
  });

  it('restyles retained objects only after the date response has updated their values', () => {
    const retained = selection.selectedIndicator.geoJSON.features[0];
    jest.spyOn(TestBed.inject(KommonitorDataSetupService), 'fetchIndicatorGeoJson').mockReturnValue(
      of({
        type: 'FeatureCollection',
        features: [{ properties: { ID: '1', 'DATE_2025-12-31': 20 } }, feature('2')],
      })
    );
    component.tryUpdateMeasureOfValueBarForIndicator();
    expect(selection.selectedIndicator.geoJSON.features[0]).toBe(retained);
    expect(map.setMapRefreshValues).not.toHaveBeenCalled();
    expect(map.changeDate).toHaveBeenCalledWith('2025-12-31');
  });

  it('rebuilds the layer after a failed response even when the returned IDs are unchanged', () => {
    selection.indicatorDataState.set('error');
    jest
      .spyOn(TestBed.inject(KommonitorDataSetupService), 'fetchIndicatorGeoJson')
      .mockReturnValue(of({ type: 'FeatureCollection', features: [feature('1'), feature('2')] }));
    component.tryUpdateMeasureOfValueBarForIndicator();
    expect(map.setMapRefreshValues).toHaveBeenCalled();
  });

  it('renders the latest date when a private layer replacement is still pending', async () => {
    const access = TestBed.inject(PrivateResultAccessService);
    jest.spyOn(access, 'isMarked').mockReturnValue(true);
    let finishFirstCheck: (assertCurrent: () => void) => void;
    jest
      .spyOn(access, 'ensureAvailable')
      .mockReturnValueOnce(new Promise((resolve) => (finishFirstCheck = resolve)))
      .mockResolvedValue(() => undefined);
    const mapComponent = TestBed.runInInjectionContext(() => new KommonitorMapComponent());
    const render = jest
      .spyOn(mapComponent, '_replaceIndicatorLayer' as never)
      .mockImplementation(() => undefined);
    mapComponent.ngOnInit();

    const collection = () => ({
      type: 'FeatureCollection',
      features: [{ ...feature('1'), geometry: null }],
    });
    jest
      .spyOn(TestBed.inject(KommonitorDataSetupService), 'fetchIndicatorGeoJson')
      .mockImplementation(() => of(collection()));

    component.tryUpdateMeasureOfValueBarForIndicator();
    selection.selectedDate = '2024-01-01';
    component.date = selection.selectedDate;
    component.tryUpdateMeasureOfValueBarForIndicator();
    finishFirstCheck!(() => undefined);
    await Promise.resolve();

    expect(map.changeDate).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledTimes(1);
    expect(render).toHaveBeenCalledWith(
      selection.selectedIndicator,
      'Test',
      '2024-01-01',
      false,
      false
    );
  });
});
