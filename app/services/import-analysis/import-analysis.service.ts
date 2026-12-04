import { Injectable, inject } from '@angular/core';
import { HttpClient } from '@angular/common/http';
import { Observable } from 'rxjs';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import type {
  AnalysisRequest,
  AnalysisResponse,
  PreviewRequest,
  PreviewResponse,
} from './import-analysis.model';

/** Uses the same HttpClient/auth interceptor and importer origin as existing imports. */
@Injectable({ providedIn: 'root' })
export class ImportAnalysisService {
  private readonly http = inject(HttpClient);
  private readonly root = (
    inject(EnvConfigService).targetUrlToImporterService || '/api/importer/'
  ).replace(/\/?$/, '/');

  analyse(request: AnalysisRequest, file?: File): Observable<AnalysisResponse> {
    let body: AnalysisRequest | FormData = request;
    if (file) {
      body = new FormData();
      body.append('file', file, file.name);
      body.append('request', new Blob([JSON.stringify(request)], { type: 'application/json' }));
    }
    return this.http.post<AnalysisResponse>(`${this.root}analysis`, body);
  }
  preview(id: string, request: PreviewRequest): Observable<PreviewResponse> {
    return this.http.post<PreviewResponse>(
      `${this.root}analysis/${encodeURIComponent(id)}/preview`,
      request
    );
  }
  remove(id: string): Observable<void> {
    return this.http.delete<void>(`${this.root}analysis/${encodeURIComponent(id)}`);
  }
}
