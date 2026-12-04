/** Matches the existing OGC Collection and mandatory CRS84 filter contract. */
export function ogcSourceError(parameters: Record<string, string>): string | undefined {
  let address: URL;
  try {
    address = new URL(parameters['url']);
  } catch {
    return 'Bitte geben Sie eine absolute HTTP(S)-Collection-Adresse an.';
  }
  if (
    !['http:', 'https:'].includes(address.protocol) ||
    address.username ||
    address.password ||
    address.search ||
    address.hash ||
    address.pathname === '/'
  )
    return 'Die Collection-Adresse benötigt einen Pfad ohne Zugangswerte, Query oder Fragment.';
  if (parameters['bboxType'] === 'ref')
    return parameters['bbox']?.trim()
      ? undefined
      : 'Bitte geben Sie die Referenzraumebenen-ID für den Pflichtfilter an.';
  if (parameters['bboxType'] !== 'literal')
    return 'Bitte wählen Sie für den Pflichtfilter ref oder literal.';
  const raw = (parameters['bbox'] ?? '').split(',');
  const values = raw.map((value) => (value.trim() ? Number(value) : NaN));
  if (
    values.length !== 4 ||
    values.some((value) => !Number.isFinite(value)) ||
    values[0] < -180 ||
    values[2] > 180 ||
    values[1] < -90 ||
    values[3] > 90 ||
    values[0] >= values[2] ||
    values[1] >= values[3]
  )
    return 'Der Pflichtfilter benötigt vier endliche geordnete CRS84-Koordinaten minX,minY,maxX,maxY.';
  return undefined;
}
