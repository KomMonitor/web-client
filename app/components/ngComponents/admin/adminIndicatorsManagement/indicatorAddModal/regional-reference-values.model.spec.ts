import {
  buildRegionalReferenceValueRows,
  collectRegionalReferenceValues,
} from './regional-reference-values.model';

describe('regional reference values', () => {
  describe('buildRegionalReferenceValueRows', () => {
    it('builds one row per date, pre-filled from the stored entry of that date', () => {
      const rows = buildRegionalReferenceValueRows(
        ['2021-12-31', '2022-12-31'],
        [{ referenceDate: '2022-12-31', regionalSum: 3500, regionalAverage: 148 }]
      );

      expect(rows).toEqual([
        { referenceDate: '2021-12-31' },
        { referenceDate: '2022-12-31', regionalSum: 3500, regionalAverage: 148 },
      ]);
    });

    it('hands out copies, so editing a row leaves the stored entry alone', () => {
      const stored = [{ referenceDate: '2022-12-31', regionalSum: 3500 }];

      const [row] = buildRegionalReferenceValueRows(['2022-12-31'], stored);
      row.regionalSum = 1;

      expect(stored[0].regionalSum).toBe(3500);
    });

    it('takes over only numbers in the three value fields', () => {
      const stored = [
        { referenceDate: '2022-12-31', regionalSum: '3500', regionalAverage: 148, note: 'x' },
      ] as any;

      expect(buildRegionalReferenceValueRows(['2022-12-31'], stored)).toEqual([
        { referenceDate: '2022-12-31', regionalAverage: 148 },
      ]);
    });

    it('returns no rows without dates', () => {
      expect(buildRegionalReferenceValueRows(undefined, [{ referenceDate: '2022-12-31' }])).toEqual(
        []
      );
      expect(buildRegionalReferenceValueRows([], null)).toEqual([]);
    });
  });

  describe('collectRegionalReferenceValues', () => {
    it('keeps rows with a value and drops their empty fields', () => {
      const values = collectRegionalReferenceValues(
        [
          { referenceDate: '2021-12-31', regionalSum: 3000, regionalAverage: null },
          { referenceDate: '2022-12-31' },
        ],
        []
      );

      expect(values).toEqual([{ referenceDate: '2021-12-31', regionalSum: 3000 }]);
    });

    it('treats 0 as a value', () => {
      const values = collectRegionalReferenceValues(
        [{ referenceDate: '2021-12-31', spatiallyUnassignable: 0 }],
        []
      );

      expect(values).toEqual([{ referenceDate: '2021-12-31', spatiallyUnassignable: 0 }]);
    });

    it('removes a stored entry whose row was cleared', () => {
      const values = collectRegionalReferenceValues(
        [{ referenceDate: '2021-12-31', regionalSum: null }],
        [{ referenceDate: '2021-12-31', regionalSum: 3000 }]
      );

      expect(values).toEqual([]);
    });

    it('keeps stored entries for dates that have no row', () => {
      const values = collectRegionalReferenceValues(
        [{ referenceDate: '2022-12-31', regionalAverage: 148 }],
        [
          { referenceDate: '2019-12-31', regionalSum: 2000 },
          { referenceDate: '2022-12-31', regionalAverage: 100 },
        ]
      );

      expect(values).toEqual([
        { referenceDate: '2022-12-31', regionalAverage: 148 },
        { referenceDate: '2019-12-31', regionalSum: 2000 },
      ]);
    });
  });
});
