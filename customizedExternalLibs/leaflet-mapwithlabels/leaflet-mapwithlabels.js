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
    // search a spiral of positions around its anchor instead and place it at the first (or, failing
    // that, least-overlapping) free spot, connected back to its anchor with a leader line - see
    // _spiralCandidates()/_updateLabels(). Off by default so existing usages keep their original
    // "drop on collision" behavior.
    labelAvoidOverlap: false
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
            if (layer.getLatLng) {
                latLng = layer.getLatLng();
            }
            else if (geomType.endsWith('Polygon')) {
                // KomMonitor customization: the plain polygon centroid can fall outside concave/
                // irregular shapes (common for administrative/statistical spatial units). When labels
                // may be displaced away from it anyway (labelAvoidOverlap), prefer a point turf.js
                // guarantees lies inside the polygon, so a leader line's start point always looks
                // correct. Falls back to the cheap centroid when turf isn't available/loaded or the
                // layer can't be converted to GeoJSON.
                latLng = null;
                if (layer.options.labelAvoidOverlap && typeof turf !== 'undefined') {
                    try {
                        let pt = turf.pointOnFeature(layer.toGeoJSON());
                        let c = pt.geometry.coordinates;
                        latLng = L.latLng(c[1], c[0]);
                    }
                    catch (e) {
                        latLng = null;
                    }
                }
                if (!latLng)
                    latLng = L.PolyUtil.polygonCenter(layer._defaultShape(), this.options.crs);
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

    _spiralCandidates(lw, lh, gap) {
        /** KomMonitor customization: candidate label positions (as {dx, dy} top-left offsets from the
         *  anchor point) on concentric rings around the anchor, closest ring first - analogous to how
         *  overlapping markers are commonly "spiderfied" apart. Used by _updateLabels() as a fallback
         *  once the regular labelPos candidates all collide, so a label is displaced only as far as
         *  necessary to find free space instead of being dropped. */
        let candidates = [];
        let ringStep = Math.max(lw, lh, 16);
        let numRings = 6;
        let anglesPerRing = 12;
        for (let ring = 1; ring <= numRings; ring++) {
            let radius = gap + ring * ringStep;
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

    _createLeaderLine() {
        /** KomMonitor customization: a single SVG <line> element for one spiral-displaced label */
        let line = document.createElementNS('http://www.w3.org/2000/svg', 'line');
        line.setAttribute('class', 'leaflet-label-leaderline');
        this._leaderLineSvg.appendChild(line);
        return line;
    },

    _intersects(bb1, bb2) {
        /** checks if two bounding boxes intersect */
        let b1 = L.bounds([[bb1.x1, bb1.y1], [bb1.x2, bb1.y2]]), 
            b2 = L.bounds([[bb2.x1, bb2.y1], [bb2.x2, bb2.y2]]);
        return b1.intersects(b2);
    },
    
    _updateLabels() {
        /** updates labels on map */
        this._labelContainer.innerHTML = ''; // remove all labels
        this._leaderLineSvg.innerHTML = ''; // remove all leader lines

        this._bbs=[]; // array of bounding boxes.
        let bb;

        // order labels by priority
        this._labelPriOrder = [];
        for (let l in this._labels) {
            let lab = this._labels[l]
            this._labelPriOrder.push({ id: l, p: lab.priority });
        }
        this._labelPriOrder.sort((a, b) => (b.p - a.p));
        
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

                    // try possible label positions
                    for (let posi in po) {
                        fits = true;
                        let lp = po[posi];
                        let p = {...pos}; // copy position for later
                        this._addOffset(pos, lp, lab.layer.options.labelGap, lab);
                        bb = { x1: pos.x, y1: pos.y, x2: pos.x+lab.lw, y2: pos.y+lab.lh };
                        // check if label fits in view
                        if (bb.x1 > mapx2 || bb.x2 < mapx1 || bb.y1 > mapy2 || bb.y2 < mapy1) {
                            fits = false;
                        }
                        else
                            this._bbs.some(b => {
                                if (this._intersects(b,bb)) {
                                    fits = false;
                                    return true;
                                }
                            }); // check for conflicts with already existing labels
                        if (fits) {
                            lab.pos = lp;
                            break;
                        }
                        pos = p; // if this position did not fit, return to original marker position and try next one
                    }

                    // KomMonitor customization: instead of dropping this label (the behavior below for
                    // !fits), search a spiral of positions around its anchor and take the first free one,
                    // or - if every candidate collides - the one with the fewest overlaps, so every label
                    // stays visible; _addOffset's 'spiral' case + the leader line keep it attached to its
                    // true anchor once placement succeeds below.
                    if (!fits && lab.layer.options.labelAvoidOverlap) {
                        let candidates = this._spiralCandidates(lab.lw, lab.lh, lab.layer.options.labelGap);
                        let bestBb = null, bestOverlaps = Infinity;
                        for (let c of candidates) {
                            let cbb = { x1: anchorPos.x + c.dx, y1: anchorPos.y + c.dy, x2: anchorPos.x + c.dx + lab.lw, y2: anchorPos.y + c.dy + lab.lh };
                            if (cbb.x1 > mapx2 || cbb.x2 < mapx1 || cbb.y1 > mapy2 || cbb.y2 < mapy1)
                                continue; // candidate (fully) outside the viewport
                            let overlaps = 0;
                            this._bbs.forEach(b => { if (this._intersects(b, cbb)) overlaps++; });
                            if (overlaps < bestOverlaps) {
                                bestOverlaps = overlaps;
                                bestBb = cbb;
                                if (overlaps === 0)
                                    break; // closest (ring-ordered) collision-free candidate wins
                            }
                        }
                        if (bestBb) {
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
                    // point with a leader line, so its feature association stays unambiguous
                    if (lab.pos === 'spiral') {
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
