import { inject } from '@angular/core';
import { toSignal } from '@angular/core/rxjs-interop';
import { TranslateService } from '@ngx-translate/core';
import { map } from 'rxjs';

// Local component copy because this package does not own the shared language files.
export const grantMapLabels = {
  de: {
    title: 'Gebiete auf der Karte',
    selected: 'Ausgewählt',
    other: 'Übrige Gebiete',
    reference: 'Referenzgrenze',
    empty: 'Keine Gebietsgeometrien vorhanden.',
    loading: 'Kartengeometrien werden geladen.',
    failed: 'Die Karte konnte nicht geladen werden. Die Gebietsliste bleibt nutzbar.',
    crs: 'Die Karte ist wegen fehlender oder ungültiger Koordinatenangaben nicht verfügbar. Die Gebietsliste bleibt nutzbar.',
    geometry: 'Die Karte enthält ungültige Gebietsgeometrien. Die Gebietsliste bleibt nutzbar.',
    missingReference: 'Die gewählte Referenzgeometrie fehlt. Die Karte ist nicht verfügbar.',
    pickReference: 'Eine Referenz wählen, um ihre Grenze auf der Karte zu sehen.',
    saved: 'Die markierten Gebiete zeigen die zuletzt gespeicherte Berechnung.',
    readonly: 'Die Karte ist nur lesend. Die Auswahl erfolgt über das Referenzgebiet.',
    hint: 'Gebiete per Klick auswählen oder abwählen. Die Liste bietet dieselbe Auswahl mit Tastaturbedienung.',
    retry: 'Karte erneut laden',
  },
  en: {
    title: 'Areas on the map',
    selected: 'Selected',
    other: 'Other areas',
    reference: 'Reference boundary',
    empty: 'No area geometries available.',
    loading: 'Loading map geometries.',
    failed: 'The map could not be loaded. The area list remains available.',
    crs: 'The map is unavailable because coordinate information is missing or invalid. The area list remains available.',
    geometry: 'The map contains invalid area geometries. The area list remains available.',
    missingReference: 'The selected reference geometry is missing. The map is unavailable.',
    pickReference: 'Choose a reference to see its boundary on the map.',
    saved: 'Highlighted areas show the last saved calculation.',
    readonly: 'The map is read only. Select areas using the reference area.',
    hint: 'Click an area to select or deselect it. The list offers the same selection with keyboard access.',
    retry: 'Reload map',
  },
};

export type GrantMapLabel = keyof typeof grantMapLabels.de;

export function useGrantMapText() {
  const translate = inject(TranslateService);
  const language = toSignal(translate.onLangChange.pipe(map((event) => event.lang)), {
    initialValue: translate.currentLang || translate.defaultLang || 'de',
  });
  return (key: GrantMapLabel) => grantMapLabels[language().startsWith('en') ? 'en' : 'de'][key];
}
