export function timeseriesMappingAutofillField(column: string): string {
  return 'timeseriesMappings.' + column;
}

/** Explicit provenance of values written by the assistant or catalog defaults. */
export class ImportAutofill {
  private manualFields = new Set<string>();
  touch(field: string): void {
    this.clear(field);
    this.manualFields.add(field);
  }
  isManual(field: string): boolean {
    return this.manualFields.has(field);
  }
  /** Discard provenance and manual state only when the associated value is reset. */
  reset(field: string): void {
    this.clear(field);
    this.manualFields.delete(field);
  }
  private entries = new Map<string, { value: string; source: 'analysis' | 'system' }>();
  private signature(value: unknown): string {
    return JSON.stringify(value) ?? '';
  }
  snapshot(): {
    entries: Map<string, { value: string; source: 'analysis' | 'system' }>;
    manualFields: Set<string>;
  } {
    return { entries: new Map(this.entries), manualFields: new Set(this.manualFields) };
  }
  restore(snapshot: ReturnType<ImportAutofill['snapshot']>): void {
    this.entries = new Map(snapshot.entries);
    this.manualFields = new Set(snapshot.manualFields);
  }
  set(field: string, value: unknown, source: 'analysis' | 'system' = 'analysis'): void {
    this.manualFields.delete(field);
    this.clear(field);
    if (
      value === '' ||
      value === null ||
      value === undefined ||
      (Array.isArray(value) && !value.length)
    )
      return;
    this.entries.set(field, { value: this.signature(value), source });
  }
  label(field: string, value: unknown): string {
    const source = this.source(field, value);
    if (!source) return '';
    return source === 'analysis' ? 'Automatisch erkannt' : 'Automatisch vorbelegt';
  }
  source(field: string, value: unknown): 'analysis' | 'system' | undefined {
    const entry = this.entries.get(field);
    if (entry && entry.value === this.signature(value)) return entry.source;
    return undefined;
  }
  clear(field?: string): void {
    if (field === undefined) this.entries.clear();
    else this.entries.delete(field);
  }
}
