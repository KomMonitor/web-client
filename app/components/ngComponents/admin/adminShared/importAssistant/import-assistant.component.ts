import { ImportAutofill, timeseriesMappingAutofillField } from './import-autofill';
import { ImportAutofillDirective } from './import-autofill.directive';
import { findingSummary } from './import-finding-summary';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import {
  ChangeDetectionStrategy,
  ChangeDetectorRef,
  Component,
  DoCheck,
  ElementRef,
  EventEmitter,
  Input,
  NgZone,
  OnDestroy,
  Output,
  ViewChild,
  inject,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Subscription, firstValueFrom } from 'rxjs';
import * as L from 'leaflet';
import type { Feature } from 'geojson';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import {
  createBaseLayer,
  isSupportedBaseLayer,
  type BaseLayerConfig,
} from 'services/map-layer-registry-service/base-layer-factory';
import { KommonitorImporterHelperService } from 'services/adminSpatialUnit/kommonitor-importer-helper.service';
import type {
  Converter,
  ConverterDefinition,
  DatasourceType,
  DatasourceTypeDefinition,
  ImporterResponse,
  TimeseriesMapping,
} from 'services/resource-import-service/resource-import.model';
import { ResourceImportService } from 'services/resource-import-service/resource-import.service';
import {
  portableMapping,
  unsupportedMappingFields,
  type PortableMappingCore,
} from 'services/resource-import-service/portable-mapping.model';
import { ImportAnalysisService } from 'services/import-analysis/import-analysis.service';
import { assistantSourceParameters } from './import-assistant-draft';
import { ImportAssistantSession } from 'services/import-analysis/import-assistant-session';
import type {
  AnalysisFinding,
  AssistantDefinitions,
  AssistantTarget,
  AssistantDraft,
  IndicatorPropertyMapping,
  PreviewRequest,
  SourcePosition,
  IndicatorAggregationDefinition,
  AggregationPreview,
} from 'services/import-analysis/import-analysis.model';
import type { ImportTargetChoice } from './import-workspace.component';
import { TimeseriesMappingFormComponent } from '../timeseriesMappingForm/timeseries-mapping-form.component';
import {
  formatBatchRowError,
  type BatchUpdateRow,
  type BatchUpdateRowResult,
} from 'services/batch-update-service/batch-update.model';
import { ogcSourceError } from 'services/import-analysis/source-profile.model';

