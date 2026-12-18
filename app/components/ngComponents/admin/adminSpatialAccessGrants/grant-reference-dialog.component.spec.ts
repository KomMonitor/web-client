import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { TranslateModule } from '@ngx-translate/core';
import { SpatialAccessGrantApiService } from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { SpatialAccessGrantOverview } from 'models/data-management-api';
import { DualListBoxComponent } from '../../customElements/dual-list-box/dual-list-box.component';
import { GrantEditModalComponent } from './grant-edit-modal.component';
import { GrantOverview } from './spatial-access-grants.port';
import { grant, portMock, units } from './spatial-access-grants.fixture';

const referenceGrant: SpatialAccessGrantOverview = {
  ...grant(),
  referenceSpatialUnitId: 'district',
  referenceFeatureId: 'D1',
  assignmentStatus: 'AKTUELL',
  assignmentComputedAt: '2026-11-19T12:00:00Z',
  assignmentMessage: '',
};

describe('reference dialog with r6 response mock', () => {
  let fixture: ComponentFixture<GrantEditModalComponent>;
  let component: GrantEditModalComponent;
  let port: ReturnType<typeof portMock>;
  let modal: { close: jest.Mock; dismiss: jest.Mock };

  beforeEach(async () => {
    port = portMock();
    port.loadAreas.mockImplementation(async (id?: string) =>
      id === 'district'
        ? [
            { id: 'D1', name: 'Town (D1)' },
            { id: 'D2', name: 'Town (D2)' },
          ]
        : [
            { id: 'SR1', name: 'Centre (SR1)' },
            { id: 'SR2', name: 'West (SR2)' },
          ]
    );
    modal = { close: jest.fn(), dismiss: jest.fn() };
    await TestBed.configureTestingModule({
      imports: [GrantEditModalComponent, TranslateModule.forRoot()],
      providers: [
        { provide: NgbActiveModal, useValue: modal },
        {
          provide: SpatialAccessGrantApiService,
          useValue: { getMapAreas: jest.fn().mockResolvedValue([]) },
        },
      ],
    }).compileComponents();
  });

  async function open(saved?: GrantOverview) {
    fixture = TestBed.createComponent(GrantEditModalComponent);
    component = fixture.componentInstance;
    Object.assign(component, {
      port,
      grant: saved,
      units: [units[0]],
      referenceUnits: units,
      groups: [{ id: 'child', name: 'Tenant / Town' }],
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function choose(selector: string, value: string) {
    const select: HTMLSelectElement = fixture.nativeElement.querySelector(selector);
    select.value = value;
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    fixture.detectChanges();
  }

  async function chooseReference() {
    await choose('#grant-mode', 'reference');
    await choose('#grant-reference-unit', 'district');
    await choose('#grant-reference-area', 'D2');
  }

  it('creates reference input without IDs or calculation fields and uses viewer reference levels', async () => {
    await open();
    component.name = 'Reference';
    component.organizationalUnitId = 'child';
    await chooseReference();
    expect(component.availableReferenceUnits.map((unit) => unit.spatialUnitId)).toEqual([
      'district',
    ]);
    expect(port.loadAreas).toHaveBeenCalledWith('district');
    await component.save();
    expect(port.create).toHaveBeenCalledWith({
      spatialUnitId: 'social',
      organizationalUnitId: 'child',
      name: 'Reference',
      georesourceIds: [],
      referenceSpatialUnitId: 'district',
      referenceFeatureId: 'D2',
    });
    expect(modal.close).toHaveBeenCalledWith(true);
  });

  it.each(['list', 'reference'])(
    'preserves both drafts through repeated toggles and sends only %s',
    async (active) => {
      await open(grant());
      component.selectAreas([{ id: 'SR2', name: 'West (SR2)' }]);
      await chooseReference();
      for (let i = 0; i < 3; i++) {
        await choose('#grant-mode', 'list');
        expect(component.areaData.selectedItems.map((area) => area.id)).toEqual(['SR2']);
        await choose('#grant-mode', 'reference');
        expect(component.referenceFeatureId).toBe('D2');
      }
      await choose('#grant-mode', active);
      await component.save();
      const input = port.update.mock.calls[0][1];
      if (active === 'list') {
        expect(input.featureIds).toEqual(['SR2']);
        expect(input).not.toHaveProperty('referenceSpatialUnitId');
        expect(input).not.toHaveProperty('referenceFeatureId');
      } else {
        expect(input.referenceFeatureId).toBe('D2');
        expect(input).not.toHaveProperty('featureIds');
      }
    }
  );

  it('replaces a saved reference with an explicit empty list and no server fields', async () => {
    await open(referenceGrant);
    await choose('#grant-mode', 'list');
    component.selectAreas([]);
    await component.save();
    expect(port.update).toHaveBeenCalledWith('grant-1', {
      spatialUnitId: 'social',
      organizationalUnitId: 'child',
      name: 'Grant one',
      featureIds: [],
      georesourceIds: ['G7'],
    });
  });

  it('shows calculation IDs only as read-only saved results, even after selecting a new reference', async () => {
    await open(referenceGrant);
    const section: HTMLElement = fixture.nativeElement.querySelector('section');
    expect(section.textContent).toContain('Centre (SR1)');
    expect(section.textContent).toContain('West (SR2)');
    expect(section.querySelector('input,select,button,app-dual-list-box')).toBeNull();
    expect(fixture.debugElement.queryAll(By.directive(DualListBoxComponent))).toHaveLength(1);
    await choose('#grant-reference-area', 'D2');
    expect(section.textContent).toContain('SAVED_ASSIGNMENT');
    await component.save();
    expect(port.update.mock.calls[0][1]).not.toHaveProperty('featureIds');
    expect(port.update.mock.calls[0][1]).not.toHaveProperty('assignmentStatus');
  });

  it.each(['FEHLER', 'REFERENZ_FEHLT'] as const)(
    'shows %s, timestamp and safe message with empty calculated areas',
    async (assignmentStatus) => {
      await open({
        ...referenceGrant,
        assignmentStatus,
        featureIds: [],
        assignmentMessage: '<b>Safe calculation message</b>',
      });
      const section: HTMLElement = fixture.nativeElement.querySelector('section');
      expect(section.textContent).toContain('STATUS_' + assignmentStatus);
      expect(section.textContent).toContain('<b>Safe calculation message</b>');
      expect(section.querySelector('b')).toBeNull();
      expect(section.querySelector('time')?.getAttribute('datetime')).toBe('2026-11-19T12:00:00Z');
      expect(section.textContent).toContain('NO_COMPUTED_AREAS');
    }
  );

  it.each([
    ['', 'D1'],
    ['district', ''],
    ['social', 'D1'],
    ['unreadable', 'D1'],
    ['district', 'invented'],
  ])('rejects invalid pair %s / %s before writing', async (unit, area) => {
    await open(grant());
    component.mode = 'reference';
    component.referenceSpatialUnitId = unit;
    await component.loadReferenceAreas();
    component.referenceFeatureId = area;
    await component.save();
    expect(component.invalid()).toBe(true);
    expect(port.update).not.toHaveBeenCalled();
  });

  it('keeps missing saved reference identifiers available for diagnosis and an unchanged update', async () => {
    port.loadAreas.mockRejectedValue(new Error('deleted'));
    await open({
      ...referenceGrant,
      referenceSpatialUnitId: 'deleted',
      featureIds: [],
      assignmentStatus: 'REFERENZ_FEHLT',
    });
    expect(fixture.nativeElement.textContent).toContain('deleted');
    expect(fixture.nativeElement.querySelector('#grant-reference-area').value).toBe('D1');
    await component.save();
    expect(port.update.mock.calls[0][1]).toEqual(
      expect.objectContaining({ referenceSpatialUnitId: 'deleted', referenceFeatureId: 'D1' })
    );
  });

  it('resets the area when changing reference level, handles load failure and recovers on retry', async () => {
    await open(referenceGrant);
    port.loadAreas.mockRejectedValueOnce(new Error('offline'));
    await choose('#grant-reference-unit', '');
    await choose('#grant-reference-unit', 'district');
    expect(component.referenceFeatureId).toBe('');
    expect(component.referenceFailed()).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('REFERENCE_FAILED');
    await component.loadReferenceAreas();
    fixture.detectChanges();
    await choose('#grant-reference-area', 'D2');
    await component.save();
    expect(component.referenceFailed()).toBe(false);
    expect(port.update.mock.calls[0][1].referenceFeatureId).toBe('D2');
  });

  it('ignores late reference responses and does not save while reference areas are loading', async () => {
    await open(grant());
    component.mode = 'reference';
    component.referenceSpatialUnitId = 'district';
    let resolve!: (areas: { id: string; name: string }[]) => void;
    port.loadAreas.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    const loading = component.loadReferenceAreas();
    expect(component.referenceLoading()).toBe(true);
    await component.save();
    expect(port.update).not.toHaveBeenCalled();
    component.referenceSpatialUnitId = '';
    await component.changeReferenceUnit();
    resolve([{ id: 'stale', name: 'Stale' }]);
    await loading;
    expect(component.referenceLoading()).toBe(false);
    expect(component.referenceAreas).toEqual([]);
  });

  it('renders an empty reference list and keeps failed writes open', async () => {
    await open(referenceGrant);
    port.loadAreas.mockResolvedValueOnce([]);
    component.referenceSpatialUnitId = 'other';
    await component.changeReferenceUnit();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('NO_REFERENCE_AREAS');
    await choose('#grant-reference-unit', 'district');
    await choose('#grant-reference-area', 'D1');
    port.update.mockRejectedValue({ status: 403 });
    await component.save();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('FORBIDDEN');
    expect(modal.close).not.toHaveBeenCalled();
    expect(component.referenceFeatureId).toBe('D1');
  });
});
