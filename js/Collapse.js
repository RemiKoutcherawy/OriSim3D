// Folds the whole crease pattern at once: where each face lands, in which order the layers pile up,
// and the way there. Everything is computed on the pattern (xf,yf), then laid on the sheet in 3d.
import {Model} from './Model.js';
import {Segment} from './Segment.js';
import {Face} from './Face.js';

// Smallest overlap of two layers that counts, in area, and smallest length along a crease
const COLLAPSE_AREA = 2;
const COLLAPSE_LENGTH = 1;
// Give up beyond: a layer order can take forever to find (the problem is NP-complete)
export const COLLAPSE_TIMEOUT = 3000;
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
// Two positions farther apart than COLLAPSE_SPACING get others in between, halving COLLAPSE_HALVINGS times at most
const COLLAPSE_SPACING = 20;
const COLLAPSE_HALVINGS = 5;
// Faces stay rigid while the points they share agree this well, less than the offset between two layers
const COLLAPSE_RIGID = 0.01;
// A crease this close to its target, in radians, is closed
const COLLAPSE_CLOSED = 0.01;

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

// The placement in 3d m, a 3 x 4 matrix by rows, after a turn of the pattern around ab: the left side goes up
function collapseTurn(m, a, b, angle) {
    const length = Math.hypot(b.xf - a.xf, b.yf - a.yf);
    const x = (b.xf - a.xf) / length, y = (b.yf - a.yf) / length, c = Math.cos(angle), s = Math.sin(angle), d = 1 - c;
    const turn = [c + d * x * x, d * x * y, s * y, d * x * y, c + d * y * y, -s * x, -s * y, s * x, c];
    const shift = [a.xf - turn[0] * a.xf - turn[1] * a.yf, a.yf - turn[3] * a.xf - turn[4] * a.yf, -turn[6] * a.xf - turn[7] * a.yf];
    return [0, 4, 8].flatMap((i) => {
        const [u, v, w, t] = m.slice(i, i + 4);
        return [...[0, 1, 2].map((j) => u * turn[j] + v * turn[3 + j] + w * turn[6 + j]),
            u * shift[0] + v * shift[1] + w * shift[2] + t];
    });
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
        const start = polygon[i], end = polygon[(i + 1) % polygon.length];
        const d = collapseDistance(start, end, a) - 0.5, e = collapseDistance(start, end, b) - 0.5;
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

// Rank of each crease in the folding. Where two straight lines cross, the paper is locked until the line
// folded on one side only is closed, then the line half mountain, half valley folds through both layers.
// Creases meeting in any other way fold together. All ranks are 0 when the crossings contradict each other.
function collapseRanks(creases, borders) {
    const around = new Map();
    creases.forEach(({ia, ib, angle}, c) => {
        if (!angle) return;
        for (const [p, q] of [[ia, ib], [ib, ia]]) {
            if (borders.has(p)) continue;
            if (!around.has(p)) around.set(p, []);
            around.get(p).push({c, angle, isFrom: p === ia, q});
        }
    });
    const parents = creases.map((_, c) => c);
    const root = (c) => {
        while (parents[c] !== c) c = parents[c];
        return c;
    };
    const join = (ends) => ends.forEach(({c}) => { parents[root(c)] = root(ends[0].c); });
    const direction = ({c, isFrom}) => {
        const {a, b} = creases[c], sign = isFrom ? 1 : -1, length = Math.hypot(b.xf - a.xf, b.yf - a.yf);
        return [sign * (b.xf - a.xf) / length, sign * (b.yf - a.yf) / length];
    };
    const isStraight = (e, f) => {
        const [ex, ey] = direction(e), [fx, fy] = direction(f);
        return ex * fx + ey * fy < -0.9999;
    };
    const waits = [];
    for (const ends of around.values()) {
        const facing = ends.length === 4 ? ends.slice(1).find((e) => isStraight(ends[0], e)) : null;
        const line = [ends[0], facing], other = ends.filter((e) => !line.includes(e));
        const isMixed = ([e, f]) => e.angle !== f.angle;
        if (!facing || !isStraight(...other) || isMixed(line) === isMixed(other)) {
            join(ends);
            continue;
        }
        join(line);
        join(other);
        waits.push(isMixed(line) ? [other[0].c, line[0].c] : [line[0].c, other[0].c]);
    }
    const ranks = creases.map(() => 0);
    let pass = 0, changed = true;
    while (changed) {
        if (pass > waits.length) return creases.map(() => 0);
        changed = false;
        for (const [first, then] of waits) {
            if (ranks[root(then)] > ranks[root(first)]) continue;
            ranks[root(then)] = ranks[root(first)] + 1;
            changed = true;
        }
        pass++;
    }
    return creases.map((_, c) => ranks[root(c)]);
}

// Order of the layers: a value 1 or -1 for each pair of faces lying on each other
class LayerOrder {
    constraints = [];

    // `known` lists faces already in order, [above, below]; `prefer(i, j)` is tried first where there is a choice
    constructor(places, creases, polygons, deadline, known = [], prefer = () => 1) {
        this.places = places;
        this.count = polygons.length;
        this.deadline = deadline;
        this.ids = new Map();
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
        this.solve(creases, known, prefer);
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
            this.addCrossings(c, polygons);
            const length = Math.hypot(c.b.xf - c.a.xf, c.b.yf - c.a.yf);
            const along = (p) => ((p.xf - c.a.xf) * (c.b.xf - c.a.xf) + (p.yf - c.a.yf) * (c.b.yf - c.a.yf)) / length;
            for (const d of placed.slice(i + 1)) this.addAligned(c, d, length, along);
        });
    }

    addCrossings({f, g, a, b}, polygons) {
        polygons.forEach((polygon, h) => {
            if (h !== f && h !== g && collapseCrosses(polygon, a, b)) this.add('same', this.pair(f, h), this.pair(g, h));
        });
    }

    addAligned(c, d, length, along) {
        const {f, g, a, b} = c;
        if (Math.abs(collapseDistance(a, b, d.a)) > 0.5 || Math.abs(collapseDistance(a, b, d.b)) > 0.5) return;
        const u = along(d.a), v = along(d.b);
        if (Math.min(length, Math.max(u, v)) - Math.max(0, Math.min(u, v)) <= COLLAPSE_LENGTH) return;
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

    // Set a value and all the ones that follow from it, listed in `trail`. False when impossible.
    set(id, value, trail) {
        if (this.values[id]) return this.values[id] === value;
        this.values[id] = value;
        const first = trail.push(id) - 1;
        for (let t = first; t < trail.length; t++) {
            for (const {rule, pairs} of this.uses[trail[t]]) {
                if (!this.propagate(rule, pairs, trail)) return false;
            }
        }
        return true;
    }

    propagate(rule, pairs, trail) {
        const values = pairs.map((pair) => this.values[pair.id] * pair.sign);
        const unknown = values.indexOf(0);
        if (unknown === -1) return COLLAPSE_RULES[rule](values);
        if (values.includes(0, unknown + 1)) return true;
        const possible = [1, -1].filter((v) => COLLAPSE_RULES[rule](values.with(unknown, v)));
        if (!possible.length) return false;
        if (possible.length === 2) return true;
        const pair = pairs[unknown];
        this.values[pair.id] = possible[0] * pair.sign;
        trail.push(pair.id);
        return true;
    }

    solve(creases, known, prefer) {
        this.setKnown(creases, known);
        const firsts = [...this.ids.keys()].map((key) => prefer(Math.floor(key / this.count), key % this.count));
        // Try one way, then the other, then go back on the previous choice
        const choices = [];
        let id = 0, isSecond = false;
        while ((id = isSecond ? id : this.values.indexOf(0, id)) !== -1) {
            this.checkTime();
            const trail = [];
            if (this.set(id, isSecond ? -firsts[id] : firsts[id], trail)) {
                choices.push({id, isSecond, trail});
                isSecond = false;
                continue;
            }
            trail.forEach((i) => { this.values[i] = 0; });
            ({id, isSecond} = this.backtrack(choices, id, isSecond));
        }
    }

    setKnown(creases, known) {
        for (const {f, g, angle, isFree} of creases) {
            const pair = angle && !isFree && this.pair(g, f);
            // A valley brings g on the front of f
            if (pair && !this.set(pair.id, Math.sign(angle) * collapseSide(this.places[f]) * pair.sign, [])) this.impossible();
        }
        for (const [i, j] of known) {
            const pair = this.pair(i, j);
            if (pair && !this.set(pair.id, pair.sign, [])) this.impossible();
        }
    }

    impossible() {
        throw new CollapseError('aucun empilement des couches ne respecte les montagnes et vallées');
    }

    backtrack(choices, id, isSecond) {
        let current = id, second = isSecond;
        while (second) {
            const last = choices.pop();
            if (!last) this.impossible();
            last.trail.forEach((i) => { this.values[i] = 0; });
            ({id: current, isSecond: second} = last);
        }
        return {id: current, isSecond: true};
    }

    // Height of each face, one step above the highest of the layers below it
    levels() {
        const levels = new Array(this.count).fill(0);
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
    edges = [];

    constructor(points, faces, creases) {
        this.size = points.length * 3;
        const edges = new Map();
        const folds = new Map(creases.map((crease) => [`${Math.min(crease.ia, crease.ib)} ${Math.max(crease.ia, crease.ib)}`, crease]));
        faces.forEach((face, f) => {
            for (const triangle of PaperMesh.triangles(points, face)) {
                triangle.forEach((a, i) => {
                    const b = triangle[(i + 1) % 3], key = `${Math.min(a, b)} ${Math.max(a, b)}`;
                    if (!edges.has(key)) {
                        const length = Math.hypot(points[a].xf - points[b].xf, points[a].yf - points[b].yf);
                        const {angle, rank, from = 0} = folds.get(key) ?? {angle: 0, rank: 0};
                        edges.set(key, {a, b, length, wings: [], angle, from, rank, turned: from, inner: true, f});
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

    // What the paper resists: stretched edges, hinges away from their angle in `targets`,
    // points away from `goal` times `pull`
    energy(x, gradient, targets, goal, pull) {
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
        this.hinges.forEach((hinge, h) => {
            // Faces stay flatter than creases
            const k = hinge.length * (hinge.inner ? 0.05 : 0.01), target = targets[h];
            PaperMesh.hinge(x, hinge, gradient, (angle) => {
                energy += k * (angle - target) ** 2 / 2;
                return k * (angle - target);
            });
        });
        if (pull) {
            for (let i = 0; i < this.size; i++) {
                energy += pull * (x[i] - goal[i]) ** 2 / 2;
                gradient[i] += pull * (x[i] - goal[i]);
            }
        }
        return energy;
    }

    measure(x, gradient, fixed, targets, goal, pull) {
        const energy = this.energy(x, gradient, targets, goal, pull);
        for (const p of fixed) gradient.fill(0, 3 * p, 3 * p + 3);
        return energy;
    }

    static dot(u, v) {
        let sum = 0;
        for (let i = 0; i < u.length; i++) sum += u[i] * v[i];
        return sum;
    }

    static addTo(u, k, v) {
        for (let i = 0; i < u.length; i++) u[i] += k * v[i];
    }

    direction(gradient, memory) {
        const move = gradient.map((v) => -v);
        for (const step of memory.toReversed()) {
            step.k = PaperMesh.dot(step.dx, move) / step.dxdg;
            PaperMesh.addTo(move, -step.k, step.dg);
        }
        const last = memory.at(-1);
        if (last) {
            const scale = last.dxdg / PaperMesh.dot(last.dg, last.dg);
            for (let i = 0; i < move.length; i++) move[i] *= scale;
        }
        for (const step of memory) PaperMesh.addTo(move, step.k - PaperMesh.dot(step.dg, move) / step.dxdg, step.dx);
        return move;
    }

    lineSearch(x, from, move, energy, slope, longest, fixed, targets, goal, pull) {
        const next = new Float64Array(this.size);
        let size = Math.min(1, 10 / longest), reached = Infinity;
        for (let tries = 0; tries < 20; tries++, size /= 2) {
            x.set(from);
            PaperMesh.addTo(x, size, move);
            reached = this.measure(x, next, fixed, targets, goal, pull);
            if (reached <= energy + 1e-4 * size * slope) break;
        }
        return {next, reached};
    }

    // Move x to a rest position (L-BFGS), the points of `fixed` staying where they are
    relax(x, fixed, targets, goal, pull) {
        const n = this.size, memory = [];
        let gradient = new Float64Array(n), energy = this.measure(x, gradient, fixed, targets, goal, pull);
        for (let iteration = 0; iteration < COLLAPSE_ITERATIONS; iteration++) {
            const move = this.direction(gradient, memory);
            const slope = PaperMesh.dot(gradient, move), longest = move.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
            if (slope >= 0 || longest < 1e-6) break;
            const from = x.slice();
            const {next, reached} = this.lineSearch(x, from, move, energy, slope, longest, fixed, targets, goal, pull);
            if (reached >= energy || Number.isNaN(reached)) {
                x.set(from);
                break;
            }
            const dx = x.map((v, i) => v - from[i]), dg = next.map((v, i) => v - gradient[i]), dxdg = PaperMesh.dot(dx, dg);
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
    error = null;

    constructor(model, options) {
        this.points = model.points;
        this.faces = model.faces;
        try {
            this.prepare(model, options);
        } catch (error) {
            if (!(error instanceof CollapseError)) throw error;
            this.error = error.message;
        }
    }

    prepare(model) {
        const deadline = performance.now() + COLLAPSE_TIMEOUT;
        const index = new Map(this.points.map((p, i) => [p, i]));
        const faceIndex = new Map(this.faces.map((face, i) => [face, i]));
        const creases = [], borders = new Set();
        for (const segment of model.segments) {
            const sides = Model.incidentFaces(model, segment);
            const {p1, p2, assignment} = segment;
            if (sides.length !== 2) {
                borders.add(index.get(p1)).add(index.get(p2));
                continue;
            }
            const angle = {M: -Math.PI, V: Math.PI}[assignment] ?? 0;
            creases.push({a: p1, b: p2, ia: index.get(p1), ib: index.get(p2), f: faceIndex.get(sides[0]), g: faceIndex.get(sides[1]), angle});
        }
        if (!creases.some(({angle}) => angle)) throw new CollapseError('aucun pli marqué montagne ou vallée');
        // The largest face does not move
        const areas = this.faces.map(({points}) => Math.abs(Face.area2dFlat(points)));
        this.still = areas.indexOf(Math.max(...areas));
        this.laySheet();
        this.checkFlat();
        this.places = this.placeFaces(creases);
        collapseRanks(creases, borders).forEach((rank, c) => { creases[c].rank = rank; });
        this.prepareMotion(creases, index, deadline);
    }

    // Layers and mesh, once the final places are known
    prepareMotion(creases, index, deadline, known, prefer) {
        const polygons = this.faces.map(({points}, i) => {
            const polygon = points.map((p) => collapsePlace(this.places[i], p));
            return Face.area2dFlat(polygon) < 0 ? polygon.reverse() : polygon;
        });
        this.order = new LayerOrder(this.places, creases, polygons, deadline, known, prefer);
        // Creases without a mark yet: the layers tell mountain or valley
        for (const crease of creases) {
            if (crease.isFree) crease.angle = Math.PI * this.order.above(crease.g, crease.f) * collapseSide(this.places[crease.f]);
        }
        const faces = this.faces.map(({points}) => points.map((p) => index.get(p)));
        this.stages = 1 + creases.reduce((max, {rank}) => Math.max(max, rank), 0);
        this.mesh = new PaperMesh(this.points, faces, creases);
        this.fixed = faces[this.still];
        this.prepareTurns(creases, faces);
        this.goal = new Float64Array(this.points.length * 3);
        faces.forEach((face, f) => face.forEach((i) => {
            const {xf, yf} = collapsePlace(this.places[f], this.points[i]);
            this.goal.set([xf, yf, 0], 3 * i);
        }));
        // Positions on the way and distance covered at each one, see travel()
        this.keys = null;
        this.reached = null;
        // Distance from which a first crease is closing on its target: from there layers can lie on each other and need their offsets
        this.closed = Infinity;
        const levels = this.order.levels(), base = levels[this.still];
        this.offsets = levels.map((level, i) => 0.1 * (level - base) * collapseSide(this.places[i]));
        this.flatOffsets = this.faces.map(({offset}) => offset);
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
        // u, v and w are orthogonal, all of them of length `scale`
        this.fromSheet = (p) => {
            const d = [p.x - o.x, p.y - o.y, p.z - o.z];
            const [x, y, z] = [u, v, w].map((axis) => axis.reduce((sum, c, i) => sum + c * d[i], 0) / scale ** 2);
            return [o.xf + x, o.yf + y, z];
        };
    }

    checkFlat() {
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

    // Ways to go from face to face across the creases, from the still face, all of them to check the loops
    prepareTurns(creases, faces) {
        this.faceIndexes = faces;
        const hinges = new Map(this.mesh.hinges.map(({a, b}, h) => [`${Math.min(a, b)} ${Math.max(a, b)}`, h]));
        const around = faces.map(() => []);
        for (const {a, b, ia, ib, f, g} of creases) {
            const h = hinges.get(`${Math.min(ia, ib)} ${Math.max(ia, ib)}`);
            const side = Math.sign(this.faces[g].points.reduce((sum, p) => sum + collapseDistance(a, b, p), 0));
            around[f].push({a, b, h, f, g, side});
            around[g].push({a, b, h, f: g, g: f, side: -side});
        }
        const seen = new Set([this.still]);
        this.turns = [];
        for (const face of seen) {
            for (const turn of around[face]) {
                if (seen.has(turn.g)) continue;
                seen.add(turn.g);
                this.turns.push(turn);
            }
        }
        this.canBeRigid = seen.size === faces.length && this.turns.every(({h}) => h !== undefined);
    }

    // Exact positions with these angles of the hinges, the faces staying flat, null when they can't
    rigid(angles) {
        if (!this.canBeRigid) return null;
        const places = [];
        places[this.still] = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0];
        for (const {a, b, h, f, g, side} of this.turns) places[g] = collapseTurn(places[f], a, b, side * angles[h]);
        const x = new Float64Array(this.points.length * 3).fill(Number.NaN);
        for (const [f, face] of this.faceIndexes.entries()) {
            const m = places[f];
            for (const i of face) {
                const {xf, yf} = this.points[i];
                for (let c = 0; c < 3; c++) {
                    const v = m[4 * c] * xf + m[4 * c + 1] * yf + m[4 * c + 3];
                    if (Math.abs(x[3 * i + c] - v) > COLLAPSE_RIGID) return null;
                    x[3 * i + c] = v;
                }
            }
        }
        return x;
    }

    // Compute the whole way, once: the speed depends on its length
    travel() {
        if (this.keys) return;
        const {hinges} = this.mesh;
        // Each position goes with the angles of the hinges, that can't be read again without their history
        const steps = [this.startStep()];
        while (steps.length <= COLLAPSE_KEYS) steps.push(this.nextStep(steps));
        const way = [steps[0]];
        for (let k = 1; k < steps.length; k++) way.push(...this.between(steps[k - 1], steps[k], COLLAPSE_HALVINGS), steps[k]);
        this.keys = way.map(({x}) => x);
        this.reached = [0];
        for (let k = 1; k < way.length; k++) {
            this.reached.push(this.reached[k - 1] + Collapse.distance(this.keys[k - 1], this.keys[k]));
        }
        const closing = way.findIndex(({angles}) => hinges.some(({angle}, h) =>
            angle && angle !== hinges[h].from && Math.abs(angles[h] - angle) < COLLAPSE_CLOSED));
        this.closed = this.reached[closing - 1];
    }

    startStep() {
        const x = new Float64Array(this.points.flatMap(({xf, yf}) => [xf, yf, 0]));
        return {x, angles: this.mesh.hinges.map(() => 0), isRigid: true};
    }

    // Longest move of a point between two positions
    static distance(from, to) {
        let max = 0;
        for (let i = 0; i < from.length; i += 3) {
            max = Math.max(max, Math.hypot(to[i] - from[i], to[i + 1] - from[i + 1], to[i + 2] - from[i + 2]));
        }
        return max;
    }

    // Angles of the hinges at step k: the ranks fold one after the other, each one ending right on a step
    targets(k) {
        const count = COLLAPSE_KEYS * COLLAPSE_PULL;
        return this.mesh.hinges.map(({angle, from, rank}) => {
            const start = Math.floor(count * rank / this.stages), end = Math.floor(count * (rank + 1) / this.stages);
            return from + (angle - from) * Math.max(0, Math.min(1, (k - start) / Math.max(1, end - start)));
        });
    }

    // Position following the ones in `steps`, computed from the last one
    nextStep(steps) {
        const {hinges} = this.mesh;
        const targets = this.targets(steps.length);
        // Once the paper had to bend, no way back: folded flat it is rigid again, but far from there
        const exact = steps.at(-1).isRigid && this.rigid(targets);
        if (exact) return {x: exact, angles: targets, isRigid: true};
        const t = steps.length / COLLAPSE_KEYS;
        const x = steps.at(-1).x.slice();
        const pulled = Math.max(0, (t - COLLAPSE_PULL) / (1 - COLLAPSE_PULL));
        const start = performance.now();
        const inTime = this.spent < COLLAPSE_MOTION_TIMEOUT;
        if (inTime) {
            this.mesh.relax(x, this.fixed, targets, this.goal, pulled && 0.001 * 1e4 ** pulled);
        }
        const left = COLLAPSE_KEYS + 1 - steps.length;
        const isStuck = x.some((v, i) => Math.abs(this.goal[i] - v) > COLLAPSE_STEP * left);
        if (!inTime || (pulled > COLLAPSE_LANDING && isStuck)) {
            x.forEach((v, i) => { x[i] += (this.goal[i] - v) / left; });
        }
        this.spent += performance.now() - start;
        this.strain = Math.max(this.strain, this.mesh.strain(x));
        return steps.length === COLLAPSE_KEYS ? {x: this.goal, angles: hinges.map(({angle}) => angle)}
            : {x, angles: hinges.map(({turned}) => turned)};
    }

    // Positions to add between two others too far apart: creases held by the others can fold all of a sudden
    between(from, to, halvings) {
        const distance = Collapse.distance(from.x, to.x);
        if (!halvings || distance <= COLLAPSE_SPACING || this.spent >= COLLAPSE_MOTION_TIMEOUT) return [];
        const {hinges} = this.mesh;
        const targets = from.angles.map((angle, h) => (angle + to.angles[h]) / 2);
        const exact = from.isRigid && to.isRigid && this.rigid(targets);
        if (exact) {
            const middle = {x: exact, angles: targets, isRigid: true};
            return [...this.between(from, middle, halvings - 1), middle, ...this.between(middle, to, halvings - 1)];
        }
        const start = performance.now();
        const x = from.x.map((v, i) => (v + to.x[i]) / 2);
        hinges.forEach((hinge, h) => { hinge.turned = targets[h]; });
        this.mesh.relax(x, this.fixed, targets, this.goal, 0);
        this.spent += performance.now() - start;
        // Not really in between: better go straight
        if (Math.max(Collapse.distance(from.x, x), Collapse.distance(x, to.x)) > 0.9 * distance) return [];
        this.strain = Math.max(this.strain, this.mesh.strain(x));
        const middle = {x, angles: hinges.map(({turned}) => turned)};
        return [...this.between(from, middle, halvings - 1), middle, ...this.between(middle, to, halvings - 1)];
    }

    // Move the points of the model where they are at time t, 0 flat, 1 folded, at a constant speed
    moveTo(t) {
        this.travel();
        const at = Math.max(0, Math.min(1, t)) * this.reached.at(-1);
        const next = Math.max(1, this.reached.findIndex((d) => d >= at)), before = this.reached[next - 1];
        const from = this.keys[next - 1], to = this.keys[next];
        const r = (at - before) / (this.reached[next] - before || 1);
        // No rounding at the end
        this.points.forEach((p, i) => {
            const [x, y, z] = [0, 1, 2].map((c) => t >= 1 ? this.goal[3 * i + c]
                : from[3 * i + c] + r * (to[3 * i + c] - from[3 * i + c]));
            [p.x, p.y, p.z] = this.toSheet(x, y, z);
        });
        // The final offsets suit the layers already closed: they keep their order until the end
        if (at > this.closed) this.stack();
        else this.faces.forEach((face, i) => { face.offset = this.flatOffsets[i]; });
    }

    // Offsets of the faces once folded, along their normal, see Model.stackFaces()
    stack() {
        this.faces.forEach((face, i) => { face.offset = this.offsets[i]; });
    }
}
