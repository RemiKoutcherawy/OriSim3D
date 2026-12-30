// Folds the whole crease pattern at once: where each face lands, in which order the layers pile up,
// and the way there. Everything is computed on the pattern (xf,yf), then laid on the sheet in 3d.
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
const COLLAPSE_PULL = 0.8;
// Share of the pull after which a paper still stuck is brought in place in equal steps,
// not in a jump: when it is farther than COLLAPSE_STEP for each position left
const COLLAPSE_LANDING = 0.5;
const COLLAPSE_STEP = 20;
const COLLAPSE_ITERATIONS = 250;

class CollapseError extends Error {}

// Placements on the plane are [a, b, c, d, e, f]: x' = ax + by + c, y' = dx + ey + f
const COLLAPSE_IDENTITY = [1, 0, 0, 0, 1, 0];

function collapsePlace(m, p) {
    return {xf: m[0] * p.xf + m[1] * p.yf + m[2], yf: m[3] * p.xf + m[4] * p.yf + m[5]};
}

// The placement m after the reflection across the line ab
function collapseReflect(m, a, b) {
    const dx = b.xf - a.xf, dy = b.yf - a.yf, l2 = dx * dx + dy * dy;
    const c = (dx * dx - dy * dy) / l2, s = 2 * dx * dy / l2;
    const x = a.xf - c * a.xf - s * a.yf, y = a.yf - s * a.xf + c * a.yf;
    return [m[0] * c + m[1] * s, m[0] * s - m[1] * c, m[0] * x + m[1] * y + m[2],
        m[3] * c + m[4] * s, m[3] * s - m[4] * c, m[3] * x + m[4] * y + m[5]];
}

// 1 when the front is up, -1 when the face is turned over
function collapseSide(m) {
    return Math.sign(m[0] * m[4] - m[1] * m[3]);
}

