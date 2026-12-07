import {
  applyCsvToRegionalReferenceValueRows,
  guessCsvColumns,
  parseCsvNumber,
  parseRegionalReferenceValuesCsv,
  RegionalReferenceValuesCsvMapping,
} from './regional-reference-values-csv.model';

describe('regional reference values CSV', () => {
  describe('parseRegionalReferenceValuesCsv', () => {
    it('reads the header and the data rows of a semicolon file, skipping empty lines', () => {
      const csv = parseRegionalReferenceValuesCsv(
        'Datum;Summe;Mittelwert\n2021-12-31;3000;144,5\n\n2022-12-31;3500;148\n'
      );

      expect(csv.columns).toEqual(['Datum', 'Summe', 'Mittelwert']);
      expect(csv.rows).toEqual([
        { Datum: '2021-12-31', Summe: '3000', Mittelwert: '144,5' },
        { Datum: '2022-12-31', Summe: '3500', Mittelwert: '148' },
      ]);
    });

    it('reads a comma file', () => {
      const csv = parseRegionalReferenceValuesCsv('referenceDate,regionalSum\n2021-12-31,3000\n');

      expect(csv.columns).toEqual(['referenceDate', 'regionalSum']);
      expect(csv.rows).toEqual([{ referenceDate: '2021-12-31', regionalSum: '3000' }]);
    });
  });

  describe('guessCsvColumns', () => {
    it('recognizes German headers', () => {
      expect(
        guessCsvColumns(['Zeitpunkt', 'Summe', 'Mittelwert', 'räumlich nicht zuordenbar'])
      ).toEqual({
        date: 'Zeitpunkt',
        regionalSum: 'Summe',
        regionalAverage: 'Mittelwert',
        spatiallyUnassignable: 'räumlich nicht zuordenbar',
      });
    });

    it('recognizes the API field names', () => {
      expect(
        guessCsvColumns([
          'referenceDate',
          'regionalSum',
          'regionalAverage',
          'spatiallyUnassignable',
        ])
      ).toEqual({
        date: 'referenceDate',
        regionalSum: 'regionalSum',
        regionalAverage: 'regionalAverage',
        spatiallyUnassignable: 'spatiallyUnassignable',
      });
    });

    it('leaves unknown columns unmapped and never picks a column twice', () => {
      expect(guessCsvColumns(['Gebiet', 'nicht zuordenbare Summe'])).toEqual({
        date: null,
        regionalSum: null,
        regionalAverage: null,
        spatiallyUnassignable: 'nicht zuordenbare Summe',
      });
    });
  });

  describe('parseCsvNumber', () => {
    it.each([
      ['144', 144],
      [' 144.5 ', 144.5],
      ['144,5', 144.5],
      ['-2', -2],
      ['0', 0],
    ])('reads %p as %p', (raw, expected) => {
      expect(parseCsvNumber(raw)).toBe(expected);
    });

    it('reads an empty cell as no value', () => {
      expect(parseCsvNumber('')).toBeNull();
      expect(parseCsvNumber('  ')).toBeNull();
      expect(parseCsvNumber(undefined)).toBeNull();
    });

    it('rejects what is no plain number', () => {
      expect(parseCsvNumber('3.000,5')).toBe('invalid');
      expect(parseCsvNumber('abc')).toBe('invalid');
    });
  });

  describe('applyCsvToRegionalReferenceValueRows', () => {
    const mapping: RegionalReferenceValuesCsvMapping = {
      date: 'Datum',
      regionalSum: 'Summe',
      regionalAverage: null,
      spatiallyUnassignable: 'nicht zuordenbar',
    };
    const rows = () => [
      { referenceDate: '2021-12-31', regionalSum: 1, regionalAverage: 2, spatiallyUnassignable: 3 },
      { referenceDate: '2022-12-31', regionalSum: 4 },
    ];

    it('overwrites the mapped columns of the matching dates only', () => {
      const result = applyCsvToRegionalReferenceValueRows(
        rows(),
        [{ Datum: '2021-12-31', Summe: '3000', 'nicht zuordenbar': '7', Mittelwert: '99' }],
        mapping
      );

      expect(result.rows).toEqual([
        {
          referenceDate: '2021-12-31',
          regionalSum: 3000,
          regionalAverage: 2,
          spatiallyUnassignable: 7,
        },
        { referenceDate: '2022-12-31', regionalSum: 4 },
      ]);
      expect(result.matched).toBe(1);
    });

    it('clears a value for an empty cell and keeps it for an unreadable one', () => {
      const result = applyCsvToRegionalReferenceValueRows(
        rows(),
        [{ Datum: '2021-12-31', Summe: '', 'nicht zuordenbar': 'viele' }],
        mapping
      );

      expect(result.rows[0]).toEqual({
        referenceDate: '2021-12-31',
        regionalSum: null,
        regionalAverage: 2,
        spatiallyUnassignable: 3,
      });
      expect(result.invalidValues).toBe(1);
    });

    it('counts the rows whose date is not one of the indicator dates', () => {
      const result = applyCsvToRegionalReferenceValueRows(
        rows(),
        [
          { Datum: ' 2022-12-31 ', Summe: '5' },
          { Datum: '2019-12-31', Summe: '6' },
          { Datum: '31.12.2021', Summe: '7' },
        ],
        mapping
      );

      expect(result.rows[1].regionalSum).toBe(5);
      expect(result.matched).toBe(1);
      expect(result.unmatched).toBe(2);
    });

    it('does not modify the given rows', () => {
      const given = rows();

      applyCsvToRegionalReferenceValueRows(
        given,
        [{ Datum: '2021-12-31', Summe: '3000' }],
        mapping
      );

      expect(given[0].regionalSum).toBe(1);
    });

    it('changes nothing without a date column', () => {
      const result = applyCsvToRegionalReferenceValueRows(
        rows(),
        [{ Datum: '2021-12-31', Summe: '3000' }],
        { ...mapping, date: null }
      );

      expect(result.rows).toEqual(rows());
      expect(result.matched).toBe(0);
    });
  });
});
