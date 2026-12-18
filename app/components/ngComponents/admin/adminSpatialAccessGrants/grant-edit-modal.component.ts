import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  Input,
  OnDestroy,
  OnInit,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { SpatialUnitOverviewType } from 'models/data-management-api';
import { DualListBoxComponent } from '../../customElements/dual-list-box/dual-list-box.component';
import {
  GrantArea,
  GrantInput,
  GrantOverview,
  SpatialAccessGrantsPort,
} from './spatial-access-grants.port';
import { grantErrorKey, retainOptions } from './grant-options';
import { GrantDualListAccessibilityDirective } from './grant-dual-list-accessibility.directive';
import { GrantAssignmentStatusComponent } from './grant-assignment-status.component';
import { SpatialAccessGrantMapComponent } from './spatial-access-grant-map.component';
import {
  GrantMapGeometryError,
  SpatialAccessGrantApiService,
  SpatialAccessGrantMapArea,
} from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { GrantMapLabel, useGrantMapText } from './grant-map-labels';

@Component({
  selector: 'app-grant-edit-modal',
  standalone: true,
  imports: [
    FormsModule,
    TranslateModule,
    DualListBoxComponent,
    GrantDualListAccessibilityDirective,
    GrantAssignmentStatusComponent,
    SpatialAccessGrantMapComponent,
  ],
  templateUrl: './grant-edit-modal.component.html',
  styleUrl: './grant-edit-modal.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GrantEditModalComponent implements OnInit, OnDestroy {
  private readonly modal = inject(NgbActiveModal);
  private readonly translate = inject(TranslateService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  private readonly api = inject(SpatialAccessGrantApiService);
  readonly mapText = useGrantMapText();
  readonly mapAreas = signal<readonly SpatialAccessGrantMapArea[]>([]);
  readonly referenceMapAreas = signal<readonly SpatialAccessGrantMapArea[]>([]);
  readonly mapLoading = signal(false);
  readonly referenceMapLoading = signal(false);
  readonly mapError = signal<GrantMapLabel | ''>('');
  readonly referenceMapError = signal<GrantMapLabel | ''>('');
  private mapRequest = 0;
  private referenceMapRequest = 0;
  @Input() port!: SpatialAccessGrantsPort;
  @Input() grant?: GrantOverview;
  @Input() units: readonly SpatialUnitOverviewType[] = [];
  @Input() referenceUnits: readonly SpatialUnitOverviewType[] = [];
  @Input() groups: readonly GrantArea[] = [];
  @Input() georesources: readonly GrantArea[] = [];
  spatialUnitId = '';
  organizationalUnitId = '';
  name = '';
  mode: 'list' | 'reference' = 'list';
  referenceSpatialUnitId = '';
  referenceFeatureId = '';
  referenceAreas: readonly GrantArea[] = [];
  readonly referenceLoading = signal(false);
  readonly referenceFailed = signal(false);
  areaData = { items: [] as GrantArea[], selectedItems: [] as GrantArea[] };
  geoData = { items: [] as GrantArea[], selectedItems: [] as GrantArea[] };
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly invalid = signal(false);
  readonly areaFailed = signal(false);
  readonly error = signal('');
  private request = 0;
  private referenceRequest = 0;

  get mapSelection(): readonly string[] {
    return this.areaData.selectedItems.map((area) => area.id);
  }

  get mapHighlight(): readonly string[] {
    return this.mode === 'reference' && this.grant?.referenceSpatialUnitId
      ? this.grant.featureIds
      : [];
  }

  get mapReference(): SpatialAccessGrantMapArea | null {
    return this.referenceMapAreas().find((area) => area.id === this.referenceFeatureId) ?? null;
  }

  get activeMapError(): GrantMapLabel | '' {
    return (
      this.mapError() ||
      (this.mode === 'reference'
        ? this.referenceMapError() ||
          (this.referenceFeatureId && !this.referenceMapLoading() && !this.mapReference
            ? 'missingReference'
            : '')
        : '')
    );
  }

  async loadMapAreas(): Promise<void> {
    const request = ++this.mapRequest;
    this.mapAreas.set([]);
    this.mapError.set('');
    this.mapLoading.set(false);
    if (!this.spatialUnitId) return;
    this.mapLoading.set(true);
    try {
      const areas = await this.api.getMapAreas(this.spatialUnitId);
      if (request === this.mapRequest) this.mapAreas.set(areas);
    } catch (error) {
      if (request === this.mapRequest) this.mapError.set(this.mapFailure(error));
    } finally {
      if (request === this.mapRequest) this.mapLoading.set(false);
    }
  }

  async loadReferenceMapAreas(): Promise<void> {
    const request = ++this.referenceMapRequest;
    this.referenceMapAreas.set([]);
    this.referenceMapError.set('');
    this.referenceMapLoading.set(false);
    if (!this.referenceSpatialUnitId) return;
    this.referenceMapLoading.set(true);
    try {
      const areas = await this.api.getMapAreas(this.referenceSpatialUnitId);
      if (request === this.referenceMapRequest) this.referenceMapAreas.set(areas);
    } catch (error) {
      if (request === this.referenceMapRequest) this.referenceMapError.set(this.mapFailure(error));
    } finally {
      if (request === this.referenceMapRequest) this.referenceMapLoading.set(false);
    }
  }

  private mapFailure(error: unknown): GrantMapLabel {
    return error instanceof GrantMapGeometryError
      ? error.reason
      : (error as { status?: number })?.status === 400
        ? 'crs'
        : 'failed';
  }

  retryMap(): void {
    void this.loadMapAreas();
    if (this.mode === 'reference') void this.loadReferenceMapAreas();
  }

  toggleMapArea(id: string): void {
    if (this.mode === 'reference' || this.saving() || this.loading()) return;
    const area = this.areaData.items.find((item) => item.id === id);
    if (!area) return;
    this.selectAreas(
      this.areaData.selectedItems.some((item) => item.id === id)
        ? this.areaData.selectedItems.filter((item) => item.id !== id)
        : [...this.areaData.selectedItems, area]
    );
  }

  get availableReferenceUnits(): readonly SpatialUnitOverviewType[] {
    return this.referenceUnits.filter((unit) => unit.spatialUnitId !== this.spatialUnitId);
  }

  get retainedReferenceUnit(): string | undefined {
    return this.referenceSpatialUnitId === this.grant?.referenceSpatialUnitId &&
      !this.availableReferenceUnits.some(
        (unit) => unit.spatialUnitId === this.referenceSpatialUnitId
      )
      ? this.referenceSpatialUnitId
      : undefined;
  }

  get computedAreas(): readonly GrantArea[] {
    return (this.grant?.featureIds ?? []).map(
      (id) => this.areaData.items.find((area) => area.id === id) ?? { id, name: id }
    );
  }

  ngOnInit(): void {
    this.spatialUnitId = this.grant?.spatialUnitId ?? this.units[0]?.spatialUnitId ?? '';
    this.organizationalUnitId = this.grant?.organizationalUnitId ?? '';
    this.name = this.grant?.name ?? '';
    this.mode = this.grant?.referenceSpatialUnitId ? 'reference' : 'list';
    this.referenceSpatialUnitId = this.grant?.referenceSpatialUnitId ?? '';
    this.referenceFeatureId = this.grant?.referenceFeatureId ?? '';
    if (
      this.organizationalUnitId &&
      !this.groups.some((group) => group.id === this.organizationalUnitId)
    ) {
      this.groups = [
        ...this.groups,
        {
          id: this.organizationalUnitId,
          name: `${this.text('UNKNOWN_GROUP')} (${this.organizationalUnitId})`,
        },
      ];
    }
    this.geoData = retainOptions(
      this.georesources,
      this.grant?.georesourceIds ?? [],
      this.text('UNKNOWN_GEORESOURCE')
    );
    void this.loadAreas();
    if (this.referenceSpatialUnitId) void this.loadReferenceAreas();
  }

  ngOnDestroy(): void {
    this.request++;
    this.referenceRequest++;
    this.mapRequest++;
    this.referenceMapRequest++;
  }

  async changeTarget(): Promise<void> {
    if (this.referenceSpatialUnitId === this.spatialUnitId) {
      this.referenceSpatialUnitId = '';
      await this.changeReferenceUnit();
    }
    await this.loadAreas();
  }

  async changeReferenceUnit(): Promise<void> {
    this.referenceFeatureId = '';
    await this.loadReferenceAreas();
  }

  async loadReferenceAreas(): Promise<void> {
    void this.loadReferenceMapAreas();
    const version = ++this.referenceRequest;
    this.referenceAreas = [];
    this.referenceFailed.set(false);
    this.referenceLoading.set(false);
    if (!this.referenceSpatialUnitId) return;
    const saved =
      this.referenceSpatialUnitId === this.grant?.referenceSpatialUnitId
        ? [this.grant.referenceFeatureId!]
        : [];
    this.referenceAreas = retainOptions([], saved, this.text('UNKNOWN_AREA')).items;
    this.referenceLoading.set(true);
    try {
      const areas = await this.port.loadAreas(this.referenceSpatialUnitId);
      if (version === this.referenceRequest)
        this.referenceAreas = retainOptions(areas, saved, this.text('UNKNOWN_AREA')).items;
    } catch {
      if (version === this.referenceRequest) this.referenceFailed.set(true);
    } finally {
      if (version === this.referenceRequest) this.referenceLoading.set(false);
    }
  }

  private validReference(): boolean {
    const retained =
      this.referenceSpatialUnitId === this.grant?.referenceSpatialUnitId &&
      this.referenceFeatureId === this.grant?.referenceFeatureId;
    return (
      !!this.referenceSpatialUnitId &&
      !!this.referenceFeatureId &&
      this.referenceSpatialUnitId !== this.spatialUnitId &&
      (retained ||
        (!this.referenceFailed() &&
          this.availableReferenceUnits.some(
            (unit) => unit.spatialUnitId === this.referenceSpatialUnitId
          ) &&
          this.referenceAreas.some((area) => area.id === this.referenceFeatureId)))
    );
  }

  async loadAreas(): Promise<void> {
    void this.loadMapAreas();
    const version = ++this.request;
    const saved = this.grant?.spatialUnitId === this.spatialUnitId ? this.grant.featureIds : [];
    this.areaData = retainOptions([], saved, this.text('UNKNOWN_AREA'));
    this.areaFailed.set(false);
    this.loading.set(false);
    if (!this.spatialUnitId) return;
    this.loading.set(true);
    try {
      const areas = await this.port.loadAreas(this.spatialUnitId);
      if (version === this.request)
        this.areaData = retainOptions(areas, saved, this.text('UNKNOWN_AREA'));
    } catch {
      if (version === this.request) this.areaFailed.set(true);
    } finally {
      if (version === this.request) this.loading.set(false);
    }
  }

  selectAreas(items: GrantArea[]): void {
    this.areaData = { ...this.areaData, selectedItems: [...items] };
  }
  selectGeoresources(items: GrantArea[]): void {
    this.geoData.selectedItems = [...items];
  }

  async save(): Promise<void> {
    if (this.saving() || this.loading() || (this.mode === 'reference' && this.referenceLoading()))
      return;
    this.invalid.set(false);
    this.error.set('');
    const unit = this.units.find((entry) => entry.spatialUnitId === this.spatialUnitId);
    if (
      !this.name.trim() ||
      !this.organizationalUnitId ||
      !unit ||
      !this.port.canManage(unit) ||
      !this.groups.some((group) => group.id === this.organizationalUnitId) ||
      (this.mode === 'reference' && !this.validReference())
    ) {
      this.invalid.set(true);
      this.element.nativeElement
        .querySelector<HTMLElement>(
          !this.name.trim()
            ? '#grant-name'
            : !this.organizationalUnitId
              ? '#grant-group'
              : !this.referenceSpatialUnitId
                ? '#grant-reference-unit'
                : '#grant-reference-area'
        )
        ?.focus();
      return;
    }
    const input: GrantInput = {
      spatialUnitId: this.grant?.spatialUnitId ?? this.spatialUnitId,
      organizationalUnitId: this.organizationalUnitId,
      name: this.name.trim(),
      georesourceIds: [...new Set(this.geoData.selectedItems.map((item) => item.id))],
      ...(this.mode === 'reference'
        ? {
            referenceSpatialUnitId: this.referenceSpatialUnitId,
            referenceFeatureId: this.referenceFeatureId,
          }
        : { featureIds: [...new Set(this.areaData.selectedItems.map((item) => item.id))] }),
    };
    this.saving.set(true);
    try {
      if (this.grant) await this.port.update(this.grant.id, input);
      else await this.port.create(input);
      this.modal.close(true);
    } catch (failure) {
      const error = grantErrorKey(failure);
      this.error.set(error.message ?? this.text(error.key));
    } finally {
      this.saving.set(false);
    }
  }

  cancel(): void {
    if (!this.saving()) this.modal.dismiss('cancel');
  }
  private text(key: string): string {
    return this.translate.instant(`ADMIN_SPATIAL_ACCESS_GRANTS.${key}`);
  }
}
