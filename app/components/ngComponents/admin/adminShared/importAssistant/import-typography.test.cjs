// Runs against the full production stylesheet, plus each importing parent.
// :host / ::ng-deep are lowered to a synthetic host for the DOM cascade check.
const assert = require('node:assert/strict');
const path = require('node:path');
const sass = require('sass');
const { JSDOM } = require('jsdom');
const root = process.cwd();
const parents = [
  'adminGeoresourcesManagement/georesourceAddModal/georesource-add-modal.component.scss',
  'adminGeoresourcesManagement/georesourceEditFeaturesModal/georesource-edit-features-modal.component.scss',
  'adminIndicatorsManagement/indicatorEditFeaturesModal/indicator-edit-features-modal.component.scss',
  'adminSpatialUnitsManagement/spatialUnitAddModal/spatial-unit-add-modal.component.scss',
  'adminSpatialUnitsManagement/spatialUnitEditFeaturesModal/spatial-unit-edit-features-modal.component.scss',
];
const globalCss = sass.compile(path.join(root, 'app/app.scss')).css;
let failed = false;
for (const parent of parents) {
  const css = sass.compile(path.join(root, 'app/components/ngComponents/admin', parent)).css
    .replace(/:host/g, '.import-host').replace(/::ng-deep/g, '');
  const dom = new JSDOM('<style></style><div class="import-host"><app-import-workspace><div assistant-target-settings><h2 class="fs-title" id="target">Zielmetadaten</h2></div></app-import-workspace></div><h2 class="fs-title" id="outside">Andere Überschrift</h2>', { url: 'https://example.invalid/' });
  dom.window.document.querySelector('style').textContent = globalCss + '\n' + css;
  const inside = dom.window.getComputedStyle(dom.window.document.getElementById('target'));
  const outside = dom.window.getComputedStyle(dom.window.document.getElementById('outside'));
  try {
    assert.equal(inside.textTransform, 'none');
    assert.equal(inside.letterSpacing, 'normal');
    assert.equal(outside.textTransform, 'uppercase');
    assert.equal(outside.letterSpacing, '2px');
    console.log('PASS', parent);
  } catch (error) {
    failed = true;
    console.error('FAIL', parent, inside.textTransform, inside.letterSpacing, error.message);
  }
  dom.window.close();
}
process.exitCode = failed ? 1 : 0;