// Distance from p to the line ab, positive on the left
function collapseDistance(a, b, p) {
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

// Order of the layers: a value 1 or -1 for each pair of faces lying on each other
class LayerOrder {
    constructor(places, creases, polygons, deadline) {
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
                if (c.angle && d.angle) {
                    if (isSameSide) this.add('folds', this.pair(f, d.f), this.pair(f, d.g), this.pair(g, d.f), this.pair(g, d.g));
                } else if (c.angle || d.angle) {
                    const [fold, flat] = c.angle ? [c, d] : [d, c];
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
        for (const {f, g, angle} of creases) {
            const pair = angle && this.pair(g, f);
            // A valley brings g on the front of f
            if (pair && !this.set(pair.id, Math.sign(angle) * collapseSide(this.places[f]) * pair.sign, [])) impossible();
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
        const angles = new Map(creases.map(({ia, ib, angle}) => [`${Math.min(ia, ib)} ${Math.max(ia, ib)}`, angle]));
        faces.forEach((face, f) => {
            for (const triangle of PaperMesh.triangles(points, face)) {
                triangle.forEach((a, i) => {
                    const b = triangle[(i + 1) % 3], key = `${Math.min(a, b)} ${Math.max(a, b)}`;
                    if (!edges.has(key)) {
                        const length = Math.hypot(points[a].xf - points[b].xf, points[a].yf - points[b].yf);
                        edges.set(key, {a, b, length, wings: [], angle: angles.get(key) ?? 0, turned: 0, inner: true, f});
                        this.edges.push(edges.get(key));
                    }
                    const edge = edges.get(key);
                    edge.wings.push(triangle[(i + 2) % 3]);
                    edge.inner &&= edge.f === f;
                });
            }
        });
        this.hinges = this.edges.filter(({wings}) => wings.length === 2);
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
    // points away from `goal` times `pull`
    energy(x, gradient, progress, goal, pull) {
        let energy = 0;
        gradient.fill(0);
        for (const {a, b, length} of this.edges) {
            const i = 3 * a, j = 3 * b;
            const dx = x[j] - x[i], dy = x[j + 1] - x[i + 1], dz = x[j + 2] - x[i + 2];
            const l = Math.hypot(dx, dy, dz) || 1e-9, stretch = l - length, k = 2000 / length;
            const f = k * stretch / l;
            energy += k * stretch * stretch / 2;
            gradient[i] -= f * dx; gradient[i + 1] -= f * dy; gradient[i + 2] -= f * dz;
            gradient[j] += f * dx; gradient[j + 1] += f * dy; gradient[j + 2] += f * dz;
        }
        for (const hinge of this.hinges) {
            // Faces stay flatter than creases
            const k = hinge.length * (hinge.inner ? 0.05 : 0.01), target = hinge.angle * progress;
            PaperMesh.hinge(x, hinge, gradient, (angle) => {
                energy += k * (angle - target) ** 2 / 2;
                return k * (angle - target);
            });
        }
        if (pull) {
            for (let i = 0; i < this.size; i++) {
                energy += pull * (x[i] - goal[i]) ** 2 / 2;
                gradient[i] += pull * (x[i] - goal[i]);
            }
        }
        return energy;
    }

    // Move x to a rest position (L-BFGS), the points of `fixed` staying where they are
    relax(x, fixed, progress, goal, pull) {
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
        for (const hinge of this.hinges) hinge.turned = PaperMesh.hinge(x, hinge);
    }

    // Largest change of length, 0.01 for 1 %
    strain(x) {
        return this.edges.reduce((max, {a, b, length}) => Math.max(max, Math.abs(Math.hypot(
            x[3 * a] - x[3 * b], x[3 * a + 1] - x[3 * b + 1], x[3 * a + 2] - x[3 * b + 2]) / length - 1)), 0);
    }
}

export class Collapse {
    // `error` says why the pattern can't be folded flat, null when it can
    constructor(model) {
        this.error = null;
        this.points = model.points;
        this.faces = model.faces;
        try {
            this.prepare(model);
        } catch (error) {
            if (!(error instanceof CollapseError)) throw error;
            this.error = error.message;
        }
    }

    prepare(model) {
        const deadline = performance.now() + COLLAPSE_TIMEOUT;
        const index = new Map(this.points.map((p, i) => [p, i]));
        const faceIndex = new Map(this.faces.map((face, i) => [face, i]));
        const creases = [];
        for (const segment of model.segments) {
            const sides = Model.incidentFaces(model, segment);
            if (sides.length !== 2) continue;
            const {p1, p2, assignment} = segment;
            const angle = {M: -Math.PI, V: Math.PI}[assignment] ?? 0;
            creases.push({a: p1, b: p2, ia: index.get(p1), ib: index.get(p2), f: faceIndex.get(sides[0]), g: faceIndex.get(sides[1]), angle});
        }
        if (!creases.some(({angle}) => angle)) throw new CollapseError('aucun pli marqué montagne ou vallée');
        // The largest face does not move
        const areas = this.faces.map(({points}) => Math.abs(Face.area2dFlat(points)));
        this.still = areas.indexOf(Math.max(...areas));
        this.laySheet();
        this.places = this.placeFaces(creases);
        const polygons = this.faces.map(({points}, i) => {
            const polygon = points.map((p) => collapsePlace(this.places[i], p));
            return Face.area2dFlat(polygon) < 0 ? polygon.reverse() : polygon;
        });
        this.order = new LayerOrder(this.places, creases, polygons, deadline);
        const faces = this.faces.map(({points}) => points.map((p) => index.get(p)));
        this.mesh = new PaperMesh(this.points, faces, creases);
        this.fixed = faces[this.still];
        this.goal = new Float64Array(this.points.length * 3);
        faces.forEach((face, f) => face.forEach((i) => {
            const {xf, yf} = collapsePlace(this.places[f], this.points[i]);
            this.goal.set([xf, yf, 0], 3 * i);
        }));
        this.keys = [new Float64Array(this.points.flatMap(({xf, yf}) => [xf, yf, 0]))];
        // Longest stretch on the way, see PaperMesh.strain()
        this.strain = 0;
        this.spent = 0;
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
        const isFlat = this.points.every((p) => {
            const [x, y, z] = this.toSheet(p.xf, p.yf, 0);
            return Math.hypot(p.x - x, p.y - y, p.z - z) < 1;
        });
        if (!isFlat) throw new CollapseError('le papier est déjà plié');
    }

    // Each crease is a reflection: from face to face, all the ways round must agree
    placeFaces(creases) {
        const around = this.faces.map(() => []);
        for (const crease of creases) {
            around[crease.f].push([crease, crease.g]);
            around[crease.g].push([crease, crease.f]);
        }
        const places = [];
        places[this.still] = COLLAPSE_IDENTITY;
        const queue = [this.still];
        for (const f of queue) {
            for (const [{a, b, angle}, g] of around[f]) {
                const place = angle ? collapseReflect(places[f], a, b) : places[f];
                if (!places[g]) {
                    places[g] = place;
                    queue.push(g);
                    continue;
                }
                const agree = this.faces[g].points.every((p) => {
                    const here = collapsePlace(places[g], p), there = collapsePlace(place, p);
                    return Math.hypot(here.xf - there.xf, here.yf - there.yf) < 1;
                });
                if (!agree) throw new CollapseError('les plis marqués ne se referment pas à plat');
            }
        }
        return places;
    }

    // Positions at step k of the way, each one computed from the previous one
    key(k) {
        while (this.keys.length <= k) {
            const t = this.keys.length / COLLAPSE_KEYS;
            const x = this.keys.at(-1).slice();
            const pulled = Math.max(0, (t - COLLAPSE_PULL) / (1 - COLLAPSE_PULL));
            const start = performance.now();
            const inTime = this.spent < COLLAPSE_MOTION_TIMEOUT;
            if (inTime) {
                this.mesh.relax(x, this.fixed, Math.min(1, t / COLLAPSE_PULL), this.goal, pulled && 0.001 * 1e4 ** pulled);
            }
            const left = COLLAPSE_KEYS + 1 - this.keys.length;
            const isStuck = x.some((v, i) => Math.abs(this.goal[i] - v) > COLLAPSE_STEP * left);
            if (!inTime || (pulled > COLLAPSE_LANDING && isStuck)) {
                x.forEach((v, i) => { x[i] += (this.goal[i] - v) / left; });
            }
            this.spent += performance.now() - start;
            this.strain = Math.max(this.strain, this.mesh.strain(x));
            this.keys.push(this.keys.length === COLLAPSE_KEYS ? this.goal : x);
        }
        return this.keys[k];
    }

    // Move the points of the model where they are at time t, 0 flat, 1 folded
    moveTo(t) {
        const at = Math.max(0, Math.min(1, t)) * COLLAPSE_KEYS;
        const k = Math.min(Math.floor(at), COLLAPSE_KEYS - 1), r = at - k;
        const from = this.key(k), to = r ? this.key(k + 1) : from;
        this.points.forEach((p, i) => {
            const [x, y, z] = [0, 1, 2].map((c) => from[3 * i + c] + r * (to[3 * i + c] - from[3 * i + c]));
            [p.x, p.y, p.z] = this.toSheet(x, y, z);
        });
    }

    // Offsets of the faces once folded, along their normal, see Model.stackFaces()
    stack() {
        const levels = this.order.levels(), base = levels[this.still];
        this.faces.forEach((face, i) => { face.offset = 0.1 * (levels[i] - base) * collapseSide(this.places[i]); });
    }
}
