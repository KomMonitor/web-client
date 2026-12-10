/**
 * polylabel - finds the "pole of inaccessibility": the point inside a (possibly concave) polygon
 * that is farthest from any edge of its outline. Well suited for placing a label inside an
 * arbitrarily shaped polygon, since - unlike a plain centroid or "nearest point on the outline to
 * the centroid" - it actively searches the polygon's interior and always lands well clear of every
 * boundary, even for narrow/pinched or concave shapes.
 *
 * Vendored (not published on npm as a ready-to-use browser global, and this project's webpack setup
 * only copies pre-built browser bundles - see webpack.config.js - rather than bundling npm packages
 * from source) from:
 * - https://github.com/mapbox/polylabel (v1.1.0, ISC License, Copyright (c) 2016 Mapbox)
 * - https://github.com/mourner/tinyqueue (v2.0.3, the priority queue polylabel uses internally;
 *   ISC License, Copyright (c) 2017 Vladimir Agafonkin)
 * combined into a single file and stripped of their module system (CommonJS require()/ES module
 * import/export) so it can be loaded directly via a <script> tag, exposing a "polylabel" global -
 * see KomMonitor customization below for the only behavioral change over the original algorithm.
 *
 * KomMonitor customization: wrapped in an IIFE so only "polylabel" itself becomes a global - every
 * script here (this one included) is loaded as a plain, non-module <script> tag sharing one global
 * window scope, so a loose top-level "function Cell(...)" (as the original upstream file has) is a
 * real collision risk with another vendored library's own unrelated global of the same generic name
 * (this actually happened: jsPDF-AutoTable's own internal Cell class silently overwrote this one,
 * breaking the cell priority queue below so it only ever split cells further and never converged -
 * an effectively infinite loop with no exception, since every comparison involving the wrong Cell's
 * missing .d/.max properties evaluated to false/NaN).
 */
