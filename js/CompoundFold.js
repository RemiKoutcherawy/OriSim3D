// The folds of the books that move several creases at once, on a paper already folded flat: reverse,
// crimp, squash, swivel, petal and rabbit ear. Each one cuts the paper, then says how its pieces are
// reflected in the plane of the folded paper. The marks, the layers and the motion follow from there.
import {Model} from './Model.js';
import {Point} from './Point.js';
import {Segment} from './Segment.js';
import {Collapse, COLLAPSE_TIMEOUT, CollapseError, COLLAPSE_IDENTITY, collapsePlace, collapseReflect, collapseSide, collapseDistance} from './Collapse.js';

// Distance under which a point is on a line
const COMPOUND_LINE = 0.5;
// Paper adjusted by hand is never quite flat: distance and angle accepted, the fold puts it back in place
const COMPOUND_FLAT = 40;
const COMPOUND_ANGLE = 20;
// Stretch accepted to hold still all the paper that does not fold, 0.01 for 1 %
const COMPOUND_STRAIN = 0.01;

// The placement n followed by m
function compoundThen(n, m) {
    return [m[0] * n[0] + m[1] * n[3], m[0] * n[1] + m[1] * n[4], m[0] * n[2] + m[1] * n[5] + m[2],
        m[3] * n[0] + m[4] * n[3], m[3] * n[1] + m[4] * n[4], m[3] * n[2] + m[4] * n[5] + m[5]];
}

function compoundInverse([a, b, c, d, e, f]) {
    // The matrix of an isometry: its transpose is its inverse
    return [a, d, -a * c - d * f, b, e, -b * c - e * f];
}

function compoundCenter(points) {
    const sum = points.reduce((s, p) => ({xf: s.xf + p.xf, yf: s.yf + p.yf}), {xf: 0, yf: 0});
    return {xf: sum.xf / points.length, yf: sum.yf / points.length};
}

function compoundInside(p, ...corners) {
    const signs = corners.map((q, i) => Math.sign(collapseDistance(q, corners[(i + 1) % corners.length], p)));
    return signs.every((s) => s === signs[0]);
}

function compoundShut(places, f, g) {
    return collapseSide(places[f]) !== collapseSide(places[g]);
}

function compoundTurned(front, [i, j]) {
    return front > 0 ? [i, j] : [j, i];
}

function compoundUp(heights, i, j) {
    return heights[i] > heights[j] ? [i, j] : [j, i];
}

// Second point of the line from o halfway between the directions of a and b
function compoundBisector(o, a, b) {
    const [u, v] = [a, b].map((p) => {
        const length = Math.hypot(p.xf - o.xf, p.yf - o.yf);
        if (length < COMPOUND_LINE) throw new CollapseError('deux points du pli sont confondus');
        return {xf: (p.xf - o.xf) / length, yf: (p.yf - o.yf) / length};
    });
    const d = {xf: u.xf + v.xf, yf: u.yf + v.yf}, length = Math.hypot(d.xf, d.yf);
    if (length < 1e-3) throw new CollapseError('les deux directions du pli sont opposées');
    return {xf: o.xf + 100 * d.xf / length, yf: o.yf + 100 * d.yf / length};
}

export class CompoundFold extends Collapse {
    // `name` is one of COMPOUND_FOLDS, `points` its arguments. The model is only changed when `error` is null.
    constructor(model, name, points) {
        super(model, {name, points});
    }

