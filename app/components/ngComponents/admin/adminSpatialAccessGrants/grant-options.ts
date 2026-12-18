import { AccessControlMetadata } from '../../models/permissions.models';
import { GrantArea } from './spatial-access-grants.port';

export function groupOptions(groups: readonly AccessControlMetadata[]): GrantArea[] {
  const byId = new Map(groups.map((group) => [group.organizationalUnitId, group]));
  return groups.map((group) => {
    const parts: string[] = [];
    const seen = new Set<string>();
    let current: AccessControlMetadata | undefined = group;
    while (current && !seen.has(current.organizationalUnitId)) {
      seen.add(current.organizationalUnitId);
      parts.unshift(current.name);
      current = current.parentId ? byId.get(current.parentId) : undefined;
    }
    return { id: group.organizationalUnitId, name: parts.join(' / ') };
  });
}

/** Keep saved IDs in both lists, including Select all in the shared dual-list-box. */
export function retainOptions(
  options: readonly GrantArea[],
  ids: readonly string[],
  unknownLabel: string
): { items: GrantArea[]; selectedItems: GrantArea[] } {
  const byId = new Map(options.map((option) => [option.id, { ...option }]));
  for (const id of ids) {
    if (!byId.has(id)) byId.set(id, { id, name: `${unknownLabel} (${id})` });
  }
  return {
    items: [...byId.values()],
    selectedItems: [...new Set(ids)].map((id) => ({ ...byId.get(id)! })),
  };
}

export function grantErrorKey(error: unknown): { key: string; message?: string } {
  const response = error as { status?: number; error?: { message?: unknown }; message?: unknown };
  if (response?.status === 403) return { key: 'FORBIDDEN' };
  if (response?.status === 400) {
    const message = response.error?.message;
    return typeof message === 'string' && message.trim()
      ? { key: 'BAD_REQUEST', message }
      : { key: 'BAD_REQUEST' };
  }
  return { key: 'SAVE_FAILED' };
}
