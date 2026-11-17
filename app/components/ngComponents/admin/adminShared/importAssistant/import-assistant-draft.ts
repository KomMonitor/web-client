import { syncConverterParameterControls, syncDatasourceParameterControls, type ImporterFormGroup } from '../importerForm/importer-form.model';
import type { AssistantDraft } from 'services/import-analysis/import-analysis.model';

/** Copy the shared draft into the existing reactive form, preserving all target metadata. */
export function applyAssistantDraft(form: ImporterFormGroup, draft: AssistantDraft): void {
  form.patchValue({ converter: draft.converter, schema: draft.schema, mimeType: draft.mimeType,
    datasourceType: draft.datasourceType, idProperty: draft.idProperty, nameProperty: draft.nameProperty,
    validStartDateProperty: draft.validStartDate, validEndDateProperty: draft.validEndDate,
    keepAttributes: draft.keepAttributes, keepMissingValues: draft.keepMissingValues });
  syncConverterParameterControls(form, draft.converter);
  syncDatasourceParameterControls(form, draft.datasourceType);
  form.controls.converterParameters.patchValue(draft.converterParameterValues);
  form.controls.datasourceTypeParameters.patchValue(draft.datasourceTypeFormValues);
}