@Component({
  selector: 'app-import-assistant',
  standalone: true,
  imports: [CommonModule, FormsModule, TimeseriesMappingFormComponent, ImportAutofillDirective],
  templateUrl: './import-assistant.component.html',
  styleUrls: ['./import-assistant.component.scss', './import-assistant-feedback.css'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportAssistantComponent implements DoCheck, OnDestroy {
  @Output() reviewRequested = new EventEmitter<number>();
  @Output() reviewStateChanged = new EventEmitter<void>();
  get targetReview(): { label: string; value: string }[] {
    return (
      this.target.reviewDetails?.() ?? [
        {
          label: 'Zugriff',
          value: 'Keine zusätzlichen Zielinformationen für diese Ansicht verfügbar',
        },
      ]
    );
  }
  @Input({ required: true }) target!: AssistantTarget;
  @Input() workspaceMode = false;
  @Input() route: 'single' | 'batch' | 'aggregation' = 'single';
  @Input() targetAvailable = true;
  @Input() aggregationChoices: ImportTargetChoice[] = [];
  aggregationRows: Array<{
    targetId: string;
    key: string;
    function: IndicatorAggregationDefinition['aggregateFunction'] | '';
  }> = [];
  readonly aggregationFunctions = ['COUNT', 'MEAN', 'MAX', 'MIN', 'SUM', 'MEDIAN'] as const;
  private previewConfiguration?: string;
  @Output() stepChanged = new EventEmitter<number>();
  @Output() expertChanged = new EventEmitter<boolean>();
  @Output() completed = new EventEmitter<ImporterResponse>();
  @ViewChild('heading') heading?: ElementRef<HTMLElement>;
  private readonly api = inject(ImportAnalysisService);
  private readonly envConfig = inject(EnvConfigService);
  readonly importer = inject(KommonitorImporterHelperService);
  private readonly downloads = inject(ResourceImportService);
  private readonly cdr = inject(ChangeDetectorRef);
  private readonly zone = inject(NgZone);
  private readonly ownAutofill = new ImportAutofill();
  get autofill(): ImportAutofill {
    return this.target?.autofill ?? this.ownAutofill;
  }
  private mark(field: string, value: unknown, source: 'analysis' | 'system' = 'analysis'): void {
    this.autofill.set(field, value, source);
  }
  state = new ImportAssistantSession();
  step = 1;
  expert = false;
  error = '';
  message = '';
  file?: File;
  sourceType?: DatasourceType;
  sourceParameters: Record<string, string> = {};
  format = 'text/csv';
  encoding = '';
  separator = '';
  sheet = '';
  crs = '';
  crsConfirmed = false;
  converter?: Converter;
  schema = '';
  converterParameters: Record<string, string> = {};
  keyColumn = '';
  nameColumn = '';
  valueColumn = '';
  timeColumn = '';
  timestamp = '';
  additionalTimeseries: TimeseriesMapping[] = [];
  attributeMappings: AssistantDraft['attributeMappings'] = [];
  aggregationView: 'base' | 'targets' = 'base';
  get attributeTypes() {
    return this.importer.getAttributeMappingTypes();
  }
  requiredParameter(name: string): boolean {
    return !!this.converter?.parameters?.some(
      (parameter) => parameter.name === name && parameter.mandatory
    );
  }
  addAttribute(): void {
    const dataType = this.attributeTypes[0];
    if (!dataType) return;
    this.attributeMappings = [
      ...this.attributeMappings,
      { sourceName: '', destinationName: '', dataType },
    ];
    this.invalidate();
  }
  nextMapping(): void {
    if (this.route === 'aggregation' && this.aggregationView === 'base') {
      this.aggregationView = 'targets';
      return;
    }
    this.preview();
  }
  private importedMapping?: PortableMappingCore;
  private expertBaseline?: AssistantDraft;
  private expertSeriesAutomatic = false;
  private batchResult?: BatchUpdateRowResult;
  mappingBlockers: string[] = [];
  validStartColumn = '';
  validEndColumn = '';
  keepMissing = true;
  keepAttributes = true;
  filter = '';
  categoryFilter = '';
  expectedGeometryCount?: number;
  analysisStale = false;
  selectedRow?: {
    sourcePosition?: SourcePosition;
    sourcePositions?: SourcePosition[];
    converted: Record<string, unknown>;
  };
  readonly categories = [
    { key: 'KEY', label: 'Gebietsschlüssel' },
    { key: 'TIME_GAP', label: 'Zeitlücken' },
    { key: 'OUTLIER', label: 'Ausreißer' },
    { key: 'GEOMETRY_COUNT', label: 'Geometrieanzahl' },
  ];
  private activeRequest?: Subscription;
  private map?: L.Map;
  private targetSnapshot?: string;
  private destroyed = false;
  private cleanup: Promise<void> = Promise.resolve();
  private analysisPreparation?: Promise<void>;
  private finalImportAnalysisId?: string;
  private finalCleanupRequested = false;
  private readonly catalogSubscription = this.importer.catalogState?.subscribe(() => {
    this.invalidate();
    if (this.state.analysis) this.analysisStale = true;
    if (this.converter)
      this.converter = this.converters.find((item) => item.name === this.converter?.name);
    if (this.sourceType)
      this.sourceType =
        this.sourceTypes.find((item) => item.type === this.sourceType?.type) ?? this.sourceType;
    this.cdr.markForCheck();
  });
  private readonly expiryTimer = this.zone.runOutsideAngular(() =>
    setInterval(() => {
      if (this.state.analysis && this.state.expired && !this.state.attempted) {
        this.invalidate();
        this.error = 'Die Analysesitzung ist abgelaufen. Bitte analysieren Sie die Quelle erneut.';
        this.cdr.markForCheck();
      }
    }, 1000)
  );

  get isIndicator(): boolean {
    return this.target?.resourceType === 'indicator';
  }
  get requiresCrsConfirmation(): boolean {
    return (
      !!this.state.analysis?.geometryTypes?.length ||
      !!this.converter?.parameters?.some(
        (parameter) => parameter.name === 'CRS' && parameter.mandatory
      )
    );
  }
  get geocodingSkipped(): boolean {
    return this.findings.some((finding) => finding.code === 'GEOCODING_SKIPPED');
  }
  get converters(): Converter[] {
    return this.convertersForSource(this.sourceType?.type ?? 'FILE');
  }
  private convertersForSource(source: string): Converter[] {
    return (this.importer.availableConverters ?? [])
      .filter(this.importer.filterConverters(this.target?.resourceType ?? 'georesource'))
      .filter((item) => !item.datasources || item.datasources.includes(source))
      // The OGC converter accepts FILE for snapshots staged after service preview.
      .filter((item) => source !== 'FILE' || item.name !== 'OGC API - Features');
  }
  get catalogReady(): boolean {
    return !this.importer.catalogState || this.importer.catalogState.value === 'ready';
  }
  get formats(): string[] {
    return Array.from(new Set(this.converters.flatMap((item) => item.mimeTypes)));
  }
  get compatibleConverters(): Converter[] {
    return this.converters.filter((item) => item.mimeTypes.includes(this.format));
  }
  get encodings(): string[] {
    return Array.from(
      new Set(
        (this.converter ? [this.converter] : this.compatibleConverters).flatMap(
          (item) => item.encodings ?? []
        )
      )
    );
  }
  get executionAllowed(): boolean {
    return (
      (this.route === 'single' ||
        (this.route === 'aggregation' && this.isIndicator && this.target.operation === 'update')) &&
      this.targetAvailable
    );
  }
  addAggregation(): void {
    if (this.state.busy || this.state.attempted) return;
    this.aggregationRows.push({ targetId: '', key: '', function: '' });
    this.invalidate();
  }
  removeAggregation(index: number): void {
    if (this.state.busy || this.state.attempted) return;
    this.aggregationRows.splice(index, 1);
    this.invalidate();
  }
  private aggregationDefinitions(): IndicatorAggregationDefinition[] | undefined {
    if (this.route !== 'aggregation') return undefined;
    const base = this.target.analysisTarget?.();
    if (!this.isIndicator || this.target.operation !== 'update' || !base?.resourceId)
      throw new Error('Aggregation benötigt einen bestehenden Indikator.');
    if (!this.aggregationRows.length)
      throw new Error('Bitte ergänzen Sie mindestens eine zusätzliche Zielraumebene.');
    const targets = new Set<string>();
    const targetBodies = new Set<string>();
    const keys = new Set<string>();
    return this.aggregationRows.map((row) => {
      const choice = this.aggregationChoices.find((item) => item.id === row.targetId);
      if (!choice || choice.id === base.spatialUnitId || targets.has(choice.id))
        throw new Error(
          'Zusätzliche Zielraumebenen müssen verfügbar, eindeutig und von der Ausgangsebene verschieden sein.'
        );
      if (!this.columns.includes(row.key) || keys.has(row.key))
        throw new Error('Bitte wählen Sie je Ziel eine eindeutige vorhandene Schlüsselspalte.');
      if (!this.aggregationFunctions.some((value) => value === row.function))
        throw new Error('Bitte wählen Sie die Berechnungsfunktion ausdrücklich.');
      const target = choice.createTarget();
      const errors = target.validate();
      if (errors.length) throw new Error(errors.join(' '));
      const prepared = target.prepareBatchTarget?.();
      const body = prepared?.putBody as
        | IndicatorAggregationDefinition['indicatorPutBody']
        | undefined;
      if (
        prepared?.resourceId !== base.resourceId ||
        !body?.applicableSpatialUnit ||
        !Array.isArray(body.permissions) ||
        !body.ownerId ||
        typeof body.isPublic !== 'boolean'
      )
        throw new Error(
          'Aktuelle Metadaten und Rechte desselben Indikators fehlen für ein Aggregationsziel.'
        );
      const baseBody = (this.target.snapshot() as { body?: { applicableSpatialUnit?: string } })
        ?.body;
      if (
        targetBodies.has(body.applicableSpatialUnit) ||
        body.applicableSpatialUnit === baseBody?.applicableSpatialUnit
      )
        throw new Error(
          'Die Metadaten benennen doppelte Ziele oder die Ausgangsebene als zusätzliches Ziel.'
        );
      targets.add(choice.id);
      targetBodies.add(body.applicableSpatialUnit);
      keys.add(row.key);
      return {
        indicatorPutBody: structuredClone(body),
        spatialReferenceKeyProperty: row.key,
        aggregateFunction: row.function as IndicatorAggregationDefinition['aggregateFunction'],
      };
    });
  }
  get aggregationPreviewProblem(): string {
    if (this.route !== 'aggregation') return '';
    try {
      const definitions = this.aggregationDefinitions()!;
      const previews = this.state.preview?.aggregations ?? [];
      if (
        previews.length !== definitions.length ||
        definitions.some((definition, index) => {
          // PUT bodies use the existing level name; analysis references always use the selected spatial unit ID.
          const matches = previews.filter(
            (item) =>
              item.target.resourceType === 'INDICATOR' &&
              item.target.resourceId === this.target.analysisTarget?.().resourceId &&
              item.target.spatialUnitId === this.aggregationRows[index].targetId &&
              item.aggregateFunction === definition.aggregateFunction &&
              item.spatialReferenceKeyProperty === definition.spatialReferenceKeyProperty
          );
          return (
            matches.length !== 1 ||
            !Array.isArray(matches[0].rows) ||
            !Array.isArray(matches[0].findings) ||
            !Number.isInteger(matches[0].checkedRows) ||
            matches[0].checkedRows < 0 ||
            !Number.isInteger(matches[0].totalRows) ||
            matches[0].totalRows < 0 ||
            typeof matches[0].truncated !== 'boolean' ||
            matches[0].findings.some((item) => item.severity === 'ERROR')
          );
        })
      )
        return 'Die Aggregationsvorschau ist unvollständig oder enthält Sperrbefunde. Bitte prüfen Sie jedes Ziel erneut.';
      if (this.previewConfiguration !== this.configuration())
        return 'Die Aggregationsvorschau gehört zu einer älteren Konfiguration.';
      return '';
    } catch (error) {
      return (error as Error).message;
    }
  }
  aggregationName(preview: AggregationPreview): string {
    return (
      this.aggregationChoices.find((choice) =>
        this.aggregationRows.some(
          (row) => row.targetId === choice.id && row.key === preview.spatialReferenceKeyProperty
        )
      )?.name ??
      preview.target.spatialUnitId ??
      'Unbekanntes Ziel'
    );
  }
  aggregationResponse(
    response: ImporterResponse,
    definitions?: IndicatorAggregationDefinition[]
  ): ImporterResponse {
    if (this.route !== 'aggregation') return response;
    const missing = (definitions ?? this.aggregationDefinitions()!).filter(
      (definition) =>
        response.importedAggregations?.filter(
          (item) =>
            item.spatialUnit === definition.indicatorPutBody.applicableSpatialUnit &&
            Array.isArray(item.importedFeatures)
        ).length !== 1
    );
    return missing.length
      ? {
          ...response,
          errors: [
            ...(response.errors ?? []),
            ...missing.map(
              (item) =>
                `Kein erfolgreiches Aggregationsergebnis für ${item.indicatorPutBody.applicableSpatialUnit} gemeldet.`
            ),
          ],
        }
      : response;
  }
  batchRow(): BatchUpdateRow {
    if (
      this.route !== 'batch' ||
      !this.targetAvailable ||
      this.target.operation !== 'update' ||
      this.target.resourceType === 'spatialUnit' ||
      this.state.busy ||
      this.state.attempted ||
      this.analysisStale ||
      !this.preparedFileName ||
      this.findings.some((item) => item.severity === 'ERROR') ||
      this.previewConfiguration !== this.configuration()
    )
      throw new Error(
        'Dieser Auftrag benötigt eine aktuelle fehlerfreie Vorschau für ein bestehendes Aktualisierungsziel.'
      );
    const errors = this.target.validate();
    if (errors.length) throw new Error(errors.join(' '));
    const target = this.target.prepareBatchTarget?.();
    if (!target?.resourceId || !this.target.refreshBatchTarget)
      throw new Error('Der vorhandene Zieladapter unterstützt keine frische Sammelzielprüfung.');
    const definitions = this.definitions();
    const draft = this.exportDraft();
    return {
      ...target,
      label: this.target.label,
      converter: draft,
      datasource: { ...draft, fileInputElement: null },
      propertyMapping: definitions.propertyMapping,
      definitions: { converter: definitions.converter, dataSource: definitions.dataSource },
    };
  }
  beginBatchAttempt(): void {
    this.state.attempted = true;
    this.state.busy = true;
  }
  recordBatchResult(result: BatchUpdateRowResult): {
    result: BatchUpdateRowResult;
    previewRequired: boolean;
  } {
    const name = this.preparedFileName;
    const previewRequired =
      !!name &&
      (result.status === 'error' || result.status === 'unknown') &&
      [result.transportError, ...(result.errors ?? [])].some((error) =>
        this.isUnavailablePreparedFile(error, name)
      );
    if (previewRequired) {
      this.state.attempted = false;
      this.invalidate();
      this.message = '';
      this.error =
        'Die vorbereitete Datei ist nicht mehr verfügbar. Bitte erzeugen Sie eine neue Vorschau.';
      this.step = 2;
      this.stepChanged.emit(2);
      result = { ...result, status: 'error', message: this.error };
    } else {
      this.state.dryRun = result.dryRun;
      this.state.busy = false;
      if (result.status === 'unknown') this.state.failImport();
      else {
        this.state.finishImport(
          result.response ?? {
            errors: result.errors ?? (result.status === 'error' ? [result.message] : []),
          }
        );
      }
      this.step = 3;
    }
    this.batchResult = result;
    this.cdr.markForCheck();
    return { result, previewRequired };
  }
  private isUnavailablePreparedFile(error: unknown, name: string): boolean {
    // The FILE retriever reports these failures before conversion or any write.
    const detail = formatBatchRowError(error).trim();
    return (
      detail === `No stored file with name: ${name}` ||
      detail === 'Upload unavailable for the current owner.' ||
      /^(?:Die )?(?:bereitgestellte |temporäre )?(?:Quell|Import)?datei (?:ist )?(?:nicht vorhanden(?: oder abgelaufen)?|abgelaufen)\.?$/i.test(
        detail
      )
    );
  }
  get fileAvailable(): boolean {
    return !this.importer.catalogState || this.sourceTypes.some((source) => source.type === 'FILE');
  }
  async reloadCatalog(): Promise<void> {
    try {
      await this.importer.fetchResourcesFromImporter();
    } catch {
      this.error =
        'Der Importerkatalog ist nicht verfügbar. Bitte prüfen Sie die Importeranbindung.';
    }
    this.cdr.markForCheck();
  }
  get sourceTypes(): DatasourceType[] {
    return (this.importer.availableDatasourceTypes ?? []).filter((item) =>
      ['FILE', 'HTTP', 'OGCAPI_FEATURES'].includes(item.type)
    );
  }
  get columns(): string[] {
    return (
      this.state.analysis?.structures
        .find((item) => item.name === this.state.analysis?.selectedStructure)
        ?.columns.map((item) => item.name) ?? []
    );
  }
  get selectedStructure() {
    return this.state.analysis?.structures.find(
      (item) => item.name === this.state.analysis?.selectedStructure
    );
  }
  get sourceSamples() {
    if (this.analysisStale || this.state.expired) return [];
    return (this.state.analysis?.sampleRows ?? [])
      .filter((row) => row.sourcePosition.structure === this.state.analysis?.selectedStructure)
      .slice(0, 4);
  }
  get findings(): AnalysisFinding[] {
    return [...(this.state.analysis?.findings ?? []), ...(this.state.preview?.findings ?? [])];
  }
  get visibleFindings(): AnalysisFinding[] {
    return this.findings.filter(
      (item) => !this.categoryFilter || item.category === this.categoryFilter
    );
  }
  readonly findingSummary = findingSummary;

  get recognizedMappingFieldCount(): number {
    const fields: Array<[string, unknown]> = [['keyColumn', this.keyColumn]];
    if (this.compatibleConverters.length > 1) fields.push(['converter', this.converter]);
    if (this.converter?.schemas?.length) fields.push(['schema', this.schema]);
    for (const { name } of this.converter?.parameters ?? []) {
      if (!['CRS', 'Arbeitsblatt', 'Trennzeichen'].includes(name)) {
        fields.push(['parameter.' + name, this.converterParameters[name]]);
      }
    }
    if (this.isIndicator) {
      fields.push(
        ['valueColumn', this.valueColumn],
        this.timeColumn ? ['timeColumn', this.timeColumn] : ['timestamp', this.timestamp],
        ...this.additionalTimeseries.map((entry): [string, TimeseriesMapping] => [
          timeseriesMappingAutofillField(entry.indicatorValueProperty),
          entry,
        ])
      );
    } else {
      fields.push(
        ['nameColumn', this.nameColumn],
        ['validStartColumn', this.validStartColumn],
        ['validEndColumn', this.validEndColumn]
      );
    }
    if (this.requiresCrsConfirmation) fields.push(['crs', this.crs]);
    return fields.filter(([field, value]) => this.autofill.source(field, value) === 'analysis')
      .length;
  }

  get convertedRows() {
    return (this.state.preview?.rows ?? []).flatMap((row) => {
      row = { ...row, sourcePosition: row.sourcePosition ?? row.sourcePositions?.[0] };
      const series = row.converted['timeSeriesValueList'];
      if (!Array.isArray(series)) return [row];
      const references = row.converted['upperSpatialUnitReferences'];
      const areaReferences =
        references && typeof references === 'object' && !Array.isArray(references)
          ? Object.entries(references)
              .filter(([, value]) => typeof value === 'string' && value.trim())
              .map(([area, value]) => `${area}: ${value}`)
              .join(', ')
          : '';
      return series.map((value) => ({
        ...row,
        converted: {
          Gebietsschlüssel: row.converted['spatialReferenceKey'],
          Zeitpunkt: value.timestamp,
          Wert: value.value,
          ...(areaReferences ? { Raumbezüge: areaReferences } : {}),
        },
      }));
    });
  }
  get rows() {
    const needle = this.filter.toLocaleLowerCase('de');
    return this.convertedRows.filter(
      (row) => !needle || JSON.stringify(row).toLocaleLowerCase('de').includes(needle)
    );
  }
  get previewColumns(): string[] {
    return Array.from(new Set(this.convertedRows.flatMap((row) => Object.keys(row.converted))));
  }
  get canImport(): boolean {
    try {
      return (
        this.executionAllowed &&
        !this.aggregationPreviewProblem &&
        this.catalogReady &&
        this.state.canImport(this.configuration()) &&
        !this.analysisStale
      );
    } catch {
      return false;
    }
  }

  ngDoCheck(): void {
    if (this.targetSnapshot === undefined) this.mark('format', this.format, 'system');
    // Metadata and rights are owned by the existing modal, including changes outside this step.
    const current = JSON.stringify({
      target: this.target?.snapshot(),
      route: this.route,
      available: this.targetAvailable,
      aggregations:
        this.route === 'aggregation'
          ? this.aggregationRows.map((row) => {
              const choice = this.aggregationChoices.find((item) => item.id === row.targetId);
              const target = choice?.createTarget();
              try {
                return {
                  ...row,
                  target: target?.snapshot(),
                  metadata: target?.prepareBatchTarget?.(),
                  errors: target?.validate(),
                };
              } catch {
                return { ...row, unavailable: true };
              }
            })
          : undefined,
    });
    if (
      this.targetSnapshot !== undefined &&
      current !== this.targetSnapshot &&
      !this.state.attempted
    )
      this.invalidate();
    this.targetSnapshot = current;
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    clearInterval(this.expiryTimer);
    this.catalogSubscription?.unsubscribe();
    this.activeRequest?.unsubscribe();
    this.removeMap();
    this.removeAnalysis();
    this.state.invalidate();
    this.previewConfiguration = undefined;
  }

  invalidate(): void {
    this.activeRequest?.unsubscribe();
    this.state.invalidate();
    // A running final import cannot be cancelled by a local edit.
    if (!this.state.attempted) this.state.busy = false;
    this.removeMap();
    this.selectedRow = undefined;
    this.cdr.markForCheck();
  }
  sourceChanged(): void {
    this.autofill.clear();
    this.invalidate();
    this.removeAnalysis();
    this.state.analysis = undefined;
    this.state.analysisReleased = false;
    this.analysisStale = false;
    this.sheet = '';
    this.autofill.reset('sheet');
    this.crsConfirmed = false;
    this.error = '';
    this.message = '';
  }
  optionChanged(): void {
    this.invalidate();
    this.analysisStale = true;
    this.crsConfirmed = false;
  }
  selectFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    this.acceptFiles(input.files);
    input.value = '';
  }
  dropFile(event: DragEvent): void {
    event.preventDefault();
    this.acceptFiles(event.dataTransfer?.files);
  }
  acceptFiles(files: ArrayLike<File> | null | undefined): void {
    if (this.state.attempted || this.expert || !files?.length) return;
    if (files.length !== 1) {
      this.error = 'Bitte wählen Sie genau eine Datei. Die bisherige Quelle bleibt erhalten.';
      return;
    }
    if (!this.catalogReady) {
      this.error = 'Der Importerkatalog ist noch nicht vollständig verfügbar.';
      return;
    }
    if (!this.fileAvailable) {
      this.error =
        'Die Dateiquelle ist wegen fehlender Katalogdetails nicht verfügbar. Die bisherige Quelle bleibt erhalten.';
      return;
    }
    const file = files[0];
    // Extensions describe transport formats only. Profiles always come from the runtime catalog.
    const aliases: Record<string, string[]> = {
      csv: ['text/csv'],
      xlsx: [
        'application/excel-spreadsheet',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      ],
      json: ['application/json', 'application/geo+json'],
      geojson: ['application/geo+json', 'application/json'],
      zip: ['application/zip'],
      xml: ['application/xml', 'text/xml'],
      gml: ['application/xml', 'text/xml'],
    };
    const candidates = aliases[file.name.split('.').pop()?.toLowerCase() ?? ''] ?? [];
    const available = this.convertersForSource('FILE');
    const format =
      candidates.find((mime) => available.some((item) => item.mimeTypes.includes(mime))) ??
      (file.type && available.some((item) => item.mimeTypes.includes(file.type))
        ? file.type
        : undefined);
    if (!format) {
      this.error =
        'Das Dateiformat wird für diesen Ressourcentyp nicht unterstützt. Die bisherige Quelle bleibt erhalten.';
      return;
    }
    this.sourceType = undefined;
    this.sourceParameters = {};
    this.sourceChanged();
    this.file = file;
    this.format = format;
    this.mark('format', this.format, 'system');
    if (!this.compatibleConverters.includes(this.converter!)) this.converter = undefined;
    this.analysisPreparation = this.analyse();
  }
  selectSource(): void {
    this.sourceChanged();
    this.sourceParameters = {};
  }

  async analyse(recheckPreview = false): Promise<void> {
    if (this.state.busy || this.state.attempted) return this.analysisPreparation;
    this.error = '';
    this.message = '';
    if (!this.catalogReady) {
      this.error =
        'Der Importerkatalog ist noch nicht vollständig verfügbar. Bitte laden Sie ihn erneut.';
      return;
    }
    if ((!this.sourceType || this.sourceType.type === 'FILE') && !this.fileAvailable) {
      this.error = 'Die Dateiquelle ist wegen fehlender Katalogdetails nicht verfügbar.';
      return;
    }
    if (
      this.sourceType &&
      !this.sourceTypes.some((source) => source.type === this.sourceType?.type)
    ) {
      this.error = 'Der gewählte Quelltyp ist nicht mehr im Importerkatalog verfügbar.';
      return;
    }
    if ((!this.sourceType || this.sourceType.type === 'FILE') && !this.file) {
      this.error = 'Bitte wählen Sie eine Quelldatei.';
      return;
    }
    if (
      (!this.sourceType || this.sourceType.type === 'FILE') &&
      this.file?.name.toLowerCase().endsWith('.gpkg')
    ) {
      this.error =
        'GeoPackage wird in der geführten Analyse nicht unterstützt. Bitte verwenden Sie für dieses Bestandsformat den Expertenmodus.';
      return;
    }
    const missing =
      this.sourceType?.type !== 'FILE'
        ? (this.sourceType?.parameters.filter(
            (p) => p.mandatory && !this.sourceParameters[p.name]?.trim()
          ) ?? [])
        : [];
    if (missing.length) {
      this.error = `Bitte ergänzen Sie die Dienstparameter ${missing.map((p) => p.name).join(', ')}.`;
      return;
    }
    if (this.sourceType?.type === 'OGCAPI_FEATURES') {
      const error = ogcSourceError(this.sourceParameters);
      if (error) {
        this.error = error;
        return;
      }
    }
    const matching = this.compatibleConverters;
    if (!this.converter || !matching.includes(this.converter)) {
      this.converter = matching.length === 1 ? matching[0] : undefined;
      this.schema = this.converter?.schemas?.length === 1 ? this.converter.schemas[0] : '';
      this.mark('converter', this.converter, 'system');
      this.mark('schema', this.schema, 'system');
      this.converterParameters = {};
      this.automaticDateFormat = undefined;
      this.manualDateFormat = false;
    }
    if (!this.converter) {
      this.error =
        matching.length > 1
          ? 'Mehrere Konverter passen zum Format. Bitte wählen Sie das fachliche Profil.'
          : 'Für Quelle und Format steht kein fachlicher Konverter zur Verfügung.';
      return;
    }
    let converter: ConverterDefinition;
    try {
      converter = this.converterDefinition(false);
    } catch (error) {
      this.error = (error as Error).message;
      return;
    }
    this.invalidate();
    const revision = this.state.revision;
    const previous = this.state.analysisReleased ? undefined : this.state.analysis?.analysisId;
    this.state.busy = true;
    // Release the old owner-scoped session before allocating another one, including failed reanalyses.
    if (previous) {
      this.removeAnalysis(previous);
      this.state.analysis = undefined;
    }
    await this.cleanup;
    if (!this.state.isCurrent(revision) || this.destroyed) return;
    const dataSource: DatasourceTypeDefinition | undefined =
      this.sourceType && this.sourceType.type !== 'FILE'
        ? {
            type: this.sourceType.type,
            parameters: Object.entries(this.sourceParameters).map(([name, value]) => ({
              name,
              value,
            })),
          }
        : undefined;
    this.activeRequest = this.api
      .analyse(
        {
          converter,
          dataSource,
          sheet: this.sheet || undefined,
          separator: this.separator || undefined,
          encoding: this.encoding || undefined,
          crs: this.crs || undefined,
        },
        dataSource ? undefined : this.file
      )
      .subscribe({
        next: (result) => {
          if (!this.state.isCurrent(revision)) {
            this.removeAnalysis(result.analysisId);
            return;
          }
          this.state.analysis = result;
          this.state.analysisReleased = false;
          this.state.busy = false;
          this.analysisStale = false;
          this.sheet = result.selectedStructure;
          // Freeze the inspected interpretation for every later conversion of the snapshot.
          this.encoding = result.encoding;
          this.separator = result.separator ?? '';
          this.crs = result.crs ?? this.crs;
          if (!this.autofill.isManual('sheet')) this.mark('sheet', this.sheet);
          if (!this.autofill.isManual('encoding')) this.mark('encoding', this.encoding);
          if (!this.autofill.isManual('separator')) this.mark('separator', this.separator);
          if (result.crs && !this.autofill.isManual('crs')) this.mark('crs', this.crs);
          if (!this.converter?.mimeTypes.includes(result.mimeType)) {
            this.analysisStale = true;
            this.error =
              'Das erkannte Format passt nicht zum gewählten Konverter. Bitte prüfen Sie das Profil und analysieren Sie erneut.';
          }
          if (recheckPreview) {
            // Wait until the analysis subscription has been assigned before starting the preview.
            queueMicrotask(() => {
              if (this.state.isCurrent(revision) && !this.destroyed && !this.analysisStale)
                this.preview();
            });
          } else this.applySuggestions(false);
          this.message = result.truncated ? 'Analyse begrenzt' : 'Analyse abgeschlossen';
          this.cdr.markForCheck();
        },
        error: (error) => {
          if (this.state.isCurrent(revision) && !this.destroyed)
            this.handleError(error, dataSource !== undefined);
        },
      });
  }

  private automaticDateFormat?: string;
  private manualDateFormat = false;

  converterParameterChanged(name: string): void {
    this.autofill.clear('parameter.' + name);
    if (name === 'Datumsformat') this.manualDateFormat = true;
    this.invalidate();
  }

  dateMappingChanged(): void {
    const current = this.converterParameters['Datumsformat'];
    if (this.manualDateFormat || (current && current !== this.automaticDateFormat)) {
      this.invalidate();
      return;
    }
    const names = this.isIndicator
      ? [this.timeColumn, ...this.additionalTimeseries.map((item) => item.timestampProperty)]
      : [this.validStartColumn, this.validEndColumn];
    const columns = names
      .filter(Boolean)
      .map((name) => this.selectedStructure?.columns.find((column) => column.name === name));
    const formats = columns.map((column) => column?.dateFormat);
    const supported = ['yyyy-MM-dd', 'dd.MM.yyyy', 'd.M.yyyy'];
    const detected =
      formats.length &&
      formats.every((format) => format === formats[0]) &&
      supported.includes(formats[0] ?? '')
        ? formats[0]
        : undefined;
    if (detected) {
      this.converterParameters['Datumsformat'] = detected;
      this.mark('parameter.Datumsformat', detected);
    } else if (this.automaticDateFormat) delete this.converterParameters['Datumsformat'];
    if (!detected) this.autofill.clear('parameter.Datumsformat');
    this.automaticDateFormat = detected;
    this.invalidate();
  }

  applySuggestions(overwrite: boolean): void {
    const suggestions = this.state.analysis?.suggestions ?? [];
    const value = (
      role: string,
      field: 'keyColumn' | 'nameColumn' | 'timeColumn' | 'valueColumn'
    ) => {
      if (!overwrite && this[field]) return;
      this[field] = suggestions.find((item) => item.role === role)?.column ?? '';
      this.mark(field, this[field]);
    };
    value('KEY', 'keyColumn');
    value('NAME', 'nameColumn');
    value('TIME', 'timeColumn');
    value('VALUE', 'valueColumn');
    this.dateMappingChanged();
  }
  acceptTimeseriesSuggestions(): void {
    const suggestions = this.state.analysis?.timeseriesSuggestions;
    if (!suggestions?.length || this.analysisStale || this.state.expired) return;
    const [first, ...others] = suggestions;
    this.valueColumn = first.indicatorValueProperty;
    this.timestamp = first.timestamp ?? '';
    this.timeColumn = first.timestampProperty ?? '';
    for (const entry of this.additionalTimeseries) {
      this.autofill.clear(timeseriesMappingAutofillField(entry.indicatorValueProperty));
    }
    this.additionalTimeseries = structuredClone(others);
    this.mark('valueColumn', this.valueColumn);
    this.mark('timeColumn', this.timeColumn);
    this.mark('timestamp', this.timestamp);
    for (const entry of this.additionalTimeseries) {
      this.mark(timeseriesMappingAutofillField(entry.indicatorValueProperty), entry);
    }
    this.mark('timeseriesMappings', this.exportDraft().timeseriesMappings);
    this.dateMappingChanged();
  }
  converterChanged(): void {
    this.autofill.clear('converter');
    this.autofill.clear('schema');
    this.autofill.clear('parameter.Datumsformat');
    this.optionChanged();
    this.automaticDateFormat = undefined;
    this.manualDateFormat = false;
    this.schema = this.converter?.schemas?.length === 1 ? this.converter.schemas[0] : '';
    this.mark('schema', this.schema, 'system');
    this.converterParameters = {};
    this.dateMappingChanged();
  }
  go(step: number): void {
    if (step > 1 && (!this.state.analysis || this.analysisStale || this.state.expired)) {
      this.error = 'Bitte analysieren Sie zuerst die aktuelle Quelle.';
      return;
    }
    this.step = step;
    this.stepChanged.emit(step);
    this.error = '';
    this.removeMap();
    setTimeout(() => this.heading?.nativeElement.focus({ preventScroll: this.workspaceMode }));
  }
  get expertAvailable(): boolean {
    return this.route === 'single' && !!this.target.readExpert && !!this.target.writeExpert;
  }
  toggleExpert(): void {
    if (
      !this.expertAvailable ||
      !this.executionAllowed ||
      this.state.busy ||
      this.state.attempted ||
      this.mappingBlockers.length
    )
      return;
    if (!this.expert) {
      this.expertBaseline = this.exportDraft();
      if (
        this.autofill.label('valueColumn', this.valueColumn) &&
        (this.timeColumn
          ? this.autofill.label('timeColumn', this.timeColumn)
          : this.autofill.label('timestamp', this.timestamp)) &&
        this.additionalTimeseries.every(
          (entry) =>
            this.autofill.source(
              timeseriesMappingAutofillField(entry.indicatorValueProperty),
              entry
            ) === 'analysis'
        )
      )
        this.mark('timeseriesMappings', this.expertBaseline.timeseriesMappings);
      this.expertSeriesAutomatic = !!this.autofill.label(
        'timeseriesMappings',
        this.expertBaseline.timeseriesMappings
      );
      this.target.writeExpert?.(this.expertBaseline);
    } else if (this.target.readExpert) {
      const draft = this.target.readExpert();
      if (
        this.expertSeriesAutomatic &&
        !this.autofill.label('timeseriesMappings', draft.timeseriesMappings)
      ) {
        for (const field of ['valueColumn', 'timeColumn', 'timestamp']) this.autofill.touch(field);
      }
      if (draft.converter?.name === this.expertBaseline?.converter?.name)
        draft.converterParameterValues = {
          ...this.expertBaseline?.converterParameterValues,
          ...draft.converterParameterValues,
        };
      if (this.isIndicator)
        draft.attributeMappings = this.expertBaseline?.attributeMappings ?? draft.attributeMappings;
      this.importDraft(draft);
    }
    this.invalidate();
    this.expert = !this.expert;
    this.expertChanged.emit(this.expert);
    this.message =
      'Der Entwurf bleibt erhalten. Nach einem Moduswechsel ist eine neue Prüfung erforderlich.';
  }
  private exportDraft(): AssistantDraft {
    let timeseriesMappings: TimeseriesMapping[] = [...this.additionalTimeseries];
    if (this.valueColumn)
      timeseriesMappings = [
        {
          indicatorValueProperty: this.valueColumn,
          ...(this.timeColumn
            ? { timestampProperty: this.timeColumn }
            : { timestamp: this.timestamp }),
        },
        ...timeseriesMappings,
      ];
    return {
      converter: this.converter ?? null,
      schema: this.schema,
      mimeType:
        !this.analysisStale && this.state.analysis ? this.state.analysis.mimeType : this.format,
      encoding: this.encoding,
      converterParameterValues: {
        ...this.converterParameters,
        CRS: this.crs,
        Arbeitsblatt: this.sheet,
        Trennzeichen: this.separator,
      },
      datasourceType:
        this.sourceType ?? this.sourceTypes.find((item) => item.type === 'FILE') ?? null,
      datasourceTypeFormValues: { ...this.sourceParameters },
      selectedFile: this.file ?? null,
      idProperty: this.keyColumn,
      nameProperty: this.nameColumn,
      validStartDate: this.validStartColumn,
      validEndDate: this.validEndColumn,
      keepAttributes: this.keepAttributes,
      keepMissingValues: this.keepMissing,
      attributeMappings: this.attributeMappings,
      timeseriesMappings,
    };
  }
  private importDraft(draft: AssistantDraft): void {
    const sourceParameters = assistantSourceParameters(
      draft.datasourceType?.type,
      draft.datasourceTypeFormValues
    );
    const encoding = draft.encoding ?? this.encoding;
    const sheet = draft.converterParameterValues['Arbeitsblatt'] ?? '';
    const separator = draft.converterParameterValues['Trennzeichen'] ?? '';
    const sourceChanged =
      this.file !== (draft.selectedFile ?? undefined) ||
      this.format !== draft.mimeType ||
      (this.sourceType?.type ?? 'FILE') !== (draft.datasourceType?.type ?? 'FILE') ||
      encoding !== this.encoding ||
      ((draft.datasourceType?.type ?? 'FILE') !== 'FILE' &&
        JSON.stringify(this.sourceParameters) !== JSON.stringify(sourceParameters)) ||
      sheet !== this.sheet ||
      separator !== this.separator;
    if (sourceChanged) {
      this.sourceChanged();
      this.step = 1;
      this.stepChanged.emit(1);
    }
    this.file = draft.selectedFile ?? undefined;
    this.format = draft.mimeType;
    this.sourceType = draft.datasourceType ?? undefined;
    this.sourceParameters = sourceParameters;
    this.converter = draft.converter ?? undefined;
    this.schema = draft.schema;
    this.encoding = encoding;
    this.converterParameters = { ...draft.converterParameterValues };
    this.automaticDateFormat = undefined;
    this.manualDateFormat = Object.hasOwn(this.converterParameters, 'Datumsformat');
    this.crs = draft.converterParameterValues['CRS'] ?? '';
    this.sheet = sheet;
    this.separator = separator;
    this.keyColumn = draft.idProperty;
    this.nameColumn = draft.nameProperty;
    this.validStartColumn = draft.validStartDate;
    this.validEndColumn = draft.validEndDate;
    this.keepAttributes = draft.keepAttributes;
    this.keepMissing = draft.keepMissingValues;
    this.attributeMappings = draft.attributeMappings;
    if (draft.timeseriesMappings) {
      const [first, ...others] = draft.timeseriesMappings;
      this.valueColumn = first?.indicatorValueProperty ?? '';
      this.timeColumn = first?.timestampProperty ?? '';
      this.timestamp = first?.timestamp ?? '';
      this.additionalTimeseries = others;
    }
    this.crsConfirmed = false;
  }
  cancelAnalysis(): void {
    if (this.state.attempted) return;
    this.sourceChanged();
    this.step = 1;
    this.stepChanged.emit(1);
    this.message = 'Analyse abgebrochen. Ein Import wurde nicht ausgelöst.';
  }

  private encodingDefinition(): Pick<ConverterDefinition, 'encoding' | 'encodingMethod'> {
    return {
      encoding:
        this.encoding || this.converter?.defaultEncoding || this.converter?.encodings?.[0] || '',
      encodingMethod: this.encoding ? 'manual' : 'auto',
    };
  }
  private converterDefinition(forConversion = true): ConverterDefinition {
    if (!this.catalogReady) throw new Error('Der Importerkatalog ist nicht vollständig verfügbar.');
    if (!this.converter) throw new Error('Bitte wählen Sie einen fachlichen Konverter.');
    if (!this.converters.some((item) => item.name === this.converter?.name))
      throw new Error(
        'Der Konverter unterstützt diese Quelle nicht oder ist nicht mehr verfügbar.'
      );
    const mimeType = forConversion ? (this.state.analysis?.mimeType ?? this.format) : this.format;
    if (!this.converter.mimeTypes.includes(mimeType))
      throw new Error('Der gewählte Konverter unterstützt das analysierte Dateiformat nicht.');
    const parameters = { ...this.converterParameters };
    parameters['Arbeitsblatt'] = this.sheet;
    parameters['Trennzeichen'] = this.separator;
    parameters['CRS'] = this.crs;
    for (const item of this.converter.parameters ?? []) {
      if (
        item.mandatory &&
        !parameters[item.name]?.trim() &&
        (forConversion || !['CRS', 'Arbeitsblatt', 'Trennzeichen'].includes(item.name))
      )
        throw new Error(`Bitte ergänzen Sie den Konverterparameter ${item.name}.`);
    }
    if (this.converter.schemas?.length && !this.converter.schemas.includes(this.schema))
      throw new Error('Bitte wählen Sie ein Konverterschema aus dem Katalog.');
    return {
      name: this.converter.name,
      mimeType,
      ...this.encodingDefinition(),
      schema: this.schema || undefined,
      parameters: Object.entries(parameters)
        .filter(([, value]) => value !== '')
        .map(([name, value]) => ({ name, value })),
    };
  }
  private previewRequest(): PreviewRequest {
    if (this.mappingBlockers.length)
      throw new Error(
        `Nicht unterstützte Mappingfelder: ${this.mappingBlockers.join(', ')}. Die Originaldatei bleibt beim erneuten Speichern erhalten.`
      );
    const target = this.target.analysisTarget?.();
    if (!target) throw new Error('Die Zielbindung des Verwaltungsdialogs fehlt.');
    if (!this.keyColumn || !this.columns.includes(this.keyColumn))
      throw new Error('Bitte ordnen Sie den Gebietsschlüssel einer Quellspalte zu.');
    const converter = this.converterDefinition();
    const checks: NonNullable<PreviewRequest['checks']> = {};
    if (this.expectedGeometryCount !== undefined && this.expectedGeometryCount !== null) {
      if (!Number.isInteger(this.expectedGeometryCount) || this.expectedGeometryCount < 0)
        throw new Error('Die erwartete Geometrieanzahl muss eine ganze Zahl ab null sein.');
      checks.expectedGeometryCount = this.expectedGeometryCount;
    }
    if (
      this.attributeMappings.some(
        (mapping) =>
          !this.columns.includes(mapping.sourceName) ||
          !mapping.destinationName.trim() ||
          !mapping.dataType
      ) ||
      new Set(this.attributeMappings.map((mapping) => mapping.destinationName.trim())).size !==
        this.attributeMappings.length
    )
      throw new Error(
        'Bitte prüfen Sie Quellattribut, Zielname und Datentyp. Zielnamen müssen eindeutig sein.'
      );
    if (this.isIndicator) {
      if (!this.valueColumn || !this.columns.includes(this.valueColumn))
        throw new Error('Bitte wählen Sie die Wertespalte.');
      if (!this.timeColumn && !this.timestamp)
        throw new Error(
          'Bitte wählen Sie eine Zeitspalte oder geben Sie einen festen ISO-Zeitpunkt an.'
        );
      if (this.timeColumn && this.timestamp)
        throw new Error('Bitte verwenden Sie entweder Zeitspalte oder festen Zeitpunkt.');
      if (this.timestamp && !Number.isFinite(Date.parse(this.timestamp)))
        throw new Error('Bitte geben Sie einen gültigen ISO-Zeitpunkt an.');
      for (const mapping of this.additionalTimeseries) {
        if (
          !this.columns.includes(mapping.indicatorValueProperty) ||
          (mapping.timestampProperty && !this.columns.includes(mapping.timestampProperty)) ||
          (!mapping.timestamp && !mapping.timestampProperty) ||
          (mapping.timestamp && mapping.timestampProperty) ||
          (mapping.timestamp && !Number.isFinite(Date.parse(mapping.timestamp)))
        )
          throw new Error(
            'Bitte prüfen Sie die zusätzlichen Zeitreihenzuordnungen anhand der tatsächlichen Quellspalten und ISO-Zeitpunkte.'
          );
      }
      const indicatorPropertyMapping: IndicatorPropertyMapping = {
        spatialReferenceKeyProperty: this.keyColumn,
        timeseriesMappings: [
          {
            indicatorValueProperty: this.valueColumn,
            ...(this.timeColumn
              ? { timestampProperty: this.timeColumn }
              : { timestamp: this.timestamp }),
          },
          ...this.additionalTimeseries,
        ],
        keepMissingOrNullValueIndicator: this.keepMissing,
      };
      return {
        target,
        converter,
        indicatorPropertyMapping,
        ...(this.route === 'aggregation' ? { aggregations: this.aggregationDefinitions() } : {}),
        limit: 100,
        checks,
      };
    }
    if (!this.nameColumn || !this.columns.includes(this.nameColumn))
      throw new Error('Bitte wählen Sie die Namensspalte.');
    if (this.requiresCrsConfirmation && (!this.crs || !this.crsConfirmed))
      throw new Error('Bitte prüfen und bestätigen Sie das Koordinatenreferenzsystem.');
    return {
      target,
      converter,
      spatialPropertyMapping: {
        identifierProperty: this.keyColumn,
        nameProperty: this.nameColumn,
        validStartDateProperty: this.validStartColumn || undefined,
        validEndDateProperty: this.validEndColumn || undefined,
        keepAttributes: this.keepAttributes,
        keepMissingOrNullValueAttributes: this.keepMissing,
        attributes: this.attributeMappings.map((mapping) => ({
          name: mapping.sourceName,
          mappingName: mapping.destinationName,
          type: mapping.dataType.apiName,
        })),
      },
      limit: 100,
      checks,
    };
  }
  private get preparedFileName(): string | undefined {
    const source = this.state.preview?.source?.dataSource;
    if (source?.type === 'FILE')
      return source.parameters.find((parameter) => parameter.name === 'NAME')?.value?.trim();
    return undefined;
  }

  private definitions(): AssistantDefinitions {
    const preview = this.previewRequest();
    if (!this.state.preview?.source?.dataSource)
      throw new Error('Eine erfolgreiche aktuelle Vorschauquelle ist erforderlich.');
    return {
      converter: preview.converter,
      dataSource: this.state.preview.source.dataSource,
      propertyMapping: (preview.indicatorPropertyMapping ?? preview.spatialPropertyMapping)!,
      ...(preview.aggregations ? { aggregations: preview.aggregations } : {}),
    };
  }
  configuration(): string {
    return JSON.stringify({
      route: this.route,
      analysisId: this.state.analysis?.analysisId,
      request: this.previewRequest(),
      target: this.target.snapshot(),
    });
  }

  preview(): void {
    if (this.state.busy || this.state.attempted) return;
    this.error = '';
    try {
      if (!this.state.analysis || this.analysisStale || this.state.expired)
        throw new Error('Die Quelle muss erneut analysiert werden.');
      const request = this.previewRequest();
      if (this.state.analysisReleased) {
        void this.analyse(true);
        return;
      }
      this.invalidate();
      const revision = this.state.revision;
      const configuration = this.configuration();
      this.state.busy = true;
      const id = this.state.analysis.analysisId;
      this.activeRequest = this.api.preview(id, request).subscribe({
        next: (result) => {
          if (!this.state.isCurrent(revision)) return;
          this.state.preview = result;
          this.previewConfiguration = configuration;
          if (
            this.route === 'batch' &&
            this.preparedFileName &&
            !this.findings.some((item) => item.severity === 'ERROR')
          ) {
            this.state.analysisReleased = true;
            this.removeAnalysis(id);
            void this.cleanup.then(() => {
              if (!this.state.isCurrent(revision) || this.destroyed) return;
              this.state.busy = false;
              this.cdr.markForCheck();
            });
          } else this.state.busy = false;
          this.step = 3;
          this.stepChanged.emit(3);
          this.cdr.markForCheck();
          setTimeout(() =>
            this.heading?.nativeElement.focus({ preventScroll: this.workspaceMode })
          );
        },
        error: (error) => {
          if (this.state.isCurrent(revision) && !this.destroyed) this.handleError(error);
        },
      });
    } catch (error) {
      this.error = (error as Error).message;
    }
  }
  async dryRun(): Promise<void> {
    if (!this.executionAllowed || this.state.busy || this.state.attempted) return;
    this.error = '';
    const revision = this.state.revision;
    try {
      if (
        !this.state.preview ||
        !!this.aggregationPreviewProblem ||
        this.state.expired ||
        this.findings.some((item) => item.severity === 'ERROR')
      )
        throw new Error(
          'Bitte beheben Sie die Sperrbefunde und erzeugen Sie eine aktuelle Vorschau.'
        );
      const errors = this.target.validate();
      if (errors.length) throw new Error(errors.join(' '));
      const configuration = this.configuration();
      const definitions = this.definitions();
      this.state.busy = true;
      this.state.confirmed = false;
      const result = this.aggregationResponse(
        await this.target.execute(definitions, true),
        definitions.aggregations
      );
      if (!this.state.isCurrent(revision) || this.destroyed) return;
      this.state.busy = false;
      this.state.recordDryRun(configuration, result);
      this.message = result.errors?.length
        ? 'Der Probelauf enthält Fehler. Ein Import ist gesperrt.'
        : 'Der Probelauf ist abgeschlossen. Ein Import erfordert Ihre ausdrückliche Bestätigung.';
    } catch (error) {
      if (this.state.isCurrent(revision) && !this.destroyed) this.handleError(error);
    }
    if (!this.destroyed) this.cdr.markForCheck();
  }
  async import(): Promise<void> {
    if (!this.executionAllowed || this.state.attempted || this.state.busy) return;
    this.error = '';
    try {
      const errors = this.target.validate();
      if (errors.length) {
        this.invalidate();
        throw new Error(errors.join(' '));
      }
      const definitions = this.definitions();
      if (this.aggregationPreviewProblem) throw new Error(this.aggregationPreviewProblem);
      if (!this.state.beginImport(this.configuration()))
        throw new Error('Bitte prüfen und bestätigen Sie die aktuelle Konfiguration erneut.');
      this.finalImportAnalysisId = this.state.analysis!.analysisId;
      const result = await this.target.execute(definitions, false);
      this.state.finishImport(this.aggregationResponse(result, definitions.aggregations));
      this.releaseFinalAnalysis();
      if (!this.destroyed) this.completed.emit(result);
    } catch (error) {
      if (!this.state.attempted) {
        this.handleError(error);
      } else if (
        this.target.resourceType !== 'indicator' &&
        error instanceof HttpErrorResponse &&
        error.status === 503 &&
        error.error?.code === 503 &&
        typeof error.error.message === 'string' &&
        // The Importer retains the fixed Data Management prefix in its existing error body.
        error.error.message.startsWith('Data commit completed; OGC publication failed. ')
      ) {
        this.state.finishPublicationFailure();
        this.releaseFinalAnalysis();
      } else {
        this.state.failImport();
        this.error =
          'Der Importausgang ist unbekannt. Bitte prüfen Sie den Zielbestand mit Ihrer Administration, bevor Sie einen weiteren Import beginnen.';
      }
    }
    if (!this.destroyed) this.cdr.markForCheck();
  }

  private releaseFinalAnalysis(): void {
    const id = this.finalImportAnalysisId;
    this.finalImportAnalysisId = undefined;
    if (this.finalCleanupRequested) this.removeAnalysis(id);
  }

  private handleError(error: any, webSource = false): void {
    this.invalidate();
    const status = error?.status;
    if (status === 429) {
      this.error =
        error?.error?.code === 'RELEASE_QUOTA_EXCEEDED'
          ? 'Bereitgestellte Analysedateien belegen die Ablage vollständig. Der Platz wird nach Ablauf ihrer Gültigkeit wieder frei. Bitte versuchen Sie es später erneut oder wenden Sie sich an Ihre Administration.'
          : 'Das Limit für gleichzeitige Analysen ist erreicht. Schließen Sie eine offene Analyse oder warten Sie auf ihren Ablauf und versuchen Sie es erneut.';
      return;
    }
    let sourceError =
      'Die Quelle oder ihre Parameter konnten nicht verarbeitet werden. Prüfen Sie Dateiformat, Zeichensatz, KRS und Dienstparameter. Dienstquellen müssen vom Betreiber zugelassen sein und eine fachlich lesbare Antwort liefern.';
    if (webSource) {
      sourceError =
        error?.error?.code === 'WEB_SOURCE_FETCH_FAILED'
          ? 'Der Webdienst konnte nicht abgerufen werden. Prüfen Sie Adresse, Erreichbarkeit und Freigabe durch den Betreiber.'
          : 'Die Antwort des Webdienstes konnte nicht verarbeitet werden. Prüfen Sie Ebene, Format und Dienstparameter.';
    }
    this.error =
      status === 401
        ? 'Ihre Sitzung ist abgelaufen. Bitte melden Sie sich erneut an und analysieren Sie die Quelle neu.'
        : status === 403
          ? 'Für diese Aktion fehlen Berechtigungen. Bitte wenden Sie sich an Ihre zuständige Administration.'
          : status === 410 || status === 404
            ? 'Die Analysesitzung ist nicht mehr verfügbar. Bitte analysieren Sie die Quelle erneut.'
            : status === 413
              ? 'Die Quelle überschreitet eine Analysegrenze. Bitte verwenden Sie einen kleineren, fachlich zusammenhängenden Ausschnitt.'
              : status === 400 || status === 422
                ? sourceError
                : status
                  ? 'Die Anfrage ist fehlgeschlagen. Bitte prüfen Sie die Quelle und versuchen Sie die Analyse oder Vorschau erneut.'
                  : error instanceof Error
                    ? error.message
                    : 'Die Anfrage konnte nicht abgeschlossen werden. Bitte prüfen Sie die Quelle und Verbindung.';
    if (status === 401 || status === 403 || status === 410 || status === 404) {
      this.removeAnalysis();
      this.state.analysis = undefined;
      this.state.analysisReleased = false;
      this.step = 1;
      this.stepChanged.emit(1);
    }
    this.cdr.markForCheck();
  }
  severityLabel(severity: string): string {
    return (
      (
        {
          ERROR: 'Sperre',
          WARNING: 'Warnung',
          NOTE: 'Hinweis',
          DECISION: 'Entscheidung',
        } as Record<string, string>
      )[severity] ?? severity
    );
  }
  categoryStatus(category: string): string {
    const findings = this.findings.filter((item) => item.category === category);
    if (!findings.length) return 'Nicht geprüft';
    if (findings.some((item) => item.severity === 'ERROR')) return 'Sperrbefund';
    if (findings.some((item) => item.severity === 'WARNING' || item.severity === 'DECISION'))
      return 'Prüfen';
    if (findings.some((item) => item.code.includes('NOT_CHECKABLE'))) return 'Nicht prüfbar';
    const passed = findings.filter((item) => item.code === 'CHECKED_OK');
    if (passed.some((item) => item.scope === 'FULL')) return 'In Ordnung';
    if (passed.some((item) => item.scope === 'SAMPLE')) return 'Stichprobe in Ordnung';
    return 'Siehe Prüfhinweis';
  }
  findingStatus(finding: AnalysisFinding): string {
    if (finding.code === 'NOT_CHECKABLE') return 'Nicht prüfbar';
    if (finding.code === 'CHECKED_OK' && finding.scope === 'FULL') return 'In Ordnung';
    if (finding.code === 'CHECKED_OK' && finding.scope === 'SAMPLE') {
      return 'Stichprobe in Ordnung';
    }
    return this.severityLabel(finding.severity);
  }
  position(position?: SourcePosition): string {
    return position
      ? `${position.structure}, Zeile ${position.row}${position.featureId ? ', ' + position.featureId : ''}`
      : 'Gesamte Quelle';
  }
  display(value: unknown): string {
    if (value === null || value === undefined) return 'Kein Wert';
    if (typeof value === 'number')
      return value.toLocaleString('de-DE', { maximumFractionDigits: 12 });
    return typeof value === 'object' ? JSON.stringify(value) : String(value);
  }
  aggregateSeries(value: unknown): { timestamp: unknown; value: unknown }[] {
    if (!Array.isArray(value)) return [];
    return value
      .filter((item) => item !== null && typeof item === 'object')
      .map((item) => ({ timestamp: item.timestamp, value: item.value }));
  }
  isNumber(value: unknown): boolean {
    return typeof value === 'number';
  }
  report(): void {
    this.downloads.downloadJson('KomMonitor-Import-Pruefbericht.json', {
      source: this.state.analysis?.source.filename ?? 'Dienstquelle',
      target: this.target.label,
      expiresAt: this.state.analysisReleased ? undefined : this.state.analysis?.expiresAt,
      structures: this.state.analysis?.structures,
      findings: this.findings,
      checkedRows: this.state.preview?.checkedRows,
      truncated: this.state.preview?.truncated,
      previewRows: this.state.preview?.rows,
      aggregationDefinitions: this.route === 'aggregation' ? this.aggregationRows : undefined,
      aggregationPreviews: this.state.preview?.aggregations,
      dryRun: this.state.dryRun,
      outcome: this.state.outcome,
      result: this.state.result,
      batchResult: this.batchResult,
      sourceColumns: this.selectedStructure?.columns,
      analysisSamples: this.state.analysis?.sampleRows,
      sourceAttributeMappings: this.attributeMappings,
      indicatorAttributePurpose: this.isIndicator
        ? 'Reine Quellinformation, keine Speicherung je Gebiet oder Zeitpunkt.'
        : undefined,
      configurationFingerprint: this.state.preview?.configurationFingerprint,
    });
  }
  saveMapping(): void {
    try {
      if (this.mappingBlockers.length && this.importedMapping) {
        this.downloads.downloadJson(
          'KomMonitor-Mapping.json',
          portableMapping(this.importedMapping)
        );
        return;
      }
      const draft = this.exportDraft();
      const propertyMapping = this.isIndicator
        ? {
            spatialReferenceKeyProperty: draft.idProperty,
            timeseriesMappings: draft.timeseriesMappings,
            keepMissingOrNullValueIndicator: draft.keepMissingValues,
          }
        : {
            identifierProperty: draft.idProperty,
            nameProperty: draft.nameProperty,
            validStartDateProperty: draft.validStartDate,
            validEndDateProperty: draft.validEndDate,
            keepAttributes: draft.keepAttributes,
            keepMissingOrNullValueAttributes: draft.keepMissingValues,
            attributes: draft.attributeMappings.map((value) => ({
              name: value.sourceName,
              mappingName: value.destinationName,
              type: value.dataType.apiName,
            })),
          };
      const mapping =
        this.mappingBlockers.length && this.importedMapping
          ? this.importedMapping
          : {
              converter: this.converterDefinition(false),
              dataSource: {
                type: this.sourceType?.type ?? 'FILE',
                parameters: Object.entries(this.sourceParameters).map(([name, value]) => ({
                  name,
                  value,
                })),
              },
              propertyMapping,
              sourceAttributeMappings: this.isIndicator ? draft.attributeMappings : undefined,
            };
      this.downloads.downloadJson('KomMonitor-Mapping.json', portableMapping(mapping));
    } catch (error) {
      this.error = (error as Error).message;
    }
  }
  async loadMapping(event: Event): Promise<void> {
    if (this.state.busy || this.state.attempted) return;
    const file = (event.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      const mapping = portableMapping(await this.downloads.readJsonFile(file));
      const converter =
        this.converters.find((item) => item.name === mapping.converter.name) ??
        this.importer.availableConverters.find((item) => item.name === mapping.converter.name);
      const source = this.sourceTypes.find((item) => item.type === mapping.dataSource.type);
      this.sourceChanged();
      this.file = undefined;
      this.converter = converter;
      this.sourceType = source;
      this.format = mapping.converter.mimeType;
      this.schema = mapping.converter.schema ?? '';
      this.encoding = mapping.converter.encoding ?? '';
      this.converterParameters = Object.fromEntries(
        (mapping.converter.parameters ?? []).map((item) => [item.name, String(item.value)])
      );
      this.automaticDateFormat = undefined;
      this.manualDateFormat = Object.hasOwn(this.converterParameters, 'Datumsformat');
      this.crs = this.converterParameters['CRS'] ?? '';
      this.separator = this.converterParameters['Trennzeichen'] ?? '';
      this.sheet = this.converterParameters['Arbeitsblatt'] ?? '';
      this.sourceParameters = Object.fromEntries(
        (mapping.dataSource.parameters ?? []).map((item) => [item.name, String(item.value)])
      );
      const property = mapping.propertyMapping;
      this.keyColumn = String(
        property['spatialReferenceKeyProperty'] ?? property['identifierProperty'] ?? ''
      );
      this.nameColumn = String(property['nameProperty'] ?? '');
      this.validStartColumn = String(property['validStartDateProperty'] ?? '');
      this.validEndColumn = String(property['validEndDateProperty'] ?? '');
      this.keepMissing = (property['keepMissingOrNullValueIndicator'] ??
        property['keepMissingOrNullValueAttributes'] ??
        true) as boolean;
      this.keepAttributes = (property['keepAttributes'] ?? true) as boolean;
      const [first, ...others] = (property['timeseriesMappings'] ?? []) as TimeseriesMapping[];
      this.valueColumn = first?.indicatorValueProperty ?? '';
      this.timeColumn = first?.timestampProperty ?? '';
      this.timestamp = first?.timestamp ?? '';
      this.additionalTimeseries = others;
      this.attributeMappings =
        mapping.sourceAttributeMappings ??
        (
          (property['attributes'] ?? []) as Array<{
            name: string;
            mappingName: string;
            type: string;
          }>
        ).map((item) => ({
          sourceName: item.name,
          destinationName: item.mappingName,
          dataType: this.importer
            .getAttributeMappingTypes()
            .find((type) => type.apiName === item.type)!,
        }));
      this.importedMapping = mapping;
      this.mappingBlockers = unsupportedMappingFields(mapping);
      if (!this.isIndicator && this.attributeMappings.some((item) => !item.dataType))
        this.mappingBlockers.push('Unbekannter Attributtyp');
      const unknownParameters = (mapping.converter.parameters ?? []).filter(
        (parameter) =>
          !converter?.parameters?.some((item) => item.name === parameter.name) &&
          !['CRS', 'Arbeitsblatt', 'Trennzeichen'].includes(parameter.name)
      );
      this.mappingBlockers.push(
        ...unknownParameters.map((item) => `converter.parameters.${item.name}`)
      );
      const unknownSourceParameters = (mapping.dataSource.parameters ?? []).filter(
        (parameter) => !source?.parameters?.some((item) => item.name === parameter.name)
      );
      this.mappingBlockers.push(
        ...unknownSourceParameters.map((item) => `dataSource.parameters.${item.name}`)
      );
      if (!converter || !source || !converter.mimeTypes.includes(this.format))
        this.mappingBlockers.push('Katalogprofil nicht verfügbar');
      this.message =
        'Mapping geladen. Dateiquellen benötigen eine neue Dateizuweisung. Analyse, Zielprüfung und Bestätigung sind erneut erforderlich.';
      this.step = 1;
      this.stepChanged.emit(1);
    } catch (error) {
      this.error = (error as Error).message;
    }
    this.cdr.markForCheck();
  }
  showMap(element: HTMLElement): void {
    this.removeMap();
    const preview = this.state.preview;
    if (!preview?.featureCollection?.features.length || preview.outputCrs !== 'EPSG:4326') return;
    const baseLayers: BaseLayerConfig[] | undefined = this.envConfig.baseLayers;
    const base = Array.isArray(baseLayers)
      ? baseLayers.find((config) => config?.url && isSupportedBaseLayer(config))
      : undefined;
    this.map = L.map(element, { attributionControl: !!base, zoomControl: true });
    if (base) createBaseLayer(base)?.addTo(this.map);
    const layer = L.geoJSON(preview.featureCollection, {
      style: { color: '#176d8d', weight: 2, fillOpacity: 0.18 },
      pointToLayer: (_feature, latlng) => L.circleMarker(latlng, { radius: 5, color: '#176d8d' }),
      onEachFeature: (feature, item) =>
        this.identifyPreviewFeature(element.ownerDocument, feature, item),
    }).addTo(this.map);
    if (layer.getBounds().isValid())
      this.map.fitBounds(layer.getBounds(), { padding: [16, 16], maxZoom: 15 });
    setTimeout(() => this.map?.invalidateSize());
  }
  private identifyPreviewFeature(document: Document, feature: Feature, layer: L.Layer): void {
    const propertyName = feature.properties?.['name'];
    const name = typeof propertyName === 'string' && propertyName.trim() ? propertyName : undefined;
    const id = feature.id === undefined ? undefined : String(feature.id);
    const label = name ?? id;
    if (!label) return;

    const distinctId = name && id && id !== name ? id : undefined;
    const bind = (item: L.Layer): void => {
      if (item instanceof L.LayerGroup) {
        item.eachLayer(bind);
        return;
      }

      const tooltip = document.createElement('span');
      tooltip.textContent = label;
      const popup = document.createElement('div');
      popup.textContent = label;
      if (distinctId) {
        const identifier = document.createElement('div');
        identifier.textContent = `ID ${distinctId}`;
        popup.append(identifier);
      }
      item.bindTooltip(tooltip).bindPopup(popup);
      item.on('popupopen', () => item.closeTooltip());

      if (!(item instanceof L.Path)) return;
      item.on('add', () => {
        const path = item.getElement();
        if (!path) return;
        path.setAttribute('tabindex', '0');
        path.setAttribute('role', 'button');
        path.setAttribute('aria-label', distinctId ? `${label}, ID ${distinctId}` : label);
        path.addEventListener('keydown', (event) => {
          if (!(event instanceof KeyboardEvent) || (event.key !== 'Enter' && event.key !== ' '))
            return;
          event.preventDefault();
          event.stopPropagation();
          item.openPopup();
        });
      });
    };
    bind(layer);
  }

  private removeMap(): void {
    this.map?.remove();
    this.map = undefined;
  }
  private removeAnalysis(
    id = this.state.analysisReleased ? undefined : this.state.analysis?.analysisId
  ): void {
    // Local destruction cannot cancel a final POST. A transport failure does not prove server completion.
    if (id && id === this.finalImportAnalysisId) {
      this.finalCleanupRequested = true;
      return;
    }
    if (id)
      this.cleanup = firstValueFrom(this.api.remove(id)).catch(() => {
        if (!this.destroyed) {
          this.message =
            'Die temporäre Analyse konnte nicht gelöscht werden und wird spätestens beim serverseitigen Ablauf ungültig.';
          this.cdr.markForCheck();
        }
      });
  }
}