    prepare(model, {name, points}) {
        const deadline = performance.now() + COLLAPSE_TIMEOUT, json = model.serialize(), {state} = model;
        const ids = points.map((p) => model.points.indexOf(p));
        try {
            this.model = model;
            this.readPaper();
            // Reflections of the pieces that move, in the plane of the folded paper, and pairs of faces [above, below]
            this.moves = new Map();
            this.isOpening = false;
            this.known = [];
            COMPOUND_FOLDS[name].fold(this, points);
            if (!this.moves.size) throw new CollapseError('rien à plier');
            this.settle(deadline);
        } catch (error) {
            Object.assign(model, Model.deserialize(json));
            model.state = state;
            points.splice(0, points.length, ...ids.map((i) => model.points[i]));
            // The angle of the line decides: a tip only goes one of the two ways
            const {other} = COMPOUND_FOLDS[name];
            if (error instanceof CollapseError && other && error.message.startsWith('aucun empilement')) {
                throw new CollapseError(`la pointe ne peut pas aller de ce côté avec cette ligne, essayer ${other}`);
            }
            throw error;
        }
    }

    // Placement of each face in the folded paper, seen from the front, and its height towards the viewer
    readPaper() {
        const {faces, segments} = this.model;
        const isForward = Model.facing(faces[0]) > 0;
        this.places = new Map([[faces[0], isForward ? COLLAPSE_IDENTITY : [-1, 0, 0, 0, 1, 0]]]);
        const creases = segments.map((segment) => ({segment, sides: Model.incidentFaces(this.model, segment)}))
            .filter(({sides}) => sides.length === 2);
        const queue = [faces[0]];
        for (const face of queue) this.placeAdjacent(face, creases, queue);
        this.heights = new Map(faces.map((face) => [face, face.offset * collapseSide(this.places.get(face))]));
    }

    placeAdjacent(face, creases, queue) {
        for (const {segment, sides} of creases) {
            if (!sides.includes(face)) continue;
            const other = sides[0] === face ? sides[1] : sides[0];
            if (this.places.has(other)) continue;
            const angle = Math.abs(this.model.foldAngle(segment));
            if (angle > COMPOUND_ANGLE && angle < 180 - COMPOUND_ANGLE) throw new CollapseError('le papier doit être plié à plat');
            const place = this.places.get(face);
            this.places.set(other, angle > 90 ? collapseReflect(place, segment.p1, segment.p2) : place);
            queue.push(other);
        }
    }

    // Place of a point in the folded paper
    at(point, face = this.facesAt(point)[0]) {
        return collapsePlace(this.places.get(face), point);
    }

    facesAt(point) {
        return this.model.faces.filter((face) => face.points.includes(point));
    }

    polygon(face) {
        return face.points.map((p) => this.at(p, face));
    }

    // Cut a face along a line of the folded paper, and return its pieces
    cut(face, [a, b]) {
        const back = compoundInverse(this.places.get(face)), count = this.model.faces.length;
        this.model.splitFaceByLine2d(face, collapsePlace(back, a), collapsePlace(back, b));
        const pieces = [face, ...this.model.faces.slice(count)];
        for (const piece of pieces) {
            this.places.set(piece, this.places.get(face));
            this.heights.set(piece, this.heights.get(face));
            if (this.moves.has(face)) this.moves.set(piece, this.moves.get(face));
        }
        return pieces;
    }

    // Edges of a face with the face on the other side, undefined on a border
    edges(face) {
        return face.points.map((p, i, points) => {
            const q = points[(i + 1) % points.length];
            const other = Model.incidentFaces(this.model, this.model.getSegment(p, q)).find((f) => f !== face);
            return {ends: [this.at(p, face), this.at(q, face)], other};
        });
    }

    isClosed(face, other) {
        return collapseSide(this.places.get(face)) !== collapseSide(this.places.get(other));
    }

    // Paper reached from `faces` on the side of the line where `tip` is, cut along the line.
    // `isOpen` keeps to the paper joined without a closed crease.
    beyond(faces, line, tip, isOpen = false) {
        const side = Math.sign(collapseDistance(...line, tip));
        const distance = (p) => side * collapseDistance(...line, p);
        const found = new Set(), seen = new Set(), queue = [...faces];
        for (const face of queue) {
            if (seen.has(face)) continue;
            for (const piece of this.cut(face, line)) {
                seen.add(piece);
                this.reachPiece(piece, distance, found, queue, isOpen);
            }
        }
        return [...found];
    }

