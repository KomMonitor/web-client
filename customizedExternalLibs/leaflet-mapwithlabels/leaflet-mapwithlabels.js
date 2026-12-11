/**
 * class L.MapWithLabels()
 *
 * extends L.Map
 * automatically labels layers with `label` option set
 *
 * MIT License
 * Copyright (c) 2024 Gede Mátyás
 */

/** Default label settings for layers */
L.Layer.mergeOptions({
    labelGap: 2,
    labelPos: 'auto',
    labelStyle: {},
    labelRepeatAlongLines: false,
    labelRepeatDistance: 200,
    // KomMonitor customization: lowest font size (px) tried - in 1px steps - before a colliding label
    // is omitted. A short label (e.g. a 2-3 character id) that still sits exactly on its own geometry
    // at a slightly smaller size is preferable to dropping it outright, so this is tried for every
    // label by default rather than being an opt-in behavior. This default is only a fallback for a
    // layer that doesn't set its own value - for the indicator layer, refreshIndicatorLabels() in
    // kommonitor-map.component.js overrides it per layer from env_backup.js's
    // defaultIndicatorLabelConfiguration.autoFontSizeScalingMinFontSize.
    labelMinFontSize: 8,
    // KomMonitor customization: bounding boxes up to this many pixels apart are not treated as a
    // collision at all - avoids dropping a label over a trivial near-miss with a neighboring one
    labelOverlapTolerance: 1
});

/**
 * KomMonitor customization: used by labelPlacementMode == 'smart' (see addLayer() below). Reduces a
 * MultiPolygon down to a plain turf.js Polygon feature of only its largest part (by area) - a label
 * only needs to sit well within ONE part anyway (holes/small additional parts, e.g. a municipality's
 * small exclaves, don't matter for where its single label goes), and several turf.js functions used
 * below either don't accept a MultiPolygon at all or (like polygonToLine) return an incompatible
 * FeatureCollection for one. A plain Polygon feature is returned as-is, unchanged.
 *
 * @returns {object} a turf.js/GeoJSON Polygon feature
 */
function reduceToLargestPolygonPart(geoJSON) {
    if (geoJSON.geometry.type !== 'MultiPolygon') return geoJSON;

    let parts = geoJSON.geometry.coordinates;
    let largestRings = parts[0];
    let largestArea = -1;
    parts.forEach(function (partRings) {
        let area = turf.area(turf.polygon(partRings));
        if (area > largestArea) {
            largestArea = area;
            largestRings = partRings;
        }
    });
    return turf.polygon(largestRings);
}

/**
 * KomMonitor customization: used by labelPlacementMode == 'smart' (see addLayer() below) as the
 * fallback for a polygon whose cheap centroid turns out to be a poor label position (outside the
 * polygon entirely, or awkwardly close to its own outline - e.g. a pinched/narrow spot of an
 * otherwise large concave shape). Runs the vendored polylabel() algorithm (see
 * customizedExternalLibs/polylabel/polylabel.js) to find the "pole of inaccessibility" - the point
 * deepest inside the polygon's interior, farthest from every edge - which is a far better label
 * position than turf.js's pointOnFeature (nearest existing vertex to the centroid, which frequently
 * lands right on an edge/corner instead of looking visually central).
 *
 * @param {object} singlePolygon - a plain turf.js/GeoJSON Polygon feature, e.g. from
 *   reduceToLargestPolygonPart() above
 * @returns {L.LatLng}
 */
function computeSmartPolygonLabelPosition(singlePolygon) {
    let rings = singlePolygon.geometry.coordinates;

    // precision is in the same units as the coordinates themselves (plain WGS84 degrees here, since
    // that's what layer.toGeoJSON() produces) - scaled relative to the polygon's own bounding box
    // rather than a fixed absolute value, so it works the same regardless of a spatial unit's actual
    // size (a small urban district vs. a large rural county). 1/100th of the smaller bbox dimension
    // is tight enough for a visually well-centered label while staying cheap to compute.
    let bbox = turf.bbox(singlePolygon);
    let precision = Math.min(bbox[2] - bbox[0], bbox[3] - bbox[1]) / 100;
    let pt = polylabel(rings, precision);
    return L.latLng(pt[1], pt[0]);
}

// LayerGroup has to be modified to prevent updating labels after the addition/removal of each single sublayer
L.LayerGroup.include({
	onAdd(map) {
		this.eachLayer(l => map.addLayer(l, false), map);
        map._updateLabels();
	},
	onRemove(map) {
		this.eachLayer(l => map.removeLayer(l, false), map);
        map._updateLabels();
	}
});

