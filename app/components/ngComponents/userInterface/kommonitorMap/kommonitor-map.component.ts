import { PrivateResultAccessService } from 'services/private-result-access-service/private-result-access.service';
import { HttpClient } from '@angular/common/http';
import { AfterViewInit, Component, DestroyRef, effect, inject, OnInit } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import domtoimage from 'dom-to-image-more';
import { saveAs } from 'file-saver';
import * as L from 'leaflet';
import 'leaflet.markercluster';
import { CacheHelperServiceService } from 'services/cache-helper-service/cache-helper.service';
import { ChartDisplayStateService } from 'services/chart-display-state-service/chart-display-state.service';
import { ClassificationStateService } from 'services/classification-state-service/classification-state.service';
import { FeaturePopupHelperService } from 'services/feature-popup-helper-service/feature-popup-helper.service';
import { FileLayerManagerService } from 'services/file-layer-manager-service/file-layer-manager.service';
import { FilterHelperService } from 'services/filter-helper-service/filter-helper.service';
import { GenericMapHelperService } from 'services/generic-map-helper-service/generic-map-helper.service';
import { GeoresourceLayerManagerService } from 'services/georesource-layer-manager-service/georesource-layer-manager.service';
import {
  ClassificationResult,
  IndicatorClassificationService,
} from 'services/indicator-classification-service/indicator-classification.service';
import { IndicatorValueService } from 'services/indicator-value-service/indicator-value.service';
import { MapControlsService } from 'services/map-controls-service/map-controls.service';
import { MapErrorNotificationService } from 'services/map-error-notification-service/map-error-notification.service';
import { MapOverlayStateService } from 'services/map-overlay-state-service/map-overlay-state.service';
import { MapViewportStateService } from 'services/map-viewport-state-service/map-viewport-state.service';
import {
  MetadataBootstrapService,
  MetadataLoadingState,
} from 'services/metadata-bootstrap-service/metadata-bootstrap.service';
import { SelectionStateService } from 'services/selection-state-service/selection-state.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { VisualStyleHelperServiceNew } from 'services/visual-style-helper-service/visual-style-helper.service';

import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { MapContext } from 'services/map-service/map-context';
import {
  createBaseLayerRegistrations,
  isSupportedBaseLayer,
} from 'services/map-layer-registry-service/base-layer-factory';
import { MainMapLayersService } from 'services/map-layer-registry-service/map-layer-registry.service';
import { MapCommand, MapService } from 'services/map-service/map.service';
import { OgcLayerManagerService } from 'services/ogc-layer-manager-service/ogc-layer-manager.service';
import { ReachabilityLayerManagerService } from 'services/reachability-layer-manager-service/reachability-layer-manager.service';

import { NgClass } from '@angular/common';
import { CategoricalMappingType } from 'models/data-management-api';
import { ReachabilityMapHelperService } from 'services/reachability-map-helper-service/reachability-map-helper.service';
import {
  GeoJSONFeature,
  ReachabilityStateService,
} from 'services/reachability-state-service/reachability-state.service';

import { indicatorBaseOpacity, relativeToBaseOpacity } from './indicator-opacity';

/** The single indicator layer of the main map in the layer registry. */
const INDICATOR_LAYER_ID = 'indicator';
/** The live reachability result of the main map in the layer registry. */
const LIVE_START_LAYER_ID = 'reachability:live:start';
const LIVE_ISOCHRONES_LAYER_ID = 'reachability:live:isochrones';

@Component({
  selector: 'app-kommonitor-map',
  templateUrl: './kommonitor-map.component.html',
  styleUrls: ['./kommonitor-map.component.scss'],
  standalone: true,
  imports: [NgClass],
})
export class KommonitorMapComponent implements OnInit, AfterViewInit {
  private privateAccess = inject(PrivateResultAccessService);
  private mapOverlayState = inject(MapOverlayStateService);
  private chartDisplayState = inject(ChartDisplayStateService);
  private mapErrorNotificationService = inject(MapErrorNotificationService);
  private cacheHelperService = inject(CacheHelperServiceService);
  private indicatorValueService = inject(IndicatorValueService);
  private selectionState = inject(SelectionStateService);
  private spatialUnitStore = inject(SpatialUnitMetadataStoreService);
  private http = inject(HttpClient);
  private visualStyleHelperService = inject(VisualStyleHelperServiceNew);
  private classificationState = inject(ClassificationStateService);
  private indicatorClassificationService = inject(IndicatorClassificationService);
  private filterHelperService = inject(FilterHelperService);
  private genericMapHelperService = inject(GenericMapHelperService);
  private envConfigService = inject(EnvConfigService);
  private mapService = inject(MapService);
  protected reachabilityStateService = inject(ReachabilityStateService);
  private reachabilityMapHelperService = inject(ReachabilityMapHelperService);
  private featurePopupHelperService = inject(FeaturePopupHelperService);
  private georesourceLayerManager = inject(GeoresourceLayerManagerService);
  private ogcLayerManager = inject(OgcLayerManagerService);
  private fileLayerManager = inject(FileLayerManagerService);
  private reachabilityLayerManager = inject(ReachabilityLayerManagerService);
  private mapControlsService = inject(MapControlsService);
  private mainMapLayers = inject(MainMapLayersService);

  // The indicator's transparency lives on its pane (layer registry), its features
  // are drawn opaque inside it (see indicator-opacity.ts); the legend swatches
  // show the resulting fill opacity.
  private readonly legendOpacitySync = effect(() => {
    this.classificationState.currentIndicatorOpacity =
      this.mainMapLayers.registry.entry(INDICATOR_LAYER_ID)?.opacity ?? 1;
  });
  private mapViewportState = inject(MapViewportStateService);
  private metadataBootstrap = inject(MetadataBootstrapService);

  private readonly destroyRef = inject(DestroyRef);

  private map;

  datasetContainsNegativeValues: any;

  svgString_outlierLow =
    '<svg height="18" width="18"><line x1="10" y1="0" x2="110" y2="100" style="stroke:' +
    this.envConfigService.defaultColorForOutliers_low +
    ';stroke-width:2; stroke-opacity: ' +
    this.envConfigService.defaultFillOpacityForOutliers_low +
    ';" /><line x1="0" y1="0" x2="100" y2="100" style="stroke:' +
    this.envConfigService.defaultColorForOutliers_low +
    ';stroke-width:2; stroke-opacity: ' +
    this.envConfigService.defaultFillOpacityForOutliers_low +
    ';" /><line x1="0" y1="10" x2="100" y2="110" style="stroke:' +
    this.envConfigService.defaultColorForOutliers_low +
    ';stroke-width:2; stroke-opacity: ' +
    this.envConfigService.defaultFillOpacityForOutliers_low +
    ';" />Sorry, your browser does not support inline SVG.</svg>';
  svgString_outlierHigh =
    '<svg height="18" width="18"><line x1="8" y1="18" x2="18" y2="8" style="stroke:' +
    this.envConfigService.defaultColorForOutliers_high +
    ';stroke-width:2; stroke-opacity: ' +
    this.envConfigService.defaultFillOpacityForOutliers_high +
    ';" /><line x1="0" y1="18" x2="18" y2="0" style="stroke:' +
    this.envConfigService.defaultColorForOutliers_high +
    ';stroke-width:2; stroke-opacity: ' +
    this.envConfigService.defaultFillOpacityForOutliers_high +
    ';" /><line x1="0" y1="10" x2="10" y2="0" style="stroke:' +
    this.envConfigService.defaultColorForOutliers_high +
    ';stroke-width:2; stroke-opacity: ' +
    this.envConfigService.defaultFillOpacityForOutliers_high +
    ';" />Sorry, your browser does not support inline SVG.</svg>';

  outlierFillPattern_low;
  outlierFillPattern_high;
  noDataFillPattern;

  outlierStyle_high;
  outlierStyle_low;

  outlierMinValue;
  outlierMaxValue;

  svgString_noData;
  noDataStyle;

  containsOutliers_high = false;
  containsOutliers_low = false;
  outliers_high: any = undefined;
  outliers_low: any = undefined;

  indicatorPropertyName;
  indicatorName;
  indicatorDescription;
  indicatorUnit;

  currentIndicatorLayer;

