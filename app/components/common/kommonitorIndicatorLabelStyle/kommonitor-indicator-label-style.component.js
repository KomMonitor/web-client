angular
	.module('kommonitorIndicatorLabelStyle')
	.component(
			'kommonitorIndicatorLabelStyle',
			{
				templateUrl : "components/common/kommonitorIndicatorLabelStyle/kommonitor-indicator-label-style.template.html",
				controller : [ 'kommonitorDataExchangeService', 'kommonitorMapService', '$scope', '$timeout', '__env',
					function KommonitorIndicatorLabelStyleController(kommonitorDataExchangeService, kommonitorMapService, $scope, $timeout, __env) {

						this.kommonitorDataExchangeServiceInstance = kommonitorDataExchangeService;

						// the label configuration object itself is never reassigned after service construction
						// (see kommonitor-data-exchange-service.module.js: angular.copy at startup), so holding
						// this reference is safe and lets the toolbar's click handlers below mutate it directly
						var labelConfig = kommonitorDataExchangeService.indicatorLabelConfiguration;

						// options for the "Beschriftung" property select: user may choose to label each spatial
						// unit feature of the indicator layer by its NAME or its ID property
						$scope.indicatorLabelPropertyOptions = [
							{ value: __env.FEATURE_NAME_PROPERTY_NAME, label: "Name" },
							{ value: __env.FEATURE_ID_PROPERTY_NAME, label: "ID" }
						];

						// curated selection of web-safe font families offered for the indicator layer's labels
						$scope.indicatorLabelFontFamilyOptions = [
							{ value: "sans-serif", label: "Serifenlos (Standard)" },
							{ value: "serif", label: "Serif" },
							{ value: "monospace", label: "Monospace" },
							{ value: "Arial, sans-serif", label: "Arial" },
							{ value: "Verdana, sans-serif", label: "Verdana" },
							{ value: "'Times New Roman', serif", label: "Times New Roman" },
							{ value: "'Courier New', monospace", label: "Courier New" }
						];

						// re-applies the label style to the already displayed indicator layer; bound via
						// ng-change/ng-click to every input/toolbar button in the template, mirroring
						// onChangeIndicatorLabelSettings in kommonitor-legend.component.js (same
						// updateIndicatorLabeling broadcast)
						$scope.onChangeIndicatorLabelStyle = function () {
							kommonitorMapService.updateIndicatorLabeling();
						};

						// toolbar toggle buttons (see kommonitor-indicator-label-style.css): these replace
						// the previous switches/checkboxes, so clicks must mutate indicatorLabelConfiguration
						// directly instead of relying on an input's ng-model two-way binding
						$scope.toggleFontBold = function () {
							labelConfig.fontBold = !labelConfig.fontBold;
							$scope.onChangeIndicatorLabelStyle();
						};

						$scope.toggleBackground = function () {
							labelConfig.showBackground = !labelConfig.showBackground;
							$scope.onChangeIndicatorLabelBackgroundToggle();
						};

						$scope.toggleAvoidOverlap = function () {
							labelConfig.avoidOverlap = !labelConfig.avoidOverlap;
							$scope.onChangeIndicatorLabelStyle();
						};

						// the "Ausrichtung/Umbruch" toolbar group combines the "wrapEnabled" and "textAlign"
						// config fields into a single, mutually exclusive 3-button toggle (like Word's
						// paragraph alignment buttons): single line, or wrapped+centered, or wrapped+left
						$scope.labelWrapModes = [
							{ value: "nowrap", icon: "fa-minus", label: "Einzeilig" },
							{ value: "center", icon: "fa-align-center", label: "Zentriert umbrechen" },
							{ value: "left", icon: "fa-align-left", label: "Linksbündig umbrechen" }
						];
						$scope.getLabelWrapMode = function () {
							return labelConfig.wrapEnabled ? labelConfig.textAlign : "nowrap";
						};
						$scope.setLabelWrapMode = function (mode) {
							if (mode === "nowrap") {
								labelConfig.wrapEnabled = false;
							}
							else {
								labelConfig.wrapEnabled = true;
								labelConfig.textAlign = mode;
							}
							$scope.onChangeIndicatorLabelStyle();
						};

						// bootstrap-colorpicker (jQuery plugin, already a project dependency - see the WFS
						// Darstellungsfarbe picker in wfs-modal.template.html) has to be (re-)initialized
						// whenever its target input(s) exist in the DOM, i.e. after this component's template
						// has first been rendered - and, since calling the plugin on an already-initialized
						// input is harmless (same pattern used repeatedly in wfs-modal.component.js), again
						// after every re-render of its elements
						function initializeColorpickers() {
							$timeout(function () {
								$('.indicatorLabelColorpicker').colorpicker();
							});
						}
						initializeColorpickers();

						// the background color input only exists in the DOM once the background toggle is
						// enabled (ng-if in the template), so its colorpicker would otherwise never get
						// initialized when the toggle is switched on after this component's initial render
						$scope.onChangeIndicatorLabelBackgroundToggle = function () {
							$scope.onChangeIndicatorLabelStyle();
							initializeColorpickers();
						};
					}
				]
			}
	);
