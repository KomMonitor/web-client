import { TestBed, ComponentFixture } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { NgbActiveModal } from '@ng-bootstrap/ng-bootstrap';
import { TranslateModule } from '@ngx-translate/core';
import { SpatialAccessGrantApiService } from 'services/spatial-access-grant-service/spatial-access-grant-api.service';
import { DualListBoxComponent } from '../../customElements/dual-list-box/dual-list-box.component';
import { GrantEditModalComponent } from './grant-edit-modal.component';
import { GrantDeleteModalComponent } from './grant-delete-modal.component';
import { grant, portMock, units } from './spatial-access-grants.fixture';

describe('grant dialogs with V2 contract mock', () => {
  let port: ReturnType<typeof portMock>;
  let modal: { close: jest.Mock; dismiss: jest.Mock };
  let fixture: ComponentFixture<GrantEditModalComponent>;
  let component: GrantEditModalComponent;
  beforeEach(async () => {
    port = portMock();
    modal = { close: jest.fn(), dismiss: jest.fn() };
    await TestBed.configureTestingModule({
      imports: [GrantEditModalComponent, GrantDeleteModalComponent, TranslateModule.forRoot()],
      providers: [
        { provide: NgbActiveModal, useValue: modal },
        {
          provide: SpatialAccessGrantApiService,
          useValue: { getMapAreas: jest.fn().mockResolvedValue([]) },
        },
      ],
    }).compileComponents();
  });

  async function open(saved = true) {
    fixture = TestBed.createComponent(GrantEditModalComponent);
    component = fixture.componentInstance;
    Object.assign(component, {
      port,
      units: [units[0]],
      groups: [{ id: 'child', name: 'Mandant / Kommune' }],
      georesources: [{ id: 'G1', name: 'Parks (G1)' }],
      grant: saved ? grant() : undefined,
    });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('creates the selected IDs, group, name and level without optimistic UI state', async () => {
    await open(false);
    component.name = 'New';
    component.organizationalUnitId = 'child';
    component.selectAreas([
      { id: 'SR1', name: 'Mitte (SR1)' },
      { id: 'SR2', name: 'Mitte (SR2)' },
    ]);
    await component.save();
    expect(port.create).toHaveBeenCalledWith({
      name: 'New',
      spatialUnitId: 'social',
      organizationalUnitId: 'child',
      featureIds: ['SR1', 'SR2'],
      georesourceIds: [],
    });
    expect(modal.close).toHaveBeenCalledWith(true);
  });

  it('updates IDs, fixes the level and preserves hidden georesource references (VA4)', async () => {
    await open();
    expect(fixture.nativeElement.querySelector('#grant-unit').disabled).toBe(true);
    expect(fixture.nativeElement.textContent).toContain('UNKNOWN_GEORESOURCE (G7)');
    component.name = 'Renamed';
    component.selectAreas([
      { id: 'SR1', name: '' },
      { id: 'SR3', name: '' },
    ]);
    await component.save();
    expect(port.update).toHaveBeenCalledWith(
      'grant-1',
      expect.objectContaining({
        featureIds: ['SR1', 'SR3'],
        georesourceIds: ['G7'],
        spatialUnitId: 'social',
        name: 'Renamed',
      })
    );
  });

  it('keeps same-name areas selectable through distinct dual-list names', async () => {
    await open();
    const dual = fixture.debugElement.queryAll(By.directive(DualListBoxComponent))[0]
      .componentInstance as DualListBoxComponent;
    dual.onSelectedElementClick(dual.selectedElements.find((item) => item.id === 'SR2')!);
    expect(dual.availableElements.map((item) => item.name)).toContain('Mitte (SR2)');
    dual.onAvailableElementClick(dual.availableElements.find((item) => item.id === 'SR2')!);
    await component.save();
    expect(port.update).toHaveBeenCalledWith(
      'grant-1',
      expect.objectContaining({ featureIds: ['SR1', 'SR2'] })
    );
  });

  it('shows unknown saved IDs and keeps them even after Select all', async () => {
    await open();
    component.grant = grant({ featureIds: ['SR9'] });
    await component.loadAreas();
    fixture.detectChanges();
    expect(fixture.nativeElement.textContent).toContain('UNKNOWN_AREA (SR9)');
    const dual = fixture.debugElement.queryAll(By.directive(DualListBoxComponent))[0]
      .componentInstance as DualListBoxComponent;
    dual.onSelectAll();
    await component.save();
    expect(port.update).toHaveBeenCalledWith(
      'grant-1',
      expect.objectContaining({ featureIds: expect.arrayContaining(['SR9']) })
    );
  });

  it('removes an unknown georesource only on explicit deselection', async () => {
    await open();
    const dual = fixture.debugElement.queryAll(By.directive(DualListBoxComponent))[1]
      .componentInstance as DualListBoxComponent;
    dual.onSelectedElementClick(dual.selectedElements.find((item) => item.id === 'G7')!);
    await component.save();
    expect(port.update).toHaveBeenCalledWith(
      'grant-1',
      expect.objectContaining({ georesourceIds: [] })
    );
  });

  it('labels both lists and allows selecting and removing with the keyboard', async () => {
    await open();
    const dual = fixture.debugElement.queryAll(By.directive(DualListBoxComponent))[1];
    const selects = dual.nativeElement.querySelectorAll('select') as NodeListOf<HTMLSelectElement>;
    expect(selects[0].getAttribute('aria-label')).toContain('GEORESOURCES');
    selects[0].selectedIndex = 0;
    selects[0].dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    fixture.detectChanges();
    expect(component.geoData.selectedItems.map((item) => item.id)).toEqual(['G7', 'G1']);
    selects[1].selectedIndex = 0;
    selects[1].dispatchEvent(new KeyboardEvent('keydown', { key: ' ', bubbles: true }));
    await component.save();
    expect(port.update).toHaveBeenCalledWith(
      'grant-1',
      expect.objectContaining({ georesourceIds: ['G1'] })
    );
  });

  it.each([
    [400, { message: 'Safe request validation message' }, 'Safe request validation message'],
    [400, {}, 'ADMIN_SPATIAL_ACCESS_GRANTS.BAD_REQUEST'],
    [403, { message: 'discarded' }, 'ADMIN_SPATIAL_ACCESS_GRANTS.FORBIDDEN'],
    [500, {}, 'ADMIN_SPATIAL_ACCESS_GRANTS.SAVE_FAILED'],
  ])('keeps dialog open and list unchanged on status %s', async (status, error, expected) => {
    await open();
    port.update.mockRejectedValue({ status, error });
    const before = port.grants();
    await component.save();
    fixture.detectChanges();
    expect(component.error()).toBe(expected);
    expect(fixture.nativeElement.querySelector('[role=alert]').textContent).toContain(expected);
    expect(modal.close).not.toHaveBeenCalled();
    expect(port.grants()).toBe(before);
  });

  it('rejects blank name and missing group before writing', async () => {
    await open(false);
    component.name = '   ';
    await component.save();
    expect(component.invalid()).toBe(true);
    expect(port.create).not.toHaveBeenCalled();
  });

  it('preserves reference input shape instead of replacing it with a list', async () => {
    await open();
    component.grant = grant({ referenceSpatialUnitId: 'ref', referenceFeatureId: 'R1' });
    component.mode = 'reference';
    component.referenceSpatialUnitId = 'ref';
    component.referenceFeatureId = 'R1';
    await component.save();
    const input = port.update.mock.calls[0][1];
    expect(input.referenceFeatureId).toBe('R1');
    expect(input).not.toHaveProperty('featureIds');
  });

  it('preserves saved selections on area load failure', async () => {
    await open();
    port.loadAreas.mockRejectedValue(new Error('offline'));
    await component.loadAreas();
    expect(component.areaFailed()).toBe(true);
    await component.save();
    expect(port.update).toHaveBeenCalledWith(
      'grant-1',
      expect.objectContaining({ featureIds: ['SR1', 'SR2'] })
    );
  });

  it('ignores a late area response after changing level', async () => {
    await open(false);
    let resolve!: (value: unknown) => void;
    port.loadAreas.mockImplementationOnce(
      () =>
        new Promise((done) => {
          resolve = done;
        })
    );
    const first = component.loadAreas();
    component.spatialUnitId = 'district';
    await component.loadAreas();
    resolve([{ id: 'stale', name: 'stale' }]);
    await first;
    expect(component.areaData.items.map((item) => item.id)).not.toContain('stale');
  });

  it('does not submit twice while saving', async () => {
    await open();
    let resolve!: () => void;
    port.update.mockImplementationOnce(
      () =>
        new Promise<void>((done) => {
          resolve = done;
        })
    );
    const first = component.save();
    await component.save();
    component.cancel();
    expect(port.update).toHaveBeenCalledTimes(1);
    expect(modal.dismiss).not.toHaveBeenCalled();
    resolve();
    await first;
  });

  it('deletes only after confirmation and does nothing on cancellation', async () => {
    const deletion = TestBed.createComponent(GrantDeleteModalComponent);
    Object.assign(deletion.componentInstance, { port, grant: grant() });
    deletion.detectChanges();
    deletion.componentInstance.cancel();
    expect(port.delete).not.toHaveBeenCalled();
    expect(modal.dismiss).toHaveBeenCalled();
    await deletion.componentInstance.confirm();
    expect(port.delete).toHaveBeenCalledWith('grant-1');
    expect(modal.close).toHaveBeenCalledWith(true);
  });

  it('keeps deletion dialog open on server rejection', async () => {
    const deletion = TestBed.createComponent(GrantDeleteModalComponent);
    Object.assign(deletion.componentInstance, { port, grant: grant() });
    port.delete.mockRejectedValue({ status: 403 });
    await deletion.componentInstance.confirm();
    expect(deletion.componentInstance.error()).toContain('FORBIDDEN');
    expect(modal.close).not.toHaveBeenCalled();
  });
});
