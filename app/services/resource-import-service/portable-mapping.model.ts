import type {
  ConverterDefinition,
  DatasourceTypeDefinition,
  AttributeMappingRow,
} from './resource-import.model';

/** Shared payload inside legacy single mappings and BatchListFileRow.mappingObj. */
export interface PortableMappingCore {
  converter: ConverterDefinition;
  dataSource: DatasourceTypeDefinition;
  propertyMapping: Record<string, unknown>;
  sourceAttributeMappings?: AttributeMappingRow[];
}

const allowed = {
  converter: ['name', 'mimeType', 'encoding', 'encodingMethod', 'schema', 'parameters'],
  dataSource: ['type', 'parameters'],
  propertyMapping: [
    'identifierProperty',
    'nameProperty',
    'validStartDateProperty',
    'validEndDateProperty',
    'keepAttributes',
    'keepMissingOrNullValueAttributes',
    'attributes',
    'spatialReferenceKeyProperty',
    'timeseriesMappings',
    'keepMissingOrNullValueIndicator',
  ],
};

/** Never carries targets, access rights, upload handles or a previous check. */
export function portableMapping(value: unknown): PortableMappingCore {
  const input = value as Partial<PortableMappingCore> | null;
  if (
    !input?.converter?.name ||
    !input.dataSource?.type ||
    !input.propertyMapping ||
    typeof input.propertyMapping !== 'object' ||
    Array.isArray(input.propertyMapping)
  )
    throw new Error('Die Mappingdatei benötigt converter, dataSource und propertyMapping.');
  for (const definition of [input.converter, input.dataSource]) {
    if (
      definition.parameters != null &&
      (!Array.isArray(definition.parameters) ||
        definition.parameters.some(
          (parameter) =>
            !parameter || typeof parameter.name !== 'string' || typeof parameter.value !== 'string'
        ))
    )
      throw new Error('Mappingparameter benötigen eine Liste aus Namen und Textwerten.');
  }
  for (const key of ['timeseriesMappings', 'attributes']) {
    if (input.propertyMapping[key] !== undefined && !Array.isArray(input.propertyMapping[key]))
      throw new Error(`Das Mappingfeld ${key} benötigt eine Liste.`);
  }
  const attributes = input.propertyMapping['attributes'];
  if (
    Array.isArray(attributes) &&
    attributes.some(
      (item) =>
        !item ||
        typeof item.name !== 'string' ||
        typeof item.mappingName !== 'string' ||
        typeof item.type !== 'string'
    )
  )
    throw new Error('Die Attributzuordnung ist ungültig.');
  if (
    input.sourceAttributeMappings !== undefined &&
    (!Array.isArray(input.sourceAttributeMappings) ||
      input.sourceAttributeMappings.some(
        (item) =>
          !item ||
          typeof item.sourceName !== 'string' ||
          typeof item.destinationName !== 'string' ||
          typeof item.dataType?.apiName !== 'string'
      ))
  )
    throw new Error('Die Quellattributzuordnung ist ungültig.');
  const result: PortableMappingCore = JSON.parse(
    JSON.stringify({
      converter: input.converter,
      dataSource: input.dataSource,
      propertyMapping: input.propertyMapping,
      ...(input.sourceAttributeMappings
        ? { sourceAttributeMappings: input.sourceAttributeMappings }
        : {}),
    })
  );
  if (result.dataSource.type === 'FILE')
    result.dataSource.parameters = (result.dataSource.parameters ?? []).filter(
      (parameter) => parameter.name !== 'NAME'
    );
  for (const group of [result.converter, result.dataSource, result.propertyMapping]) {
    for (const key of [
      'permissions',
      'ownerId',
      'isPublic',
      'target',
      'resourceId',
      'analysisId',
      'confirmed',
    ])
      delete (group as unknown as Record<string, unknown>)[key];
  }
  return result;
}

/** Unknown semantics remain in the file and visibly block execution, never silently project them away. */
export function unsupportedMappingFields(mapping: PortableMappingCore): string[] {
  const result: string[] = [];
  for (const group of ['converter', 'dataSource', 'propertyMapping'] as const) {
    for (const key of Object.keys(mapping[group])) {
      if (!allowed[group].includes(key)) result.push(`${group}.${key}`);
    }
  }
  const attributes = mapping.propertyMapping['attributes'];
  if (
    Array.isArray(attributes) &&
    attributes.some((value) =>
      Object.keys(value).some((key) => !['name', 'mappingName', 'type'].includes(key))
    )
  )
    result.push('propertyMapping.attributes');
  const series = mapping.propertyMapping['timeseriesMappings'];
  if (
    series !== undefined &&
    (!Array.isArray(series) ||
      series.some(
        (value) =>
          !value ||
          typeof value !== 'object' ||
          typeof value.indicatorValueProperty !== 'string' ||
          (value.timestamp !== undefined && typeof value.timestamp !== 'string') ||
          (value.timestampProperty !== undefined && typeof value.timestampProperty !== 'string') ||
          Object.keys(value).some(
            (key) => !['indicatorValueProperty', 'timestamp', 'timestampProperty'].includes(key)
          )
      ))
  )
    result.push('propertyMapping.timeseriesMappings');
  return result;
}
