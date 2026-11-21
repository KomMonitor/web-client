import { HttpClient, HttpHeaders } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, from, switchMap, tap } from 'rxjs';
import { PrivateResultAccessService } from 'services/private-result-access-service/private-result-access.service';
import { EnvConfigService } from 'services/env-config-service/env-config.service';

export type TargetTimeMode = 'START_END' | 'SINGLE' | 'ALL';
export type DownloadFormat = 'GEOPACKAGE' | 'GEOJSON' | 'EXCEL' | 'CSV';

export interface TargetTime {
  mode: TargetTimeMode;
  include_dates?: string[];
  start_date?: string;
  end_date?: string;
}

export interface IndicatorExportInput {
  indicator_id: string;
  spatial_unit_ids: string[];
  target_time: TargetTime;
  download_format: DownloadFormat[];
}

export interface GeoressourceExportInput {
  georessource_id: string;
  target_time: TargetTime;
  download_format: DownloadFormat[];
}

export interface SingleExportParams {
  crs: string;
  indicators?: IndicatorExportInput[];
  georessources?: GeoressourceExportInput[];
}

export interface SpatialUnitIndicatorInput {
  indicator_id: string;
  target_time: TargetTime;
}

export interface SpatialUnitExportParams {
  crs: string;
  spatial_unit_id: string;
  download_format: DownloadFormat[];
  indicators: SpatialUnitIndicatorInput[];
}

export interface MultipleExportIndicatorInput {
  indicator_id: string;
  spatial_unit_ids: string[];
  target_time: TargetTime;
}

export interface MultipleExportParams {
  crs: string;
  indicators: MultipleExportIndicatorInput[];
}

export interface ExportFileLink {
  href: string;
  rel: string;
  type: string;
  title: string;
}

export interface ExportResponse {
  status: string;
  file: ExportFileLink;
  userId: string;
}

@Injectable({
  providedIn: 'root',
})
export class ExportingService {
  private privateAccess = inject(PrivateResultAccessService);
  private http = inject(HttpClient);
  private envConfigService = inject(EnvConfigService);

  private readonly SINGLE_EXPORT_PATH = 'processes/SingleExport/execution';
  private readonly SPATIAL_UNIT_EXPORT_PATH = 'processes/SpatialUnitExport/execution';
  private readonly MULTIPLE_EXPORT_PATH = 'processes/MultipleExport/execution';

  private get url(): string {
    return this.envConfigService.targetUrlToProcessesApi;
  }

  private guarded<T>(
    indicators: { indicator_id: string; spatial_unit_ids?: string[] }[],
    request: Observable<T>
  ): Observable<T> {
    const marked = indicators.filter((item) => this.privateAccess.isMarked(item.indicator_id));
    if (!marked.length) return request;
    return from(
      Promise.all(
        marked.flatMap((item) =>
          (item.spatial_unit_ids?.length ? item.spatial_unit_ids : [undefined]).map((id) =>
            this.privateAccess.ensureAvailable(
              item.indicator_id,
              id ? { spatialUnitId: id } : undefined
            )
          )
        )
      )
    ).pipe(switchMap((checks) => request.pipe(tap(() => checks.forEach((check) => check())))));
  }

  /** PA may return an already prepared file. Recheck DM immediately before fetching its bytes. */
  downloadResult(
    url: string,
    indicators: { indicator_id: string; spatial_unit_ids?: string[] }[]
  ): Observable<Blob> {
    return this.guarded(indicators, this.http.get(url, { responseType: 'blob' }));
  }

  executeSingleExport(params: SingleExportParams): Observable<ExportResponse> {
    const url = `${this.url}${this.SINGLE_EXPORT_PATH}`;
    const body = {
      inputs: {
        single_export: {
          value: params,
        },
      },
    };
    const headers = new HttpHeaders({ 'Content-Type': 'application/json' });
    return this.guarded(
      params.indicators ?? [],
      this.http.post<ExportResponse>(url, body, { headers })
    );
  }

  executeSpatialUnitExport(params: SpatialUnitExportParams): Observable<ExportResponse> {
    const url = `${this.url}${this.SPATIAL_UNIT_EXPORT_PATH}`;
    const body = {
      inputs: {
        spatial_unit: {
          value: params,
        },
      },
    };
    const headers = new HttpHeaders({ 'Content-Type': 'application/json' });
    return this.guarded(
      params.indicators.map((item) => ({ ...item, spatial_unit_ids: [params.spatial_unit_id] })),
      this.http.post<ExportResponse>(url, body, { headers })
    );
  }

  executeMultipleExport(params: MultipleExportParams): Observable<ExportResponse> {
    const url = `${this.url}${this.MULTIPLE_EXPORT_PATH}`;
    const body = {
      inputs: {
        multiple_export: {
          value: params,
        },
      },
    };
    const headers = new HttpHeaders({ 'Content-Type': 'application/json' });
    return this.guarded(params.indicators, this.http.post<ExportResponse>(url, body, { headers }));
  }
}