  // create classyBrew object
  defaultBrew: any = undefined;
  gtMeasureOfValueBrew = undefined;
  ltMeasureOfValueBrew = undefined;
  manualBrew = undefined;
  dynamicDecreaseBrew: any = undefined;
  dynamicIncreaseBrew: any = undefined;

  // Categorical (qualitative) render state, read by the hover/click highlight-reset
  // paths so they restyle categorical features by category instead of via the
  // (absent) numeric brews.
  isCategoricalLayer = false;
  categoricalDataOfCurrentLayer: CategoricalMappingType[] = [];

  currentIndicatorMetadataAndGeoJSON;
  currentGeoJSONOfCurrentLayer;
  currentIndicatorContainsZeroValues = false;
  currentIndicatorContainsNoDataValues = false;
  indicatorTypeOfCurrentLayer: any[] = [];

  customIndicatorPropertyName;
  customIndicatorName;
  customIndicatorUnit;

  currentCustomIndicatorLayerOfCurrentLayer;
  customPropertyName;

  currentCustomIndicatorLayer;
  isochroneMarkerLayer = undefined;

  showOutlierInfoAlert = false;

  drawnPointFeatures = undefined;
  drawPointControl = undefined;

  featuresWithValues = [];
  featuresWithoutValues = [];

  inputLayerCounter = 0;

  loadingData = true;

  drawnItems = new L.FeatureGroup();
  drawControl = undefined;

  allDrawingToolsEnabled = false;
  date: string | undefined = undefined;

  filteredStyle;

  showLegend = true;
  overlays: any[] = [];

  propertyName;

  highlightTimeout;

  mouseX = 0;
  mouseY = 0;
  showMouseTooltip = false;

  // Resolve the indicator precision from the current selection before
  // delegating to IndicatorValueService.
  private getIndicatorValue_asNumber(indicatorValue, precision = undefined) {
    return this.indicatorValueService.getIndicatorValue_asNumber(
      indicatorValue,
      this.selectionState.resolveSelectedPrecision(precision)
    );
  }

  private getIndicatorValue_asFormattedText(indicatorValue, precision = undefined) {
    return this.indicatorValueService.getIndicatorValue_asFormattedText(
      indicatorValue,
      this.selectionState.resolveSelectedPrecision(precision)
    );
  }

  onMouseMove(event: MouseEvent) {
    this.mouseX = event.clientX;
    this.mouseY = event.clientY;
  }

  private privateRenderSequence = 0;

  private renderIndicatorRequest(request): void {
    try {
      this._replaceIndicatorLayer(
        request.indicator,
        request.spatialUnitName,
        request.date,
        request.isCustomComputation,
        request.justRestyling
      );
    } catch (error) {
      this.clearIndicatorLayer();
      this.selectionState.indicatorDataState.set('error');
      this.mapErrorNotificationService.displayMapApplicationError(error);
    } finally {
      this.hideLoadingIconOnMap();
    }
  }

