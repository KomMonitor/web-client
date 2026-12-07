import test from 'node:test';
import assert from 'node:assert/strict';

async function session() {
  const { ImportAssistantSession } = await import('../../app/services/import-analysis/import-assistant-session.ts');
  const state = new ImportAssistantSession();
  state.analysis = { analysisId: 'a', expiresAt: '2099-01-01T00:00:00Z' };
  return state;
}

async function checked() {
  const state = await session();
  state.preview = { configurationFingerprint: 'server', findings: [], rows: [] };
  state.recordDryRun('current', { errors: [] });
  return state;
}

test('a successful dry run never starts the final import', async () => {
  const state = await checked();
  assert.equal(state.attempted, false);
  assert.equal(state.canImport('current'), false);
});
test('explicit confirmation binds the current checked configuration', async () => {
  const state = await checked();
  state.confirmed = true;
  assert.equal(state.canImport('current'), true);
  assert.equal(state.canImport('changed'), false);
});
test('mapping changes revoke preview, dry run and confirmation', async () => {
  const state = await checked();
  state.confirmed = true;
  state.invalidate();
  assert.equal(state.preview, undefined);
  assert.equal(state.confirmed, false);
  assert.equal(state.canImport('current'), false);
});
test('HTTP 200 with importer errors cannot authorize a final import', async () => {
  const state = await checked();
  state.recordDryRun('current', { errors: ['invalid value'] });
  state.confirmed = true;
  assert.equal(state.canImport('current'), false);
});
test('blocking preview findings prevent the final import', async () => {
  const state = await checked();
  state.preview.findings = [{ severity: 'ERROR' }];
  state.confirmed = true;
  assert.equal(state.canImport('current'), false);
});
test('expired sessions cannot authorize a final import', async () => {
  const state = await checked();
  state.analysis.expiresAt = '2000-01-01T00:00:00Z';
  state.confirmed = true;
  assert.equal(state.canImport('current'), false);
});
test('a double click can start the existing importer only once', async () => {
  const state = await checked();
  state.confirmed = true;
  assert.equal(state.beginImport('current'), true);
  assert.equal(state.beginImport('current'), false);
});
test('late analysis or preview responses are discarded after invalidation', async () => {
  const state = await checked();
  const revision = state.revision;
  state.invalidate();
  assert.equal(state.isCurrent(revision), false);
});
test('partial import results retain imported IDs and errors without success', async () => {
  const state = await checked();
  state.confirmed = true;
  state.beginImport('current');
  state.finishImport({ importedFeatures: ['001'], errors: ['aggregation failed'] });
  assert.equal(state.outcome, 'partial');
  assert.deepEqual(state.result.importedFeatures, ['001']);
  assert.equal(state.canImport('current'), false);
});
test('lost final response remains unknown and is never retried automatically', async () => {
  const state = await checked();
  state.confirmed = true;
  state.beginImport('current');
  state.failImport();
  assert.equal(state.outcome, 'unknown');
  state.invalidate();
  assert.equal(state.canImport('current'), false);
});
