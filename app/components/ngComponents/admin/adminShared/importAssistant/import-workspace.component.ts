import { CommonModule } from '@angular/common';
import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Input,
  Output,
  QueryList,
  ViewChildren,
  inject,
  ChangeDetectorRef,
  ElementRef,
  afterEveryRender,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type { AssistantTarget } from 'services/import-analysis/import-analysis.model';
import type {
  DatasourceType,
  ImporterResponse,
} from 'services/resource-import-service/resource-import.model';
import { ImportAssistantComponent } from './import-assistant.component';
import { BatchUpdateService } from 'services/batch-update-service/batch-update.service';
import type {
  BatchUpdateRow,
  BatchUpdateRowResult,
} from 'services/batch-update-service/batch-update.model';

/** The parent supplies real, executable targets; the workspace never manufactures permissions or metadata. */
export interface ImportTargetChoice {
  id: string;
  name: string;
  description?: string;
  count?: number;
  createTarget: () => AssistantTarget;
  activate?: () => void;
}
interface PlannedImport {
  id: string;
  route: ImportRoute;
  choice: ImportTargetChoice;
  target: AssistantTarget;
  sourceChosen: boolean;
  source?: DatasourceType;
  stage: number;
  result?: ImporterResponse;
}
type ImportRoute = 'single' | 'batch' | 'aggregation';
interface RouteDraft {
  jobs: PlannedImport[];
  activeId?: string;
  stage: number;
}

