import { ChangeDetectionStrategy, Component, Input, inject, signal } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { TranslateModule, TranslateService } from '@ngx-translate/core';
import { GrantOverview, SpatialAccessGrantsPort } from './spatial-access-grants.port';
import { grantErrorKey } from './grant-options';

@Component({
  selector: 'app-grant-delete-modal',
  standalone: true,
  imports: [TranslateModule],
  templateUrl: './grant-delete-modal.component.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GrantDeleteModalComponent {
  private readonly modal = inject(NgbActiveModal);
  private readonly translate = inject(TranslateService);
  @Input() port!: SpatialAccessGrantsPort;
  @Input() grant!: GrantOverview;
  readonly saving = signal(false);
  readonly error = signal('');
  async confirm(): Promise<void> {
    if (this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    try {
      await this.port.delete(this.grant.id);
      this.modal.close(true);
    } catch (failure) {
      const error = grantErrorKey(failure);
      this.error.set(
        error.message ?? this.translate.instant(`ADMIN_SPATIAL_ACCESS_GRANTS.${error.key}`)
      );
    } finally {
      this.saving.set(false);
    }
  }
  cancel(): void {
    if (!this.saving()) this.modal.dismiss('cancel');
  }
}
