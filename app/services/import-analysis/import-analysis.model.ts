import type {
  ConverterDefinition,
  DatasourceTypeDefinition,
  ImporterResponse,
  PropertyMappingDefinition,
  TimeseriesMapping,
  ImporterObjectsConfig,
} from '../resource-import-service/resource-import.model';
import type { FeatureCollection, Geometry } from 'geojson';
import type { IndicatorPUTInputType } from 'models/data-management-api';

export interface SourcePosition {
  structure: string;
  row: number;
  featureId?: string;
}
export interface AnalysisFinding {
  severity: 'ERROR' | 'WARNING' | 'NOTE' | 'DECISION';
  category: string;
  code: string;
  message: string;
  sourcePosition?: SourcePosition;
  method?: string;
  scope?: string;
  count?: number;
  reference?: string;
  examples?: SourcePosition[];
  thresholdNote?: string;
}
export interface AnalysisTarget {
  resourceType: 'SPATIAL_UNIT' | 'GEORESOURCE' | 'INDICATOR';
  resourceId: string | null;
  spatialUnitId: string | null;
}
export interface AnalysisSource {
  dataSource: DatasourceTypeDefinition | null;
  filename?: string;
}
export interface AnalysisRequest {
  dataSource?: DatasourceTypeDefinition;
  converter: ConverterDefinition;
  sheet?: string;
  separator?: string;
  encoding?: string;
  crs?: string;
}
export interface AnalysisResponse {
  analysisId: string;
  expiresAt: string;
  source: AnalysisSource;
  mimeType: string;
  encoding: string;
  separator?: string;
  selectedStructure: string;
  structures: Array<{
    name: string;
    columns: Array<{
      name: string;
      type: string;
      examples: unknown[];
      nullable: boolean;
      dateFormat?: string;
    }>;
    rowCount: number;
  }>;
  sampleRows: Array<{
    sourcePosition: SourcePosition;
    values: Record<string, unknown>;
    geometry?: Geometry;
  }>;
  suggestions: Array<{
    role: 'KEY' | 'TIME' | 'VALUE' | 'NAME';
    column: string;
    reason: string;
    confidence: string;
  }>;
  findings: AnalysisFinding[];
  timeseriesSuggestions?: TimeseriesMapping[];
  crs?: string;
  crsReason: string;
  extent?: number[];
  geometryTypes: string[];
  truncated: boolean;
}
export interface IndicatorPropertyMapping {
  spatialReferenceKeyProperty: string;
  timeseriesMappings: TimeseriesMapping[];
  keepMissingOrNullValueIndicator: boolean;
}
export interface PreviewRequest {
  target?: AnalysisTarget;
  aggregations?: IndicatorAggregationDefinition[];
  converter: ConverterDefinition;
  indicatorPropertyMapping?: IndicatorPropertyMapping;
  spatialPropertyMapping?: PropertyMappingDefinition;
  limit?: number;
  checks?: {
    referenceKeys?: string[];
    expectedGeometryCount?: number;
    timeIntervalMonths?: number;
    outlierIqrFactor?: number;
  };
}
export interface PreviewResponse {
  source?: AnalysisSource | null;
  analysisId: string;
  configurationFingerprint: string;
  rows: Array<{
    sourcePosition?: SourcePosition;
    sourcePositions?: SourcePosition[];
    converted: Record<string, unknown>;
  }>;
  featureCollection: FeatureCollection;
  outputCrs: string;
  findings: AnalysisFinding[];
  truncated: boolean;
  checkedRows: number;
  aggregations?: AggregationPreview[];
}
export interface IndicatorAggregationDefinition {
  indicatorPutBody: IndicatorPUTInputType;
  spatialReferenceKeyProperty: string;
  aggregateFunction: 'COUNT' | 'MEAN' | 'MAX' | 'MIN' | 'SUM' | 'MEDIAN';
}
export interface AggregationPreview {
  target: AnalysisTarget;
  aggregateFunction: IndicatorAggregationDefinition['aggregateFunction'];
  spatialReferenceKeyProperty: string;
  rows: PreviewResponse['rows'];
  findings: AnalysisFinding[];
  checkedRows: number;
  totalRows: number;
  truncated: boolean;
}
export interface AssistantDefinitions {
  converter: ConverterDefinition;
  dataSource: DatasourceTypeDefinition;
  propertyMapping: PropertyMappingDefinition | IndicatorPropertyMapping;
  aggregations?: IndicatorAggregationDefinition[];
}
export interface AssistantBatchTarget {
  resourceId: string;
  putBody: unknown;
  targetState?: unknown;
}
/** Existing modal owns metadata, permissions and completion; assistant owns source/mapping. */
export interface AssistantTarget {
  resourceType: 'spatialUnit' | 'georesource' | 'indicator';
  operation?: 'create' | 'update';
  label: string;
  snapshot: () => unknown;
  /** Optional parent-owned, human-readable metadata for the final review. */
  reviewDetails?: () => { label: string; value: string }[];
  analysisTarget?: () => AnalysisTarget;
  prepareBatchTarget?: () => AssistantBatchTarget;
  refreshBatchTarget?: () => Promise<AssistantBatchTarget>;
  validate: () => string[];
  execute: (definitions: AssistantDefinitions, dryRun: boolean) => Promise<ImporterResponse>;
  autofill?: import('components/ngComponents/admin/adminShared/importAssistant/import-autofill').ImportAutofill;
  readExpert?: () => AssistantDraft;
  writeExpert?: (draft: AssistantDraft) => void;
}
export type AssistantDraft = Omit<ImporterObjectsConfig, 'fileInputElement'> & {
  timeseriesMappings?: TimeseriesMapping[];
};
