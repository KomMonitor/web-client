import { DestroyRef, Injectable, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { NotificationService } from 'components/ngComponents/common/notification/notification.service';
import { PrivateResultAccessService } from 'services/private-result-access-service/private-result-access.service';
import { BehaviorSubject, Observable } from 'rxjs';
import { EnvConfigService } from 'services/env-config-service/env-config.service';
import * as echarts from 'echarts';
import {
  availableTemplateCategories,
  availableTemplates,
} from 'services/reporting-service/report-templates.data';

export interface ReportingData {
  workflowState: WorkflowState;
  selectedTemplateId: number;
  sections: SectionData;
}

export interface SectionData {
  indicators: any[];
  georesources: any[];
}

export enum WorkflowState {
  workflowSelect,
  templateSelect,
  reportingOverview,
  indicatorConfig,
  formatSelect,
  reportGeneration,
}

export interface ConfigData {
  sectionControl: SectionConfig;
  headerFooterControl: HeaderFooterConfig;
  sectionContentControl: SectionContentConfig;
}

export interface SectionContentConfig {
  showMapLabels: boolean;
  baseMapSelect: any;
  showRankingChartPerArea: boolean;
  showRankingMeanLine: boolean;
  showLineChartPerArea: boolean;
  showFreeText: boolean;
  mapLegendBackgroundColor: string;
}

export interface HeaderFooterConfig {
  showTitle: boolean;
  showSubtitle: boolean;
  showLogo: boolean;
  showFooterCreationInfo: boolean;
  showPageNumber: boolean;
}

export interface SectionConfig {
  showOverviewSection_unclassified: boolean;
  showOverviewSection_classified: boolean;
  showBarchartOverview: boolean;
  showLinechartOverview: boolean;
  showBoxplotchartOverview: boolean;
  showOverviewSection_reachability: boolean;
  showAreaSpecific: boolean; // false by default, to improve loading times. Will be changed if selected specificAreas < x, or manually
  showDatatable: boolean;
}

export interface TemplateData {
  id: number;
  name: string;
  displayName: string;
  categoryId: number;
  orientation: string;
  pages: any[];
  echartsRegisteredMapNames?: any;
  absoluteLabelPositions?: any;
  isochronesRangeType?: any;
  isochronesRangeUnits?: any;
}

export interface ImportData {
  pages: any[];
  template: TemplateData;
  templateSections: SectionData[];
}

@Injectable({
  providedIn: 'root',
})
export class ReportingService {
  private envConfigService = inject(EnvConfigService);
  private privateAccess = inject(PrivateResultAccessService);
  private notifications = inject(NotificationService);
  private accessRevision = 0;

  private areaKeys(feature: any): { id?: string; name?: string } {
    const properties = feature?.properties ?? feature;
    const id =
      properties?.[this.envConfigService.FEATURE_ID_PROPERTY_NAME] ?? properties?.id ?? feature?.id;
    const name = properties?.[this.envConfigService.FEATURE_NAME_PROPERTY_NAME] ?? properties?.name;
    return {
      id:
        (typeof id === 'string' && id.trim()) || (typeof id === 'number' && Number.isFinite(id))
          ? 'id:' + id
          : undefined,
      name: typeof name === 'string' && name.trim() ? 'name:' + name : undefined,
    };
  }

  /** Snapshot the full feature collection used by overview maps, rankings and tables. */
  snapshotIndicatorAreas(features: any[]): string[] | undefined {
    const keys = new Set<string>();
    for (const feature of features) {
      const { id, name } = this.areaKeys(feature);
      const key = id ?? name;
      if (!key) return undefined;
      keys.add(key);
    }
    return [...keys];
  }

  private async checkIndicatorAreas(copies: Set<any>) {
    const section = copies.values().next().value;
    const { features, assertCurrent } = await this.privateAccess.readSpatialUnitFeatures(section);
    const readable = new Set<string>();
    for (const feature of features) {
      const { id, name } = this.areaKeys(feature);
      if (!id && !name) throw new Error('Ungültige Gebietskennung in der Datenantwort.');
      if (id) readable.add(id);
      if (name) readable.add(name);
    }
    // A legacy configuration without a complete snapshot can contain opaque chart images.
    const hasSnapshot = [...copies].every(
      (copy) => Array.isArray(copy.indicatorAreaKeys) && copy.indicatorAreaKeys.length > 0
    );
    const stillReadable =
      hasSnapshot &&
      [...copies].every((copy) => copy.indicatorAreaKeys.every((key: string) => readable.has(key)));
    return { section, assertCurrent, stillReadable, hasSnapshot };
  }

  /** Revalidate before reusing baked pages as a new preview or download. */
  async validateForDisplay(): Promise<() => void> {
    const revision = this.accessRevision;
    const sections = [
      ...this.getSectionsAsArray(),
      ...(this.selectedTemplate?.pages ?? []).map((page) => page.templateSection),
      ...(this.tempTemplate?.pages ?? []).map((page) => page.templateSection),
    ].filter((section) => section?.indicatorId);
    const indicatorSections = new Map<string, Set<any>>();
    for (const section of sections) {
      const key = JSON.stringify([section.indicatorId, section.spatialUnitName]);
      if (!indicatorSections.has(key)) indicatorSections.set(key, new Set());
      indicatorSections.get(key)!.add(section);
    }

    try {
      const checked = await Promise.all(
        Array.from(indicatorSections.values(), (copies) => this.checkIndicatorAreas(copies))
      );
      if (checked.length && revision !== this.accessRevision) {
        throw new Error('Der Berichtsinhalt hat sich während der Prüfung geändert.');
      }
      checked.forEach(({ assertCurrent }) => assertCurrent());

      for (const { section, stillReadable, hasSnapshot } of checked) {
        if (stillReadable) continue;
        this.discardIndicator(section.indicatorId, section.spatialUnitName);
        const name = section.indicatorName || section.indicatorId;
        const reason = hasSnapshot
          ? `Die räumlichen Freigaben für ${name} haben sich geändert.`
          : `Die enthaltenen Gebiete für ${name} konnten nicht geprüft werden.`;
        this.notifications.show(
          `${reason} Der Abschnitt wurde aus dem Bericht entfernt. Bitte den Indikator erneut hinzufügen.`
        );
      }

      const validatedRevision = this.accessRevision;
      return () => {
        if (validatedRevision !== this.accessRevision)
          throw new Error(
            'Der Berichtsinhalt hat sich geändert. Bitte den Vorgang erneut starten.'
          );
        checked.forEach(({ assertCurrent }) => assertCurrent());
      };
    } catch (error) {
      this.accessRevision++;
      const message =
        'Die aktuellen räumlichen Freigaben konnten nicht geprüft werden. Bitte versuchen Sie es erneut.';
      this.notifications.showError(message);
      throw new Error(message, { cause: error });
    }
  }

  private discardIndicator(id: string, spatialUnitName?: string): void {
    this.accessRevision++;
    const matches = (section: any) =>
      section?.indicatorId === id &&
      (spatialUnitName === undefined || section.spatialUnitName === spatialUnitName);
    const clearSection = (section) => {
      if (!matches(section)) return;
      const names = [
        ...(section.echartsRegisteredMapNames ?? []),
        ...(section.echartsMaps ?? []).map((map) => map.name),
      ];
      for (const name of names)
        echarts.registerMap(name, { type: 'FeatureCollection', features: [] } as any);
      delete section.echartsMaps;
      delete section.geoJSON;
      delete section.regionalReferenceValues;
      delete section.indicatorAreaKeys;
    };
    this.getSectionsAsArray().forEach(clearSection);
    const discardPages = (template) => {
      if (!template?.pages) return;
      for (let i = template.pages.length - 1; i >= 0; i--) {
        const page = template.pages[i];
        if (!matches(page.templateSection)) continue;
        clearSection(page.templateSection);
        delete page.generatedData;
        for (const element of page.pageElements ?? []) {
          element.leafletMap?.remove?.();
          delete element.leafletMap;
          for (const map of element.echartsMaps ?? []) {
            echarts.registerMap(map.name, { type: 'FeatureCollection', features: [] } as any);
          }
          delete element.tableData;
          delete element.echartsOptions;
          delete element.echartsMaps;
          delete element.src;
        }
        template.pages.splice(i, 1);
      }
    };
    discardPages(this.selectedTemplate);
    discardPages(this.tempTemplate);
    if (this.importConfig) {
      discardPages(this.importConfig);
      discardPages(this.importConfig.template);
      this.importConfig.templateSections.forEach(clearSection);
      this.importConfig.templateSections = this.importConfig.templateSections.filter(
        (section) => !matches(section)
      );
    }
    this.setValue({
      ...this.currentValue,
      sections: {
        indicators: this.templateSections.indicators.filter((section) => !matches(section)),
        georesources: this.templateSections.georesources.filter((section) => !matches(section)),
      },
    });
  }

  importConfig!: ImportData | undefined;
  workflowStateOptions = WorkflowState;

  default: ReportingData = {
    workflowState: WorkflowState.workflowSelect,
    selectedTemplateId: 0,
    sections: {
      indicators: [],
      georesources: [],
    },
  };

  generalSettings = {
    creator: 'M. Mustermann',
    commune: 'Testkommune',
    communeLogo: '',
    creationDate: this.getCurrentDate(),
    freeText: 'Text',
  };

  config: ConfigData;

  availableTemplateCategories = availableTemplateCategories;
  availableTemplates: TemplateData[] = availableTemplates;

  // THE actual template working on
  selectedTemplate!: any;

  // temp version of selected template, for indicator/poi preview while selecting
  tempTemplate!: any;

  private _reportingData$ = new BehaviorSubject<ReportingData>(this.default);

  // nach außen NUR Observable
  reportingData$: Observable<ReportingData> = this._reportingData$.asObservable();

  // Workflow state the user was in when the reporting modal was last closed mid-setup (any
  // state beyond workflowSelect). Reopening the modal always lands on workflowSelect again -
  // this is what lets workflow-select offer "continue previous setup" instead of silently
  // resuming it, while the actual setup data (sections, selectedTemplate, ...) stays untouched.
  private _pausedWorkflowState: WorkflowState | null = null;

  constructor() {
    this.privateAccess.invalidated$
      .pipe(takeUntilDestroyed(inject(DestroyRef)))
      .subscribe((id) => this.discardIndicator(id));
    this.config = {
      sectionContentControl: {
        baseMapSelect: {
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
        mapLegendBackgroundColor: 'rgba(255, 255, 255, 0.75)',
        showMapLabels: true,
        showRankingChartPerArea: true,
        showLineChartPerArea: true,
        showFreeText: true,
        showRankingMeanLine: true,
      },
      headerFooterControl: {
        showTitle: true,
        showSubtitle: true,
        showLogo: true,
        showFooterCreationInfo: true,
        showPageNumber: true,
      },
      sectionControl: {
        showOverviewSection_unclassified: true,
        showOverviewSection_classified: true,
        showBarchartOverview: true,
        showLinechartOverview: true,
        showBoxplotchartOverview: true,
        showAreaSpecific: true,
        showOverviewSection_reachability: true,
        showDatatable: true,
      },
    };

    for (const template of this.availableTemplates) {
      this.iteratePageElements(template, function (page, pageElement) {
        pageElement.isPlaceholder =
          pageElement.type.includes('footerCreationInfo-') ||
          pageElement.type.includes('pageNumber-') ||
          pageElement.type === 'textInput'
            ? false
            : true;
      });
    }

    for (const template of this.availableTemplates) {
      for (const page of template.pages) {
        for (const el of page.pageElements) {
          el.isPlaceholder =
            el.type.includes('footerCreationInfo-') ||
            el.type.includes('pageNumber-') ||
            el.type === 'textInput'
              ? false
              : true;
        }
      }
    }

    this.changeSelectedTemplate(this.default.selectedTemplateId);
  }

  triggerConfigImport(config: ImportData) {
    this.importConfig = config;
    this.changeWorkflowState(this.workflowStateOptions.reportingOverview);
  }

  configImportExists(): boolean {
    if (this.importConfig) return true;

    return false;
  }

  // shared by bakeInCustomInfo/bakeInCustomInfoToClone/bakeInCustomInfoToClonePage -- only the
  // page-number text differs between them (see each caller), everything else about baking in
  // the commune/creator/free-text settings is identical
  private bakeInCustomInfoForElement(el: any) {
    if (el.type.includes('footerCreationInfo-')) {
      el.text =
        'Erstellt am ' +
        this.generalSettings.creationDate +
        ' von ' +
        this.generalSettings.creator +
        ', ' +
        this.generalSettings.commune;
    }
    if (el.type === 'textInput') {
      el.text = this.generalSettings.freeText;
    }
  }

  bakeInCustomInfo() {
    // update selected template with general settings
    for (const [idx, page] of this.selectedTemplate.pages.entries()) {
      for (const el of page.pageElements) {
        this.bakeInCustomInfoForElement(el);

        // page number is generated by html expression, but we update if anyway for consistency
        if (el.type.includes('pageNumber-')) {
          el.placeholderText = 'Seite ' + this.getPageNumber(idx);
        }
      }
    }
  }

  setTemplateSectionsFromConfig(config: ImportData) {
    // templateSections is a flat array of mixed indicator/POI section objects (see
    // getSectionsAsArray, which produces it on export) -- split back out by which
    // id each section carries, the same distinction removeIndicatorSection/
    // removeGeoresourcesSection use.
    const indicators = (config.templateSections as any[]).filter(
      (section: any) => !!section.indicatorId
    );
    const georesources = (config.templateSections as any[]).filter(
      (section: any) => !!section.georesourceId
    );
    this.setValue({
      ...this._reportingData$.value,
      sections: { indicators, georesources },
    });
  }

  bakeInCustomInfoToClone() {
    // update selected template with general settings
    for (const [idx, page] of this.clonedTemplate.pages.entries()) {
      for (const el of page.pageElements) {
        this.bakeInCustomInfoForElement(el);

        // page number is generated by html expression, but we update if anyway for consistency
        if (el.type.includes('pageNumber-')) {
          el.placeholderText = 'Seite ' + this.getPageNumber(idx);
        }
      }
    }
  }

  getSectionsAsArray(): any[] {
    return [
      ...this._reportingData$.value.sections.georesources,
      ...this._reportingData$.value.sections.indicators,
    ];
  }

  bakeInCustomInfoToClonePage(page, index) {
    for (const el of page.pageElements) {
      this.bakeInCustomInfoForElement(el);

      // this page is a standalone clone not yet inserted into selectedTemplate.pages, so
      // getPageNumber() (which looks the page up by position there) isn't usable here
      if (el.type.includes('pageNumber-')) {
        el.placeholderText = 'Seite ' + (index + 1);
      }
    }

    return page;
  }

  // `pages` defaults to the working template's pages, but callers operating on a different
  // pages array (e.g. indicator-add's clonedTemplate.pages) can pass their own.
  getPageNumber(index, pages = this.selectedTemplate.pages) {
    let pageNumber = 1;
    for (let i = 0; i < index; i++) {
      if (this.showThisPage(pages[i], pages)) {
        pageNumber++;
      }
    }
    return pageNumber;
  }

  showThisPage(page, pages = this.selectedTemplate.pages) {
    if (page.hidden) {
      return false;
    }

    let pageWillBeShown = false;
    for (const visiblePage of this.filterPagesToShow(pages)) {
      // compare by id, not reference: `pages` elements can get spliced out/in (e.g. datatable
      // continuation pages), which would silently break a reference-equality check
      if (visiblePage.id == page.id) {
        pageWillBeShown = true;
      }
    }
    return pageWillBeShown;
  }

  filterPagesToShow(pages = this.selectedTemplate.pages) {
    const pagesToShow: any[] = [];
    let skipNextPage = false;
    for (let i = 0; i < pages.length; i++) {
      const page = pages[i];
      if (this.pageContainsDatatable(i, pages)) {
        pagesToShow.push(page);
        skipNextPage = false;
      } else {
        if (skipNextPage == false) {
          pagesToShow.push(page);
          skipNextPage = true;
        } else {
          skipNextPage = false;
        }
      }
    }
    return pagesToShow;
  }

  pageContainsDatatable(pageID, pages = this.selectedTemplate.pages) {
    const page = pages[pageID];
    let pageContainsDatatable = false;
    for (const pageElement of page.pageElements) {
      if (pageElement.type == 'datatable') {
        pageContainsDatatable = true;
      }
    }
    return pageContainsDatatable;
  }

  iteratePageElements(template, functionToExecute) {
    for (const page of template.pages) {
      for (const pageElement of page.pageElements) {
        functionToExecute(page, pageElement);
      }
    }
  }

  /**
   * reads a file chosen by the user
   * @returns {string} file content
   */
  readSingleFile(e) {
    const srcElement = e.srcElement;
    const file = e.target.files[0];
    if (!file) {
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content: any = reader.result as string;

      if (srcElement.id === 'reporting-load-commune-logo-button') {
        this.generalSettings.communeLogo = content;
        // set isPlaceholder to false
        for (const template of this.availableTemplates) {
          this.iteratePageElements(template, function (page, pageElement) {
            if (pageElement.type.includes('communeLogo-')) {
              pageElement.isPlaceholder = false;
              pageElement.src = content;
            }
          });
        }

        // `selectedTemplate` is a structuredClone taken when the template was selected, so it
        // doesn't share references with `availableTemplates` above - update it too, otherwise
        // the already-open template preview keeps showing the placeholder until the user
        // re-selects a template (which re-clones from availableTemplates).
        if (this.selectedTemplate) {
          this.iteratePageElements(this.selectedTemplate, function (page, pageElement) {
            if (pageElement.type.includes('communeLogo-')) {
              pageElement.isPlaceholder = false;
              pageElement.src = content;
            }
          });
        }
      }
    };
    reader.readAsDataURL(file);
  }

  setValue(val: ReportingData) {
    this._reportingData$.next(val);
  }

  changeWorkflowState(state: WorkflowState) {
    this.setValue({ ...this._reportingData$.value, workflowState: state });
  }

  get hasPausedSetup(): boolean {
    return this._pausedWorkflowState !== null;
  }

  // Called when the reporting modal is (re)opened without an active background generation:
  // remembers where the user was (if anywhere beyond workflowSelect) and resets to
  // workflowSelect so the modal always opens there.
  pauseCurrentSetupAndGoToWorkflowSelect() {
    if (this.currentWorkflowState !== WorkflowState.workflowSelect) {
      this._pausedWorkflowState = this.currentWorkflowState;
    }
    this.changeWorkflowState(WorkflowState.workflowSelect);
  }

  resumePausedSetup() {
    if (this._pausedWorkflowState !== null) {
      this.changeWorkflowState(this._pausedWorkflowState);
      this._pausedWorkflowState = null;
    }
  }

  changeSelectedTemplate(templateId: number) {
    this.setValue({ ...this._reportingData$.value, selectedTemplateId: templateId });
    this.selectedTemplate = structuredClone(
      this.availableTemplates[this._reportingData$.value.selectedTemplateId]
    );
  }

  resetAll() {
    this.setValue({
      ...this._reportingData$.value,
      selectedTemplateId: 0,
      sections: {
        indicators: [],
        georesources: [],
      },
    });

    this.resetTemplateClone();
    this.importConfig = undefined;
  }

  resetTemplateClone() {
    this.tempTemplate = structuredClone(
      this.availableTemplates[this._reportingData$.value.selectedTemplateId]
    );

    this.bakeInCustomInfoToClone();
  }

  get currentValue(): ReportingData {
    return this._reportingData$.value;
  }

  get currentWorkflowState(): WorkflowState {
    return this._reportingData$.value.workflowState;
  }

  get workingTemplate(): any {
    return this.selectedTemplate;
  }

  get clonedTemplate(): any {
    return this.tempTemplate;
  }

  // Assigns unique ids to pages spliced into clonedTemplate.pages while a section is being
  // configured (continuation pages etc.) - only needs to be unique within that one workflow,
  // which is why it resets to 1 per indicator-add.component.ts's reset().
  private templatePageIdCounter = 1;

  nextTemplatePageId(): number {
    return this.templatePageIdCounter++;
  }

  resetTemplatePageIdCounter(): void {
    this.templatePageIdCounter = 1;
  }

  get templateSections(): SectionData {
    return this._reportingData$.value.sections;
  }

  getTemplatePagesForReinsert() {
    return structuredClone(this.selectedTemplate.pages);
  }

  getAreaSpecificPageClone(pageIndex: number): any {
    let page = structuredClone(
      this.availableTemplates[this._reportingData$.value.selectedTemplateId].pages[pageIndex]
    );
    page = this.bakeInCustomInfoToClonePage(page, pageIndex);
    return page;
  }

  getDatatablePageClone(): any {
    let page = structuredClone(
      this.availableTemplates[this._reportingData$.value.selectedTemplateId].pages.at(-1)
    );
    page = this.bakeInCustomInfoToClonePage(page, 0);
    return page;
  }

  // Format: YYYY-MM-DD
  getCurrentDate() {
    let now = new Date();
    const offset = now.getTimezoneOffset();
    now = new Date(now.getTime() - offset * 60 * 1000);
    return now.toISOString().split('T')[0];
  }

  addIndicatorSection(indicatorData) {
    // Preserve the actual DM markers alongside cached/importable report pages.
    // No client provenance or permission decision is synthesized here.
    const selected = this.clonedTemplate?.pages?.find(
      (page) => page.templateSection?.indicatorId === indicatorData.indicatorId
    )?.templateSection;
    if (selected?.applicableSpatialUnits)
      indicatorData.applicableSpatialUnits = selected.applicableSpatialUnits;
    const newSectionVal: SectionData = {
      indicators: [...this._reportingData$.value.sections.indicators, indicatorData],
      georesources: this._reportingData$.value.sections.georesources,
    };
    this.setValue({ ...this._reportingData$.value, sections: newSectionVal });

    // remove placeholder pages if exist
    this.selectedTemplate.pages = this.selectedTemplate.pages.filter((page) => {
      if (Object.prototype.hasOwnProperty.call(page, 'templateSection')) {
        return Object.prototype.hasOwnProperty.call(page.templateSection, 'indicatorName');
      } else {
        return false;
      }
    });

    // append new section to array
    this.selectedTemplate.pages.push(...this.clonedTemplate.pages);
  }

  addPoiSection(geoData) {
    const newSectionVal: SectionData = {
      indicators: this._reportingData$.value.sections.indicators,
      georesources: [...this._reportingData$.value.sections.georesources, geoData],
    };
    this.setValue({ ...this._reportingData$.value, sections: newSectionVal });

    // remove placeholder pages if exist
    this.selectedTemplate.pages = this.selectedTemplate.pages.filter((page) => {
      if (Object.prototype.hasOwnProperty.call(page, 'templateSection')) {
        return Object.prototype.hasOwnProperty.call(page.templateSection, 'poiLayerName');
      } else {
        return false;
      }
    });

    // append new section to array
    this.selectedTemplate.pages.push(...this.clonedTemplate.pages);
  }

  removeGeoresourcesSection(georesourceId) {
    // remove from sections
    const newSectionVal: SectionData = {
      indicators: this._reportingData$.value.sections.indicators,
      georesources: this._reportingData$.value.sections.georesources.filter(
        (e) => e.georesourceId != georesourceId
      ),
    };

    this.setValue({ ...this._reportingData$.value, sections: newSectionVal });

    // remove from template
    this.selectedTemplate.pages = this.selectedTemplate.pages.filter(
      (e) => e.templateSection.georesourceId != georesourceId
    );

    if (this.selectedTemplate.pages.length == 0) this.resetSelectedTemplate();
  }

  removeIndicatorSection(indicatorId) {
    // remove from sections
    const newSectionVal: SectionData = {
      indicators: this._reportingData$.value.sections.indicators.filter(
        (e) => e.indicatorId != indicatorId
      ),
      georesources: this._reportingData$.value.sections.georesources,
    };

    this.setValue({ ...this._reportingData$.value, sections: newSectionVal });

    // remove from template
    this.selectedTemplate.pages = this.selectedTemplate.pages.filter(
      (e) => e.templateSection.indicatorId != indicatorId
    );

    if (this.selectedTemplate.pages.length == 0) this.resetSelectedTemplate();
  }

  resetSelectedTemplate() {
    this.selectedTemplate = structuredClone(
      this.availableTemplates[this._reportingData$.value.selectedTemplateId]
    );
    this.bakeInCustomInfo();
  }
}
