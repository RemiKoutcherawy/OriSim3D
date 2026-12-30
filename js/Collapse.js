// Folds the crease pattern, all at once or a few creases more: where each face lands, in which order
// the layers pile up, and the way there. Everything is computed on the pattern (xf,yf), then laid on the sheet in 3d.
import {Model} from './Model.js';
import {Segment} from './Segment.js';
import {Face} from './Face.js';

// Smallest overlap of two layers that counts, in area, and smallest length along a crease
const COLLAPSE_AREA = 2;
const COLLAPSE_LENGTH = 1;
// Give up beyond: a layer order can take forever to find (the problem is NP-complete)
const COLLAPSE_TIMEOUT = 3000;
// Time to compute the motion: beyond, the paper goes straight to its final place
const COLLAPSE_MOTION_TIMEOUT = 3000;
// The motion is computed on KEYS positions, the creases are done folding at PULL: from there the
// points are pulled to their final place, for the patterns whose folds got stuck on the way
const COLLAPSE_KEYS = 40;
// Folding only some creases is a shorter move, on fewer positions. Folded paper can get stuck: other ways
// are tried until one stretches it less than COLLAPSE_STRAIN: guided or not by the turn of the part which
// moves, starting with the layers moved apart by `spread` times their offset, or on more positions
const COLLAPSE_ATTEMPTS = [
    {count: 16, spread: 0, isGuided: true}, {count: 16, spread: 5, isGuided: true},
    {count: 16, spread: 0}, {count: 16, spread: 20}, {count: 16, spread: 5},
    {count: 40, spread: 5}, {count: 40, spread: 20}, {count: 40, spread: 0},
];
// How hard the points which are guided are pulled, see findGuides()
const COLLAPSE_GUIDE = 0.01;
// Farthest move of a point between two positions of a step, and how hard points are pulled between them
const COLLAPSE_MOVE = 40;
const COLLAPSE_BETWEEN = 0.01;
// Largest turn of an edge between two positions, as the move of its end divided by its length
const COLLAPSE_TURN = 0.4;
// How many times the way between two positions is cut in halves at most
const COLLAPSE_HALVES = 4;
const COLLAPSE_STRAIN = 0.05;
const COLLAPSE_ATTEMPTS_TIMEOUT = 1500;
const COLLAPSE_PULL = 0.8;
// Share of the pull after which a paper still stuck is brought in place in equal steps,
// not in a jump: when it is farther than COLLAPSE_REACH for each position left
const COLLAPSE_LANDING = 0.5;
const COLLAPSE_REACH = 20;
const COLLAPSE_ITERATIONS = 250;
// Up to this number of coordinates, solve the motion directly, in a few times
const COLLAPSE_DENSE = 600;
const COLLAPSE_SOLVES = 25;

export class CollapseError extends Error {}

// Placements on the plane are [a, b, c, d, e, f]: x' = ax + by + c, y' = dx + ey + f
export const COLLAPSE_IDENTITY = [1, 0, 0, 0, 1, 0];

export function collapsePlace(m, p) {
    return {xf: m[0] * p.xf + m[1] * p.yf + m[2], yf: m[3] * p.xf + m[4] * p.yf + m[5]};
}

// The placement m after the reflection across the line ab
export function collapseReflect(m, a, b) {
    const dx = b.xf - a.xf, dy = b.yf - a.yf, l2 = dx * dx + dy * dy;
    const c = (dx * dx - dy * dy) / l2, s = 2 * dx * dy / l2;
    const x = a.xf - c * a.xf - s * a.yf, y = a.yf - s * a.xf + c * a.yf;
    return [m[0] * c + m[1] * s, m[0] * s - m[1] * c, m[0] * x + m[1] * y + m[2],
        m[3] * c + m[4] * s, m[3] * s - m[4] * c, m[3] * x + m[4] * y + m[5]];
}

// Line over which a face is turned from one place to another, null when it stays: the point of the line
// nearest to the origin and its direction
export function collapseTurn(from, to) {
    // to = turn * from, from being an isometry
    const d = collapseSide(from);
    const [a, b, c, e] = [d * from[4], -d * from[1], -d * from[3], d * from[0]];
    const m = [to[0] * a + to[1] * c, to[0] * b + to[1] * e, to[3] * a + to[4] * c, to[3] * b + to[4] * e];
    const tx = to[2] - m[0] * from[2] - m[1] * from[5], ty = to[5] - m[2] * from[2] - m[3] * from[5];
    if (Math.hypot(m[0] - 1, m[1], m[2], m[3] - 1) < 1e-3 && Math.hypot(tx, ty) < 0.5) return null;
    // Not a reflection: a face turned over two lines at once is not guided
    if (m[0] * m[3] - m[1] * m[2] > 0) return {x: tx, y: ty, dx: 0, dy: 0};
    const angle = Math.atan2(m[1], m[0]) / 2;
    return {x: tx / 2, y: ty / 2, dx: Math.cos(angle), dy: Math.sin(angle)};
}

// Where the line ab meets a line, null when they are parallel
function collapseMeet({x, y, dx, dy}, a, b) {
    const ux = b.xf - a.xf, uy = b.yf - a.yf, cross = ux * dy - uy * dx;
    if (Math.abs(cross) < 1e-3 * Math.hypot(ux, uy)) return null;
    const k = ((x - a.xf) * dy - (y - a.yf) * dx) / cross;
    return {x: a.xf + k * ux, y: a.yf + k * uy};
}

// 1 when the front is up, -1 when the face is turned over
export function collapseSide(m) {
    return Math.sign(m[0] * m[4] - m[1] * m[3]);
}

// Distance from p to the line ab, positive on the left
export function collapseDistance(a, b, p) {
    return Segment.CCWFlat(a, b, p) / Math.hypot(b.xf - a.xf, b.yf - a.yf);
}