    reachPiece(piece, distance, found, queue, isOpen) {
        if (distance(compoundCenter(this.polygon(piece))) <= 0) return;
        found.add(piece);
        for (const {ends, other} of this.edges(piece)) {
            if (!other || ends.every((p) => distance(p) < COMPOUND_LINE)) continue;
            if (!(isOpen && this.isClosed(piece, other))) queue.push(other);
        }
    }

    // Reflect the pieces across a line of the folded paper, before the reflections they already have
    reflect(faces, line) {
        const mirror = collapseReflect(COLLAPSE_IDENTITY, ...line);
        for (const face of faces) this.moves.set(face, compoundThen(mirror, this.moves.get(face) ?? COLLAPSE_IDENTITY));
    }

    // The tip of a flap goes between its layers, or around them: the front half of the layers says
    // [still, moved] from front to back when it goes inside, the back half says the opposite
    reverse(line, tip, isInside) {
        const faces = this.facesAt(tip), place = this.at(tip);
        if (Math.abs(collapseDistance(...line, place)) < COMPOUND_LINE) throw new CollapseError('la pointe est sur la ligne de pli');
        const moved = this.beyond(faces, line, place), isMoved = new Set(moved);
        const along = (p) => ((p.xf - line[0].xf) * (line[1].xf - line[0].xf) + (p.yf - line[0].yf) * (line[1].yf - line[0].yf))
            / Math.hypot(line[1].xf - line[0].xf, line[1].yf - line[0].yf);
        const creases = moved.flatMap((face) => this.edges(face)
            .filter(({ends, other}) => other && !isMoved.has(other) && ends.every((p) => Math.abs(collapseDistance(...line, p)) < COMPOUND_LINE))
            .map(({ends, other}) => ({face, other, height: this.heights.get(other), ends: ends.map(along).sort((a, b) => a - b)})));
        for (const crease of creases) {
            const others = creases.filter((c) => c !== crease
                && Math.min(c.ends[1], crease.ends[1]) - Math.max(c.ends[0], crease.ends[0]) > COMPOUND_LINE);
            const front = others.filter(({height}) => height > crease.height).length;
            if (2 * front === others.length) throw new CollapseError('il faut un rabat à deux couches');
            this.known.push((2 * front < others.length) === isInside ? [crease.other, crease.face] : [crease.face, crease.other]);
        }
        this.reflect(moved, line);
        this.isOpening = true;
    }

    // Open the flap whose folded edge goes from `apex` to `tip`, and flatten it with this edge along `landing`.
    // The front layer folds along the line from `apex` to `hinge`.
    squash(apex, hinge, tip, landing) {
        const o = this.at(apex), h = this.at(hinge), t = this.at(tip), l = this.at(landing);
        const faces = this.facesAt(tip).filter((face) => this.edges(face).some(({ends, other}) => other && this.isClosed(face, other)
            && ends.every((p) => Math.abs(collapseDistance(o, t, p)) < COMPOUND_LINE)));
        if (faces.length !== 2) throw new CollapseError('le bord du rabat, du sommet à la pointe, doit être plié');
        const [front, back] = faces.sort((a, b) => this.heights.get(b) - this.heights.get(a));
        const mirror = collapseReflect(COLLAPSE_IDENTITY, o, h);
        const backLine = [o, compoundBisector(o, t, l)];
        const landed = [o, compoundBisector(o, collapsePlace(mirror, t), l)];
        const frontLine = landed.map((p) => collapsePlace(mirror, p));
        const backTip = this.beyond([back], backLine, t, true);
        const frontTip = this.beyond([front], frontLine, t, true);
        const isTip = new Set(frontTip);
        const rest = this.facesAt(apex).filter((face) => !isTip.has(face) && frontTip.some((piece) =>
            this.edges(piece).some(({other}) => other === face)) && !this.isClosed(face, frontTip[0]));
        const middle = this.beyond(rest, [o, h], t, true).filter((face) => !isTip.has(face));
        this.reflect(backTip, backLine);
        this.reflect(frontTip, landed);
        this.reflect([...frontTip, ...middle], [o, h]);
    }

