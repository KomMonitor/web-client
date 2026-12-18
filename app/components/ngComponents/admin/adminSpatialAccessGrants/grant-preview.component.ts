import {
  ChangeDetectionStrategy,
  Component,
  Input,
  OnDestroy,
  computed,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import { TranslateModule } from '@ngx-translate/core';
import {
  SpatialAccessGrantEffectiveType,
  SpatialUnitOverviewType,
} from 'models/data-management-api';
import {
  GrantMapGeometryError,
  SpatialAccessGrantApiService,
  SpatialAccessGrantMapArea,
} from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { GrantArea } from './spatial-access-grants.port';
import { SpatialAccessGrantMapComponent } from './spatial-access-grant-map.component';

@Component({
  selector: 'app-grant-preview',
  standalone: true,
  imports: [FormsModule, TranslateModule, SpatialAccessGrantMapComponent],
  templateUrl: './grant-preview.component.html',
  styleUrl: './grant-preview.component.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GrantPreviewComponent implements OnDestroy {
  @Input() units: readonly SpatialUnitOverviewType[] = [];
  @Input() groups: readonly GrantArea[] = [];
  private readonly api = inject(SpatialAccessGrantApiService);
  readonly spatialUnitId = signal('');
  readonly organizationalUnitId = signal('');
  readonly loading = signal(false);
  readonly result = signal<SpatialAccessGrantEffectiveType | null>(null);
  readonly areas = signal<readonly SpatialAccessGrantMapArea[]>([]);
  readonly error = signal('');
  readonly mapError = signal('');
  readonly highlighted = computed(() => {
    const result = this.result();
    if (result?.resultType === 'UNBESCHRAENKT') return this.areas().map((area) => area.id);
    return result?.resultType === 'TEILMENGE' ? (result.featureIds ?? []) : [];
  });
  readonly count = computed(() =>
    this.result()?.resultType === 'TEILMENGE'
      ? (this.result()?.featureIds?.length ?? 0)
      : this.highlighted().length
  );
  private request = 0;

  select(unitId: string, groupId: string): void {
    this.request++;
    this.spatialUnitId.set(unitId);
    this.organizationalUnitId.set(groupId);
    this.clear();
    this.loading.set(false);
  }

  private clear(): void {
    this.result.set(null);
    this.areas.set([]);
    this.error.set('');
    this.mapError.set('');
  }

  async load(): Promise<void> {
    const unitId = this.spatialUnitId();
    const groupId = this.organizationalUnitId();
    if (
      !this.units.some((unit) => unit.spatialUnitId === unitId) ||
      !this.groups.some((group) => group.id === groupId)
    )
      return;
    const request = ++this.request;
    this.clear();
    this.loading.set(true);
    try {
      const result = await this.api.getEffectiveGrant(unitId, groupId);
      if (request !== this.request) return;
      this.result.set(result);
      if (result.resultType !== 'KEIN_LESERECHT') {
        try {
          const areas = await this.api.getMapAreas(unitId);
          if (request === this.request) this.areas.set(areas);
        } catch (error) {
          if (request === this.request) {
            this.mapError.set(
              error instanceof GrantMapGeometryError
                ? `PREVIEW_MAP_${error.reason.toUpperCase()}`
                : 'PREVIEW_MAP_FAILED'
            );
          }
        }
      }
    } catch (error) {
      if (request === this.request) {
        const status = (error as { status?: number })?.status;
        this.error.set(
          status === 403
            ? 'PREVIEW_FORBIDDEN'
            : status === 404
              ? 'PREVIEW_NOT_FOUND'
              : status === 400
                ? 'PREVIEW_BAD_REQUEST'
                : 'PREVIEW_FAILED'
        );
      }
    } finally {
      if (request === this.request) this.loading.set(false);
    }
  }

  ngOnDestroy(): void {
    this.request++;
  }
}
