import type { AnalysisFinding } from 'services/import-analysis/import-analysis.model';

const passed = new Map([
  ['KEY', 'Alle geprüften Datensätze passen zu Gebieten der gewählten Raumebene.'],
  ['TIME_GAP', 'Beim Vergleich mit den vorhandenen Zeitreihen wurden keine Zeitlücken gefunden.'],
  ['OUTLIER', 'Alle geprüften Zahlenwerte liegen im erwarteten Bereich der vorhandenen Werte.'],
  ['GEOMETRY_COUNT', 'Die Zahl der räumlichen Objekte stimmt mit Ihrer Erwartung überein.'],
]);

const notCheckable = new Map([
  [
    'KEY',
    'Für den Abgleich der Gebietsschlüssel fehlen Gebietsdaten, prüfen Sie die gewählte Raumebene und deren Datenbestand.',
  ],
  [
    'TIME_GAP',
    'Für die Prüfung auf Zeitlücken fehlen Zeitangaben oder bestehende Zeitreihen, prüfen Sie die Zuordnung und den Zielbestand.',
  ],
  [
    'OUTLIER',
    'Für den Vergleich fehlen zugeordnete oder vorhandene Zahlenwerte, prüfen Sie die Wertespalte und den Zielbestand.',
  ],
  [
    'GEOMETRY_COUNT',
    'Für den Vergleich fehlt die erwartete oder ermittelte Anzahl, prüfen Sie bei räumlichen Daten die Zuordnung und geben Sie die erwartete Anzahl an.',
  ],
]);

const summaries = new Map([
  ['SOURCE_SNAPSHOT', 'Die Prüfung verwendet eine Kopie der gewählten Quelle.'],
  [
    'INDICATOR_MAP_INCOMPLETE',
    'Für einige betroffene Gebiete sind keine darstellbaren Umrisse verfügbar.',
  ],
  ['INDICATOR_MAP_TRUNCATED', 'Die Karte zeigt einen Ausschnitt der verfügbaren Gebietsgrenzen.'],
  [
    'SEPARATOR_DETECTED',
    'Aus den ersten Datensätzen wurde ein Trennzeichen für die Spalten ermittelt.',
  ],
  [
    'SEPARATOR_AMBIGUOUS',
    'Die ersten Datensätze erlauben mehrere Trennzeichen, bestätigen Sie das passende Zeichen unter Quelle und Analyse.',
  ],
  [
    'ROW_WIDTH',
    'Die Zeile enthält mehr oder weniger Werte als erwartet, prüfen Sie die Spalten und das Trennzeichen.',
  ],
  [
    'FORMULA_UNEVALUATED',
    'Eine Formel liefert hier keinen Zahlenwert, lassen Sie den berechneten Wert in der Quelldatei bereitstellen.',
  ],
  [
    'SHEET_SELECTION',
    'Die Datei hat mehrere Tabellenblätter, bestätigen Sie das Blatt mit den gewünschten Daten.',
  ],
  [
    'INVALID_DATE_FIELD',
    'Ein Spaltenname enthält kein gültiges Datum, prüfen Sie die Schreibweise des Datums.',
  ],
  ['EMPTY_SOURCE', 'Die Quelle enthält keine Datenzeilen, wählen Sie eine Quelle mit Daten.'],
  [
    'CRS_CANDIDATE',
    'Das Koordinatensystem der Quelle ist ungeklärt, wählen und bestätigen Sie das passende System anhand der Quelldaten.',
  ],
  ['CRS_REQUIRED', 'Das Koordinatensystem fehlt, geben Sie es anhand der Angaben zur Quelle ein.'],
  [
    'CRS_CONFLICT',
    'Die Quelle und Ihre Auswahl geben verschiedene Koordinatensysteme an, prüfen Sie, welches für die Daten gilt.',
  ],
  [
    'CRS_COORDINATE_RANGE',
    'Die Lage der Quelldaten passt nicht zum gewählten Koordinatensystem, prüfen Sie das System und die Reihenfolge der Koordinaten.',
  ],
  [
    'CONVERTED_COORDINATE_RANGE',
    'Die umgerechnete Lage ist unplausibel, prüfen Sie das Koordinatensystem und die Reihenfolge der Koordinaten.',
  ],
  [
    'INVALID_GEOMETRY',
    'Ein räumliches Objekt der Quelle ist fehlerhaft, prüfen Sie es in den Geodaten.',
  ],
  [
    'INVALID_CONVERTED_GEOMETRY',
    'Ein räumliches Objekt ist nach der Umrechnung fehlerhaft, prüfen Sie die Geodaten und ihre Zuordnung.',
  ],
  [
    'COUNT_MISMATCH',
    'Die Zahl der räumlichen Objekte weicht vom erwarteten Wert ab, prüfen Sie die Quelldaten und die erwartete Anzahl.',
  ],
  [
    'MAPPING_REQUIRED',
    'Die Prüfung braucht eine Schlüsselspalte, ordnen Sie das Feld mit den Gebietsschlüsseln oder Objekt-IDs zu.',
  ],
  [
    'KEY_MISSING',
    'In dieser Zeile fehlt der Gebietsschlüssel, ergänzen Sie ihn in der Quelle oder korrigieren Sie die Zuordnung.',
  ],
  [
    'NO_ASSIGNABLE_KEY',
    'Kein geprüfter Gebietsschlüssel passt zur Raumebene, prüfen Sie die Schlüsselspalte und das gewählte Ziel.',
  ],
  [
    'NO_VALID_RECORD',
    'Kein Datensatz erfüllt die Voraussetzungen für den Import, prüfen Sie die Zuordnung und die übrigen Hinweise.',
  ],
  [
    'GEOCODING_SKIPPED',
    'Die Vorschau zeigt Adressen ohne Lage, die Lage wird erst beim Import ermittelt.',
  ],
  [
    'CONVERSION_FAILED',
    'Ein Datensatz konnte nicht aufbereitet werden, prüfen Sie seine Werte und die zugeordneten Spalten.',
  ],
  [
    'CONVERSION_INCIDENT',
    'Bei der Aufbereitung eines Datensatzes ist eine Auffälligkeit aufgetreten, prüfen Sie die betreffende Zeile.',
  ],
  [
    'FINAL_VALIDATION_FAILED',
    'Ein Datensatz erfüllt die Importvoraussetzungen nicht, prüfen Sie seine Pflichtfelder und die Zuordnung.',
  ],
  [
    'AGGREGATION_CONVERSION_INCOMPLETE',
    'Einige Ausgangswerte konnten nicht aufbereitet werden, korrigieren Sie die Befunde vor der Berechnung für zusätzliche Ziele.',
  ],
  [
    'AGGREGATION_FAILED',
    'Werte für ein zusätzliches Ziel konnten nicht berechnet werden, prüfen Sie dessen Zuordnung und die Ausgangsdaten.',
  ],
  [
    'AGGREGATION_KEY_MISSING',
    'In dieser Zeile fehlt der Schlüssel des zusätzlichen Zielgebiets, ergänzen Sie ihn oder ändern Sie die zugeordnete Spalte.',
  ],
  [
    'AGGREGATION_KEY_CONFLICT',
    'Ein Ausgangsgebiet verweist auf mehrere Zielgebiete, ordnen Sie ihm genau ein Zielgebiet zu.',
  ],
  [
    'AGGREGATION_REFERENCE_LOST',
    'Bei einem Ausgangsgebiet fehlt ein gültiger Zielschlüssel oder Zeitpunkt, prüfen Sie beide Zuordnungen.',
  ],
  [
    'AGGREGATION_SOURCE_LOST',
    'Nach der Aufbereitung fehlen Ausgangsgebiete, prüfen Sie die Schlüssel und Werte der Quelle.',
  ],
  [
    'AGGREGATION_EMPTY',
    'Für dieses Ziel wurden keine Werte berechnet, prüfen Sie die Zuordnung und die Ausgangsdaten.',
  ],
  [
    'AGGREGATION_CALCULATED',
    'Die Werte für dieses zusätzliche Ziel sind berechnet und noch nicht gespeichert.',
  ],
]);