// Part common to two convex polygons, both counterclockwise
function collapseIntersection(polygon, other) {
    let points = polygon;
    for (let i = 0; i < other.length && points.length > 2; i++) {
        const a = other[i], b = other[(i + 1) % other.length];
        const kept = [];
        points.forEach((p, j) => {
            const q = points[(j + 1) % points.length];
            const d = collapseDistance(a, b, p), e = collapseDistance(a, b, q);
            if (d >= 0) kept.push(p);
            if (d * e < 0) kept.push({xf: p.xf + d / (d - e) * (q.xf - p.xf), yf: p.yf + d / (d - e) * (q.yf - p.yf)});
        });
        points = kept;
    }
    return points.length > 2 ? points : [];
}

// Does ab go through the inside of a convex counterclockwise polygon?
function collapseCrosses(polygon, a, b) {
    let from = 0, to = 1;
    for (let i = 0; i < polygon.length; i++) {
        const p = polygon[i], q = polygon[(i + 1) % polygon.length];
        const d = collapseDistance(p, q, a) - 0.5, e = collapseDistance(p, q, b) - 0.5;
        if (d <= 0 && e <= 0) return false;
        if (d < 0) from = Math.max(from, d / (d - e));
        if (e < 0) to = Math.min(to, d / (d - e));
    }
    return (to - from) * Math.hypot(b.xf - a.xf, b.yf - a.yf) > COLLAPSE_LENGTH;
}

// Are the values given to the layers of a constraint possible? Each value says which one is above.
const COLLAPSE_RULES = {
    // A layer is on the same side of both faces of a crease going over it
    same: ([a, b]) => a === b,
    // No three layers each above the next
    cycle: ([a, b, c]) => a !== b || b !== c,
    // Two creases at the same place: one fold holds the other, or they are apart, never interleaved
    folds: ([a, b, c, d]) => (a === b && c === d) || (a === c && b === d),
};

// Place of each face, folded with the mark given by markOf(crease): each crease is a reflection.
// Null when the ways round from face to face do not agree.
export function collapsePlaces(faces, creases, still, markOf) {
    const around = faces.map(() => []);
    for (const crease of creases) {
        around[crease.f].push([crease, crease.g]);
        around[crease.g].push([crease, crease.f]);
    }
    const places = [];
    places[still] = COLLAPSE_IDENTITY;
    const queue = [still];
    for (const f of queue) {
        for (const [crease, g] of around[f]) {
            const place = markOf(crease) ? collapseReflect(places[f], crease.a, crease.b) : places[f];
            if (!places[g]) {
                places[g] = place;
                queue.push(g);
                continue;
            }
            const agree = faces[g].points.every((p) => {
                const here = collapsePlace(places[g], p), there = collapsePlace(place, p);
                return Math.hypot(here.xf - there.xf, here.yf - there.yf) < 1;
            });
            if (!agree) return null;
        }
    }
    return places;
}

// Order of the layers: a value 1 or -1 for each pair of faces lying on each other. The mark of a
// crease is 1 for a valley, -1 for a mountain, 0 when flat, null when folded on a side to be found.
export class LayerOrder {
    constructor(places, creases, faces, deadline) {
        const polygons = faces.map(({points}, i) => {
            const polygon = points.map((p) => collapsePlace(places[i], p));
            return Face.area2dFlat(polygon) < 0 ? polygon.reverse() : polygon;
        });
        this.places = places;
        this.count = polygons.length;
        this.deadline = deadline;
        this.ids = new Map();
        this.constraints = [];
        const commons = [];
        polygons.forEach((polygon, i) => {
            this.checkTime();
            for (let j = i + 1; j < this.count; j++) {
                const common = collapseIntersection(polygon, polygons[j]);
                if (Math.abs(Face.area2dFlat(common)) <= COLLAPSE_AREA) continue;
                this.ids.set(i * this.count + j, commons.length);
                commons.push({i, j, common});
            }
        });
        this.values = new Int8Array(commons.length);
        this.addCreases(creases, polygons);
        for (const {i, j, common} of commons) {
            this.checkTime();
            for (let k = j + 1; k < this.count; k++) {
                const jk = this.pair(j, k), ki = this.pair(k, i);
                if (jk && ki && Math.abs(Face.area2dFlat(collapseIntersection(common, polygons[k]))) > COLLAPSE_AREA) {
                    this.add('cycle', this.pair(i, j), jk, ki);
                }
            }
        }
        this.uses = Array.from(this.values, () => []);
        this.constraints.forEach((c) => new Set(c.pairs.map(({id}) => id)).forEach((id) => this.uses[id].push(c)));
        this.solve(creases);
    }

    checkTime() {
        if (performance.now() > this.deadline) throw new CollapseError('patron trop complexe');
    }

    // Is face i above face j? The same value serves both ways, with a sign
    pair(i, j) {
        const id = i < j ? this.ids.get(i * this.count + j) : this.ids.get(j * this.count + i);
        return id === undefined ? null : {id, sign: i < j ? 1 : -1};
    }

    // 1 when face i is above face j, -1 below, 0 when they don't meet
    above(i, j) {
        const pair = this.pair(i, j);
        return pair ? this.values[pair.id] * pair.sign : 0;
    }

    add(rule, ...pairs) {
        if (pairs.every(Boolean)) this.constraints.push({rule, pairs});
    }

