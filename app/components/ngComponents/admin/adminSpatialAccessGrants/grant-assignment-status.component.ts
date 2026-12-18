import { DatePipe } from '@angular/common';
import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { TranslateModule } from '@ngx-translate/core';
import { GrantOverview } from './spatial-access-grants.port';

@Component({
  selector: 'app-grant-assignment-status',
  standalone: true,
  imports: [DatePipe, TranslateModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (grant.referenceSpatialUnitId) {
      <span
        class="badge"
        [class.text-bg-success]="grant.assignmentStatus === 'AKTUELL'"
        [class.text-bg-danger]="grant.assignmentStatus === 'FEHLER'"
        [class.text-bg-warning]="grant.assignmentStatus === 'REFERENZ_FEHLT'"
        [class.text-bg-secondary]="!grant.assignmentStatus"
        >{{
          'ADMIN_SPATIAL_ACCESS_GRANTS.STATUS_' + (grant.assignmentStatus || 'UNKNOWN') | translate
        }}</span
      >
      @if (grant.assignmentComputedAt) {
        <div class="small">
          {{ 'ADMIN_SPATIAL_ACCESS_GRANTS.COMPUTED_AT' | translate }}
          <time [attr.datetime]="grant.assignmentComputedAt">{{
            grant.assignmentComputedAt | date: 'yyyy-MM-dd HH:mm:ss Z'
          }}</time>
        </div>
      }
      @if (grant.assignmentMessage) {
        <div class="small text-break">{{ grant.assignmentMessage }}</div>
      }
    } @else {
      {{ 'ADMIN_SPATIAL_ACCESS_GRANTS.STATUS_LIST' | translate }}
    }
  `,
})
export class GrantAssignmentStatusComponent {
  @Input({ required: true }) grant!: GrantOverview;
}
