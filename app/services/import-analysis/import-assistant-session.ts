import type { AnalysisResponse, PreviewResponse } from './import-analysis.model';
import type { ImporterResponse } from '../resource-import-service/resource-import.model';

/** A revocable check is never a write authorization until the user confirms its exact draft. */
export class ImportAssistantSession {
  analysis?: AnalysisResponse;
  // Keep the inspected metadata after releasing the session used to prepare a batch row.
  analysisReleased = false;
  preview?: PreviewResponse;
  dryRun?: ImporterResponse;
  result?: ImporterResponse;
  revision = 0;
  confirmed = false;
  busy = false;
  attempted = false;
  outcome?: 'success' | 'partial' | 'failed' | 'unknown' | 'publicationFailed';
  private checkedConfiguration?: string;

  invalidate(): void {
    this.revision++;
    this.preview = undefined;
    this.dryRun = undefined;
    this.checkedConfiguration = undefined;
    this.confirmed = false;
  }

  isCurrent(revision: number): boolean {
    return revision === this.revision;
  }
  get expired(): boolean {
    if (this.analysisReleased) return false;
    const deadline = Date.parse(this.analysis?.expiresAt ?? '');
    return !Number.isFinite(deadline) || deadline <= Date.now();
  }

  recordDryRun(configuration: string, response: ImporterResponse): void {
    this.confirmed = false;
    this.dryRun = response;
    this.checkedConfiguration = response.errors?.length ? undefined : configuration;
  }

  canImport(configuration: string): boolean {
    return (
      !!this.analysis &&
      !!this.preview &&
      !!this.dryRun &&
      !this.expired &&
      !this.busy &&
      !this.attempted &&
      this.confirmed &&
      this.checkedConfiguration === configuration &&
      !this.dryRun.errors?.length &&
      !this.preview.findings.some((item) => item.severity === 'ERROR')
    );
  }

  beginImport(configuration: string): boolean {
    if (!this.canImport(configuration)) return false;
    this.attempted = true;
    this.busy = true;
    this.confirmed = false;
    return true;
  }

  finishImport(response: ImporterResponse): void {
    this.result = response;
    this.busy = false;
    this.outcome = response.errors?.length
      ? response.importedFeatures?.length ||
        response.importedAggregations?.some((item) => item.importedFeatures?.length)
        ? 'partial'
        : 'failed'
      : 'success';
  }

  failImport(): void {
    this.busy = false;
    this.outcome = 'unknown';
    this.confirmed = false;
  }

  finishPublicationFailure(): void {
    this.busy = false;
    this.outcome = 'publicationFailed';
    this.confirmed = false;
  }
}