    addCreases(creases, polygons) {
        const placed = creases.map((crease) => {
            const m = this.places[crease.f];
            const a = collapsePlace(m, crease.a), b = collapsePlace(m, crease.b);
            const sideOf = (f) => Math.sign(polygons[f].reduce((sum, p) => sum + collapseDistance(a, b, p), 0));
            return {...crease, a, b, side: sideOf(crease.f)};
        });
        placed.forEach((c, i) => {
            this.checkTime();
            const {f, g, a, b} = c;
            polygons.forEach((polygon, h) => {
                if (h !== f && h !== g && collapseCrosses(polygon, a, b)) this.add('same', this.pair(f, h), this.pair(g, h));
            });
            const length = Math.hypot(b.xf - a.xf, b.yf - a.yf);
            const along = (p) => ((p.xf - a.xf) * (b.xf - a.xf) + (p.yf - a.yf) * (b.yf - a.yf)) / length;
            for (const d of placed.slice(i + 1)) {
                if (Math.abs(collapseDistance(a, b, d.a)) > 0.5 || Math.abs(collapseDistance(a, b, d.b)) > 0.5) continue;
                const u = along(d.a), v = along(d.b);
                if (Math.min(length, Math.max(u, v)) - Math.max(0, Math.min(u, v)) <= COLLAPSE_LENGTH) continue;
                // Sides are given along each crease, d can go the other way
                const isSameSide = c.side === (u < v ? d.side : -d.side);
                if (c.mark !== 0 && d.mark !== 0) {
                    if (isSameSide) this.add('folds', this.pair(f, d.f), this.pair(f, d.g), this.pair(g, d.f), this.pair(g, d.g));
                } else if (c.mark !== 0 || d.mark !== 0) {
                    const [fold, flat] = c.mark !== 0 ? [c, d] : [d, c];
                    const h = isSameSide ? flat.f : flat.g;
                    this.add('same', this.pair(fold.f, h), this.pair(fold.g, h));
                } else {
                    const [h, k] = isSameSide ? [d.f, d.g] : [d.g, d.f];
                    this.add('same', this.pair(f, h), this.pair(g, k));
                }
            }
        });
    }

    // Set a value and all the ones that follow from it, listed in `trail`. False when impossible.
    set(id, value, trail) {
        if (this.values[id]) return this.values[id] === value;
        this.values[id] = value;
        const first = trail.push(id) - 1;
        for (let t = first; t < trail.length; t++) {
            for (const {rule, pairs} of this.uses[trail[t]]) {
                const values = pairs.map((pair) => this.values[pair.id] * pair.sign);
                const unknown = values.indexOf(0);
                if (unknown === -1) {
                    if (!COLLAPSE_RULES[rule](values)) return false;
                    continue;
                }
                if (values.includes(0, unknown + 1)) continue;
                const possible = [1, -1].filter((v) => COLLAPSE_RULES[rule](values.with(unknown, v)));
                if (!possible.length) return false;
                if (possible.length === 2) continue;
                const pair = pairs[unknown];
                this.values[pair.id] = possible[0] * pair.sign;
                trail.push(pair.id);
            }
        }
        return true;
    }

    solve(creases) {
        const impossible = () => { throw new CollapseError('aucun empilement des couches ne respecte les montagnes et vallées'); };
        for (const {f, g, mark} of creases) {
            const pair = mark && this.pair(g, f);
            // A valley brings g on the front of f
            if (pair && !this.set(pair.id, mark * collapseSide(this.places[f]) * pair.sign, [])) impossible();
        }
        // Try one way, then the other, then go back on the previous choice
        const choices = [];
        let id = 0, value = 1;
        while ((id = value === 1 ? this.values.indexOf(0, id) : id) !== -1) {
            this.checkTime();
            const trail = [];
            if (this.set(id, value, trail)) {
                choices.push({id, value, trail});
                value = 1;
                continue;
            }
            trail.forEach((i) => { this.values[i] = 0; });
            while (value === -1) {
                const last = choices.pop();
                if (!last) impossible();
                last.trail.forEach((i) => { this.values[i] = 0; });
                ({id, value} = last);
            }
            value = -1;
        }
    }

    // Mark of a folded crease, given by the layers on its sides
    markOf({f, g}) {
        return this.above(g, f) * collapseSide(this.places[f]);
    }

    // Height of each face, one step above the highest of the layers below it
    levels() {
        const levels = Array(this.count).fill(0);
        const pairs = [...this.ids.keys()].map((key) => [Math.floor(key / this.count), key % this.count])
            .map(([i, j]) => this.above(i, j) > 0 ? [i, j] : [j, i]);
        // Bounded: layers can go round in a circle, each above the next, without a common part
        for (let pass = 0, changed = true; changed && pass < this.count; pass++) {
            changed = false;
            for (const [up, down] of pairs) {
                if (levels[up] > levels[down]) continue;
                levels[up] = levels[down] + 1;
                changed = true;
            }
        }
        return levels;
    }
}

// Paper made of triangles: the edges keep their length, the creases turn to their target angle
class PaperMesh {
    constructor(points, faces, creases) {
        this.size = points.length * 3;
        this.edges = [];
        const edges = new Map();
        const marks = new Map(creases.map((crease) => [`${Math.min(crease.ia, crease.ib)} ${Math.max(crease.ia, crease.ib)}`, crease]));
        faces.forEach((face, f) => {
            for (const triangle of PaperMesh.triangles(points, face)) {
                triangle.forEach((a, i) => {
                    const b = triangle[(i + 1) % 3], key = `${Math.min(a, b)} ${Math.max(a, b)}`;
                    if (!edges.has(key)) {
                        const length = Math.hypot(points[a].xf - points[b].xf, points[a].yf - points[b].yf);
                        const {now = 0, mark = 0} = marks.get(key) ?? {};
                        const [start, angle] = [now * Math.PI, mark * Math.PI];
                        edges.set(key, {a, b, length, wings: [], start, angle, turned: start, inner: true, f});
                        this.edges.push(edges.get(key));
                    }
                    const edge = edges.get(key);
                    edge.wings.push(triangle[(i + 2) % 3]);
                    edge.inner &&= edge.f === f;
                });
            }
        });
        this.hinges = this.edges.filter(({wings}) => wings.length === 2);
        this.sortPoints(points.length);
    }

    // Rank the points so that the ones which hold each other are close: the matrix of solve() is then empty
    // far from its diagonal, before the column `first` of each row (Cuthill-McKee)
    sortPoints(count) {
        const near = Array.from({length: count}, () => new Set());
        const link = (points) => points.forEach((p) => points.forEach((q) => near[p].add(q)));
        this.edges.forEach(({a, b, wings}) => link(wings.length === 2 ? [a, b, ...wings] : [a, b]));
        const byLinks = (points) => points.sort((p, q) => near[p].size - near[q].size);
        const order = new Set();
        for (const p of byLinks([...near.keys()])) {
            order.add(p);
            // A set also goes through what is added on the way
            for (const q of order) byLinks([...near[q]]).forEach((r) => order.add(r));
        }
        this.rank = new Int32Array(count);
        [...order].forEach((p, i) => { this.rank[p] = i; });
        this.first = new Int32Array(this.size);
        near.forEach((others, p) => {
            const first = 3 * Math.min(this.rank[p], ...[...others].map((q) => this.rank[q]));
            this.first.fill(first, 3 * this.rank[p], 3 * this.rank[p] + 3);
        });
    }