    // Raise the front layer of `tip` towards `apex`, its two sides going to the middle
    petal(tip, apex) {
        const t = this.at(tip), o = this.at(apex);
        const layers = this.facesAt(tip).sort((a, b) => this.heights.get(b) - this.heights.get(a));
        const front = new Set([layers[0]]);
        for (const face of front) {
            for (const {ends, other} of this.edges(face)) {
                const isAtTip = ends.some((p) => Math.hypot(p.xf - t.xf, p.yf - t.yf) < COMPOUND_LINE);
                if (other && isAtTip && !this.isClosed(face, other)) front.add(other);
            }
        }
        const corners = [...front].flatMap((face) => face.points.filter((p, i, points) =>
            points.at(i - 1) === tip || points[(i + 1) % points.length] === tip).map((point) => ({point, p: this.at(point, face)})));
        const bends = corners.map(({point, p}) => ({point, p, sin: collapseDistance(t, o, p) / Math.hypot(p.xf - t.xf, p.yf - t.yf)}))
            .sort((a, b) => a.sin - b.sin);
        const sides = [bends[0], bends.at(-1)];
        if (sides[0].sin > -0.01 || sides[1].sin < 0.01) throw new CollapseError('la pointe doit avoir un côté de chaque part du milieu');
        const isFront = (face) => this.places.get(face).every((v, i) => Math.abs(v - this.places.get(layers[0])[i]) < 0.01);
        const ends = [], wings = [];
        for (const {point, p} of sides) {
            const line = [t, compoundBisector(t, p, o)];
            const wing = this.beyond(this.facesAt(point).filter(isFront), line, p);
            const on = wing.flatMap((face) => this.polygon(face)).filter((q) => Math.abs(collapseDistance(...line, q)) < COMPOUND_LINE);
            ends.push(on.reduce((far, q) => Math.hypot(q.xf - t.xf, q.yf - t.yf) > Math.hypot(far.xf - t.xf, far.yf - t.yf) ? q : far, t));
            wings.push({wing, line});
        }
        const isWing = new Set(wings.flatMap(({wing}) => wing));
        const middle = this.facesAt(tip).filter((face) => !isWing.has(face) && isFront(face));
        const kite = this.beyond(middle, ends, t, true).filter((face) => !isWing.has(face));
        this.reflect(kite, ends);
        const isKite = new Set(kite);
        for (const {wing, line} of wings) {
            // The part of the wing held by the kite goes up with it, the part behind stays below
            const upper = new Set(wing.filter((face) => this.edges(face).some(({other}) => isKite.has(other))));
            for (const face of upper) {
                this.edges(face).forEach(({other}) => { if (wing.includes(other) && !this.isClosed(face, other)) upper.add(other); });
            }
            this.reflect([...upper], ends);
            this.reflect(wing, line);
        }
    }

