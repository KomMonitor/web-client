import { HttpErrorResponse } from '@angular/common/http';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of, throwError } from 'rxjs';
import { TranslateModule } from '@ngx-translate/core';
import { ImportAnalysisService } from 'services/import-analysis/import-analysis.service';
import { KommonitorImporterHelperService } from 'services/adminSpatialUnit/kommonitor-importer-helper.service';
import { ResourceImportService } from 'services/resource-import-service/resource-import.service';
import type {
  AnalysisResponse,
  AssistantDraft,
  AssistantTarget,
  PreviewResponse,
} from 'services/import-analysis/import-analysis.model';
import { ImportWorkspaceComponent, type ImportTargetChoice } from './import-workspace.component';

const analysis: AnalysisResponse = {
  analysisId: 'analysis-a',
  expiresAt: '2099-01-01T00:00:00Z',
  source: { filename: 'a.csv', dataSource: { type: 'FILE', parameters: [] } },
  mimeType: 'text/csv',
  encoding: 'UTF-8',
  separator: ';',
  selectedStructure: 'Daten',
  structures: [
    {
      name: 'Daten',
      rowCount: 1,
      columns: [
        { name: 'id', type: 'string', nullable: false, examples: ['1'] },
        { name: 'value', type: 'number', nullable: false, examples: [2] },
      ],
    },
  ],
  sampleRows: [],
  suggestions: [],
  findings: [],
  crsReason: '',
  geometryTypes: [],
  truncated: false,
};
const preview: PreviewResponse = {
  source: { dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'staging' }] } },
  analysisId: 'analysis-a',
  configurationFingerprint: 'server',
  rows: [],
  featureCollection: { type: 'FeatureCollection', features: [] },
  outputCrs: 'EPSG:4326',
  findings: [],
  checkedRows: 1,
  truncated: false,
};

