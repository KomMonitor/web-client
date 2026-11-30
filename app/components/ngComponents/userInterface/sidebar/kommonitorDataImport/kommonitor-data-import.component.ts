import { CommonModule } from '@angular/common';
import { Component, DestroyRef, inject, OnInit } from '@angular/core';
import { ExpandableBoxComponent } from 'components/ngComponents/common/expandable-box/expandable-box.component';
import { PoiPresentationService } from 'services/poi-presentation-service/poi-presentation.service';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import {
  FileHelperService,
  FileUploadState,
} from 'services/file-helper-service/file-helper.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import { GeocoderHelperService } from 'services/geocoder-helper-service/geocoder-helper.service';
import { MapService } from 'services/map-service/map.service';
import { NotificationService } from 'components/ngComponents/common/notification/notification.service';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { GeoresourcesDataset } from 'components/ngComponents/models/georesources.models';
import { LayerSymbolComponent } from 'components/ngComponents/userInterface/mapLayers/layer-symbol.component';
import type { LayerSymbol } from 'services/map-layer-registry-service/map-layer.model';
import {
  NgbAccordionButton,
  NgbAccordionDirective,
  NgbAccordionItem,
  NgbAccordionHeader,
  NgbAccordionToggle,
  NgbAccordionBody,
  NgbAccordionCollapse,
} from '@ng-bootstrap/ng-bootstrap/accordion';

export interface GeoresourcesImportDataset extends GeoresourcesDataset {
  ID_ATTRIBUTE: any;
  NAME_ATTRIBUTE: any;
  LON_ATTRIBUTE: any;
  LAT_ATTRIBUTE: any;
  CITY_ATTRIBUTE: any;
  POSTCODE_ATTRIBUTE: any;
  STREET_ATTRIBUTE: any;
  isGeocodedDataset: boolean;
  dataRows_notGeocoded: any[] | undefined;
}

export interface CSVImportType {
  displayName: string;
  apiName: string;
}

@Component({
  standalone: true,
  selector: 'app-kommonitor-data-import',
  templateUrl: './kommonitor-data-import.component.html',
  styleUrls: ['./kommonitor-data-import.component.scss'],
  imports: [
    CommonModule,
    ExpandableBoxComponent,
    LayerSymbolComponent,
    FormsModule,
    NgbAccordionButton,
    NgbAccordionDirective,
    NgbAccordionItem,
    NgbAccordionHeader,
    NgbAccordionToggle,
    NgbAccordionBody,
    NgbAccordionCollapse,
  ],
})
export class KommonitorDataImportComponent implements OnInit {
  protected poiPresentationService = inject(PoiPresentationService);
  private georesourceStore = inject(GeoresourceMetadataStoreService);
  private kommonitorMapService = inject(MapService);
  private kommonitorGeocoderHelperService = inject(GeocoderHelperService);
  private envConfigService = inject(EnvConfigService);
  private kommonitorFileHelperService = inject(FileHelperService);
  private notificationService = inject(NotificationService);

  private readonly destroyRef = inject(DestroyRef);

  filteredPoiMarkerColors;

  isDragging = false;

  fileDatasets: GeoresourcesImportDataset[] = [];

  constructor() {
    this.filteredPoiMarkerColors = this.poiPresentationService.availablePoiMarkerColors.filter(
      (e) => e.colorName != 'white'
    );
  }

  loadingData = false;

  fileLayerError;

  customFileInputColor = `#00AABB`;
  customFileInputMarkerColor = this.poiPresentationService.availablePoiMarkerColors[0];

  tmpKommonitorGeoresource_table;
  tableProcessType = 'latLon';
  tableProcessTypes: CSVImportType[] = [
    {
      displayName: 'Latitude und Longitude Spalten',
      apiName: 'latLon',
    },
    {
      displayName: 'Adressen - Ort, PLZ, Strasse',
      apiName: 'address',
    },
  ];

  ngOnInit(): void {
    this.kommonitorFileHelperService.fileImport$
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((value) => {
        if (value.state == FileUploadState.GEOJSON) this.GeoJSONFromFileFinished(value.value);

        if (value.state == FileUploadState.CSV) this.CSVFromFileFinished(value.value);

        if (value.state == FileUploadState.SUCCESS) this.FileLayerSuccess(value.value);

        if (value.state == FileUploadState.ERROR) this.FileLayerError(value.value);
      });
  }

