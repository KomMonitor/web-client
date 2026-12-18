import { CommonModule } from '@angular/common';
import { Component, inject, OnDestroy, OnInit } from '@angular/core';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { FormsModule } from '@angular/forms';
import { WorkflowSelectComponent } from './workflowSelect/workflow-select.component';
import { TemplateSelectComponent } from './templateSelect/template-select.component';
import { ReportingService, WorkflowState } from 'services/reporting-service/reporting.service';
import { ReportGenerationProgressService } from 'services/report-generation-progress-service/report-generation-progress.service';
import { ReportingOverviewComponent } from './reportingOverview/reporting-overview.component';
import { IndicatorAddComponent } from './indicatorAdd/indicator-add.component';

export interface reportingData {
  templateSections: any[];
  pages: any[];
  template: any;
  backupTemplate: any;
}

@Component({
  selector: 'app-reporting-modal',
  templateUrl: './reporting-modal.component.html',
  styleUrls: ['./reporting-modal.component.scss'],
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    WorkflowSelectComponent,
    TemplateSelectComponent,
    ReportingOverviewComponent,
    IndicatorAddComponent,
  ],
})
export class ReportingModalComponent implements OnInit, OnDestroy {
  protected reportingService = inject(ReportingService);
  protected reportGenerationProgressService = inject(ReportGenerationProgressService);

  activeModal = inject(NgbActiveModal);

  workflowState = WorkflowState;
  privateAccessReady = false;

  async ngOnInit() {
    try {
      const assertCurrent = await this.reportingService.validateForDisplay();
      assertCurrent();
    } catch (error) {
      console.error(error);
      this.activeModal.dismiss();
      return;
    }
    this.privateAccessReady = true;
    this.reportGenerationProgressService.reportingModalOpen = true;

    // While a report is actively being prepared/generated in the background, reopening the
    // modal (e.g. via the progress banner) must jump straight back into that view. Otherwise
    // the modal always opens at workflow select, offering to resume whatever setup was left.
    if (!this.reportGenerationProgressService.reportGenerationInProgress) {
      this.reportingService.pauseCurrentSetupAndGoToWorkflowSelect();
    }
  }

  ngOnDestroy() {
    this.reportGenerationProgressService.reportingModalOpen = false;
  }

  isWorkflowState(state: WorkflowState | WorkflowState[]) {
    if (Array.isArray(state)) return state.includes(this.reportingService.currentWorkflowState);

    return this.reportingService.currentWorkflowState == state;
  }
}
