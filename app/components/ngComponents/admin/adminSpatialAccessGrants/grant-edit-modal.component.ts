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

@Component({
  selector: 'app-grant-edit-modal',
  standalone: true,
  imports: [
    FormsModule,
    TranslateModule,
    DualListBoxComponent,
    GrantDualListAccessibilityDirective,
  ],
  templateUrl: './grant-edit-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GrantEditModalComponent implements OnInit, OnDestroy {
  private readonly modal = inject(NgbActiveModal);
  private readonly translate = inject(TranslateService);
  private readonly element = inject<ElementRef<HTMLElement>>(ElementRef);
  @Input() port!: SpatialAccessGrantsPort;
  @Input() grant?: GrantOverview;
  @Input() units: readonly SpatialUnitOverviewType[] = [];
  @Input() groups: readonly GrantArea[] = [];
  @Input() georesources: readonly GrantArea[] = [];
  spatialUnitId = '';
  organizationalUnitId = '';
  name = '';
  areaData = { items: [] as GrantArea[], selectedItems: [] as GrantArea[] };
  geoData = { items: [] as GrantArea[], selectedItems: [] as GrantArea[] };
  readonly loading = signal(false);
  readonly saving = signal(false);
  readonly invalid = signal(false);
  readonly areaFailed = signal(false);
  readonly error = signal('');
  private request = 0;

  ngOnInit(): void {
    this.spatialUnitId = this.grant?.spatialUnitId ?? this.units[0]?.spatialUnitId ?? '';
    this.organizationalUnitId = this.grant?.organizationalUnitId ?? '';
    this.name = this.grant?.name ?? '';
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
  }

  ngOnDestroy(): void {
    this.request++;
  }

  async loadAreas(): Promise<void> {
    const version = ++this.request;
    const saved = this.grant?.spatialUnitId === this.spatialUnitId ? this.grant.featureIds : [];
    this.areaData = retainOptions([], saved, this.text('UNKNOWN_AREA'));
    this.areaFailed.set(false);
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
    this.areaData.selectedItems = [...items];
  }
  selectGeoresources(items: GrantArea[]): void {
    this.geoData.selectedItems = [...items];
  }

  async save(): Promise<void> {
    if (this.saving() || this.loading()) return;
    this.invalid.set(false);
    this.error.set('');
    const unit = this.units.find((entry) => entry.spatialUnitId === this.spatialUnitId);
    if (
      !this.name.trim() ||
      !this.organizationalUnitId ||
      !unit ||
      !this.port.canManage(unit) ||
      !this.groups.some((group) => group.id === this.organizationalUnitId)
    ) {
      this.invalid.set(true);
      this.element.nativeElement
        .querySelector<HTMLElement>(!this.name.trim() ? '#grant-name' : '#grant-group')
        ?.focus();
      return;
    }
    const input: GrantInput = {
      spatialUnitId: this.grant?.spatialUnitId ?? this.spatialUnitId,
      organizationalUnitId: this.organizationalUnitId,
      name: this.name.trim(),
      georesourceIds: [...new Set(this.geoData.selectedItems.map((item) => item.id))],
      // Boundary-reference editing is delivered by G5. Never silently convert an existing reference.
      ...(this.grant?.referenceSpatialUnitId
        ? {
            referenceSpatialUnitId: this.grant.referenceSpatialUnitId,
            referenceFeatureId: this.grant.referenceFeatureId,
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