    // Bring the sides ca and cb of a corner on ab: the corner c stands up, then lies towards b
    rabbitEar(a, b, c) {
        const [pa, pb, pc] = [a, b, c].map((p) => this.at(p));
        const length = (p, q) => Math.hypot(p.xf - q.xf, p.yf - q.yf);
        const [la, lb, lc] = [length(pb, pc), length(pc, pa), length(pa, pb)], sum = la + lb + lc;
        if (Math.abs(collapseDistance(pa, pb, pc)) < COMPOUND_LINE) throw new CollapseError('il faut un triangle');
        const center = {xf: (la * pa.xf + lb * pb.xf + lc * pc.xf) / sum, yf: (la * pa.yf + lb * pb.yf + lc * pc.yf) / sum};
        const k = (sum / 2 - lb) / la;
        const foot = {xf: pb.xf + k * (pc.xf - pb.xf), yf: pb.yf + k * (pc.yf - pb.yf)};
        const {model} = this;
        const whole = model.faces.find((face) => [a, b, c].every((p) => face.points.includes(p)));
        if (whole) this.cutWholeEar(whole, a, b, c, center, foot);
        const lines = [[pa, center], [pb, center], [pc, center], [center, foot]];
        let faces = this.beyond(this.facesAt(c), [pa, pb], pc);
        if (!whole) faces = this.cutEarLines(faces, lines);
        for (const face of faces) this.reflectEarFace(face, pa, pb, pc, center, foot);
    }

    cutWholeEar(whole, a, b, c, center, foot) {
        const {model} = this;
        const place = this.places.get(whole), back = compoundInverse(place), height = this.heights.get(whole);
        const [i, e] = [center, foot].map((p) => collapsePlace(back, p)), count = model.faces.length;
        model.splitByPath2d(a, b, [new Point(i.xf, i.yf)]);
        const middle = model.getPoint(i.xf, i.yf);
        model.splitByPath2d(c, middle, []);
        if (!model.getPoint(e.xf, e.yf)) {
            const side = model.segments.find(({p1, p2}) => Segment.distance2d(p1.xf, p1.yf, p2.xf, p2.yf, e.xf, e.yf) < 0.01);
            if (side) model.splitSegmentOnPoint2d(side, e);
        }
        const end = model.getPoint(e.xf, e.yf);
        if (end) model.splitByPath2d(middle, end, []);
        for (const face of model.faces.slice(count)) {
            this.places.set(face, place);
            this.heights.set(face, height);
        }
    }

    cutEarLines(faces, lines) {
        let pieces = faces;
        for (const line of lines) pieces = pieces.flatMap((face) => this.cut(face, line));
        return pieces;
    }

    reflectEarFace(face, pa, pb, pc, center, foot) {
        const p = compoundCenter(this.polygon(face));
        if (compoundInside(p, pa, center, pc)) this.reflect([face], [pa, center]);
        else if (compoundInside(p, pb, foot, center)) this.reflect([face], [pb, center]);
        else if (compoundInside(p, center, foot, pc)) {
            this.reflect([face], [pb, center]);
            this.reflect([face], [center, foot]);
        } else if (!compoundInside(p, pa, pb, center)) throw new CollapseError('du papier dépasse du triangle');
    }

    // Final places, layers and motion, once the pieces and their reflections are known
    settle(deadline) {
        const {model} = this;
        this.points = model.points;
        this.faces = model.faces;
        const area = (face) => Math.abs(this.polygon(face).reduce((sum, p, i, points) => {
            const q = points[(i + 1) % points.length];
            return sum + p.xf * q.yf - p.yf * q.xf;
        }, 0));
        const stills = this.faces.filter((face) => !this.moves.has(face));
        if (!stills.length) throw new CollapseError('tout le papier se plie, rien ne le tient');
        const still = stills.slice(1).reduce((max, face) => area(face) > area(max) ? face : max, stills[0]);
        this.still = this.faces.indexOf(still);
        this.laySheet();
        // From the plane of the folded paper to the pattern of the still face, the frame of Collapse
        const back = compoundInverse(this.places.get(still)), front = collapseSide(this.places.get(still));
        const before = this.faces.map((face) => compoundThen(this.places.get(face), back));
        const after = this.faces.map((face) => compoundThen(compoundThen(this.places.get(face), this.moves.get(face) ?? COLLAPSE_IDENTITY), back));
        const heights = this.faces.map((face) => this.heights.get(face));
        const index = new Map(this.points.map((p, i) => [p, i])), faceIndex = new Map(this.faces.map((face, i) => [face, i]));
        this.checkPlaces(before, after);
        const creases = this.readCreases(model, before, after, heights, index, faceIndex, front);
        const isStill = this.faces.map((face) => !this.moves.has(face));
        this.places = after;
        this.creases = creases;
        this.prepareCompoundMotion(creases, index, deadline, heights, front, isStill, faceIndex);
        this.startX = this.readPositions(heights.map((height) => (height - heights[this.still]) * front));
    }

