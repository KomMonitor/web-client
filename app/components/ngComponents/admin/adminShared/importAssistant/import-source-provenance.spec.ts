import { FormControl } from '@angular/forms';
import { GeoresourceAddModalComponent } from '../../adminGeoresourcesManagement/georesourceAddModal/georesource-add-modal.component';
import { GeoresourceEditFeaturesModalComponent } from '../../adminGeoresourcesManagement/georesourceEditFeaturesModal/georesource-edit-features-modal.component';
import { SpatialUnitAddModalComponent } from '../../adminSpatialUnitsManagement/spatialUnitAddModal/spatial-unit-add-modal.component';
import { SpatialUnitEditFeaturesModalComponent } from '../../adminSpatialUnitsManagement/spatialUnitEditFeaturesModal/spatial-unit-edit-features-modal.component';
import { IndicatorEditFeaturesModalComponent } from '../../adminIndicatorsManagement/indicatorEditFeaturesModal/indicator-edit-features-modal.component';
import { buildImporterForm } from '../importerForm/importer-form.model';
import { ImportAutofill } from './import-autofill';

describe('Expert source provenance retained defaults', () => {
  it.each([
    ['georesource add', GeoresourceAddModalComponent, 'applyDatasourceTypeChange'],
    ['georesource edit', GeoresourceEditFeaturesModalComponent, 'applyDatasourceTypeChange'],
    ['spatial unit add', SpatialUnitAddModalComponent, 'applyDatasourceTypeChange'],
    ['spatial unit edit', SpatialUnitEditFeaturesModalComponent, 'applyDatasourceTypeChange'],
    ['indicator edit', IndicatorEditFeaturesModalComponent, 'onChangeDatasourceType'],
  ] as const)(
    'preserves actual unchanged schema and format defaults for %s',
    (_name, component, handler) => {
      const form = buildImporterForm();
      form.patchValue({ schema: 'catalog-schema', mimeType: 'text/csv' });
      const origin = new ImportAutofill();
      origin.set('schema', 'catalog-schema', 'system');
      origin.set('format', 'text/csv', 'system');
      const selectedFile = new FormControl<File | null>(new File(['ID'], 'werte.csv'));
      const context = {
        importAutofill: origin,
        importerForm: form,
        addForm: { controls: { data: { controls: { selectedFile } } } },
        editForm: { controls: { ...form.controls, selectedFile } },
        datasourceType: { type: 'HTTP', parameters: [] },
      };
      (component.prototype as any)[handler].call(context, context.datasourceType);
      expect(selectedFile.value).toBeNull();
      expect(form.controls.schema.value).toBe('catalog-schema');
      expect(form.controls.mimeType.value).toBe('text/csv');
      expect(origin.label('schema', form.controls.schema.value)).toBe('Automatisch vorbelegt');
      expect(origin.label('format', form.controls.mimeType.value)).toBe('Automatisch vorbelegt');
    }
  );
});