  ngOnInit(): void {
    let metadataStateSeen = false;
    // after the initial bootstrap and after every reload (global filter change)
    this.metadataBootstrap.metadataLoading$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((state) => {
        if (metadataStateSeen && state === MetadataLoadingState.NONE) {
          this.clearIndicatorLayer();
          if (this.map) {
            this.mainMapLayers.registry.unregisterWhere(
              (entry) => entry.groupId === 'outline' || entry.groupId.startsWith('georesource.')
            );
          }
        }
        metadataStateSeen = true;
        if (state === MetadataLoadingState.COMPLETE) this.onMetadataLoaded();
      });

    // single render channel for indicator layers (selection changes as well as
    // dataset replacements by filter/balance)
    this.mapService.indicatorRenderRequest$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((request) => {
        const sequence = ++this.privateRenderSequence;
        if (this.privateAccess.isMarked(request.indicator)) {
          // A date change may only restyle a layer after its replacement has rendered.
          this.selectionState.indicatorDataState.set(undefined);
          this.privateAccess
            .ensureAvailable(request.indicator, request.spatialUnitName)
            .then((assertCurrent) => {
              if (sequence !== this.privateRenderSequence) return;
              assertCurrent();
              this.renderIndicatorRequest(request);
            })
            .catch((error) => {
              if (sequence === this.privateRenderSequence) {
                this.mapErrorNotificationService.displayMapApplicationError(error);
              }
            });
          return;
        }
        this.renderIndicatorRequest(request);
      });

    this.mapService.mapRecenter$.pipe(takeUntilDestroyed(this.destroyRef)).subscribe((value) => {
      if (value.resize) this.resizeMapOnly();

      if (value.recenter) {
        if (value.fitToDataExtent) this.recenterMapOnly();
        else this.restoreViewportOnly();
      }
    });

    this.reachabilityStateService.reachabilityMapSubject$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if (value.showOnMainMap) {
          if (value.features) this.addSingleMarker(value?.features);

          if (value.isochronesGeoJson) this.addIsochrones(value.isochronesGeoJson);
          else this.removeIsochrones();
        }
      });

    // typed map command channel (map refactoring plan, Phase 5); this component
    // is the single dispatcher for layer/styling/UI commands on the main map
    this.mapService.mapCommand$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((command) => this.handleMapCommand(command));
  }

  private handleMapCommand(command: MapCommand) {
    switch (command.type) {
      // indicator classification controls
      case 'changeClassifyMethod':
        this.changeClassifyMethod(command.method);
        break;
      case 'changeNumClasses':
        this.changeNumClasses(command.numClasses);
        break;
      case 'changeColorScheme':
        this.changeColorScheme(command.colorSchemeName);
        break;
      case 'changeBreaks':
        this.changeBreaks(command.breaks);
        break;
      case 'changeDynamicBreaks':
        this.changeDynamicBreaks(command.breaks);
        break;
      case 'restyleCurrentLayer':
        this.restyleCurrentLayer(command.skipDiagramRefresh);
        break;
      case 'changeDate':
        this.onChangeDate(command.date);
        break;
      case 'changeSpatialUnit':
        this.onChangeSpatialUnit();
        break;
      case 'beginIndicatorTimeSetup':
        this.allIndicatorPropertiesForCurrentSpatialUnitAndTime_setup_begin();
        break;
      // feature highlighting
      case 'highlightFeature':
        this.highlightFeatureOnMap(command.featureName);
        break;
      case 'unhighlightFeature':
        this.unhighlightFeatureOnMap(command.featureName);
        break;
      case 'switchHighlightFeature':
        this.switchHighlightFeatureOnMap(command.featureName);
        break;
      case 'preserveHighlightedFeatures':
        this.preserveHighlightedFeatures();
        break;
      case 'unselectAllFeatures':
        this.unselectAllFeatures();
        break;
      // georesource layers
      case 'addPoiGeoresource':
        this.georesourceLayerManager.addPoiGeoresource(
          command.georesource,
          command.date,
          command.useCluster,
          command.owner
        );
        break;
      case 'removePoiGeoresource':
        this.georesourceLayerManager.removePoiGeoresource(command.georesource);
        break;
      case 'addLoiGeoresource':
        this.georesourceLayerManager.addLoiGeoresource(
          command.georesource,
          command.date,
          command.owner
        );
        break;
      case 'removeLoiGeoresource':
        this.georesourceLayerManager.removeLoiGeoresource(command.georesource);
        break;
      case 'addAoiGeoresource':
        this.georesourceLayerManager.addAoiGeoresource(
          command.georesource,
          command.date,
          command.owner
        );
        break;
      case 'removeAoiGeoresource':
        this.georesourceLayerManager.removeAoiGeoresource(command.georesource);
        break;
      // OGC layers
      case 'addWmsLayer':
        this.ogcLayerManager.addWmsLayer(command.dataset, command.opacity, command.owner);
        break;
      case 'removeWmsLayer':
        this.ogcLayerManager.removeWmsLayer(command.dataset);
        break;
      case 'addWfsLayer':
        this.ogcLayerManager.addWfsLayer(command.dataset, command.opacity, command.useCluster);
        break;
      case 'removeWfsLayer':
        this.ogcLayerManager.removeWfsLayer(command.dataset);
        break;
      case 'adjustWfsLayerColor':
        this.ogcLayerManager.adjustWfsColor(command.dataset, command.opacity);
        break;
      // file layers
      case 'addFileLayer':
        this.fileLayerManager.addFileLayer(command.dataset, command.opacity, command.owner);
        break;
      case 'adjustFileLayerColor':
        this.fileLayerManager.adjustColor(command.dataset);
        break;
      case 'removeFileLayer':
        // formerly unwired on the broadcast bus — file layers could never be removed
        this.fileLayerManager.removeFileLayer(command.dataset);
        break;
      case 'zoomToFileLayer':
        this.fileLayerManager.zoomToLayer(command.dataset);
        break;
      // reachability scenario
      case 'replaceReachabilityScenario':
        this.reachabilityLayerManager.replaceScenario(command.reachabilityScenario);
        break;
      case 'removeReachabilityScenario':
        this.reachabilityLayerManager.removeScenario();
        break;
      // map UI
      case 'showLoadingIcon':
        this.showLoadingIconOnMap();
        break;
      case 'hideLoadingIcon':
        this.hideLoadingIconOnMap();
        break;
      case 'clearIndicator':
        this.clearIndicatorLayer();
        break;
      case 'exportMap':
        this.exportMap();
        break;
      case 'toggleExpertControls':
        this.mapControlsService.toggleExpertControls();
        break;
    }
  }

  ngAfterViewInit(): void {
    this.initMap();
    this.initializeLayerManagers();

    this.mapControlsService.initSearchControls();
    this.mapControlsService.initMeasureControl();

    // covers the case that the metadata bootstrap completed before the map view existed
    this.onMetadataLoaded();
  }

  private syncViewportState() {
    const latLng = this.map.getCenter();
    this.mapViewportState.setViewport(latLng.lat, latLng.lng, this.map.getZoom());
  }

  /**
   * Runs once the map view exists and the metadata are loaded: at startup and
   * after every reload (global filter change). Brings the outlines in line
   * with the spatial units and drops the layers of reloaded catalogues.
   */
  private onMetadataLoaded() {
    if (!this.map) return;
    if (this.metadataBootstrap.metadataLoadingState !== MetadataLoadingState.COMPLETE) return;

    this.refreshSpatialUnitOutlines();
    this.georesourceLayerManager.clearAfterCatalogReload();
    this.ogcLayerManager.clearWmsAfterCatalogReload();
  }

  // hands the layer managers a narrow context; the Leaflet instance itself
  // stays encapsulated in this component
  private initializeLayerManagers() {
    const context: MapContext = {
      map: this.map,
      layers: this.mainMapLayers.registry,
      hideLoadingIcon: () => this.hideLoadingIconOnMap(),
    };

    this.georesourceLayerManager.initialize(context);
    this.ogcLayerManager.initialize(context);
    this.fileLayerManager.initialize(context);
    this.reachabilityLayerManager.initialize(context);
  }

  private initMap(): void {
    this.loadingData = true;

    const center = {
      lat: this.envConfigService.initialLatitude,
      lng: this.envConfigService.initialLongitude,
    };

    this.mapOverlayState.baseLayerDefinitionsArray = [
      {
        layerConfig: {
          name: 'leere Karte',
          url: '',
          layerType: 'TILE_LAYER',
          layerName_WMS: '',
          attribution_html: '',
          minZoomLevel: this.envConfigService.minZoomLevel,
          maxZoomLevel: this.envConfigService.maxZoomLevel,
        },
      },
      ...this.envConfigService.baseLayers
        .filter((baseMapEntry) => isSupportedBaseLayer(baseMapEntry))
        .map((baseMapEntry) => ({ layerConfig: baseMapEntry })),
    ];

    // Without a layer: the layer registry shows the remembered or the first base layer.
    this.map = L.map('ngMap', {
      center: [center.lat, center.lng],
      zoom: this.envConfigService.initialZoomLevel,
      zoomDelta: 0.5,
      zoomSnap: 0.5,
    });

    this.mapViewportState.setViewport(
      this.envConfigService.initialLatitude,
      this.envConfigService.initialLongitude,
      this.envConfigService.initialZoomLevel
    );

    // update zoom and extent
    this.map.on('zoomend', () => this.syncViewportState());
    this.map.on('moveend', () => this.syncViewportState());

    this.mapControlsService.initialize(this.map);
    this.mainMapLayers.attach(this.map);
    this.mainMapLayers.registry.setBaseLayers(
      createBaseLayerRegistrations(this.envConfigService.baseLayers, center)
    );
    this.destroyRef.onDestroy(() => this.mainMapLayers.detach());

    this.outlierFillPattern_low = this.visualStyleHelperService.outlierFillPattern_low;
    this.outlierFillPattern_low.addTo(this.map);

    this.outlierFillPattern_high = this.visualStyleHelperService.outlierFillPattern_high;
    this.outlierFillPattern_high.addTo(this.map);

    this.noDataFillPattern = this.visualStyleHelperService.noDataFillPattern;
    this.noDataFillPattern.addTo(this.map);

    this.map.on('click', async (e: L.LeafletMouseEvent) => {
      if (this.reachabilityStateService.manualMapSelectionMode) {
        this.reachabilityStateService.addLocation(
          {
            type: 'Feature',
            geometry: {
              type: 'Point',
              coordinates: [e.latlng.lng, e.latlng.lat],
            },
          },
          true
        );
      }
    });
  }

  /** Shows the start points of the live reachability analysis; an empty list removes them. */
  addSingleMarker(locations: GeoJSONFeature[]) {
    const layers = this.mainMapLayers.registry;
    if (locations.length === 0) {
      layers.unregister(LIVE_START_LAYER_ID);
      return;
    }

    const pane = layers.paneFor(LIVE_START_LAYER_ID);
    const markers: L.Marker[] = locations.map((location) => {
      // Create a GeoJSON feature for the location
      const poiFeature: any = {
        type: 'Feature',
        geometry: {
          type: 'Point',
          coordinates: [location.geometry.coordinates[0], location.geometry.coordinates[1]],
        },
        properties: {
          name: '',
        },
      };

      const defaultMarkerStyle = {
        poiMarkerStyle: 'default',
        poiMarkerText: 'Start',
        poiSymbolColor: 'white',
        poiMarkerColor: 'blue',
        poiSymbolBootstrap3Name: 'home',
      };

      return this.genericMapHelperService.createCustomMarker(
        poiFeature,
        defaultMarkerStyle.poiMarkerStyle,
        defaultMarkerStyle.poiMarkerText,
        defaultMarkerStyle.poiSymbolColor,
        defaultMarkerStyle.poiMarkerColor,
        defaultMarkerStyle.poiSymbolBootstrap3Name,
        defaultMarkerStyle,
        pane
      );
    });

    layers.register({
      id: LIVE_START_LAYER_ID,
      groupId: 'reachability',
      title: 'Startpunkte (live)',
      subtitle: this.liveReachabilityDatasetName(),
      kind: 'marker',
      // awesome-markers blue, as the markers are drawn
      symbol: { kind: 'point', color: '#38aadd' },
      layer: L.featureGroup(markers),
      capabilities: { remove: true },
      owner: this.liveReachabilityOwner,
    });
    // setting points is an explicit action: bring them back if they were hidden
    layers.setVisible(LIVE_START_LAYER_ID, true);

    const bounds = L.latLngBounds(markers.map((m) => m.getLatLng()));
    // only zoom out to fit all features, never zoom in beyond the current level
    const targetZoom = Math.min(this.map.getZoom(), this.map.getBoundsZoom(bounds));
    this.map.setView(bounds.getCenter(), targetZoom);
  }

  removeIsochrones() {
    this.mainMapLayers.registry.unregister(LIVE_ISOCHRONES_LAYER_ID);
  }

  /** Shows the isochrones of the live reachability analysis, replacing earlier ones. */
  addIsochrones(isochrones: any) {
    const layers = this.mainMapLayers.registry;
    const settings = this.reachabilityStateService.settings;
    const isNew = !layers.entry(LIVE_ISOCHRONES_LAYER_ID);
    const isochronesLayer = this.reachabilityMapHelperService.makeIsochroneLayer(
      this.liveReachabilityDatasetName(),
      isochrones,
      settings.transitMode,
      settings.focus,
      settings.rangeArray,
      settings.useMultipleStartPoints,
      settings.dissolveIsochrones,
      layers.paneFor(LIVE_ISOCHRONES_LAYER_ID)
    );

    layers.register({
      id: LIVE_ISOCHRONES_LAYER_ID,
      groupId: 'reachability',
      title: 'Isochronen (live)',
      subtitle: `${this.liveReachabilityDatasetName()} · ${settings.transitMode}`,
      kind: 'vector',
      symbol: { kind: 'isochrone' },
      layer: isochronesLayer,
      capabilities: { remove: true },
      owner: this.liveReachabilityOwner,
    });
    // a new calculation is an explicit action: bring the isochrones back if hidden
    layers.setVisible(LIVE_ISOCHRONES_LAYER_ID, true);

    if (isNew) {
      // New entries go on top of their list, which would put the isochrones above
      // the start points that came first. Only when they are new, so that an order
      // the user chose survives the next calculation.
      const list = layers.drawOrder().filter((id) => id.startsWith('reachability:'));
      const isochronesIndex = list.indexOf(LIVE_ISOCHRONES_LAYER_ID);
      if (list.indexOf(LIVE_START_LAYER_ID) > isochronesIndex) {
        layers.moveEntry(LIVE_START_LAYER_ID, isochronesIndex);
      }
    }
  }

  /**
   * Removing the live start points or isochrones in the layer panel discards
   * the whole live result, like "Zurücksetzen" in the reachability sidebar;
   * the subscription to the reachability state then takes both off the map.
   */
  private readonly liveReachabilityOwner = {
    remove: () => this.reachabilityStateService.resetLocations(),
  };

  private liveReachabilityDatasetName(): string {
    return (
      this.reachabilityStateService.settings.selectedStartPointLayer?.datasetName ||
      'Manuelle Eingabe'
    );
  }

  onCloseOutlierAlert() {
    this.showOutlierInfoAlert = false;
  }

  refreshNoDataStyle() {
    this.currentIndicatorContainsNoDataValues = false;
    this.svgString_noData =
      '<svg height="18" width="18">' +
      '<circle style="stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForNoDataValues +
      ';" cx="4" cy="4" r="1.5" stroke="' +
      this.envConfigService.defaultBorderColorForNoDataValues +
      '" stroke-width="2" fill="' +
      this.envConfigService.defaultColorForNoDataValues +
      '" />' +
      '<circle style="stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForNoDataValues +
      ';" cx="14" cy="4" r="1.5" stroke="' +
      this.envConfigService.defaultBorderColorForNoDataValues +
      '" stroke-width="2" fill="' +
      this.envConfigService.defaultColorForNoDataValues +
      '" />' +
      '<circle style="stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForNoDataValues +
      ';" cx="4" cy="14" r="1.5" stroke="' +
      this.envConfigService.defaultBorderColorForNoDataValues +
      '" stroke-width="2" fill="' +
      this.envConfigService.defaultColorForNoDataValues +
      '" />' +
      '<circle style="stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForNoDataValues +
      ';" cx="14" cy="14" r="1.5" stroke="' +
      this.envConfigService.defaultBorderColorForNoDataValues +
      '" stroke-width="2" fill="' +
      this.envConfigService.defaultColorForNoDataValues +
      '" />' +
      'Sorry, your browser does not support inline SVG.</svg>';

    this.noDataStyle = this.visualStyleHelperService.noDataStyle;
  }

  refreshOutliersStyle() {
    this.containsOutliers_high = false;
    this.containsOutliers_low = false;
    this.outlierMinValue = undefined;
    this.outlierMaxValue = undefined;
    this.showOutlierInfoAlert = false;

    this.svgString_outlierLow =
      '<svg height="18" width="18"><line x1="10" y1="0" x2="110" y2="100" style="stroke:' +
      this.envConfigService.defaultColorForOutliers_low +
      ';stroke-width:2; stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForOutliers_low +
      ';" /><line x1="0" y1="0" x2="100" y2="100" style="stroke:' +
      this.envConfigService.defaultColorForOutliers_low +
      ';stroke-width:2; stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForOutliers_low +
      ';" /><line x1="0" y1="10" x2="100" y2="110" style="stroke:' +
      this.envConfigService.defaultColorForOutliers_low +
      ';stroke-width:2; stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForOutliers_low +
      ';" />Sorry, your browser does not support inline SVG.</svg>';
    this.svgString_outlierHigh =
      '<svg height="18" width="18"><line x1="8" y1="18" x2="18" y2="8" style="stroke:' +
      this.envConfigService.defaultColorForOutliers_high +
      ';stroke-width:2; stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForOutliers_high +
      ';" /><line x1="0" y1="18" x2="18" y2="0" style="stroke:' +
      this.envConfigService.defaultColorForOutliers_high +
      ';stroke-width:2; stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForOutliers_high +
      ';" /><line x1="0" y1="10" x2="10" y2="0" style="stroke:' +
      this.envConfigService.defaultColorForOutliers_high +
      ';stroke-width:2; stroke-opacity: ' +
      this.envConfigService.defaultFillOpacityForOutliers_high +
      ';" />Sorry, your browser does not support inline SVG.</svg>';

    // if (this.useTransparencyOnIndicator) {
    //   fillOpacity_high = defaultFillOpacityForOutliers_high;
    //   fillOpacity_low = defaultFillOpacityForOutliers_low;
    // }

    this.outlierStyle_high = this.visualStyleHelperService.outlierStyle_high;
    this.outlierStyle_low = this.visualStyleHelperService.outlierStyle_low;
  }

  refreshFilteredStyle() {
    this.filteredStyle = this.visualStyleHelperService.filteredStyle;
  }

  /**
   * Registers one outline entry per spatial unit, hidden at first. The
   * (potentially large) geometry is fetched only when the user shows it, into
   * an empty placeholder layer that is bound from the start.
   *
   * Runs again after every metadata reload: entries of spatial units that are
   * gone are dropped, the others are registered anew. That keeps their
   * visibility, opacity and position, and a visible one loads its geometry
   * again, matching the new filter.
   */
  refreshSpatialUnitOutlines() {
    const layers = this.mainMapLayers.registry;
    const outlineUnits = this.spatialUnitStore.availableSpatialUnits.filter(
      (spatialUnit) => spatialUnit.isOutlineLayer
    );
    const ids = new Set(outlineUnits.map((spatialUnit) => `outline:${spatialUnit.spatialUnitId}`));
    layers.unregisterWhere((entry) => entry.groupId === 'outline' && !ids.has(entry.id));

    for (const spatialUnit of outlineUnits) {
      const id = `outline:${spatialUnit.spatialUnitId}`;
      const placeholder = L.geoJSON(undefined, {
        pane: layers.paneFor(id),
        style: () => ({
          color: spatialUnit.outlineColor,
          weight: spatialUnit.outlineWidth,
          opacity: 1,
          fillOpacity: 0,
          fill: false,
          dashArray: spatialUnit.outlineDashArrayString,
        }),
        onEachFeature: this.onEachFeatureSpatialUnit,
      });

      layers.register({
        id,
        groupId: 'outline',
        title: spatialUnit.spatialUnitLevel,
        kind: 'vector',
        symbol: {
          kind: 'outline',
          // Leaflet's default stroke, which an outline without a color is drawn in
          color: spatialUnit.outlineColor ?? '#3388ff',
          dashed: !!spatialUnit.outlineDashArrayString,
        },
        layer: placeholder,
        load: () => this.loadOutline(spatialUnit, placeholder),
        initial: { visible: false },
      });
    }
  }

  /**
   * Fills the outline placeholder with the spatial unit's geometry. A failure
   * is reported here; the registry hides the entry and retries on the next show.
   */
  private async loadOutline(spatialUnit, placeholder: L.GeoJSON): Promise<L.Layer> {
    this.showLoadingIconOnMap();
    const url =
      this.cacheHelperService.getBaseUrlToKomMonitorDataAPI_spatialResource() +
      '/spatial-units/' +
      spatialUnit.spatialUnitId +
      '/allFeatures';
    try {
      placeholder.addData(await firstValueFrom(this.http.get<any>(url)));
      return placeholder;
    } catch (error) {
      this.mapErrorNotificationService.displayMapApplicationError(error);
      throw error;
    } finally {
      this.hideLoadingIconOnMap();
    }
  }

  filterForScreenshot(node) {
    return (
      node.tagName !== 'BUTTON' &&
      node.tagName !== 'A' &&
      // Text nodes and some SVG elements carry no plain-string `className` at
      // all (undefined) or an `SVGAnimatedString` object rather than a string
      // - only a real string can be checked for the "leaflet-control" class.
      (typeof node.className !== 'string' || !node.className.includes('leaflet-control'))
    );
  }

  exportMap() {
    if (this.privateAccess.isMarked(this.currentIndicatorMetadataAndGeoJSON)) {
      return this.privateAccess
        .ensureAvailable(this.currentIndicatorMetadataAndGeoJSON)
        .then((assertCurrent) => this.captureMap(assertCurrent))
        .catch((error) => this.mapErrorNotificationService.displayMapApplicationError(error));
    }
    return this.captureMap(() => undefined);
  }

  private captureMap(assertCurrent: () => void) {
    assertCurrent();
    // The overlay sits outside #ngMap in the template, so it is never part of
    // what dom-to-image captures below - showing it here does not leak into
    // the exported image.
    this.showLoadingIconOnMap();

    const node = document.getElementById('ngMap');

    return domtoimage
      .toBlob(node, {
        quality: 1.0,
        filter: this.filterForScreenshot,
        width: this.map.getSize().x,
        height: this.map.getSize().y,
      })
      .then((blob) => {
        // FileSaver saveAs method
        assertCurrent();
        saveAs(blob, 'KomMonitor-Screenshot.png');
      })
      .catch((error) => {
        console.error(error);

        this.mapErrorNotificationService.displayMapApplicationError(error);
      })
      .finally(() => {
        this.hideLoadingIconOnMap();
      });
  }

  showLoadingIconOnMap() {
    this.loadingData = true;
  }

  hideLoadingIconOnMap() {
    setTimeout(() => {
      this.loadingData = false;
    }, 250);
  }

  changeClassifyMethod(method) {
    this.classificationState.classifyMethod = method;

    setTimeout(() => {
      this.classificationState.classifyMethod = method;
    }, 350);

    this.restyleCurrentLayer(false);
  }

  changeNumClasses(num) {
    this.classificationState.numClasses = num;

    setTimeout(() => {
      this.classificationState.numClasses = num;
    }, 350);

    this.restyleCurrentLayer(false);
  }

  changeColorScheme(colorSchemeName) {
    this.currentIndicatorMetadataAndGeoJSON.defaultClassificationMapping.colorBrewerSchemeName =
      colorSchemeName;

    this.restyleCurrentLayer(false);
  }

  changeBreaks(breaks) {
    breaks = [...new Set(breaks)];
    breaks.sort(function (a, b) {
      return a - b;
    });

    this.classificationState.setManualBreaks(breaks);
    this.indicatorClassificationService.updateManualMOVBreaksFromDefaultManualBreaks(
      this.isDynamicOrNegativeLayer()
    );

    setTimeout(() => {
      this.classificationState.setManualBreaks(breaks);
      this.indicatorClassificationService.updateManualMOVBreaksFromDefaultManualBreaks(
        this.isDynamicOrNegativeLayer()
      );
      this.restyleCurrentLayer(false);
    }, 1);
  }

  changeDynamicBreaks(breaks) {
    breaks[0] = [...new Set(breaks[0])];
    breaks[0].sort(function (a, b) {
      return a - b;
    });
    breaks[1] = [...new Set(breaks[1])];
    breaks[1].sort(function (a, b) {
      return a - b;
    });

    this.classificationState.dynamicBrewBreaks = breaks;
    this.classificationState.setDynamicBreaks(1, breaks[1]);
    this.classificationState.setDynamicBreaks(0, breaks[0]);

    setTimeout(() => {
      this.classificationState.dynamicBrewBreaks = breaks;
      this.classificationState.setDynamicBreaks(1, breaks[1]);
      this.classificationState.setDynamicBreaks(0, breaks[0]);
    }, 1);
    this.indicatorClassificationService.updateManualMOVBreaksFromDefaultManualBreaks(
      this.isDynamicOrNegativeLayer()
    );

    this.restyleCurrentLayer(false);
  }

  /**
   * binds the popup of a clicked output
   * to layer.feature.properties.popupContent
   */
  onEachFeatureSpatialUnit = (feature, layer) => {
    this.featurePopupHelperService.bindFeaturePropertiesPopupOnClick(
      feature,
      layer,
      'spatialUnitInfoPopupContent'
    );
  };

  getLabelForFeature(feature, propertyName, classification, colorBrewInstance) {
    if (classification.classificationType == 'QUANTITATIVE') {
      let labelIndex;
      for (let index = 0; index < colorBrewInstance.breaks.length; index++) {
        if (
          this.getIndicatorValue_asNumber(feature.properties[propertyName]) ==
          this.getIndicatorValue_asNumber(colorBrewInstance.breaks[index])
        ) {
          if (index < colorBrewInstance.breaks.length - 1) {
            // min value
            labelIndex = index;
            break;
          } else {
            //max value
            if (colorBrewInstance.colors[index]) {
              labelIndex = index;
            } else {
              labelIndex = index - 1;
            }
            break;
          }
        } else {
          if (
            this.getIndicatorValue_asNumber(feature.properties[propertyName]) <
            this.getIndicatorValue_asNumber(colorBrewInstance.breaks[index + 1])
          ) {
            if (colorBrewInstance.colors && colorBrewInstance.colors[index]) {
              labelIndex = index;
            }
            break;
          }
        }
      }
      return this.selectionState.selectedIndicator.defaultClassificationMapping.labels[labelIndex];
    }
    if (classification.classificationType == 'QUALITATIVE') {
      for (let index = 0; index < classification.categoricalData.length; index++) {
        if (
          this.getIndicatorValue_asNumber(feature.properties[propertyName]) ==
          this.getIndicatorValue_asNumber(classification.categoricalData[index].categoricalValue)
        ) {
          return classification.categoricalData[index].label;
        }
      }
    }
    return '';
  }

  showClassLabels() {
    if (
      this.selectionState.selectedIndicator.defaultClassificationMapping.classificationType ==
        'QUANTITATIVE' &&
      this.selectionState.selectedIndicator.defaultClassificationMapping.labels &&
      !this.chartDisplayState.isMeasureOfValueChecked &&
      !this.chartDisplayState.isBalanceChecked &&
      this.selectionState.selectedIndicator.defaultClassificationMapping.classificationMethod ==
        this.classificationState.classifyMethod.toUpperCase() &&
      this.selectionState.selectedIndicator.defaultClassificationMapping.numClasses ==
        this.classificationState.numClasses
    ) {
      return true;
    }
    if (
      this.selectionState.selectedIndicator.defaultClassificationMapping.classificationType ==
      'QUALITATIVE'
    ) {
      return true;
    }
    return false;
  }

  onEachFeatureIndicator(feature, layer) {
    const indicator = this.currentIndicatorMetadataAndGeoJSON;
    let hoverCheck: Promise<() => void> | undefined;
    let hovered = false;
    let tooltipAuthorized = false;
    const checkHover = () => (hoverCheck ??= this.privateAccess.ensureAvailable(indicator));
    let label = undefined;
    if (this.showClassLabels()) {
      label = this.getLabelForFeature(
        feature,
        this.envConfigService.indicatorDatePrefix + this.selectionState.selectedDate,
        this.selectionState.selectedIndicator.defaultClassificationMapping,
        this.classificationState.defaultBrew
      );
    }
    const tooltipHtml = this.featurePopupHelperService.buildIndicatorTooltip(
      feature.properties[this.envConfigService.FEATURE_NAME_PROPERTY_NAME],
      feature.tempData.indicatorValueText,
      feature.tempData.unitText,
      label
    );
    layer.bindTooltip(tooltipHtml, {
      sticky: false, // If true, the tooltip will follow the mouse instead of being fixed at the feature center.
    });

    layer.on({
      mouseover: (l) => {
        hovered = true;
        if (!this.privateAccess.isMarked(indicator)) this.highlightFeature(l);
        else
          checkHover()
            .then((assertCurrent) => {
              assertCurrent();
              if (hovered) this.highlightFeature(l);
            })
            .catch(() => undefined);
      },
      mouseout: (l) => {
        hovered = false;
        hoverCheck = undefined;
        tooltipAuthorized = false;
        this.resetHighlight(l);
      },
      click: (e) => {
        if (!this.privateAccess.isMarked(indicator)) this.switchHighlightFeature(e.target);
        else
          this.privateAccess
            .ensureAvailable(indicator)
            .then((assertCurrent) => {
              assertCurrent();
              this.switchHighlightFeature(e.target);
            })
            .catch(() => undefined);
      },
      // while picking a single point for reachability analysis, hovering the map
      // must not also reveal the indicator area's label tooltip
      tooltipopen: () => {
        if (this.privateAccess.isMarked(indicator) && !tooltipAuthorized) {
          layer.closeTooltip();
          checkHover()
            .then((assertCurrent) => {
              assertCurrent();
              if (!hovered) return;
              tooltipAuthorized = true;
              layer.openTooltip();
            })
            .catch(() => undefined);
          return;
        }
        if (this.reachabilityStateService.manualMapSelectionMode) {
          layer.closeTooltip();
        }
      },
    });
  }

  /** Selects or deselects an indicator feature, by a map click or from a diagram. */
  switchHighlightFeature(layer) {
    // while picking a single point for reachability analysis, clicks on the map
    // must not also toggle indicator area selection
    if (this.reachabilityStateService.manualMapSelectionMode) {
      return;
    }

    // add or remove feature within a list of "clicked features"
    // those shall be treated specially, i.e. keep being highlighted
    if (
      !this.filterHelperService.featureIsCurrentlySelected(
        layer.feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]
      )
    ) {
      this.filterHelperService.addFeatureToSelection(layer.feature);
      this.highlightClickedFeature(layer);
    } else {
      //remove from array
      this.filterHelperService.removeFeatureFromSelection(
        layer.feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]
      );
      this.resetHighlightClickedFeature(layer);
    }
  }

  highlightFeature(e) {
    // while picking a single point for reachability analysis, hovering the map
    // must not also highlight indicator areas
    if (this.reachabilityStateService.manualMapSelectionMode) {
      return;
    }

    this.highlightFeatureForLayer(e.target);
  }

  highlightFeatureForLayer(layer) {
    this.setTemporarilyHighlightedStyle(layer);

    // update diagrams for hovered feature
    this.mapService.notifyFeatureHovered(layer.feature.properties);
  }

  highlightClickedFeature(layer) {
    this.setPermanentlyHighlightedStyle(layer);

    // update diagrams for hovered feature
    this.mapService.notifyFeatureHovered(layer.feature.properties);
  }

  setPermanentlyHighlightedStyle(layer) {
    let fillOpacity = 1;
    if (this.envConfigService.useTransparencyOnIndicator) {
      fillOpacity = this.envConfigService.defaultFillOpacityForHighlightedFeatures;
    }

    this.applyIndicatorStyle(layer, {
      weight: 3,
      color: this.envConfigService.defaultColorForClickedFeatures,
      dashArray: '',
      fillOpacity: fillOpacity,
    });

    clearTimeout(this.highlightTimeout);

    this.highlightTimeout = setTimeout(() => this.bringHighlightToFront(layer), 150);
  }

  setTemporarilyHighlightedStyle(layer) {
    let fillOpacity = 1;
    if (this.envConfigService.useTransparencyOnIndicator) {
      fillOpacity = this.envConfigService.defaultFillOpacity;
    }

    this.applyIndicatorStyle(layer, {
      weight: 3,
      color: this.envConfigService.defaultColorForHoveredFeatures,
      dashArray: '',
      fillOpacity: fillOpacity,
    });

    clearTimeout(this.highlightTimeout);

    this.highlightTimeout = setTimeout(() => this.bringHighlightToFront(layer), 150);
  }

  /**
   * Raises the feature within the indicator's own pane; layers in other panes,
   * such as isochrones, keep their stacking.
   */
  private bringHighlightToFront(layer) {
    if (!L.Browser.ie && !L.Browser.opera && !L.Browser.edge && layer._map) {
      layer.bringToFront();
    }
  }

  preserveHighlightedFeatures() {
    for (const layer of this.indicatorFeatures()) {
      if (
        this.filterHelperService.featureIsCurrentlySelected(
          layer.feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]
        )
      ) {
        this.setPermanentlyHighlightedStyle(layer);
        // the legacy broadcast passed the properties unwrapped, so the
        // receivers' array destructuring got undefined — fixed by the typed event
        this.mapService.notifyFeatureHovered(layer.feature.properties);
      }
    }
  }

  /**
   * The features of the indicator layer. Highlighting looks only there: the
   * whole map also holds outline features of the same spatial unit, with the
   * same names and ids.
   */
  private indicatorFeatures(): any[] {
    return this.currentIndicatorLayer?.getLayers() ?? [];
  }

  private findIndicatorFeature(spatialFeatureName): any {
    return this.indicatorFeatures().find(
      (layer) =>
        layer.feature.properties[this.envConfigService.FEATURE_NAME_PROPERTY_NAME] ==
        spatialFeatureName
    );
  }

  resetHighlight(e) {
    const layer = e.target;
    this.resetHighlightForLayer(layer);

    if (
      !this.filterHelperService.featureIsCurrentlySelected(
        layer.feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]
      )
    ) {
      layer.bringToBack();
    }
    //layer.bringToBack();
  }

  resetHighlightForLayer(layer) {
    let style;

    // only restyle feature when not in list of clicked features
    if (
      !this.filterHelperService.featureIsCurrentlySelected(
        layer.feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]
      )
    ) {
      if (
        this.filterHelperService.featureIsCurrentlyFiltered(
          layer.feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]
        )
      ) {
        style = this.filteredStyle;
      } else if (this.isCategoricalLayer) {
        style = this.visualStyleHelperService.styleCategorical(
          layer.feature,
          this.categoricalDataOfCurrentLayer,
          this.propertyName,
          this.envConfigService.useTransparencyOnIndicator,
          false
        );
      } else if (!this.chartDisplayState.isMeasureOfValueChecked) {
        //this.currentIndicatorLayer.resetStyle(layer);
        if (this.indicatorTypeOfCurrentLayer.includes('DYNAMIC')) {
          style = this.visualStyleHelperService.styleDynamicIndicator(
            layer.feature,
            this.dynamicIncreaseBrew,
            this.dynamicDecreaseBrew,
            this.propertyName,
            this.envConfigService.useTransparencyOnIndicator,
            false
          );
        } else {
          if (this.classificationState.classifyMethod == 'manual') {
            style = this.visualStyleHelperService.styleDefault(
              layer.feature,
              this.manualBrew,
              this.dynamicIncreaseBrew,
              this.dynamicDecreaseBrew,
              this.propertyName,
              this.envConfigService.useTransparencyOnIndicator,
              this.datasetContainsNegativeValues,
              false
            );
          } else {
            // von hier, defaultBrew
            style = this.visualStyleHelperService.styleDefault(
              layer.feature,
              this.defaultBrew,
              this.dynamicIncreaseBrew,
              this.dynamicDecreaseBrew,
              this.propertyName,
              this.envConfigService.useTransparencyOnIndicator,
              this.datasetContainsNegativeValues,
              false
            );
          }
        }
      } else {
        style = this.visualStyleHelperService.styleMeasureOfValue(
          layer.feature,
          this.gtMeasureOfValueBrew,
          this.ltMeasureOfValueBrew,
          this.propertyName,
          this.envConfigService.useTransparencyOnIndicator,
          false
        );
      }
      this.applyIndicatorStyle(layer, style);
    } else {
      this.setPermanentlyHighlightedStyle(layer);
    }

    //update diagrams for unhoveredFeature
    this.mapService.notifyFeatureUnhovered(layer.feature.properties);
  }

  resetHighlightClickedFeature(layer) {
    let style;
    //this.currentIndicatorLayer.resetStyle(layer);
    if (
      this.filterHelperService.featureIsCurrentlyFiltered(
        layer.feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]
      )
    ) {
      this.applyIndicatorStyle(layer, this.filteredStyle);
    } else if (this.isCategoricalLayer) {
      style = this.visualStyleHelperService.styleCategorical(
        layer.feature,
        this.categoricalDataOfCurrentLayer,
        this.propertyName,
        this.envConfigService.useTransparencyOnIndicator,
        false
      );

      this.applyIndicatorStyle(layer, style);
    } else if (!this.chartDisplayState.isMeasureOfValueChecked) {
      //this.currentIndicatorLayer.resetStyle(layer);
      if (this.indicatorTypeOfCurrentLayer.includes('DYNAMIC')) {
        style = this.visualStyleHelperService.styleDynamicIndicator(
          layer.feature,
          this.dynamicIncreaseBrew,
          this.dynamicDecreaseBrew,
          this.propertyName,
          this.envConfigService.useTransparencyOnIndicator,
          false
        );

        this.applyIndicatorStyle(layer, style);
      } else {
        style = this.visualStyleHelperService.styleDefault(
          layer.feature,
          this.defaultBrew,
          this.dynamicIncreaseBrew,
          this.dynamicDecreaseBrew,
          this.propertyName,
          this.envConfigService.useTransparencyOnIndicator,
          this.datasetContainsNegativeValues,
          false
        );

        this.applyIndicatorStyle(layer, style);
      }
    } else {
      style = this.visualStyleHelperService.styleMeasureOfValue(
        layer.feature,
        this.gtMeasureOfValueBrew,
        this.ltMeasureOfValueBrew,
        this.propertyName,
        this.envConfigService.useTransparencyOnIndicator,
        false
      );

      this.applyIndicatorStyle(layer, style);
    }
  }

  /** Styles a feature of the indicator layer relative to the opacity its pane starts with. */
  private applyIndicatorStyle(layer, style): void {
    layer.setStyle(relativeToBaseOpacity(style, this.indicatorBaseOpacity()));
  }

  /** The opacity the indicator's pane starts with; its features are drawn opaque inside it. */
  private indicatorBaseOpacity(): number {
    return indicatorBaseOpacity(
      this.envConfigService.useTransparencyOnIndicator,
      this.envConfigService.defaultFillOpacity
    );
  }

  wait = (ms) => new Promise((r, j) => setTimeout(r, ms));

  // dedicated functions
  recenterMapOnly() {
    setTimeout(() => this.fitBounds()); // mini timeout to cover css transition effects
  }

  // dedicated functions
  resizeMapOnly() {
    setTimeout(() => this.map.invalidateSize(true)); // mini timeout to cover css transition effects
  }

  // restores the viewport (center + zoom) that was visible before the container
  // was resized, instead of recentering/fitting to the current data layer
  restoreViewportOnly() {
    setTimeout(() => {
      if (!this.map) return;

      const { currentLatitude, currentLongitude, currentZoomLevel } = this.mapViewportState;

      this.map.invalidateSize(false);

      if (currentLatitude != null && currentLongitude != null && currentZoomLevel != null) {
        this.map.setView([currentLatitude, currentLongitude], currentZoomLevel, {
          animate: false,
        });
      }
    }); // mini timeout to cover css transition effects
  }

  fitBounds() {
    if (this.map && this.currentIndicatorLayer) {
      this.map.invalidateSize(true);
      // this.map.setView(L.latLng(this.latCenter, this.lonCenter), this.zoomLevel);
      const bounds = this.currentIndicatorLayer.getBounds();
      if (bounds.isValid()) this.map.fitBounds(bounds);
    }
  }

  zoomToFeature(e) {
    this.map.fitBounds(e.target.getBounds());
  }

  private _replaceIndicatorLayer(
    indicatorMetadataAndGeoJSON,
    spatialUnitName,
    date,
    isCustomComputation,
    justRestyling = false
  ) {
    if (indicatorMetadataAndGeoJSON.geoJSON?.features?.length === 0) {
      this.clearIndicatorLayer();
      this.selectionState.indicatorDataState.set('empty');
      this.hideLoadingIconOnMap();
      return;
    }
    this.selectionState.indicatorDataState.set('ready');
    this.classificationState.isCustomComputation = !!isCustomComputation;
    // the transparency is no longer reset: it lives on the indicator's pane and
    // survives a new indicator, spatial unit or date

    this.refreshFilteredStyle();
    this.refreshOutliersStyle();
    this.refreshNoDataStyle();

    this.currentIndicatorMetadataAndGeoJSON = indicatorMetadataAndGeoJSON;

    this.date = date;
    this.indicatorPropertyName = this.envConfigService.indicatorDatePrefix + date;
    this.propertyName = this.indicatorPropertyName;
    this.indicatorName = indicatorMetadataAndGeoJSON.indicatorName;
    this.indicatorDescription = indicatorMetadataAndGeoJSON.metadata.description;
    this.indicatorUnit = indicatorMetadataAndGeoJSON.unit;
    this.indicatorTypeOfCurrentLayer = indicatorMetadataAndGeoJSON.indicatorType;

    const result = this.indicatorClassificationService.buildClassification({
      mode: 'replace',
      indicatorMetadataAndGeoJSON,
      indicatorPropertyName: this.indicatorPropertyName,
      datasetContainsNegativeValues: this.datasetContainsNegativeValues,
    });
    this.adoptClassificationResult(result);
    this.currentGeoJSONOfCurrentLayer = this.currentIndicatorMetadataAndGeoJSON.geoJSON;

    const currentFeatures = new Map<string, any>(
      indicatorMetadataAndGeoJSON.geoJSON.features.map((feature) => [
        String(feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME]),
        feature,
      ])
    );
    for (const id of this.filterHelperService.selectedIndicatorFeatureIds.keys()) {
      const current = currentFeatures.get(String(id));
      if (current) this.filterHelperService.selectedIndicatorFeatureIds.set(id, current);
      else this.filterHelperService.selectedIndicatorFeatureIds.delete(id);
    }

    // aggregate stats skip NoData features, so running this after the
    // pipeline's raster filter yields the same values as before
    this.selectionState.setAllFeaturesProperty(
      indicatorMetadataAndGeoJSON,
      this.indicatorPropertyName
    );
    this.selectionState.setSelectedFeatureProperty(
      this.filterHelperService.selectedIndicatorFeatureIds,
      this.indicatorPropertyName
    );

    const layers = this.mainMapLayers.registry;
    const layer = L.geoJSON(indicatorMetadataAndGeoJSON.geoJSON, {
      pane: layers.paneFor(INDICATOR_LAYER_ID),
      style: (feature) =>
        relativeToBaseOpacity(result.styleFor(feature), this.indicatorBaseOpacity()),
      onEachFeature: (e, l) => {
        this.onEachFeatureIndicator(e, l);
      },
    });
    this.currentIndicatorLayer = layer;

    this.mapService.notifyLegendDisplayUpdated({
      containsZeroValues: this.currentIndicatorContainsZeroValues,
      datasetContainsNegativeValues: this.datasetContainsNegativeValues,
      containsNoDataValues: this.currentIndicatorContainsNoDataValues,
      containsOutliers_high: this.containsOutliers_high,
      containsOutliers_low: this.containsOutliers_low,
      outliers_low: this.outliers_low,
      outliers_high: this.outliers_high,
      selectedDate: this.selectionState.selectedDate,
    });

    // replaces the previous indicator layer; the binding puts it on the map right away
    layers.register({
      id: INDICATOR_LAYER_ID,
      groupId: 'indicator',
      title: indicatorMetadataAndGeoJSON.indicatorName,
      subtitle: [
        spatialUnitName,
        date,
        ...(isCustomComputation ? ['individuelles Berechnungsergebnis'] : []),
      ].join(' · '),
      kind: 'vector',
      // placeholder until the panel derives a swatch from the classification (D2)
      symbol: { kind: 'fill', color: '#808080' },
      layer,
      // the configured transparency is where the slider starts; a replaced
      // indicator keeps what the user set instead
      initial: { opacity: this.indicatorBaseOpacity() },
      capabilities: { searchable: true },
    });
    if (!justRestyling) {
      // a newly chosen indicator is shown even if the user had hidden the previous one
      layers.setVisible(INDICATOR_LAYER_ID, true);
    }

    this.fitBounds();

    if (this.containsOutliers_low || this.containsOutliers_high) {
      this.showOutlierInfoAlert = true;
    }

    this.mapService.notifyDiagramsUpdate({
      indicatorMetadataAndGeoJSON: this.currentIndicatorMetadataAndGeoJSON,
      spatialUnitLevel: this.selectionState.selectedSpatialUnit.spatialUnitLevel,
      spatialUnitId: this.selectionState.selectedSpatialUnit.spatialUnitId,
      date,
      brew: this.defaultBrew,
      gtMeasureOfValueBrew: this.gtMeasureOfValueBrew,
      ltMeasureOfValueBrew: this.ltMeasureOfValueBrew,
      dynamicIncreaseBrew: this.dynamicIncreaseBrew,
      dynamicDecreaseBrew: this.dynamicDecreaseBrew,
      isMeasureOfValueChecked: this.chartDisplayState.isMeasureOfValueChecked,
      measureOfValue: this.chartDisplayState.measureOfValue,
      justRestyling,
    });

    //ensure that highlighted (map-clicked/selected) features remain highlighted
    //on the newly created layer, matching restyleCurrentLayer's behavior
    this.preserveHighlightedFeatures();

    this.map.invalidateSize(true);
    this.hideLoadingIconOnMap();
  }

  private clearIndicatorLayer(): void {
    this.currentIndicatorLayer?.eachLayer((layer: L.Layer) => {
      layer.closeTooltip();
      layer.closePopup();
    });
    this.mainMapLayers.registry.unregister(INDICATOR_LAYER_ID);
    this.map?.closePopup?.();
    this.currentIndicatorLayer = undefined;
    this.currentIndicatorMetadataAndGeoJSON = undefined;
    this.currentGeoJSONOfCurrentLayer = undefined;
    this.featuresWithValues = [];
    this.featuresWithoutValues = [];
    this.filterHelperService.clearSelectedFeatures();
    this.selectionState.clearFeatureProperties();
    this.classificationState.resetFeatureCounters();
    this.defaultBrew = undefined;
    this.manualBrew = undefined;
    this.classificationState.manualBrew = undefined;
    this.classificationState.dynamicBrew = undefined;
    this.hideLoadingIconOnMap();
  }

  /** Copies the pipeline result into the component fields that the legend/diagram broadcasts and the highlight code read. */
  private adoptClassificationResult(result: ClassificationResult) {
    this.defaultBrew = result.defaultBrew;
    this.manualBrew = result.manualBrew;
    this.gtMeasureOfValueBrew = result.gtMeasureOfValueBrew;
    this.ltMeasureOfValueBrew = result.ltMeasureOfValueBrew;
    this.dynamicIncreaseBrew = result.dynamicIncreaseBrew;
    this.dynamicDecreaseBrew = result.dynamicDecreaseBrew;
    this.datasetContainsNegativeValues = result.datasetContainsNegativeValues;
    this.currentIndicatorContainsZeroValues = result.facts.containsZeroValues;
    this.currentIndicatorContainsNoDataValues = result.facts.containsNoDataValues;
    this.containsOutliers_high = result.facts.containsOutliers_high;
    this.containsOutliers_low = result.facts.containsOutliers_low;
    this.outliers_high = result.facts.outliers_high;
    this.outliers_low = result.facts.outliers_low;
    this.isCategoricalLayer = result.isCategorical;
    this.categoricalDataOfCurrentLayer = result.categoricalData;
  }

  private isDynamicOrNegativeLayer(): boolean {
    return (
      this.indicatorTypeOfCurrentLayer.includes('DYNAMIC') || !!this.datasetContainsNegativeValues
    );
  }

  onChangeDate(date: string) {
    if (!this.currentIndicatorLayer) return;

    this.date = date;
    this.indicatorPropertyName = this.envConfigService.indicatorDatePrefix + date;
    this.propertyName = this.indicatorPropertyName;

    this.restyleCurrentLayer(false);
  }

  onChangeSpatialUnit() {
    this.classificationState.dynamicBrewBreaks = null;
  }

  allIndicatorPropertiesForCurrentSpatialUnitAndTime_setup_begin() {
    this.indicatorClassificationService.updateManualMOVBreaksFromDefaultManualBreaks(
      this.isDynamicOrNegativeLayer()
    );
    this.restyleCurrentLayer(false);
  }

  restyleCurrentLayer(skipDiagramRefresh) {
    this.refreshFilteredStyle();
    this.refreshOutliersStyle();
    this.refreshNoDataStyle();

    this.defaultBrew = undefined;
    this.gtMeasureOfValueBrew = undefined;
    this.ltMeasureOfValueBrew = undefined;
    this.manualBrew = undefined;

    if (this.currentIndicatorLayer) {
      const result = this.indicatorClassificationService.buildClassification({
        mode: 'restyle',
        indicatorMetadataAndGeoJSON: this.currentIndicatorMetadataAndGeoJSON,
        indicatorPropertyName: this.indicatorPropertyName,
        indicatorType: this.indicatorTypeOfCurrentLayer,
        datasetContainsNegativeValues: this.datasetContainsNegativeValues,
      });
      this.adoptClassificationResult(result);
      this.currentGeoJSONOfCurrentLayer = this.currentIndicatorMetadataAndGeoJSON.geoJSON;

      this.currentIndicatorLayer.eachLayer((layer) => {
        this.applyIndicatorStyle(layer, result.styleFor(layer.feature));

        if (layer.getTooltip()) {
          let label = undefined;
          if (this.showClassLabels()) {
            label = this.getLabelForFeature(
              layer.feature,
              this.envConfigService.indicatorDatePrefix + this.selectionState.selectedDate,
              this.selectionState.selectedIndicator.defaultClassificationMapping,
              this.classificationState.defaultBrew
            );
          }
          layer.setTooltipContent(
            this.featurePopupHelperService.buildIndicatorTooltip(
              layer.feature.properties[this.envConfigService.FEATURE_NAME_PROPERTY_NAME],
              layer.feature.tempData.indicatorValueText,
              layer.feature.tempData.unitText,
              label
            )
          );
        }
      });

      this.mapService.notifyLegendDisplayUpdated({
        containsZeroValues: this.currentIndicatorContainsZeroValues,
        datasetContainsNegativeValues: this.datasetContainsNegativeValues,
        containsNoDataValues: this.currentIndicatorContainsNoDataValues,
        containsOutliers_high: this.containsOutliers_high,
        containsOutliers_low: this.containsOutliers_low,
        outliers_low: this.outliers_low,
        outliers_high: this.outliers_high,
        selectedDate: this.selectionState.selectedDate,
      });

      if (!skipDiagramRefresh) {
        const justRestyling = true;
        const brewForDiagrams =
          this.classificationState.classifyMethod == 'manual' ? this.manualBrew : this.defaultBrew;

        this.mapService.notifyDiagramsUpdate({
          indicatorMetadataAndGeoJSON: this.currentIndicatorMetadataAndGeoJSON,
          spatialUnitLevel: this.selectionState.selectedSpatialUnit.spatialUnitLevel,
          spatialUnitId: this.selectionState.selectedSpatialUnit.spatialUnitId,
          date: this.date,
          brew: brewForDiagrams,
          gtMeasureOfValueBrew: this.gtMeasureOfValueBrew,
          ltMeasureOfValueBrew: this.ltMeasureOfValueBrew,
          dynamicIncreaseBrew: this.dynamicIncreaseBrew,
          dynamicDecreaseBrew: this.dynamicDecreaseBrew,
          isMeasureOfValueChecked: this.chartDisplayState.isMeasureOfValueChecked,
          measureOfValue: this.chartDisplayState.measureOfValue,
          justRestyling,
        });
      }

      //ensure that highlighted feature remain highlighted
      this.preserveHighlightedFeatures();
    }

    this.map.invalidateSize(true);
  }

  highlightFeatureOnMap(spatialFeatureName) {
    const layer = spatialFeatureName && this.findIndicatorFeature(spatialFeatureName);
    if (layer) {
      this.highlightFeatureForLayer(layer);
    }
  }

  unhighlightFeatureOnMap(spatialFeatureName) {
    const layer = spatialFeatureName && this.findIndicatorFeature(spatialFeatureName);
    if (layer) {
      this.resetHighlightForLayer(layer);
    }
  }

  /** E.g. a click on a bar of a diagram. */
  switchHighlightFeatureOnMap(spatialFeatureName) {
    const layer = spatialFeatureName && this.findIndicatorFeature(spatialFeatureName);
    if (layer) {
      this.switchHighlightFeature(layer);
    }
  }

  unselectAllFeatures() {
    this.filterHelperService.clearSelectedFeatures();
    this.restyleCurrentLayer(false);
  }
}