(function () {

/** minimal binary heap priority queue (adapted from tinyqueue, see file header) */
function PolylabelQueue(data, compare) {
    this.data = data || [];
    this.length = this.data.length;
    this.compare = compare || function (a, b) { return a < b ? -1 : a > b ? 1 : 0; };

    if (this.length > 0) {
        for (var i = (this.length >> 1) - 1; i >= 0; i--) this._down(i);
    }
}

PolylabelQueue.prototype.push = function (item) {
    this.data.push(item);
    this.length++;
    this._up(this.length - 1);
};

PolylabelQueue.prototype.pop = function () {
    if (this.length === 0) return undefined;

    var top = this.data[0];
    var bottom = this.data.pop();
    this.length--;

    if (this.length > 0) {
        this.data[0] = bottom;
        this._down(0);
    }

    return top;
};

PolylabelQueue.prototype._up = function (pos) {
    var data = this.data, compare = this.compare;
    var item = data[pos];

    while (pos > 0) {
        var parent = (pos - 1) >> 1;
        var current = data[parent];
        if (compare(item, current) >= 0) break;
        data[pos] = current;
        pos = parent;
    }

    data[pos] = item;
};

PolylabelQueue.prototype._down = function (pos) {
    var data = this.data, compare = this.compare;
    var halfLength = this.length >> 1;
    var item = data[pos];

    while (pos < halfLength) {
        var left = (pos << 1) + 1;
        var best = data[left];
        var right = left + 1;

        if (right < this.length && compare(data[right], best) < 0) {
            left = right;
            best = data[right];
        }
        if (compare(best, item) >= 0) break;

        data[pos] = best;
        pos = left;
    }

    data[pos] = item;
};

/**
 * finds the pole of inaccessibility of a polygon.
 * @param {Array} polygon - an array of rings, each an array of [x, y] points (first ring is the
 *   outer ring, following rings are holes); same format as a GeoJSON Polygon's "coordinates"
 * @param {number} [precision=1.0] - precision of the result, in the polygon's own coordinate units
 * @param {boolean} [debug=false] - logs debug info to the console
 * @returns {Array} [x, y] of the best point found, with a "distance" property (its distance to the
 *   polygon's outline; negative would mean it is actually outside the polygon - shouldn't happen)
 */
function polylabel(polygon, precision, debug) {
    precision = precision || 1.0;

    // find the bounding box of the outer ring
    var minX, minY, maxX, maxY;
    for (var i = 0; i < polygon[0].length; i++) {
        var p = polygon[0][i];
        if (!i || p[0] < minX) minX = p[0];
        if (!i || p[1] < minY) minY = p[1];
        if (!i || p[0] > maxX) maxX = p[0];
        if (!i || p[1] > maxY) maxY = p[1];
    }

    var width = maxX - minX;
    var height = maxY - minY;
    var cellSize = Math.min(width, height);
    var h = cellSize / 2;

    if (cellSize === 0) {
        var degeneratePoleOfInaccessibility = [minX, minY];
        degeneratePoleOfInaccessibility.distance = 0;
        return degeneratePoleOfInaccessibility;
    }

    // a priority queue of cells in order of their "potential" (max distance to polygon)
    var cellQueue = new PolylabelQueue(undefined, compareMax);

    // cover polygon with initial cells
    for (var x = minX; x < maxX; x += cellSize) {
        for (var y = minY; y < maxY; y += cellSize) {
            cellQueue.push(new Cell(x + h, y + h, h, polygon));
        }
    }

    // take centroid as the first best guess
    var bestCell = getCentroidCell(polygon);

    // special case for rectangular polygons
    var bboxCell = new Cell(minX + width / 2, minY + height / 2, 0, polygon);
    if (bboxCell.d > bestCell.d) bestCell = bboxCell;

    var numProbes = cellQueue.length;

    while (cellQueue.length) {
        // pick the most promising cell from the queue
        var cell = cellQueue.pop();

        // update the best cell if we found a better one
        if (cell.d > bestCell.d) {
            bestCell = cell;
            if (debug) console.log('found best %d after %d probes', Math.round(1e4 * cell.d) / 1e4, numProbes);
        }

        // do not drill down further if there's no chance of a better solution
        if (cell.max - bestCell.d <= precision) continue;

        // split the cell into four cells
        h = cell.h / 2;
        cellQueue.push(new Cell(cell.x - h, cell.y - h, h, polygon));
        cellQueue.push(new Cell(cell.x + h, cell.y - h, h, polygon));
        cellQueue.push(new Cell(cell.x - h, cell.y + h, h, polygon));
        cellQueue.push(new Cell(cell.x + h, cell.y + h, h, polygon));
        numProbes += 4;
    }

    if (debug) {
        console.log('num probes: ' + numProbes);
        console.log('best distance: ' + bestCell.d);
    }

    var poleOfInaccessibility = [bestCell.x, bestCell.y];
    poleOfInaccessibility.distance = bestCell.d;
    return poleOfInaccessibility;
}

function compareMax(a, b) {
    return b.max - a.max;
}

function Cell(x, y, h, polygon) {
    this.x = x; // cell center x
    this.y = y; // cell center y
    this.h = h; // half the cell size
    this.d = pointToPolygonDist(x, y, polygon); // distance from cell center to polygon
    this.max = this.d + this.h * Math.SQRT2; // max distance to polygon within a cell
}

// signed distance from point to polygon outline (negative if point is outside)
function pointToPolygonDist(x, y, polygon) {
    var inside = false;
    var minDistSq = Infinity;

    for (var k = 0; k < polygon.length; k++) {
        var ring = polygon[k];

        for (var i = 0, len = ring.length, j = len - 1; i < len; j = i++) {
            var a = ring[i];
            var b = ring[j];

            if ((a[1] > y !== b[1] > y) &&
                (x < (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1]) + a[0])) inside = !inside;

            minDistSq = Math.min(minDistSq, getSegDistSq(x, y, a, b));
        }
    }

    return minDistSq === 0 ? 0 : (inside ? 1 : -1) * Math.sqrt(minDistSq);
}

// get polygon centroid
function getCentroidCell(polygon) {
    var area = 0;
    var x = 0;
    var y = 0;
    var points = polygon[0];

    for (var i = 0, len = points.length, j = len - 1; i < len; j = i++) {
        var a = points[i];
        var b = points[j];
        var f = a[0] * b[1] - b[0] * a[1];
        x += (a[0] + b[0]) * f;
        y += (a[1] + b[1]) * f;
        area += f * 3;
    }
    // KomMonitor customization: the original always returns the signed-area centroid formula's
    // result even when area is 0 (degenerate ring) - guarded the same way as the explicit
    // cellSize === 0 case above, kept here too since a polygon can have near-zero area without its
    // bbox being degenerate (e.g. a very thin sliver), which would otherwise divide by ~0
    if (area === 0) return new Cell(points[0][0], points[0][1], 0, polygon);
    return new Cell(x / area, y / area, 0, polygon);
}

// get squared distance from a point to a segment
function getSegDistSq(px, py, a, b) {

    var x = a[0];
    var y = a[1];
    var dx = b[0] - x;
    var dy = b[1] - y;

    if (dx !== 0 || dy !== 0) {

        var t = ((px - x) * dx + (py - y) * dy) / (dx * dx + dy * dy);

        if (t > 1) {
            x = b[0];
            y = b[1];

        } else if (t > 0) {
            x += dx * t;
            y += dy * t;
        }
    }

    dx = px - x;
    dy = py - y;

    return dx * dx + dy * dy;
}

window.polylabel = polylabel;

})();
