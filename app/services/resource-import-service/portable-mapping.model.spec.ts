import { portableMapping, unsupportedMappingFields } from './portable-mapping.model';

describe('Portable mapping core shared by single and batch file envelopes', () => {
  const mapping = () => ({
    converter: {
      name: 'JSON-Objektarray-Indikator',
      mimeType: 'application/json',
      encoding: 'UTF-8',
      parameters: [{ name: 'Datumsformat', value: 'yyyy-MM-dd' }],
    },
    dataSource: { type: 'FILE', parameters: [{ name: 'NAME', value: 'private-upload' }] },
    propertyMapping: {
      spatialReferenceKeyProperty: 'ID',
      timeseriesMappings: [
        { indicatorValueProperty: 'DATE_2024-12-31', timestamp: '2024-12-31' },
        { indicatorValueProperty: 'DATE_2025-12-31', timestamp: '2025-12-31' },
      ],
    },
    sourceAttributeMappings: [
      {
        sourceName: 'SOURCE_NOTE',
        destinationName: 'Note',
        dataType: { apiName: 'string', displayName: 'Text' },
      },
    ],
  });
  it('round trips all series and parameters while excluding targets, rights, upload handles and checks', () => {
    const input = {
      ...mapping(),
      target: { resourceId: 'other' },
      permissions: ['owner'],
      analysisId: 'old',
      confirmed: true,
      periodOfValidity: { startDate: '2024-01-01' },
    };
    const output = portableMapping(JSON.parse(JSON.stringify(input)));
    expect(output.converter).toEqual(input.converter);
    expect(output.propertyMapping).toEqual(input.propertyMapping);
    expect(output.sourceAttributeMappings).toEqual(input.sourceAttributeMappings);
    expect(output.dataSource.parameters).toEqual([]);
    for (const key of ['target', 'permissions', 'analysisId', 'confirmed', 'periodOfValidity'])
      expect(output).not.toHaveProperty(key);
    expect(unsupportedMappingFields(output)).toEqual([]);
  });
  it('retains unknown expert fields and exposes their exact blocking path', () => {
    const input = mapping();
    (input.propertyMapping as any).futureRule = { version: 2 };
    const output = portableMapping(input);
    expect(output.propertyMapping['futureRule']).toEqual({ version: 2 });
    expect(unsupportedMappingFields(output)).toEqual(['propertyMapping.futureRule']);
  });
  it('rejects missing or malformed core definitions', () => {
    expect(() => portableMapping({ converter: {} })).toThrow('converter');
  });
  it.each([null, 1, 'attribute', {}])(
    'rejects malformed attribute list entries before they reach a form',
    (entry) => {
      expect(() =>
        portableMapping({ ...mapping(), propertyMapping: { attributes: [entry] } })
      ).toThrow('Attributzuordnung');
    }
  );
  it.each([null, 1, 'series', {}])(
    'preserves malformed time series list entries and blocks their execution',
    (entry) => {
      const output = portableMapping({
        ...mapping(),
        propertyMapping: { timeseriesMappings: [entry] },
      });
      expect(output.propertyMapping['timeseriesMappings']).toEqual([entry]);
      expect(unsupportedMappingFields(output)).toContain('propertyMapping.timeseriesMappings');
    }
  );
  it('retains and blocks unknown attribute semantics', () => {
    const output = portableMapping({
      ...mapping(),
      propertyMapping: {
        attributes: [{ name: 'note', mappingName: 'Note', type: 'string', futureRule: true }],
      },
    });
    expect(unsupportedMappingFields(output)).toEqual(['propertyMapping.attributes']);
    expect((output.propertyMapping['attributes'] as any[])[0].futureRule).toBe(true);
  });
  it('removes only the FILE upload handle and preserves unknown source parameters for visible blocking', () => {
    const input = mapping();
    input.dataSource.parameters.push({ name: 'futureFileOption', value: 'retained' });
    expect(portableMapping(input).dataSource.parameters).toEqual([
      { name: 'futureFileOption', value: 'retained' },
    ]);
  });
});
