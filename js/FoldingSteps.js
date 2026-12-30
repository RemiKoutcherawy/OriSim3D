// Finds how to fold a crease pattern one step after the other, by unfolding it: from the folded model,
// each step turns a part of the paper back over a fold line, until the sheet is flat.
import {Face} from './Face.js';
import {COLLAPSE_IDENTITY, Collapse, CollapseError, LayerOrder, collapseDistance, collapsePlace, collapsePlaces, collapseReflect} from './Collapse.js';

const STEPS_TIMEOUT = 3000;
// For one order of the layers: many of them are tried
const STEPS_ORDER_TIMEOUT = 500;
// Ways of unfolding kept at each step of the search, and complete ones whose layers are tried
const STEPS_WIDTH = 20;
const STEPS_TRIES = 5;
// What a crease folded or turned over adds to the cost of the way, given in fold lines
const STEPS_CHANGE = 0.1;

// The placement m followed by the reflection r
function stepsTurn(r, m) {
    return [r[0] * m[0] + r[1] * m[3], r[0] * m[1] + r[1] * m[4], r[0] * m[2] + r[1] * m[5] + r[2],
        r[3] * m[0] + r[4] * m[3], r[3] * m[1] + r[4] * m[4], r[3] * m[2] + r[4] * m[5] + r[5]];
}

function stepsIsOnLine(line, {a, b}) {
    return [a, b].every((p) => Math.abs(collapseDistance(line.a, line.b, p)) < 0.5);
}

export class FoldingSteps {
    steps = [];

    // `steps` lists the creases folded by each step, in order (Segment -> 1 for a valley, -1 for a
    // mountain). A crease can change side later on. Empty when no way was found. The whole pattern has to
    // fold flat, see Collapse.error.
    constructor(model) {
        this.faces = model.faces;
        this.creases = Collapse.creases(model);
        this.areas = this.faces.map(({points}) => Math.abs(Face.area2dFlat(points)));
        this.sheet = this.areas.reduce((sum, area) => sum + area, 0);
        this.deadline = performance.now() + STEPS_TIMEOUT;
        const places = collapsePlaces(this.faces, this.creases, Collapse.largestFace(model), ({assigned}) => assigned);
        if (!places || !this.creases.some(({assigned}) => assigned)) return;
        let best = Infinity;
        for (const path of this.search(places)) {
            if (best < Infinity && performance.now() > this.deadline) return;
            const marks = this.findMarks(path);
            if (!marks) continue;
            const steps = marks.slice(1).map((after, i) => new Map(this.creases.map(({segment}, c) => [segment, after[c]])
                .filter((_, c) => after[c] !== marks[i][c])));
            // The fewer creases changing side on the way, the better
            const cost = path.cost + STEPS_CHANGE * steps.reduce((sum, {size}) => sum + size, 0);
            if (cost < best) [best, this.steps] = [cost, steps];
        }
    }

    // Fold lines of a state, on the plane, each one with its creases
    lines({places, folded}) {
        const lines = [];
        this.creases.forEach((crease, c) => {
            if (!folded[c]) return;
            const m = places[crease.f];
            const placed = {a: collapsePlace(m, crease.a), b: collapsePlace(m, crease.b)};
            const line = lines.find((l) => stepsIsOnLine(l, placed));
            if (line) line.creases.push(c);
            else lines.push({...placed, creases: [c]});
        });
        return lines;
    }

    // Parts of the paper that can be turned back over a line: each one held by creases of this line only,
    // or all the ones on the same side of these creases
    parts(line) {
        const cut = new Set(line.creases);
        const around = this.faces.map(() => []);
        this.creases.forEach(({f, g}, c) => {
            if (cut.has(c)) return;
            around[f].push(g);
            around[g].push(f);
        });
        const parts = [], partOf = [];
        this.faces.forEach((_, start) => {
            if (partOf[start] !== undefined) return;
            const part = [start];
            partOf[start] = parts.length;
            for (const f of part) {
                for (const g of around[f]) {
                    if (partOf[g] !== undefined) continue;
                    partOf[g] = parts.length;
                    part.push(g);
                }
            }
            parts.push(part);
        });
        const links = line.creases.map((c) => [partOf[this.creases[c].f], partOf[this.creases[c].g]]);
        const sides = [0], queue = [0];
        for (const part of queue) {
            for (const link of links) {
                if (!link.includes(part)) continue;
                const other = link[0] === part ? link[1] : link[0];
                if (sides[other] !== undefined) continue;
                sides[other] = 1 - sides[part];
                queue.push(other);
            }
        }
        const candidates = parts.map((_, p) => new Set([p]));
        if (parts.length > 2) candidates.push(new Set(parts.keys().filter((p) => sides[p] === 1)));
        return candidates.filter((chosen) => links.every(([p, q]) => !chosen.has(p) || !chosen.has(q)))
            .map((chosen) => new Set([...chosen].flatMap((p) => parts[p])))
            .filter(({size}) => size && size < this.faces.length);
    }