    // Cut a convex face in triangles, the least flat first: points can be aligned on a side
    static triangles(points, face) {
        const rest = [...face], triangles = [];
        while (rest.length > 2) {
            let best = null;
            rest.forEach((b, i) => {
                const a = rest.at(i - 1), c = rest[(i + 1) % rest.length];
                const others = rest.filter((p) => p !== b).map((p) => points[p]);
                if (others.length > 2 && Math.abs(Face.area2dFlat(others)) < 1e-3) return;
                const side = Math.max(...[[a, b], [b, c], [c, a]].map(([p, q]) =>
                    Math.hypot(points[p].xf - points[q].xf, points[p].yf - points[q].yf)));
                const quality = Segment.CCWFlat(points[a], points[b], points[c]) / (side * side);
                if (!best || quality > best.quality) best = {quality, i, triangle: [a, b, c]};
            });
            if (!best) break;
            if (best.quality > 1e-9) triangles.push(best.triangle);
            rest.splice(best.i, 1);
        }
        return triangles;
    }

    // Angle of a hinge followed from its last known value, so that it does not jump from 180 to -180.
    // With `gradient`, add its derivatives times what `force` returns for this angle.
    static hinge(x, {a, b, wings: [c, d], turned}, gradient, force) {
        const i = 3 * a, j = 3 * b, k = 3 * c, l = 3 * d;
        const rx = x[j] - x[i], ry = x[j + 1] - x[i + 1], rz = x[j + 2] - x[i + 2];
        const cx = x[k] - x[i], cy = x[k + 1] - x[i + 1], cz = x[k + 2] - x[i + 2];
        const dx = x[l] - x[i], dy = x[l + 1] - x[i + 1], dz = x[l + 2] - x[i + 2];
        const mx = ry * cz - rz * cy, my = rz * cx - rx * cz, mz = rx * cy - ry * cx;
        const nx = dy * rz - dz * ry, ny = dz * rx - dx * rz, nz = dx * ry - dy * rx;
        const m2 = mx * mx + my * my + mz * mz, n2 = nx * nx + ny * ny + nz * nz;
        const r2 = rx * rx + ry * ry + rz * rz, r = Math.sqrt(r2);
        if (m2 < 1e-9 || n2 < 1e-9) return turned;
        const sin = ((my * nz - mz * ny) * rx + (mz * nx - mx * nz) * ry + (mx * ny - my * nx) * rz) / r;
        let angle = Math.atan2(-sin, mx * nx + my * ny + mz * nz);
        angle -= 2 * Math.PI * Math.round((angle - turned) / (2 * Math.PI));
        if (!gradient) return angle;
        const f = force(angle), u = f * r / m2, v = f * r / n2;
        const s = (cx * rx + cy * ry + cz * rz) / r2, t = (dx * rx + dy * ry + dz * rz) / r2;
        const m = [mx, my, mz], n = [nx, ny, nz];
        for (let q = 0; q < 3; q++) {
            const onC = u * m[q], onD = v * n[q];
            gradient[k + q] += onC;
            gradient[l + q] += onD;
            gradient[i + q] -= (1 - s) * onC + (1 - t) * onD;
            gradient[j + q] -= s * onC + t * onD;
        }
        return angle;
    }

    // What the paper resists: stretched edges, creases away from their angle at `progress`,
    // points away from `goal`, each coordinate times its `pull`
    energy(x, gradient, progress, goal, pull) {
        let energy = 0;
        gradient.fill(0);
        for (const {a, b, length} of this.edges) {
            const i = 3 * a, j = 3 * b;
            const dx = x[j] - x[i], dy = x[j + 1] - x[i + 1], dz = x[j + 2] - x[i + 2];
            const l = Math.hypot(dx, dy, dz) || 1e-9, stretch = l - length, k = PaperMesh.edgeStiffness(length);
            const f = k * stretch / l;
            energy += k * stretch * stretch / 2;
            gradient[i] -= f * dx; gradient[i + 1] -= f * dy; gradient[i + 2] -= f * dz;
            gradient[j] += f * dx; gradient[j + 1] += f * dy; gradient[j + 2] += f * dz;
        }
        for (const hinge of this.hinges) {
            const k = PaperMesh.hingeStiffness(hinge), target = hinge.start + (hinge.angle - hinge.start) * progress;
            PaperMesh.hinge(x, hinge, gradient, (angle) => {
                energy += k * (angle - target) ** 2 / 2;
                return k * (angle - target);
            });
        }
        for (let i = 0; i < this.size; i++) {
            energy += pull[i] * (x[i] - goal[i]) ** 2 / 2;
            gradient[i] += pull[i] * (x[i] - goal[i]);
        }
        return energy;
    }

    // Move x to a rest position, the points of `fixed` staying where they are
    relax(x, fixed, progress, goal, pull) {
        if (this.size <= COLLAPSE_DENSE) this.solve(x, fixed, progress, goal, pull);
        else this.descend(x, fixed, progress, goal, pull);
        this.follow(x);
    }

    // Keep the angles reached at x, see hinge()
    follow(x) {
        for (const hinge of this.hinges) hinge.turned = PaperMesh.hinge(x, hinge);
    }