  /** Whether the dataset was actually added, so CSV loading can hide its settings on success only. */
  addUniqueFileToMap(dataset): boolean {
    console.log('Toggle File Layer: ' + dataset.datasetName);

    const clone = JSON.parse(JSON.stringify(dataset));
    if (dataset.type == 'CSV') {
      clone.datasetName = clone.datasetName + '_' + this.tableProcessType;
    }

    if (this.fileWithSameNameAlreadyImported(clone)) {
      this.notificationService.showError(
        `Datei mit gleichem Namen bereits vorhanden. Import der Datei "${clone.datasetName}" abgebrochen.`
      );
      return false;
    }

    if (dataset.geoJSON.features.length == 0) {
      this.notificationService.showError(
        'Datensatz kann nicht als Layer geladen werden. Keine Features im Datensatz.'
      );
      return false;
    }

    this.notificationService.showSuccess(
      `Datei "${clone.datasetName}" erfolgreich importiert. Inhalt wird in Karte geladen.`
    );

    this.toggleDataLayer(clone);
    return true;
  }

  fileWithSameNameAlreadyImported(clone) {
    for (const fileDataset of this.fileDatasets) {
      if (fileDataset.datasetName == clone.datasetName) {
        return true;
      }
    }

    return false;
  }

  toggleDataLayer(dataset) {
    if (dataset.isSelected) {
      this.addDataLayer(dataset);
    } else {
      this.kommonitorMapService.removeFileLayerFromMap(dataset);
    }
  }

  // the visibility button has no checkbox to flip `isSelected` for it, unlike toggleDataLayer's other callers
  toggleDataLayerVisibility(dataset) {
    dataset.isSelected = !dataset.isSelected;
    this.toggleDataLayer(dataset);
  }

  // Adding it again replaces the layer under the same id and keeps its
  // visibility, opacity and position; removing it first would lose them.
  refreshDataLayer(dataset) {
    if (dataset.isSelected) {
      this.addDataLayer(dataset);
    }
  }

  /**
   * The layer panel removes the layer as unticking it here would; the file
   * stays in the list. `FileLayerSuccess` lists a copy of the dataset, so the
   * entry is looked up by name when it is removed.
   */
  private addDataLayer(dataset) {
    this.kommonitorMapService.addFileLayerToMap(dataset, 1 - (dataset.transparency ?? 0), {
      remove: () => {
        const listed =
          this.fileDatasets.find((file) => file.datasetName === dataset.datasetName) ?? dataset;
        listed.isSelected = false;
        this.toggleDataLayer(listed);
      },
    });
  }

  GeoJSONFromFileFinished(tmpKommonitorGeoresource: GeoresourcesDataset) {
    try {
      // init feature NAME and ID fields
      tmpKommonitorGeoresource = this.initSpecialFields(tmpKommonitorGeoresource);

      this.onChangeIdProperty(tmpKommonitorGeoresource);
      this.onChangeNameProperty(tmpKommonitorGeoresource);

      this.addUniqueFileToMap(tmpKommonitorGeoresource);
    } catch (error) {
      console.error(error);
      this.loadingData = false;
      this.notificationService.showError(`Fehler beim Laden der Datei: ${error}`);
    }
  }