export function findingSummary(finding: AnalysisFinding): string {
  const count = finding.count?.toLocaleString('de-DE');
  switch (finding.code) {
    case 'CHECKED_OK':
      if (finding.scope !== 'FULL') {
        return 'Unter den geprüften Datensätzen wurden keine Auffälligkeiten gefunden.';
      }
      return passed.get(finding.category) ?? 'Die Prüfung meldet keine Auffälligkeiten.';
    case 'NOT_CHECKABLE':
      return (
        notCheckable.get(finding.category) ??
        'Die Angaben für diese Prüfung reichen nicht aus, prüfen Sie die Quelle und die Zuordnung.'
      );
    case 'UNKNOWN_KEY':
      return count === undefined
        ? 'Einige Gebietsschlüssel passen nicht zur gewählten Raumebene, prüfen Sie die Schlüsselspalte.'
        : finding.count === 1
          ? 'Ein Datensatz passt zu keinem Gebiet, prüfen Sie den Schlüssel und die gewählte Raumebene.'
          : `${count} Datensätze passen zu keinem Gebiet, prüfen Sie die Schlüssel und die gewählte Raumebene.`;
    case 'INVALID_DATE':
      return 'Einige Zeitangaben sind ungültig, prüfen Sie die Datumswerte und das gewählte Datumsformat.';
    case 'DUPLICATE_KEY_TIME':
      return 'Für dieselben Gebiete und Zeitpunkte gibt es mehrere Werte, prüfen Sie die doppelten Angaben.';
    case 'OUTLIER':
      return 'Einige Zahlenwerte liegen außerhalb des erwarteten Bereichs, prüfen Sie die Werte vor dem Import.';
    case 'TIME_GAP':
      return 'Im Vergleich mit den vorhandenen Zeitreihen fehlen Zeitpunkte, prüfen Sie die Zeitangaben und die Datenquelle.';
    default:
      return (
        summaries.get(finding.code) ??
        'Für diesen Befund stehen weitere Angaben in den technischen Details.'
      );
  }
}
