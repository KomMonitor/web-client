import {
  patchBboxFromDataSourceParameters,
  syncConverterParameterControls,
  syncDatasourceParameterControls,
  type ImporterFormGroup,
} from '../importerForm/importer-form.model';
import type { AssistantDraft } from 'services/import-analysis/import-analysis.model';

/** Copy the shared draft into the existing reactive form, preserving all target metadata. */
export function applyAssistantDraft(form: ImporterFormGroup, draft: AssistantDraft): void {
  form.patchValue({
    converter: draft.converter,
    schema: draft.schema,
    mimeType: draft.mimeType,
    datasourceType: draft.datasourceType,
    idProperty: draft.idProperty,
    nameProperty: draft.nameProperty,
    validStartDateProperty: draft.validStartDate,
    validEndDateProperty: draft.validEndDate,
    keepAttributes: draft.keepAttributes,
    keepMissingValues: draft.keepMissingValues,
  });
  syncConverterParameterControls(form, draft.converter);
  syncDatasourceParameterControls(form, draft.datasourceType);
  form.controls.converterParameters.patchValue(draft.converterParameterValues);
  form.controls.datasourceTypeParameters.patchValue(draft.datasourceTypeFormValues);
  patchBboxFromDataSourceParameters(
    form,
    Object.entries(draft.datasourceTypeFormValues).map(([name, value]) => ({ name, value }))
  );
}

/** The four geometry forms render a filter as separate controls; the assistant uses wire parameters. */
export function assistantSourceParameters(
  sourceType: string | undefined,
  values: Record<string, string>
): Record<string, string> {
  if (
    !['bboxRef', 'bbox_minx', 'bbox_miny', 'bbox_maxx', 'bbox_maxy'].some((name) =>
      Object.hasOwn(values, name)
    )
  )
    return { ...values };
  const { bboxType, bboxRef, bbox_minx, bbox_miny, bbox_maxx, bbox_maxy, ...parameters } = values;
  if (sourceType !== 'OGCAPI_FEATURES') return parameters;
  return {
    ...parameters,
    bboxType,
    bbox:
      bboxType === 'ref'
        ? (bboxRef ?? '')
        : [bbox_minx, bbox_miny, bbox_maxx, bbox_maxy].map((value) => value ?? '').join(','),
  };
}