describe('Import workspace with real separate editor sessions', () => {
  let fixture: ComponentFixture<ImportWorkspaceComponent>;
  let workspace: ImportWorkspaceComponent;
  let choices: ImportTargetChoice[];
  let executeA: jest.Mock;
  let executeB: jest.Mock;
  let api: { analyse: jest.Mock; preview: jest.Mock; remove: jest.Mock };
  let metadataRevision: number;
  it('does not label a new empty source as expired', () => {
    workspace.selectRoute('single');
    add('a');
    expect(workspace.status(workspace.jobs[0])).toBe('Quelle noch offen');
  });
  it.each(['single', 'aggregation'] as const)(
    'explicitly replaces the %s draft target and its source session',
    async (route) => {
      workspace.selectRoute(route);
      add('a');
      const previous = await analyse('a', 'old-target.csv');
      previous.state.preview = preview;
      workspace.go(0);
      fixture.detectChanges();
      const oldTarget = workspace.jobs[0].target;
      add('b');
      expect(workspace.jobs.map((job) => job.choice.id)).toEqual(['b']);
      expect(workspace.jobs[0].target).not.toBe(oldTarget);
      expect(workspace.editor).not.toBe(previous);
      expect(workspace.editor!.state.analysis).toBeUndefined();
      expect(workspace.editor!.state.preview).toBeUndefined();
      expect(workspace.editor!.file).toBeUndefined();
      expect(workspace.activeId).toBe('b');
    }
  );
  it.each([
    ['unknown', 'Ausgang unbekannt'],
    ['publicationFailed', 'Daten gespeichert, Veröffentlichung fehlgeschlagen'],
  ] as const)(
    'keeps an attempted single import with outcome %s when replacement is requested',
    (outcome, label) => {
      workspace.selectRoute('single');
      add('a');
      workspace.editor!.state.attempted = true;
      workspace.editor!.state.outcome = outcome;
      workspace.previewId = 'b';
      workspace.add();
      expect(workspace.jobs.map((job) => job.choice.id)).toEqual(['a']);
      expect(workspace.editor!.state.outcome).toBe(outcome);
      expect(workspace.status(workspace.jobs[0])).toBe(label);
      expect(workspace.targetChangeLocked).toBe(true);
    }
  );
  it('shows columns below the main source view and reading options in the overview', async () => {
    workspace.selectRoute('single');
    add('a');
    const editor = await analyse('a', 'overview.csv');
    workspace.go(2);
    fixture.detectChanges();
    const element = fixture.nativeElement as HTMLElement;
    expect(element.querySelector('main .column-reference')?.textContent).toContain('id');
    expect(element.querySelector('aside .source-columns')).toBeNull();
    expect(element.querySelector('aside')?.textContent).toContain('UTF-8');
    expect(element.querySelector('aside')?.textContent).toContain('Trennzeichen');
    expect(element.querySelector('aside')?.textContent).not.toContain('Koordinatenreferenzsystem');
    expect(element.querySelector('aside')?.textContent).toContain('overview.csv');
    expect(element.querySelector('main .assistant-message')).toBeNull();
    expect(workspace.status(workspace.jobs[0])).toBe(editor.message);
    editor.optionChanged();
    fixture.detectChanges();
    expect(workspace.status(workspace.jobs[0])).toBe('Analyse nicht mehr aktuell');
    expect(element.querySelector('aside .source-columns')).toBeNull();
  });
  it('shows an explicitly set CRS in the overview without source columns', async () => {
    workspace.selectRoute('single');
    add('a');
    const editor = await analyse('a', 'crs.csv');
    editor.crs = 'EPSG:25832';
    workspace.go(2);
    fixture.detectChanges();
    expect(fixture.nativeElement.querySelector('aside').textContent).toContain('EPSG:25832');
    expect(fixture.nativeElement.querySelector('aside .source-columns')).toBeNull();
  });
  beforeEach(async () => {
    metadataRevision = 0;
    executeA = jest.fn().mockResolvedValue({ errors: [], importedFeatures: ['a'] });
    executeB = jest.fn().mockResolvedValue({ errors: [], importedFeatures: ['b'] });
    const target = (id: string, execute: jest.Mock): AssistantTarget => ({
      resourceType: 'indicator',
      operation: 'update',
      analysisTarget: () => ({ resourceType: 'INDICATOR', resourceId: id, spatialUnitId: id }),
      prepareBatchTarget: () => ({ resourceId: id, putBody: { metadataRevision } }),
      refreshBatchTarget: async () => ({ resourceId: id, putBody: { metadataRevision } }),
      label: id,
      snapshot: () => ({ id, metadataRevision }),
      validate: () => [],
      execute,
    });
    choices = [
      { id: 'a', name: 'Stadtteile', createTarget: () => target('a', executeA) },
      { id: 'b', name: 'Stadtbezirke', createTarget: () => target('b', executeB) },
    ];
    api = {
      analyse: jest.fn().mockImplementation((_request, file: File) =>
        of({
          ...analysis,
          analysisId: file.name,
          source: { ...analysis.source, filename: file.name },
        })
      ),
      preview: jest.fn().mockImplementation((id) => of({ ...preview, analysisId: id })),
      remove: jest.fn().mockReturnValue(of(null)),
    };
    await TestBed.configureTestingModule({
      imports: [ImportWorkspaceComponent, TranslateModule.forRoot()],
      providers: [
        { provide: ImportAnalysisService, useValue: api },
        {
          provide: KommonitorImporterHelperService,
          useValue: {
            availableConverters: [{ name: 'CSV', mimeTypes: ['text/csv'], parameters: [] }],
            availableDatasourceTypes: [
              { type: 'HTTP', parameters: [{ name: 'URL', mandatory: true }] },
            ],
            filterConverters: () => () => true,
            updateIndicator: jest.fn().mockResolvedValue({ errors: [], importedFeatures: ['001'] }),
            importerResponseContainsErrors: (response: any) => !!response.errors?.length,
            getErrorsFromImporterResponse: (response: any) => response.errors,
          },
        },
        { provide: ResourceImportService, useValue: { downloadJson: jest.fn() } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ImportWorkspaceComponent);
    fixture.componentRef.setInput('target', target('parent', executeA));
    fixture.componentRef.setInput('choices', choices);
    workspace = fixture.componentInstance;
    workspace.selectRoute('batch');
    fixture.detectChanges();
  });
  afterEach(() => fixture.destroy());
  it.each(['georesource', 'spatialUnit'] as const)(
    'keeps the adopted default %s target name current without replacing its identity',
    (resourceType) => {
      const current = {
        ...workspace.target,
        resourceType,
        operation: 'create' as const,
        label: 'Initial name',
      };
      fixture.componentRef.setInput('target', current);
      fixture.componentRef.setInput('choices', undefined);
      workspace.selectRoute('single');
      workspace.add();
      fixture.detectChanges();
      const job = workspace.jobs[0];
      const target = job.target;
      const editor = workspace.editor!;
      editor.state.preview = preview;
      fixture.componentRef.setInput('target', { ...current, label: 'Current name' });
      fixture.detectChanges();
      expect(job.choice.name).toBe('Current name');
      expect(job.target.label).toBe('Current name');
      expect(job.target).toBe(target);
      expect(editor.state.preview).toBe(preview);
      editor.report();
      expect(TestBed.inject(ResourceImportService).downloadJson).toHaveBeenLastCalledWith(
        expect.any(String),
        expect.objectContaining({ target: 'Current name' })
      );
      metadataRevision++;
      fixture.componentRef.setInput('target', { ...current, label: 'Current name' });
      fixture.detectChanges();
      expect(editor.state.preview).toBeUndefined();
    }
  );
  it.each([
    ['spatialUnit', 'Welche Raumebene möchten Sie aktualisieren?'],
    ['georesource', 'Welche Georessource möchten Sie aktualisieren?'],
    ['indicator', 'Für welche Gebiete sind Ihre Daten?'],
  ] as const)('names the %s update target in its heading', (resourceType, heading) => {
    fixture.componentRef.setInput('target', { ...workspace.target, resourceType });
    workspace.selectRoute('single');
    expect(workspace.targetHeading).toBe(heading);
  });
  it.each(['batch', 'aggregation'] as const)(
    'blocks %s for indicator creation before source or execution',
    (route) => {
      fixture.componentRef.setInput('target', {
        ...workspace.target,
        resourceType: 'indicator',
        operation: 'create',
      });
      workspace.selectRoute('single');
      expect(workspace.routeReason(route)).not.toBe('');
      workspace.selectRoute(route);
      expect(workspace.route).toBe('single');
    }
  );
  it('renders six main steps and keeps route cards out of target preparation', () => {
    expect(fixture.debugElement.queryAll(By.css('.steps button'))).toHaveLength(6);
    expect(fixture.debugElement.query(By.css('.route-selection'))).toBeNull();
  });
  it('runs one confirmed job through the existing batch service and never through Assistant.execute', async () => {
    add('a');
    const editor = await checkBatchJob('a', 'batch.csv');
    workspace.prepareBatch();
    workspace.batchConfirmed = true;
    expect(workspace.canRunBatch).toBe(true);
    await workspace.runBatch();
    expect(TestBed.inject(KommonitorImporterHelperService).updateIndicator).toHaveBeenCalledTimes(
      2
    );
    expect(executeA).not.toHaveBeenCalled();
    expect(workspace.batchResults[0].status).toBe('success');
    expect(editor.state.outcome).toBe('success');
    expect(editor.state.dryRun).toEqual({ errors: [], importedFeatures: ['001'] });
    await workspace.runBatch();
    expect(TestBed.inject(KommonitorImporterHelperService).updateIndicator).toHaveBeenCalledTimes(
      2
    );
  });
  it('bereitet drei Aufträge bei einer Sitzungsgrenze von zwei vor und importiert sie', async () => {
    const active = new Set<string>();
    const rejectedWith429: string[] = [];
    const originalAnalyse = api.analyse.getMockImplementation()!;
    api.analyse.mockImplementation((request, file: File) => {
      if (active.size >= 2) {
        rejectedWith429.push(file.name);
        return throwError(() => ({ status: 429 }));
      }
      active.add(file.name);
      return originalAnalyse(request, file);
    });
    api.preview.mockImplementation((id: string) => {
      if (!active.has(id)) return throwError(() => ({ status: 404 }));
      return of({
        ...preview,
        analysisId: id,
        source: {
          dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: `stored-${id}` }] },
        },
      });
    });
    api.remove.mockImplementation((id: string) => {
      active.delete(id);
      return of(null);
    });
    const third = { ...choices[1], id: 'c', name: 'Weitere Gebiete' };
    choices.push(third);
    fixture.detectChanges();
    for (const id of ['a', 'b', 'c']) add(id);
    for (const id of ['a', 'b', 'c']) {
      const editor = await analyse(id, `${id}.csv`);
      expect(rejectedWith429).toEqual([]);
      expect(editor.error).toBe('');
      await checkBatchPreview(editor);
      expect(editor.error).toBe('');
      expect(editor.state.analysis?.analysisId).toBe(`${id}.csv`);
      editor.state.analysis!.expiresAt = '2000-01-01T00:00:00Z';
    }

    expect([...active]).toEqual([]);
    workspace.prepareBatch();
    workspace.batchConfirmed = true;
    expect(workspace.canRunBatch).toBe(true);
    await workspace.runBatch();
    const update = jest.mocked(TestBed.inject(KommonitorImporterHelperService).updateIndicator);
    expect(update.mock.calls.map((call) => [call[1].parameters[0].value, call[5]])).toEqual([
      ['stored-a.csv', true],
      ['stored-a.csv', false],
      ['stored-b.csv', true],
      ['stored-b.csv', false],
      ['stored-c.csv', true],
      ['stored-c.csv', false],
    ]);
    expect(workspace.batchResults.map((result) => result.status)).toEqual([
      'success',
      'success',
      'success',
    ]);
  });

  it('blocks a changed confirmation and newly fetched target rights before any batch write', async () => {
    add('a');
    const editor = await checkBatchJob('a', 'batch.csv');
    workspace.prepareBatch();
    workspace.batchConfirmed = true;
    metadataRevision++;
    expect(workspace.canRunBatch).toBe(false);
    await checkBatchPreview(editor);
    workspace.prepareBatch();
    workspace.batchConfirmed = true;
    workspace.jobs[0].target.refreshBatchTarget = async () => ({
      resourceId: 'a',
      putBody: { metadataRevision: 999 },
    });
    await workspace.runBatch();
    expect(TestBed.inject(KommonitorImporterHelperService).updateIndicator).not.toHaveBeenCalled();
    expect(workspace.batchResults[0].status).toBe('error');
    expect(workspace.batchResults[0].message).toContain('frisch');
  });

  it('verlangt nach einer Zuordnungsänderung eine neue Vorschau aus einer neuen Analyse', async () => {
    add('a');
    const editor = await checkBatchJob('a', 'mapping.csv');
    workspace.prepareBatch();
    workspace.batchConfirmed = true;
    expect(workspace.canRunBatch).toBe(true);

    editor.timestamp = '2026-02-01';
    expect(workspace.canRunBatch).toBe(false);
    editor.invalidate();
    expect(editor.state.preview).toBeUndefined();
    workspace.prepareBatch();
    expect(workspace.message).toContain('aktuelle fehlerfreie Vorschau');

    editor.preview();
    await settlePreview();
    expect(editor.timestamp).toBe('2026-02-01');
    expect(api.analyse).toHaveBeenCalledTimes(2);
    expect(api.remove).toHaveBeenCalledTimes(2);
    workspace.prepareBatch();
    workspace.batchConfirmed = true;
    expect(workspace.canRunBatch).toBe(true);
  });

  it.each(['Probelauf', 'Endimport'])(
    'verlangt bei abgelaufener FILE-Referenz im %s eine neue Vorschau nur für diesen Auftrag',
    async (when) => {
      add('a');
      add('b');
      const expired = await checkBatchJob('a', 'expired.csv');
      await checkBatchJob('b', 'current.csv');
      const update = jest.mocked(TestBed.inject(KommonitorImporterHelperService).updateIndicator);
      if (when === 'Endimport') update.mockResolvedValueOnce({ errors: [] });
      update.mockRejectedValueOnce({
        status: 500,
        error: { code: 500, message: 'No stored file with name: staging' },
      });

      workspace.prepareBatch();
      workspace.batchConfirmed = true;
      await workspace.runBatch();
      expect(workspace.batchResults.map((result) => result.status)).toEqual(['error', 'success']);
      expect(workspace.batchResults[0].message).toContain('Bitte erzeugen Sie eine neue Vorschau');
      expect(expired.error).toBe(workspace.batchResults[0].message);
      expect(expired.state.preview).toBeUndefined();
      expect(expired.state.attempted).toBe(false);
      expect(expired.step).toBe(2);
      expect(update.mock.calls.filter((call) => call[3] === 'a').map((call) => call[5])).toEqual(
        when === 'Probelauf' ? [true] : [true, false]
      );
      workspace.prepareBatch();
      workspace.batchConfirmed = true;
      expect(workspace.canRunBatch).toBe(false);

      api.preview.mockReturnValueOnce(
        of({
          ...preview,
          source: { dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'fresh' }] } },
        })
      );
      workspace.activate(workspace.jobs[0]);
      expired.preview();
      await settlePreview();
      workspace.prepareBatch();
      workspace.batchConfirmed = true;
      expect(workspace.canRunBatch).toBe(true);
      update.mockClear();
      await workspace.runBatch();
      expect(
        update.mock.calls.map((call) => [call[1].parameters[0].value, call[3], call[5]])
      ).toEqual([
        ['fresh', 'a', true],
        ['fresh', 'a', false],
      ]);
    }
  );

  it('erklärt HTTP 429 als Begrenzung gleichzeitiger Analysen', async () => {
    api.analyse.mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 429,
            error: {
              code: 'ANALYSIS_REJECTED',
              message: 'Analysegrenze erreicht. Alte Analysen schließen.',
            },
          })
      )
    );
    add('a');
    const editor = await analyse('a', 'limit.csv');
    expect(editor.error).toContain('Limit für gleichzeitige Analysen');
    expect(editor.state.busy).toBe(false);
  });

  it('erklärt HTTP 429 bei der Vorschau als volle Ablage für bereitgestellte Analysedateien', async () => {
    api.preview.mockReturnValueOnce(
      throwError(
        () =>
          new HttpErrorResponse({
            status: 429,
            error: {
              code: 'RELEASE_QUOTA_EXCEEDED',
              message: 'Grenze für bereitgestellte Analysedateien erreicht.',
            },
          })
      )
    );
    add('a');
    const editor = await analyse('a', 'limit.csv');
    await checkBatchPreview(editor);
    fixture.detectChanges();

    const alert = fixture.debugElement.query(By.css('app-import-assistant [role="alert"]'));
    expect(alert.nativeElement.textContent).toContain(
      'Bereitgestellte Analysedateien belegen die Ablage vollständig. Der Platz wird nach Ablauf ihrer Gültigkeit wieder frei. Bitte versuchen Sie es später erneut oder wenden Sie sich an Ihre Administration.'
    );
    expect(editor.state.busy).toBe(false);
  });

  function settlePreview(): Promise<void> {
    return new Promise((resolve) => setTimeout(resolve, 0));
  }
  async function checkBatchPreview(editor: NonNullable<ImportWorkspaceComponent['editor']>) {
    editor.keyColumn = 'id';
    editor.valueColumn = 'value';
    editor.timestamp = '2026-01-01';
    editor.preview();
    await settlePreview();
  }
  async function checkBatchJob(id: string, name: string) {
    const editor = await analyse(id, name);
    await checkBatchPreview(editor);
    return editor;
  }
  function add(id: string) {
    const choice = choices.find((item) => item.id === id)!;
    fixture.debugElement
      .queryAll(By.css('.target-list button'))
      .find((button) => button.nativeElement.textContent.includes(choice.name))!
      .triggerEventHandler('click');
    fixture.detectChanges();
    fixture.debugElement.query(By.css('.detail .primary')).triggerEventHandler('click');
    fixture.detectChanges();
  }
  async function analyse(id: string, name: string) {
    workspace.activate(workspace.jobs.find((job) => job.choice.id === id)!);
    workspace.selectSource();
    workspace.continue();
    const editor = workspace.editor!;
    editor.selectFile({
      target: { files: [new File(['id;value\n1;2'], name)] },
    } as unknown as Event);
    await editor.analyse();
    fixture.detectChanges();
    return editor;
  }
  async function complete(id: string) {
    const editor = await analyse(id, `${id}.csv`);
    editor.keyColumn = 'id';
    editor.valueColumn = 'value';
    editor.timestamp = '2026-01-01';
    editor.state.preview = preview;
    await editor.dryRun();
    editor.state.confirmed = true;
    await editor.import();
    fixture.detectChanges();
  }
  async function attemptFirst(outcome: 'success' | 'partial' | 'unknown') {
    const editor = await analyse('a', 'a.csv');
    editor.keyColumn = 'id';
    editor.valueColumn = 'value';
    editor.timestamp = '2026-01-01';
    editor.state.preview = preview;
    executeA.mockResolvedValueOnce({ errors: [] });
    if (outcome === 'unknown') executeA.mockRejectedValueOnce(new Error('connection lost'));
    else
      executeA.mockResolvedValueOnce({
        errors: outcome === 'partial' ? ['Teilfehler'] : [],
        importedFeatures: ['a'],
        warnings: ['Hinweis A'],
      });
    await editor.dryRun();
    editor.state.confirmed = true;
    editor.go(3);
    await editor.import();
    fixture.detectChanges();
    return editor;
  }
  it('separates preview from explicit addition and preserves selection identity across search and sort', () => {
    workspace.previewId = 'b';
    workspace.query = 'Stadtteile';
    workspace.sort = 'za';
    expect(workspace.jobs).toHaveLength(0);
    expect(workspace.detail?.id).toBe('b');
    workspace.add();
    fixture.detectChanges();
    workspace.add();
    expect(workspace.jobs.map((job) => job.choice.id)).toEqual(['b']);
    expect(workspace.activeId).toBe('b');
  });
  it('retains independent filenames and source analysis across target switches', async () => {
    add('a');
    add('b');
    const first = await analyse('a', 'teile.csv');
    const second = await analyse('b', 'bezirke.csv');
    expect(first).not.toBe(second);
    expect(first.file?.name).toBe('teile.csv');
    expect(second.file?.name).toBe('bezirke.csv');
    workspace.activate(workspace.jobs[0]);
    expect(workspace.editor).toBe(first);
    workspace.selectSource(workspace.sources[1]);
    expect(first.state.analysis).toBeUndefined();
    expect(second.state.analysis).toBeDefined();
    expect(workspace.sources.map((source) => source?.type ?? 'FILE')).toEqual(['FILE', 'HTTP']);
  });
  it('opens an editable source panel after switching a released FILE import to HTTP and back', async () => {
    workspace.selectRoute('single');
    add('a');
    const editor = await analyse('a', 'released.csv');
    editor.keyColumn = 'id';
    editor.valueColumn = 'value';
    editor.timestamp = '2026-01-01';
    editor.state.preview = preview;
    await editor.dryRun();
    editor.state.confirmed = true;
    editor.go(3);
    fixture.detectChanges();
    expect(editor.canImport).toBe(true);
    expect(editor.message).toContain('Der Probelauf ist abgeschlossen.');
    const click = (selector: string, text?: string) => {
      const buttons = fixture.debugElement.queryAll(By.css(selector));
      (text
        ? buttons.find((button) => button.nativeElement.textContent.includes(text))!
        : buttons[0]
      ).triggerEventHandler('click');
      fixture.detectChanges();
    };
    const sourceStep = () => click('.steps button', 'Datenquelle');
    const enterSource = () => click('footer button.primary');
    sourceStep();
    click('main .source-card', 'API verbinden');
    enterSource();
    expect(workspace.stage).toBe(2);
    expect(editor.step).toBe(1);
    const urlInput = fixture.nativeElement.querySelector(
      '.source-analysis-panel input.form-control'
    ) as HTMLInputElement;
    expect(urlInput).not.toBeNull();
    expect(urlInput.closest('[hidden]')).toBeNull();
    expect(urlInput.disabled).toBe(false);
    expect(editor.state.analysis).toBeUndefined();
    expect(editor.state.preview).toBeUndefined();
    expect(editor.state.dryRun).toBeUndefined();
    expect(editor.state.confirmed).toBe(false);
    expect(editor.message).toBe('');
    expect(editor.canImport).toBe(false);
    expect(workspace.canGo(4)).toBe(false);
    expect(api.analyse).toHaveBeenCalledTimes(1);
    sourceStep();
    click('main .source-card', 'Datei hochladen');
    enterSource();
    expect(editor.step).toBe(1);
    expect(editor.sourceType).toBeUndefined();
    expect(editor.state.analysis).toBeUndefined();
    expect(editor.canImport).toBe(false);
    sourceStep();
    click('main .source-card', 'Datei hochladen');
    enterSource();
    expect(editor.step).toBe(1);
    expect(editor.state.confirmed).toBe(false);
    expect(api.analyse).toHaveBeenCalledTimes(1);
    expect(executeA).toHaveBeenCalledTimes(1);
  });
  it('invalidates each existing session after parent metadata changes', async () => {
    add('a');
    add('b');
    const a = await analyse('a', 'a.csv');
    const b = await analyse('b', 'b.csv');
    a.state.preview = preview;
    b.state.preview = preview;
    metadataRevision++;
    fixture.detectChanges();
    expect(a.state.preview).toBeUndefined();
    expect(b.state.preview).toBeUndefined();
    fixture.componentRef.setInput('choices', [choices[1]]);
    fixture.detectChanges();
    expect(workspace.jobs).toHaveLength(2);
    expect(workspace.status(workspace.jobs[0])).toBe('Ziel nicht mehr verfügbar');
  });
  it('replaces the single geometry draft target and forwards exactly one completion', async () => {
    workspace.selectRoute('single');
    fixture.componentRef.setInput('target', {
      resourceType: 'spatialUnit',
      label: 'Geometrien',
      snapshot: () => ({}),
      validate: () => [],
      execute: executeA,
    });
    fixture.detectChanges();
    add('a');
    add('b');
    expect(workspace.jobs).toHaveLength(1);
    expect(workspace.editors.length).toBe(1);
    expect(workspace.activeId).toBe('b');
    expect(workspace.jobs[0].choice.id).toBe('b');
    const completed = jest.fn();
    workspace.completed.subscribe(completed);
    await complete('b');
    expect(completed).toHaveBeenCalledTimes(1);
  });
  it('shows four aligned sample rows as a table in analysis and mapping, then clears them', async () => {
    const sampleRows = Array.from({ length: 5 }, (_, i) => ({
      sourcePosition: { structure: 'Daten', row: i + 2 },
      values: i === 1 ? { id: 'Gebiet-' + i } : { value: 100 + i, id: 'Gebiet-' + i },
    }));
    api.analyse.mockReturnValue(of({ ...analysis, sampleRows }));
    workspace.selectRoute('single');
    add('a');
    const editor = await analyse('a', 'samples.csv');
    const element = fixture.nativeElement as HTMLElement;

    const expectAlignedSamples = () => {
      fixture.detectChanges();
      const table = element.querySelector('main .column-reference table');
      expect(table).not.toBeNull();
      expect(
        [...table!.querySelectorAll('thead th[scope="col"] strong')].map((cell) =>
          cell.textContent?.trim()
        )
      ).toEqual(['id', 'value']);
      expect(
        [...table!.querySelectorAll('tbody tr')].map((row) =>
          [...row.querySelectorAll('td')].map((cell) => cell.textContent?.trim())
        )
      ).toEqual([
        ['Gebiet-0', '100'],
        ['Gebiet-1', 'Kein Wert'],
        ['Gebiet-2', '102'],
        ['Gebiet-3', '103'],
      ]);
    };
    expect(workspace.stage).toBe(2);
    expectAlignedSamples();
    workspace.continue();
    expect(workspace.stage).toBe(3);
    expectAlignedSamples();

    editor.optionChanged();
    fixture.detectChanges();
    expect(element.querySelector('main .column-reference')).toBeNull();
    editor.sourceChanged();
    fixture.detectChanges();
    expect(editor.sourceSamples).toEqual([]);
  });
  it('labels column examples separately when the analysis contains no source rows', async () => {
    workspace.selectRoute('single');
    add('a');
    await analyse('a', 'examples.csv');
    const element = fixture.nativeElement as HTMLElement;
    const table = element.querySelector('main .column-reference table');
    expect(table).not.toBeNull();
    expect([...table!.querySelectorAll('tbody tr')]).toHaveLength(1);
    expect(table!.querySelector('caption')?.textContent?.trim()).toBe('Beispiele je Spalte');
    expect(
      [...table!.querySelectorAll('tbody td')].map((cell) =>
        [...cell.querySelectorAll('li')].map((example) => example.textContent?.trim())
      )
    ).toEqual([['1'], ['2']]);
  });
  it('synchronizes file and HTTP source cards with expert edits without changing another job', async () => {
    workspace.selectRoute('single');
    add('a');
    const first = await analyse('a', 'teile.csv');
    workspace.selectRoute('batch');
    fixture.detectChanges();
    add('b');
    const second = await analyse('b', 'bezirke.csv');
    second.keyColumn = 'id';
    workspace.selectRoute('single');
    fixture.detectChanges();
    workspace.activate(workspace.jobs[0]);
    let draft!: AssistantDraft;
    workspace.jobs[0].target.writeExpert = (value) => {
      draft = value;
    };
    workspace.jobs[0].target.readExpert = () => draft;
    first.toggleExpert();
    const httpSource = first.sourceTypes.find((source) => source.type === 'HTTP')!;
    draft = {
      ...draft,
      datasourceType: httpSource,
      datasourceTypeFormValues: { URL: 'https://example.invalid/teile' },
      selectedFile: null,
    };
    first.toggleExpert();
    fixture.detectChanges();
    expect(workspace.active?.source?.type).toBe('HTTP');
    expect(first.sourceType?.type).toBe('HTTP');
    expect(workspace.sourceLabel(workspace.jobs[0])).toBe('API verbinden');
    fixture.debugElement.queryAll(By.css('.steps button'))[2].triggerEventHandler('click');
    fixture.detectChanges();
    expect(
      fixture.nativeElement.querySelector('main .source-card.selected')?.textContent
    ).toContain('API verbinden');
    workspace.selectSource();
    expect(first.sourceType).toBeUndefined();
    expect(workspace.active?.source).toBeUndefined();
    workspace.selectSource(httpSource);
    first.toggleExpert();
    draft = {
      ...draft,
      datasourceType: null,
      datasourceTypeFormValues: {},
      selectedFile: new File(['id;value'], 'neu.csv'),
    };
    first.toggleExpert();
    fixture.detectChanges();
    fixture.debugElement.queryAll(By.css('.steps button'))[2].triggerEventHandler('click');
    fixture.detectChanges();
    expect(first.sourceType).toBeUndefined();
    expect(workspace.active?.source).toBeUndefined();
    expect(workspace.sourceLabel(workspace.jobs[0])).toBe('neu.csv');
    expect(
      fixture.nativeElement.querySelector('main .source-card.selected')?.textContent
    ).toContain('Datei hochladen');
    expect(second.file?.name).toBe('bezirke.csv');
    expect(second.state.analysis).toBeDefined();
    expect(second.sourceType).toBeUndefined();
    expect(second.keyColumn).toBe('id');
  });
  it('requires a conscious initial route and restricts single imports to one target', () => {
    const parentTarget = workspace.target;
    fixture.destroy();
    fixture = TestBed.createComponent(ImportWorkspaceComponent);
    fixture.componentRef.setInput('target', parentTarget);
    fixture.componentRef.setInput('choices', choices);
    const fresh = fixture.componentInstance;
    fixture.detectChanges();
    expect(fresh.route).toBeUndefined();
    expect(fresh.canContinue).toBe(false);
    expect(fixture.nativeElement.querySelector('.target-list')).toBeNull();
    fresh.selectRoute('single');
    fresh.add();
    fresh.previewId = 'b';
    fresh.add();
    expect(fresh.jobs).toHaveLength(1);
  });
  it.each([
    ['indicator', undefined, true, true],
    ['georesource', 'update', true, false],
    ['georesource', 'create', false, false],
    ['spatialUnit', 'update', false, false],
  ] as const)(
    'respects the route matrix for %s %s',
    (resourceType, operation, batch, aggregation) => {
      fixture.componentRef.setInput('target', { ...workspace.target, resourceType, operation });
      fixture.detectChanges();
      expect(!workspace.routeReason('single')).toBe(true);
      expect(!workspace.routeReason('batch')).toBe(batch);
      expect(!workspace.routeReason('aggregation')).toBe(aggregation);
    }
  );
  it('preserves separate route sessions and revokes checks on every route switch', async () => {
    workspace.selectRoute('single');
    add('a');
    const single = await analyse('a', 'einzel.csv');
    single.keyColumn = 'id';
    single.state.preview = preview;
    single.state.confirmed = true;
    workspace.selectRoute('batch');
    fixture.detectChanges();
    add('a');
    const batch = await analyse('a', 'sammel.csv');
    workspace.selectRoute('aggregation');
    fixture.detectChanges();
    add('a');
    const aggregation = await analyse('a', 'aggregation.csv');
    workspace.selectRoute('single');
    fixture.detectChanges();
    expect(workspace.editor).toBe(single);
    expect(single.file?.name).toBe('einzel.csv');
    expect(single.keyColumn).toBe('id');
    expect(single.state.preview).toBeUndefined();
    expect(single.state.confirmed).toBe(false);
    expect(batch.file?.name).toBe('sammel.csv');
    expect(aggregation.file?.name).toBe('aggregation.csv');
    expect(new Set(workspace.allJobs.map((job) => job.id)).size).toBe(3);
  });
  it.each(['batch', 'aggregation'] as const)(
    'blocks execution and expert bypass in unfinished %s',
    async (route) => {
      workspace.selectRoute(route);
      add('a');
      const editor = await analyse('a', 'a.csv');
      editor.keyColumn = 'id';
      editor.valueColumn = 'value';
      editor.timestamp = '2026-01-01';
      editor.state.preview = preview;
      if (route === 'batch') editor.state.recordDryRun(editor.configuration(), { errors: [] });
      else expect(() => editor.configuration()).toThrow('zusätzliche Zielraumebene');
      editor.state.confirmed = true;
      await editor.dryRun();
      await editor.import();
      editor.toggleExpert();
      expect(executeA).not.toHaveBeenCalled();
      expect(editor.canImport).toBe(false);
      expect(editor.expert).toBe(false);
    }
  );
  it.each(['success', 'partial', 'unknown'] as const)(
    'retains the single %s report across route switches',
    async (outcome) => {
      workspace.selectRoute('single');
      add('a');
      const editor = await attemptFirst(outcome);
      workspace.go(0);
      expect(workspace.canGo(4)).toBe(true);
      workspace.go(4);
      workspace.selectRoute('batch');
      fixture.detectChanges();
      workspace.selectRoute('single');
      fixture.detectChanges();
      workspace.activate(workspace.jobs[0]);
      fixture.detectChanges();
      expect(workspace.stage).toBe(4);
      expect(editor.step).toBe(3);
      expect(editor.state.outcome).toBe(outcome);
      const result = fixture.nativeElement.querySelector('.assistant-result') as HTMLElement;
      expect(result.parentElement?.hidden).toBe(false);
      expect(result.textContent).toContain('Ergebnisbericht herunterladen');
      await editor.import();
      expect(executeA).toHaveBeenCalledTimes(2);
      workspace.remove(workspace.jobs[0]);
      expect(workspace.jobs).toHaveLength(1);
    }
  );
});
