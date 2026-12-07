import Papa from 'papaparse';
import {
  REGIONAL_REFERENCE_VALUE_FIELDS,
  RegionalReferenceValueField,
  RegionalReferenceValueRow,
} from './regional-reference-values.model';

/** A CSV file with a header row: its column names and one record per data row. */
export interface RegionalReferenceValuesCsv {
  columns: string[];
  rows: Record<string, string>[];
}

/** The CSV column feeding the date and each value; `null` means not taken from the file. */
export type RegionalReferenceValuesCsvMapping = { date: string | null } & {
  [field in RegionalReferenceValueField]: string | null;
};

export interface RegionalReferenceValuesCsvResult {
  /** The grid rows with the file's values merged in (copies). */
  rows: RegionalReferenceValueRow[];
  /** File rows whose date is one of the indicator's dates. */
  matched: number;
  /** File rows whose date is none of them, malformed dates included. */
  unmatched: number;
  /** Cells holding something other than a number; the grid kept its value there. */
  invalidValues: number;
}

/** Papa detects the delimiter (`;` or `,`) by itself. */
export function parseRegionalReferenceValuesCsv(text: string): RegionalReferenceValuesCsv {
  const result = Papa.parse(text, { header: true, skipEmptyLines: true });
  return {
    columns: ((result.meta.fields ?? []) as string[]).filter((column) => column.trim() !== ''),
    rows: result.data as Record<string, string>[],
  };
}

/**
 * Pre-selects the columns by their names, after the AngularJS dialog.
 * Unassignable comes before sum and average, as its pattern is the most
 * specific; a column is never picked twice.
 */
const COLUMN_PATTERNS: [keyof RegionalReferenceValuesCsvMapping, RegExp][] = [
  ['date', /datum|date|zeit|jahr|stichtag/i],
  ['spatiallyUnassignable', /nicht|zuord|unassign/i],
  ['regionalSum', /sum/i],
  ['regionalAverage', /mittel|durch|mean|avg|average/i],
];

export function guessCsvColumns(columns: readonly string[]): RegionalReferenceValuesCsvMapping {
  const mapping: RegionalReferenceValuesCsvMapping = {
    date: null,
    regionalSum: null,
    regionalAverage: null,
    spatiallyUnassignable: null,
  };
  const used = new Set<string>();
  for (const [key, pattern] of COLUMN_PATTERNS) {
    const column = columns.find((candidate) => !used.has(candidate) && pattern.test(candidate));
    if (column) {
      mapping[key] = column;
      used.add(column);
    }
  }
  return mapping;
}

/**
 * A CSV cell as a number: empty → `null`, unreadable → `'invalid'`. A decimal
 * comma (`144,5`) is accepted, as German spreadsheets write it; thousands
 * separators are not (`3.000,5` is invalid rather than silently misread).
 */
export function parseCsvNumber(raw: unknown): number | null | 'invalid' {
  const text = String(raw ?? '').trim();
  if (text === '') {
    return null;
  }
  const normalized = /^[-+]?\d+,\d+$/.test(text) ? text.replace(',', '.') : text;
  const value = Number(normalized);
  return Number.isFinite(value) ? value : 'invalid';
}

/**
 * Merges the file into the grid rows: for each file row whose date matches a
 * row, the mapped columns overwrite that row's values — an empty cell clears
 * the value, an unreadable one leaves it. Unmapped columns and dates missing
 * from the file keep their values, so a file with only the newest year or only
 * sums does not wipe the rest. The given rows are not modified.
 */
export function applyCsvToRegionalReferenceValueRows(
  rows: readonly RegionalReferenceValueRow[],
  csvRows: readonly Record<string, string>[],
  mapping: RegionalReferenceValuesCsvMapping
): RegionalReferenceValuesCsvResult {
  const merged = rows.map((row) => ({ ...row }));
  const result: RegionalReferenceValuesCsvResult = {
    rows: merged,
    matched: 0,
    unmatched: 0,
    invalidValues: 0,
  };
  if (!mapping.date) {
    return result;
  }

  const rowsByDate = new Map(merged.map((row) => [row.referenceDate, row]));
  for (const csvRow of csvRows) {
    const row = rowsByDate.get(String(csvRow[mapping.date] ?? '').trim());
    if (!row) {
      result.unmatched++;
      continue;
    }
    result.matched++;
    for (const field of REGIONAL_REFERENCE_VALUE_FIELDS) {
      const column = mapping[field];
      if (!column) {
        continue;
      }
      const value = parseCsvNumber(csvRow[column]);
      if (value === 'invalid') {
        result.invalidValues++;
      } else {
        row[field] = value;
      }
    }
  }
  return result;
}
