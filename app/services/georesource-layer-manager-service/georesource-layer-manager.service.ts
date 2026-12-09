import { Injectable, inject } from '@angular/core';
import * as turf from '@turf/turf';
import * as L from 'leaflet';
import { FeaturePopupHelperService } from 'services/feature-popup-helper-service/feature-popup-helper.service';
import { GenericMapHelperService } from 'services/generic-map-helper-service/generic-map-helper.service';
import type {
  LayerKind,
  LayerSymbol,
  MapLayerOwner,
} from 'services/map-layer-registry-service/map-layer.model';
import { MapContext } from 'services/map-service/map-context';
import { PoiPresentationService } from 'services/poi-presentation-service/poi-presentation.service';
import { createMarkerClusterGroup } from 'util/leaflet-cluster';

/**
 * Puts the POI/LOI/AOI georesource layers on the main map by registering them
 * with its layer registry as 'georesource:<georesourceId>'. Adding a dataset
 * again (other date, clustering switched) replaces the layer under the same id,
 * so visibility, opacity and position stay. The catalogue hands over an
 * `owner` that deselects the dataset, which makes the layer removable in the
 * layer panel.
 */
@Injectable({
  providedIn: 'root',
})
export class GeoresourceLayerManagerService {
  private genericMapHelperService = inject(GenericMapHelperService);
  private featurePopupHelperService = inject(FeaturePopupHelperService);
  private poiPresentationService = inject(PoiPresentationService);

  private context!: MapContext;

  initialize(context: MapContext) {
    this.context = context;
  }

  addPoiGeoresource(georesourceMetadataAndGeoJSON, date, useCluster, owner?: MapLayerOwner) {
    const pane = this.context.layers.paneFor(georesourceLayerId(georesourceMetadataAndGeoJSON));
    let markers: any = useCluster
      ? createMarkerClusterGroup(
          {
            iconCreateFunction: (cluster: any) => {
              const childCount = cluster.getChildCount();
              const markerColor =
                cluster.getAllChildMarkers()[0]?.poiMarkerColor ??
                georesourceMetadataAndGeoJSON.poiMarkerColor;
              let clusterSize = 'cluster-';
              if (childCount < 10) clusterSize += 'small';
              else if (childCount < 30) clusterSize += 'medium';
              else clusterSize += 'large';

              return new L.DivIcon({
                html: `<div class="awesome-marker-legend-icon-${markerColor}"><span>${childCount}</span></div>`,
                className: `marker-cluster ${clusterSize} awesome-marker-legend-TransparentIcon-${markerColor}`,
                iconSize: new L.Point(40, 40),
              });
            },
          },
          pane
        )
      : L.featureGroup();

    georesourceMetadataAndGeoJSON.geoJSON.features.forEach((poiFeature) => {
      const newMarker = this.createPoiMarker(poiFeature, georesourceMetadataAndGeoJSON, pane);
      // binds the popup and adds the marker to the group
      markers = this.genericMapHelperService.addPoiMarker(markers, newMarker);
    });

    this.register(georesourceMetadataAndGeoJSON, date, markers, owner, {
      groupId: 'georesource.point',
      kind: useCluster ? 'cluster' : 'marker',
      symbol: { kind: 'point', color: georesourceMetadataAndGeoJSON.poiMarkerColor },
    });
  }

  removePoiGeoresource(georesourceMetadataAndGeoJSON) {
    this.unregister(georesourceMetadataAndGeoJSON);
  }

  /**
   * After the catalogue was reloaded (global filter change), nothing in it is
   * selected any more, so a georesource still on the map could not be
   * deselected there. Drops them all; should the store ever keep the
   * selection across reloads, this has to keep the selected ones.
   */
  clearAfterCatalogReload() {
    this.context.layers.unregisterWhere((entry) => entry.id.startsWith('georesource:'));
  }

  /** Fits the map to the bounds of the dataset's layer, if it is registered. */
  zoomToLayer(georesourceMetadataAndGeoJSON) {
    this.context.layers.zoomTo(georesourceLayerId(georesourceMetadataAndGeoJSON));
  }

