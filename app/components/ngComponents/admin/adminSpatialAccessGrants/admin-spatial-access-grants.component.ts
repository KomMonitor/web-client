import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { SpatialUnitMetadataStoreService } from 'services/spatial-unit-metadata-store-service/spatial-unit-metadata-store.service';
import { GeoresourceMetadataStoreService } from 'services/georesource-metadata-store-service/georesource-metadata-store.service';
import { MODAL_CONFIRM, MODAL_WIDE } from 'util/modal-presets';
import { AdminContentViewComponent } from '../admin-content-view/admin-content-view.component';
import { AdminModalService } from '../adminShared/modal/admin-modal.service';
import { GrantEditModalComponent } from './grant-edit-modal.component';
import { GrantDeleteModalComponent } from './grant-delete-modal.component';
import { groupOptions } from './grant-options';
import { GrantOverview, SPATIAL_ACCESS_GRANTS } from './spatial-access-grants.port';
import { GrantAssignmentStatusComponent } from './grant-assignment-status.component';
import { SpatialAccessGrantsAdapter } from './spatial-access-grants.adapter';
import { GrantPreviewComponent } from './grant-preview.component';

@Component({
  selector: 'app-admin-spatial-access-grants',
  standalone: true,
  imports: [
    FormsModule,
    TranslateModule,
    AdminContentViewComponent,
    GrantAssignmentStatusComponent,
    GrantPreviewComponent,
  ],
  providers: [{ provide: SPATIAL_ACCESS_GRANTS, useClass: SpatialAccessGrantsAdapter }],
  templateUrl: './admin-spatial-access-grants.component.html',
  styleUrls: ['./admin-spatial-access-grants.component.scss'],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminSpatialAccessGrantsComponent implements OnInit {
  readonly port = inject(SPATIAL_ACCESS_GRANTS, { optional: true });
  private readonly spatial = inject(SpatialUnitMetadataStoreService);
  private readonly georesources = inject(GeoresourceMetadataStoreService);
  private readonly access = inject(AccessControlService);
  private readonly modals = inject(AdminModalService);
  readonly spatialFilter = signal('');
  readonly groupFilter = signal('');
  readonly readFailed = signal(false);
  readonly units = computed(() => this.spatial.availableSpatialUnits);
  readonly groups = computed(() => groupOptions(this.access.accessControl));
  readonly manageableUnits = computed(() =>
    this.units().filter((unit) => this.port?.canManage(unit))
  );
  readonly grants = computed(() =>
    (this.readFailed() ? [] : (this.port?.grants() ?? [])).filter(
      (grant) =>
        (!this.spatialFilter() || grant.spatialUnitId === this.spatialFilter()) &&
        (!this.groupFilter() || grant.organizationalUnitId === this.groupFilter())
    )
  );

  ngOnInit(): void {
    void this.reload();
  }

  async reload(): Promise<void> {
    this.readFailed.set(false);
    try {
      await this.port?.reload({
        spatialUnitId: this.spatialFilter() || undefined,
        organizationalUnitId: this.groupFilter() || undefined,
      });
    } catch {
      this.readFailed.set(true);
    }
  }

  canManage(grant: GrantOverview): boolean {
    const unit = this.units().find((entry) => entry.spatialUnitId === grant.spatialUnitId);
    return !!unit && !!this.port?.canManage(unit);
  }

  unitName(id: string): string {
    return this.units().find((entry) => entry.spatialUnitId === id)?.spatialUnitLevel ?? id;
  }

  groupName(id: string): string {
    return this.groups().find((entry) => entry.id === id)?.name ?? id;
  }

  async edit(grant?: GrantOverview): Promise<void> {
    if (!this.port || (grant ? !this.canManage(grant) : !this.manageableUnits().length)) return;
    await this.modals.open(GrantEditModalComponent, MODAL_WIDE, {
      port: this.port,
      grant,
      units: this.manageableUnits(),
      referenceUnits: this.units(),
      groups: this.groups(),
      georesources: this.georesources.availableGeoresources.map((geo) => ({
        id: geo.georesourceId,
        name: `${geo.datasetName} (${geo.georesourceId})`,
      })),
    });
  }

  async remove(grant: GrantOverview): Promise<void> {
    if (!this.port || !this.canManage(grant)) return;
    await this.modals.open(GrantDeleteModalComponent, MODAL_CONFIRM, { port: this.port, grant });
  }
}
