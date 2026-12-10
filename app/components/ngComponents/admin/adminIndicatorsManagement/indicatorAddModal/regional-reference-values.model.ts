import { RegionalReferenceValueType } from 'models/data-management-api';

/** The editable values of a regional reference value entry, in grid column order. */
export const REGIONAL_REFERENCE_VALUE_FIELDS = [
  'regionalSum',
  'regionalAverage',
  'spatiallyUnassignable',
] as const;

export type RegionalReferenceValueField = (typeof REGIONAL_REFERENCE_VALUE_FIELDS)[number];

/**
 * One grid row of the reference values step. The grid's number editor writes
 * `null` into a cleared cell, which the API type does not allow.
 */
export type RegionalReferenceValueRow = { referenceDate: string } & {
  [field in RegionalReferenceValueField]?: number | null;
};

const isNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/**
 * One row per indicator date, pre-filled from the stored entry for that date.
 * The rows are copies: the grid edits them in place, and the stored entries
 * belong to the indicator metadata in the store, which must stay as it is when
 * the wizard is cancelled.
 *
 * Only the three value fields are taken over, and only when they hold a
 * number: the entries may come from a hand-edited metadata file.
 */
export function buildRegionalReferenceValueRows(
  applicableDates: readonly string[] | null | undefined,
  stored: readonly RegionalReferenceValueType[] | null | undefined
): RegionalReferenceValueRow[] {
  return (applicableDates ?? []).map((referenceDate) => {
    const entry = (stored ?? []).find((candidate) => candidate?.referenceDate === referenceDate);
    const row: RegionalReferenceValueRow = { referenceDate };
    for (const field of REGIONAL_REFERENCE_VALUE_FIELDS) {
      const value = entry?.[field];
      if (isNumber(value)) {
        row[field] = value;
      }
    }
    return row;
  });
}

/**
 * The `regionalReferenceValues` for the metadata PATCH: every row with at least
 * one value, without its empty fields, followed by the stored entries for dates
 * that have no row (no longer among the indicator's dates). Those are kept as
 * they are rather than dropped without the user seeing them.
 */
export function collectRegionalReferenceValues(
  rows: readonly RegionalReferenceValueRow[],
  stored: readonly RegionalReferenceValueType[] | null | undefined
): RegionalReferenceValueType[] {
  const edited: RegionalReferenceValueType[] = [];
  for (const row of rows) {
    const entry: RegionalReferenceValueType = { referenceDate: row.referenceDate };
    for (const field of REGIONAL_REFERENCE_VALUE_FIELDS) {
      const value = row[field];
      if (isNumber(value)) {
        entry[field] = value;
      }
    }
    if (REGIONAL_REFERENCE_VALUE_FIELDS.some((field) => field in entry)) {
      edited.push(entry);
    }
  }

  const rowDates = new Set(rows.map((row) => row.referenceDate));
  const untouched = (stored ?? []).filter(
    (entry) => entry != null && !rowDates.has(entry.referenceDate)
  );

  return [...edited, ...untouched];
}
