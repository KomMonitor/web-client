const path = require('path');
const webpack = require('webpack');
const CopyWebpackPlugin = require('copy-webpack-plugin');

const nodeModulePathConstant = './node_modules/';

module.exports = {
    entry: {
        app: "./app/app.js",
    },
    output: {
        path: __dirname + "/app/dependencies",
        filename: "[name].bundle.js"
    },
    plugins: [
      new CopyWebpackPlugin({
          patterns: [
            { from: nodeModulePathConstant + 'bootstrap/dist', to: 'bootstrap/' },
            { from: nodeModulePathConstant + 'leaflet/dist', to: 'leaflet/' },
            { from: './customizedExternalLibs/Leaflet.StyledLayerControl-master/src/styledLayerControl.js', to: 'styledLayerControl/styledLayerControl_custom.js' },
            { from: './customizedExternalLibs/Leaflet.StyledLayerControl-master/css', to: 'styledLayerControl/css/' },
            { from: nodeModulePathConstant + 'rangeslide.js/dist', to: 'rangeslide/' },
            { from: nodeModulePathConstant + '@fortawesome/fontawesome-free', to: 'fontawesome/' },
            { from: nodeModulePathConstant + 'file-saver/dist/FileSaver.min.js', to: 'file-saverjs/FileSaver.min.js' },
            { from: nodeModulePathConstant + 'js-xlsx/dist/xlsx.full.min.js', to: 'js-xlsx/xlsx.full.min.js' },
            { from: nodeModulePathConstant + 'tableexport/dist', to: 'tableexport' },
            { from: nodeModulePathConstant + 'leaflet-draw/dist', to: 'leaflet-draw/' },
            { from: nodeModulePathConstant + 'jquery/dist', to: 'jquery/' },
            { from: nodeModulePathConstant + 'jquery-ui-dist', to: 'jquery-ui/' },
            { from: nodeModulePathConstant + 'angular/angular.min.js', to: 'angular/angular.min.js' },
            { from: nodeModulePathConstant + 'angular-route/angular-route.min.js', to: 'angular-route/angular-route.min.js' },
            { from: nodeModulePathConstant + 'classybrew/build/classybrew.min.js', to: 'classybrew/classybrew.min.js' },
            { from: nodeModulePathConstant + 'echarts/dist/echarts.min.js', to: 'echarts/echarts.min.js' },
            { from: './customizedExternalLibs/ecStat.min.js', to: 'echarts/ecStat.min.js' },
            { from: nodeModulePathConstant + 'ion-rangeslider/css/ion.rangeSlider.min.css', to: 'ion-rangeslider' },
            { from: nodeModulePathConstant + 'ion-rangeslider/js/ion.rangeSlider.min.js', to: 'ion-rangeslider' },
            { from: nodeModulePathConstant + 'leaflet.markercluster/dist/leaflet.markercluster.js', to: 'leaflet-markercluster' },
            { from: nodeModulePathConstant + 'leaflet.markercluster/dist/MarkerCluster.css', to: 'leaflet-markercluster' },
            { from: nodeModulePathConstant + 'leaflet.markercluster/dist/MarkerCluster.Default.css', to: 'leaflet-markercluster' },            
            { from: './customizedExternalLibs/leaflet-groupedlayercontrol/leaflet.groupedlayercontrol.js', to: 'leaflet-groupedlayercontrol' },
            { from: './customizedExternalLibs/leaflet-groupedlayercontrol/leaflet.groupedlayercontrol.min.css', to: 'leaflet-groupedlayercontrol' },
            { from: nodeModulePathConstant + '@turf/turf/turf.min.js', to: 'turf' },
            // polylabel is not published on npm as a ready-to-use browser global (its own build needs
            // bundling an ES module/CommonJS dependency graph, which this project's webpack setup does
            // not do - see the file's own header comment) - so, like leaflet-mapwithlabels above, it is
            // vendored under customizedExternalLibs
            { from: './customizedExternalLibs/polylabel/polylabel.js', to: 'polylabel/' },
            { from: nodeModulePathConstant + 'bootstrap-tour/build/css/bootstrap-tour-standalone.min.css', to: 'bootstrap-tour' },
            { from: nodeModulePathConstant + 'bootstrap-tour/build/js/bootstrap-tour-standalone.min.js', to: 'bootstrap-tour' },
            { from: './customizedExternalLibs/shpwrite.js', to: 'shp-write' },
            { from: nodeModulePathConstant + 'jstat/dist/jstat.min.js', to: 'jstat' },
            { from: nodeModulePathConstant + 'leaflet.pattern/dist/leaflet.pattern.js', to: 'leaflet-pattern' },
            // leaflet-mapwithlabels is not published on npm (no package.json/registry entry upstream),
            // so - like other customized/unpublished Leaflet plugins above - it is vendored under customizedExternalLibs
            { from: './customizedExternalLibs/leaflet-mapwithlabels/leaflet-mapwithlabels.js', to: 'leaflet-mapwithlabels/' },
            { from: './customizedExternalLibs/leaflet-mapwithlabels/leaflet-mapwithlabels.css', to: 'leaflet-mapwithlabels/' },
            { from: nodeModulePathConstant + 'admin-lte/dist/js/adminlte.min.js', to: 'admin-lte/js/adminlte.min.js' },
            { from: nodeModulePathConstant + 'admin-lte/dist/css', to: 'admin-lte/css' },
            { from: nodeModulePathConstant + 'fastclick/lib/fastclick.js', to: 'fastclick' },
            { from: nodeModulePathConstant + 'jquery-slimscroll/jquery.slimscroll.min.js', to: 'jquery-slimscroll' },
            { from: nodeModulePathConstant + 'angular-sanitize/angular-sanitize.min.js', to: 'angular-sanitize' },
            { from: nodeModulePathConstant + 'bootstrap-validator/dist/validator.min.js', to: 'bootstrap-validator' },
            { from: nodeModulePathConstant + 'leaflet-geosearch/dist/bundle.min.js', to: 'leaflet-geosearch/leaflet-geosearch.min.js' },
            { from: nodeModulePathConstant + 'leaflet-geosearch/dist/geosearch.css', to: 'leaflet-geosearch/leaflet-geosearch.css' },
            { from: nodeModulePathConstant + 'leaflet-geosearch/assets/css/leaflet.css', to: 'leaflet-geosearch/leaflet-geosearch-leaflet.css' },
            { from: nodeModulePathConstant + 'leaflet-search/dist/', to: 'leaflet-search/dist' },
            { from: nodeModulePathConstant + 'leaflet-search/images/', to: 'leaflet-search/images' },
            { from: nodeModulePathConstant + 'leaflet-measure/dist/leaflet-measure.de.js', to: 'leaflet-measure' },
            { from: nodeModulePathConstant + 'leaflet-measure/dist/leaflet-measure.css', to: 'leaflet-measure' },
            { from: nodeModulePathConstant + 'leaflet-measure/dist/assets', to: 'leaflet-measure/assets' },
            { from: nodeModulePathConstant + 'leaflet-simple-map-screenshoter/dist/leaflet-simple-map-screenshoter.js', to: 'leaflet-simple-map-screenshoter/leaflet-simple-map-screenshoter.js' },
            { from: './customizedExternalLibs/leaflet-wfst.src_custom.js', to: 'leaflet-wfst/' },
            { from: nodeModulePathConstant + 'Leaflet.vector-markers/dist', to: 'leaflet-vector-markers/' },
            { from: nodeModulePathConstant + 'bootstrap-colorpicker/dist', to: 'bootstrap-colorpicker/' },
            { from: './customizedExternalLibs/L.TileLayer.BetterWMS.js', to: 'leaflet-betterWMS/' },
            { from: nodeModulePathConstant + 'babel-polyfill/dist/polyfill.min.js', to: 'babel-polyfill/' },
            { from: nodeModulePathConstant + 'shpjs/dist/', to: 'shpjs/' },
            { from: nodeModulePathConstant + 'bootstrap-datepicker/dist/css/bootstrap-datepicker.min.css', to: 'bootstrap-datepicker/css' },
            { from: nodeModulePathConstant + 'bootstrap-datepicker/dist/js/bootstrap-datepicker.min.js', to: 'bootstrap-datepicker/js' },
            { from: nodeModulePathConstant + 'bootstrap-datepicker/dist/locales/bootstrap-datepicker.de.min.js', to: 'bootstrap-datepicker/js' },
            { from: nodeModulePathConstant + 'angular-ui-bootstrap/dist', to: 'angular-ui-bootstrap/' },
            { from: './customizedExternalLibs/bootstrap-iconpicker', to: 'bootstrap-iconpicker/' },
            { from: './customizedExternalLibs/Excalibur-Dual-List/dist', to: 'excalibur-duallist/' },
            { from: './customizedExternalLibs/Excalibur-Dual-List/excalibur-duallist.html', to: 'excalibur-duallist/excalibur-duallist.html' },
            { from: nodeModulePathConstant + 'html2pdf.js/dist', to: 'html2pdf/' },
            { from: nodeModulePathConstant + 'jquery.easing/jquery.easing.min.js', to: 'jquery.easing/' },
            { from: './customizedExternalLibs/colorbrewer.js', to: 'colorbrewer/' },
            { from: nodeModulePathConstant + 'keycloak-js/dist', to: 'keycloak/' },
            { from: nodeModulePathConstant + 'crypto-js/', to: 'crypto-js/' },
            { from: nodeModulePathConstant + 'codemirror/', to: 'codemirror/' },
            { from: nodeModulePathConstant + 'jshint/dist', to: 'jshint/' },
            { from: nodeModulePathConstant + 'jsonlint/web', to: 'jsonlint/' },
            { from: nodeModulePathConstant + 'dompurify/dist/purify.min.js', to: 'dompurify/' },
            { from: nodeModulePathConstant + 'mathjax/es5/tex-chtml.js', to: 'mathjax/' },
            { from: nodeModulePathConstant + 'mathjax/es5/output/', to: 'mathjax/output/' },    
            { from: nodeModulePathConstant + 'code-prettify/loader/run_prettify.js', to: 'code-prettify/' }, 
            { from: nodeModulePathConstant + 'sortablejs/Sortable.min.js', to: 'sortablejs/' },
            { from: nodeModulePathConstant + 'angular-legacy-sortablejs-maintained/angular-legacy-sortable.js', to: 'angular-legacy-sortablejs/' },
            { from: nodeModulePathConstant + 'ag-grid-community/dist/ag-grid-community.min.js', to: 'ag-grid-community/' },
			{ from: nodeModulePathConstant + 'ui-select/dist', to: 'ui-select/' },
            { from: nodeModulePathConstant + 'angularjs-dropdown-multiselect/dist/', to: 'angularjs-dropdown-multiselect/' },	
            { from: nodeModulePathConstant + 'jszip/dist/jszip.min.js', to: 'jszip/' },
            { from: nodeModulePathConstant + 'docx/build/index.js', to: 'docx/' },
            { from: nodeModulePathConstant + 'toastr/build', to: 'toastr/' },
            { from: nodeModulePathConstant + 'papaparse/papaparse.min.js', to: 'papaparse/papaparse.min.js' },
            { from: nodeModulePathConstant + 'dom-to-image-more/dist/dom-to-image-more.min.js', to: 'dom-to-image-more/dom-to-image-more.min.js' },
            { from: nodeModulePathConstant + 'jspdf/dist/jspdf.umd.min.js', to: 'jspdf/jspdf.umd.min.js' },
            { from: nodeModulePathConstant + 'jspdf-autotable/dist', to: 'jspdf-autotable/' },
            { from: nodeModulePathConstant + 'pptxgenjs/dist', to: 'pptxgenjs/' },
            { from: nodeModulePathConstant + 'd3/dist/d3.min.js', to: 'd3/d3.min.js' },
            { from: nodeModulePathConstant + 'pako/dist/pako.min.js', to: 'pako/pako.min.js' },
            { from: nodeModulePathConstant + 'cronstrue/', to: 'cronstrue/' },
            { from: nodeModulePathConstant + 'later/later.min.js', to: 'later/later.min.js' },
            { from: './customizedExternalLibs/uuidv4_v8.3.2.min.js', to: 'uuid/' },
            // JS-based syllable hyphenation (Liang's algorithm, used for indicator map labels), since
            // CSS's own `hyphens: auto` silently does nothing on browsers/OSes without an installed
            // hyphenation dictionary (notably Chrome on Windows). Only the engine plus the pattern
            // file(s) for the language(s) actually configurable via env_backup.js's defaultIndicatorLabelConfiguration.language
            // are vendored; add another `patterns/<lang>.js` entry here to support an additional language.
            { from: nodeModulePathConstant + 'hyphen/hyphen.js', to: 'hyphen/hyphen.js' },
            { from: nodeModulePathConstant + 'hyphen/patterns/de-1996.js', to: 'hyphen/patterns/de-1996.js' },
            { from: nodeModulePathConstant + 'hyphen/patterns/en-us.js', to: 'hyphen/patterns/en-us.js' },
      ]})
    ]
};