@Component({
  selector: 'app-import-workspace',
  standalone: true,
  imports: [CommonModule, FormsModule, ImportAssistantComponent],
  templateUrl: './import-workspace.component.html',
  styleUrl: './import-workspace.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ImportWorkspaceComponent {
  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef);
  private scrollEntry = '';
  // Run after the new step has rendered. Changes within that step keep the reader's scroll.
  private readonly scrollOnEntry = afterEveryRender(() => {
    const entry = this.expert
      ? 'expert'
      : this.routeStep
        ? 'route'
        : [this.route, this.stage, this.activeId].join('/');
    if (entry === this.scrollEntry) return;
    const changed = !!this.scrollEntry;
    this.scrollEntry = entry;
    const host = this.host.nativeElement;
    const document = host.ownerDocument;
    if (
      changed &&
      (this.routeStep || this.stage < 2) &&
      (host.contains(document.activeElement) || document.activeElement === document.body)
    ) {
      host
        .querySelector<HTMLElement>('nav.steps [aria-current="step"]')
        ?.focus({ preventScroll: true });
    }
    const body = host.closest<HTMLElement>('.modal-body');
    if (body) body.scrollTop = 0;
  });
  private readonly batch = inject(BatchUpdateService);
  private readonly cdr = inject(ChangeDetectorRef);
  batchConfirmed = false;
  batchBusy = false;
  batchAttempted = false;
  private batchRetryJobs: PlannedImport[] = [];
  batchProgress = 0;
  batchResults: BatchUpdateRowResult[] = [];
  private batchPlan?: { rows: BatchUpdateRow[]; fingerprint: string; jobs: PlannedImport[] };
  @Input({ required: true }) target!: AssistantTarget;
  @Input() choices?: ImportTargetChoice[];
  @Output() expertChanged = new EventEmitter<boolean>();
  @Output() completed = new EventEmitter<ImporterResponse>();
  @ViewChildren(ImportAssistantComponent) editors!: QueryList<ImportAssistantComponent>;
  get labels(): string[] {
    return [
      'Importweg',
      'Ziele',
      'Datenquelle',
      'Quelle und Analyse',
      'Zuordnen',
      'Prüfen und abschließen',
    ];
  }
  routeStep = true;
  get dataKind(): string {
    return this.target.resourceType === 'indicator'
      ? 'Indikatorwerte'
      : this.target.resourceType === 'georesource'
        ? 'Geodaten (Georessourcen)'
        : 'Raumebenen (Gebietsgeometrien)';
  }
  get routeTitle(): string {
    return (
      this.routes.find((item) => item.id === this.route)?.title ??
      'Ein passender Weg für Ihre Daten'
    );
  }
  get targetKind(): string {
    return this.target.resourceType === 'indicator'
      ? 'Raumebene'
      : this.target.resourceType === 'georesource'
        ? 'Georessource'
        : 'Raumebene';
  }
  routeTag(id: ImportRoute): string {
    return id === 'single'
      ? 'Ein Ziel, eine Quelle'
      : id === 'batch'
        ? 'Mehrere eigenständige Aufträge'
        : 'Ein Ausgang, zusätzliche Ziele';
  }
  routeDescription(id: ImportRoute): string {
    return id === 'single'
      ? this.target.operation === 'create'
        ? 'Eine Quelle für eine neue ' +
          this.targetKind +
          '. Name und Pflichtangaben erfassen Sie im nächsten Schritt.'
        : 'Eine Quelle für eine ' +
          this.targetKind +
          '. So aktualisieren Sie einen einzelnen Datenbestand.'
      : id === 'batch'
        ? 'Mehrere Importe gemeinsam vorbereiten. Jeder Auftrag erhält seine eigene Quelle und Zuordnung.'
        : 'Werte einer Ausgangsebene zusätzlich für weitere Raumebenen berechnen.';
  }
  routeSaved(id: ImportRoute): string {
    const count = this.drafts[id].jobs.length;
    return count
      ? count + (count === 1 ? ' Auftrag im Entwurf erhalten' : ' Aufträge im Entwurf erhalten')
      : 'Ziele im nächsten Schritt wählen';
  }
  get nextRouteTitle(): string {
    return this.route === 'single'
      ? 'Eine ' + this.targetKind + ' wählen'
      : this.route === 'batch'
        ? 'Mehrere Aufträge vorbereiten'
        : this.route === 'aggregation'
          ? 'Ausgangsebene und Ziele wählen'
          : 'Passende Ziele wählen';
  }
  get nextRouteDescription(): string {
    return this.route === 'single'
      ? 'Im nächsten Schritt bereiten Sie genau eine ' +
          this.targetKind +
          ' vor. Danach folgen Quelle, Analyse und Zuordnung.'
      : this.route === 'batch'
        ? 'Fügen Sie die benötigten Ziele als getrennte Aufträge hinzu. Die Vorbereitung erfolgt je Auftrag.'
        : this.route === 'aggregation'
          ? 'Legen Sie zuerst die Ausgangsebene fest. Zusätzliche Ziele, Schlüsselspalten und Berechnungen wählen Sie nach der Quellenanalyse in Schritt 5.'
          : 'Jeder Importweg hat eine eigene Zielauswahl. Wählen Sie oben einen Weg aus, um fortzufahren.';
  }
  get targetHeading(): string {
    if (this.target.operation === 'create')
      return 'Welche Angaben benötigt Ihre neue ' + this.targetKind + '?';
    return this.route === 'batch'
      ? 'Welche Importe möchten Sie vorbereiten?'
      : this.route === 'aggregation'
        ? 'Auf welcher Raumebene liegen Ihre Ausgangsdaten?'
        : this.target.resourceType === 'indicator'
          ? 'Für welche Gebiete sind Ihre Daten?'
          : 'Welche ' + this.targetKind + ' möchten Sie aktualisieren?';
  }
  get targetIntro(): string {
    if (this.target.operation === 'create')
      return 'Das neue Ziel ist durch den geöffneten Verwaltungsdialog festgelegt. Ergänzen Sie die Pflichtangaben für die Neuanlage.';
    return this.route === 'batch'
      ? 'Fügen Sie mindestens einen Auftrag hinzu. Weitere Aufträge können ergänzt werden. Jeder erhält später eine eigene Quelle und Zuordnung.'
      : this.route === 'aggregation'
        ? 'Wählen Sie eine Ausgangsebene. Zusätzliche Ziele und ihre Berechnungen legen Sie nach der Analyse in Schritt 5 fest.'
        : 'Wählen Sie eine ' +
          this.targetKind +
          ' und übernehmen Sie sie als Ziel für diesen Einzelimport.';
  }
  sourceTag(source?: DatasourceType): string {
    return !source || source.type === 'FILE'
      ? 'Vom Computer'
      : source.type === 'OGCAPI_FEATURES'
        ? 'Aus einem Geodatendienst'
        : 'Über eine Schnittstelle';
  }
  sourceFoot(source?: DatasourceType): string {
    return !source || source.type === 'FILE'
      ? 'Dateiauswahl oder Drag and Drop'
      : source.type === 'OGCAPI_FEATURES'
        ? 'Dienstprofil im nächsten Schritt'
        : 'Adresse im nächsten Schritt';
  }
  chooseRoute(route: ImportRoute): void {
    this.selectRoute(route);
    this.routeStep = true;
  }
  navigateStep(index: number): void {
    if (index === 0) {
      if (!this.locked) this.routeStep = true;
      return;
    }
    if (this.canGo(index - 1)) {
      this.routeStep = false;
      this.go(index - 1);
    }
  }
  finishMapping(): void {
    this.editor?.nextMapping();
  }
  route?: ImportRoute;
  readonly routes: { id: ImportRoute; title: string; description: string }[] = [
    {
      id: 'single',
      title: 'Einzelimport',
      description: 'Eine Quelle für genau ein Ziel importieren.',
    },
    {
      id: 'batch',
      title: 'Sammelimport',
      description: 'Mehrere Aktualisierungsaufträge gemeinsam vorbereiten.',
    },
    {
      id: 'aggregation',
      title: 'Import mit Aggregation',
      description: 'Indikatorwerte zusätzlich für weitere Raumebenen berechnen.',
    },
  ];
  private readonly drafts: Record<ImportRoute, RouteDraft> = {
    single: { jobs: [], stage: 0 },
    batch: { jobs: [], stage: 0 },
    aggregation: { jobs: [], stage: 0 },
  };
  get jobs(): PlannedImport[] {
    return this.route ? this.drafts[this.route].jobs : [];
  }
  set jobs(value: PlannedImport[]) {
    if (this.route) this.drafts[this.route].jobs = value;
  }
  get allJobs(): PlannedImport[] {
    return Object.values(this.drafts).flatMap((draft) => draft.jobs);
  }
  activeId?: string;
  previewId?: string;
  query = '';
  sort = 'az';
  stage = 0;
  expert = false;
  message = '';
  private completionEmitted = false;

  routeReason(route: ImportRoute): string {
    if (route === 'single') return '';
    if (this.target.resourceType === 'spatialUnit')
      return 'Gebietsgeometrien unterstützen ausschließlich Einzelimport.';
    if (this.target.operation === 'create')
      return 'Sammelimport und Aggregation benötigen ein bestehendes Aktualisierungsziel. Für eine Neuanlage verwenden Sie Einzelimport.';
    if (route === 'aggregation' && this.target.resourceType !== 'indicator')
      return 'Aggregation steht ausschließlich für Indikatorwerte zur Verfügung.';
    if (
      route === 'batch' &&
      this.target.resourceType === 'georesource' &&
      this.target.operation !== 'update'
    )
      return 'Die gemeinsame Georessourcenanlage ist nicht unterstützt. Sammelimport benötigt bestehende Aktualisierungsziele.';
    return '';
  }
  selectRoute(route: ImportRoute): void {
    if (
      this.batchBusy ||
      this.expert ||
      this.editors?.some((editor) => editor.state.attempted && editor.state.busy) ||
      this.routeReason(route)
    )
      return;
    if (this.route)
      this.drafts[this.route] = { jobs: this.jobs, activeId: this.activeId, stage: this.stage };
    for (const editor of this.editors ?? []) if (!editor.state.attempted) editor.invalidate();
    this.route = route;
    this.routeStep = false;
    this.activeId = this.drafts[route].activeId;
    this.stage = this.drafts[route].stage;
    this.active?.choice.activate?.();
    this.message =
      route === 'single'
        ? ''
        : route === 'batch'
          ? 'Jeder Auftrag benötigt eine aktuelle Vorschau. Anschließend bestätigen Sie die gemeinsame Liste. Der bestehende Sammeldienst prüft und schreibt jeden Auftrag nacheinander.'
          : 'Eine Quelle liefert Ausgangswerte und zusätzliche Aggregate. Wählen Sie nach der Basiszuordnung für jedes zusätzliche Ziel eine Schlüsselspalte und eine Berechnungsfunktion.';
  }
  editorFor(job: PlannedImport): ImportAssistantComponent | undefined {
    return this.editors?.get(this.allJobs.indexOf(job));
  }

  get candidates(): ImportTargetChoice[] {
    if (this.choices) return this.choices;
    const workspace = this;
    // The modal owns the current label; retained jobs keep their executable target identity.
    const target: AssistantTarget = {
      ...this.target,
      get label() {
        return workspace.target?.label ?? 'Importziel';
      },
    };
    return [
      {
        id: 'parent-target',
        get name() {
          return target.label;
        },
        createTarget: () => target,
      },
    ];
  }
  get filteredChoices(): ImportTargetChoice[] {
    const needle = this.query.toLocaleLowerCase('de');
    return [...this.candidates]
      .filter((item) =>
        `${item.name} ${item.description ?? ''}`.toLocaleLowerCase('de').includes(needle)
      )
      .sort((a, b) => a.name.localeCompare(b.name, 'de') * (this.sort === 'za' ? -1 : 1));
  }
  get detail(): ImportTargetChoice | undefined {
    return this.candidates.find((item) => item.id === this.previewId) ?? this.candidates[0];
  }
  get active(): PlannedImport | undefined {
    return this.jobs.find((job) => job.choice.id === this.activeId);
  }
  get editor(): ImportAssistantComponent | undefined {
    return this.active ? this.editorFor(this.active) : undefined;
  }
  get locked(): boolean {
    return (
      this.batchBusy || this.expert || this.editors?.some((editor) => editor.state.busy) || false
    );
  }
  private get batchJobs(): PlannedImport[] {
    return this.batchAttempted
      ? this.jobs.filter((job) => this.batchRetryJobs.includes(job))
      : this.jobs;
  }
  get batchPreparationLocked(): boolean {
    return this.locked || (this.batchAttempted && !this.batchJobs.length);
  }
  get batchTotal(): number {
    return this.batchPlan?.rows.length ?? 0;
  }
  prepareBatch(): void {
    if (this.route !== 'batch' || this.batchPreparationLocked) return;
    this.batchConfirmed = false;
    try {
      const jobs = this.batchJobs;
      if (!jobs.length) throw new Error('Bitte bereiten Sie mindestens einen Auftrag vor.');
      const rows = jobs.map((job) => {
        if (!this.available(job))
          throw new Error('Ein ausgewähltes Ziel ist nicht mehr verfügbar.');
        const editor = this.editorFor(job);
        if (!editor) throw new Error('Der Quelleneditor fehlt.');
        return editor.batchRow();
      });
      this.batchPlan = {
        rows: structuredClone(rows),
        fingerprint: JSON.stringify(rows),
        jobs: [...jobs],
      };
      this.message = this.batchAttempted
        ? 'Prüfen und bestätigen Sie die Aufträge mit neu erstellter Vorschau.'
        : 'Die gemeinsame Liste ist vorbereitet. Prüfen und bestätigen Sie alle angezeigten Aufträge.';
    } catch (error) {
      this.batchPlan = undefined;
      this.message = (error as Error).message;
    }
  }
  get canRunBatch(): boolean {
    if (
      !this.batchPlan ||
      !this.batchConfirmed ||
      this.batchPreparationLocked ||
      this.route !== 'batch'
    )
      return false;
    try {
      const jobs = this.batchJobs;
      return (
        jobs.length === this.batchPlan.jobs.length &&
        jobs.every((job, index) => job === this.batchPlan!.jobs[index] && this.available(job)) &&
        JSON.stringify(jobs.map((job) => this.editorFor(job)!.batchRow())) ===
          this.batchPlan.fingerprint
      );
    } catch {
      return false;
    }
  }
  async runBatch(): Promise<void> {
    if (!this.canRunBatch || !this.batchPlan) {
      this.batchConfirmed = false;
      return;
    }
    const plan = this.batchPlan;
    const type = this.target.resourceType;
    if (type === 'spatialUnit') return;
    this.batchAttempted = true;
    this.batchBusy = true;
    this.batchProgress = 0;
    this.batchConfirmed = false;
    try {
      const results = await this.batch.runBatchUpdate(type, plan.rows, {
        beforeRow: async (row, index) => {
          const job = plan.jobs[index];
          if (!this.available(job)) throw new Error('Das Ziel ist nicht mehr verfügbar.');
          const editor = this.editorFor(job)!;
          if (JSON.stringify(editor.batchRow()) !== JSON.stringify(row))
            throw new Error(
              'Die Zielmetadaten, Rechte oder Quelldefinition wurden geändert. Dieser Auftrag wurde nicht geschrieben.'
            );
          const fresh = await job.target.refreshBatchTarget!();
          if (
            fresh.resourceId !== row.resourceId ||
            JSON.stringify(fresh.putBody) !== JSON.stringify(row.putBody) ||
            JSON.stringify(fresh.targetState) !== JSON.stringify(row.targetState)
          )
            throw new Error(
              'Die frisch geladenen Zielmetadaten oder Rechte weichen von der bestätigten Liste ab. Dieser Auftrag wurde nicht geschrieben.'
            );
          if (JSON.stringify(editor.batchRow()) !== JSON.stringify(row))
            throw new Error(
              'Der Auftrag wurde während der Zielprüfung geändert. Er wurde nicht geschrieben.'
            );
          editor.beginBatchAttempt();
        },
        onProgress: (done) => {
          this.batchProgress = done;
          this.cdr.markForCheck();
        },
      });
      this.batchRetryJobs = [];
      this.batchResults = results.map((result, index) => {
        const job = plan.jobs[index];
        const recorded = this.editorFor(job)?.recordBatchResult(result);
        if (recorded?.previewRequired) this.batchRetryJobs.push(job);
        return recorded?.result ?? result;
      });
    } finally {
      this.batchPlan = undefined;
      this.batchBusy = false;
      this.cdr.markForCheck();
    }
  }
  has(id: string): boolean {
    return this.jobs.some((job) => job.choice.id === id);
  }
  available(job: PlannedImport): boolean {
    return this.candidates.some((choice) => choice.id === job.choice.id);
  }

  add(): void {
    const choice = this.detail;
    if (!this.route || !choice || this.has(choice.id) || this.locked) return;
    if (this.route !== 'batch' && this.jobs.length) {
      if (this.targetChangeLocked) return;
      // An explicit change replaces the draft and its editor session together.
      // Angular destroys the removed editor and releases its staged analysis.
      this.jobs = [];
      this.activeId = undefined;
    }
    this.jobs = [
      ...this.jobs,
      {
        id: `${this.route}/${choice.id}`,
        route: this.route,
        choice,
        target: choice.createTarget(),
        sourceChosen: false,
        stage: 1,
      },
    ];
    this.completionEmitted = false;
    if (!this.activeId) {
      this.activeId = choice.id;
      choice.activate?.();
    }
    this.message = '';
  }
  get targetChangeLocked(): boolean {
    return this.jobs.some((job) => !!this.editorFor(job)?.state.attempted);
  }
  activate(job: PlannedImport): void {
    if (this.locked) return;
    this.activeId = job.choice.id;
    job.choice.activate?.();
    if (this.editor?.state.attempted) {
      job.stage = 4;
      this.editor.step = 3;
    }
    this.stage = job.stage;
    this.message = this.available(job)
      ? ''
      : 'Diese Raumebene ist nicht mehr verfügbar. Der Entwurf bleibt erhalten.';
  }
  remove(job: PlannedImport): void {
    const editor = this.editorFor(job);
    if (this.locked || editor?.state.attempted) return;
    this.jobs = this.jobs.filter((item) => item !== job);
    if (this.activeId === job.choice.id) {
      this.activeId = this.jobs[0]?.choice.id;
      this.jobs[0]?.choice.activate?.();
      this.stage = 0;
    }
    this.emitCompletionIfReady();
  }
  selectSource(source?: DatasourceType): void {
    if (!this.active || !this.editor || this.locked || this.editor.state.attempted) return;
    const type = source?.type ?? 'FILE';
    const unchanged = (this.editor.sourceType?.type ?? 'FILE') === type;
    this.active.source = source;
    this.active.sourceChosen = true;
    if (unchanged) return;
    this.editor.sourceType = source;
    this.editor.selectSource();
  }
  sourceTitle(source?: DatasourceType): string {
    return !source || source.type === 'FILE'
      ? 'Datei hochladen'
      : source.type === 'OGCAPI_FEATURES'
        ? 'Geodatendienst'
        : source.type === 'HTTP'
          ? 'API verbinden'
          : source.type;
  }
  sourceDescription(source?: DatasourceType): string {
    return !source || source.type === 'FILE'
      ? 'Eine Datei von Ihrem Computer verwenden.'
      : source.type === 'OGCAPI_FEATURES'
        ? 'Features aus einem OGC API Features-Dienst beziehen.'
        : 'Daten über die Adresse einer Schnittstelle beziehen.';
  }
  get sources(): (DatasourceType | undefined)[] {
    return [
      ...(this.editor?.fileAvailable ? [undefined] : []),
      ...(this.editor?.sourceTypes.filter((source) => source.type !== 'FILE') ?? []),
    ];
  }
  get canContinue(): boolean {
    if (!this.route || this.locked) return false;
    if (this.routeStep) return !this.routeReason(this.route);
    if (this.stage === 0)
      return !!this.active && this.available(this.active) && !this.editor?.state.attempted;
    if (!this.active || !this.available(this.active) || this.editor?.state.attempted) return false;
    if (this.stage === 1) return this.active.sourceChosen;
    return (
      this.stage === 2 &&
      !!this.editor?.state.analysis &&
      !this.editor.analysisStale &&
      !this.editor.state.expired
    );
  }
  continue(): void {
    if (!this.canContinue) return;
    if (this.routeStep) {
      this.routeStep = false;
      this.stage = 0;
      return;
    }
    if (!this.active) return;
    if (this.stage === 0) {
      const errors = this.active.target.validate();
      if (errors.length) {
        this.message = errors.join(' ');
        return;
      }
    }
    this.stage++;
    this.active.stage = this.stage;
    if (this.stage === 2) this.editor?.go(1);
    if (this.stage === 3) this.editor?.go(2);
  }
  back(): void {
    if (this.locked) return;
    if (this.stage === 0) {
      this.routeStep = true;
      return;
    }
    if (this.editor?.state.attempted) {
      this.go(0);
      return;
    }
    this.stage--;
    if (this.active) this.active.stage = Math.max(1, this.stage);
    if (this.stage === 2) this.editor?.go(1);
    if (this.stage === 3) this.editor?.go(2);
  }
  go(stage: number): void {
    if (!this.canGo(stage)) return;
    this.stage = stage;
    if (this.editor?.state.attempted) {
      this.active!.stage = 4;
      this.editor.step = 3;
      return;
    }
    if (this.active && stage > 0) this.active.stage = stage;
    if (stage >= 2) this.editor?.go(stage === 2 ? 1 : stage === 3 ? 2 : 3);
  }
  canGo(stage: number): boolean {
    if (!this.route || this.locked) return false;
    return this.editor?.state.attempted ? stage === 0 || stage === 4 : stage <= this.stage;
  }
  editorStage(job: PlannedImport, step: number): void {
    job.stage = step + 1;
    if (job.route === this.route && job.choice.id === this.activeId && this.stage >= 2)
      this.stage = job.stage;
  }
  refreshReviewActions(): void {
    this.cdr.markForCheck();
  }
  onExpert(value: boolean): void {
    this.expert = value;
    if (!value && this.active && this.editor) {
      this.active.source = this.editor.sourceType;
      this.active.sourceChosen = true;
    }
    this.expertChanged.emit(value);
  }
  onCompleted(job: PlannedImport, response: ImporterResponse): void {
    job.result = response;
    job.stage = 4;
    if (job.route === this.route && job.choice.id === this.activeId) {
      this.stage = job.stage;
      if (this.editor) this.editor.step = 3;
    }
    this.emitCompletionIfReady();
  }
  private emitCompletionIfReady(): void {
    // Completion is emitted once for the whole plan. An individual result never closes a parent early.
    if (
      this.route === 'single' &&
      !this.completionEmitted &&
      this.jobs.length === 1 &&
      this.jobs.every((item) => item.result)
    ) {
      this.completionEmitted = true;
      this.completed.emit({
        ...this.jobs[this.jobs.length - 1].result,
        errors: this.jobs.flatMap((item) => item.result?.errors ?? []),
        warnings: this.jobs.flatMap((item) => item.result?.warnings ?? []),
        importedFeatures: this.jobs.flatMap((item) => item.result?.importedFeatures ?? []),
      });
    }
  }
  status(job: PlannedImport): string {
    const editor = this.editorFor(job);
    if (!this.available(job)) return 'Ziel nicht mehr verfügbar';
    if (editor?.state.outcome === 'publicationFailed')
      return 'Daten gespeichert, Veröffentlichung fehlgeschlagen';
    if (editor?.state.attempted)
      return editor.state.outcome === 'success'
        ? 'Import abgeschlossen'
        : editor.state.outcome === 'partial'
          ? 'Teilweise übernommen'
          : editor.state.outcome === 'unknown'
            ? 'Ausgang unbekannt'
            : 'Import mit Fehlern';
    if (editor?.state.busy) return 'Quelle wird verarbeitet';
    if (editor?.state.analysis && editor.state.expired)
      return 'Analyse abgelaufen, erneut analysieren';
    if (editor?.state.analysis && editor.analysisStale) return 'Analyse nicht mehr aktuell';
    if (editor?.message) return editor.message;
    return editor?.state.analysis && !editor.analysisStale && !editor.state.expired
      ? editor.state.analysis.truncated
        ? 'Quelle begrenzt analysiert'
        : 'Quelle analysiert'
      : job.sourceChosen
        ? 'Quelle in Bearbeitung'
        : 'Quelle noch offen';
  }
  sourceLabel(job: PlannedImport): string {
    const editor = this.editorFor(job);
    const source = editor ? editor.sourceType : job.source;
    if (source && source.type !== 'FILE') return this.sourceTitle(source);
    return (
      editor?.file?.name ?? (job.sourceChosen ? this.sourceTitle(job.source) : 'Quelle noch offen')
    );
  }
}