    // Least squares (Levenberg-Marquardt): each step solves the paper as if it was linear. Few steps are
    // enough, whatever the stiffness, but each one takes the cube of the number of points.
    solve(x, fixed, progress, goal, pull) {
        const n = this.size, matrix = new Float64Array(n * n);
        const gradient = new Float64Array(n), next = new Float64Array(n), row = new Float64Array(n);
        const isFixed = new Uint8Array(n);
        for (const p of fixed) isFixed.fill(1, 3 * p, 3 * p + 3);
        let energy = this.energy(x, gradient, progress, goal, pull), damping = 1e-3;
        for (let iteration = 0; iteration < COLLAPSE_SOLVES; iteration++) {
            matrix.fill(0);
            this.addStiffness(matrix, row, x);
            for (let i = 0; i < n; i++) {
                const at = this.ranked(i);
                matrix[at * n + at] += pull[i];
                if (!isFixed[i]) continue;
                for (let j = 0; j < n; j++) matrix[at * n + j] = matrix[j * n + at] = 0;
                gradient[i] = 0;
            }
            const from = x.slice(), start = energy;
            let longest = 0;
            for (let tries = 0; tries < 8; tries++) {
                const move = this.cholesky(matrix, gradient, damping);
                longest = move.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
                // A longer move would not be linear at all
                const size = Math.min(1, COLLAPSE_REACH / longest);
                for (let i = 0; i < n; i++) x[i] = from[i] - size * move[i];
                energy = this.energy(x, next, progress, goal, pull);
                if (energy <= start) break;
                damping *= 8;
            }
            if (!(energy <= start)) {
                x.set(from);
                break;
            }
            gradient.set(next);
            damping = Math.max(1e-7, damping / 5);
            if (longest < 0.01) break;
        }
    }

    // Add to a matrix the second derivatives of energy(), as if edges and angles were linear
    addStiffness(matrix, row, x) {
        const n = this.size;
        const add = (points, k) => {
            const ids = points.flatMap((p) => [3 * p, 3 * p + 1, 3 * p + 2]);
            for (const i of ids) {
                for (const j of ids) matrix[this.ranked(i) * n + this.ranked(j)] += k * row[i] * row[j];
            }
            for (const i of ids) row[i] = 0;
        };
        for (const {a, b, length} of this.edges) {
            const l = Math.hypot(x[3 * b] - x[3 * a], x[3 * b + 1] - x[3 * a + 1], x[3 * b + 2] - x[3 * a + 2]) || 1e-9;
            for (let q = 0; q < 3; q++) {
                row[3 * b + q] = (x[3 * b + q] - x[3 * a + q]) / l;
                row[3 * a + q] = -row[3 * b + q];
            }
            add([a, b], PaperMesh.edgeStiffness(length));
        }
        for (const hinge of this.hinges) {
            PaperMesh.hinge(x, hinge, row, () => 1);
            add([hinge.a, hinge.b, ...hinge.wings], PaperMesh.hingeStiffness(hinge));
        }
    }

    // Row in the matrix of a coordinate
    ranked(i) {
        return 3 * this.rank[Math.floor(i / 3)] + i % 3;
    }

    // Solve (matrix + damping) * move = right, the matrix being symmetric and positive
    cholesky(matrix, right, damping) {
        const {first, size: n} = this, lower = new Float64Array(n * n), move = new Float64Array(n);
        for (let i = 0; i < n; i++) {
            for (let j = first[i]; j <= i; j++) {
                let sum = matrix[i * n + j] + (i === j ? damping : 0);
                for (let k = Math.max(first[i], first[j]); k < j; k++) sum -= lower[i * n + k] * lower[j * n + k];
                lower[i * n + j] = i === j ? Math.sqrt(Math.max(sum, 1e-12)) : sum / lower[j * n + j];
            }
        }
        for (let i = 0; i < n; i++) move[this.ranked(i)] = right[i];
        for (let i = 0; i < n; i++) {
            for (let k = first[i]; k < i; k++) move[i] -= lower[i * n + k] * move[k];
            move[i] /= lower[i * n + i];
        }
        for (let i = n - 1; i >= 0; i--) {
            move[i] /= lower[i * n + i];
            for (let k = first[i]; k < i; k++) move[k] -= lower[i * n + k] * move[i];
        }
        return right.map((_, i) => move[this.ranked(i)]);
    }

    static edgeStiffness(length) {
        return 200 / length;
    }

    // Faces stay flatter than creases
    static hingeStiffness({length, inner}) {
        return length * (inner ? 0.05 : 0.01);
    }

    // Same thing for a lot of points (L-BFGS): many short steps, which can stop before the rest position
    descend(x, fixed, progress, goal, pull) {
        const n = this.size, memory = [];
        const measure = (gradient) => {
            const energy = this.energy(x, gradient, progress, goal, pull);
            for (const p of fixed) gradient.fill(0, 3 * p, 3 * p + 3);
            return energy;
        };
        const dot = (u, v) => {
            let sum = 0;
            for (let i = 0; i < n; i++) sum += u[i] * v[i];
            return sum;
        };
        const addTo = (u, k, v) => { for (let i = 0; i < n; i++) u[i] += k * v[i]; };
        let gradient = new Float64Array(n), energy = measure(gradient);
        for (let iteration = 0; iteration < COLLAPSE_ITERATIONS; iteration++) {
            const move = gradient.map((v) => -v);
            for (const step of memory.toReversed()) {
                step.k = dot(step.dx, move) / step.dxdg;
                addTo(move, -step.k, step.dg);
            }
            const last = memory.at(-1);
            if (last) {
                const scale = last.dxdg / dot(last.dg, last.dg);
                for (let i = 0; i < n; i++) move[i] *= scale;
            }
            for (const step of memory) addTo(move, step.k - dot(step.dg, move) / step.dxdg, step.dx);
            const slope = dot(gradient, move), longest = move.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
            if (slope >= 0 || longest < 1e-6) break;
            const from = x.slice(), next = new Float64Array(n);
            let size = Math.min(1, 10 / longest), reached = Infinity;
            for (let tries = 0; tries < 20; tries++, size /= 2) {
                x.set(from);
                addTo(x, size, move);
                reached = measure(next);
                if (reached <= energy + 1e-4 * size * slope) break;
            }
            if (!(reached < energy)) {
                x.set(from);
                break;
            }
            const dx = x.map((v, i) => v - from[i]), dg = next.map((v, i) => v - gradient[i]), dxdg = dot(dx, dg);
            if (dxdg > 1e-10) memory.push({dx, dg, dxdg, k: 0});
            if (memory.length > 12) memory.shift();
            const gain = energy - reached;
            gradient = next;
            energy = reached;
            if (gain < 1e-9 * (1 + energy)) break;
        }
    }