    readCreases(model, before, after, heights, index, faceIndex, front) {
        const creases = [];
        this.segments = [];
        for (const segment of model.segments) {
            const [f, g] = Model.incidentFaces(model, segment).map((face) => faceIndex.get(face));
            if (g === undefined) continue;
            const {p1, p2, assignment} = segment;
            // Same rule as Model.checkAssignments(), then the mark when both layers are at the same height
            const gap = (heights[g] - heights[f]) * collapseSide(before[f]) * front;
            let sign = assignment === 'M' ? -1 : 1;
            if (Math.abs(gap) > 1e-6) sign = Math.sign(gap);
            const isFolded = compoundShut(after, f, g);
            creases.push({a: p1, b: p2, ia: index.get(p1), ib: index.get(p2), f, g, rank: 0,
                angle: isFolded ? Math.PI : 0, isFree: isFolded, from: compoundShut(before, f, g) ? sign * Math.PI : 0});
            this.segments.push(segment);
        }
        return creases;
    }

    currentLayers(isStill, heights, front) {
        const current = [];
        for (let i = 0; i < this.faces.length; i++) {
            for (let j = i + 1; j < this.faces.length; j++) {
                if (isStill[i] && isStill[j] && Math.abs(heights[i] - heights[j]) > 1e-6) {
                    current.push(compoundTurned(front, compoundUp(heights, i, j)));
                }
            }
        }
        return current;
    }

    preferLayer(i, j, isStill, heights, front) {
        const isUp = isStill[i] !== isStill[j] ? isStill[j] : heights[i] >= heights[j];
        return isUp === front > 0 ? 1 : -1;
    }

    prepareCompoundMotion(creases, index, deadline, heights, front, isStill, faceIndex) {
        // Heights are given towards the viewer, the layers along the still face
        const asked = this.known.map((pair) => compoundTurned(front, pair.map((face) => faceIndex.get(face))));
        const current = this.currentLayers(isStill, heights, front);
        // By default the paper that moves lands in front, and the other layers keep their order
        const prefer = (i, j) => this.preferLayer(i, j, isStill, heights, front);
        // The layers that don't move keep their order. When it was already impossible, only their marks count.
        try {
            this.prepareMotion(creases, index, deadline, [...asked, ...current], prefer);
        } catch (error) {
            if (!(error instanceof CollapseError)) throw error;
            this.freeStillCreases(creases, isStill);
            this.prepareMotion(creases, index, deadline, asked, prefer);
        }
    }

    freeStillCreases(creases, isStill) {
        creases.forEach((crease, i) => {
            const {assignment} = this.segments[i], isMarked = assignment === 'M' || assignment === 'V';
            if (!crease.angle || !crease.from || !isMarked || !isStill[crease.f] || !isStill[crease.g]) return;
            crease.isFree = false;
            crease.angle = assignment === 'V' ? Math.PI : -Math.PI;
        });
    }

    // Each point must land at the same place with all its faces, and start where the paper is
    checkPlaces(before, after) {
        const places = new Map();
        this.faces.forEach((face, f) => face.points.forEach((p) => {
            const from = collapsePlace(before[f], p), to = collapsePlace(after[f], p);
            const [x, y, z] = this.toSheet(from.xf, from.yf, 0);
            if (Math.hypot(p.x - x, p.y - y, p.z - z) > COMPOUND_FLAT * this.model.scale) throw new CollapseError('le papier doit être plié à plat');
            const other = places.get(p);
            if (other && Math.hypot(other.xf - to.xf, other.yf - to.yf) > 1) throw new CollapseError('ces plis ne se referment pas à plat');
            places.set(p, to);
        }));
    }

