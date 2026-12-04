import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const base = '../../app/components/ngComponents/admin/';
for (const path of [
  'adminSpatialUnitsManagement/spatialUnitAddModal/spatial-unit-add-modal.component',
  'adminSpatialUnitsManagement/spatialUnitEditFeaturesModal/spatial-unit-edit-features-modal.component',
  'adminGeoresourcesManagement/georesourceAddModal/georesource-add-modal.component',
  'adminGeoresourcesManagement/georesourceEditFeaturesModal/georesource-edit-features-modal.component',
  'adminIndicatorsManagement/indicatorEditFeaturesModal/indicator-edit-features-modal.component',
]) {
  test(path + ' exposes assistant by default and guards the automatic expert submit', async () => {
    const html = await readFile(new URL(base + path + '.html', import.meta.url), 'utf8');
    const ts = await readFile(new URL(base + path + '.ts', import.meta.url), 'utf8');
    assert.match(html, /<app-import-workspace/);
    assert.match(html, /\[hidden\]="!expertImport"/);
    assert.match(ts, /expertImport = false/);
    assert.match(ts, /get assistantTarget\(\)/);
  });
}
