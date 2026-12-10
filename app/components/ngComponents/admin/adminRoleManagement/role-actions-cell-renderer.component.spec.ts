import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { TranslateModule } from '@ngx-translate/core';
import { AccessControlMetadata } from 'components/ngComponents/models/permissions.models';

import {
  RoleActionsCellRendererComponent,
  RoleActionsCellRendererParams,
} from './role-actions-cell-renderer.component';

const GROUP: AccessControlMetadata = {
  organizationalUnitId: 'ou-1',
  name: 'Umweltamt',
  permissions: [],
};

describe('RoleActionsCellRendererComponent', () => {
  let fixture: ComponentFixture<RoleActionsCellRendererComponent>;
  let calls: {
    editMetadata: jest.Mock;
    editRights: jest.Mock;
    delete: jest.Mock;
    datasetPermissions: jest.Mock;
  };

  function params(
    canManage: boolean,
    data = GROUP,
    canEditDatasetPermissions = false
  ): RoleActionsCellRendererParams {
    return {
      data,
      onEditMetadata: calls.editMetadata,
      onEditGroupRights: calls.editRights,
      onDelete: calls.delete,
      onEditDatasetPermissions: calls.datasetPermissions,
      canManage: () => canManage,
      canEditDatasetPermissions: () => canEditDatasetPermissions,
    } as never;
  }

  function buttons(): HTMLButtonElement[] {
    return fixture.debugElement.queryAll(By.css('button')).map((el) => el.nativeElement);
  }

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [RoleActionsCellRendererComponent, TranslateModule.forRoot()],
    });
    fixture = TestBed.createComponent(RoleActionsCellRendererComponent);
    calls = {
      editMetadata: jest.fn(),
      editRights: jest.fn(),
      delete: jest.fn(),
      datasetPermissions: jest.fn(),
    };
  });

  function datasetPermissionsButton(): HTMLButtonElement {
    return fixture.debugElement.query(By.css('.fa-table-cells-row-lock')).parent!.nativeElement;
  }

  it('rests all four actions where the user has no right, and says why', () => {
    fixture.componentInstance.agInit(params(false));
    fixture.detectChanges();

    expect(buttons()).toHaveLength(4);
    for (const button of buttons()) {
      expect(button.disabled).toBe(true);
      expect(button.title).toContain('FORBIDDEN_TITLE');
    }

    // Pointer events stay on for the title; the disabled attribute must still
    // swallow the click.
    buttons().forEach((button) => button.click());
    expect(calls.editMetadata).not.toHaveBeenCalled();
    expect(calls.editRights).not.toHaveBeenCalled();
    expect(calls.datasetPermissions).not.toHaveBeenCalled();
    expect(calls.delete).not.toHaveBeenCalled();
  });

  it('offers all four where the user has both rights', () => {
    fixture.componentInstance.agInit(params(true, GROUP, true));
    fixture.detectChanges();

    expect(buttons().every((button) => !button.disabled)).toBe(true);
    expect(buttons().map((button) => button.title)).toEqual([
      'ADMIN_SHARED_UI.GRID.EDIT_METADATA_TITLE',
      'ADMIN_ROLES.GRID.EDIT_GROUP_RIGHTS_TITLE',
      'ADMIN_DATASET_PERMISSIONS.BUTTON_TITLE',
      'ADMIN_ROLES.GRID.DELETE_TITLE',
    ]);

    buttons().forEach((button) => button.click());
    expect(calls.editMetadata).toHaveBeenCalledWith(GROUP);
    expect(calls.editRights).toHaveBeenCalledWith(GROUP);
    expect(calls.datasetPermissions).toHaveBeenCalledWith(GROUP);
    expect(calls.delete).toHaveBeenCalledWith(GROUP);
  });

  it('follows the row when ag-Grid reuses the cell', () => {
    fixture.componentInstance.agInit(params(true, GROUP, true));
    fixture.detectChanges();

    fixture.componentInstance.refresh(params(false, { ...GROUP, name: 'Bauamt' }));
    fixture.detectChanges();

    expect(buttons().every((button) => button.disabled)).toBe(true);
  });

  it('rests only the dataset permissions button for users without that right', () => {
    fixture.componentInstance.agInit(params(true, GROUP, false));
    fixture.detectChanges();

    const button = datasetPermissionsButton();
    expect(button.disabled).toBe(true);
    expect(button.title).toBe('ADMIN_DATASET_PERMISSIONS.FORBIDDEN_TITLE');
    expect(buttons().filter((b) => b.disabled)).toEqual([button]);
  });

  it('enables the dataset permissions button even where the group cannot be managed', () => {
    fixture.componentInstance.agInit(params(false, GROUP, true));
    fixture.detectChanges();

    const button = datasetPermissionsButton();
    expect(button.disabled).toBe(false);
    expect(button.title).toBe('ADMIN_DATASET_PERMISSIONS.BUTTON_TITLE');
  });
});