    // Largest turn of an edge from a position to another, 0.1 when its end moves by a tenth of its length
    turn(from, to) {
        return this.edges.reduce((max, {a, b, length}) => Math.max(max, Math.hypot(...[0, 1, 2].map((q) =>
            to[3 * b + q] - to[3 * a + q] - from[3 * b + q] + from[3 * a + q])) / length), 0);
    }

    // Largest change of length, 0.01 for 1 %
    strain(x) {
        return this.edges.reduce((max, {a, b, length}) => Math.max(max, Math.abs(Math.hypot(
            x[3 * a] - x[3 * b], x[3 * a + 1] - x[3 * b + 1], x[3 * a + 2] - x[3 * b + 2]) / length - 1)), 0);
    }
}

export class Collapse {
    // Fold the creases of `changes` (Segment -> 1 for a valley, -1 for a mountain) and leave the others as
    // they are, or fold every crease as it is marked. The paper has to be flat, folded or not.
    // `error` says why it can't be done, null when it can.
    constructor(model, changes = null) {
        this.error = null;
        this.changes = changes;
        this.isStep = changes !== null;
        this.points = model.points;
        this.faces = model.faces;
        try {
            this.prepare(model, changes);
        } catch (error) {
            if (!(error instanceof CollapseError)) throw error;
            this.error = error.message;
        }
    }

    prepare(model, changes) {
        const index = new Map(this.points.map((p, i) => [p, i]));
        const creases = Collapse.creases(model);
        for (const crease of creases) {
            crease.now = Collapse.currentMark(model, crease);
            crease.mark = changes ? changes.get(crease.segment) ?? crease.now : crease.assigned;
        }
        if (!creases.some(({mark}) => mark)) throw new CollapseError('aucun pli marqué montagne ou vallée');
        if (creases.every(({mark, now}) => mark === now)) throw new CollapseError('le papier est déjà plié');
        this.still ??= Collapse.largestFace(model);
        this.laySheet();
        const start = collapsePlaces(this.faces, creases, this.still, ({now}) => now);
        if (!start || !this.isOn(start)) throw new CollapseError('le papier n’est pas à plat');
        this.places = collapsePlaces(this.faces, creases, this.still, ({mark}) => mark);
        if (this.isStep && this.places && this.chooseStill(start, creases)) {
            this.prepare(model, changes);
            return;
        }
        if (!this.places) throw new CollapseError('les plis marqués ne se referment pas à plat');
        this.order = new LayerOrder(this.places, creases, this.faces, performance.now() + COLLAPSE_TIMEOUT);
        const faces = this.faces.map(({points}) => points.map((p) => index.get(p)));
        this.sides = start.map(collapseSide);
        this.mesh = new PaperMesh(this.points, faces, creases);
        this.fixed = faces[this.still];
        const positions = (places) => {
            const x = new Float64Array(this.points.length * 3);
            faces.forEach((face, f) => face.forEach((i) => {
                const {xf, yf} = collapsePlace(places[f], this.points[i]);
                x.set([xf, yf, 0], 3 * i);
            }));
            return x;
        };
        this.goal = positions(this.places);
        this.start = positions(start);
        if (this.isStep) this.guides = this.findGuides(start, creases);
        this.begin(COLLAPSE_KEYS, 0);
    }

    // Only one side of the fold line is turned inside out: better to move this one. True when the face
    // staying in place had to change.
    chooseStill(start, creases) {
        if (this.isStillChosen) return false;
        this.isStillChosen = true;
        const isMoving = this.faces.map((_, f) => collapseTurn(start[f], this.places[f]) !== null);
        const isTurned = [false, true].map((side) => creases.some(({f, g, mark, now}) =>
            now && mark !== now && isMoving[f] === side && isMoving[g] === side));
        if (!isTurned[0] || isTurned[1]) return false;
        const areas = this.faces.map(({points}, f) => isMoving[f] ? Math.abs(Face.area2dFlat(points)) : 0);
        this.still = areas.indexOf(Math.max(...areas));
        return true;
    }

    // How the points move when some more creases are folded: a part of the paper is turned over a line. The
    // points of the part which keeps its own folds go round this line, up or down as the layers say. When
    // the part is turned inside out, as in a reverse fold, its ridges stay in the plane and turn there.
    findGuides(start, creases) {
        const turns = this.faces.map((_, f) => collapseTurn(start[f], this.places[f]));
        const index = new Map(this.points.map((p, i) => [p, i]));
        const guides = new Map(), done = new Set();
        let isRigid = true;
        turns.forEach((line, first) => {
            if (line === null || done.has(first)) return;
            const {part, borders, inside} = this.turnedPart(first, turns, creases);
            part.forEach((f) => done.add(f));
            const ridges = inside.filter(({mark, now}) => mark !== now);
            if (ridges.length) {
                isRigid = false;
                this.guideRidges(guides, ridges, line, start);
                return;
            }
            // Seen from the other side of the crease, a valley brings this part to the front
            const up = borders.reduce((sum, {mark, other}) => sum + mark * collapseSide(start[other]), 0);
            for (const p of part.flatMap((f) => this.faces[f].points)) guides.set(index.get(p), {line, side: up < 0 ? -1 : 1});
        });
        return {points: guides, isRigid};
    }

    // Faces turned over the same line as this one and held together, with the creases inside this part and
    // the ones on its border, `other` being the face beyond
    turnedPart(first, turns, creases) {
        const part = [first], line = turns[first], borders = [], inside = [];
        const isSame = (turn) => turn !== null && Math.abs(line.x - turn.x) < 1 && Math.abs(line.y - turn.y) < 1
            && Math.abs(line.dx * turn.dy - line.dy * turn.dx) < 1e-3;
        for (const f of part) {
            for (const crease of creases) {
                if (crease.f !== f && crease.g !== f) continue;
                const other = crease.f === f ? crease.g : crease.f;
                if (!isSame(turns[other])) {
                    borders.push({mark: crease.mark, other});
                    continue;
                }
                inside.push(crease);
                if (!part.includes(other)) part.push(other);
            }
        }
        return {part, borders, inside};
    }