L.MapWithLabels = L.Map.extend({
    options: {
        labelPane: 'tooltipPane',
        // KomMonitor customization: master switch for every automatic font-size adjustment below (the
        // neighbor-shrink rounds, each label's own shrink-to-fit fallback in _placeLabelsOnce(), and the
        // harmonization pass) - kept in sync with indicatorLabelConfiguration.autoFontSizeScalingEnabled
        // by refreshIndicatorLabels() (kommonitor-map.component.js), which is how the end user toggles it
        // live via kommonitorIndicatorLabelStyle. While off, a label is shown at exactly its configured
        // font size, or not at all.
        labelAutoFontSizeScalingEnabled: true,
        // KomMonitor customization: see _updateLabels() - bounds how many extra rounds are spent
        // shrinking already-placed neighboring labels (one more px each round, down to their own
        // labelMinFontSize) to free up room for a label that still doesn't fit otherwise
        labelNeighborShrinkRounds: 5,
        // KomMonitor customization: see _harmonizeLabelFontSizes() - final cosmetic pass (after every
        // label that can be shown, is shown) that smooths out jarring font-size differences between
        // labels that ended up right next to each other on screen
        labelHarmonizeRounds: 4, // how many rounds of one-px mutual adjustment are tried at most
        labelHarmonizeProximity: 60, // px; how close two labels' bounding boxes must be to count as "neighboring"
        labelHarmonizeMinGap: 2, // px; font-size differences up to this are left alone as not worth harmonizing
        // KomMonitor customization: see addLayer() - chooses how the geographic anchor point for a
        // polygon's or polyline's label is computed:
        // - 'default': the library's own original, cheap mechanic, unconditionally - plain polygon
        //   centroid/polyline center, with no turf.js involvement at all (so a concave shape whose
        //   centroid falls outside it can get a visibly wrong label position). Kept only for
        //   comparison/rollback - see 'smart' below for why.
        // - 'turfPointOnFeature': always uses turf.js's pointOnFeature for every polygon/polyline,
        //   guaranteeing a point that actually lies on the feature. Turned out, in practice, to often
        //   look worse than 'default' even for the majority of unproblematic shapes, since
        //   pointOnFeature just snaps to the nearest existing vertex to the centroid - frequently an
        //   edge or corner - rather than looking for a visually central position. Kept only for
        //   comparison/rollback.
        // - 'smart' (the default): starts from the same cheap centroid as 'default', but explicitly
        //   quality-checks it (inside the polygon, and not awkwardly close to its own outline relative
        //   to the polygon's size) and only for the minority that fail this check, falls back to
        //   computeSmartPolygonLabelPosition() - a proper "pole of inaccessibility" search (via the
        //   vendored polylabel library) for a point that actually sits deep inside the polygon's
        //   interior. Gives every polygon - regular or concave - a well-centered label position,
        //   while keeping the fast path just as cheap as 'default' for the common case.
        // Config-file only (env_backup.js: defaultIndicatorLabelConfiguration.labelPlacementMode,
        // synced here by refreshIndicatorLabels() in kommonitor-map.component.js) - no UI control (yet).
        labelPlacementMode: 'smart'
    },

    _labelPosOrder: ['r', 'l'],

    initialize(id, options) {
        L.Map.prototype.initialize.call(this, id, options);

        this._labels = {}; // labels, stored by their respective layerId
        this._labelContainer = L.DomUtil.create('div', '', this.getPane(this.options.labelPane));
        this.on('moveend', this._updateLabels);
        this.on('zoomanim', this._zoomAnim);
    },

    addLayer(layer, updateLabels = true) {
        L.Map.prototype.addLayer.call(this, layer);
        // if it is not a layer group, look for label
        if (!layer.getLayers && layer.options.label) {
            let layerId = layer._leaflet_id; // ID of the layer the label belongs to
            let anchor = [0, 0], size = [0, 0]; // icon anchor point and size (if there is an icon)
            let geomType = layer.feature ? layer.feature.geometry.type : 'Marker';

            // for points with an icon or a circle, get symbol size and anchor point
            if (geomType == 'Point' || geomType == 'Marker') {
                anchor = layer.getIcon ? layer.getIcon().options.iconAnchor : [layer.getRadius(), layer.getRadius()];
                size = layer.getIcon ? layer.getIcon().options.iconSize : [layer.getRadius() * 2, layer.getRadius() * 2];
            }

            // geographic reference point of the label:
            // position of the marker or centroid of polygon or central opint of polyline
            let latLng;
            if (layer.getLatLng) {
                latLng = layer.getLatLng();
            }
            else if (geomType.endsWith('Polygon')) {
                // KomMonitor customization: the plain polygon centroid is cheap and, for the vast
                // majority of (convex or only mildly irregular) spatial units, already a perfectly good,
                // visually central anchor - so it's the starting point for every labelPlacementMode
                // (see the option's own comment above), each of which then decides, differently,
                // whether and how to replace it with something better. Falls back to the cheap centroid
                // outright when turf isn't available/loaded or the layer can't be converted to GeoJSON.
                let centroid = L.PolyUtil.polygonCenter(layer._defaultShape(), this.options.crs);
                latLng = centroid;
                if (typeof turf !== 'undefined') {
                    try {
                        let geoJSON = layer.toGeoJSON();
                        let mode = this.options.labelPlacementMode;
                        if (mode === 'turfPointOnFeature') {
                            let pt = turf.pointOnFeature(geoJSON);
                            let c = pt.geometry.coordinates;
                            latLng = L.latLng(c[1], c[0]);
                        }
                        else if (mode === 'smart') {
                            let singlePolygon = reduceToLargestPolygonPart(geoJSON);
                            let centroidIsOdd = !turf.booleanPointInPolygon([centroid.lng, centroid.lat], singlePolygon);
                            if (!centroidIsOdd) {
                                // still "inside" isn't necessarily good enough on its own - a pinched/
                                // narrow spot of an otherwise large concave shape can pass that check
                                // yet sit awkwardly close to the outline; the threshold below is
                                // deliberately generous (only catches genuinely bad spots) to keep this
                                // cheap check from promoting mildly-irregular, perfectly fine shapes to
                                // the costlier polylabel search below
                                let distToEdge = turf.pointToLineDistance([centroid.lng, centroid.lat], turf.polygonToLine(singlePolygon), { units: 'meters' });
                                let area = turf.area(singlePolygon);
                                centroidIsOdd = distToEdge < 0.1 * Math.sqrt(area);
                            }
                            if (centroidIsOdd && typeof polylabel !== 'undefined') {
                                latLng = computeSmartPolygonLabelPosition(singlePolygon);
                            }
                        }
                        // mode === 'default': keep the plain centroid, unconditionally - no turf fallback at all
                    }
                    catch (e) {
                        latLng = centroid;
                    }
                }
            }
            else {
                // KomMonitor customization: same labelPlacementMode == 'turfPointOnFeature' alternative
                // placement as for polygons above, applied to polylines - falls back to the library's
                // own polylineCenter when turf isn't available/loaded or the layer can't be converted.
                let center = L.LineUtil.polylineCenter(layer._defaultShape(), this.options.crs);
                latLng = center;
                if (this.options.labelPlacementMode === 'turfPointOnFeature' && typeof turf !== 'undefined') {
                    try {
                        let pt = turf.pointOnFeature(layer.toGeoJSON());
                        let c = pt.geometry.coordinates;
                        latLng = L.latLng(c[1], c[0]);
                    }
                    catch (e) {
                        latLng = center;
                    }
                }
            }

            let pri = layer.options.labelPriority ? typeof layer.options.labelPriority == "function" ? layer.options.labelPriority(layer) : layer.options.labelPriority : 0;
            // labels are stored by their layer ID
            this._labels[layerId] = {
                label: layer.options.label,
                anchor: anchor,
                size: size,
                latLng: latLng,
                layer: layer,
                geomType: geomType,
                priority: pri
            }
            if (updateLabels)
                this._updateLabels();
        }
    },

    removeLayer(layer, updateLabels = true) {
        let layerId = layer._leaflet_id;
        L.Map.prototype.removeLayer.call(this, layer);
        // if a layer is removed, also remove its label
        if (this._labels[layerId]) {
            delete this._labels[layerId];
            if (updateLabels)
                this._updateLabels(); // update labels is necessary.
        }
    },

    _zoomAnim(e) {
        /** recalculating label positions during zoom animation steps */
        for (let l in this._labels) {
            let lab = this._labels[l];
            let ls = lab.span;
            if (ls) {
                let pos = this._latLngToNewLayerPoint(lab.latLng, e.zoom, e.center);
                this._addOffset(pos, lab.pos, lab.layer.options.labelGap, lab);
                ls.style.top = `${pos.y}px`;
                ls.style.left = `${pos.x}px`;
            }
        }
    },

    _addOffset(pos, labelPos, gap, label) {
        /** calculates the label position relative to the anchor point */
        switch (labelPos) {
            case 'r':
                pos.x += label.size[0] - label.anchor[0] + gap;
                pos.y += label.size[1]/2 - label.anchor[1] - label.lh/2;
                break;
            case 'l':
                pos.x -= label.anchor[0] + gap + label.lw;
                pos.y += label.size[1]/2 - label.anchor[1] - label.lh/2;
                break;
            case 'cc':
                pos.x -= label.anchor[0] + label.lw/2;
                pos.y -= label.anchor[1] + label.lh/2;
                break;
        }
    },

    _geomPixelSize(layer) {
        /** KomMonitor customization: approximate current on-screen size (px) of a layer's geometry -
         *  used to prioritize smaller/more tightly packed features when placing labels, so they claim
         *  the scarce free space around them before their larger neighbors do (see _updateLabels()) */
        if (!layer.getBounds)
            return null;
        let b = layer.getBounds();
        let sw = this.latLngToLayerPoint(b.getSouthWest());
        let ne = this.latLngToLayerPoint(b.getNorthEast());
        return { w: Math.abs(ne.x - sw.x), h: Math.abs(sw.y - ne.y) };
    },

    _intersects(bb1, bb2, tolerance = 0) {
        /** checks if two bounding boxes intersect; `tolerance` (px, KomMonitor customization) shrinks
         *  both boxes first, so near-misses up to that many pixels apart are not treated as a collision */
        let b1 = L.bounds([[bb1.x1 + tolerance, bb1.y1 + tolerance], [bb1.x2 - tolerance, bb1.y2 - tolerance]]),
            b2 = L.bounds([[bb2.x1 + tolerance, bb2.y1 + tolerance], [bb2.x2 - tolerance, bb2.y2 - tolerance]]);
        return b1.intersects(b2);
    },

    _updateLabels() {
        /** updates labels on map */

        // order labels by priority, then by on-screen geometry size ascending - smaller/more tightly
        // packed features claim the scarce free space around them before their larger neighbors do,
        // instead of losing out purely because of insertion order
        this._labelPriOrder = [];
        for (let l in this._labels) {
            let lab = this._labels[l]
            let size = this._geomPixelSize(lab.layer);
            let area = size ? size.w * size.h : Infinity;
            this._labelPriOrder.push({ id: l, p: lab.priority, area: area });
        }
        this._labelPriOrder.sort((a, b) => (b.p - a.p) || (a.area - b.area));

        // calculate pixelcoordinates of the current map view extent
        let maptr = this._panes.mapPane.style.transform.substring(12).split(', ');
        let mapx1 = -parseFloat(maptr[0]), mapy1=-parseFloat(maptr[1]);
        let mapx2 = mapx1 + this._container.clientWidth,
            mapy2 = mapy1 + this._container.clientHeight;

        // KomMonitor customization: a label that still doesn't fit even at its own labelMinFontSize
        // is retried for a few rounds - each round additionally shrinks (one more px, down to its own
        // labelMinFontSize) whichever already-placed neighboring labels were actually found blocking
        // it in the previous round, so a dense cluster can still gain a label that would otherwise
        // have been omitted entirely, at the cost of its neighbors reading a little smaller. Bounded
        // to a handful of rounds (labelNeighborShrinkRounds) and stops early once a round makes no
        // further progress, so this never turns into an unbounded search.
        let capFontSize = {}; // label id -> font-size ceiling to start that label's placement attempt at
        let result;
        if (this.options.labelAutoFontSizeScalingEnabled) {
            for (let round = 0; round < this.options.labelNeighborShrinkRounds; round++) {
                result = this._placeLabelsOnce(mapx1, mapy1, mapx2, mapy2, capFontSize);
                if (result.failures.length === 0)
                    break; // everything that can be shown, is shown - no need for a further round
                let progressed = false;
                for (let f of result.failures) {
                    for (let blockerId of f.blockers) {
                        let actualSize = result.fontSizeById[blockerId];
                        let minFont = this._labels[blockerId].layer.options.labelMinFontSize || 1;
                        if (actualSize > minFont) {
                            let newCap = actualSize - 1;
                            if (capFontSize[blockerId] === undefined || newCap < capFontSize[blockerId]) {
                                capFontSize[blockerId] = newCap;
                                progressed = true;
                            }
                        }
                    }
                }
                if (!progressed)
                    break; // every blocking neighbor is already at its own labelMinFontSize - further rounds would repeat the same result
            }

            // KomMonitor customization: now that every label that CAN be shown IS shown, a final cosmetic
            // pass smooths out jarring font-size gaps between labels that ended up right next to each other
            // on screen (see _harmonizeLabelFontSizes())
            this._harmonizeLabelFontSizes(mapx1, mapy1, mapx2, mapy2, result);
        } else {
            // automatic font-size scaling disabled (labelAutoFontSizeScalingEnabled) - a single placement
            // attempt per label, each at exactly its configured font size (no neighbor-shrink rounds, no
            // harmonization); _placeLabelsOnce() itself also skips its own per-label shrink-to-fit fallback
            // in this case, so a label that doesn't fit at that size is omitted rather than shrunk
            result = this._placeLabelsOnce(mapx1, mapy1, mapx2, mapy2, capFontSize);
        }

        // KomMonitor customization: lets UI code (e.g. the "X/Y Labels werden dargestellt" banner in
        // kommonitorIndicatorLabelStyle) show how many of the currently eligible labels actually ended
        // up visible, without having to poll the DOM or _labels itself
        this.fire('labelstats', { shown: result.shown, total: this._labelPriOrder.length });
    },

    _placeLabelsOnce(mapx1, mapy1, mapx2, mapy2, capFontSize) {
        /** KomMonitor customization: places every label exactly once, in priority/size order
         *  (this._labelPriOrder), given a per-label font-size starting ceiling (`capFontSize`, set by
         *  _updateLabels()'s neighbor-shrink rounds - undefined means "start at full size" as before).
         *  Returns how many labels ended up shown, which ones still failed to fit - each together with
         *  the ids of the already-placed neighbors that were found blocking it - the font size every
         *  successfully placed label actually rendered at (so _updateLabels() can decide which neighbors
         *  to shrink further in the next round), and each one's original/natural (unshrunk) font size (so
         *  _harmonizeLabelFontSizes() knows how far a shrunk label may still grow back). */
        this._labelContainer.innerHTML = ''; // remove all labels
        this._bbs = []; // bounding boxes of everything placed so far, tagged with their owning label's id (if any)
        let bb;
        let n = 0;
        let failures = [];
        let fontSizeById = {};
        // KomMonitor customization: the font size each shown label would use at full/natural size (i.e.
        // before any shrinking below), so a later harmonization pass knows how far a shrunk label may
        // still grow back - see _harmonizeLabelFontSizes()
        let originalFontSizeById = {};

        for (let i = 0; i < this._labelPriOrder.length; i++) {
            let ownId = this._labelPriOrder[i].id;
            let lab = this._labels[ownId]; // the label to place
            let lt = typeof lab.label == 'function' ? lab.label(lab.layer) : lab.label; // label text
            let pos = this.latLngToLayerPoint(lab.latLng); // label reference point pixel position
            let positions = [];
            if (lab.layer.options.labelRepeatAlongLines && lab.geomType.endsWith('LineString')) {
                // labels repeated along line
                positions = this._positionsOnLinestring(lab.layer, lab.layer.options.labelRepeatDistance);
            }
            else
                positions.push(pos);
            for(let j = 0; j < positions.length; j++) {
                pos = positions[j];
                if (pos.x < mapx1 || pos.x > mapx2 || pos.y < mapy1 || pos.y > mapy2)
                    continue; // if the reference point is out of the viewport, do nothing
                // KomMonitor customization: the un-offset anchor position, used as the base point for
                // every candidate position tried below
                let anchorPos = {...pos};
                let markerbb = {
                    x1: pos.x - lab.anchor[0],
                    y1: pos.y - lab.anchor[1],
                    x2: pos.x - lab.anchor[0] + lab.size[0],
                    y2: pos.y - lab.anchor[1] + lab.size[1]
                }; // bounding box of a marker icon
                let fits = true;
                // check icon placing conflict for point features with markers
                if (lab.size[0] > 0 && lab.size[1] > 0)
                    this._bbs.some(b => {
                        if (this._intersects(b, markerbb)) {
                            fits = false;
                            return true;
                        }
                    });

                // create <span> element for label
                let ls = L.DomUtil.create('span', 'leaflet-label', this._labelContainer);
                // set custom label style
                let st = (typeof lab.layer.options.labelStyle == 'function') ? lab.layer.options.labelStyle(lab.layer) : lab.layer.options.labelStyle;
                for (let r in st)
                    ls.style[r] = st[r];
                // KomMonitor customization: optional per-layer "lang" attribute (e.g. for correct CSS
                // hyphenation dictionaries), independent of the surrounding document's own language
                if (lab.layer.options.labelLang)
                    ls.lang = lab.layer.options.labelLang;
                lab.span = ls;
                // set label text
                ls.innerHTML = lt;

                let finalFontSize = null;
                let originalFontSize = null;
                if (fits) {
                    // possible label positions
                    let po = lab.layer.options.labelPos == 'auto' ? this._labelPosOrder : [ lab.layer.options.labelPos ];
                    lab.lw = ls.clientWidth;
                    lab.lh = ls.clientHeight;
                    let tol = lab.layer.options.labelOverlapTolerance || 0;

                    // tries each candidate in `po`, at the label's current (lab.lw/lab.lh) size; records
                    // the winning position/bounding box in the enclosing pos/bb on success
                    const tryPositions = (po) => {
                        for (let posi in po) {
                            let lp = po[posi];
                            let p = {...anchorPos};
                            this._addOffset(p, lp, lab.layer.options.labelGap, lab);
                            let cbb = { x1: p.x, y1: p.y, x2: p.x + lab.lw, y2: p.y + lab.lh };
                            if (cbb.x1 > mapx2 || cbb.x2 < mapx1 || cbb.y1 > mapy2 || cbb.y2 < mapy1)
                                continue; // candidate (fully) outside the viewport
                            if (!this._bbs.some(b => this._intersects(b, cbb, tol))) {
                                lab.pos = lp;
                                bb = cbb;
                                pos = p;
                                return true;
                            }
                        }
                        return false;
                    };
                    // KomMonitor customization: which already-placed neighbors blocked every candidate
                    // position tried above - only called once this label still doesn't fit at all, so
                    // _updateLabels() knows whom to shrink further in the next round
                    const findBlockers = (po) => {
                        let blockers = new Set();
                        for (let posi in po) {
                            let lp = po[posi];
                            let p = {...anchorPos};
                            this._addOffset(p, lp, lab.layer.options.labelGap, lab);
                            let cbb = { x1: p.x, y1: p.y, x2: p.x + lab.lw, y2: p.y + lab.lh };
                            if (cbb.x1 > mapx2 || cbb.x2 < mapx1 || cbb.y1 > mapy2 || cbb.y2 < mapy1)
                                continue;
                            this._bbs.forEach(b => {
                                if (b.ownerId != null && this._intersects(b, cbb, tol))
                                    blockers.add(b.ownerId);
                            });
                        }
                        return blockers;
                    };

                    // KomMonitor customization: a label recruited (in a previous round) as a blocker of
                    // some other, still-missing label starts this attempt already shrunk to `cap`
                    // instead of at full size, freeing up a little extra room from the very first try
                    originalFontSize = parseFloat(getComputedStyle(ls).fontSize);
                    let startFontSize = originalFontSize;
                    let cap = capFontSize[ownId];
                    if (cap !== undefined && cap < startFontSize) {
                        startFontSize = cap;
                        ls.style.fontSize = startFontSize + 'px';
                        lab.lw = ls.clientWidth;
                        lab.lh = ls.clientHeight;
                    }

                    fits = tryPositions(po);
                    if (fits)
                        finalFontSize = startFontSize;

                    // KomMonitor customization (B): for short labels, try shrinking the font size in 1px
                    // steps down to labelMinFontSize before omitting the label outright - it stays
                    // exactly on its own geometry, just a little smaller, which is how dense clusters of
                    // small adjacent spatial units end up with as many labels shown as possible without
                    // ever displacing one away from its own feature.
                    if (!fits && this.options.labelAutoFontSizeScalingEnabled && lab.layer.options.labelMinFontSize) {
                        for (let fs = startFontSize - 1; fs >= lab.layer.options.labelMinFontSize && !fits; fs--) {
                            ls.style.fontSize = fs + 'px';
                            lab.lw = ls.clientWidth;
                            lab.lh = ls.clientHeight;
                            fits = tryPositions(po);
                            if (fits)
                                finalFontSize = fs;
                        }
                    }
                    if (!fits) {
                        // still doesn't fit even at its own smallest size - record which already-placed
                        // neighbors are blocking it (see _updateLabels()), then restore full size/
                        // dimensions before this label is dropped below
                        failures.push({ id: ownId, blockers: [...findBlockers(po)] });
                        ls.style.fontSize = originalFontSize + 'px';
                        lab.lw = ls.clientWidth;
                        lab.lh = ls.clientHeight;
                    }
                }
                if (fits) {
                    // place label if fits
                    n++;
                    fontSizeById[ownId] = finalFontSize;
                    originalFontSizeById[ownId] = originalFontSize;
                    this._bbs.push({ ...bb, ownerId: ownId });
                    this._bbs.push({ ...markerbb, ownerId: null });
                    lab.span.style.top = `${pos.y}px`;
                    lab.span.style.left = `${pos.x}px`;
                    // check whether the respective marker also has to be (re-)displayed
                    if (lab.layer.options.markerWithLabelOnly) {
                        let o = lab.layer._icon || lab.layer._path;
                        o.style.display = '';
                        if (lab.layer._shadow)
                            lab.layer._shadow.style.display = '';
                    }
                }
                else {
                    // remove label <span> if does not fit
                    this._labelContainer.removeChild(lab.span);
                    // check whether the respective marker also has to be hidden
                    if (lab.layer.options.markerWithLabelOnly) {
                        let o = lab.layer._icon || lab.layer._path;
                        o.style.display = 'none';
                        if (lab.layer._shadow)
                            lab.layer._shadow.style.display = 'none';
                    }
                }
                lab.span.style.top = `${pos.y}px`;
                lab.span.style.left = `${pos.x}px`;
            }
        }
        return { shown: n, failures: failures, fontSizeById: fontSizeById, originalFontSizeById: originalFontSizeById };
    },

    _labelBoundsAtSize(lab, fontSize) {
        /** KomMonitor customization: resizes `lab`'s <span> to `fontSize`, recomputes the position its
         *  label-position formula (_addOffset) would put it at for the resulting width/height, and
         *  returns the resulting bounding box - WITHOUT leaving any lasting change (font size and
         *  lab.lw/lab.lh are restored before returning), so a caller can inspect a candidate size/position
         *  before deciding whether to commit to it (see _applyLabelBounds). Used by
         *  _harmonizeLabelFontSizes(). */
        let savedFontSize = lab.span.style.fontSize;
        let savedLw = lab.lw, savedLh = lab.lh;
        lab.span.style.fontSize = fontSize + 'px';
        let lw = lab.span.clientWidth, lh = lab.span.clientHeight;
        lab.lw = lw; lab.lh = lh; // _addOffset() below reads lab.lw/lab.lh
        let p = this.latLngToLayerPoint(lab.latLng);
        this._addOffset(p, lab.pos, lab.layer.options.labelGap, lab);
        lab.span.style.fontSize = savedFontSize; // not committed until _applyLabelBounds()
        lab.lw = savedLw; lab.lh = savedLh;
        return { x1: p.x, y1: p.y, x2: p.x + lw, y2: p.y + lh, lw, lh, pos: p };
    },

    _applyLabelBounds(lab, fontSize, bounds) {
        /** KomMonitor customization: commits a bounding box previously computed by _labelBoundsAtSize()
         *  - updates the label's actual on-screen font size/position and its lw/lh bookkeeping. Does NOT
         *  touch this._bbs - the caller is responsible for keeping that in sync. */
        lab.span.style.fontSize = fontSize + 'px';
        lab.lw = bounds.lw;
        lab.lh = bounds.lh;
        lab.span.style.top = `${bounds.pos.y}px`;
        lab.span.style.left = `${bounds.pos.x}px`;
    },

    _harmonizeLabelFontSizes(mapx1, mapy1, mapx2, mapy2, result) {
        /** KomMonitor customization: a final cosmetic pass, run once every label that can be shown IS
         *  shown (see _updateLabels()). A label shrunk hard to fit into a dense cluster can end up right
         *  next to an untouched, full-size neighbor - visually jarring even though neither label is
         *  individually "wrong". This smooths such pairs out: each round, every pair of neighboring
         *  (on-screen-close) shown labels whose font-size gap exceeds labelHarmonizeMinGap is nudged one
         *  px closer together - the larger one shrinks (always safe, strictly reduces its bounding box),
         *  the smaller one grows back a little (kept only if it still doesn't collide with anything).
         *  Neither is ever shrunk below its own labelMinFontSize nor grown past its own natural/original
         *  size. Bounded to a handful of rounds (labelHarmonizeRounds) and stops early once a round makes
         *  no further change, since this is a cosmetic optimization, not something that needs to run to
         *  full convergence. */
        let proximity = this.options.labelHarmonizeProximity;
        let minGap = this.options.labelHarmonizeMinGap;
        let shownIds = Object.keys(result.fontSizeById);

        for (let round = 0; round < this.options.labelHarmonizeRounds; round++) {
            let changed = false;
            let processedPairs = new Set();

            for (let idA of shownIds) {
                let bbA = this._bbs.find(b => b.ownerId === idA);
                if (!bbA)
                    continue;
                // "neighboring" = label bounding boxes within `proximity` px of each other; _intersects()
                // shrinks both boxes by its tolerance before testing, so a *negative* tolerance expands
                // them instead, turning the same helper into a proximity (not just overlap) test
                let neighborIds = this._bbs
                    .filter(b => b.ownerId != null && b.ownerId !== idA && this._intersects(bbA, b, -proximity))
                    .map(b => b.ownerId);

                for (let idB of neighborIds) {
                    let pairKey = idA < idB ? idA + '|' + idB : idB + '|' + idA;
                    if (processedPairs.has(pairKey))
                        continue;
                    processedPairs.add(pairKey);

                    let fA = result.fontSizeById[idA], fB = result.fontSizeById[idB];
                    if (Math.abs(fA - fB) <= minGap)
                        continue;

                    let smallerId = fA < fB ? idA : idB, largerId = fA < fB ? idB : idA;
                    let smallerSize = Math.min(fA, fB), largerSize = Math.max(fA, fB);
                    let smallerLab = this._labels[smallerId], largerLab = this._labels[largerId];
                    let smallerMax = result.originalFontSizeById[smallerId];
                    let largerMin = largerLab.layer.options.labelMinFontSize || 1;

                    let newSmallerSize = Math.min(smallerSize + 1, smallerMax);
                    let newLargerSize = Math.max(largerSize - 1, largerMin);
                    if (newSmallerSize === smallerSize && newLargerSize === largerSize)
                        continue; // both already at their respective bounds - nothing more to do for this pair

                    if (newLargerSize !== largerSize) {
                        // shrinking strictly reduces the bounding box, so this is always safe to apply outright
                        let bounds = this._labelBoundsAtSize(largerLab, newLargerSize);
                        this._applyLabelBounds(largerLab, newLargerSize, bounds);
                        let bbIndex = this._bbs.findIndex(b => b.ownerId === largerId);
                        this._bbs[bbIndex] = { x1: bounds.x1, y1: bounds.y1, x2: bounds.x2, y2: bounds.y2, ownerId: largerId };
                        result.fontSizeById[largerId] = newLargerSize;
                        changed = true;
                    }
                    if (newSmallerSize !== smallerSize) {
                        // growing can newly collide with something - only keep it if it still fits
                        let bounds = this._labelBoundsAtSize(smallerLab, newSmallerSize);
                        let tol = smallerLab.layer.options.labelOverlapTolerance || 0;
                        let outOfView = bounds.x1 > mapx2 || bounds.x2 < mapx1 || bounds.y1 > mapy2 || bounds.y2 < mapy1;
                        // a marker-icon bbox (ownerId: null) is zero-area for layers without an actual
                        // icon (e.g. polygons) - every shown label registers one at its own anchor point,
                        // indistinguishable by id from any other label's, so it must be skipped here or a
                        // label's own anchor point would always "block" it from ever growing
                        let collides = !outOfView && this._bbs.some(b => b.ownerId !== smallerId && (b.x2 > b.x1 || b.y2 > b.y1) && this._intersects(b, bounds, tol));
                        if (!outOfView && !collides) {
                            this._applyLabelBounds(smallerLab, newSmallerSize, bounds);
                            let bbIndex = this._bbs.findIndex(b => b.ownerId === smallerId);
                            this._bbs[bbIndex] = { x1: bounds.x1, y1: bounds.y1, x2: bounds.x2, y2: bounds.y2, ownerId: smallerId };
                            result.fontSizeById[smallerId] = newSmallerSize;
                            changed = true;
                        }
                        // else: leave it at its current (smaller) size - nothing was committed above
                    }
                }
            }
            if (!changed)
                break; // every pair is either harmonized or stuck at its bounds - further rounds would repeat the same result
        }
    },

    _positionsOnLinestring(ls, dist) {
        /** returns a list of [x, y] label positions along a linestring (L.Polyline) in `dist` pixel distances */
        // cartesian distance of two points
        let pdist = (p1, p2) => Math.sqrt((p2.x - p1.x)*(p2.x - p1.x) + (p2.y - p1.y)*(p2.y - p1.y));
        // point between p1 and p2, in d distance from p1
        let inbetween = (p1, p2, d) => {
            s = pdist(p1, p2);
            if (s==0)
                return { x: p1.x, y: p1.y }
            return { x: p1.x + (p2.x-p1.x)*d/s, y: p1.y + (p2.y-p1.y)*d/s }
        }
        // calculate bounds and return one single point if bounds are small
        let b = ls.getBounds()
        let b1 = this.latLngToLayerPoint(b.getSouthWest());
        let b2 = this.latLngToLayerPoint(b.getNorthEast());
        if (pdist(b1, b2) <= dist) // if the size of the line is small, simply place a label to its centre
            return [this.latLngToLayerPoint(L.LineUtil.polylineCenter(ls._defaultShape(), this.options.crs))];
        // otherwise repeat it along the line
        let coords = ls._latlngs.map(latlng => this.latLngToLayerPoint(latlng))
        // trims coords at d distance from its start and returns that point
        function trimAt(d) {
            let sumDist = 0;
            while (coords.length>1 && sumDist + pdist(coords[0], coords[1]) < d) {
                sumDist += pdist(coords[0], coords[1]);
                coords.shift();
            }
            if (coords.length<2)
                return null;
            let pt = inbetween(coords[0], coords[1], d - sumDist);
            coords[0] = pt;
            return { x: pt.x, y: pt.y }
        }
        let pts = [];
        // first find a point in dist/2 distance
        let pt = trimAt(dist/2);
        while (pt) {
            pts.push(pt);
            pt = trimAt(dist);
        }
        return pts;
    }
});

/** factory function */
L.mapWithLabels = function(id, options) {
    return new L.MapWithLabels(id, options);
};