    // Positions of the points now. The layers are set slightly apart, or nothing would tell which way to open.
    readPositions(heights) {
        return new Float64Array(this.points.flatMap((p) => {
            const layers = heights.filter((_, f) => this.faces[f].points.includes(p));
            const [x, y, z] = this.fromSheet(p);
            return [x, y, z + layers.reduce((sum, height) => sum + height, 0) / (layers.length || 1)];
        }));
    }

    // The paper that does not fold stays in place when it can. Otherwise only the still face is held: in a
    // reverse fold the layers have to open, or the tip would go through them.
    travel() {
        if (this.keys) return;
        if (this.isOpening) {
            super.travel();
            return;
        }
        const {fixed} = this, start = this.startX, index = new Map(this.points.map((p, i) => [p, i]));
        const held = new Set(this.faces.filter((face) => !this.moves.has(face)).flatMap((face) => face.points.map((p) => index.get(p))));
        const isInPlace = (i) => Math.hypot(...[0, 1, 2].map((c) => start[3 * i + c] - this.goal[3 * i + c])) < 1;
        this.fixed = [...new Set([...fixed, ...[...held].filter(isInPlace)])];
        super.travel();
        // Halfway between two positions too: the paper must not jump from one to the other
        const strain = this.keys.slice(1).reduce((max, x, k) =>
            Math.max(max, this.mesh.strain(x.map((v, i) => (v + this.keys[k][i]) / 2))), this.strain);
        if (strain <= COMPOUND_STRAIN) return;
        this.fixed = fixed;
        this.keys = null;
        this.strain = this.spent = 0;
        this.mesh.hinges.forEach((hinge) => { hinge.turned = hinge.from; });
        super.travel();
    }

    startStep() {
        return {x: this.startX, angles: this.mesh.hinges.map(({from}) => from)};
    }

    stack() {
        super.stack();
        this.segments.forEach((segment, i) => {
            const {angle, from} = this.creases[i];
            if (angle) segment.assignment = angle > 0 ? 'V' : 'M';
            else if (from) segment.assignment = 'U';
        });
    }
}

// Arguments and pieces of each fold. A line is given by two points of the folded paper.
export const COMPOUND_FOLDS = {
    reverseInside: {usage: 'ligne: 2 points, pointe', count: 3, other: 'reverseOutside', fold: (f, [a, b, tip]) => f.reverse([f.at(a), f.at(b)], tip, true)},
    reverseOutside: {usage: 'ligne: 2 points, pointe', count: 3, other: 'reverseInside', fold: (f, [a, b, tip]) => f.reverse([f.at(a), f.at(b)], tip, false)},
    crimpFold: {usage: '1re ligne: 2 points, 2e ligne: 2 points, pointe', count: 5, fold: (f, [a, b, c, d, tip]) => {
        const lines = [[f.at(a), f.at(b)], [f.at(c), f.at(d)]];
        // Cut first: the pieces of the first line are then the final ones
        f.beyond(f.facesAt(tip), lines[1], f.at(tip));
        lines.forEach((line) => f.reverse(line, tip, true));
    }},
    squashFold: {usage: 'sommet, charnière, pointe', count: 3, fold: (f, [apex, hinge, tip]) => f.squash(apex, hinge, tip, hinge)},
    swivelFold: {usage: 'sommet, charnière, pointe, arrivée', count: 4, fold: (f, points) => f.squash(...points)},
    petalFold: {usage: 'pointe, sommet', count: 2, fold: (f, [tip, apex]) => f.petal(tip, apex)},
    rabbitEar: {usage: 'base: 2 points, oreille', count: 3, fold: (f, points) => f.rabbitEar(...points)},
};