  initSpecialFields(dataset: GeoresourcesDataset): GeoresourcesImportDataset {
    const tmpKommonitorGeoresource = dataset as GeoresourcesImportDataset;

    // init feature NAME and ID fields
    tmpKommonitorGeoresource.ID_ATTRIBUTE = tmpKommonitorGeoresource.featureSchema[0];
    tmpKommonitorGeoresource.NAME_ATTRIBUTE = tmpKommonitorGeoresource.featureSchema[0];
    tmpKommonitorGeoresource.LON_ATTRIBUTE = tmpKommonitorGeoresource.featureSchema[0];
    tmpKommonitorGeoresource.LAT_ATTRIBUTE = tmpKommonitorGeoresource.featureSchema[0];
    tmpKommonitorGeoresource.CITY_ATTRIBUTE = tmpKommonitorGeoresource.featureSchema[0];
    tmpKommonitorGeoresource.POSTCODE_ATTRIBUTE = tmpKommonitorGeoresource.featureSchema[0];
    tmpKommonitorGeoresource.STREET_ATTRIBUTE = tmpKommonitorGeoresource.featureSchema[0];

    for (const property of tmpKommonitorGeoresource.featureSchema) {
      if (property.toLowerCase().includes('id')) {
        tmpKommonitorGeoresource.ID_ATTRIBUTE = property;
      }
      if (property.toLowerCase().includes('name')) {
        tmpKommonitorGeoresource.NAME_ATTRIBUTE = property;
      }
      if (
        property.toLowerCase().includes('lon') ||
        property.toLowerCase().includes('rechts') ||
        property.toLowerCase().includes('x')
      ) {
        tmpKommonitorGeoresource.LON_ATTRIBUTE = property;
      }
      if (
        property.toLowerCase().includes('lat') ||
        property.toLowerCase().includes('hoch') ||
        property.toLowerCase().includes('y')
      ) {
        tmpKommonitorGeoresource.LAT_ATTRIBUTE = property;
      }
      if (
        property.toLowerCase().includes('stadt') ||
        property.toLowerCase().includes('ort') ||
        property.toLowerCase().includes('gemeinde')
      ) {
        tmpKommonitorGeoresource.CITY_ATTRIBUTE = property;
      }
      if (
        property.toLowerCase().includes('plz') ||
        property.toLowerCase().includes('post') ||
        property.toLowerCase().includes('leit')
      ) {
        tmpKommonitorGeoresource.POSTCODE_ATTRIBUTE = property;
      }
      if (
        property.toLowerCase().includes('str') ||
        property.toLowerCase().includes('adr') ||
        property.toLowerCase().includes('addr')
      ) {
        tmpKommonitorGeoresource.STREET_ATTRIBUTE = property;
      }
    }

    return tmpKommonitorGeoresource;
  }

  // simple heuristic: a recognizable longitude AND latitude column means coordinate import,
  // otherwise assume it's address data to geocode. User can still change it in the dropdown.
  guessImportType(featureSchema: string[]): string {
    const hasLon = featureSchema.some(
      (property) =>
        property.toLowerCase().includes('lon') || property.toLowerCase().includes('rechts')
    );
    const hasLat = featureSchema.some(
      (property) =>
        property.toLowerCase().includes('lat') || property.toLowerCase().includes('hoch')
    );

    return hasLon && hasLat ? 'latLon' : 'address';
  }

  CSVFromFileFinished(tmpKommonitorGeoresource) {
    try {
      tmpKommonitorGeoresource = this.initSpecialFields(tmpKommonitorGeoresource);

      this.tableProcessType = this.guessImportType(tmpKommonitorGeoresource.featureSchema);

      this.tmpKommonitorGeoresource_table = tmpKommonitorGeoresource;

      this.notificationService.show('CSV-Datei erkannt. Weitere Konfiguration erforderlich.');
    } catch (error) {
      console.error(error);
      this.loadingData = false;
      this.notificationService.showError(`Fehler beim Laden der CSV-Datei: ${error}`);
    }
  }

  loadCSV_latLon() {
    try {
      const geoJSON = this.makeGeoJSONFromCSVRows_latLon(this.tmpKommonitorGeoresource_table);

      this.tmpKommonitorGeoresource_table.geoJSON = geoJSON;

      this.onChangeIdProperty(this.tmpKommonitorGeoresource_table);
      this.onChangeNameProperty(this.tmpKommonitorGeoresource_table);

      if (this.addUniqueFileToMap(this.tmpKommonitorGeoresource_table)) {
        this.tmpKommonitorGeoresource_table = undefined;
      }
    } catch (error) {
      console.error(error);
      this.loadingData = false;
      this.notificationService.showError(`Fehler beim Laden der CSV-Datei: ${error}`);
    }
  }

