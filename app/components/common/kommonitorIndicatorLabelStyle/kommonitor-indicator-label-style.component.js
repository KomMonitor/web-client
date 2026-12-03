angular
	.module('kommonitorIndicatorLabelStyle')
	.component(
			'kommonitorIndicatorLabelStyle',
			{
				templateUrl : "components/common/kommonitorIndicatorLabelStyle/kommonitor-indicator-label-style.template.html",
				controller : [ 'kommonitorDataExchangeService', 'kommonitorMapService', '$scope', '$timeout', '__env',
					function KommonitorIndicatorLabelStyleController(kommonitorDataExchangeService, kommonitorMapService, $scope, $timeout, __env) {

						this.kommonitorDataExchangeServiceInstance = kommonitorDataExchangeService;

						// options for the "Beschriftung" property select: user may choose to label each spatial
						// unit feature of the indicator layer by its NAME or its ID property
						$scope.indicatorLabelPropertyOptions = [
							{ value: __env.FEATURE_NAME_PROPERTY_NAME, label: "Name" },
							{ value: __env.FEATURE_ID_PROPERTY_NAME, label: "ID" }
						];

						// options for the "Ausrichtung" select, shown only while text wrapping is enabled
						// (single-line labels have no visible alignment to choose from)
						$scope.indicatorLabelTextAlignOptions = [
							{ value: "center", label: "Zentriert" },
							{ value: "left", label: "Linksbündig" }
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
						// ng-change to every input in the template, mirroring onChangeIndicatorLabelSettings
						// in kommonitor-legend.component.js (same updateIndicatorLabeling broadcast)
						$scope.onChangeIndicatorLabelStyle = function () {
							kommonitorMapService.updateIndicatorLabeling();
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
