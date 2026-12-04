import { SimpleChange } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { TranslateModule } from '@ngx-translate/core';
import { AccessControlService } from 'services/access-control-service/access-control.service';
import { MetadataBootstrapService } from 'services/metadata-bootstrap-service/metadata-bootstrap.service';
import { AccessControlMetadata } from 'components/ngComponents/models/permissions.models';
import { RoleManagementGridComponent } from './role-management-grid.component';

/**
 * Covers the grid's row building without rendering AG Grid: the component is
 * created in an injection context and only its row-data signal is inspected.
 */
describe('RoleManagementGridComponent', () => {
  const accessControl: AccessControlMetadata[] = [
    {
      organizationalUnitId: 'u1',
      name: 'amt-a',
      children: [],
      permissions: [
        { permissionId: 'a-view', permissionLevel: 'viewer' },
        { permissionId: 'a-edit', permissionLevel: 'editor' },
      ],
    },
    {
      organizationalUnitId: 'u2',
      name: 'amt-b',
      children: [],
      permissions: [{ permissionId: 'b-view', permissionLevel: 'viewer' }],
    },
  ] as AccessControlMetadata[];

  let grid: RoleManagementGridComponent;

  beforeEach(() => {
    TestBed.configureTestingModule({
      imports: [TranslateModule.forRoot()],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        {
          provide: AccessControlService,
          useValue: { accessControl, currentKeycloakLoginRoles: [] },
        },
        {
          provide: MetadataBootstrapService,
          useValue: { fetchAccessControlMetadata: jest.fn().mockResolvedValue(undefined) },
        },
      ],
    });
    grid = TestBed.runInInjectionContext(() => new RoleManagementGridComponent());
  });

  const rows = () => grid.rowData() as Array<AccessControlMetadata & Record<string, any>>;
  const checkedViewers = () =>
    rows()
      .filter((row) => row.viewer)
      .map((row) => row.organizationalUnitId);

  it('builds editable rows by default', () => {
    grid.reset();

    expect(rows()).toHaveLength(2);
    expect(rows().every((row) => row._readOnly === false)).toBe(true);
  });

  it('marks every row read-only when readOnly is set', () => {
    grid.readOnly = true;
    grid.reset();

    expect(rows().every((row) => row._readOnly === true)).toBe(true);
  });

  it('switching readOnly rebuilds the rows but keeps the current selection', () => {
    grid.permissions = ['a-view'];
    grid.reset();
    // A selection that differs from the `permissions` input, as after an import.
    grid.applyPermissions(['b-view']);

    grid.readOnly = true;
    grid.ngOnChanges({ readOnly: new SimpleChange(false, true, false) });

    expect(rows().every((row) => row._readOnly === true)).toBe(true);
    expect(checkedViewers()).toEqual(['u2']);
  });
});
