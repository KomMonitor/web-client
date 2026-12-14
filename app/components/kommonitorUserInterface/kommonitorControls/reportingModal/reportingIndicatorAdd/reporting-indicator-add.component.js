angular.module('reportingIndicatorAdd').component('reportingIndicatorAdd', {
	templateUrl : "components/kommonitorUserInterface/kommonitorControls/reportingModal/reportingIndicatorAdd/reporting-indicator-add.template.html",
	controller : ['$scope', '$http', '$timeout', '$interval', '__env', 'kommonitorDataExchangeService', 'kommonitorDiagramHelperService', 
	'kommonitorVisualStyleHelperService', 'kommonitorReachabilityHelperService', 'kommonitorLeafletScreenshotCacheHelperService', '$rootScope',
	function ReportingIndicatorAddController($scope, $http, $timeout, $interval, __env, kommonitorDataExchangeService, kommonitorDiagramHelperService, 
		kommonitorVisualStyleHelperService, kommonitorReachabilityHelperService, kommonitorLeafletScreenshotCacheHelperService, $rootScope) {

		this.kommonitorDataExchangeServiceInstance = kommonitorDataExchangeService;
		this.kommonitorLeafletScreenshotCacheHelperServiceInstance = kommonitorLeafletScreenshotCacheHelperService;

		const mercatorProjection_d3 = d3.geoMercator();

		$scope.template = undefined;
		$scope.untouchedTemplateAsString = "";
		
		$scope.indicatorNameFilter = "";
		$scope.poiNameFilter = "";
		$scope.selectedIndicator = undefined;
		$scope.selectedPoiLayer = undefined;
		$scope.availablePoiLayers = [];

		$scope.availableFeaturesBySpatialUnit = {};
		$scope.selectedSpatialUnit = undefined;
		$scope.selectedAreas = [];

		$scope.selectedTimestamps = [];
		$scope.indexOfFirstAreaSpecificPage = undefined;
		$scope.dateSlider = undefined;
		$scope.absoluteLabelPositions = [];
		$scope.echartsOptions = {
			map: {
				// "2017-12-31": ...
				// "2018-12-31": ...
			},
			bar: {
				// "2017-12-31": ...
				// "2018-12-31": ...
			},
			line: {}, // no timestamp needed here
		}
		$scope.echartsRegisteredMapNames = [];
		
		$scope.loadingData = false;
		$scope.diagramsPrepared = false;
		$scope.isFirstUpdateOnIndicatorOrPoiLayerSelection = true;
		$scope.showResetIsochronesBtn = false;

		$scope.lastPageOfAddedSectionPrepared = false;
		$scope.pagePreparationIndex = 0;
		$scope.pagePreparationSize = 0;

		$scope.preparationNeeded = true; // NEW: track if config changed and preparation is required

		$scope.pageToProcess = undefined;
		$scope.MAX_PREVIEW_AREA_SPECIFIC_PAGES = 3;
		$scope.MAX_PREVIEW_DATATABLE_PAGES = 3;

		// fixed palette for spatial-unit lines drawn on the linechart_overview/boxplot_overview group charts,
		// indexed by the spatial unit's position within its group - this is what keeps a given spatial unit's
		// line color identical between the timeseries chart and the boxplot chart of the same group.
		$scope.OVERVIEW_CHART_LINE_COLORS = ['#5470c6', '#91cc75', '#fac858', '#ee6666', '#73c0de', '#3ba272', '#fc8452', '#9a60b4', '#ea7ccc'];
		$scope.getOverviewChartLineColor = function(areaIndexWithinGroup) {
			return $scope.OVERVIEW_CHART_LINE_COLORS[areaIndexWithinGroup % $scope.OVERVIEW_CHART_LINE_COLORS.length];
		};

		// page types that can be split into several consecutive pages (area_specific/datatable pre-existing,
		// linechart_overview/boxplot_overview added for the spatial-unit-group charts) and therefore need the
		// same "only render the first few live, rest in background" preview throttling.
		$scope.PAGINATED_PAGE_TYPES = ['area_specific', 'datatable', 'linechart_overview', 'boxplot_overview'];

		$scope.isPageInPreview = function(page, index) {
			if(!$scope.PAGINATED_PAGE_TYPES.includes(page.type)) {
				return true;
			}

			// find index of this page among pages of the same type
			let samePages = $scope.template.pages.filter(p => p.type === page.type);
			let idx = samePages.indexOf(page);

			if (page.type === 'datatable') {
				return idx < $scope.MAX_PREVIEW_DATATABLE_PAGES;
			}
			// area_specific, linechart_overview, boxplot_overview
			return idx < $scope.MAX_PREVIEW_AREA_SPECIFIC_PAGES;
		};

		$scope.isLastPreviewPage = function(page, index) {
			if(!$scope.PAGINATED_PAGE_TYPES.includes(page.type)) {
				return false;
			}

			let samePages = $scope.template.pages.filter(p => p.type === page.type);
			let idx = samePages.indexOf(page);

			if (page.type === 'datatable') {
				return idx === ($scope.MAX_PREVIEW_DATATABLE_PAGES - 1);
			}
			return idx === ($scope.MAX_PREVIEW_AREA_SPECIFIC_PAGES - 1);
		};

		$scope.countBackgroundPages = function(page) {
			if (!$scope.template || !page) return 0;
			if(!$scope.PAGINATED_PAGE_TYPES.includes(page.type)) {
				return 0;
			}

			let samePages = $scope.template.pages.filter(p => p.type === page.type);

			if (page.type === 'datatable') {
				return Math.max(0, samePages.length - $scope.MAX_PREVIEW_DATATABLE_PAGES);
			}
			return Math.max(0, samePages.length - $scope.MAX_PREVIEW_AREA_SPECIFIC_PAGES);
		};

		$scope.isochronesTypeOfMovementMapping = {
			"foot-walking": "Fußgänger",
			"driving-car": "Auto",
			"cycling-regular": "Fahrrad",
			"wheelchair": "Barrierefrei",
			"buffer": "Puffer"
		}

		// page config is applied for the whole template and set within template.pageConfig later
		// in order to apply config on overview page and report generation 
		$scope.pageConfig = {
			mapLegendBackgroundColor: "rgba(255, 255, 255, 0.75)",
			showMapLabels: true,
			showRankingChartPerArea: true,
			showLineChartPerArea: true,
			showFreeText: true,
			showRankingMeanLine: true,
			showTitle: true,
			showSubtitle: true,
			showLogo: true,
			showFooterCreationInfo: true,
			showPageNumber: true,
			// max number of spatial units bundled into a single linechart_overview/boxplot_overview chart before
			// selectedAreas gets split into several consecutive chart pages (keeps legends/labels readable)
			maxAreasPerOverviewChart: 5,
			sections: {
				showOverviewSection_unclassified: true,
				showOverviewSection_classified: true,
				showBarchartOverview: true,
				showLinechartOverview: true,
				showBoxplotchartOverview: true,
				showAreaSpecific: true,
				showOverviewSection_reachability: true,
				showDatatable: true
			}
		}

		$scope.clearScreenshotCache = async function(){
			await kommonitorLeafletScreenshotCacheHelperService.clearScreenshotCache();

			// now retrigger the generation of all screenshots
			// by simply calling the changeBaseMap method
			// this will reinit all diagrams, including leafletScreenshots
			$scope.onChangeSelectedBaseMap();
		}

		$scope.checkVisibility = function(pageElement, page){
			switch(pageElement.type) {
				case "indicatorTitle-landscape":
				case "indicatorTitle-portrait": {
					return $scope.pageConfig.showTitle;
				}
	
				case "communeLogo-landscape":
				case "communeLogo-portrait": {
					return $scope.pageConfig.showLogo;
				}
				case "dataTimestamp-landscape":
				case "dataTimestamp-portrait": {
					return $scope.pageConfig.showSubtitle;
				}
				case "dataTimeseries-landscape":
				case "dataTimeseries-portrait": {
					return $scope.pageConfig.showSubtitle;
				}
				case "reachability-subtitle-landscape":
				case "reachability-subtitle-portrait": {
					return $scope.pageConfig.showSubtitle;
				}
				case "footerHorizontalSpacer-landscape":
				case "footerHorizontalSpacer-portrait": {
					return $scope.pageConfig.showFooterCreationInfo;
				}
				case "footerCreationInfo-landscape":
				case "footerCreationInfo-portrait": {  
					return $scope.pageConfig.showFooterCreationInfo;
				} 
				case "pageNumber-landscape":
				case "pageNumber-portrait": {
					return $scope.pageConfig.showPageNumber;
				}
				// template-specific elements
				case "map": {
					return true;
				}
				 // case "mapLegend" can be ignored since it is included in the map if needed
				  /*
					June 2025: we remove overallAverage and overallChange, overallAverage and selectionAverage from reporting overview pages.
				 */
				// case "overallAverage":
				// case "selectionAverage": {
				// 	return true;
				// }
				// case "overallChange":
				// case "selectionChange": {
				// 	return true;
				// }
				case "barchart": {
					if(page.type == 'area_specific'){
						return $scope.pageConfig.showRankingChartPerArea;
					}
					return true;					
				}
				case "linechart": {
					if(page.type == 'area_specific'){
						return $scope.pageConfig.showLineChartPerArea;
					}
					return true;
				}
				case "textInput": {
					return $scope.pageConfig.showFreeText;
				}
				case "datatable": {
					return $scope.pageConfig.sections.showDatatable;
				}
				default:{
					return true;
				}
			}
		}

		$scope.onChangePageConfig = function(){
			// just visual updates and make sure that config is set at selected template
			// in order to apply this config in overview and for report generation!
			$timeout(function(){
				$scope.loadingData = true; 
			})

			$scope.template.pageConfig = $scope.pageConfig;		

			$timeout(function(){
				$scope.loadingData = false; 
			}) 
		}

		$scope.onChangeMaxAreasPerOverviewChart = function(){
			if(!$scope.pageConfig.maxAreasPerOverviewChart || $scope.pageConfig.maxAreasPerOverviewChart < 1) {
				$scope.pageConfig.maxAreasPerOverviewChart = 1;
			}
			$scope.updateOverviewChartGroupsForTimeseriesTemplates($scope.selectedAreas);
			$scope.preparationNeeded = true; // regenerated pages are placeholders again until re-prepared
			$scope.onChangePageConfig();
		}

		$scope.onChangeShowPageSection = function(){
			$timeout(function(){
				$scope.loadingData = true; 
			})

			// now iterate over pages and adjust visibility according to settings
			// save that config at template level to adjust it in overview component and during export as well
			 for (const page of $scope.template.pages) {
				if(page.type == "map_overview_unclassified"){
					page.hidden = ! $scope.pageConfig.sections.showOverviewSection_unclassified;
					continue;
				}
				if(page.type == "map_overview_classified"){
					page.hidden = ! $scope.pageConfig.sections.showOverviewSection_classified;
					continue;
				}
				if(page.type == "barchart_overview"){
					page.hidden = ! $scope.pageConfig.sections.showBarchartOverview;
					continue;
				}
				if(page.type == "linechart_overview"){
					page.hidden = ! $scope.pageConfig.sections.showLinechartOverview;
					continue;
				}
				if(page.type == "boxplot_overview"){
					page.hidden = ! $scope.pageConfig.sections.showBoxplotchartOverview;
					continue;
				}
				if(page.type == "area_specific"){
					page.hidden = ! $scope.pageConfig.sections.showAreaSpecific;
					continue;
				}
				if(page.type == "map_overview_reachability"){
					page.hidden = ! $scope.pageConfig.sections.showOverviewSection_reachability;
					continue;
				}
				if(page.type == "datatable"){
					page.hidden = ! $scope.pageConfig.sections.showDatatable;
					continue;
				}
			 }


			$scope.template.pageConfig = $scope.pageConfig;

			$timeout(function(){
				$scope.loadingData = false; 
			}) 
		}

		$scope.selectedBaseMap = kommonitorDataExchangeService.baseLayerDefinitionsArray[1];

		$scope.onChangeSelectedBaseMap = async function(){
			// reinitiate page building from the scratch as easiest solution
			$timeout(function(){
				$scope.loadingData = true; 
				$scope.preparationNeeded = true;
			})

			kommonitorLeafletScreenshotCacheHelperService.resetCounter_keepingCurrentTargetFeatures(false);
			// await $scope.initializeAllDiagrams();	// new user workflow: onTriggerPreparationClicked method is the only place to start page generation

			$timeout(function(){
				$scope.loadingData = false; 
			}) 
		}

		// used to track template pages instead of using $$hashkey
		$scope.templatePageIdCounter = 1;

		$scope.filterTimeseriesIndicator = function(indicator) {
			// must have more than one applicable date
			return indicator.applicableDates && indicator.applicableDates.length > 1;
		  };

		$scope.filterReachabilityIndicator = function(indicator) {
			// filter for indicators that actually support the current spatial unit 			
			let supportsCurrentSpatialUnit = false;

			if(indicator.applicableSpatialUnits && indicator.applicableSpatialUnits.length > 0 && $scope.selectedSpatialUnit) {
				supportsCurrentSpatialUnit = indicator.applicableSpatialUnits.some( su => su.spatialUnitId === $scope.selectedSpatialUnit.spatialUnitId);
			}

			return supportsCurrentSpatialUnit
		  };
		
		// internal array changes do not work with ng-change
		$scope.$watchCollection('selectedAreas', function(newVal) {
			$scope.onSelectedAreasChanged(newVal)
		});

		$scope.onSelectedAreasChanged = function(newVal) {
			if( typeof($scope.template) === "undefined") return;
			$scope.loadingData = true;
			$scope.preparationNeeded = true; // Mark that config changed
			// to make things easier we remove all area-specific pages and recreate them using newVal
			// this approach is not optimized for performance and might have to change in the future

			// remove all area-specific pages
			$scope.template.pages = $scope.template.pages.filter( page => {
				return !page.hasOwnProperty("area")
			});

			let numberOfTargetSpatialUnitFeatures = 0;
			if(newVal && newVal.length){
				numberOfTargetSpatialUnitFeatures = newVal.length;				
			}			
			// reset leaflet screenshot helper service according to new  number of selected areas
			// add one page to display the total map of all selected spatial unit features
			numberOfTargetSpatialUnitFeatures ++;				
			kommonitorLeafletScreenshotCacheHelperService.resetCounter(numberOfTargetSpatialUnitFeatures, false);


			if($scope.template.name.includes("timestamp"))
				$scope.updateAreasForTimestampTemplates(newVal)
			if($scope.template.name.includes("timeseries")) {
				// must run first: it recalculates indexOfFirstAreaSpecificPage, which updateAreasForTimeseriesTemplates relies on
				$scope.updateOverviewChartGroupsForTimeseriesTemplates(newVal)
				$scope.updateAreasForTimeseriesTemplates(newVal)
			}
			if($scope.template.name.includes("reachability"))
				$scope.updateAreasForReachabilityTemplates(newVal)

			// skip automatic diagram update
			$scope.loadingData = false;
		}

		function removeCircularReferences(pages){			
			for (const page of pages) {
				for (const pageElement of page.pageElements) {
					if(pageElement.type === "map"){
						delete pageElement.leafletMap;
					}
				}
			}

			return pages;
		}

		$scope.updateAreasForTimestampTemplates = function(newVal) {
			let pagesToInsertPerTimestamp = [];
			// Find placeholder pages in untouched template
			let untouchedTemplate = angular.fromJson($scope.untouchedTemplateAsString);
			let placeholderPages = untouchedTemplate.pages.filter(p => p.type === 'area_specific' && !p.area);

			for(let area of newVal) {
				for(let placeholderPage of placeholderPages) {
					// get page to insert from untouched template
					let pageToInsert = angular.copy(placeholderPage);
					pageToInsert.area = area.name;
					pageToInsert.id = $scope.templatePageIdCounter++;
					pagesToInsertPerTimestamp.push(pageToInsert);
				}
			}

			// sort alphabetically by area name
			pagesToInsertPerTimestamp.sort( (a, b) => {
				let textA = a.area.toLowerCase();
				let textB = b.area.toLowerCase();
				return (textA < textB) ? -1 : (textA > textB) ? 1 : 0;
			})

			// insert area-specific pages for each timestamp
			// right now the area-specific part is missing and we have to figure out where it was.
			// get pages per timestamp -> insert new ones starting at indexOfFirstAreaSpecificPage -> replace per timestamp in $scope.template.pages
			if($scope.selectedTimestamps.length) {
				let idx = 0
				for(let timestamp of $scope.selectedTimestamps) {

					// pagesForTimestamp is the template-section for that timestamp
					let pagesForTimestamp = $scope.template.pages.filter( page => {
						let dateEl = page.pageElements.find( el => {
							return el.type.includes("dataTimestamp-")
						});
						
						return dateEl.text === timestamp.name
					});
					// set index to first page of that timestamp
					// this is where we want to start replacing pages later
					idx = $scope.template.pages.indexOf( pagesForTimestamp[0] )
					// create a deep copy so we can assign new ids
					// we must remove leafletMap, as this causes CircularReference Errors
					// it will be added again during page creation anyway
					pagesForTimestamp = removeCircularReferences(pagesForTimestamp);
					pagesForTimestamp = JSON.parse(JSON.stringify(pagesForTimestamp));
					
					// setup pages before inserting
					for(let pageToInsert of pagesToInsertPerTimestamp) {

						let titleEl = pageToInsert.pageElements.find( el => {
							return el.type.includes("indicatorTitle-")
						});
						titleEl.text = $scope.selectedIndicator.indicatorName + " [" + $scope.selectedIndicator.unit + "]";
						if(pageToInsert.area) {
							titleEl.text += ", " + pageToInsert.area
						}
						titleEl.isPlaceholder = false;

						let dateEl = pageToInsert.pageElements.find( el => {
							return el.type.includes("dataTimestamp-")
						});

						dateEl.text = timestamp.name;
						dateEl.isPlaceholder = false;

						// diagrams have to be inserted later because the div element does not yet exist
					}

					let numberOfPagesToReplace = pagesForTimestamp.length;
					// insert area-specific pages
					pagesToInsertPerTimestamp = JSON.parse(JSON.stringify(pagesToInsertPerTimestamp));
					for(let page of pagesToInsertPerTimestamp)
						page.id = $scope.templatePageIdCounter++;
					pagesForTimestamp.splice($scope.indexOfFirstAreaSpecificPage, 0, ...pagesToInsertPerTimestamp)
					// assign new ids
					for(let page of pagesForTimestamp)
						page.id = $scope.templatePageIdCounter++;
					// then replace the whole timstamp-section with the new pages
					$scope.template.pages.splice(idx, numberOfPagesToReplace, ...pagesForTimestamp)
				}
			} else {
				pagesToInsertPerTimestamp = JSON.parse(JSON.stringify(pagesToInsertPerTimestamp));
				for(let page of pagesToInsertPerTimestamp)
					page.id = $scope.templatePageIdCounter++;
				// no timestamp selected, which makes inserting easier
				$scope.template.pages.splice($scope.indexOfFirstAreaSpecificPage, 0, ...pagesToInsertPerTimestamp)
			}
		}

		$scope.updateAreasForTimeseriesTemplates = function(newVal) {
			let pagesToInsert = [];
			// Find placeholder pages in untouched template
			let untouchedTemplate = angular.fromJson($scope.untouchedTemplateAsString);
			let placeholderPages = untouchedTemplate.pages.filter(p => p.type === 'area_specific' && !p.area);

			for(let area of newVal) {
				for(let placeholderPage of placeholderPages) {
					// get pages to insert from untouched template
					let pageToInsert = angular.copy(placeholderPage);
					pageToInsert.area = area.name;
					pageToInsert.id = $scope.templatePageIdCounter++;
					pagesToInsert.push(pageToInsert);
				}
			}

			// sort alphabetically by area name
			pagesToInsert.sort( (a, b) => {
				let textA = a.area.toLowerCase();
				let textB = b.area.toLowerCase();
				return (textA < textB) ? -1 : (textA > textB) ? 1 : 0;
			});

			// since we are dealing with a timeseries we don't have to care about inserting area-pages multiple times for different timestamps
			// we do it only once

			// setup pages before inserting
			for(let pageToInsert of pagesToInsert) {

				let titleEl = pageToInsert.pageElements.find( el => {
					return el.type.includes("indicatorTitle-")
				});
				titleEl.text = $scope.selectedIndicator.indicatorName + " [" + $scope.selectedIndicator.unit + "]";
				if(pageToInsert.area) {
					titleEl.text += ", " + pageToInsert.area
				}
				titleEl.isPlaceholder = false;

				let dateEl = pageToInsert.pageElements.find( el => {
					return el.type.includes("dataTimeseries-")
				});
				let includeInBetweenValues = false
				let dsValues = $scope.getFormattedDateSliderValues(includeInBetweenValues);
				dateEl.text = dsValues.from + " - " + dsValues.to;
				dateEl.isPlaceholder = false;

				// diagrams have to be inserted later because the div element does not yet exist
			}

			// insert area-specific pages
			pagesToInsert= JSON.parse(JSON.stringify(pagesToInsert));
			for(let page of pagesToInsert)
				page.id = $scope.templatePageIdCounter++;
			$scope.template.pages.splice($scope.indexOfFirstAreaSpecificPage, 0, ...pagesToInsert)
		}

		// splits selectedAreas into groups of at most pageConfig.maxAreasPerOverviewChart spatial units and
		// re-creates the linechart_overview/boxplot_overview pages accordingly (one pair of pages per group),
		// so that each resulting chart keeps a readable legend/label for the spatial units it contains.
		// always rebuilt from scratch from the untouched template, mirroring updateAreasForTimeseriesTemplates.
		$scope.updateOverviewChartGroupsForTimeseriesTemplates = function(newVal) {
			let untouchedTemplate = angular.fromJson($scope.untouchedTemplateAsString);
			let linechartPrototype = untouchedTemplate.pages.find(p => p.type === 'linechart_overview');
			let boxplotPrototype = untouchedTemplate.pages.find(p => p.type === 'boxplot_overview');

			if(!linechartPrototype && !boxplotPrototype) return;

			// remember where the overview pages currently sit, then remove all of them - they get rebuilt from the prototype
			let insertionIndex = $scope.template.pages.findIndex(p => p.type === 'linechart_overview' || p.type === 'boxplot_overview');
			if(insertionIndex === -1) insertionIndex = $scope.indexOfFirstAreaSpecificPage;

			$scope.template.pages = $scope.template.pages.filter( page => {
				return page.type !== 'linechart_overview' && page.type !== 'boxplot_overview';
			});

			let areaNames = (newVal || []).map( el => el.name );
			let groupSize = $scope.pageConfig.maxAreasPerOverviewChart;
			if(!groupSize || groupSize < 1) groupSize = 6;

			let groups = [];
			for(let i = 0; i < areaNames.length; i += groupSize) {
				groups.push(areaNames.slice(i, i + groupSize));
			}
			// keep a single (empty) placeholder group so the overview charts stay visible before any area is selected
			if(groups.length === 0) groups.push([]);

			let setupClonedOverviewPage = function(prototype, areaGroup, groupIndex, groupCount) {
				let page = angular.copy(prototype);
				page.areaGroup = areaGroup;
				page.overviewGroupIndex = groupIndex;
				page.overviewGroupCount = groupCount;
				page.id = $scope.templatePageIdCounter++;

				let titleEl = page.pageElements.find( el => el.type.includes("indicatorTitle-"));
				if(titleEl && $scope.selectedIndicator) {
					titleEl.text = $scope.selectedIndicator.indicatorName + " [" + $scope.selectedIndicator.unit + "]";
					if(groupCount > 1) titleEl.text += " – Gruppe " + (groupIndex + 1) + "/" + groupCount;
					titleEl.isPlaceholder = false;
				}

				let dateEl = page.pageElements.find( el => el.type.includes("dataTimeseries-"));
				if(dateEl) {
					let includeInBetweenValues = false;
					let dsValues = $scope.getFormattedDateSliderValues(includeInBetweenValues);
					dateEl.text = dsValues.from + " - " + dsValues.to;
					dateEl.isPlaceholder = false;
				}

				return page;
			};

			let newOverviewPages = [];
			// keep the original relative order: all linechart groups first, then all boxplot groups
			if(linechartPrototype) {
				groups.forEach( (areaGroup, groupIndex) => {
					newOverviewPages.push(setupClonedOverviewPage(linechartPrototype, areaGroup, groupIndex, groups.length));
				});
			}
			if(boxplotPrototype) {
				groups.forEach( (areaGroup, groupIndex) => {
					newOverviewPages.push(setupClonedOverviewPage(boxplotPrototype, areaGroup, groupIndex, groups.length));
				});
			}

			$scope.template.pages.splice(insertionIndex, 0, ...newOverviewPages);

			// area-specific pages are always inserted right after the (now variable-length) overview section
			$scope.indexOfFirstAreaSpecificPage = insertionIndex + newOverviewPages.length;
		}

		$scope.updateAreasForReachabilityTemplates = function(newVal) {
			// we only have one timestamp here (the most recent one)
			let pagesToInsert = [];
			// Find placeholder pages in untouched template
			let untouchedTemplate = angular.fromJson($scope.untouchedTemplateAsString);
			let placeholderPages = untouchedTemplate.pages.filter(p => p.type === 'area_specific' && !p.area);

			for(let area of newVal) {
				for(let placeholderPage of placeholderPages) {
					// get pages to insert from untouched template
					let pageToInsert = angular.copy(placeholderPage);
					pageToInsert.area = area.name;
					pageToInsert.id = $scope.templatePageIdCounter++;
					pagesToInsert.push(pageToInsert);
				}
			}

			// sort alphabetically by area name
			pagesToInsert.sort( (a, b) => {
				let textA = a.area.toLowerCase();
				let textB = b.area.toLowerCase();
				return (textA < textB) ? -1 : (textA > textB) ? 1 : 0;
			});

			// we select the most recent timestamp programmatically and don't allow user to change it, so this should be 1 here
			if($scope.selectedTimestamps.length === 1) {

				// setup pages before inserting
				for(let pageToInsert of pagesToInsert) {

					let titleEl = pageToInsert.pageElements.find( el => {
						return el.type.includes("indicatorTitle-")
					});
					titleEl.text = "Entfernungen für " + $scope.selectedPoiLayer.datasetName;
					if(pageToInsert.area) {
						titleEl.text += ", " + pageToInsert.area
					}
					titleEl.isPlaceholder = false;

					let subtitleEl = pageToInsert.pageElements.find( el => {
						return el.type.includes("reachability-subtitle-")
					});
					subtitleEl.text = $scope.selectedTimestamps[0].name;
					if($scope.isochrones)
						subtitleEl.text += ", " + $scope.isochronesTypeOfMovementMapping[$scope.typeOfMovement];
					if($scope.selectedIndicator)
						subtitleEl.text += ", " + $scope.selectedIndicator.indicatorName;
					subtitleEl.isPlaceholder = false;

					// diagrams have to be inserted later because the div element does not yet exist
				}

				// create a deep copy so we can assign new ids
				pagesToInsert = JSON.parse(JSON.stringify(pagesToInsert));
				let numberOfPagesToReplace = $scope.template.pages.length-2 // basically everything until the end of the template (-2 because we start at second page)
				// insert area-specific pages
				for(let page of pagesToInsert)
					page.id = $scope.templatePageIdCounter++;

				$scope.template.pages.splice($scope.indexOfFirstAreaSpecificPage, numberOfPagesToReplace, ...pagesToInsert)
			}
		}



		// internal array changes do not work with ng-change
		$scope.$watchCollection('selectedTimestamps', function(newVal, oldVal) {

			if( typeof($scope.template) === "undefined") return;
			$scope.loadingData = true;
			$scope.preparationNeeded = true;

			// get difference between old and new value (the timestamps selected / deselected)
			let difference = oldVal
				.filter(x => !newVal.includes(x))
				.concat(newVal.filter(x => !oldVal.includes(x)));
			
			// if selected
			if(newVal.length > oldVal.length) {
				// if this was the first timestamp
				if(newVal.length === 1) {
					// no need to insert pages, we just replace the placeholder timestamp
					for(let page of $scope.template.pages) {
						for(let pageElement of page.pageElements) {
							if(pageElement.type.includes("dataTimestamp-")) {
								pageElement.text = difference[0].name;
								pageElement.isPlaceholder = false;
							}
						}
					}
				}
				
				if(newVal.length > 1) {
					for(let timestampToInsert of difference) {

						// setup pages to insert first
						let pagesToInsert = angular.fromJson($scope.untouchedTemplateAsString).pages;
						for(let page of pagesToInsert) {
							page.id = $scope.templatePageIdCounter++;
						}
						// insert additional page for each selected area, replace the placeholder page
						let areaSpecificPages = [];
						// Find placeholder pages in untouched template
						let untouchedTemplate = angular.fromJson($scope.untouchedTemplateAsString);
						let placeholderPages = untouchedTemplate.pages.filter(p => p.type === 'area_specific' && !p.area);

						// copy placeholder page for each selected area
						for(let area of $scope.selectedAreas) {
							for(let placeholderPage of placeholderPages) {
								let page = angular.copy(placeholderPage);
								page.area = area.name;
								page.id = $scope.templatePageIdCounter++;
								areaSpecificPages.push(page);
							}
						}

						// sort alphabetically by area name
						areaSpecificPages.sort( (a, b) => {
							let textA = a.area.toLowerCase();
							let textB = b.area.toLowerCase();
							return (textA < textB) ? -1 : (textA > textB) ? 1 : 0;
						})

						// remove placeholders
						pagesToInsert.splice($scope.indexOfFirstAreaSpecificPage, placeholderPages.length, ...areaSpecificPages)

						// setup pages before inserting them
						for(let pageToInsert of pagesToInsert) {
							for(let pageElement of pageToInsert.pageElements) {

								if(pageElement.type.includes("indicatorTitle-")) {
									pageElement.text = $scope.selectedIndicator.indicatorName + " [" + $scope.selectedIndicator.unit + "]";
									if(pageToInsert.area) {
										pageElement.text += ", " + pageToInsert.area
									}
									pageElement.isPlaceholder = false;
								}

								if(pageElement.type.includes("dataTimestamp-")) {
									pageElement.text = timestampToInsert.name;
									pageElement.isPlaceholder = false;
								}
							}
						}

						// determine position to insert pages (ascending timestamps) and insert them
						// iterate pages and check timestamp for each one
						let pagesInserted = false;
						for(let i=$scope.template.pages.length-1; i>=0; i--) { //iterate in reverse because we might extend the array while iterating
							let page = $scope.template.pages[i];

							for(let pElement of page.pageElements) {
								if(pElement.type.includes("dataTimestamp-")) {
									// compare timestamps
									let date1 = timestampToInsert.name;
									let date2 = pElement.text;
									let date1Updated = new Date(date1.replace(/-/g,'/'));  
									let date2Updated = new Date(date2.replace(/-/g,'/'));
									
									// if page timestamp is newer than difference timestamp
									if(date1Updated > date2Updated) {
										// insert pages before pages with that timestamp
										// i+1 because we want to insert after the page that has the older timestamp
										$scope.template.pages.splice(i+1, 0, ...pagesToInsert);

										pagesInserted = true;
									}
								}
							}

							if(pagesInserted) {
								break;
							}
						}
						
						if( !pagesInserted ) { // happens if the timestamp to insert is the oldest one
							$scope.template.pages.splice(0, 0, ...pagesToInsert); //prepend pages
						}
					}

					// in case all timestamps were added at once and none was present before we still have placeholder pages at this point
					// all other pages got prepended since we compared against an invalid date.
					// remove those pages
					for(let i=$scope.template.pages.length-1; i>=0; i--) { //iterate in reverse because we might extend the array while iterating
						let page = $scope.template.pages[i];
						for(let pElement of page.pageElements) {
							if(pElement.type.includes("dataTimestamp-")) {
								if(pElement.isPlaceholder) {
									$scope.template.pages.splice(i, 1);
								}
							}
						}
					}
				}
			}

			// if deselected
			if(newVal.length < oldVal.length) {
				// if it was the last one
				if(newVal.length === 0) {
					let cleanTemplate = angular.fromJson($scope.untouchedTemplateAsString);
					for(let page of cleanTemplate.pages) {
						page.id = $scope.templatePageIdCounter++;
					}
					$scope.template = cleanTemplate;
				} else {
					// remove all pages that belong to removed timestamps
					for(let timestampToRemove of difference) {
						$scope.template.pages = $scope.template.pages.filter( page => {
							let timestampEl = page.pageElements.find( el => {
								return el.type.includes("dataTimestamp-")
							})

							return timestampEl.text != timestampToRemove.name;
						});
					}
				}
			}

			// There is one more special case for the reachbility template, where we only have one timestamp set at all times,
			// but that one might change if we change the spatial unit
			if(newVal.length === oldVal.length && newVal.length === 1 && newVal[0].name != oldVal[0].name) {
				// simply update the timestamp on all pages
				for(let page of $scope.template.pages) {
					for(let pageElement of page.pageElements) {
						if(pageElement.type.includes("reachability-subtitle-")) {
							pageElement.text = newVal[0].name;
							if($scope.isochrones)
								pageElement.text += ", " + $scope.isochronesTypeOfMovementMapping[$scope.typeOfMovement];
							if($scope.selectedIndicator)
								pageElement.text += ", " + $scope.selectedIndicator.indicatorName;
						}
						break;
					}
				}
			}

			$scope.loadingData = false;

			// function updateDiagrams() {
			// 	if($scope.diagramsPrepared) {
			// 		$interval.cancel(updateDiagramsInterval); // code below still executes once
			// 	} else {
			// 		return;
			// 	}

			// 	$timeout(async function() {
			// 		if($scope.isFirstUpdateOnIndicatorOrPoiLayerSelection) {
			// 			// Skip the update but set variable to false, so diagrams get updated on time update
			// 			// (relevant for indicator selection only)
			// 			$scope.isFirstUpdateOnIndicatorOrPoiLayerSelection = false;
			// 		} else {
			// 			// indicator selection is optional in reachability template only
			// 			if($scope.selectedIndicator) {
			// 				for(let timestamp of $scope.selectedTimestamps) {
			// 					let classifyUsingWholeTimeseries = false;
			// 					let isTimeseries = false;
			// 					$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, timestamp.name, classifyUsingWholeTimeseries, isTimeseries, undefined, undefined);
			// 				}
			// 			} else {
			// 				$scope.reachabilityTemplateGeoMapOptions = $scope.prepareReachabilityEchartsMap();
			// 			}

			// 			await $scope.initializeAllDiagrams();
			// 			// if(!$scope.template.name.includes("reachability")) {
			// 			// 	// in reachability template we have to update leaflet maps, too
			// 			// 	$scope.loadingData = false;
			// 			// }
			// 			$scope.loadingData = false;
			// 		}
			// 	});
				
			// }

			// let updateDiagramsInterval = $interval(updateDiagrams, 0, 100)
		});

		$scope.$on("reportingConfigureNewIndicatorShown", function(event, data) {
			$scope.initialize(data);
		});

		$scope.$on("reportingConfigureNewPoiLayerShown", function(event, data) {
			$scope.initialize(data);
		});

		$scope.$on("abortReportGeneration", function() {
			$scope.onAbortPreparationClicked();
		});

		$scope.initialize = function(data) {
			$scope.loadingData = true;
			let template = data[0];
			// deep copy template before any changes are made.
			// this is needed when additional timestamps are inserted.
			$scope.untouchedTemplateAsString = angular.toJson(template)
			// give each page a unique id to track it by in ng-repeat
			for(let page of template.pages) {
				page.id = $scope.templatePageIdCounter++;
			}
			$scope.template = template;

			// determine index dynamically, because it changes when we filter for orientation
			$scope.indexOfFirstAreaSpecificPage = $scope.template.pages.findIndex(p => p.type === 'area_specific');

			// activate correct starting tab and pane
			let isReachability = $scope.template.name.includes("reachability");
			let startTabId = isReachability ? "reporting-add-indicator-tab1" : "reporting-add-indicator-tab3";
			let startPaneId = isReachability ? "pois" : "indicators";

			let tabList = document.querySelectorAll("#reporting-add-indicator-tab-list li");
			let tabPanes = document.querySelectorAll("#reporting-add-indicator-tab-content > .tab-pane");
			
			for(let tab of tabList) {
				if(tab.id === startTabId) tab.classList.add("active");
				else tab.classList.remove("active");
			}
			for(let pane of tabPanes) {
				if(pane.id === startPaneId) pane.classList.add("active");
				else pane.classList.remove("active");
			}

			$scope.initializeDualLists();

			$scope.availablePoiLayers = kommonitorDataExchangeService.availableGeoresources.filter(georesource => georesource.isPOI);

			$scope.loadingData = false;
		}

		$scope.initializeDualLists = function() {
			$scope.dualListAreasOptions = {
				label: 'Bereiche',
				boxItemsHeight: 'md',
				items: [],
				button: {leftText: "Alle auswählen" , rightText: "Alle entfernen"},
				selectedItems: []
			};

			$scope.dualListTimestampsOptions = {
				label: 'Zeitpunkte',
				boxItemsHeight: 'md',
				items: [],
				button: {leftText: "Alle auswählen" , rightText: "Alle entfernen"},
				selectedItems: []
			};

			$scope.dualListSpatialUnitsOptions = {
				label: 'Raumebenen',
				boxItemsHeight: 'md',
				items: [],
				button: {leftText: "Alle auswählen" , rightText: "Alle entfernen"},
				selectedItems: []
			};
		}

		$scope.queryMostRecentGeoresourceFeatures = async function(georesource) {
			// Most likely this is only a temporary method
			// It checks the availablePeriodsOfValidity and takes the most recent one to query features.

			let timestamp = georesource.availablePeriodsOfValidity.at(-1).startDate;
			let timestampSplit = timestamp.split("-")
			let year = timestampSplit[0];
			let month = timestampSplit[1];
			let day = timestampSplit[2];

			let url = kommonitorDataExchangeService.getBaseUrlToKomMonitorDataAPI_spatialResource()
			url += "/georesources/" + georesource.georesourceId + "/" + year + "/" + month + "/" + day
			// send request
			return await $http({
				url: url,
				method: "GET"
			}).then(function successCallback(response) {
					return response.data;
				}, function errorCallback(error) {
					$scope.loadingData = false;
					kommonitorDataExchangeService.displayMapApplicationError(error);
					console.error(error);
			});
		}

		$rootScope.$on("screenshotsForCurrentSpatialUnitUpdate", function(event){
			// update ui to enable button
			setTimeout(function() {
				$scope.$digest();
			})			
		});


		$scope.onSpatialUnitChanged = async function(selectedSpatialUnit) {
			$scope.loadingData = true;		
			$scope.preparationNeeded = true;	

			$("#reporting-spatialUnitChangeWarning").hide();
			$scope.timeseriesAdjustedOnSpatialUnitChange = false;
			await $scope.updateAreasInDualList() // after that spatialUnitFeatures are available
			// kommonitorLeafletScreenshotCacheHelperService.clearScreenshotMap();

			let validTimestamps = []
			// There might be different valid timestamps for the new spatial unit.
			if($scope.selectedIndicator) {
				validTimestamps = getValidTimestampsForSpatialUnit( selectedSpatialUnit );
			
				// Check if the currently selected timestamps are also available for the new spatial unit.
				// If one is not, deselect is and show an info to user
				let selectedTimestamps_old = [...$scope.selectedTimestamps];
				$scope.selectedTimestamps = $scope.selectedTimestamps.filter( el => {
					return validTimestamps.includes(el.name);
				});
				// if any timestamp was deselected show a warning alert
				// except for reachability template, it doesn't matter there
				if(selectedTimestamps_old.length > $scope.selectedTimestamps.length && !$scope.template.name.includes("-reachability")) {
					$("#reporting-spatialUnitChangeWarning").show();
				}
			} else {
				// without selected indicator we have to fall back to the last update of the new spatial unit
				let mostRecentTimestampName = $scope.selectedSpatialUnit.metadata.lastUpdate;
				validTimestamps.push(mostRecentTimestampName)
			}
			
			if($scope.template.name.includes("timeseries")) {
				// Similar procedure as with timestamps
				let oldTimeseries = $scope.getFormattedDateSliderValues(true);
				
				let from = new Date($scope.dateSlider.result.from_value);
				let to = new Date($scope.dateSlider.result.to_value);
				let filteredTimeseries = validTimestamps.filter( el => {
					let date = new Date(el);
					date.setHours(0); // remove time-offset...TODO is there a better way?
					return from <= date && date <= to;
				});

				let isEqualTimeseries = (oldTimeseries.dates.length == filteredTimeseries.length) && oldTimeseries.dates.every(function(element, index) {
					return element === filteredTimeseries[index];
				});
				
				if( !isEqualTimeseries) {
					// timeseries changed
					$("#reporting-spatialUnitChangeWarning").show();
					// try to set slider to previously selected timestamps
					if(validTimestamps.includes(oldTimeseries.from) && validTimestamps.includes(oldTimeseries.to)) {
						$scope.dateSlider = $scope.initializeDateRangeSlider( validTimestamps, filteredTimeseries[0], filteredTimeseries.at(-1));	
					} else {
						$scope.dateSlider = $scope.initializeDateRangeSlider( validTimestamps );	
						$scope.timeseriesAdjustedOnSpatialUnitChange = true; // show additional text in warning alert
					}
				} else {
					// the selected part of the timeseries has the same dates so we don't have to show a warning
					// but the timeseries could still include older or newer dates
					$scope.dateSlider = $scope.initializeDateRangeSlider( validTimestamps, filteredTimeseries[0], filteredTimeseries.at(-1));
				}
			}
			
			// prepare arrays for updateDualList
			validTimestamps = validTimestamps.map( el => {
				return {
					properties: {
						NAME: el
					}
				}
			});
			let timestampsToSelect = $scope.selectedTimestamps.map( el => {
				return {
					properties: {
						NAME: el.name
					}
				}
			});
			
			$scope.updateDualList($scope.dualListTimestampsOptions, validTimestamps, timestampsToSelect);

			
			
			// fire $watch('selectedAreas') function manually to remove pages
			$scope.selectedAreas = [];
			$scope.onSelectedAreasChanged( $scope.selectedAreas , undefined)
			// updateAreasInDualList does not trigger diagram updates
			// we have the wrong geometries set at this point, causing area selection to fail.
			// echarts requires properties.name to be present, create it from properties.NAME unless it exists
			let features;
			if($scope.template.name.includes("reachability")) {
				if($scope.selectedIndicator) {
					features = $scope.availableFeaturesBySpatialUnit[ $scope.selectedSpatialUnit.spatialUnitName ];
				} else {
					features = $scope.availableFeaturesBySpatialUnit[ $scope.selectedSpatialUnit.spatialUnitLevel ];
				}
				features = $scope.createLowerCaseNameProperty(features);
				$scope.geoJsonForReachability = { features: features }
			} else {
				features = $scope.availableFeaturesBySpatialUnit[ $scope.selectedSpatialUnit.spatialUnitName ];
				features = $scope.createLowerCaseNameProperty(features);
				let geoJSON = { features: features }
				$scope.selectedIndicator.geoJSON = geoJSON;
			}
			

			// no need to check if diagrams are prepared here since we have to prepare them again anyway
			$timeout(async function() {
				// prepare diagrams for all selected timestamps with all features
				// Preparing all diagrams is not possible without an indicator, which might happen in the reachability template
				// User selects a poi layer first and we set the most recent timestamp programmatically, triggering this function without selected Indicator
				// We only need an echarts geoMap to show isochrones, POIs and spatial unit borders
				if($scope.selectedIndicator) {
					if($scope.template.name.includes("reachability")) {
						$scope.reachabilityTemplateGeoMapOptions = $scope.prepareReachabilityEchartsMap();
					} else if ($scope.template.name.includes("timeseries")) {
						let values = $scope.getFormattedDateSliderValues(true);
						let classifyUsingWholeTimeseries = false;
						let isTimeseries = true;
						$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, values.to, classifyUsingWholeTimeseries, isTimeseries, values.from, values.to);
						// prepare diagrams again for most recent timestamp of slider and for whole timeseries (changes).
						classifyUsingWholeTimeseries = true;
						isTimeseries = false;
						$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, values.to, classifyUsingWholeTimeseries, isTimeseries, undefined, undefined);
					} else {
						for(let timestamp of $scope.selectedTimestamps) {
							let classifyUsingWholeTimeseries = false;
							let isTimeseries = false;
							$scope.prepareDiagrams($scope.selectedIndicator, selectedSpatialUnit, timestamp.name, classifyUsingWholeTimeseries, isTimeseries, undefined, undefined);
						}	
					}
				} else {
					$scope.reachabilityTemplateGeoMapOptions = $scope.prepareReachabilityEchartsMap();
				}

				// await $scope.initializeAllDiagrams();  // new user workflow: onTriggerPreparationClicked method is the only place to start page generation
				// if(!$scope.template.name.includes("reachability")) {
				// 	// in reachability template we have to update leaflet maps, too
				// 	$scope.loadingData = false;
				// }
				$scope.loadingData = false;
			});
		}

		/**
		 * Updates the areas dual list data
		 * Queries DataManagement API if needed.
		 */
		$scope.updateAreasInDualList = async function() {
			// this happens for the reachability template on poi selection
			if(typeof($scope.selectedIndicator) === "undefined") {
				let spatialUnit = $scope.selectedSpatialUnit ?
					$scope.selectedSpatialUnit :
					$scope.selectedIndicator.applicableSpatialUnits[0]
				// query spatial unit features using the most recent date
				let data = await $scope.queryFeatures(undefined, $scope.selectedSpatialUnit);
				$scope.availableFeaturesBySpatialUnit[spatialUnit.spatialUnitLevel] = data.features
				let allAreas = $scope.availableFeaturesBySpatialUnit[spatialUnit.spatialUnitLevel]
				$scope.updateDualList($scope.dualListAreasOptions, allAreas, undefined) // don't select any areas
			} else {
				let indicator = $scope.selectedIndicator;
			
				let spatialUnit = $scope.selectedSpatialUnit ?
					$scope.selectedSpatialUnit :
					$scope.selectedIndicator.applicableSpatialUnits[0]
				let indicatorId = indicator.indicatorId;

				// on indicator change
				if($scope.availableFeaturesBySpatialUnit.indicatorId != indicator.indicatorId) {
					// clear all cached features
					$scope.availableFeaturesBySpatialUnit = {};
					$scope.availableFeaturesBySpatialUnit.indicatorId = indicatorId;
	
					let data = await $scope.queryFeatures(indicatorId, spatialUnit)
					// save response to scope to avoid further requests
					$scope.availableFeaturesBySpatialUnit[spatialUnit.spatialUnitName] = data.features
				} else {
					// same indicator
					if (!$scope.availableFeaturesBySpatialUnit[spatialUnit.spatialUnitName]) {
						let data = await $scope.queryFeatures(indicatorId, spatialUnit)
						// save response to scope to avoid further requests
						$scope.availableFeaturesBySpatialUnit[spatialUnit.spatialUnitName] = data.features
					}
				}
	
				let allAreas = $scope.availableFeaturesBySpatialUnit[spatialUnit.spatialUnitName]
				$scope.updateDualList($scope.dualListAreasOptions, allAreas, undefined) // don't select any areas
	
			}
			
			setTimeout(function(){
				$scope.$digest();
			});
		}

		/**
		 * Queries DataManagement API to get features of given indicator.
		 * If no indicator id is provided the spatial unit endpoint is queried
		 * Result is stored to scope to avoid further requests.
		 * @param {*} indicator | selected indicator
		 */
		$scope.queryFeatures = async function(indicatorId, spatialUnit) {
			// build request
			// query different endpoints depending on if we have an indicator or not
			let url;
			if(!indicatorId) {
				let date = spatialUnit.metadata.lastUpdate.split("-")
				let year = date[0]
				let month = date[1]
				let day = date[2]
				url = kommonitorDataExchangeService.getBaseUrlToKomMonitorDataAPI_spatialResource() +
					"/spatial-units/" + spatialUnit.spatialUnitId + "/" + year + "/" + month + "/" + day; 
			} else {
				url = kommonitorDataExchangeService.getBaseUrlToKomMonitorDataAPI_spatialResource() +
					"/indicators/" + indicatorId + "/" + spatialUnit.spatialUnitId;
			}
			// send request
			return await $http({
				url: url,
				method: "GET"
			}).then(function successCallback(response) {
				return response.data;
			}, function errorCallback(error) {
				// called asynchronously if an error occurs
				// or server returns response with an error status.
				$scope.loadingData = false;
				kommonitorDataExchangeService.displayMapApplicationError(error);
				console.error(error);
			});
		}

		/**
		 * 
		 * @param {*} options | scope options obj for dualList to update
		 * @param {*} data | new data (all data, including entries that get selected and removed from left side), format like:
		 * 
		 * [
		 * 	{
		 * 		properties: {
		 * 			NAME: ...
		 * 		}
		 *  }, {
		 *		...
		 *  }]
		 * @param {*} selectedItems | optional, the items that should be selected after the update
		 */
		$scope.updateDualList = function(options, data, selectedItems) {
			options.selectedItems = [];

			if(options.label == "Bereiche"){
				let numberOfTargetSpatialUnitFeatures = 0;
				if(selectedItems && selectedItems.length){
					numberOfTargetSpatialUnitFeatures = selectedItems.length;
				}
				// add one page to display the total map of all selected spatial unit features
				numberOfTargetSpatialUnitFeatures ++;
				
				kommonitorLeafletScreenshotCacheHelperService.resetCounter(numberOfTargetSpatialUnitFeatures, false);
			}
			

			let dualListInput = data.map( el => {
				return {"name": el.properties.NAME} // we need this as an object for kommonitorDataExchangeService.createDualListInputArray
			});
			dualListInput = kommonitorDataExchangeService.createDualListInputArray(dualListInput, "name");
			options.items = dualListInput;

			// $timeout is needed because we want to click on an element to select it.
			// therefore we have to wait until the dual list is updated and the dom node exists
			$timeout( function() {
				// if there are items to select
				if(selectedItems && selectedItems.length > 0) {
					// if all items should be selected we can use the "select all" button for better performance
					if(data.length === selectedItems.length) {
						let dualListBtnElement = undefined;
						switch(options.label) {
							case "Zeitpunkte":
								dualListBtnElement = document.querySelectorAll("#reporting-indicator-add-timestamps-dual-list .duallistButton")[0];
								break;
							case "Bereiche":
								dualListBtnElement = document.querySelectorAll("#reporting-indicator-add-areas-dual-list .duallistButton")[0];
								break;
							case "Raumebenen":
								dualListBtnElement = document.querySelectorAll("#reporting-indicator-add-spatialUnits-dual-list .duallistButton")[0];
								break;
						}
						dualListBtnElement.click();
					} else {
						for(let item of selectedItems) {
							if(item.hasOwnProperty("properties")) {
								if(item.properties.hasOwnProperty("NAME")) {
									let name = item.properties.NAME
									// remove item to select from left side and add to right side
									// we can't filter programmatically here because the changes won't get applied to scope variables
									// not even with $scope.$digest in a $timeout
									// instead we click on the elements
									// get dom element by name
									let arr = [];
									switch(options.label) {
										case "Zeitpunkte":
											arr = Array.from(document.querySelectorAll("#reporting-indicator-add-timestamps-dual-list a"));
											break;
										case "Bereiche":
											arr = Array.from(document.querySelectorAll("#reporting-indicator-add-areas-dual-list a"));
											break;
										case "Raumebenen":
											arr = Array.from(document.querySelectorAll("#reporting-indicator-add-spatialUnits-dual-list a"));
											break;
									}
									let el = arr.find(el => {
										return el.textContent.includes(name)
									});
									el.click();
								}
							}
						}
					}
				}
			}, 150);
		}

		// availableFeaturesBySpatialUnit has to be populated before this method is called.
		// Also it is only called in situations where an indicator is selected.
		function getValidTimestampsForSpatialUnit(spatialUnit) {

			let validTimestamps = []; // result
			// Iterate all features and add all properties that start with "DATE_" to 'validTimestamps'
			let features = $scope.availableFeaturesBySpatialUnit[ spatialUnit.spatialUnitName ];
			if(!features) {
				let error = new Error("Tried to get valid timestamps but no features were cached.")
				kommonitorDataExchangeService.displayMapApplicationError(error.message)
			}
			for(let feature of features) {
				let props = Object.keys(feature.properties)
				props = props.filter( prop => {
					return prop.startsWith(__env.indicatorDatePrefix);
				})
	
				for(let prop of props) {
					let timestamp = prop.replace(__env.indicatorDatePrefix, "")
					if( !validTimestamps.includes(timestamp) ) {
						validTimestamps.push(timestamp)
					}
				}
			}
			// built as a per-feature union of date properties, so the insertion order can end up
			// chronologically wrong (e.g. spatial units with gaps in their date coverage) - always
			// sort here once, so every caller reliably gets a chronologically ordered result
			validTimestamps.sort();
			return validTimestamps;
		}

		$scope.addIsochronesBboxProperties = function() {
			// Calculates and adds a bbox property for each feature and for overall layer
			// These do not exist if the type of movement is "buffer" ( = isochrones not generated by ors)

			let overallBbox = [];
			let features = $scope.isochrones.features;
			for(var i=0; i<$scope.isochrones.features.length; i++) {
				
				// calculate bbox for feature
				if(!features[i].bbox || !features[i].bbox.length) {
					features[i].properties.bbox = turf.bbox(features[i]);
				}

				// check if we have to adjust overall bbox
				if(overallBbox.length === 0) {
					overallBbox.push(...features[i].properties.bbox)
				} else {
					let bbox = features[i].properties.bbox;
					overallBbox[0] = (bbox[0] < overallBbox[0]) ? bbox[0] : overallBbox[0];
					overallBbox[1] = (bbox[1] < overallBbox[1]) ? bbox[1] : overallBbox[1];
					overallBbox[2] = (bbox[2] > overallBbox[2]) ? bbox[2] : overallBbox[2];
					overallBbox[3] = (bbox[3] > overallBbox[3]) ? bbox[3] : overallBbox[3];
				}
			}

			$scope.isochrones.bbox = overallBbox;
		}

		$scope.addIsochronesCenterLocationProperty = function() {
			$scope.isochrones.centerLocations = [];
			// We probably have multiple isochrones with the same center.
			// Keep track of the value property and only calculate center coords once per isochrones group.
			let firstIsochroneRangeValue = $scope.isochrones.features[0].properties.value;
			for(let feature of $scope.isochrones.features) {
				if(feature.properties.value === firstIsochroneRangeValue) {
					// bbox format: [lower left lon, lower left lat, upper right lon, upper right lat]
					if(! feature.properties.bbox){
						let bbox = turf.bbox(feature); // calculate bbox for each feature
						feature.properties.bbox = bbox;
					}
					let bbox = feature.properties.bbox;
					let centerLon = bbox[0] + ((bbox[2] - bbox[0]) / 2);
					let centerLat = bbox[1] + ((bbox[3] - bbox[1]) / 2);
					$scope.isochrones.centerLocations.push([centerLon, centerLat])
				}
				
			}
		}

		$scope.$on("reportingIsochronesCalculationStarted", function(event) {
			$scope.loadingData = true;
		});

		$scope.$on("reportingIsochronesCalculationFinished", function(event, isochrones) {
			$scope.isochrones = isochrones;
				// $scope.typeOfMovement = $scope.isochrones.metadata.query.profile;
			$scope.typeOfMovement = kommonitorReachabilityHelperService.settings.transitMode;

			if($scope.typeOfMovement === "buffer") {
				$scope.isochronesRangeType = "distance";
				$scope.isochronesRangeUnits = "m";
			} else {
				// $scope.isochronesRangeType = $scope.isochrones.metadata.query.range_type;
				// $scope.isochronesRangeUnits = $scope.isochrones.metadata.query.units;
				$scope.isochronesRangeType = kommonitorReachabilityHelperService.settings.focus;
				$scope.isochronesRangeUnits = $scope.isochronesRangeType == "distance" ? "m" : 's';
			}
			
			// for type buffer the bbox field doesn't exist, so we have to create it.
			$scope.addIsochronesBboxProperties()
			if(!$scope.isochrones.centerLocations)
				$scope.addIsochronesCenterLocationProperty()

			// Add a new property that is used as a unique id and can be used by echarts
			// For buffer there is no group_index, so we use the ID
			if($scope.typeOfMovement === "buffer") {
				for(let feature of $scope.isochrones.features) {
					feature.properties.echartsId = feature.properties.ID + "-" + feature.properties.value
				}
			} else {
				for(let feature of $scope.isochrones.features) {
					feature.properties.echartsId = feature.properties.group_index + "-" + feature.properties.value
				}
			}

			$scope.isochronesSeriesData = $scope.convertIsochronesToSeriesData($scope.isochrones);

			$scope.showResetIsochronesBtn =true;

			// TODO performance could be improved if we just iterate pages and update echarts
			$scope.initializeAllDiagrams();
			$scope.loadingData = false;
		});

		$scope.resetIsochrones = function() {
			$scope.isochrones = undefined;
			$scope.typeOfMovement = undefined;
			$scope.isochronesRangeType = undefined,
			$scope.isochronesRangeUnits = undefined,
			$scope.isochronesSeriesData = undefined
			// TODO performance could be improved if we just iterate pages and update echarts
			if($scope.diagramsPrepared) {
				$scope.initializeAllDiagrams();
			}
			$scope.showResetIsochronesBtn = false;
		}
		

		$('#reporting-modal').on('show.bs.modal', function (e) {
			$scope.$broadcast("switchReportingMode", true);
		})
		$('#reporting-modal').on('hidden.bs.modal', function (e) {
			$scope.$broadcast("switchReportingMode", false);
		})

		$scope.onTriggerPreparationClicked = async function() {
			$scope.loadingData = true;
			$scope.abortPreparation = false;
			kommonitorDataExchangeService.reportGenerationInProgress = true;
			kommonitorDataExchangeService.reportStatus = 'preparing';
			kommonitorDataExchangeService.reportProgress = 0;
			$timeout( function() {
				$scope.preparationNeeded = false;
			});
			
			$timeout(async function() {
				
				// 1. Prepare ECharts Options based on current configuration
				if($scope.selectedIndicator) {
					if($scope.template.name.includes("reachability")) {
						$scope.reachabilityTemplateGeoMapOptions = $scope.prepareReachabilityEchartsMap();
					} else if ($scope.template.name.includes("timeseries")) {
						let values = $scope.getFormattedDateSliderValues(true);
						let classifyUsingWholeTimeseries = false;
						let isTimeseries = true;
						$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, values.to, classifyUsingWholeTimeseries, isTimeseries, values.from, values.to);
						// prepare diagrams again for most recent timestamp of slider and for whole timeseries (changes).
						classifyUsingWholeTimeseries = true;
						isTimeseries = false;
						$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, values.to, classifyUsingWholeTimeseries, isTimeseries, undefined, undefined);
					} else {
						// reset echarts options to avoid mixing old and new timestamps
						$scope.echartsOptions.map = {};
						$scope.echartsOptions.bar = {};
						for(let timestamp of $scope.selectedTimestamps) {
							let classifyUsingWholeTimeseries = false;
							let isTimeseries = false;
							$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, timestamp.name, classifyUsingWholeTimeseries, isTimeseries, undefined, undefined);
						}	
					}
				} else {
					$scope.reachabilityTemplateGeoMapOptions = $scope.prepareReachabilityEchartsMap();
				}

				// 2. Start the heavy async initialization
				await $scope.initializeAllDiagrams();				
				$scope.loadingData = false;
			});
		}

		$scope.onAbortPreparationClicked = function() {
			$scope.abortPreparation = true;
			kommonitorDataExchangeService.reportGenerationInProgress = false;
			// do not reset entirely because user might want to change some settings and then trigger preparation again
			// $scope.reset();
			// instead just mark preparation as needed again so that user can trigger it again after changing settings
			$scope.preparationNeeded = true;
			$timeout(function(){
				$scope.$digest();
			});
		}

		$scope.onPoiLayerSelected = async function(poiLayer) {

			try {
				$scope.loadingData = true;
				$scope.preparationNeeded = true; // Mark that preparation is required
				$scope.absoluteLabelPositions = [];
				$scope.diagramsPrepared = false;
				$scope.isFirstUpdateOnIndicatorOrPoiLayerSelection = true;
				$scope.selectedPoiLayer = poiLayer;
				$scope.selectedPoiLayer.geoJSON = await $scope.queryMostRecentGeoresourceFeatures($scope.selectedPoiLayer);
				// reachability config requires this new property
				$scope.selectedPoiLayer.geoJSON_reachability = $scope.selectedPoiLayer.geoJSON;
			
				$scope.$broadcast("reportingPoiLayerSelected", $scope.selectedPoiLayer);

				// get a new template (in case another poi layer was selected previously)
				$scope.template = $scope.getCleanTemplate();
				
				// Indicator might not be selected at this point
				// We get information about all available spatial units (instead of applicable ones)
				// Then we select the highest one by default
				let spatialUnits = kommonitorDataExchangeService.availableSpatialUnits;
				$scope.allSpatialUnitsForReachability = spatialUnits; // needed for spatial unit selection in 3rd tab
				let highestSpatialUnit = spatialUnits.filter( unit => {
					return unit.nextUpperHierarchyLevel === null;
				});
				if( !$scope.selectedSpatialUnit) {
					$scope.selectedSpatialUnit = kommonitorDataExchangeService.availableSpatialUnits[0];
					await $scope.updateAreasInDualList(); // this populates $scope.availableFeaturesBySpatialUnit
					
				}
				let mostRecentTimestampName
				if($scope.selectedSpatialUnit.metadata) {
					mostRecentTimestampName = $scope.selectedSpatialUnit.metadata.lastUpdate;
				} else {
					// Happens when poiLayer is changed after an indicator was selected
					// ( = spatial unit is the one from the indicator endpoint, not the spatial unit endpoint)
					mostRecentTimestampName = $scope.allSpatialUnitsForReachability.filter( spatialUnit => {
						return spatialUnit.spatialUnitId === $scope.selectedSpatialUnit.spatialUnitId
					})[0].metadata.lastUpdate
				}
				$scope.selectedTimestamps = [{
					category: mostRecentTimestampName,
					name: mostRecentTimestampName
				}];				

				
				// update information in preview
				for(let page of $scope.template.pages) {
					for(let el of page.pageElements) {
						if(el.type.includes("indicatorTitle-")) {
							el.text = "Entfernungen für " + $scope.selectedPoiLayer.datasetName;
							el.isPlaceholder = false;
							// no area-specific pages in template since diagrams are not prepared yet
							// and area/timestamp/timeseries changes are done after that
						}

						if(el.type.includes("reachability-subtitle-")) {
							el.text = $scope.selectedTimestamps[0].name;
							if($scope.isochrones)
								el.text += ", " + $scope.isochronesTypeOfMovementMapping[$scope.typeOfMovement];
							if($scope.selectedIndicator)
								el.text += ", " + $scope.selectedIndicator.indicatorName;
							el.isPlaceholder = false
						}
					}
				}

				// get all features of largest spatial unit
				let features;
				if($scope.selectedIndicator) {
					features = $scope.availableFeaturesBySpatialUnit[ $scope.selectedSpatialUnit.spatialUnitName ]
				} else {
					features = $scope.availableFeaturesBySpatialUnit[ $scope.selectedSpatialUnit.spatialUnitLevel ]
				}
				features = $scope.createLowerCaseNameProperty(features);
				// we might have no indicator so we store the geometries directly on the scope
				$scope.geoJsonForReachability = {
					features: features
				}

				// Preparing all diagrams is not possible without an indicator
				// We only need an echarts geoMap to show isochrones, POIs and spatial unit borders
				$scope.reachabilityTemplateGeoMapOptions = $scope.prepareReachabilityEchartsMap();

				// select all areas by default
				let allAreas;
				if($scope.selectedSpatialUnit.spatialUnitName) {
					allAreas = $scope.availableFeaturesBySpatialUnit[$scope.selectedSpatialUnit.spatialUnitName];
				} else {
					allAreas = $scope.availableFeaturesBySpatialUnit[$scope.selectedSpatialUnit.spatialUnitLevel];
				}
					$scope.updateDualList($scope.dualListAreasOptions, allAreas, allAreas);

				let allTabs = document.querySelectorAll("#reporting-add-indicator-tab-list li")
				for(let [idx, tab] of Array.from(allTabs).entries()) {
					let id = idx + 1;
					// Enable only essential tabs initially for reachability
					// Tab 1: POIs, Tab 2: Bereich, Tab 6: Config, Tab 7: Screenshots
					if([1, 2, 6, 7].includes(id)) {
						$scope.enableTab(tab);
					} else {
						$scope.disableTab(tab);
					}
				}
				$scope.loadingData = false;
			} catch (error) {
				console.error(error);
				kommonitorDataExchangeService.displayMapApplicationError(error);
				$scope.loadingData = false;
			}

			
		}

	
		function calculateOverallBoundingBoxFromGeoJSON(features) {
			let result = [];
			for(var i=0; i<features.length; i++) {
			   // check if we have to modify our overall bbox (result)
			   if(result.length === 0) { // for first feature
				result.push(...features[i].properties.bbox);
				continue;
			  } else {
				// all other features
				let bbox = features[i].properties.bbox;
				result[0] = (bbox[0] < result[0]) ? bbox[0] : result[0];
				result[1] = (bbox[1] < result[1]) ? bbox[1] : result[1];
				result[2] = (bbox[2] > result[2]) ? bbox[2] : result[2];
				result[3] = (bbox[3] > result[3]) ? bbox[3] : result[3];
			  }
			}
			return result;
		  };


		$scope.setMostRecentIndicatorDataToReachabilityMap = function(seriesOptions) {
			let mostRecentTimestampName = $scope.selectedIndicator.applicableDates.at(-1);
			let features;
			if($scope.selectedSpatialUnit.spatialUnitName) {
				features = $scope.availableFeaturesBySpatialUnit[$scope.selectedSpatialUnit.spatialUnitName]
			} else {
				features = $scope.availableFeaturesBySpatialUnit[$scope.selectedSpatialUnit.spatialUnitLevel]
			}
			let newSeriesData = features.map( feature => {
				let name = feature.properties.NAME
				let value = feature.properties[__env.indicatorDatePrefix + mostRecentTimestampName]
				value = Math.round(value * 100) / 100;
				return {
					name: name,
					value: value
				}
			});
			seriesOptions.data = newSeriesData;
			return seriesOptions;
		}

		$scope.resetOptionalIndicator = async function() {
			
			if(!$scope.selectedIndicator) {
				return;
			}

			$scope.selectedIndicator = undefined;
			// since we don't have an indicator selected anymore we reset the spatial unit
			$scope.selectedSpatialUnit = $scope.allSpatialUnitsForReachability.find( spatialUnit => {
				return spatialUnit.spatialUnitLevel === $scope.selectedSpatialUnit.spatialUnitName;
			});
			
			if($scope.template) {
				for(let i=0; i<$scope.template.pages.length; i++) {
					let page = $scope.template.pages[i];
					for(let pageElement of page.pageElements) {
						if(pageElement.type === "map") {
							let domNode = document.querySelector("#reporting-addIndicator-page-" + i + "-map")
							if (domNode) {
								let map = echarts.getInstanceByDom(domNode)
								if (map) {
									let options = map.getOption();
									// remove indicator data
									options.series[0].data = [];
									options.series[0].label.formatter = '{b}';
									map.setOption(options, {
										replaceMerge: ['series']
									});
									// also update stored options and image for export
									pageElement.echartsOptions = options;
									if (page.generatedData) {
										page.generatedData.echarts[pageElement.type] = map.getDataURL({pixelRatio: 2});
									}
								}
							} else {
								// page not in preview DOM, maybe it's a background page or not yet prepared
								// if it was already prepared (isComplete), we MUST re-prepare it to update the stored image
								if (page.generatedData && page.generatedData.isComplete) {
									await $scope.preparePageForIndicatorAdd(i, page);
								}
							}
						}

						if(pageElement.type.includes("reachability-subtitle-")) {
							pageElement.text = $scope.selectedTimestamps[0].name;
							if($scope.isochrones) {
								pageElement.text += ", " + $scope.isochronesTypeOfMovementMapping[$scope.typeOfMovement];
							}
							
							pageElement.isPlaceholder = false
						}
					}
				}
			}
			
			$timeout(function(){
				$scope.$digest();
			});
		}

		$scope.handleIndicatorSelectForReachability = async function(indicator) {
			$scope.selectedIndicator = indicator;
			let indicatorId = $scope.selectedIndicator.indicatorId;
			let featureCollection = await $scope.queryFeatures(indicatorId, $scope.selectedSpatialUnit);
			if(!$scope.selectedSpatialUnit.spatialUnitName) {
				// set the applicable spatial unit from the indicator as selected spatial unit
				let filter = $scope.selectedIndicator.applicableSpatialUnits.filter( spatialUnit => {
					return spatialUnit.spatialUnitName === $scope.selectedSpatialUnit.spatialUnitLevel;
				})
				if(filter && filter.length) {
					$scope.selectedSpatialUnit = filter[0];
				}
			}

			$scope.availableFeaturesBySpatialUnit[$scope.selectedSpatialUnit.spatialUnitName] = featureCollection.features;
			$scope.selectedIndicator.geoJSON = featureCollection;
			$scope.selectedIndicator.geoJSON.features = $scope.createLowerCaseNameProperty($scope.selectedIndicator.geoJSON.features);
			
			// ensure bboxes are there for all features (needed for e.g. fitBounds)
			for(let feature of $scope.selectedIndicator.geoJSON.features) {
				if(!feature.properties.bbox)
					feature.properties.bbox = turf.bbox(feature); 
			}
			
			// prepare O(1) map for features if it doesn't exist yet
			$scope.geoJsonForSelectedIndicator_byFeatureName = new Map();
			for(let feature of $scope.selectedIndicator.geoJSON.features) {
				$scope.geoJsonForSelectedIndicator_byFeatureName.set(feature.properties.NAME, feature)
			}
			$scope.geoJsonForReachability_byFeatureName = $scope.geoJsonForSelectedIndicator_byFeatureName;
			
			if($scope.template) {
				for(let i=0; i<$scope.template.pages.length; i++) {
					let page = $scope.template.pages[i];
					for(let pageElement of page.pageElements) {
						if(pageElement.type === "map") {
							let domNode = document.querySelector("#reporting-addIndicator-page-" + i + "-map")
							if (domNode) {
								let map = echarts.getInstanceByDom(domNode)
								if (map) {
									let options = map.getOption();
									let seriesOptions = $scope.setMostRecentIndicatorDataToReachabilityMap(options.series[0])
									options.series[0] = seriesOptions;
									options.series[0].label.formatter = '{b}\n{c}';
									map.setOption(options, {
										replaceMerge: ['series']
									});
									// also update stored options and image for export
									pageElement.echartsOptions = options;
									if (page.generatedData) {
										page.generatedData.echarts[pageElement.type] = map.getDataURL({pixelRatio: 2});
									}
								}
							} else {
								// page not in preview DOM, maybe it's a background page or not yet prepared
								// if it was already prepared (isComplete), we MUST re-prepare it to update the stored image
								if (page.generatedData && page.generatedData.isComplete) {
									await $scope.preparePageForIndicatorAdd(i, page);
								}
							}
						}
	
						if(pageElement.type.includes("reachability-subtitle-")) {
							pageElement.text = $scope.selectedTimestamps[0].name;
							if($scope.isochrones) {
								pageElement.text += ", " + $scope.isochronesTypeOfMovementMapping[$scope.typeOfMovement];
							}
							pageElement.text += ", " + indicator.indicatorName;
							pageElement.isPlaceholder = false;
						}
					}
				}
			}
			$scope.loadingData = false;
			setTimeout(function(){
				$scope.$digest();
			});

		}
	
		$scope.onIndicatorSelected = async function(indicator) {
			try {
				if (!$scope.template) {
					console.warn("Reporting Template not yet initialized. Skipping indicator selection logic.");
					return;
				}

				$scope.loadingData = true;
				if($scope.template.name.includes("reachability")) {
					await $scope.handleIndicatorSelectForReachability(indicator);
					return;
				}

				$scope.selectedIndicator = undefined;
				$scope.selectedTimestamps = [];
				$scope.selectedAreas = [];
				$scope.selectedSpatialUnit = undefined;
				$scope.availableFeaturesBySpatialUnit = {};
				$scope.absoluteLabelPositions = [];
				$scope.echartsOptions = {
					map: {},
					bar: {},
					line: {}
				}
				$scope.diagramsPrepared = false;
				// set indicator manually.
				// if we use ng-model it gets converted to string instead of an object
				$scope.selectedIndicator = indicator;

				// get a new template (in case another indicator was selected previously)
				$scope.template = $scope.getCleanTemplate();
				$scope.template.pageConfig = $scope.pageConfig;
				
				// set spatial unit to highest available one
				let spatialUnits = kommonitorDataExchangeService.availableSpatialUnits;
				// go from highest to lowest spatial unit and check if it is available.
				/* let applicableSpatialUnitsFiltered = spatialUnits.filter( (unit) => {
					return $scope.selectedIndicator.applicableSpatialUnits.some( (appUnit) => {
						return appUnit.spatialUnitId === unit.spatialUnitId;
					})
				}); */
        
        // change: return based on selectedIndicator.applicableSpatialUnits iso kommonitorDataExchangeService.availableSpatialUnits
        // objects differ of what is used in here
        let applicableSpatialUnitsFiltered = $scope.selectedIndicator.applicableSpatialUnits
          .filter(appUnit => {
            return spatialUnits.some(unit => unit.spatialUnitId === appUnit.spatialUnitId);
          });

				if(! applicableSpatialUnitsFiltered || applicableSpatialUnitsFiltered.length === 0) {
					throw new Error("No applicable spatial unit found.")
				}
				$scope.selectedSpatialUnit = applicableSpatialUnitsFiltered[0];

				await $scope.updateAreasInDualList(); // this populates $scope.availableFeaturesBySpatialUnit

				// select most recent timestamp that is valid for the largest spatial unit
				let dates = $scope.selectedIndicator.applicableDates;
				let timestampsForSelectedSpatialUnit = getValidTimestampsForSpatialUnit( $scope.selectedSpatialUnit);
				
				let availableTimestamps = dates
					.filter( name => { // filter dates to only show the ones valid for selected spatial unit 
						return timestampsForSelectedSpatialUnit.includes( name )
					}).map( name => { // then convert all timestamps to required format ("feature")
						return { "properties": { "NAME": name } }
				})

				let mostRecentTimestampName = timestampsForSelectedSpatialUnit.at(-1);
				let mostRecentTimestamp = availableTimestamps.filter( el => {
					return el.properties.NAME === mostRecentTimestampName;
				})
				
				if($scope.template.name.includes("timeseries")) {
					$scope.dateSlider = $scope.initializeDateRangeSlider( timestampsForSelectedSpatialUnit );
				}
				// update information in preview
				for(let page of $scope.template.pages) {
					for(let el of page.pageElements) {
						if(el.type.includes("indicatorTitle-")) {
							el.text = indicator.indicatorName + " [" + indicator.unit + "]";
							el.isPlaceholder = false;
							// no area-specific pages in template since diagrams are not prepared yet
							// and area/timestamp/timeseries changes are done after that
						}

						if(el.type.includes("dataTimestamp-")) {
							el.text = mostRecentTimestampName;
							el.isPlaceholder = false
						}

						if(el.type.includes("dataTimeseries-")) {
							let dsValues = $scope.getFormattedDateSliderValues()
							el.text = dsValues.from + " - " + dsValues.to
							el.isPlaceholder = false
						}
					}
				}

				// get all features of largest spatial unit
				let features = $scope.availableFeaturesBySpatialUnit[ $scope.selectedSpatialUnit.spatialUnitName ]
				features = $scope.createLowerCaseNameProperty(features);
				let geoJson = {
					features: features
				}

				// add new prop to indicator metadata, because it is expected that way by kommonitorVisualStyleHelperService
				// used in prepareDiagrams
				$scope.selectedIndicator.geoJSON = geoJson;
				let classifyUsingWholeTimeseries = false;
				let isTimeseries = false;
				$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, mostRecentTimestampName, classifyUsingWholeTimeseries, isTimeseries, undefined, undefined);
				// We have to update time and areas. Usually both of these would result in a diagram update.
				// We want to skip the first one and only update diagrams once everything is ready for better performance.
				$scope.isFirstUpdateOnIndicatorOrPoiLayerSelection = true;
				if($scope.template.name.includes("timeseries")) {
					// This is an exception from the process above
					$scope.isFirstUpdateOnIndicatorOrPoiLayerSelection = false;
					classifyUsingWholeTimeseries = false;
					let values = $scope.getFormattedDateSliderValues();
					let isTimeseries = true;
					$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, mostRecentTimestampName, classifyUsingWholeTimeseries, isTimeseries, values.from, values.to);
				} else {
					$scope.updateDualList($scope.dualListTimestampsOptions, availableTimestamps, mostRecentTimestamp)
				}

				// select all areas by default
				let allAreas = $scope.availableFeaturesBySpatialUnit[$scope.selectedSpatialUnit.spatialUnitName];
				$scope.updateDualList($scope.dualListAreasOptions, allAreas, allAreas);

				let allTabs = document.querySelectorAll("#reporting-add-indicator-tab-list li")
				for(let tab of allTabs) {
					$scope.enableTab(tab);
				}
				$scope.preparationNeeded = true; // Mark that preparation is required
				$scope.loadingData = false;
			} catch (error) {
				console.error(error);
				kommonitorDataExchangeService.displayMapApplicationError(error);
				$scope.loadingData = false;
			}
		}

		$scope.getCleanTemplate = function() {
			let result = angular.fromJson($scope.untouchedTemplateAsString);
			for(let page of result.pages) {
				page.id = $scope.templatePageIdCounter++;
			}
			return result;
		}

		$scope.onBackToOverviewClicked = function() {
			$scope.reset();
			$scope.$emit('reportingBackToOverviewClicked')

		}

		$scope.reset = function() {
			$scope.pagePreparationIndex = 0;
			$scope.pagePreparationSize = 0;

			// reset all variables to initial state to avoid conflicts when adding multiple indicators in a row
			// or when going back to template selection
			kommonitorLeafletScreenshotCacheHelperService.screenshotsForCurrentSpatialUnitUpdate = false;
			kommonitorLeafletScreenshotCacheHelperService.targetNumberOfSpatialUnitFeatures = 0;

			$scope.template = undefined;
			$scope.untouchedTemplateAsString = "";
			$scope.indicatorNameFilter = "";
			$scope.poiNameFilter = "";
			$scope.selectedIndicator = undefined;
			$scope.availableFeaturesBySpatialUnit = {};
			$scope.selectedSpatialUnit = undefined;
			$scope.selectedAreas = [];
			$scope.selectedTimestamps = [];
			$scope.indexOfFirstAreaSpecificPage = undefined;
			$scope.echartsOptions = {
				map: {},
				bar: {},
				line: {},
			}
			$scope.loadingData = false;
			$scope.templatePageIdCounter = 1;
			$scope.dateSlider = undefined;
			$scope.echartsRegisteredMapNames = [];

			kommonitorDataExchangeService.reportGenerationInProgress = false;

			for(let i=1;i<8;i++) {
				let tab = document.querySelector("#reporting-add-indicator-tab" + i);
				if (tab) {
					$scope.disableTab(tab);
				}
			}
		}

		$scope.onAddBtnClicked = function() {

			$scope.template.pageConfig = $scope.pageConfig;

			// All necessary data (echartsOptions, tableData, columnNames) 
			// should already be attached to page elements during the preparePage phase.
			// We just need to ensure everything is consistent.

			if($scope.selectedSpatialUnit.spatialUnitName) {
				$scope.template.spatialUnitName = $scope.selectedSpatialUnit.spatialUnitName;
			}else {
				$scope.template.spatialUnitName = $scope.selectedSpatialUnit.spatialUnitLevel;
			}
			$scope.template.absoluteLabelPositions = $scope.absoluteLabelPositions;
			$scope.template.echartsRegisteredMapNames = [...new Set($scope.echartsRegisteredMapNames)];
			$scope.template.isochronesRangeType = $scope.isochronesRangeType;
			$scope.template.isochronesRangeUnits = $scope.isochronesRangeUnits;
			if(!$scope.template.name.includes("reachability")) {
				$scope.$emit('reportingAddNewIndicatorClicked', [$scope.selectedIndicator, $scope.template, $scope.selectedIndicator.geoJSON])
			} else {
				$scope.$emit('reportingAddNewPoiLayerClicked', [$scope.selectedPoiLayer, $scope.selectedIndicator, $scope.template, $scope.geoJsonForReachability])
			}
			$scope.reset();
		}

		$scope.enableTab = function(tab) {
			if (!tab) return;
			tab.classList.remove("tab-disabled")
			if (tab.firstElementChild) {
				tab.firstElementChild.removeAttribute("tabindex")
			}
		}

		$scope.disableTab = function(tab) {
			if (!tab) return;
			tab.classList.add("tab-disabled")
			if (tab.firstElementChild) {
				tab.firstElementChild.setAttribute("tabindex", "1")
			}
		}

		// creates and returns a series data array for each range threshold
		$scope.convertIsochronesToSeriesData = function(isochrones) {
			let result = [] // array of series data config objects
			let ranges = []
			if( checkNestedPropExists(isochrones, "info", "query", "profile") ) {
				ranges = isochrones.info.query.ranges.split(",")
			} else if( isochrones.hasOwnProperty("features")) { // for buffer
				for(let feature of isochrones.features) {
					if(checkNestedPropExists(feature, "properties", "value")) {
						ranges.push(Number(feature.properties.value))
					}
				}
				ranges = [...new Set(ranges)] // remove dupes
			}
			if(!ranges || ranges.length === 0) {
				throw new Error("Could not determine ranges from isochrones. Is the format correct?")
			}
			let rangesInt = ranges.map( e => parseInt(e)); // assuming we only get integer values as input here
			let colorArr = [];
			if(ranges.length === 1) colorArr.push("green");
			if(ranges.length === 2) colorArr.push( ...["green", "yellow"] )
			if(ranges.length === 3) colorArr.push( ...["green", "yellow", "red"] )
			if(ranges.length === 4) colorArr.push( ...["green", "yellow", "orange", "red"] )
			// If we have more than five ranges the last color is used again for now. Can be extended if there is need for it.
			if(ranges.length >=  5) colorArr.push( ...["green", "yellow", "orange", "red", "brown"] )
	
			// one series per range value, so we can control the z value and legend display more easily.
			for(let [idx, range] of rangesInt.entries()) {
				if(idx >= colorArr.length) idx = colorArr.length-1;
				let seriesData = [];
				let data = isochrones.features.filter( feature => {
					return Number(feature.properties.value) == Number(range); // get features for this range threshold
				}).map( feature => {
					
					return {
						name: feature.properties.echartsId,
						value: feature.properties.value,
						itemStyle: {
							areaColor: colorArr[idx],
							color: colorArr[idx],
							opacity: 0.3
						},
						label: {
							show: false
						},
						emphasis: {
							disabled: true
						}
					}
				})
				seriesData.push(...data)
				result.push(seriesData);
			}
			
			return result;
		}

		$scope.getReportingRechabilityMapAttribution = async function(){
			if(!$scope.reportingReachabilityMapAttribution){
				$scope.reportingReachabilityMapAttribution = await kommonitorDiagramHelperService.createReportingReachabilityMapAttribution();
			} 

			return $scope.reportingReachabilityMapAttribution;			
		}

		$scope.createMapForReachability = async function(wrapper, page, pageElement) {
			
			let options = JSON.parse(JSON.stringify( $scope.reachabilityTemplateGeoMapOptions ));
			// add indictor data if it is available
			if($scope.selectedIndicator) {
				options.series[0] = $scope.setMostRecentIndicatorDataToReachabilityMap(options.series[0])
				options.series[0].label.formatter = '{b}\n{c}';
			}
			
			// register a new echarts map with a unique name (needed when filtering by area)
			// check if there is a map registered for this combination, if not register one with all features
			let mapName = $scope.selectedPoiLayer.datasetName + "_" + $scope.selectedSpatialUnit.spatialUnitId;
			if(page.area && page.area.length)
				mapName += "_" + page.area
			if(!$scope.echartsRegisteredMapNames.includes(mapName)) {
				echarts.registerMap(mapName, $scope.geoJsonForReachability)
				$scope.echartsRegisteredMapNames.push(mapName)
			}

			options.series[0].map = mapName;
			options.geo.map = mapName

			// Add isochrones if possible
			// In echarts one map can only handle one series
			// But we need the isochrones in different series to control their z-indexes (show smaller isochrones above larger ones)
			// That's why we need to register one map per range threshold, that only contains a subset of isochrones.
			if($scope.isochrones) {
				for(let seriesData of $scope.isochronesSeriesData) {
					let range = seriesData[0].value;
					let registeredMap = echarts.getMap($scope.selectedPoiLayer.datasetName + "_isochrones-" + range)
					if( !registeredMap ) {
						let isochrones = $scope.isochrones.features.filter( feature => {
							// only weak comparison to allow string == number comparison
							return feature.properties.value == range;
						})
						let featureCollection = {
							features: isochrones
						}
						echarts.registerMap($scope.selectedPoiLayer.datasetName + "_isochrones-" + range, featureCollection)
						$scope.echartsRegisteredMapNames.push($scope.selectedPoiLayer.datasetName + "_isochrones-" + range)
					}
				}
				
				let bbox = $scope.isochrones.bbox; // [left, bottom, right, top]
				let isochronesBboxForEcharts = [[bbox[0], bbox[3]], [bbox[2], bbox[1]]] // [left, top], [right, bottom]
				
	
				for(let [idx, seriesData] of $scope.isochronesSeriesData.entries()) {
					let series = {
						name: "isochrones-" + seriesData[0].value,
						type: 'map',
						roam: false,
						left: 0, top: 0, right: 0, bottom: 0,
						boundingCoords: isochronesBboxForEcharts,
						map: $scope.selectedPoiLayer.datasetName + "_isochrones-" + seriesData[0].value,
						nameProperty: 'echartsId',
						cursor: "default",
						select: {
							disabled: true
						},
						z: 90 - idx, // first one has smallest threshold and gets highest index
						data: seriesData
					}
					options.series.push(series)
				}
			}

			// Add poi markers as additional series
			let centerPointSeriesData = $scope.selectedPoiLayer.geoJSON.features.map( feature => {
				return feature.geometry.coordinates;
			});

			let centerPointSeries =  {
				name: 'centerPoints',
				type: 'scatter',
				coordinateSystem: 'geo',				
				symbol: "image://icons/marker-icon.png",
				symbolSize: [17, 26],
				symbolOffset: [0, '-50%'],
				itemStyle: {
					opacity: 1
				},
				cursor: "default",
				data: centerPointSeriesData,
				label: {
					show: false,
				},
				emphasis: {
					disabled: true	
				},
				z: 200
			}
			options.series.push(centerPointSeries)

			let map = echarts.init( wrapper )

			// label positioning
			options = enableManualLabelPositioningAcrossPages(page, options, map)

			options.animation = false; // disable animation for better performance and to avoid issues with screenshots of different states of the map			

			map.setOption( options, {
				replaceMerge: ['series', 'geo']
			})

			pageElement.echartsOptions = options;

			// Wait for ECharts to be finished rendering (including loading external images like markers)
					await new Promise(resolve => {
						let timeout = setTimeout(resolve, 500); // safety fallback
						map.on('finished', () => {
							clearTimeout(timeout);
							resolve();
						});
					});

			// await $scope.initLeafletMapBeneathEchartsMap(page, pageElement, map);

			$scope.loadingData = false;

			return map;
		}

		$scope.initLeafletMapBeneathEchartsMap = async function(page, pageElement, elementIdx, map, isVisible){
			// initialize the leaflet map beneath the transparent-background echarts map
				let isPreview = isVisible;
				let pageIdx = $scope.template.pages.indexOf(page);
				let id = "reporting-addIndicator-background-leaflet-map-container-" + elementIdx;
				let pageDomId = "reporting-addIndicator-background-page";
				let pageElementDomId = "reporting-addIndicator-background-page-map-" + elementIdx;
				
				let pageDom = document.getElementById(pageDomId);
				let pageElementDom = document.getElementById(pageElementDomId);

				// if not yet in DOM, wait a little bit (ng-if might need a moment)
				if(!pageDom) {
					await new Promise(resolve => setTimeout(resolve, 100));
					pageDom = document.getElementById(pageDomId);
					pageElementDom = document.getElementById(pageElementDomId);
				}

				if(!pageDom) {
					console.error("Could not find page DOM element for map initialization: " + pageDomId);
					return;
				}
				
				let oldMapNode = document.getElementById(id);
				if(oldMapNode) {
					oldMapNode.remove();
				}
				let div = document.createElement("div");
				div.id = id;
				div.style.position = "absolute";
				div.style.left = pageElement.dimensions.left;
				div.style.top = pageElement.dimensions.top;
				div.style.width = pageElement.dimensions.width;
				div.style.height = pageElement.dimensions.height;
				div.style.zIndex = 10;
				div.style.backgroundColor = "white"; // ensure white background to avoid black screenshots
				pageDom.appendChild(div);
				// let echartsOptions = echartsMap.getOption();
				let echartsOptions = map.getOption();				

				let leafletMap = L.map(div.id, {
					zoomControl: false,
					dragging: false,
					doubleClickZoom: false,
					boxZoom: false,
					trackResize: false,
					attributionControl: false,
					// prevents leaflet form snapping to closest pre-defined zoom level.
					// In other words, it allows us to set exact map extend by a (echarts) bounding box
					zoomSnap: 0,
					// disable any fade and zoom animation in order to get screenshots directly after layer event load was called
					fadeAnimation: false,
            		zoomAnimation: false,
				});

				
				// manually create a field for attribution so we can control the z-index.
				let prevAttributionDiv = pageDom.querySelector(".map-attribution")
				if(prevAttributionDiv) prevAttributionDiv.remove();
				let attrDiv = document.createElement("div")
				attrDiv.classList.add("map-attribution")
				attrDiv.style.position = "absolute";
				attrDiv.style.bottom = 0;
				attrDiv.style.left = 0;
				attrDiv.style.zIndex = 800;
				let attrImg = await $scope.getReportingRechabilityMapAttribution(); 
				attrDiv.appendChild(attrImg);
				pageElementDom.appendChild(attrDiv);

				if($scope.template.name.includes("reachability")){
					// also create the reachability specific legend manually
					let prevLegendDiv = pageDom.querySelector(".map-legend")
					if(prevLegendDiv) prevLegendDiv.remove();
					let legendDiv = document.createElement("div")
					legendDiv.classList.add("map-legend")
					legendDiv.style.position = "absolute";
					legendDiv.style.bottom = 0;
					legendDiv.style.right = 0;
					legendDiv.style.zIndex = 800;
					let legendImg = await kommonitorDiagramHelperService.createReportingReachabilityMapLegend(echartsOptions, $scope.selectedSpatialUnit, $scope.isochronesRangeType, $scope.isochronesRangeUnits);
					legendDiv.appendChild(legendImg);
					pageElementDom.appendChild(legendDiv)
				}
				

				// echarts uses [lon, lat], leaflet uses [lat, lon]
				let boundingCoords = echartsOptions.series[0].boundingCoords;
				let westLon = boundingCoords[0][0];
				let southLat = boundingCoords[1][1];
				let eastLon = boundingCoords[1][0];
				let northLat = boundingCoords[0][1];

				if(page.area && page.area.length){
					let feature = $scope.geoJsonForReachability_byFeatureName.get(page.area);
					page.spatialUnitFeatureId = feature.properties[__env.FEATURE_ID_PROPERTY_NAME];
				}

				// Add 2% space on all sides
				// let divisor = 50;
				// let bboxHeight = northLat - southLat;
				// let bboxWidth = eastLon - westLon;
				// northLat += bboxHeight/divisor;
				// southLat -= bboxHeight/divisor;
				// eastLon += bboxWidth/divisor;
				// westLon -= bboxWidth/divisor;

				leafletMap.fitBounds( [[southLat, westLon], [northLat, eastLon]] );
				let bounds = leafletMap.getBounds()

				/*
				as we might have landscape and portrait versions of the same content
				leaflet fitBounds() will not work properly, if the leaflet map is actually not included in the DOM currently
				
				--> hence we make a workaround. if the leaflet coords of northeast and southwest are exactly the same
				then we just ignore it and instead reuse the original echarts coordinates --> they are proper at the beginning of the function  

				*/

				if(bounds.getWest() == bounds.getEast() && bounds.getNorth() == bounds.getSouth()){
					// this is only the case, if leaflet.fitBounds() results in a single coordinate (due to map HTML element not within DOM)	
					// hence, simply use current echarts extent				
				}
				else{
					// normal case, leaflet has properly rendered and zoomed to the given extent
					// thus we use the leaflet coords in order to adjust the echarts extent for proper overlay
					boundingCoords = [ [bounds.getWest(), bounds.getNorth()], [bounds.getEast(), bounds.getSouth()]]
				}

				// // now update every echarts series
				
				for(let series of echartsOptions.series) {

					series.left = 0;
					series.top = 0;
					series.right = 0;
					series.bottom = 0;
					series.boundingCoords = boundingCoords,
					series.projection = {
						project: (point) => mercatorProjection_d3(point),
						unproject: (point) => mercatorProjection_d3.invert(point)
					}
				}

				echartsOptions.geo[0].top = 0;
				echartsOptions.geo[0].left = 0;
				echartsOptions.geo[0].right = 0;
				echartsOptions.geo[0].bottom = 0;
				echartsOptions.geo[0].projection = {
					project: (point) => mercatorProjection_d3(point),
        			unproject: (point) => mercatorProjection_d3.invert(point)
				}				
				echartsOptions.geo[0].boundingCoords = boundingCoords
				

				// echartsMap.setOption(echartsOptions, {
				// 	notMerge: true
				// });

				// due to strange leaflet screenshot issues when there are multiple echarts series we only set the first series here 
				// // and make sure that after screenshot is taken, we update the rest of the series in order to have them included in the screenshot but not cause leaflet rendering issues beforehand 
				let firstSeries_array = [echartsOptions.series[0]];
				let allSeries_array = echartsOptions.series;

				echartsOptions.series = firstSeries_array;
				map.setOption(echartsOptions, {
					notMerge: false
				});				
				
				// Attribution is handled in a custom element
				// let leafletLayer = new L.TileLayer("https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png");
				let leafletLayer; 
				if ($scope.selectedBaseMap.layerConfig.layerType === "TILE_LAYER_GRAYSCALE"){
					leafletLayer = new L.tileLayer($scope.selectedBaseMap.layerConfig.url);
				  }
				  else if ($scope.selectedBaseMap.layerConfig.layerType === "TILE_LAYER"){
					leafletLayer = new L.tileLayer($scope.selectedBaseMap.layerConfig.url);
				  }
				  else if ($scope.selectedBaseMap.layerConfig.layerType === "WMS"){
					leafletLayer = new L.tileLayer.wms($scope.selectedBaseMap.layerConfig.url, { layers: $scope.selectedBaseMap.layerConfig.layerName_WMS, format: 'image/jpeg' })
				  }				
				// use the "load" event of the tile layer to hook a function that is triggered once every visible tile is fully loaded
				// here we ntend to make a screenshot of the leaflet image as a background task in order to boost up report preview generation 
				// for all spatial unit features		
				let domNode = leafletMap["_container"];		
				
				// set selected base map in order to make it available in reporting overview
				pageElement.selectedBaseMap = $scope.selectedBaseMap;

				// add leaflet map to pageElement in case we need it again later
				pageElement.leafletMap = leafletMap;
				pageElement.leafletBbox = bounds;
				pageElement.echartsOptions = echartsOptions;

				let screenshotPromise = new Promise((resolve) => {
					leafletLayer.on("load", async function() { 
						// there are pages for two page orientations (landscape and portait)
						// only trigger the screenshot for those pages, that are actually present
						if(page.orientation == $scope.template.orientation){
							// if users left reporting window we must wait longer
							if(! kommonitorDataExchangeService.reportingModalOpen){
								await new Promise(resolve => setTimeout(resolve, 750));
							}
							else{
								// wait another moment to ensure all leaflet rendering is really finished and we get a proper screenshot (especially important for WMS layers, where "load" event is triggered for each tile and we want to wait until all tiles are loaded)
								await new Promise(resolve => setTimeout(resolve, 500));
							}
							let dataUrl = await kommonitorLeafletScreenshotCacheHelperService.checkForScreenshot($scope.selectedBaseMap.layerConfig.name, $scope.selectedSpatialUnit.spatialUnitId, 
								page.spatialUnitFeatureId, page.orientation, domNode, $scope.template.name);
							resolve(dataUrl);
						} else {
							resolve(undefined);
						}
					});	
				});

				leafletMap.invalidateSize(false);
								
				leafletLayer.addTo(leafletMap);		

				let dataUrl = await screenshotPromise;

				if (!isPreview) {
					leafletMap.remove();
					div.remove();
				}

				// now that the screenshot is taken and leaflet map is not needed anymore, we can update the echarts options with all series (in case there are more than one)
				echartsOptions.series = allSeries_array;
				map.setOption(echartsOptions, {
					notMerge: false
				});	

				return dataUrl;
		}

		$scope.filterBaseMaps = function(){
			return function( baseMapEntry ) {
				return baseMapEntry.layerConfig.layerType != "TILE_LAYER_GRAYSCALE";
			};
		  };

		$scope.getPrecision = function() {
			return ($scope.selectedIndicator && $scope.selectedIndicator.precision !== undefined) ? $scope.selectedIndicator.precision : __env.numberOfDecimals;
		};

		/**
		 * Creates and returns an echarts geoMap object.
		 * @param {*} wrapper | the dom element (most likely a div) where the map should be inserted
		 * @param {*} pageElement 
		 * @returns 
		 */
		$scope.createPageElement_Map = async function(wrapper, page, pageElement) {

			if($scope.template.name.includes("reachability")) {
				let map = await $scope.createMapForReachability(wrapper, page, pageElement);
				return map;
			}
			
			// check if there is a map registered for this combination, if not register one with all features
			let mapName = undefined;
			let timestamp = undefined;
			
			// get the timestamp from pageElement, not from dom because dom might not be up to date yet
			let dateElement;
			if($scope.template.name.includes("reachability")) {
				dateElement = page.pageElements.find( el => {
					return el.type.includes("reachability-subtitle-");
				});
				timestamp = dateElement.text.split(",")[0];
			} else {
				// the other two templates
				dateElement = page.pageElements.find( el => {
					// pageElement references the map here
					// do the comparison like this because we have maps with dataTimestamp and dataTimeseries in the timeseries template
					return el.type.includes(pageElement.isTimeseries ? "dataTimeseries-" : "dataTimestamp-");
				})
				
				if(pageElement.isTimeseries) {
					timestamp = dateElement.text.split(" - ")[1]; // get the recent timestamp
				} else {
					timestamp = dateElement.text;
				}
			}
			
			if($scope.template.name.includes("reachability")) {
				mapName = $scope.selectedIndicator.indicatorId + "_" + timestamp + "_" + $scope.selectedSpatialUnit.spatialUnitName;
			} else {
				mapName = $scope.selectedIndicator.indicatorId + "_" + dateElement.text + "_" + $scope.selectedSpatialUnit.spatialUnitName;
			}
			
			if(pageElement.classify)
				mapName += "_classified";
			if(pageElement.isTimeseries)
				mapName += "_timeseries"
			if(page.area && page.area.length)
				mapName += "_" + page.area

			if(!$scope.echartsRegisteredMapNames.includes(mapName)) {
				echarts.registerMap(mapName, $scope.selectedIndicator.geoJSON)
				$scope.echartsRegisteredMapNames.push(mapName)
			}
			

			let map = echarts.init( wrapper );
			if(pageElement.isTimeseries) {
				timestamp += "_relative"
			}
			let options = JSON.parse(JSON.stringify( $scope.echartsOptions.map[timestamp] ));
			
			// default changes for all reporting maps
			options.title.show = false;
			options.grid = undefined;
			options.visualMap.axisLabel = { "fontSize": 10 };
			options.toolbox.show = false;
			options.visualMap.left = "right";
			options.tooltip.formatter = function(params) {
				let precision = $scope.selectedIndicator ? $scope.selectedIndicator.precision : __env.numberOfDecimals;
				let valueString = params.name + '<br />' + kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, precision);
				return valueString;
			  };
			let series = options.series[0];
			series.roam = false;
			series.selectedMode = false;

			let overallBbox = calculateOverallBoundingBoxFromGeoJSON($scope.selectedIndicator.geoJSON.features)

			options.geo = {
				map: mapName,
				z: 1,
				itemStyle: {
					opacity: 0
				},
				roam: false,
				boundingCoords: overallBbox,
			};

			if(pageElement.isTimeseries) {
				let includeInBetweenDates = true;
				let timeseries = $scope.getFormattedDateSliderValues(includeInBetweenDates)
				series.data = $scope.calculateSeriesDataForTimeseries($scope.selectedIndicator.geoJSON.features, timeseries)
			}
			
			series.map = mapName; // update the map with the one registered above
			series.name = mapName;

			let areaNames = $scope.selectedAreas.map( el => {
				return el.name;
			});

			if(pageElement.classify === true) {
				options.visualMap.show = true;
				options.visualMap.backgroundColor = $scope.pageConfig.mapLegendBackgroundColor;
			} else {
				options.visualMap.show = false;
			}
			options.visualMap.formatter = function(value1, value2) {
				let precision = $scope.selectedIndicator ? $scope.selectedIndicator.precision : __env.numberOfDecimals;
				return kommonitorDataExchangeService.getIndicatorValue_asFormattedText(value1, precision ) + "-<" + kommonitorDataExchangeService.getIndicatorValue_asFormattedText(value2, precision);
			  };

			series.data.forEach( el => {
				el.itemStyle =  el.itemStyle ? el.itemStyle : {};
				el.emphasis = el.emphasis ? el.emphasis : {};
				el.emphasis.itemStyle = el.emphasis.itemStyle ? el.emphasis.itemStyle : {};
				el.label = el.label ? el.label : {};
				el.visualMap = false;
				
				if(pageElement.classify === false) {
					if( areaNames.includes(el.name) ) {
						// show selected areas (don't classify color by value)
						// el.label.formatter = '{b}\n{c}';
						el.label.formatter = function(params) {
							let precision = $scope.selectedIndicator ? $scope.selectedIndicator.precision : __env.numberOfDecimals;
							let valueString = params.name + '\n' + kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, precision);
							return valueString;
						  };
						el.label.show = true;
						el.label.textShadowColor = '#ffffff';
						el.label.textShadowBlur = 2;
						el.itemStyle.areaColor = "rgb(255, 153, 51, 0.6)";
						el.itemStyle.color = "rgb(255, 153, 51, 0.6)";
						el.emphasis.itemStyle.areaColor = "rgb(255, 153, 51, 0.6)";
						el.emphasis.itemStyle.color = "rgb(255, 153, 51, 0.6)";
					} else {
						// Only show borders for any other areas
						el.itemStyle.color = "rgba(255, 255, 255, 0)";
						el.itemStyle.areaColor = "rgba(255, 255, 255, 0)";
						el.emphasis.itemStyle.color = "rgba(255, 255, 255, 0)";
						el.emphasis.itemStyle.areaColor = "rgba(255, 255, 255, 0)";
						el.label.show = false;
					}
				}

				if(pageElement.classify === true) {
				
					if( areaNames.includes(el.name) ) {
						el.visualMap = true;
						el.label.formatter = function(params) {
							let precision = $scope.selectedIndicator ? $scope.selectedIndicator.precision : __env.numberOfDecimals;
							let valueString = params.name + '\n' + kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, precision);
							return valueString;
						  };
						// get color from visual map to overwrite yellow color
						let color = "rgba(0, 0, 0, 0.5)"; 
						let opacity = 1;
						for(let [idx, piece] of options.visualMap.pieces.entries()) {
							// for the last index (highest value) value can equal the upper boundary
							if(idx === (options.visualMap.pieces.length-1)) {
								if(piece.min <= el.value && el.value <= piece.max) {
									color = piece.color;
									opacity = piece.opacity;
									break;
								}
							}

							// for all other pieces check if it is withing the boundaries, (including lower one, excluding upper one)
							if(piece.min <= el.value && el.value < piece.max) {
								color = piece.color;
								opacity = piece.opacity;
								break;
							}
						}
						el.label.show = true;
						el.itemStyle.color = color;
						el.itemStyle.areaColor = color;
						el.itemStyle.opacity = opacity;
						el.emphasis.itemStyle.color = color;
						el.emphasis.itemStyle.areaColor = color;
						el.emphasis.itemStyle.opacity = opacity;
						el.label.textShadowColor = '#ffffff';
						el.label.textShadowBlur = 2;
					} else {
						el.visualMap = false;
						el.itemStyle.color = "rgb(255, 255, 255)";
						el.itemStyle.areaColor = "rgb(255, 255, 255)";
						el.emphasis.itemStyle.color = "rgb(255, 255, 255)";
						el.emphasis.itemStyle.areaColor = "rgb(255, 255, 255)";
						el.label.show = false;
					}
				}
			})


			// label positioning
			options = enableManualLabelPositioningAcrossPages(page, options, map)
			
			map.setOption(options);
			pageElement.echartsOptions = options;			

			// await $scope.initLeafletMapBeneathEchartsMap(page, pageElement, map);

			return map;
		}

		function enableManualLabelPositioningAcrossPages(page, options, map) {
			if(!page.area) {
				options.labelLayout = function(feature) {
					if(feature.seriesIndex != 0) { // index 0 are the borders / indicator
						return;
					}
					// Set fixed position for labels that were previously dragged by user
					// For all other labels try to avoid overlaps
					let names = $scope.absoluteLabelPositions.map(el=>el.name)
					let text = feature.text.split("\n")[0] // area name is the first line
					if(names.includes(text)) {
						let idx = names.indexOf(text)
						return {
							x: $scope.absoluteLabelPositions[idx].x,
							y: $scope.absoluteLabelPositions[idx].y,
							draggable: true
						}
					} else {
						return {
							moveOverlap: 'shiftY',
							x: feature.rect.x + feature.rect.width / 2,
							draggable: true
						}
					}	
					
				}

				options.labelLine = {
					show: true,
					showAbove: false,
					lineStyle: {
						color: '#555'
					}
				}

				map.getZr().on('mousedown', function(event) {
					// on label drag
					if(event.target) {
						let target = event.target;
						if(target.parent && target.parent.type === "text") {
							// get the feature which this label belongs to
							// When user clicks on the label, one of the child elements is clicked
							// Child elements can be something like: first line of text, second line of text, (white) label background
							// These elements all have the same parent, which we can use to navigate to the parent and then find the correct child (area name)
							let parent = target.parent;
							let areaNameChild;
							for(let child of parent._children) {
								// we assume that the area name is the first child with text ("the first line")
								if(child.style.text && child.style.text.length > 0) {
									areaNameChild = child;
									break;
								}
							}
							$scope.draggingLabelForFeature = areaNameChild.style.text;
						}
					}
				});

				map.getZr().on('mouseup', function(event) {
					if(event.target) {
						let target = event.target;
						if(target.parent && target.parent.type === "text") {
							// for all other maps, that are not area-specific, do the exact same label drag
							let newX = target.parent.x;
							let newY = target.parent.y;
							let names = $scope.absoluteLabelPositions.map(el=>el.name)
							if(names.includes($scope.draggingLabelForFeature)) {
								let idx = names.indexOf($scope.draggingLabelForFeature);
								$scope.absoluteLabelPositions[idx].x = newX;
								$scope.absoluteLabelPositions[idx].y = newY;
							} else {
								$scope.absoluteLabelPositions.push({
									name: $scope.draggingLabelForFeature,
									x: newX,
									y: newY
								})
							}

							for(let [idx, page] of $scope.template.pages.entries()) {
								for(let pageElement of page.pageElements) {
									if(pageElement.type === "map" && !page.area) {
										let domNode = document.getElementById("reporting-addIndicator-page-" + idx + "-map");
										let map = echarts.getInstanceByDom(domNode);
										map.setOption(map.getOption()); // this calls the labelLayout function defined above
									}
								}
							}
						}
					}
				});
			}
			return options;
		}

		$scope.createPageElement_Average = function(page, pageElement, calcForSelection) {
			// get the timestamp from pageElement, not from dom because dom might not be up to date yet
			// no timeseries possible for this type of element
			let dateElement = page.pageElements.find( el => {
				return el.type.includes("dataTimestamp-");
			});
			let timestamp = dateElement.text;

			let avg = $scope.getFormattedAvg( $scope.selectedIndicator, timestamp, calcForSelection );
			pageElement.text = avg;
			pageElement.css = "border: solid 1px lightgray; padding: 2px;"
			pageElement.isPlaceholder = false;
		}


		$scope.createPageElement_Change = function(page, pageElement, calcForSelection) {
			// get the timeseries from slider, not from dom because dom might not be up to date yet
			let timeseries = $scope.getFormattedDateSliderValues(true);

			let change = $scope.getFormattedChange( $scope.selectedIndicator, timeseries, calcForSelection );
			pageElement.text = change;
			pageElement.css = "border: solid 1px lightgray; padding: 2px;";
			pageElement.isPlaceholder = false;
		}

		$scope.createPageElement_BarChartDiagram = function(wrapper, page, pageElement) {
			
			// get timestamp from pageElement, not from dom because dom might not be up to date yet
			// barcharts are only used in timestamp templates so we don't have to check for timeseries for now
			let dateElement = page.pageElements.find( el => {
				return el.type.includes("dataTimestamp-");
			});
			let timestamp = dateElement.text;

			let barChart = echarts.init( wrapper );
			let options = JSON.parse(JSON.stringify( $scope.echartsOptions.bar[timestamp] ));

			// disable animation, otherwise report screenshots might be taken before the animation is finished, which results in wrong diagrams in the report preview and final report
			options.animation = false;

			// default changes
			options.xAxis.name = "";
			options.title.textStyle.fontSize = 12;
			options.title.text = "";
			options.yAxis.axisLabel = { "fontSize": 10 };
			options.title.show = true;
			options.grid.top = 35;
			options.grid.bottom = 5;
			options.toolbox.show = false;
			options.tooltip.formatter = function(params) {
				let precision = $scope.getPrecision();
				var valueString = '';
				if (params.componentType === 'markLine') {
					if (precision < 2) {
						valueString = params.name + '<br />' + kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, 2);	
					} else {
						valueString = params.name + '<br />' + kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, precision);
					}
					
				} else {
					valueString = params.name + '<br />' + kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, precision);
				}
				return valueString;
			  };
			options.visualMap[0].show = false; // only needed to set the color for avg
			options.xAxis.axisLabel.show = true;
			options.yAxis.name = ""; // included in header of each page
			options.xAxis.name = ""; // always timestamps
			// black text with halo effect for better visibility
			if(!options.textStyle) options.textStyle = {};
			options.textStyle.color = "black";
			options.textStyle.textShadowColor = '#ffffff';
			options.textStyle.textShadowBlur = 2;
			options.series[0].markLine.label.formatter = function(params) {
				let precision = $scope.getPrecision();
				if(precision < 2) {
					return kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, 2);
				} else {
					return kommonitorDataExchangeService.getIndicatorValue_asFormattedText(params.value, precision);
				}
				
			  };
			
			// filter series data and xAxis labels
			if(page.area && page.area.length) {
				options.series[0].data = options.series[0].data.filter( el => {
					return el.name === page.area;
				});
				let areaNames = options.series[0].data.map( obj => obj.name)
				options.xAxis.data = areaNames;
			} else {
				// only show selected areas in the "overview" diagram
				let areaNames = $scope.selectedAreas.map( obj => obj.name );
				options.series[0].data = options.series[0].data.filter( el => {
					return areaNames.includes(el.name);
				});
				areaNames = options.series[0].data.map( obj => obj.name);
				options.xAxis.data = areaNames;
			}

			options.series[0].data.sort(function(a, b) {
				if(typeof(a.value) == 'number' && typeof(b.value) == 'number') {
					return a.value - b.value;
				} else {
					return -1
				}	
			});

			// add data element for the overall average
			let overallAvgValue = $scope.calculateAvg($scope.selectedIndicator, timestamp, false);
			let overallAvgElementName = (page.area && page.area.length) ? "Durchschnitt\nder\nRaumebene" : "Durchschnitt der Raumebene";
			let dataObjOverallAvg = {
				name: overallAvgElementName,
				value: overallAvgValue,
				opacity: 1
			}
			// get color for avg from visual map and disable opacity
			let colorOverallAvg = "";
			for(let piece of options.visualMap[0].pieces) {
				if(piece.min <= dataObjOverallAvg.value && dataObjOverallAvg.value < piece.max) {
					colorOverallAvg = piece.color;
				}
				piece.opacity = 1;
			}
			dataObjOverallAvg.color = colorOverallAvg;
			options.series[0].data.push(dataObjOverallAvg);
			options.xAxis.data.push( dataObjOverallAvg.name );

			// same for selection average
			// add more data elements for the overall and selection average
			let selectionAvgValue = $scope.calculateAvg($scope.selectedIndicator, timestamp, true);
			let selectionAvgElementName = (page.area && page.area.length) ? "Durchschnitt\nder\nSelektion" : "Durchschnitt der Selektion";
			let dataObjSelectionAvg = {
				name: selectionAvgElementName,
				value: selectionAvgValue,
				opacity: 1
			}
			// get color for avg from visual map and disable opacity
			let colorSelectionAvg = "";
			for(let piece of options.visualMap[0].pieces) {
				if(piece.min <= dataObjSelectionAvg.value && dataObjSelectionAvg.value < piece.max) {
					colorSelectionAvg = piece.color;
				}
				piece.opacity = 1;
			}
			dataObjSelectionAvg.color = colorSelectionAvg;
			options.series[0].data.push(dataObjSelectionAvg);
			options.xAxis.data.push( dataObjSelectionAvg.name )
			
			options.series[0].emphasis.itemStyle = {}; // don't show border on hover
	
			barChart.setOption(options, {
				replaceMerge: ['series'] // take the new series data, don't update part of the old one
			});

			// ensure options are stored for reporting overview
			pageElement.echartsOptions = options;

			return barChart;
		}

		$scope.createPageElement_TimelineDiagram = function(wrapper, page, pageElement) {
			// no need to get a timestamp here

			let lineChart = echarts.init( wrapper );
			// get standard options, create a copy of the options to not change anything in the service
			let options = JSON.parse(JSON.stringify( $scope.echartsOptions.line ));

			// disable animation, otherwise report screenshots might be taken before the animation is finished, which results in wrong diagrams in the report preview and final report
			options.animation = false;

			options.title.textStyle.fontSize = 12;
			options.title.text = "Zeitreihe";
			options.yAxis.axisLabel = { "fontSize": 10 };
			options.xAxis.axisLabel = { "fontSize": 10 };
			options.legend.show = false;
			options.grid.top = 35;
			options.grid.bottom = 5;
			options.title.show = true;
			options.toolbox.show = false;
			options.tooltip.show = false;
			options.yAxis.name = ""; // included in header of each page
			options.xAxis.name = ""; // always timestamps

			// diagram contains avg series by default
			// if it should be shown we adjust it to our timeseries
			// future dates (compared to max slider value) were already filtered in prepareDiagrams
			// we have to remove dates older than min slider value here
			// we also have to filter xAxis labels accordingly
			// (only .from is needed here, so skip computing the in-between dates list)
			let timeseries = $scope.getFormattedDateSliderValues(false);
			let oldestSelectedTimestamp = timeseries.from;
			let timestampsToRemoveCounter = 0;
			// use the axis labels to find out how many data points have to be removed later
			let timestampReached = false;
			while(!timestampReached) {
				if(oldestSelectedTimestamp === options.xAxis.data[0]) {
					timestampReached = true;
				} else {
					options.xAxis.data.shift();
					timestampsToRemoveCounter += 1;
				}
			}

			if(pageElement.showAverage) {
				options.series = options.series.filter( series => {
					return series.name === kommonitorDataExchangeService.rankingChartAverageLabel || series.name === kommonitorDataExchangeService.rankingChartRegionalReferenceValueLabel 
				});

				for(let i=0; i<timestampsToRemoveCounter; i++) {
					options.series[0].data.shift();
				}
			} else {
				options.series = [];
			}
			
			
			if(pageElement.showAreas) {

				let areaNames = [];
				// in area specific part only add one line
				if(page.area && page.area.length) {
					areaNames.push(page.area);
				} else if(page.areaGroup) {
					// linechart_overview page representing one (possibly split) group of the selected areas
					areaNames = page.areaGroup;
				} else {
					// else add one line for each selected area
					areaNames = $scope.selectedAreas.map( el => {
						return el.name;
					});
				}

				for(let [areaIdx, areaName] of areaNames.entries()) {
					let data = [];
					let filtered = $scope.selectedIndicator.geoJSON.features.filter( feature => {
						return feature.properties.NAME === areaName;
					});

					// iterate options.xAxis.data itself (not a separately-derived date list) so each value
					// lines up with the exact same date at the exact same index as the rendered x-axis label
					for(let timestamp of options.xAxis.data) {
						let value = filtered[0].properties[__env.indicatorDatePrefix + timestamp];
						data.push(value)
					}

					let series = {};
					series.name = areaName;
					series.type = "line";
					series.data = data;
					series.lineStyle = {
						normal: {
							width: 2,
							type: "solid"
						}
					}
					series.itemStyle = {
						normal: {
							borderWidth: 3
						}
					}

					if(page.type === 'linechart_overview') {
						// fixed, index-based color so this spatial unit's line matches its color on the
						// boxplot_overview chart of the same group (see showBoxplots branch below)
						let color = $scope.getOverviewChartLineColor(areaIdx);
						series.lineStyle.normal.color = color;
						series.itemStyle.normal.color = color;
					}

					options.series.push(series)
				}

				if(page.type === 'linechart_overview') {
					// give each spatial unit a legend entry so the exported screenshot stays readable on its own
					options.legend.show = true;
					options.legend.data = options.series.map( series => series.name );
					options.legend.textStyle = { fontSize: 9 };
					options.legend.itemGap = 6;
					options.grid.bottom = 45; // leave room for the legend below the plot area
				}
			}

			if(pageElement.showPercentageChangeToPrevTimestamp) {
				for(let series of options.series) {
					series.data = $scope.transformSeriesDataToPercentageChange(series.data)
						
					
				}
				options.xAxis.data.shift();
				options.title.text = "Veränderung zum Vorjahr";
			}

			if(pageElement.showBoxplots) {
				// we assume that boxplots are only shown when showAreas is false (might change in the future).
				// the boxplot itself always aggregates ALL selected spatial units per timestamp - it must stay
				// identical across every group page. only the overlaid per-unit lines below are group-specific.
				let allAreaNames = $scope.selectedAreas.map( el => {
					return el.name;
				});

				// create a nested array with each inner array containing all area-values for one timestamp
				// iterate options.xAxis.data itself (not a separately-derived date list) so datasetSource[i]
				// always corresponds to options.xAxis.data[i] - itemNameFormatter below relies on that
				let datasetSource = [];
				for(let timestamp of options.xAxis.data) {
					let valuesForTimestamp = [];
					// filter features to ALL selected areas, not just this page's group
					let selectedAreasFeatures = $scope.selectedIndicator.geoJSON.features.filter( feature => {
						return allAreaNames.includes( feature.properties.NAME );
					});
					// get values for each feature
					for(let feature of selectedAreasFeatures) {
						let value = feature.properties[__env.indicatorDatePrefix + timestamp]
						valuesForTimestamp.push(value);
					}

					datasetSource.push(valuesForTimestamp)
				}

				let xAxisLabels = options.xAxis.data;
				options.dataset = [
					{
						source: datasetSource
					},
					{
						transform: {
							type: 'boxplot',
							config: {
								// params is 0, 1, 2, ...
								// we can use this as an index to get the actual label and return it
								itemNameFormatter: function (params) {
									return xAxisLabels[params.value];
								}
							}
						}
					},
					{
						fromDatasetIndex: 1,
						fromTransformResult: 1
					}
				]

				// add a new series that references the boxplots
				options.series.push({
					name: 'Boxplot',
					type: 'boxplot',
					datasetIndex: 1 // overlap boxplots and avg. line
				})

				// overlay one line per spatial unit of THIS page's group, same as the showAreas branch above,
				// so the (always identical) boxplot backdrop can be related to the group's own spatial units
				let groupAreaNames = page.areaGroup ? page.areaGroup : allAreaNames;
				for(let [areaIdx, areaName] of groupAreaNames.entries()) {
					let data = [];
					let filtered = $scope.selectedIndicator.geoJSON.features.filter( feature => {
						return feature.properties.NAME === areaName;
					});

					// same reasoning as the showAreas branch above: use options.xAxis.data itself, not a
					// separately-derived date list, so each value lines up with the correct date/box
					for(let timestamp of options.xAxis.data) {
						let value = filtered[0].properties[__env.indicatorDatePrefix + timestamp];
						data.push(value)
					}

					let series = {};
					series.name = areaName;
					series.type = "line";
					series.data = data;
					series.lineStyle = {
						normal: {
							width: 2,
							type: "solid"
						}
					}
					series.itemStyle = {
						normal: {
							borderWidth: 3
						}
					}

					if(page.type === 'boxplot_overview') {
						// same index-based color as the matching linechart_overview page of this group
						let color = $scope.getOverviewChartLineColor(areaIdx);
						series.lineStyle.normal.color = color;
						series.itemStyle.normal.color = color;
					}

					options.series.push(series)
				}

				if(page.type === 'boxplot_overview') {
					// legend now covers the average line, the group's spatial-unit lines and the boxplot series
					options.legend.show = true;
					options.legend.data = options.series.map( series => series.name );
					options.legend.textStyle = { fontSize: 9 };
					options.legend.itemGap = 6;
					options.grid.bottom = 45; // leave room for the legend below the plot area
				}
			}

			if(page.overviewGroupCount && page.overviewGroupCount > 1) {
				// clarify which subset of spatial units this particular chart page covers
				options.title.text += " (Gruppe " + (page.overviewGroupIndex + 1) + "/" + page.overviewGroupCount + ")";
			}

			lineChart.setOption(options, {
				replaceMerge: ['series'] // take the new series data, don't update part of the old one
			});

			pageElement.echartsOptions = options;

			return lineChart;
		}

		$scope.createPageElement_Datatable = function(wrapper, page, isPreview) {
			return new Promise( async (resolve, reject) => {
				let pageElement = page.pageElements.find( el => el.type === "datatable");

				if(!pageElement) {
					resolve();
					return;
				}

				let idx = $scope.template.pages.indexOf(page);
				let pDomId = isPreview ? "#reporting-addIndicator-page-" + idx : "#reporting-addIndicator-background-page";
				
				// Wait for wrapper to be available in DOM if not provided or if we are in background mode
				// In background mode, the wrapper passed might be stale or we might need to re-query
				if(!wrapper || !isPreview) {
					let maxRetries = 20;
					let retries = 0;
					while(retries < maxRetries) {
						wrapper = document.querySelector(pDomId + "-datatable");
						if(wrapper) break;
						await new Promise(r => setTimeout(r, 50));
						retries++;
					}
				}

				if(!wrapper) {
					console.error("Could not find datatable wrapper for page index " + idx);
					resolve();
					return;
				}

				let wrapperHeight = parseInt(wrapper.style.height, 10) || wrapper.offsetHeight;
				let maxRows = Math.floor( (wrapperHeight - 25) / 25);
				if (maxRows <= 0) maxRows = 16; // Fallback

				let columnNames;
				if($scope.template.name.includes("timeseries")) {
					columnNames  = ["Bereich", "Zeitpunkt", "Wert"]
				} else {
					columnNames  = ["Bereich", "Wert"]
				}

				// Section-wide initialization (only on the first page of a datatable section)
				if (!page.isAdditionalDatatablePage) {
					let rowsData = [];
					let timestamp = undefined;
					let timeseries = undefined;

					if($scope.template.name.includes("timestamp")) {
						let dateElement = page.pageElements.find( el => el.type.includes("dataTimestamp-"));
						timestamp = dateElement.text;
					}

					if($scope.template.name.includes("timeseries")) {
						let inBetweenValues = true;
						timeseries = $scope.getFormattedDateSliderValues(inBetweenValues);
					}

					let features = $scope.selectedIndicator.geoJSON.features.filter(feature => {
						return $scope.selectedAreas.some(area => area.name === feature.properties.NAME || area.name === feature.properties.name);
					});

					for(let feature of features) {
						// if current page is specific for an area, only use this area
						if(page.area && (feature.properties.NAME !== page.area && feature.properties.name !== page.area)) {
							continue;
						}

						if($scope.template.name.includes("timestamp")) {
							let value = feature.properties[__env.indicatorDatePrefix + timestamp];
							if(typeof(value) == 'number')
								value = Math.round( value * 100) / 100;
							rowsData.push({
								name: feature.properties.NAME || feature.properties.name,
								value: value
							});
						}

						if($scope.template.name.includes("timeseries")) {
							for(let tsDate of timeseries.dates) {
								let value = feature.properties[__env.indicatorDatePrefix + tsDate];
								if(typeof(value) == 'number')
									value = Math.round( value * 100) / 100;
								rowsData.push({
									name: feature.properties.NAME || feature.properties.name,
									timestamp: tsDate,
									value: value
								});
							}
						}
					}

					// sort by area name and then by timestamp
					rowsData.sort((a, b) => {
						let nameCompare = a.name.localeCompare(b.name);
						if (nameCompare !== 0) return nameCompare;
						if (a.timestamp && b.timestamp) {
							return a.timestamp.localeCompare(b.timestamp);
						}
						return 0;
					});

					// append average as last row if needed
					if($scope.template.name.includes("timestamp") && !page.area) {
						rowsData.push({
							name: "Durchschnitt Selektion",
							value: $scope.getFormattedAvg($scope.selectedIndicator, timestamp, true)
						});
						rowsData.push({
							name: "Durchschnitt Gesamtstadt",
							value:  $scope.getFormattedAvg($scope.selectedIndicator, timestamp, false)
						});
					}

					if($scope.template.name.includes("timeseries") && !page.area) {
						for(let tsDate of timeseries.dates) {
							rowsData.push({
								name: "Durchschnitt Selektion",
								timestamp: tsDate,
								value: $scope.getFormattedAvg($scope.selectedIndicator, tsDate, true)
							});
							rowsData.push({
								name: "Durchschnitt Gesamtstadt",
								timestamp: tsDate,
								value:  $scope.getFormattedAvg($scope.selectedIndicator, tsDate, false)
							});
						}
					}

					pageElement.rowsData = rowsData;
					pageElement.columnNames = columnNames;
					pageElement.sectionPageIndex = 0;

					let totalPagesNeeded = Math.ceil(rowsData.length / maxRows);
					
					// Add additional pages
					// find the datatable page with the same orientation as the current page
					let untouchedPages = angular.fromJson($scope.untouchedTemplateAsString).pages;
					let datatableTemplatePage = untouchedPages.find(p => p.type === "datatable" && p.orientation === page.orientation);
					if (!datatableTemplatePage) {
						// Fallback to last page if orientation match not found
						datatableTemplatePage = untouchedPages.at(-1);
					}

					for(let p=1; p<totalPagesNeeded; p++) {
						let newPage = JSON.parse(JSON.stringify(datatableTemplatePage));
						newPage.id = $scope.templatePageIdCounter++;
						newPage.isAdditionalDatatablePage = true;
						
						let newPageElement = newPage.pageElements.find(el => el.type === "datatable");
						if (newPageElement) {
							newPageElement.rowsData = rowsData;
							newPageElement.columnNames = columnNames;
							newPageElement.sectionPageIndex = p;
							newPageElement.isPlaceholder = false;
						}

						// Setup other placeholder elements on the new page
						for(let el of newPage.pageElements) {
							if(el.type.includes("indicatorTitle-")) {
								el.text = $scope.selectedIndicator.indicatorName + " [" + $scope.selectedIndicator.unit + "]"
								el.isPlaceholder = false;
							}
							if(el.type.includes("dataTimestamp-")) {
								el.text = timestamp;
								el.isPlaceholder = false;
							}
							if(el.type.includes("dataTimeseries-")) {
								el.text = (timeseries ? (timeseries.from + " - " + timeseries.to) : "");
								el.isPlaceholder = false;
							}
						}

						$scope.template.pages.splice(idx + p, 0, newPage);
					}
					// update progress bar size as it might have increased
					$scope.pagePreparationSize = $scope.template.pages.length;
				}

				// Now fill the current page
				if (pageElement.rowsData) {
					let sectionIdx = pageElement.sectionPageIndex || 0;
					let start = sectionIdx * maxRows;
					let end = Math.min(start + maxRows, pageElement.rowsData.length);
					let pageRows = pageElement.rowsData.slice(start, end);

					wrapper.innerHTML = "";
					wrapper.style.border = "none";
					wrapper.style.justifyContent = "flex-start";

					let table = $scope.createDatatableSkeleton(pageElement.columnNames);
					wrapper.appendChild(table);
					let tbody = table.querySelector("tbody");
					
					pageElement.isPlaceholder = false;
					pageElement.tableData = [];

					for(let rowData of pageRows) {
						let row = document.createElement("tr");
						row.style.height = "25px";
						let rowDataForExport = [];

						for(let colName of pageElement.columnNames) {
							let td = document.createElement("td");
							let cellValue = "";
							if(colName === "Bereich") {
								cellValue = rowData.name;
								td.innerText = cellValue;
								td.classList.add("text-left");
							} else if(colName === "Zeitpunkt") {
								cellValue = rowData.timestamp;
								td.innerText = cellValue;
							} else if(colName === "Wert") {
								if (rowData.name === "Durchschnitt Selektion" || rowData.name === "Durchschnitt Gesamtstadt") {
									cellValue = rowData.value;
								} else {
									let precision = $scope.getPrecision();
									cellValue = kommonitorDataExchangeService.getIndicatorValue_asFormattedText(rowData.value, precision);
								}
								td.innerText = cellValue;
								td.classList.add("text-right");
							}
							row.appendChild(td);
							rowDataForExport.push(cellValue);
						}
						tbody.appendChild(row);
						pageElement.tableData.push(rowDataForExport);
					}
				}

				resolve();
			});
		};



		$scope.filterMapByAreaName = function(echartsInstance, areaName, targetFeature) {
			let options = echartsInstance.getOption();
			let mapName = options.series[0].map;
			// filter shown areas if we are in the area-specific part of the template
			// removing areas form the series doesn't work. We have to filter the geojson of the registered map.
			let features = [];
			features.push(targetFeature);

			echarts.registerMap(mapName, { features: features } )

			// echart map bounds are defined by a bounding box, which has to be updated as well.
			if(!features[0].properties.bbox){
				features[0].properties.bbox = turf.bbox(features[0]);
			}
			let bbox = features[0].properties.bbox; // [east, south, west, north]
			
			let newBounds = [[bbox[2], bbox[3]], [bbox[0], bbox[1]]] // [[west, north], [east, south]]
			options.series[0].boundingCoords = newBounds;
			echartsInstance.setOption(options, {
				replaceMerge: ['series']
			});
		}

		$scope.calculateAvg = function(indicator, timestamp, calcForSelection) {
			// calculate avg from geoJSON property, which should be the currently selected spatial unit
			let features = indicator.geoJSON.features;
			if(calcForSelection) {
				features = features.filter( el => {
					return $scope.selectedAreas.map(area=>area.name).includes( el.properties.NAME )
				});
			}

			let data = features.map( feature => {
				return feature.properties[__env.indicatorDatePrefix + timestamp];
			})

			let noDataCounter = 0
			let sum = 0;
			for(let i=0; i<data.length; i++) {
				if(typeof(data[i]) === "number" && !isNaN(data[i])) {
					sum += data[i];
				} else {
					noDataCounter++;
				}
			}
			
			// BUGFIX: the divisor must be the number of valid values, i.e. (data.length - noDataCounter).
			// Previously noDataCounter was subtracted from the already computed mean (sum / data.length - noDataCounter),
			// which produced wrong and even negative averages whenever features without data existed
			// (typically for the whole spatial unit, where many features may be NoData).
			let validCount = data.length - noDataCounter;
			// if there are no valid values at all, return NaN, which is formatted as "NoData"
			let avg = validCount > 0 ? sum / validCount : NaN;
			avg = Math.round(avg * 100) / 100; // 2 decimal places
			return avg;
		}

		$scope.getFormattedAvg = function(indicator, timestamp, calcForSelection) {
			let avg = $scope.calculateAvg(indicator, timestamp, calcForSelection);
			if(indicator.precision  && indicator.precision < 2) {
				return kommonitorDataExchangeService.getIndicatorValue_asFormattedText(avg, 2);
			} else {
				return kommonitorDataExchangeService.getIndicatorValue_asFormattedText(avg, indicator.precision || __env.numberOfDecimals);
			}
		}

		$scope.calculateChange = function(indicator, timeseries, calcForSelection) {
			let data = $scope.calculateSeriesDataForTimeseries(indicator.geoJSON.features, timeseries);
			if(calcForSelection) {
				data = data.filter( el => {
					return $scope.selectedAreas.map(area=>area.name).includes( el.name )
				});
			}
			data = data.map(obj => obj.value)
			let noDataCounter = 0
			let sum = 0;
			for(let i=0; i<data.length; i++) {
				if(typeof(data[i]) === "number" && !isNaN(data[i])) {
					sum += data[i];
				} else {
					noDataCounter++;
				}
			}
			
			// BUGFIX: same operator-precedence error as in calculateAvg; divide by the number of valid values only
			let validCount = data.length - noDataCounter;
			let avgChange = validCount > 0 ? sum / validCount : NaN;
			avgChange = Math.round(avgChange * 100) / 100; // 2 decimal places
			return avgChange;
		}

		$scope.getFormattedChange = function(indicator, timeseries, calcForSelection) {
			let change = $scope.calculateChange(indicator, timeseries, calcForSelection);
			if(indicator.precision  && indicator.precision < 2) {
				return kommonitorDataExchangeService.getIndicatorValue_asFormattedText(change, 2);
			} else {
				return kommonitorDataExchangeService.getIndicatorValue_asFormattedText(change, indicator.precision || __env.numberOfDecimals);
			}
		}


		$scope.prepareDiagrams = function(selectedIndicator, selectedSpatialUnit, timestampName, classifyUsingWholeTimeseries, isTimeseries, fromDate, toDate) {
			
			// if is  timeseries we must modify the indicator type of the given indicator, since it should display changes over time and hence 
			// must be treated as dynamic indicator
			let indicator = JSON.parse(JSON.stringify(selectedIndicator));
			let targetTimestamp = timestampName;
			if (isTimeseries) {
				var indicatorType = indicator.indicatorType;
				if (indicatorType.includes("ABSOLUTE")) {
					indicator.indicatorType = "DYNAMIC_ABSOLUTE";
				}
				else if (indicatorType.includes("RELATIVE")) {
					indicator.indicatorType = "DYNAMIC_RELATIVE";
				}
				else if (indicatorType.includes("STANDARDIZED")) {
					indicator.indicatorType = "DYNAMIC_STANDARDIZED";
				}

				// compute and set actual change values to perform correct colorization of features
				indicator.geoJSON.features = calculateAndSetSeriesDataForTimeseries(indicator.geoJSON.features, fromDate, toDate); 
			}

			// set settings useOutlierDetectionOnIndicator and classifyUsingWholeTimeseries to false to have consistent reporting setup
			// we need to undo these changes afterwards, so we store the current values in a backup first
			const useOutlierDetectionOnIndicator_backup = kommonitorDataExchangeService.useOutlierDetectionOnIndicator;
			const classifyUsingWholeTimeseries_backup = kommonitorDataExchangeService.classifyUsingWholeTimeseries;
			const classifyZeroSeparately_backup = kommonitorDataExchangeService.classifyZeroSeparately; 
			kommonitorDataExchangeService.useOutlierDetectionOnIndicator = false;
			kommonitorDataExchangeService.classifyUsingWholeTimeseries = false;
			if(classifyUsingWholeTimeseries) {
				kommonitorDataExchangeService.classifyUsingWholeTimeseries = true;
			}
			
			
			let timestampPrefix = __env.indicatorDatePrefix + timestampName;
			let numClasses = indicator.defaultClassificationMapping.numClasses ? indicator.defaultClassificationMapping.numClasses : 5;
			let colorCodeStandard = indicator.defaultClassificationMapping.colorBrewerSchemeName;
			let colorCodePositiveValues = __env.defaultColorBrewerPaletteForBalanceIncreasingValues;
			let colorCodeNegativeValues = __env.defaultColorBrewerPaletteForBalanceDecreasingValues;
			let classifyMethod = __env.defaultClassifyMethod;

			// setup brew
			let defaultBrew = kommonitorVisualStyleHelperService.setupDefaultBrew(indicator.geoJSON, timestampPrefix, numClasses, colorCodeStandard, classifyMethod, true, selectedIndicator);
			//let manualBrew = kommonitorVisualStyleHelperService.setupManualBrew(indicator.geoJSON, timestampPrefix, numClasses, colorCodeStandard, classifyMethod, true, selectedIndicator);
			let dynamicBrewsArray = kommonitorVisualStyleHelperService.setupDynamicIndicatorBrew(indicator.geoJSON, timestampPrefix, colorCodePositiveValues, colorCodeNegativeValues, classifyMethod, numClasses);
			let dynamicIncreaseBrew = dynamicBrewsArray[0];
			let dynamicDecreaseBrew = dynamicBrewsArray[1];

			// setup diagram resources
			kommonitorDiagramHelperService.prepareAllDiagramResources_forReportingIndicator(indicator, selectedSpatialUnit.spatialUnitName, timestampName, defaultBrew, undefined, undefined, dynamicIncreaseBrew, dynamicDecreaseBrew, false, 0, true);
			// at this point the echarts instance has one map registered (geoMapChart).
			// that is the "default" map, which can be used to create individual maps for indicator + date + spatialUnit (+ area) combinations later

			// set settings classifyUsingWholeTimeseries and useOutlierDetectionOnIndicator and classifyZeroSeparately back to their prior values
			kommonitorDataExchangeService.useOutlierDetectionOnIndicator = useOutlierDetectionOnIndicator_backup;
			kommonitorDataExchangeService.classifyUsingWholeTimeseries = classifyUsingWholeTimeseries_backup;
			kommonitorDataExchangeService.classifyZeroSeparately = classifyZeroSeparately_backup;

			// copy and save echarts options so we can re-use them later
			if(isTimeseries) {
				timestampName += "_relative"; // save relative indicator separately
			}
			$scope.echartsOptions.map[timestampName] = JSON.parse(JSON.stringify( kommonitorDiagramHelperService.getGeoMapChartOptions() ));
			$scope.echartsOptions.bar[timestampName] = JSON.parse(JSON.stringify( kommonitorDiagramHelperService.getBarChartOptions() ));
			$scope.echartsOptions.bar[timestampName].visualMap.show = true;
			// no timestamp needed here
			$scope.echartsOptions.line = JSON.parse(JSON.stringify( kommonitorDiagramHelperService.getLineChartOptions() ));

			// if is timeseries then the original value for the toDate timestamp must be used instead of the computed change value above
			if(isTimeseries){
				// series[0] is average line
				// replace the value for same index same toDate
				let originalFeatures = selectedIndicator.geoJSON.features;
				let sumToDate = 0;
				let counter = 0;

				for (const feature of originalFeatures) {
					if (!kommonitorDataExchangeService.indicatorValueIsNoData(feature.properties[timestampPrefix])){
						sumToDate += feature.properties[timestampPrefix];
						counter++;
					}
				}

				let toDateIndex = selectedIndicator.applicableDates.indexOf(targetTimestamp);	
							
				$scope.echartsOptions.line.series[0].data[toDateIndex] = kommonitorDataExchangeService.getIndicatorValue_asNumber(sumToDate / counter);
			}

			$scope.diagramsPrepared = true;
		}


		$scope.prepareReachabilityEchartsMap = function() {
			if($scope.geoJsonForReachability.features[0] && !$scope.geoJsonForReachability.features[0].properties.bbox){
				for(let feature of $scope.geoJsonForReachability.features) {
					let bbox = turf.bbox(feature); // calculate bbox for each feature
					feature.properties.bbox = bbox;
				}
			}
			
			let overallBbox = calculateOverallBoundingBoxFromGeoJSON($scope.geoJsonForReachability.features)
			// change format of bbox to match the format needed for echarts
			overallBbox = [
				[overallBbox[0], overallBbox[3]], // north-west lon lat
				[overallBbox[2], overallBbox[1]] // south-east lon lat
			]

			let mapName = "reachabilityMap"; // gets overwritten later anyway
			echarts.registerMap(mapName, $scope.geoJsonForReachability)

			let geoMapOptions = {
				// geo component is only needed for isochrone center markers to work
				geo: {
					map: mapName,
					z: 1,
					itemStyle: {
						opacity: 0
					},
					roam: false,
					boundingCoords: overallBbox,
				},
				backgroundColor: "rgba(255,255,255,0)", // transparent, because we draw it over the leaflet map
				series: [{
					name: "spatialUnitBoundaries",
					type: 'map',
					roam: false,
					boundingCoords: overallBbox,
					map: mapName,
					cursor: "default",
					itemStyle: {
						areaColor: "rgb(255, 255, 255, 0)",
						borderColor: "rgb(50, 50, 50)",
						borderWidth: 3,
						color: "rgb(255, 255, 255, 0)",
					},
					label: {
						show: true,
						backgroundColor: 'white',
						padding: [1, 2, 1, 2] // [top, right, bottom, left]
					},
					emphasis: {
						disabled: true
					},
					z: 100,
					data: []
				}]
			};
			
			// We can set this here because this function is only relevant for reachability.
			// The other diagrams don't have to be prepared since they are not used.
			$scope.diagramsPrepared = true;

			return geoMapOptions
		}


		$scope.initializeAllDiagrams = async function() {

			if(!$scope.template)
				return;
			if($scope.template.name.includes("timestamp") && $scope.selectedTimestamps.length === 0) {
				return;
			}
			if(!$scope.diagramsPrepared) {
				throw new Error("Diagrams can't be initialized since they were not prepared previously.")
			}

			// prepare O(1) access to geoJSON features used within each page
			if($scope.selectedIndicator) {
				$scope.geoJsonForSelectedIndicator_byFeatureName = new Map();
				for(let feature of $scope.selectedIndicator.geoJSON.features) {
					if(!feature.properties.bbox)
						feature.properties.bbox = turf.bbox(feature);

					$scope.geoJsonForSelectedIndicator_byFeatureName.set(feature.properties.NAME, feature)
				}
				$scope.geoJsonForReachability_byFeatureName = $scope.geoJsonForSelectedIndicator_byFeatureName;
			} else {
				$scope.geoJsonForReachability_byFeatureName = new Map();

				for(let feature of $scope.geoJsonForReachability.features) {
					if(!feature.properties.bbox)
						feature.properties.bbox = turf.bbox(feature);
					$scope.geoJsonForReachability_byFeatureName.set(feature.properties.NAME, feature)
				}	
				$scope.geoJsonForSelectedIndicator_byFeatureName = $scope.geoJsonForReachability_byFeatureName
			}	

			$scope.lastPageOfAddedSectionPrepared = false;
			$scope.pagePreparationIndex = 0;
			$scope.pagePreparationSize = $scope.template.pages.length; 
			let logProgressIndexSeparator = Math.round($scope.pagePreparationSize / 100 * 10);
			if(logProgressIndexSeparator < 1) logProgressIndexSeparator = 1;

			$scope.loadingData = false; // Turn off spinner before heavy async loop starts to avoid flickering

			setTimeout(function () {
				$scope.$digest();
			});
			await $timeout(function(){}, 150); // wait for angular to render new pages in DOM

			// PREPARATION STRATEGY:
			// We want to show preview pages (General info, first 5 area pages, ALL datatable pages) as early as possible.
			// The rest of the area pages will be processed in the background afterwards.
			
			let processedPageIds = new Set();
			let totalPreparedCount = 0;

			// Phase 1: Process all Preview Pages (includes datatables which are at the end)
			// Note: template.pages.length might increase during loop if datatables add more pages
			for(let i=0; i<$scope.template.pages.length; i++) {
				if($scope.abortPreparation) {
					kommonitorDataExchangeService.reportGenerationInProgress = false;
					return;
				}
				if(!$scope.template || (!$scope.selectedIndicator && !$scope.template.name.includes("reachability"))) {
					kommonitorDataExchangeService.reportGenerationInProgress = false;
					return;
				}

				let page = $scope.template.pages[i];
				if ($scope.isPageInPreview(page, i)) {
					await $scope.preparePageForIndicatorAdd(i, page);
					processedPageIds.add(page.id);
					totalPreparedCount++;
					
					$scope.pagePreparationIndex = i; // show current index for UI feedback
					kommonitorDataExchangeService.reportProgress = (totalPreparedCount / $scope.pagePreparationSize) * 100;

					if(totalPreparedCount % logProgressIndexSeparator === 0){
						$timeout(function(){
							$scope.$digest();
						});
					}
				}
			}

			// Phase 2: Process all remaining Background Pages
			for(let i=0; i<$scope.template.pages.length; i++) {
				if($scope.abortPreparation) {
					kommonitorDataExchangeService.reportGenerationInProgress = false;
					return;
				}
				if(!$scope.template || (!$scope.selectedIndicator && !$scope.template.name.includes("reachability"))) {
					kommonitorDataExchangeService.reportGenerationInProgress = false;
					return;
				}

				let page = $scope.template.pages[i];
				if (!processedPageIds.has(page.id)) {
					await $scope.preparePageForIndicatorAdd(i, page);
					processedPageIds.add(page.id);
					totalPreparedCount++;

					$scope.pagePreparationIndex = i;
					kommonitorDataExchangeService.reportProgress = (totalPreparedCount / $scope.pagePreparationSize) * 100;

					if(totalPreparedCount % logProgressIndexSeparator === 0){
						$timeout(function(){
							$scope.$digest();
						});							
					}
				}
			}

			$scope.lastPageOfAddedSectionPrepared = true;
			kommonitorDataExchangeService.reportStatus = "finished";
			kommonitorDataExchangeService.reportProgress = 100;
			kommonitorDataExchangeService.reportCountdown = 5;

			// Enable optional tabs for reachability after preview is finished
			if($scope.template.name.includes("-reachability")) {
				let allTabs = document.querySelectorAll("#reporting-add-indicator-tab-list li");
				for(let tab of allTabs) {
					$scope.enableTab(tab);
				}
			}

			let countdownInterval = $interval(function() {
				kommonitorDataExchangeService.reportCountdown--;
				if(kommonitorDataExchangeService.reportCountdown <= 0) {
					$interval.cancel(countdownInterval);
					kommonitorDataExchangeService.reportGenerationInProgress = false;
				}
			}, 1000);

			$scope.pagePreparationIndex = $scope.pagePreparationSize; // ensure it reaches 100%
			$timeout(function () {
				$scope.$digest();
			}, 1000);

			// apply current page configuration as it is performed asynchronously 
			setTimeout(function(){
				$scope.onChangePageConfig();
				$scope.onChangeShowPageSection();
				$scope.$digest();
			});
		}

		$scope.preparePageForIndicatorAdd = async function(idx, page) {
			let isPreview = $scope.isPageInPreview(page, idx);
			page.indexInConfigPages = idx; // help for page number generation
			
			// initialize generatedData if not present
			if (!page.generatedData) {
				page.generatedData = {
					echarts: {},
					mapImage: undefined,
					tableData: undefined,
					isComplete: false
				};
			}

			// ALWAYS route through background processor for stable map capture
			kommonitorDataExchangeService.reportingBackgroundState.pageToProcess_add = page;
			await $timeout(function(){}, 150); // wait for DOM to render hidden page (increased for background maps)

			let pageDom = document.getElementById("reporting-addIndicator-background-page");

			if(!pageDom) {
				console.error("Could not find background DOM for page " + idx);
				return;
			}

			for(let [elementIdx, pageElement] of page.pageElements.entries()) {
				let pElementDom = pageDom.querySelector("#reporting-addIndicator-background-page-" + pageElement.type + "-" + elementIdx);
				
				if(!pElementDom) {
					continue;
				}
				
				switch(pageElement.type) {
					case "map": {
						// initialize with all areas
						let map = await $scope.createPageElement_Map(pElementDom, page, pageElement);
						
						// filter visible areas if needed
						if(page.area && page.area.length) {
							if($scope.selectedIndicator) {
								$scope.filterMapByAreaName(map, page.area, $scope.geoJsonForSelectedIndicator_byFeatureName.get(page.area));
							} else {
								$scope.filterMapByAreaName(map, page.area, $scope.geoJsonForReachability_byFeatureName.get(page.area));
							}
							// here we should wait a bit until the map has re-rendered after filtering, otherwise the generated image will still contain all areas 
							// and the leaflet screenshot will be incorrect.
							await new Promise(r => setTimeout(r, 250));
						}

						

						page.generatedData.mapImage = await $scope.initLeafletMapBeneathEchartsMap(page, pageElement, elementIdx, map, false);

						pageElement.isPlaceholder = false;

						// store ECharts image
						page.generatedData.echarts[pageElement.type] = map.getDataURL({pixelRatio: 2});

						// if this is a preview page, we move the rendered result to the visible area
						if(isPreview) {
							let previewPElementDom = document.querySelector("#reporting-addIndicator-page-" + idx + "-" + pageElement.type + "-" + elementIdx);
							if(previewPElementDom) {
								previewPElementDom.innerHTML = "";
								while (pElementDom.firstChild) {
									previewPElementDom.appendChild(pElementDom.firstChild);
								}

								// set screenshot as background
								if(page.generatedData.mapImage) {
									previewPElementDom.style.backgroundImage = "url(" + page.generatedData.mapImage + ")";
									previewPElementDom.style.backgroundSize = "100% 100%";
									previewPElementDom.style.backgroundRepeat = "no-repeat";
								}
							}
						}

						if(!isPreview) {
							map.dispose();
						}
						break;
					}
					case "mapLegend": {
						pageElement.isPlaceholder = false; // hide the placeholder, legend is part of map
						if (isPreview) {
							let previewPageDom = document.getElementById("reporting-addIndicator-page-" + idx);
							if(previewPageDom) {
								let legendDom = previewPageDom.querySelector(".type-mapLegend");
								if(legendDom) legendDom.style.display = "none";
							}
						}
						break;
					}
					case "barchart": {
						let instance = $scope.createPageElement_BarChartDiagram(pElementDom, page, pageElement);
						pageElement.isPlaceholder = false;
						page.generatedData.echarts[pageElement.type] = instance.getDataURL({pixelRatio: 2});
						
						// if this is a preview page, we move the rendered result to the visible area
						if(isPreview) {
							let previewPElementDom = document.querySelector("#reporting-addIndicator-page-" + idx + "-" + pageElement.type + "-" + elementIdx);
							if(previewPElementDom) {
								previewPElementDom.innerHTML = "";
								while (pElementDom.firstChild) {
									previewPElementDom.appendChild(pElementDom.firstChild);
								}
							}
						}

						if(!isPreview) {
							instance.dispose();
						}
						break;
					}
					case "linechart": {
						let instance = $scope.createPageElement_TimelineDiagram(pElementDom, page, pageElement);
						pageElement.isPlaceholder = false;
						let key = pageElement.type + (pageElement.showPercentageChangeToPrevTimestamp ? "_perc" : "");
						page.generatedData.echarts[key] = instance.getDataURL({pixelRatio: 2});
						
						// if this is a preview page, we move the rendered result to the visible area
						if(isPreview) {
							let previewPElementDom = document.querySelector("#reporting-addIndicator-page-" + idx + "-" + pageElement.type + "-" + elementIdx);
							if(previewPElementDom) {
								previewPElementDom.innerHTML = "";
								while (pElementDom.firstChild) {
									previewPElementDom.appendChild(pElementDom.firstChild);
								}
							}
						}

						if(!isPreview) {
							instance.dispose();
						}
						break;
					}
					case "datatable": {
						// remove all following datatable pages first so we don't add too many.
						// only do this for the very first page of a datatable section!
						if (!page.isAdditionalDatatablePage) {
							let nextPage = idx < $scope.template.pages.length-1 ? $scope.template.pages[idx+1] : undefined;
							if(nextPage) {
								let nextPageIncludesDatatable = nextPage.pageElements.map(el => el.type).includes("datatable")
								while(nextPageIncludesDatatable) {
									$scope.template.pages.splice(idx+1, 1) //remove page
									nextPage = idx < $scope.template.pages.length-1 ? $scope.template.pages[idx+1] : undefined;
									nextPageIncludesDatatable = nextPage ? nextPage.pageElements.map(el => el.type).includes("datatable") : false;
								}
							}
						}
						
						let targetDom = pElementDom;
						if(isPreview) {
							targetDom = document.querySelector("#reporting-addIndicator-page-" + idx + "-" + pageElement.type + "-" + elementIdx);
						}
						await $scope.createPageElement_Datatable(targetDom, page, isPreview);
						
						if(isPreview){
							// give angular a chance to render the newly added pages
							await $timeout(function(){}, 0);
						}

						// tableData is populated inside createPageElement_Datatable directly on pageElement
						page.generatedData.tableData = pageElement.tableData;
						break;
					}
				}
			}

			page.generatedData.isComplete = true;

			$scope.pageToProcess = undefined;
			await $timeout(function(){}, 0);
		
		}

		$scope.showThisPage = function(page) {

			if (page.hidden){
				return false;
			}

			let pageWillBeShown = false;
			for(let visiblePage of $scope.filterPagesToShow()){
				if(visiblePage.id == page.id) {
					pageWillBeShown = true;
				}
			}
			return pageWillBeShown;
		}

		$scope.filterPagesToShow = function() {
			let pagesToShow = [];
			let skipNextPage = false;
			for (let i = 0; i < $scope.template.pages.length; i ++) {
				let page = $scope.template.pages[i];
				if ($scope.pageContainsDatatable(i)) {
					pagesToShow.push(page);
					skipNextPage = false;
				}
				else {
					if($scope.template.isSingleOrientation) {
						pagesToShow.push(page);
					} else {
						if(skipNextPage == false) {
							pagesToShow.push(page);
							skipNextPage = true;
						}
						else {
							skipNextPage = false;
						}
					}
				}
			}
			return pagesToShow;
		}

		$scope.pageContainsDatatable = function(pageID) {
			if(!$scope.template || !$scope.template.pages) return false;
			let page = $scope.template.pages[pageID];
			if(!page) return false;
			let pageContainsDatatable = false;
			for(let pageElement of page.pageElements) {
				if(pageElement.type == "datatable") {
					pageContainsDatatable = true;
				}
			}
			return pageContainsDatatable;
		}

		$scope.getPageNumber = function(index) {
			if(!$scope.template || !$scope.template.pages) return 1;
			let pageNumber = 1;
			for(let i = 0; i < index; i ++) {
				if ($scope.showThisPage($scope.template.pages[i])) {
					pageNumber ++;
				}
			}
			return pageNumber;
		}

		/**
		 * 
		 * @param {*} geoJsonFeatures 
		 * @param {*} timestamp 
		 * @param {*} seriesData | Must have a property "name";
		 * @returns 
		 */
		$scope.getSeriesDataForTimestamp = function(geoJsonFeatures, timestamp, seriesData) {
			// if parameter is present we want to keep it's properties
			if(seriesData && seriesData.length) {
				for(let dataEntry of seriesData) {
					// just replace the value property
					let feature = geoJsonFeatures.find( feature => {
						return (feature.properties.NAME || feature.properties.name) === dataEntry.name;
					});
					dataEntry.value = feature.properties[__env.indicatorDatePrefix + timestamp]
					if(typeof(dataEntry.value) == 'number') {
						dataEntry.value = Math.round( dataEntry.value * 100) / 100;
					}
				}
				return seriesData;

			} else {
				// seriesData is undefined, meaning we can create a new array
				let result = [];
				for(let feature of geoJsonFeatures) {
					let obj = {};
					obj.name = feature.properties.NAME || feature.properties.name;
					let value = feature.properties[__env.indicatorDatePrefix + timestamp]
					if(typeof(value) == 'number') {
						value = Math.round( value * 100) / 100;
					}
					obj.value = value;

					result.push(obj)
				}
				return result;
			}
		}

		function calculateAndSetSeriesDataForTimeseries(features, fromDate, toDate){

			for(let feature of features) {
				let value = feature.properties[__env.indicatorDatePrefix + toDate] - feature.properties[__env.indicatorDatePrefix + fromDate];
				if(typeof(value) == 'number') {
					value = Math.round( value * 100) / 100;
				}
				feature.properties[__env.indicatorDatePrefix + toDate] = value;
			}

			return features;
		}

		$scope.calculateSeriesDataForTimeseries = function(features, timeseries) {
			let result = [];
			let mostRecentDate = timeseries.to;
			let oldestDate = timeseries.from

			for(let feature of features) {
				let obj = {};
				obj.name = feature.properties.NAME || feature.properties.name;
				let value = feature.properties[__env.indicatorDatePrefix + mostRecentDate] - feature.properties[__env.indicatorDatePrefix + oldestDate];
				if(typeof(value) == 'number') {
					value = Math.round( value * 100) / 100;
				}
				obj.value = value;

				result.push(obj);
			}
			return result;
		}

		/**
		 * 
		 * @param {*} features | features array in geojson
		 */
		$scope.createLowerCaseNameProperty = function(features) {
			for(let feature of features) {
				if(feature.hasOwnProperty("properties")) {
					if(!feature.properties.hasOwnProperty("name")) {
						let featureName = feature.properties.NAME;
						feature.properties.name = featureName;
					}
				}
			}
			return features;
		}


		$scope.createDatatableSkeleton = function(colNamesArr) {

			let table = document.createElement("table");
			table.classList.add("table-striped")
			table.classList.add("table-bordered")
			
			let thead = document.createElement("thead");
			let tbody = document.createElement("tbody");
			table.appendChild(thead);
			table.appendChild(tbody);
			
			let headerRow = document.createElement("tr");
			
			for(let colName of colNamesArr) {
				let col = document.createElement("th");
				col.classList.add("text-center");
				col.innerText = colName;
				headerRow.appendChild(col);
			}

			headerRow.style.height = "25px";
			thead.appendChild(headerRow);

			return table;
		}

		$scope.createDatesFromIndicatorDates = function(indicatorDates) {
			let datesAsMs = [];
			for (let i=0; i < indicatorDates.length; i++){
				// year-month-day
				var dateComponents = indicatorDates[i].split("-");
				datesAsMs.push(kommonitorDataExchangeService.dateToTS(new Date(Number(dateComponents[0]), Number(dateComponents[1]) - 1, Number(dateComponents[2]))));
			}
			return datesAsMs;
		}

		function prettifyDateSliderLabels (dateAsMs) {
			let updateInterval = ($scope.selectedIndicator && $scope.selectedIndicator.metadata) ? $scope.selectedIndicator.metadata.updateInterval : undefined;
			return kommonitorDataExchangeService.tsToDate_withOptionalUpdateInterval(dateAsMs, updateInterval);
		}

		$scope.onChangeDateSliderInterval = function() {
			$scope.preparationNeeded = true;
			$scope.loadingData = true;
			// needed to tell angular something has changed
			setTimeout(function(){
				$scope.$digest();
			});
			// setup all pages with the new timeseries
			let values = $scope.getFormattedDateSliderValues(true);
			// prepare diagrams again for most recent timestamp of slider and for whole timeseries (changes).
			let classifyUsingWholeTimeseries = false;
			let isTimeseries = true;			
			$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, values.to, classifyUsingWholeTimeseries, isTimeseries, values.from, values.to);
			isTimeseries = false;
			classifyUsingWholeTimeseries = true;
			$scope.prepareDiagrams($scope.selectedIndicator, $scope.selectedSpatialUnit, values.to, classifyUsingWholeTimeseries, isTimeseries, undefined, undefined);
			
			// set dates on all pages according to new slider values
			for(let page of $scope.template.pages) {
				let dateEl = page.pageElements.find( el => {
					return el.type.includes("dataTimestamp-") || el.type.includes("dataTimeseries-")
				});

				if(dateEl.type.includes("dataTimestamp-")) {
					dateEl.text = values.to;
				}
				if(dateEl.type.includes("dataTimeseries-")) {
					dateEl.text = values.from + " - " + values.to;
				}
			}

			$scope.loadingData = false;

			// function updateDiagrams() {
			// 	if($scope.diagramsPrepared) {
			// 		$interval.cancel(updateDiagramsInterval); // code below still executes once
			// 	} else {
			// 		return;
			// 	}
			// 	// diagrams are prepared, but dom has to be updated first, too
			// 	$timeout(async function() {
			// 		await $scope.initializeAllDiagrams();
			// 		$scope.loadingData = false;
			// 	})
				
			// }
	
			// let updateDiagramsInterval = $interval(updateDiagrams, 0, 100)
		}

		$scope.getFormattedDateSliderValues = function(includeInBetweenValues) {
			if(!$scope.dateSlider)
				throw new Error("Tried to get dateslider values but dateslider was not defined.");
			
			let slider = $scope.dateSlider
			let from = new Date(slider.result.from_value);
			let to = new Date(slider.result.to_value);

			let inBetweenDates;
			if(includeInBetweenValues) {
				// get all valid timestamps for this spatial unit that lie in between from and to
				let validTimestamps = getValidTimestampsForSpatialUnit( $scope.selectedSpatialUnit );
				inBetweenDates = validTimestamps.filter( el => {
					let date = new Date(el);
					date.setHours(0); // remove time-offset...TODO is there a better way?
					return from < date && date < to;
				});
			}
			// append zeros to month and year if needed
			let month = (from.getMonth()+1) // months start with 0
			let day = from.getDate();
			from = from.getFullYear() + "-";
			if( month < 10) from += "0";
			from += month + "-";
			if( day < 10) from += "0";
			from += day;

			month = (to.getMonth()+1) // months start with 0
			day = to.getDate();
			to = to.getFullYear() + "-";
			if( month < 10) to += "0";
			to += month + "-";
			if( day < 10) to += "0";
			to += day;
			
			let result = {
				from: from,
				to: to,
				dates: includeInBetweenValues ? [from, ...inBetweenDates, to] : [] // all dates in the interval, including "from" and "to"
			}

			return result;
		}


		$scope.initializeDateRangeSlider = function(availableDates, min, max) {

			if($scope.dateSlider){
				$scope.dateSlider.destroy();
			}

			let domNode = document.getElementById("reporting-dateSlider");

			while (domNode.hasChildNodes()) {
				domNode.removeChild(domNode.lastChild);
			}

			//let mostRecentDate = availableDates[availableDates.length - 1];
			//let selectedDate = availableDates[availableDates.length - 1];

			let datesAsMs = $scope.createDatesFromIndicatorDates(availableDates);

			// new Date() uses month between 0-11!
			$("#reporting-dateSlider").ionRangeSlider({
				skin: "big",
				type: "double",
				grid: true,
				values: datesAsMs,
				from: 0,
				to: availableDates.length-1, // index
				force_edges: true,
				prettify: prettifyDateSliderLabels,
				onFinish: $scope.onChangeDateSliderInterval
			});

			let dateSlider = $("#reporting-dateSlider").data("ionRangeSlider");
			// make sure that the handles are properly set
			let minIdx = 0;
			let maxIdx = availableDates.length-1;
			if(typeof(min) !== "undefined")
				minIdx = availableDates.indexOf(min)
			if(typeof(max) !== "undefined")
				maxIdx = availableDates.indexOf(max);

			dateSlider.update({
				from: minIdx,
				to: maxIdx
			});
			return dateSlider;
		}

		$scope.onChangeShowMapLabels = function() {

			for(let i=0; i<$scope.template.pages.length; i++) {
				let page = $scope.template.pages[i];
				let pageElement = page.pageElements.find(el => el.type === "map");
				if(!pageElement || !pageElement.echartsOptions) {
					continue;
				}

				let options = pageElement.echartsOptions;
				options.series[0].label.show = $scope.pageConfig.showMapLabels;
				if (options.series[0].select) {
					options.series[0].select.label.show = $scope.pageConfig.showMapLabels;
				}
				for(let item of options.series[0].data) {
					if(typeof item.label === "undefined") {
						item.label = {};
					}
					item.label.show = $scope.pageConfig.showMapLabels;
				}

				// also update live instance if it exists
				let mapDom = document.querySelector("#reporting-addIndicator-page-" + i +"-map")
				if(mapDom) {
					let instance = echarts.getInstanceByDom(mapDom);
					if (instance) {
						instance.setOption(options, {
							replaceMerge: ['series']
						});
					}
				}
			}
		}

		$scope.onChangeShowRankingMeanLine = function() {

			for(let i=0; i<$scope.template.pages.length; i++) {
				let page = $scope.template.pages[i];
				let pageElement = page.pageElements.find(el => el.type === "barchart");
				if(!pageElement || !pageElement.echartsOptions) {
					continue;
				}

				let options = pageElement.echartsOptions;
				if (! $scope.pageConfig.showRankingMeanLine){
					options.series[0].markLine_backup = options.series[0].markLine;
					options.series[0].markLine = {};
				}
				else{
					options.series[0].markLine = options.series[0].markLine_backup || {};
				}

				// also update live instance if it exists
				let barChartDom = document.querySelector("#reporting-addIndicator-page-" + i +"-barchart")
				if(barChartDom) {
					let instance = echarts.getInstanceByDom(barChartDom);
					if (instance) {
						instance.setOption(options, {
							replaceMerge: ['series']
						});
					}
				}
			}
		}

		

		$scope.validateConfiguration = function() {
			// indicator has to be selected (unless template is reachability)
			// at least one area has to be selected (unless template is reachability)
			// for timestamps:
				// at least one timestamp has to be selected
			// for timeseries
				// slider position must include at least two timestamps
			let isIndicatorSelected = false;
			let isAreaSelected = false;
			let isTimestampSelected = false;

			if(!$scope.template) {
				return false;
			}

			if($scope.selectedIndicator || $scope.template.name.includes("reachability")) {
				isIndicatorSelected = true;
			}
			if($scope.selectedAreas.length >= 1  || $scope.template.name.includes("reachability")) {
				isAreaSelected = true;
			}

			if( ($scope.template.name.includes("timestamp") || $scope.template.name.includes("reachability") ) && 
				$scope.selectedTimestamps.length >= 1) {
				isTimestampSelected = true;
			}

			if($scope.template.name.includes("timeseries")) {
				if(!$scope.dateSlider) {
					return false;
				}
				if( !$scope.availableFeaturesBySpatialUnit[ $scope.selectedSpatialUnit.spatialUnitName]) {
					return false;
				}
				let timeseries = $scope.getFormattedDateSliderValues(true).dates;
				if(timeseries.length >= 1) {
					isTimestampSelected = true; // reuse variable here
				}
			}

			if(isIndicatorSelected && isAreaSelected && isTimestampSelected && !$scope.loadingData) {
				return true;
			} else {
				return false;
			}

		}

		$scope.transformSeriesDataToPercentageChange = function(dataArr) {
			// we need at least two timestamps
			if(dataArr.length <= 1) {
				let error = new Error("Can not calculate percentage change from a single timestamp.")
				kommonitorDataExchangeService.displayMapApplicationError(error.message);
			}
			let result = [];
			for(let i=1; i<dataArr.length;i++) {
				let datapoint = dataArr[i];
				let prevDatapoint = dataArr[i-1];
				let value = (datapoint - prevDatapoint) / prevDatapoint;
				value *= 100;
				value =  Math.round( value * 100) / 100;
				result.push(value);
			}
			return result;
		}

		// https://stackoverflow.com/a/2631198/18450475
		function checkNestedPropExists(obj, level,  ...rest) {
			if (obj === undefined) return false
			if (rest.length == 0 && obj.hasOwnProperty(level)) return true
			return checkNestedPropExists(obj[level], ...rest)
		}

		// https://stackoverflow.com/a/2631198/18450475
		function getNestedProp(obj, ...args) {
			return args.reduce((obj, level) => obj && obj[level], obj)
		}
	}
]})