    // The ends of the ridges turn in the plane around the point where the ridge meets the line, if any
    guideRidges(guides, ridges, line, start) {
        for (const {a, b, ia, ib, f} of ridges) {
            const pivot = collapseMeet(line, collapsePlace(start[f], a), collapsePlace(start[f], b));
            for (const i of [ia, ib]) if (!guides.get(i)?.pivot) guides.set(i, {line, side: 0, pivot});
        }
    }

    // Where the guided points are at time t, the others where they were
    guide(t) {
        const x = this.start.slice();
        // The paper opens a lot for a small turn of its ridges, at both ends
        const turn = (1 - Math.cos(Math.PI * t)) / 2;
        for (const [i, {line, side, pivot}] of this.guides.points) {
            const px = x[3 * i] - line.x, py = x[3 * i + 1] - line.y;
            const along = px * line.dx + py * line.dy, away = px * line.dy - py * line.dx;
            if (side) {
                const flat = away * Math.cos(Math.PI * t);
                x[3 * i] = line.x + along * line.dx + flat * line.dy;
                x[3 * i + 1] = line.y + along * line.dy - flat * line.dx;
                x[3 * i + 2] = side * Math.abs(away) * Math.sin(Math.PI * t);
            } else if (pivot) {
                const dx = x[3 * i] - pivot.x, dy = x[3 * i + 1] - pivot.y;
                const ex = this.goal[3 * i] - pivot.x, ey = this.goal[3 * i + 1] - pivot.y;
                const angle = turn * Math.atan2(dx * ey - dy * ex, dx * ex + dy * ey);
                x[3 * i] = pivot.x + dx * Math.cos(angle) - dy * Math.sin(angle);
                x[3 * i + 1] = pivot.y + dx * Math.sin(angle) + dy * Math.cos(angle);
            } else {
                for (let q = 3 * i; q < 3 * i + 2; q++) x[q] += turn * (this.goal[q] - x[q]);
            }
        }
        return x;
    }

    // Start the motion again from the flat paper, its layers moved apart
    begin(count, spread) {
        this.count = count;
        this.keys = [this.start];
        this.current = this.start.slice();
        // Longest stretch on the way, see PaperMesh.strain()
        this.strain = 0;
        this.spent = 0;
        for (const hinge of this.mesh.hinges) hinge.turned = hinge.start;
        if (!spread) return;
        this.points.forEach((p, i) => {
            if (this.fixed.includes(i)) return;
            const heights = this.faces.flatMap((face, f) => face.points.includes(p) ? [face.offset * this.sides[f]] : []);
            const mean = heights.reduce((sum, height) => sum + height, 0) / heights.length;
            this.current[3 * i + 2] = spread * (mean - this.faces[this.still].offset);
        });
    }

    // Try to fold some creases until the paper does not stretch, or keep the best way
    findMotion() {
        const end = performance.now() + COLLAPSE_ATTEMPTS_TIMEOUT;
        let best = null;
        for (const {count, spread, isGuided = false} of COLLAPSE_ATTEMPTS) {
            this.isGuided = isGuided;
            this.begin(count, spread);
            while (this.keys.length <= count) this.addKey();
            if (!best || this.strain < best.strain) best = {count, keys: this.keys, strain: this.strain};
            if (best.strain < COLLAPSE_STRAIN || performance.now() > end) break;
        }
        Object.assign(this, best);
        this.smooth();
        this.isStep = false;
    }

    // Folded paper opens or shuts at once when its creases get past a point: add positions where it moves
    // a lot, and find when to reach each one for a steady motion
    smooth() {
        const isExact = this.guides.isRigid && this.strain < 1e-6;
        for (const hinge of this.mesh.hinges) hinge.turned = hinge.start;
        const keys = [this.start];
        for (const key of isExact ? [] : this.keys.slice(1)) this.fill(keys, key, COLLAPSE_HALVES);
        if (!isExact) this.keys = keys;
        this.count = this.keys.length - 1;
        this.times = [0];
        for (let k = 1; k <= this.count; k++) {
            this.times.push(this.times[k - 1] + Collapse.farthest(this.keys[k - 1], this.keys[k]));
        }
        this.times = this.times.map((time) => time / this.times[this.count]);
    }

    // Add to keys a position, after the one halfway from the last key and so on when this is far
    fill(keys, to, depth) {
        const from = keys.at(-1), {mesh} = this, {hinges} = mesh;
        const start = hinges.map(({turned}) => turned);
        mesh.follow(to);
        if (depth && (Collapse.farthest(from, to) > COLLAPSE_MOVE || mesh.turn(from, to) > COLLAPSE_TURN)) {
            const angle = hinges.map(({turned}) => turned);
            hinges.forEach((hinge, i) => Object.assign(hinge, {start: start[i], angle: angle[i], turned: start[i]}));
            const x = from.slice(), goal = from.map((v, i) => (v + to[i]) / 2);
            mesh.relax(x, this.fixed, 0.5, goal, new Float64Array(x.length).fill(COLLAPSE_BETWEEN));
            hinges.forEach((hinge, i) => { hinge.turned = start[i]; });
            this.fill(keys, x, depth - 1);
            this.fill(keys, to, depth - 1);
            return;
        }
        keys.push(to);
    }

    // Longest move of a point from one position of the paper to another
    static farthest(from, to) {
        let longest = 0;
        for (let i = 0; i < from.length; i += 3) {
            longest = Math.max(longest, Math.hypot(to[i] - from[i], to[i + 1] - from[i + 1], to[i + 2] - from[i + 2]));
        }
        return longest;
    }

