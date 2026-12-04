import { ogcSourceError } from './source-profile.model';

describe('Existing OGC Collection and required filter profile', () => {
  const valid = {
    url: 'https://example.invalid/collections/areas',
    bboxType: 'literal',
    bbox: '6,50,8,52',
  };
  it('accepts explicit reference and literal filters', () => {
    expect(ogcSourceError(valid)).toBeUndefined();
    expect(ogcSourceError({ ...valid, bboxType: 'ref', bbox: 'synthetic-unit' })).toBeUndefined();
  });
  it.each(['', '6,50,6,52', 'NaN,50,8,52', '6,50,8,Infinity', '6,50,8', '181,50,182,52'])(
    'rejects invalid mandatory coordinates %s',
    (bbox) => {
      expect(ogcSourceError({ ...valid, bbox })).toBeDefined();
    }
  );
  it('rejects missing references, unknown modes and credential/query URLs before retrieval', () => {
    expect(ogcSourceError({ ...valid, bboxType: 'ref', bbox: '' })).toContain('Referenz');
    expect(ogcSourceError({ ...valid, bboxType: 'other' })).toContain('ref');
    expect(
      ogcSourceError({ ...valid, url: 'https://user:secret@example.invalid/collection' })
    ).toBeDefined();
    expect(
      ogcSourceError({ ...valid, url: 'https://example.invalid/collection?bbox=other' })
    ).toBeDefined();
  });
});
