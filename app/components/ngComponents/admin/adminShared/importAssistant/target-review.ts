import type { AccessControlMetadata } from 'components/ngComponents/models/permissions.models';

export interface TargetReviewRow {
  label: string;
  value: string;
}
/** Render only supplied facts. Identifiers are resolved through the existing catalog. */
export function targetReviewDetails(
  security: { ownerId?: string; isPublic?: boolean; permissions?: readonly string[] },
  organizations: readonly AccessControlMetadata[] = [],
  period?: { startDate?: string | null; endDate?: string | null }
): TargetReviewRow[] {
  const rows: TargetReviewRow[] = [];
  if (period)
    rows.push({
      label: 'Gültigkeit',
      value: `${period.startDate || 'Beginn offen'} / ${period.endDate || 'Ende offen'}`,
    });
  if (security.ownerId)
    rows.push({
      label: 'Eigentümer',
      value:
        organizations.find((org) => org.organizationalUnitId === security.ownerId)?.name ||
        'Name der Organisation nicht verfügbar',
    });
  if (typeof security.isPublic === 'boolean')
    rows.push({ label: 'Öffentliche Lesefreigabe', value: security.isPublic ? 'Ja' : 'Nein' });
  if (security.permissions) {
    const levels: Record<string, string> = {
      viewer: 'Lesen',
      editor: 'Editieren',
      creator: 'Anlegen',
    };
    const names = security.permissions.map((id) => {
      const org = organizations.find((item) =>
        item.permissions.some((permission) => permission.permissionId === id)
      );
      const permission = org?.permissions.find((item) => item.permissionId === id);
      return org && permission
        ? `${org.name} / ${levels[permission.permissionLevel] || permission.permissionLevel}`
        : 'Recht ohne verfügbaren Katalognamen';
    });
    rows.push({
      label: 'Zugeordnete Rechte',
      value: names.join(', ') || 'Keine zusätzlichen Rechte zugeordnet',
    });
  }
  return rows;
}
