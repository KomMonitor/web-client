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

						// "Zeilen": label texts always wrap centered (kommonitor-map.component.js), only how
						// many lines ("maxLines") that may take up before being truncated with "..." is
						// user-configurable - a single, mutually exclusive 3-button toggle (like Word's
						// paragraph alignment buttons), icons scaling from one to three horizontal bars
						$scope.labelMaxLinesModes = [
							{ value: 1, icon: "fa-minus", label: "1-zeilig" },
							{ value: 2, icon: "fa-equals", label: "2-zeilig" },
							{ value: 3, icon: "fa-bars", label: "3-zeilig" }
						];
						$scope.getLabelMaxLinesMode = function () {
							return labelConfig.maxLines;
						};
						$scope.setLabelMaxLinesMode = function (mode) {
							labelConfig.maxLines = mode;
							$scope.onChangeIndicatorLabelStyle();
						};

						$scope.toggleHyphenation = function () {
							labelConfig.hyphenationEnabled = !labelConfig.hyphenationEnabled;
							$scope.onChangeIndicatorLabelStyle();
						};

						// master switch for leaflet-mapwithlabels' automatic font-size adjustments (see
						// labelAutoFontSizeScalingEnabled in leaflet-mapwithlabels.js and refreshIndicatorLabels()
						// in kommonitor-map.component.js, which applies this onto the map before every re-render)
						$scope.toggleAutoFontSizeScaling = function () {
							labelConfig.autoFontSizeScalingEnabled = !labelConfig.autoFontSizeScalingEnabled;
							$scope.onChangeIndicatorLabelStyle();
						};

						// Hilfe-Popover (Bootstrap, trigger:'focus' - siehe initializeHelpPopover() unten): statische
						// Erklaerung aller Toolbar-Icons + kurzer Bedienungs-Ratschlaege. Jede Icon-Vorschau nutzt
						// dieselben CSS-Klassen wie der echte Toolbar-Button (.indicatorLabelToolbarBtn), damit
						// Nutzer die Eintraege hier 1:1 mit der echten Toolbar abgleichen koennen; rein statisch
						// (kein ng-class/active-Zustand noetig), da es nur der Wiedererkennung dient.
						var labelHelpPopoverContent =
							'<div class="indicatorLabelHelpGrid">' +
								'<span class="indicatorLabelToolbarBtn"><i class="fas fa-bold"></i></span>' +
								'<span class="indicatorLabelHelpGridText">Schrift fett/normal darstellen</span>' +

								'<span class="indicatorLabelToolbarBtn"><i class="fas fa-font" style="color:#1a4d7a;"></i></span>' +
								'<span class="indicatorLabelHelpGridText">Schriftfarbe w&auml;hlen (inkl. Hex-Eingabe &amp; Transparenz)</span>' +

								'<span class="indicatorLabelToolbarBtn"><i class="fas fa-fill-drip"></i></span>' +
								'<span class="indicatorLabelHelpGridText">Hintergrund ein-/ausblenden und Hintergrundfarbe w&auml;hlen</span>' +

								'<span class="indicatorLabelToolbarBtn"><i class="fas fa-bars"></i></span>' +
								'<span class="indicatorLabelHelpGridText">Maximale Zeilenanzahl je Label (1-3 Zeilen)</span>' +

								'<span class="indicatorLabelToolbarBtn hyphen-grid-icon">' +
									'<span class="letter-a">A</span><span class="letter-b">B</span>' +
									'<i class="fa-solid fa-minus hyphen-char"></i><span class="letter-c">C</span>' +
									'<i class="fa-solid fa-turn-down fa-rotate-90 arrow-icon"></i>' +
								'</span>' +
								'<span class="indicatorLabelHelpGridText">Automatische Silbentrennung an Zeilenumbr&uuml;chen</span>' +

								'<span class="indicatorLabelToolbarBtn"><i class="fa-solid fa-text-height"></i></span>' +
								'<span class="indicatorLabelHelpGridText">Automatische Schriftgr&ouml;&szlig;en-Skalierung ein-/ausschalten (verkleinert Labels bei Platzmangel automatisch, statt sie wegzulassen)</span>' +
							'</div>' +
							'<hr class="indicatorLabelHelpDivider">' +
							'<ul class="indicatorLabelHelpTips">' +
								'<li><i class="fa-solid fa-lightbulb"></i><span>M&ouml;glichst kurze Labels verwenden (K&uuml;rzel/ID statt langer Klarnamen) - so bleiben mehr Labels auch bei kleinräumigen Raumebenen lesbar.</span></li>' +
								'<li><i class="fa-solid fa-lightbulb"></i><span>Abw&auml;gen: automatische Skalierung (mehr sichtbare Labels, aber unterschiedliche Gr&ouml;&szlig;en) oder durchgehend einheitliche, daf&uuml;r kleinere Schriftgr&ouml;&szlig;e.</span></li>' +
								'<li><i class="fa-solid fa-lightbulb"></i><span>Das Banner "x/y Labels werden dargestellt" zeigt, wie viele Raumeinheiten aktuell kein sichtbares Label haben.</span></li>' +
							'</ul>' +
							'<p class="indicatorLabelHelpFootnote">Weitere Grundeinstellungen zur Beschriftung lassen sich im KomMonitor Admin-Bereich unter "Allgemeine Einstellungen" vornehmen.</p>';

						// eigene Popover-Template-Klasse (siehe .css: .indicatorLabelHelpPopover) statt Bootstraps
						// Default-Breite (276px), die fuer das zweispaltige Grid oben zu schmal waere
						var labelHelpPopoverTemplate = '<div class="popover indicatorLabelHelpPopover" role="tooltip">' +
							'<div class="arrow"></div><h3 class="popover-title"></h3><div class="popover-content"></div></div>';

						function initializeHelpPopover() {
							$timeout(function () {
								// trigger: 'focus' statt 'click' - Bootstraps dokumentiertes Muster fuer ein
								// Popover, das sich beim naechsten Klick irgendwo anders von selbst schliesst,
								// ohne einen eigenen document-mousedown-Handler zu benoetigen; placement fest
								// "left" (statt "auto left") oeffnet es direkt am Icon selbst Richtung Karte -
								// Bootstraps eigene "auto"-Erkennung verlaesst sich auf die Fensterbreite und
								// hat sich hier als unzuverlaessig erwiesen (oeffnete trotz "auto left" nach
								// rechts und damit ueber den Bildschirmrand hinaus), waehrend die Legende ohnehin
								// immer am rechten Rand liegt, sodass "links" immer die richtige Wahl ist.
								$('#indicatorLabelHelpIcon').popover({
									title: 'Wie funktioniert die Beschriftung?',
									content: labelHelpPopoverContent,
									html: true,
									trigger: 'focus',
									placement: 'left',
									container: 'body',
									template: labelHelpPopoverTemplate
								});
							});
						}
						initializeHelpPopover();

						// bootstrap-colorpicker's default popup only offers the saturation/hue/alpha sliders;
						// this extends it with one extra row holding a plain text input, so a hex code can be
						// typed directly instead of only ever dragging the sliders. Only passed to the two
						// colorpickers below (.indicatorLabelColorpicker), so it doesn't affect any of the
						// other, unrelated colorpickers elsewhere in the app (e.g. wfs-modal.template.html)
						var hexInputColorpickerTemplate = '<div class="colorpicker dropdown-menu">' +
							'<div class="colorpicker-saturation"><i><b></b></i></div>' +
							'<div class="colorpicker-hue"><i></i></div>' +
							'<div class="colorpicker-alpha"><i></i></div>' +
							'<div class="colorpicker-color"><div></div></div>' +
							'<div class="colorpicker-selectors"></div>' +
							'<div class="indicatorLabelColorpickerHexRow">' +
							'<input type="text" class="form-control input-sm indicatorLabelColorpickerHexInput" maxlength="9" placeholder="#RRGGBB" />' +
							'</div>' +
							'</div>';

						// a complete, valid hex value is 3, 6 or 8 digits (the last being "AA" alpha, see
						// parseTypedHexValue() below) - checked on every keystroke (debounced, see
						// HEX_INPUT_DEBOUNCE_MS below) to decide whether to apply it as-is or fall back to black
						var hexColorPattern = /^#?[0-9a-f]{3}$|^#?[0-9a-f]{6}$|^#?[0-9a-f]{8}$/i;

						// how long to wait after the user stops typing in the hex field before applying it, so
						// a fast typist doesn't retrigger a full map re-render on every single keystroke
						var HEX_INPUT_DEBOUNCE_MS = 300;

						// bootstrap-colorpicker's own hex parser (stringParsers in its source) only ever reads
						// the first 6 hex digits of a string and silently ignores the rest, so it cannot round-
						// trip an 8-digit "#RRGGBBAA" value - it would just discard the alpha part. Parsed here
						// instead, turning an 8-digit value into an "rgba(...)" string, which the library DOES
						// parse (including the alpha channel) - see displayValueForColor() below for the reverse
						// direction.
						function parseTypedHexValue(typedValue) {
							var digits = typedValue.charAt(0) === '#' ? typedValue.slice(1) : typedValue;
							if (digits.length !== 8) {
								return '#' + digits;
							}
							var r = parseInt(digits.slice(0, 2), 16);
							var g = parseInt(digits.slice(2, 4), 16);
							var b = parseInt(digits.slice(4, 6), 16);
							var a = parseInt(digits.slice(6, 8), 16) / 255;
							return 'rgba(' + r + ',' + g + ',' + b + ',' + a + ')';
						}

						// the reverse of parseTypedHexValue(): colorpicker.Color#toHex() always returns a plain
						// 6-digit "#rrggbb" string, silently dropping alpha - so a label whose opacity was
						// lowered (e.g. via the alpha slider) would otherwise show a hex code that doesn't
						// reflect that at all. Appends the alpha as two extra hex digits ("#rrggbbaa") whenever
						// it isn't fully opaque, so the field still visibly changes while dragging that slider.
						function displayValueForColor(color) {
							var hex = color.toHex(true);
							if (color.value.a >= 1) {
								return hex;
							}
							var alphaHex = Math.round(color.value.a * 255).toString(16);
							return hex + (alphaHex.length === 1 ? '0' + alphaHex : alphaHex);
						}

						// colorpicker's own public setValue() re-parses the color but, unlike dragging the
						// alpha slider (see its mousemove handler), never re-decides whether the *instance*
						// should now read/write "hex" or "rgba" strings - it keeps using whatever format was
						// last decided. Left alone, that means an alpha value entered here (via an 8-digit hex)
						// would be parsed into the color correctly but then immediately thrown away again as
						// soon as it's written back out into fontColor/backgroundColor (still forced through
						// the stale "hex" format, which has no way to carry alpha). This mirrors the dynamic
						// hex<->rgba switch the library's mousemove handler already does for slider drags, so
						// typed values get the same treatment.
						function applyColorValue(colorpickerInstance, colorString) {
							colorpickerInstance.color = colorpickerInstance.createColor(colorString);
							if (colorpickerInstance.options.format === false) {
								colorpickerInstance.format = colorpickerInstance.color.value.a !== 1 ? 'rgba' : 'hex';
								colorpickerInstance.color.origFormat = colorpickerInstance.format;
							}
							colorpickerInstance.update(true);
							colorpickerInstance.element.trigger({ type: 'changeColor', color: colorpickerInstance.color, value: colorString });
						}

						// bootstrap-colorpicker (jQuery plugin, already a project dependency - see the WFS
						// Darstellungsfarbe picker in wfs-modal.template.html) has to be (re-)initialized
						// whenever its target input(s) exist in the DOM, i.e. after this component's template
						// has first been rendered - and, since calling the plugin on an already-initialized
						// input is harmless (same pattern used repeatedly in wfs-modal.component.js), again
						// after every re-render of its elements
						function initializeColorpickers() {
							$timeout(function () {
								$('.indicatorLabelColorpicker').each(function () {
									var $colorpickerEl = $(this);
									$colorpickerEl.colorpicker({ template: hexInputColorpickerTemplate });
									var colorpickerInstance = $colorpickerEl.data('colorpicker');
									var $hexInput = colorpickerInstance.picker.find('.indicatorLabelColorpickerHexInput');

									$hexInput.val(displayValueForColor(colorpickerInstance.color));

									// the colorpicker's popup (and everything in it) lives inside a jQuery
									// "dropdown-menu" that stays open only because a document-wide mousedown
									// listener's hide() bails out early - by explicitly returning `false` - for
									// clicks that land inside it; jQuery turns that `false` return into an
									// implicit preventDefault() on the original mousedown, which (for a text
									// input) suppresses the browser's default focus-on-mousedown behavior.
									// Every other element in the popup is a non-focusable <div>, so this never
									// mattered before - stopping propagation here keeps that document handler
									// from ever seeing the click, so the input can actually receive focus.
									$hexInput.off('mousedown.indicatorLabelHex').on('mousedown.indicatorLabelHex', function (event) {
										event.stopPropagation();
									});

									// every keystroke applies the typed value live (debounced, so a fast typist
									// doesn't retrigger a map re-render on every single character) - a complete,
									// valid hex code is applied as-is, anything else (including a still-partial
									// one, e.g. "#1a2") falls back to black until it becomes valid again.
									// While that's happening, the field must keep showing exactly what the user
									// is typing - the "changeColor" sync below would otherwise overwrite it
									// (e.g. back to "#000000" while they're still mid-way through a longer, valid
									// value) out from under them. So a live/debounced apply suppresses that sync;
									// only an explicit commit (blur or Enter, see normalizeDisplay below) lets the
									// field re-format to the color's canonical representation.
									var pendingHexInputApply = null;
									var suppressHexDisplaySync = false;
									function applyHexInputValue(typedValue, normalizeDisplay) {
										pendingHexInputApply = null;
										var colorString = hexColorPattern.test(typedValue) ? parseTypedHexValue(typedValue) : '#000000';
										suppressHexDisplaySync = !normalizeDisplay;
										applyColorValue(colorpickerInstance, colorString);
										suppressHexDisplaySync = false;
									}
									$hexInput.off('input.indicatorLabelHex change.indicatorLabelHex keydown.indicatorLabelHex');
									$hexInput.on('input.indicatorLabelHex', function () {
										var typedValue = $(this).val().trim();
										if (pendingHexInputApply) {
											$timeout.cancel(pendingHexInputApply);
										}
										pendingHexInputApply = $timeout(function () {
											applyHexInputValue(typedValue, false);
										}, HEX_INPUT_DEBOUNCE_MS);
									});
									// leaving the field (blur) or pressing Enter applies immediately instead of
									// waiting out the debounce, and normalizes the field's text (e.g. adds the
									// missing "#", expands a 3-digit shorthand, or shows "#000000" on invalid input)
									$hexInput.on('change.indicatorLabelHex', function () {
										if (pendingHexInputApply) {
											$timeout.cancel(pendingHexInputApply);
										}
										applyHexInputValue($(this).val().trim(), true);
									});
									$hexInput.on('keydown.indicatorLabelHex', function (event) {
										if (event.keyCode !== 13) {
											return;
										}
										event.preventDefault();
										if (pendingHexInputApply) {
											$timeout.cancel(pendingHexInputApply);
										}
										applyHexInputValue($(this).val().trim(), true);
									});

									// colorpicker's color changed some other way (dragging the sliders, arrow
									// keys, or the "setValue" call above) -> keep the hex field in sync with it
									$colorpickerEl.off('changeColor.indicatorLabelHex').on('changeColor.indicatorLabelHex', function (event) {
										if (!suppressHexDisplaySync) {
											$hexInput.val(displayValueForColor(event.color));
										}
									});
								});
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