  addAoiGeoresource(georesourceMetadataAndGeoJSON, date, owner?: MapLayerOwner) {
    const color = georesourceMetadataAndGeoJSON.aoiColor;

    const layer = L.geoJSON(georesourceMetadataAndGeoJSON.geoJSON, {
      pane: this.context.layers.paneFor(georesourceLayerId(georesourceMetadataAndGeoJSON)),
      style: () => {
        return {
          fillColor: color,
          color: 'black',
          weight: 1,
          opacity: 1,
          fillOpacity: 0.7,
        };
      },
      onEachFeature: this.onEachFeatureGeoresource,
    });

    this.register(georesourceMetadataAndGeoJSON, date, layer, owner, {
      groupId: 'georesource.area',
      kind: 'vector',
      symbol: { kind: 'fill', color },
    });
  }

  removeAoiGeoresource(georesourceMetadataAndGeoJSON) {
    this.unregister(georesourceMetadataAndGeoJSON);
  }

  addLoiGeoresource(georesourceMetadataAndGeoJSON, date, owner?: MapLayerOwner) {
    const pane = this.context.layers.paneFor(georesourceLayerId(georesourceMetadataAndGeoJSON));
    const featureGroup = L.featureGroup();

    const style = {
      color: georesourceMetadataAndGeoJSON.loiColor,
      dashArray: georesourceMetadataAndGeoJSON.loiDashArrayString,
      weight: georesourceMetadataAndGeoJSON.loiWidth || 3,
      opacity: 1,
    };

    georesourceMetadataAndGeoJSON.geoJSON.features.forEach((item) => {
      const type = item.geometry.type;
      const lines = type === 'Polygon' || type === 'MultiPolygon' ? turf.polygonToLine(item) : item;

      L.geoJSON(lines, {
        pane,
        style: style,
        onEachFeature: this.onEachFeatureGeoresource,
      }).addTo(featureGroup);
    });

    this.register(georesourceMetadataAndGeoJSON, date, featureGroup, owner, {
      groupId: 'georesource.line',
      kind: 'vector',
      symbol: { kind: 'line', color: georesourceMetadataAndGeoJSON.loiColor },
    });
  }

  removeLoiGeoresource(georesourceMetadataAndGeoJSON) {
    this.unregister(georesourceMetadataAndGeoJSON);
  }

  /** The date becomes the subtitle of the entry. */
  private register(
    georesourceMetadataAndGeoJSON,
    date: string,
    layer: L.Layer,
    owner: MapLayerOwner | undefined,
    entry: { groupId: string; kind: LayerKind; symbol: LayerSymbol }
  ) {
    this.context.layers.register({
      id: georesourceLayerId(georesourceMetadataAndGeoJSON),
      title: georesourceMetadataAndGeoJSON.datasetName,
      subtitle: date,
      layer,
      capabilities: { searchable: true, remove: !!owner },
      owner,
      ...entry,
    });
    this.context.map.invalidateSize(true);
    this.context.hideLoadingIcon();
  }

  private unregister(georesourceMetadataAndGeoJSON) {
    this.context.layers.unregister(georesourceLayerId(georesourceMetadataAndGeoJSON));
    this.context.hideLoadingIcon();
  }

  private createPoiMarker(poiFeature, georesourceMetadataAndGeoJSON, pane: string) {
    return this.genericMapHelperService.createCustomMarker(
      poiFeature,
      georesourceMetadataAndGeoJSON.poiMarkerStyle,
      georesourceMetadataAndGeoJSON.poiMarkerText,
      georesourceMetadataAndGeoJSON.poiSymbolColor,
      georesourceMetadataAndGeoJSON.poiMarkerColor,
      georesourceMetadataAndGeoJSON.poiSymbolBootstrap3Name,
      georesourceMetadataAndGeoJSON,
      pane,
      this.poiPresentationService.isPoiLabelVisible(georesourceMetadataAndGeoJSON.georesourceId)
    );
  }

  private onEachFeatureGeoresource = (feature, layer) => {
    this.featurePopupHelperService.bindFeaturePropertiesPopupOnClick(
      feature,
      layer,
      'georesourceInfoPopupContent'
    );
  };
}

/** Stable id of a georesource in the layer registry, independent of its date. */
function georesourceLayerId(georesource): string {
  return `georesource:${georesource.georesourceId}`;
}
