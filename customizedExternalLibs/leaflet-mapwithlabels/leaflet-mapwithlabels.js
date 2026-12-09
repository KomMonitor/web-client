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
    // KomMonitor customization: when a label would otherwise be dropped entirely due to a collision,
    // search a spiral of positions around its anchor instead and place it at the first fully
    // collision-free spot, connected back to its anchor with a leader line - see
    // _spiralCandidates()/_updateLabels(). Off by default so existing usages keep their original
    // "drop on collision" behavior.
    labelAvoidOverlap: false,
    // lowest font size (px) tried - in 1px steps - before a colliding label is displaced at all; only
    // relevant while labelAvoidOverlap is true. A short label (e.g. a 2-3 character id) that still
    // sits exactly on its own geometry at a slightly smaller size reads better than a full-size label
    // moved away with a leader line.
    labelMinFontSize: 8,
    // bounding boxes up to this many pixels apart are not treated as a collision at all, in any of the
    // checks below - avoids triggering displacement/leader lines over trivial near-misses
    labelOverlapTolerance: 0,
    // a spiral candidate is only accepted if it has at most this many remaining overlaps (0 = only
    // fully collision-free spots are accepted); anything worse is left out instead, per the idea that
    // an omitted label beats one shown in a visually ambiguous spot
    labelMaxAcceptableOverlaps: 0
});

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
        labelPane: 'tooltipPane'
    },

    _labelPosOrder: ['r', 'l'],
    
    initialize(id, options) {
        L.Map.prototype.initialize.call(this, id, options);
        
        this._labels = {}; // labels, stored by their respective layerId
        // leader lines (labelAvoidOverlap) are rendered as plain SVG <line>s in their own overlay,
        // appended before _labelContainer so label text always paints on top of them; the <svg> itself
        // is kept at 1x1px with overflow:visible so it never affects layout/hit-testing of its own
        this._leaderLineSvg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        this._leaderLineSvg.setAttribute('class', 'leaflet-label-leaderline-container');
        this.getPane(this.options.labelPane).appendChild(this._leaderLineSvg);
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
            // KomMonitor customization (C): cached GeoJSON of this feature, reused by _updateLabels() to
            // test (via turf point-in-polygon) whether a candidate displaced position still lies inside
            // the feature's own geometry, before resorting to the external pixel spiral. Declared here
            // (function scope), not inside the Polygon branch below, so it actually survives to the
            // this._labels[layerId] assignment further down.
            let geoJSON = null;
            if (layer.getLatLng) {
                latLng = layer.getLatLng();
            }
            else if (geomType.endsWith('Polygon')) {
                // KomMonitor customization: the plain polygon centroid is cheap and, for the vast
                // majority of (convex or only mildly irregular) spatial units, already a perfectly good,
                // visually central anchor - so it's used whenever it actually lies inside the polygon.
                // Only concave/irregular shapes where it doesn't are a turf.js point guaranteed to lie
                // inside the polygon preferred instead, so a leader line's start point still looks
                // correct. Falls back to the cheap centroid outright when turf isn't available/loaded or
                // the layer can't be converted to GeoJSON.
                let centroid = L.PolyUtil.polygonCenter(layer._defaultShape(), this.options.crs);
                latLng = centroid;
                if (layer.options.labelAvoidOverlap && typeof turf !== 'undefined') {
                    try {
                        geoJSON = layer.toGeoJSON();
                        if (!turf.booleanPointInPolygon([centroid.lng, centroid.lat], geoJSON)) {
                            let pt = turf.pointOnFeature(geoJSON);
                            let c = pt.geometry.coordinates;
                            latLng = L.latLng(c[1], c[0]);
                        }
                    }
                    catch (e) {
                        latLng = centroid;
                    }
                }
            }
            else {
                latLng = L.LineUtil.polylineCenter(layer._defaultShape(), this.options.crs);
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
                priority: pri,
                geoJSON: geoJSON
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
                let anchorPos = this._latLngToNewLayerPoint(lab.latLng, e.zoom, e.center);
                let pos = {...anchorPos};
                this._addOffset(pos, lab.pos, lab.layer.options.labelGap, lab);
                ls.style.top = `${pos.y}px`;
                ls.style.left = `${pos.x}px`;
                // keep a displaced label's leader line attached to both its (possibly moving) anchor
                // and its (possibly moving) label box while the zoom animation is in progress
                if (lab.leaderLine) {
                    let bb = { x1: pos.x, y1: pos.y, x2: pos.x + lab.lw, y2: pos.y + lab.lh };
                    let toX = Math.max(bb.x1, Math.min(anchorPos.x, bb.x2));
                    let toY = Math.max(bb.y1, Math.min(anchorPos.y, bb.y2));
                    lab.leaderLine.setAttribute('x1', anchorPos.x);
                    lab.leaderLine.setAttribute('y1', anchorPos.y);
                    lab.leaderLine.setAttribute('x2', toX);
                    lab.leaderLine.setAttribute('y2', toY);
                }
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
            case 'spiral':
                // KomMonitor customization: label was placed via _spiralCandidates() (labelAvoidOverlap);
                // offsetX/offsetY (anchor -> label top-left corner) were recorded at placement time
                pos.x += label.offsetX;
                pos.y += label.offsetY;
                break;
        }
    },

    _spiralCandidates(lw, lh, gap, maxRadius) {
        /** KomMonitor customization: candidate label positions (as {dx, dy} top-left offsets from the
         *  anchor point) on concentric rings around the anchor, closest ring first - analogous to how
         *  overlapping markers are commonly "spiderfied" apart. Used by _updateLabels() as a fallback
         *  once the regular labelPos candidates all collide, so a label is displaced only as far as
         *  necessary to find free space instead of being dropped. The search is capped at `maxRadius`
         *  (tied to the feature's own on-screen size - see _geomPixelSize()) so a label is never pushed
         *  into territory that clearly belongs to a different, far-away feature. */
        let candidates = [];
        let ringStep = Math.max(lw, lh, 16);
        let anglesPerRing = 12;
        for (let radius = gap + ringStep; radius <= maxRadius; radius += ringStep) {
            for (let a = 0; a < anglesPerRing; a++) {
                let angle = (2 * Math.PI * a) / anglesPerRing;
                candidates.push({
                    dx: Math.cos(angle) * radius - lw / 2,
                    dy: Math.sin(angle) * radius - lh / 2
                });
            }
        }
        return candidates;
    },

    _geomPixelSize(layer) {
        /** KomMonitor customization: approximate current on-screen size (px) of a layer's geometry -
         *  used to scale the spiral search radius to the feature's own size and to prioritize smaller/
         *  more tightly packed features when placing labels (see _updateLabels()) */
        if (!layer.getBounds)
            return null;
        let b = layer.getBounds();
        let sw = this.latLngToLayerPoint(b.getSouthWest());
        let ne = this.latLngToLayerPoint(b.getNorthEast());
        return { w: Math.abs(ne.x - sw.x), h: Math.abs(sw.y - ne.y) };
    },

    _createLeaderLine() {
        /** KomMonitor customization: a single SVG <line> element for one spiral-displaced label */
        let line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('class', 'leaflet-label-leaderline');
        this._leaderLineSvg.appendChild(line);
        return line;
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
        this._labelContainer.innerHTML = ''; // remove all labels
        this._leaderLineSvg.innerHTML = ''; // remove all leader lines

        this._bbs=[]; // array of bounding boxes.
        let bb;

        // order labels by priority, then (while labelAvoidOverlap is on) by on-screen geometry size
        // ascending - smaller/more tightly packed features claim the scarce free space around them
        // before their larger neighbors do, instead of losing out purely because of insertion order
        this._labelPriOrder = [];
        for (let l in this._labels) {
            let lab = this._labels[l]
            let area = Infinity;
            if (lab.layer.options.labelAvoidOverlap) {
                let size = this._geomPixelSize(lab.layer);
                if (size)
                    area = size.w * size.h;
            }
            this._labelPriOrder.push({ id: l, p: lab.priority, area: area });
        }
        this._labelPriOrder.sort((a, b) => (b.p - a.p) || (a.area - b.area));

        // KomMonitor customization (A): pixel anchor position of every label, computed once up front
        // (stable for the whole update pass) - used by the external spiral fallback below to reject
        // candidate positions that would end up visually closer to a different feature's anchor than
        // to the label's own, which is the main cause of "which label belongs to which polygon?" doubt
        let allAnchors = [];
        for (let l in this._labels) {
            allAnchors.push({ id: l, pos: this.latLngToLayerPoint(this._labels[l].latLng) });
        }

        // calculate pixelcoordinates of the current map view extent
        let maptr = this._panes.mapPane.style.transform.substring(12).split(', ');
        let mapx1 = -parseFloat(maptr[0]), mapy1=-parseFloat(maptr[1]);
        let mapx2 = mapx1 + this._container.clientWidth,
            mapy2 = mapy1 + this._container.clientHeight;
            
        // placing labels in priority order
        let n = 0;
        for(let i = 0; i < this._labelPriOrder.length; i++) {
            let lab = this._labels[this._labelPriOrder[i].id]; // the label to place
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
                // KomMonitor customization: the un-offset anchor position, kept around (beyond the
                // scope of the "fits" block below) for the spiral fallback and its leader line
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

                if (fits) {
                    // possible label positions
                    let po = lab.layer.options.labelPos == 'auto' ? this._labelPosOrder : [ lab.layer.options.labelPos ];
                    lab.lw = ls.clientWidth;
                    lab.lh = ls.clientHeight;
                    let tol = lab.layer.options.labelOverlapTolerance || 0;
                    lab.insideGeometry = false;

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

                    fits = tryPositions(po);

                    // KomMonitor customization (B): for short labels, try shrinking the font size in
                    // 1px steps down to labelMinFontSize before displacing the label at all - a smaller
                    // label that stays exactly on its own geometry beats a full-size one moved away with
                    // a leader line
                    if (!fits && lab.layer.options.labelAvoidOverlap && lab.layer.options.labelMinFontSize) {
                        let originalFontSize = parseFloat(getComputedStyle(ls).fontSize);
                        for (let fs = originalFontSize - 1; fs >= lab.layer.options.labelMinFontSize && !fits; fs--) {
                            ls.style.fontSize = fs + 'px';
                            lab.lw = ls.clientWidth;
                            lab.lh = ls.clientHeight;
                            fits = tryPositions(po);
                        }
                        if (!fits) {
                            // shrinking didn't help - restore full size/dimensions for the spiral fallback below
                            ls.style.fontSize = originalFontSize + 'px';
                            lab.lw = ls.clientWidth;
                            lab.lh = ls.clientHeight;
                        }
                    }

                    // KomMonitor customization (C): before leaving the polygon entirely via the
                    // (pixel-space) spiral below, try a few small offsets that are confirmed - via
                    // turf's point-in-polygon test - to still lie inside the feature's own geometry.
                    // No leader line is needed for these: the label still visibly sits on its own shape.
                    if (!fits && lab.layer.options.labelAvoidOverlap && lab.geoJSON && lab.geomType.endsWith('Polygon') && typeof turf !== 'undefined') {
                        let smallRadius = Math.max(lab.lw, lab.lh, 16) * 2;
                        let candidates = this._spiralCandidates(lab.lw, lab.lh, lab.layer.options.labelGap, smallRadius);
                        for (let c of candidates) {
                            let cbb = { x1: anchorPos.x + c.dx, y1: anchorPos.y + c.dy, x2: anchorPos.x + c.dx + lab.lw, y2: anchorPos.y + c.dy + lab.lh };
                            if (cbb.x1 > mapx2 || cbb.x2 < mapx1 || cbb.y1 > mapy2 || cbb.y2 < mapy1)
                                continue; // candidate (fully) outside the viewport
                            let cLatLng = this.layerPointToLatLng([(cbb.x1 + cbb.x2) / 2, (cbb.y1 + cbb.y2) / 2]);
                            let inside = false;
                            try {
                                inside = turf.booleanPointInPolygon([cLatLng.lng, cLatLng.lat], lab.geoJSON);
                            }
                            catch (e) {
                                inside = false;
                            }
                            if (!inside || this._bbs.some(b => this._intersects(b, cbb, tol)))
                                continue;
                            bb = cbb;
                            pos = { x: bb.x1, y: bb.y1 };
                            lab.offsetX = bb.x1 - anchorPos.x;
                            lab.offsetY = bb.y1 - anchorPos.y;
                            lab.pos = 'spiral';
                            lab.insideGeometry = true;
                            fits = true;
                            break;
                        }
                    }

                    // KomMonitor customization (F): instead of dropping this label (the behavior below
                    // for !fits), search a spiral of positions around its anchor and take the first
                    // collision-free one, capped to a radius relative to the feature's own on-screen
                    // size so a label is never pushed into clearly "someone else's" territory; a spot
                    // that still overlaps more than labelMaxAcceptableOverlaps is rejected outright - an
                    // omitted label beats one shown in a visually ambiguous spot. _addOffset's 'spiral'
                    // case + the leader line keep it attached to its true anchor once placed below.
                    // (A) candidates are additionally rejected unless the label's own anchor is closer
                    // to them than any other label's anchor, so a displaced label never reads as
                    // belonging to a neighboring feature instead of its own.
                    if (!fits && lab.layer.options.labelAvoidOverlap) {
                        let geomSize = this._geomPixelSize(lab.layer);
                        let maxRadius = Math.max(geomSize ? geomSize.w : 0, geomSize ? geomSize.h : 0, lab.lw, lab.lh) * 3;
                        let candidates = this._spiralCandidates(lab.lw, lab.lh, lab.layer.options.labelGap, maxRadius);
                        let ownId = this._labelPriOrder[i].id;
                        let bestBb = null, bestOverlaps = Infinity;
                        for (let c of candidates) {
                            let cbb = { x1: anchorPos.x + c.dx, y1: anchorPos.y + c.dy, x2: anchorPos.x + c.dx + lab.lw, y2: anchorPos.y + c.dy + lab.lh };
                            if (cbb.x1 > mapx2 || cbb.x2 < mapx1 || cbb.y1 > mapy2 || cbb.y2 < mapy1)
                                continue; // candidate (fully) outside the viewport
                            let cx = (cbb.x1 + cbb.x2) / 2, cy = (cbb.y1 + cbb.y2) / 2;
                            let dOwn = Math.hypot(cx - anchorPos.x, cy - anchorPos.y);
                            let closerToOther = allAnchors.some(a => a.id !== ownId && Math.hypot(cx - a.pos.x, cy - a.pos.y) < dOwn);
                            if (closerToOther)
                                continue; // (A) would visually read as belonging to a different feature
                            let overlaps = 0;
                            this._bbs.forEach(b => { if (this._intersects(b, cbb, tol)) overlaps++; });
                            if (overlaps < bestOverlaps) {
                                bestOverlaps = overlaps;
                                bestBb = cbb;
                                if (overlaps === 0)
                                    break; // closest (ring-ordered) collision-free candidate wins
                            }
                        }
                        if (bestBb && bestOverlaps <= lab.layer.options.labelMaxAcceptableOverlaps) {
                            bb = bestBb;
                            pos = { x: bb.x1, y: bb.y1 };
                            lab.offsetX = bb.x1 - anchorPos.x;
                            lab.offsetY = bb.y1 - anchorPos.y;
                            lab.pos = 'spiral';
                            fits = true;
                        }
                    }
                }
                if (fits) {
                    // place label if fits
                    n++;
                    this._bbs.push(bb);
                    this._bbs.push(markerbb);
                    lab.span.style.top = `${pos.y}px`;
                    lab.span.style.left = `${pos.x}px`;
                    // KomMonitor customization: connect a spiral-displaced label back to its true anchor
                    // point with a leader line, so its feature association stays unambiguous - not
                    // needed when the displaced position is still inside the feature's own geometry (C)
                    if (lab.pos === 'spiral' && !lab.insideGeometry) {
                        let toX = Math.max(bb.x1, Math.min(anchorPos.x, bb.x2));
                        let toY = Math.max(bb.y1, Math.min(anchorPos.y, bb.y2));
                        let line = this._createLeaderLine();
                        line.setAttribute('x1', anchorPos.x);
                        line.setAttribute('y1', anchorPos.y);
                        line.setAttribute('x2', toX);
                        line.setAttribute('y2', toY);
                        lab.leaderLine = line;
                    }
                    else {
                        lab.leaderLine = null;
                    }
                    // check whether the respective marker also has to be (re-)displayed
                    if (lab.layer.options.markerWithLabelOnly) {
                        let o = lab.layer._icon || lab.layer._path;
                        o.style.display = '';
                        if (lab.layer._shadow)
                            lab.layer._shadow.style.display = '';
                    }            }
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