    // Creases between two faces, by index, with the mark they are assigned
    static creases(model) {
        const index = new Map(model.points.map((p, i) => [p, i]));
        const faceIndex = new Map(model.faces.map((face, i) => [face, i]));
        const creases = [];
        for (const segment of model.segments) {
            const sides = Model.incidentFaces(model, segment);
            if (sides.length !== 2) continue;
            const {p1, p2, assignment} = segment;
            const [f, g] = sides.map((face) => faceIndex.get(face));
            creases.push({segment, a: p1, b: p2, ia: index.get(p1), ib: index.get(p2), f, g, assigned: {M: -1, V: 1}[assignment] ?? 0});
        }
        return creases;
    }

    // It does not move while folding
    static largestFace(model) {
        const areas = model.faces.map(({points}) => Math.abs(Face.area2dFlat(points)));
        return areas.indexOf(Math.max(...areas));
    }

    // Side on which a crease is folded now: at 180° only the layers tell, or else its assignment
    static currentMark(model, {segment, f, g, assigned}) {
        if (Math.abs(model.foldAngle(segment)) < 90) return 0;
        const [front, back] = [model.faces[f], model.faces[g]];
        const n = Model.normal(front), m = Model.normal(back);
        const height = back.offset * (n[0] * m[0] + n[1] * m[1] + n[2] * m[2]) - front.offset;
        return Math.sign(Math.round(height * 1000)) || assigned || 1;
    }

    // Frame of the sheet in 3d, from the widest corner of the still face: the model can be turned or zoomed
    laySheet() {
        const {points} = this.faces[this.still];
        const [o, a, b] = points.map((p, i) => [p, points[(i + 1) % points.length], points.at(i - 1)])
            .reduce((m, c) => Math.abs(Segment.CCWFlat(...c)) > Math.abs(Segment.CCWFlat(...m)) ? c : m);
        const area = Segment.CCWFlat(o, a, b);
        const at = (xf, yf) => {
            const p = {xf: o.xf + xf, yf: o.yf + yf};
            const ka = Segment.CCWFlat(o, p, b) / area, kb = Segment.CCWFlat(o, a, p) / area;
            return ['x', 'y', 'z'].map((k) => ka * (a[k] - o[k]) + kb * (b[k] - o[k]));
        };
        const u = at(1, 0), v = at(0, 1), scale = Math.hypot(...u);
        const w = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]].map((c) => c / scale);
        const origin = {x: o.x, y: o.y, z: o.z};
        this.toSheet = (x, y, z) => ['x', 'y', 'z'].map((k, i) => origin[k] + (x - o.xf) * u[i] + (y - o.yf) * v[i] + z * w[i]);
    }

    // Is the paper where these places say?
    isOn(places) {
        return this.faces.every(({points}, f) => points.every((p) => {
            const {xf, yf} = collapsePlace(places[f], p);
            const [x, y, z] = this.toSheet(xf, yf, 0);
            return Math.hypot(p.x - x, p.y - y, p.z - z) < 2;
        }));
    }

    // Positions at step k of the way, each one computed from the previous one
    key(k) {
        while (this.keys.length <= k) this.addKey();
        return this.keys[k];
    }

    addKey() {
        const t = this.keys.length / this.count, x = this.current.slice();
        if (this.isGuided && this.guides.isRigid) {
            this.keys.push(this.guide(t));
            this.strain = Math.max(this.strain, this.mesh.strain(this.keys.at(-1)));
            return;
        }
        const pulled = Math.max(0, (t - COLLAPSE_PULL) / (1 - COLLAPSE_PULL));
        const pull = new Float64Array(x.length).fill(pulled && 0.001 * 1e4 ** pulled);
        let goal = this.goal;
        if (this.isGuided) {
            goal = goal.slice();
            const path = this.guide(t);
            for (const i of this.guides.points.keys()) {
                for (let q = 3 * i; q < 3 * i + 3; q++) {
                    goal[q] = path[q];
                    pull[q] = Math.max(pull[q], COLLAPSE_GUIDE);
                }
            }
        }
        const start = performance.now();
        const inTime = this.spent < COLLAPSE_MOTION_TIMEOUT;
        if (inTime) {
            this.mesh.relax(x, this.fixed, this.isGuided ? t : Math.min(1, t / COLLAPSE_PULL), goal, pull);
        }
        const left = this.count + 1 - this.keys.length;
        const isStuck = x.some((v, i) => Math.abs(this.goal[i] - v) > COLLAPSE_REACH * left);
        if (!inTime || (pulled > COLLAPSE_LANDING && isStuck)) {
            x.forEach((v, i) => { x[i] += (this.goal[i] - v) / left; });
        }
        this.spent += performance.now() - start;
        this.strain = Math.max(this.strain, this.mesh.strain(x));
        this.current = x;
        this.keys.push(this.keys.length === this.count ? this.goal : x);
    }

    // Move the points of the model where they are at time t, 0 flat, 1 folded
    moveTo(t) {
        if (this.isStep) this.findMotion();
        const {times, count} = this, at = Math.max(0, Math.min(1, t));
        const k = Math.min(times ? times.findLastIndex((time) => time <= at) : Math.floor(at * count), count - 1);
        const r = times ? (at - times[k]) / (times[k + 1] - times[k] || 1) : at * count - k;
        const from = this.key(k), to = r ? this.key(k + 1) : from;
        this.points.forEach((p, i) => {
            const [x, y, z] = [0, 1, 2].map((c) => from[3 * i + c] + r * (to[3 * i + c] - from[3 * i + c]));
            [p.x, p.y, p.z] = this.toSheet(x, y, z);
        });
    }

    // Go to the folded position without computing the way
    land() {
        this.points.forEach((p, i) => { [p.x, p.y, p.z] = this.toSheet(...this.goal.subarray(3 * i, 3 * i + 3)); });
    }

    // Offsets of the faces once folded, along their normal, see Model.stackFaces()
    stack() {
        const levels = this.order.levels(), base = levels[this.still];
        this.faces.forEach((face, i) => { face.offset = 0.1 * (levels[i] - base) * collapseSide(this.places[i]); });
    }
}