  async loadCSV_address_city_postcode_street() {
    try {
      this.loadingData = true;

      const cityProperty = this.tmpKommonitorGeoresource_table.CITY_ATTRIBUTE;
      const postcodeProperty = this.tmpKommonitorGeoresource_table.POSTCODE_ATTRIBUTE;
      const streetProperty = this.tmpKommonitorGeoresource_table.STREET_ATTRIBUTE;
      const resultFeaturesArray = await this.kommonitorGeocoderHelperService.geocodeCSVRows(
        this.tmpKommonitorGeoresource_table.dataRows,
        cityProperty,
        postcodeProperty,
        streetProperty
      );

      this.tmpKommonitorGeoresource_table.geoJSON = this.makeFeatureCollection(
        this.tmpKommonitorGeoresource_table.dataRows,
        resultFeaturesArray
      );
      this.tmpKommonitorGeoresource_table.dataRows_notGeocoded = this.identifyNonGeocodedDataRows(
        this.tmpKommonitorGeoresource_table.dataRows,
        resultFeaturesArray
      );

      this.tmpKommonitorGeoresource_table.isGeocodedDataset = true;
      // set markerColor to orange --> guarantees, that gocode result are split up in two categories
      // green = high accuracy; orange = medium accuracy
      this.tmpKommonitorGeoresource_table.poiMarkerColor = 'orange';

      this.notificationService.showSuccess(
        `${this.tmpKommonitorGeoresource_table.geoJSON.features.length} von ${this.tmpKommonitorGeoresource_table.dataRows.length} Adressen geokodiert. ` +
          `Objekteigenschaften 'geocoderank' und 'geocodedesc' bewerten Genauigkeit.`
      );

      if (this.tmpKommonitorGeoresource_table.dataRows_notGeocoded.length > 0) {
        this.notificationService.show(
          `${this.tmpKommonitorGeoresource_table.dataRows_notGeocoded.length} von ${this.tmpKommonitorGeoresource_table.dataRows.length} Adressen nicht geokodiert.`,
          { classname: 'bg-warning text-dark' }
        );
      }

      this.loadingData = false;

      this.onChangeIdProperty(this.tmpKommonitorGeoresource_table);
      this.onChangeNameProperty(this.tmpKommonitorGeoresource_table);

      if (this.addUniqueFileToMap(this.tmpKommonitorGeoresource_table)) {
        this.tmpKommonitorGeoresource_table = undefined;
      }
    } catch (error) {
      console.error(error);
      this.loadingData = false;
      this.notificationService.showError(`Fehler beim Laden der CSV-Datei: ${error}`);
    }
  }

  makeFeatureCollection(dataRows, resultFeaturesArray) {
    const featureCollection: any = {
      type: 'FeatureCollection',
      features: [],
    };

    for (let index = 0; index < resultFeaturesArray.length; index++) {
      const singleFeatureArray = resultFeaturesArray[index];
      const row = dataRows[index];

      if (singleFeatureArray[0]) {
        singleFeatureArray[0].type = 'Feature';

        // add prefix "geocode_" to all properties of geocoding result
        for (const property_old in singleFeatureArray[0].properties) {
          singleFeatureArray[0].properties['geocoder_' + property_old] =
            singleFeatureArray[0].properties[property_old];

          delete singleFeatureArray[0].properties[property_old];
        }
        // add lat and lon coord as properties
        singleFeatureArray[0].properties['geocoder_lon'] =
          singleFeatureArray[0].geometry.coordinates[0];
        singleFeatureArray[0].properties['geocoder_lat'] =
          singleFeatureArray[0].geometry.coordinates[1];

        // now add all original properties of dataRow
        for (const key in row) {
          if (Object.hasOwnProperty.call(row, key)) {
            singleFeatureArray[0].properties[key] = row[key];
          }
        }

        featureCollection.features.push(singleFeatureArray[0]);
      }
    }

    return featureCollection;
  }

  identifyNonGeocodedDataRows(dataRows, resultFeaturesArray) {
    const nonGeocodedDataRows: any = [];

    for (let index = 0; index < resultFeaturesArray.length; index++) {
      const singleFeatureArray = resultFeaturesArray[index];

      if (!singleFeatureArray[0]) {
        nonGeocodedDataRows.push(dataRows[index]);
      }
    }

    return nonGeocodedDataRows;
  }

