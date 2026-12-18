import { targetReviewDetails } from './target-review';

describe('Parent-owned target review presentation', () => {
  const catalog = [
    {
      organizationalUnitId: 'owner-id',
      name: 'Stadtplanung',
      permissions: [{ permissionId: 'role-id', permissionLevel: 'viewer' }],
    },
  ];
  it('resolves create rights by catalog names and preserves the actual validity', () => {
    expect(
      targetReviewDetails(
        { ownerId: 'owner-id', isPublic: false, permissions: ['role-id'] },
        catalog,
        { startDate: '2026-01-01', endDate: '' }
      )
    ).toEqual([
      { label: 'Gültigkeit', value: '2026-01-01 / Ende offen' },
      { label: 'Eigentümer', value: 'Stadtplanung' },
      { label: 'Öffentliche Lesefreigabe', value: 'Nein' },
      { label: 'Zugeordnete Rechte', value: 'Stadtplanung / Lesen' },
    ]);
  });
  it('never prints identifiers or invents access facts for missing update metadata', () => {
    const rows = targetReviewDetails(
      { ownerId: 'unknown-id', permissions: ['unknown-role'] },
      catalog
    );
    expect(JSON.stringify(rows)).not.toMatch(/unknown-id|unknown-role|Öffentliche/);
    expect(rows.map((row) => row.value)).toEqual([
      'Name der Organisation nicht verfügbar',
      'Recht ohne verfügbaren Katalognamen',
    ]);
    expect(targetReviewDetails({})).toEqual([]);
  });
});