    // States reached from this one by turning back one part
    unfold(state) {
        const states = [];
        for (const line of state.lines) {
            const reflection = collapseReflect(COLLAPSE_IDENTITY, line.a, line.b);
            for (const part of this.parts(line)) {
                const places = state.places.map((m, f) => part.has(f) ? stepsTurn(reflection, m) : m);
                const folded = [...state.folded];
                for (const c of line.creases) {
                    if (part.has(this.creases[c].f) !== part.has(this.creases[c].g)) folded[c] = false;
                }
                const area = [...part].reduce((sum, f) => sum + this.areas[f], 0) / this.sheet;
                const isSmall = 2 * part.size <= this.faces.length;
                const moved = isSmall ? part : new Set(this.faces.keys().filter((f) => !part.has(f)));
                states.push({places, folded, moved, from: state, paper: Math.min(area, 1 - area)});
            }
        }
        return states;
    }

    // Ways of unfolding the paper, the best ones first, each one from the folded state to the flat one.
    // A fold made late crosses the previous ones: turning it back straightens their lines. So the fewer
    // lines remain the better, then small parts first.
    search(places) {
        const folded = this.creases.map(({assigned}) => assigned !== 0);
        const start = {places, folded, cost: 0};
        start.lines = this.lines(start);
        const seen = new Set([folded.join()]);
        const complete = [];
        let states = [start], depth = 0;
        while (states.length && performance.now() < this.deadline) {
            const next = states.flatMap((state) => this.unfoldBetter(state, seen, depth));
            // Every way to the flat sheet is worth a try
            complete.push(...next.filter(({lines}) => !lines.length));
            const sorted = next.filter(({lines}) => lines.length).sort((a, b) => a.cost - b.cost);
            // The first way to each state is the best one
            const best = new Map();
            for (const state of sorted) if (!best.has(state.key)) best.set(state.key, state);
            states = [...best.values()].slice(0, STEPS_WIDTH);
            states.forEach(({key}) => seen.add(key));
            depth++;
        }
        complete.sort((a, b) => a.cost - b.cost);
        return complete.slice(0, STEPS_TRIES);
    }

    // States reached from this one which have not more lines, with their cost
    unfoldBetter(state, seen, depth) {
        const states = [];
        if (performance.now() > this.deadline) return states;
        for (const unfolded of this.unfold(state)) {
            const key = unfolded.folded.join();
            if (seen.has(key)) continue;
            const lines = this.lines(unfolded);
            if (lines.length > state.lines.length) continue;
            const cost = state.cost + lines.length + 0.3 * Math.max(1, 6 - depth) * unfolded.paper;
            states.push({...unfolded, key, lines, cost});
        }
        return states;
    }

    // Marks of the creases in each state, from the flat one to the folded one, so that the layers can be
    // piled up. They stay the same from one state to the next, but in the part which is turned if needed.
    findMarks(flat) {
        const path = [];
        for (let state = flat; state; state = state.from) path.unshift(state);
        const marks = [this.creases.map(({assigned}) => assigned)];
        for (const {places, folded, moved} of path.slice(1)) {
            const after = marks[0];
            const attempts = [
                () => false,
                ({f, g}) => moved.has(f) && moved.has(g),
                () => true,
            ];
            let found = null;
            for (const isFree of attempts) {
                const creases = this.creases.map((crease, c) => {
                    if (!folded[c]) return {...crease, mark: 0};
                    return {...crease, mark: isFree(crease) ? null : after[c]};
                });
                found = this.order(places, creases);
                if (found) break;
            }
            if (!found) return null;
            marks.unshift(found);
        }
        return marks;
    }

    order(places, creases) {
        try {
            const order = new LayerOrder(places, creases, this.faces, performance.now() + STEPS_ORDER_TIMEOUT);
            return creases.map((crease) => crease.mark === 0 ? 0 : order.markOf(crease));
        } catch (error) {
            if (!(error instanceof CollapseError)) throw error;
            return null;
        }
    }
}