  makeGeoJSONFromCSVRows_latLon(kommonitorGeoresource) {
    const geoJSON: any = {
      type: 'FeatureCollection',
      features: [],
    };

    for (const row of kommonitorGeoresource.dataRows) {
      if (row[kommonitorGeoresource.LON_ATTRIBUTE] && row[kommonitorGeoresource.LAT_ATTRIBUTE]) {
        const feature = {
          type: 'Feature',
          geometry: {
            type: 'Point',
            coordinates: [
              Number(row[kommonitorGeoresource.LON_ATTRIBUTE]),
              Number(row[kommonitorGeoresource.LAT_ATTRIBUTE]),
            ],
          },
          properties: row,
        };

        geoJSON.features.push(feature);
      }
    }

    return geoJSON;
  }

  onDragOver(event: DragEvent) {
    event.preventDefault();
    this.isDragging = true;
  }

  onDragLeave(event: DragEvent) {
    event.preventDefault();
    this.isDragging = false;
  }

  onDrop(event: DragEvent) {
    event.preventDefault();
    this.isDragging = false;

    if (event.dataTransfer?.files.length) {
      this.dropHandler(event);
    }
  }

  onFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;

    if (input.files?.length) {
      for (const file of Array.from(input.files)) {
        this.kommonitorFileHelperService.transformFileToKomMonitorGeoressource(
          file,
          this.customFileInputColor,
          this.customFileInputMarkerColor
        );
      }
    }
  }

  dropHandler(ev) {
    this.fileLayerError = undefined;

    try {
      // Prevent default behavior (Prevent file from being opened)
      ev.preventDefault();

      if (ev.dataTransfer.items) {
        // Use DataTransferItemList interface to access the file(s)
        for (const item of ev.dataTransfer.items) {
          // If dropped items aren't files, reject them
          if (item.kind === 'file') {
            const file = item.getAsFile();
            this.kommonitorFileHelperService.transformFileToKomMonitorGeoressource(
              file,
              this.customFileInputColor,
              this.customFileInputMarkerColor
            );
          }
        }
      } else {
        // Use DataTransfer interface to access the file(s)
        for (const file of ev.dataTransfer.files) {
          this.kommonitorFileHelperService.transformFileToKomMonitorGeoressource(
            file,
            this.customFileInputColor,
            this.customFileInputMarkerColor
          );
        }
      }
    } catch (e) {
      this.fileLayerError = e;
      this.loadingData = false;
      console.error(e);
    }
  }

  adjustFileLayerColor(color, dataset) {
    /* don´t user 2way binding for [colorPicker] as the change event laggs behind the binding. known problem. use $event as it is */
    dataset.displayColor = color;

    this.kommonitorMapService.adjustColorForFileLayer(dataset);
  }

  adjustFileLayerMarkerColor(dataset, markerColor) {
    dataset.poiMarkerColor = markerColor.colorName;

    this.refreshDataLayer(dataset);
  }

  translateColorName(colorName): string | undefined {
    return this.poiPresentationService.availablePoiMarkerColors.find(
      (e) => e.colorName == colorName
    )?.colorValue;
  }

  FileLayerError([errorMsg, dataset]) {
    this.fileLayerError = errorMsg;
    this.loadingData = false;

    // remove element from fileDatasets
    for (let i = 0; i < this.fileDatasets.length; i++) {
      if (this.fileDatasets[i] === dataset) {
        this.fileDatasets.splice(i, 1);
        break;
      }
    }
  }

  FileLayerSuccess(dataset) {
    this.fileLayerError = undefined;
    this.loadingData = false;

    //remove any old entry with the same name to prevent dupes
    this.removeDataLayerFromOverviewTables(dataset);

    this.fileDatasets.push(JSON.parse(JSON.stringify(dataset)));
    this.georesourceStore.displayableGeoresources.push(dataset);
  }

  removeDataLayer(dataset) {
    if (dataset.isSelected) {
      this.kommonitorMapService.removeFileLayerFromMap(dataset);
    }

    this.removeDataLayerFromOverviewTables(dataset);
  }

  removeDataLayerFromOverviewTables(dataset) {
    for (let i = 0; i < this.fileDatasets.length; i++) {
      if (this.fileDatasets[i].datasetName == dataset.datasetName) {
        this.fileDatasets.splice(i, 1);
      }
    }
    for (let i = 0; i < this.georesourceStore.displayableGeoresources.length; i++) {
      if (this.georesourceStore.displayableGeoresources[i].datasetName == dataset.datasetName) {
        this.georesourceStore.displayableGeoresources.splice(i, 1);
      }
    }
  }

  onChangeNameProperty(dataset) {
    // ensure it is a string
    for (const feature of dataset.geoJSON.features) {
      feature.properties[this.envConfigService.FEATURE_NAME_PROPERTY_NAME] =
        '' + feature.properties[dataset.NAME_ATTRIBUTE];
    }
  }

  onChangeIdProperty(dataset) {
    // ensure it is a string
    for (const feature of dataset.geoJSON.features) {
      feature.properties[this.envConfigService.FEATURE_ID_PROPERTY_NAME] =
        '' + feature.properties[dataset.ID_ATTRIBUTE];
    }
  }

  // called from the "Geladene Datenlayer" table, where the dataset is already on the map -
  // onChangeNameProperty()/onChangeIdProperty() alone only update the dataset object, not the
  // rendered layer, so the map layer must be rebuilt to reflect the new attribute in tooltips/popups
  onNameAttributeChangedInTable(dataset) {
    this.onChangeNameProperty(dataset);
    this.refreshDataLayer(dataset);
  }

  onIdAttributeChangedInTable(dataset) {
    this.onChangeIdProperty(dataset);
    this.refreshDataLayer(dataset);
  }

  downloadDataLayer(dataset) {
    const geoJSON = JSON.stringify(dataset.geoJSON);

    const fileName = dataset.datasetName + '_export.json';

    const blob = new Blob([geoJSON], {
      type: 'application/json',
    });
    const data = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.download = fileName;
    a.href = data;
    a.textContent = 'JSON';
    a.target = '_self';
    a.rel = 'noopener noreferrer';
    a.click();
    a.remove();
  }

  downloadGeocodedDataRowsAsGeoJSON_highAccuracy = function (dataset) {
    const filteredGeoJSON = JSON.parse(JSON.stringify(dataset.geoJSON));
    filteredGeoJSON.features = filteredGeoJSON.features.filter(
      (feature) => feature.properties['geocoder_geocoderank'] == 2
    );
    const geoJSON = JSON.stringify(filteredGeoJSON);

    const fileName = dataset.datasetName + '_export.json';

    const blob = new Blob([geoJSON], {
      type: 'application/json',
    });
    const data = URL.createObjectURL(blob);

    const a = document.createElement('a');
    a.download = fileName;
    a.href = data;
    a.textContent = 'JSON';
    a.target = '_self';
    a.rel = 'noopener noreferrer';
    a.click();
    a.remove();
  };

  zoomToFileLayer(dataset) {
    this.kommonitorMapService.zoomToFileLayer(dataset);
  }

  // the map layer is registered under the old datasetName, so it has to be re-added under the new one
  renameDataset(dataset: GeoresourcesImportDataset, newName: string) {
    const trimmed = newName?.trim();
    if (
      !trimmed ||
      trimmed === dataset.datasetName ||
      this.fileDatasets.some((file) => file !== dataset && file.datasetName === trimmed)
    ) {
      return;
    }

    const wasSelected = dataset.isSelected;
    if (wasSelected) {
      this.kommonitorMapService.removeFileLayerFromMap(dataset);
    }

    dataset.datasetName = trimmed;

    if (wasSelected) {
      this.addDataLayer(dataset);
    }
  }

  removeAllDataLayers() {
    for (const dataset of [...this.fileDatasets]) {
      this.removeDataLayer(dataset);
    }
  }

  getDatasetSymbol(dataset: GeoresourcesImportDataset): LayerSymbol {
    if (dataset.isPOI) {
      return { kind: 'point', color: this.translateColorName(dataset.poiMarkerColor) ?? '' };
    }
    return { kind: dataset.isLOI ? 'line' : 'fill', color: dataset.displayColor ?? '' };
  }
}
