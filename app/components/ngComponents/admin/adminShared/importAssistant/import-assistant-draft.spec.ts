import { applyAssistantDraft, assistantSourceParameters } from './import-assistant-draft';
import { FormControl } from '@angular/forms';
import { buildImporterForm, importerFormToConfig } from '../importerForm/importer-form.model';
import type { AssistantDraft } from 'services/import-analysis/import-analysis.model';

describe('assistant draft through the real importer form', () => {
  const draft = (parameters: Record<string, string>): AssistantDraft => ({
    converter: {
      name: 'test',
      type: 'test',
      mimeTypes: ['text/csv'],
      encodings: ['UTF-8'],
      parameters: [],
    },
    schema: '',
    mimeType: 'text/csv',
    converterParameterValues: {},
    datasourceType: {
      type: 'OGCAPI_FEATURES',
      parameters: [
        { name: 'url', mandatory: true },
        { name: 'bbox', mandatory: true },
        { name: 'bboxType', mandatory: true },
      ],
    },
    datasourceTypeFormValues: parameters,
    selectedFile: null,
    idProperty: 'id',
    nameProperty: 'name',
    validStartDate: '',
    validEndDate: '',
    keepAttributes: true,
    keepMissingValues: true,
    attributeMappings: [],
  });

  it.each([
    [
      { bboxType: 'literal', bbox: '6,50,8,52' },
      { minx: '6', miny: '50', maxx: '8', maxy: '52' },
    ],
    [
      { bboxType: 'ref', bbox: 'unit-a' },
      { minx: '', miny: '', maxx: '', maxy: '' },
    ],
  ])('translates the assistant spatial filter into expert fields', (filter, corners) => {
    const form = buildImporterForm();
    applyAssistantDraft(
      form,
      draft({ url: 'https://example.invalid/collections/test', ...filter })
    );
    expect(form.controls.bboxType.value).toBe(filter.bboxType);
    expect(form.controls.bbox.getRawValue()).toEqual(corners);
    expect(form.controls.bboxRefSpatialUnitId.value).toBe(
      filter.bboxType === 'ref' ? filter.bbox : ''
    );
  });
  it('does not send dedicated spatial filter fields back to an HTTP source', () => {
    const form = buildImporterForm();
    form.controls.datasourceTypeParameters.addControl(
      'url',
      new FormControl('https://example.invalid/data', { nonNullable: true })
    );
    expect(
      assistantSourceParameters('HTTP', importerFormToConfig(form).datasourceTypeFormValues)
    ).toEqual({ url: 'https://example.invalid/data' });
  });
});
