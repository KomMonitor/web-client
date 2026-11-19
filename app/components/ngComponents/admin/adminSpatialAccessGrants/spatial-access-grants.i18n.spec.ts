import { readFileSync } from 'fs';
import { join } from 'path';

describe('spatial access grants translations', () => {
  const load = (language: string) =>
    JSON.parse(
      readFileSync(join(__dirname, '../../../../assets/i18n', `${language}.json`), 'utf8')
    );
  const de = load('de');
  const en = load('en');
  const german = de.ADMIN_SPATIAL_ACCESS_GRANTS as Record<string, string>;
  const english = en.ADMIN_SPATIAL_ACCESS_GRANTS as Record<string, string>;
  it('has identical nonempty keys and placeholders in German and English', () => {
    expect(Object.keys(german).sort()).toEqual(Object.keys(english).sort());
    for (const key of Object.keys(german)) {
      expect(german[key].trim()).not.toBe('');
      expect(english[key].trim()).not.toBe('');
      const placeholders = (text: string) => text.match(/{{\s*\w+\s*}}/g) ?? [];
      expect(placeholders(german[key])).toEqual(placeholders(english[key]));
    }
    expect(de.ADMIN_SHELL.NAV.SPATIAL_ACCESS_GRANTS).toBe(german.TITLE);
    expect(en.ADMIN_SHELL.NAV.SPATIAL_ACCESS_GRANTS).toBe(english.TITLE);
  });
  it('explains preserved public access, OGC publication and the admin role boundary', () => {
    expect(german.SCOPE_HINT).toContain('Öffentlichkeitsausnahmen bleiben unverändert');
    expect(english.SCOPE_HINT).toContain('public access exceptions remain unchanged');
    for (const block of [german, english]) {
      expect(block.SCOPE_HINT).toContain('OGC');
      expect(block.ADMIN_HINT).toContain('API');
      expect(block.SCOPE_HINT).not.toMatch(/Nullzugriff|anonymous access.*removed/i);
    }
  });
});
