// Input and Output
import {Point} from "./Point.js";
import {Segment} from "./Segment.js";
import {Model} from "./Model.js";
import {Face} from "./Face.js";
import {Arrow} from "./Arrow.js";

// JSON.parse reviver for FOLD files: `this` is the object node currently being
// revived, so `is3d` set while visiting 'frame_attributes' is still readable
// on `this` when 'vertices_coords' (a sibling key) is visited next.
function reviverFold(key, value) {
    if (key === 'frame_attributes') {
        this.is3d = value.includes('3D');
        return value;
    } else if (key === 'vertices_coords') {
        if (this.is3d) {
            return value.map((xyz) => new Point(xyz[0], xyz[1], xyz[0], xyz[1], xyz[2]));
        } else {
            return value.map((xy) => new Point(xy[0], xy[1]));
        }
    } else {
        return value;
    }
}

// Line types of the .cp format; any other crease is an auxiliary line, type 4
const CP_ASSIGNMENTS = {1: 'B', 2: 'M', 3: 'V'};
const CP_TYPES = {B: 1, M: 2, V: 3, F: 4};

// The mark when there is one. Otherwise an edge with a single face is a border, and a fold
// in progress gives its side. Once flat (180°) the side is lost: the crease stays auxiliary
// unless it was marked, by hand or while folding (see Command.markFolds).
function cpType(model, segment) {
    const type = CP_TYPES[segment.assignment];
    if (type) return type;
    const faces = Model.incidentFaces(model, segment);
    if (faces.length === 1) return CP_TYPES.B;
    if (faces.length !== 2) return 4;
    const angle = Model.signedDihedralAngle(faces[0], faces[1], segment.p1, segment.p2);
    if (Math.abs(angle) < 1 || Math.abs(angle) > 179) return 4;
    return angle < 0 ? CP_TYPES.M : CP_TYPES.V;
}

function parseCpLine(line) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith('//')) return null;
    const tokens = trimmed.split(/\s+/);
    if (tokens.length < 5) return null;
    const type = Number(tokens[0]);
    const coordinates = tokens.slice(1, 5).map(Number);
    if (!Number.isInteger(type) || coordinates.some((value) => !Number.isFinite(value))) return null;
    const [x1, y1, x2, y2] = coordinates;
    return {type, x1, y1, x2, y2};
}

// Rounded: the intersections of creases carry floating point noise, 200.0000000000001 for 200
function cpNumber(value) {
    const rounded = Number(value.toFixed(8)) + 0; // no -0
    return Number.isInteger(rounded) ? rounded.toFixed(1) : String(rounded);
}

function cpSplitEndpoints(model, segment) {
    const dx = segment.p2.xf - segment.p1.xf;
    const dy = segment.p2.yf - segment.p1.yf;
    const length = Math.hypot(dx, dy);
    if (!length) return [segment.p1, segment.p2];
    const ux = dx / length;
    const uy = dy / length;
    const creases = model.segments.filter((candidate) => candidate.assignment !== 'B');
    const group = [segment];
    const used = new Set([segment]);
    let changed = true;
    while (changed) {
        changed = false;
        for (const candidate of creases) {
            if (used.has(candidate)) continue;
            const cdx = candidate.p2.xf - candidate.p1.xf;
            const cdy = candidate.p2.yf - candidate.p1.yf;
            const candidateLength = Math.hypot(cdx, cdy);
            if (!candidateLength) continue;
            const cross = Math.abs(dx * cdy - dy * cdx) / (length * candidateLength);
            const distance = Math.abs(dx * (candidate.p1.yf - segment.p1.yf)
                - dy * (candidate.p1.xf - segment.p1.xf)) / length;
            if (cross > 1e-6 || distance > 1e-6) continue;
            const connected = group.some((member) => [member.p1, member.p2].includes(candidate.p1)
                || [member.p1, member.p2].includes(candidate.p2));
            if (!connected) continue;
            used.add(candidate);
            group.push(candidate);
            changed = true;
        }
    }
    const start = {point: segment.p1, t: 0};
    const projected = group.flatMap((member) => [member.p1, member.p2]).map((point) => ({
        point,
        t: ux * (point.xf - segment.p1.xf) + uy * (point.yf - segment.p1.yf),
    }));
    const first = projected.reduce((a, b) => a.t < b.t ? a : b, start);
    const last = projected.reduce((a, b) => a.t > b.t ? a : b, start);
    return [first.point, last.point];
}

// Position of a point strictly inside the segment ab, null when it is elsewhere
function cpSegmentRatio(point, a, b, tolerance = 1e-6) {
    const dx = b.xf - a.xf;
    const dy = b.yf - a.yf;
    const length2 = dx * dx + dy * dy;
    if (!length2) return null;
    const t = ((point.xf - a.xf) * dx + (point.yf - a.yf) * dy) / length2;
    if (t <= 1e-9 || t >= 1 - 1e-9) return null;
    const distance = Math.abs(dx * (point.yf - a.yf) - dy * (point.xf - a.xf)) / Math.sqrt(length2);
    return distance <= tolerance ? t : null;
}

// Files are not always precise: a little more than the tolerance of Model.getPoint()
const CP_TOLERANCE = 0.02;

function cpSamePoint(a, b) {
    return Math.abs(a.xf - b.xf) + Math.abs(a.yf - b.yf) < CP_TOLERANCE;
}

// Is the line ab made of segments of the model, from end to end?
function cpIsDrawn(model, a, b) {
    const isOn = (p) => cpSamePoint(p, a) || cpSamePoint(p, b) || cpSegmentRatio(p, a, b, CP_TOLERANCE) !== null;
    const drawn = model.segments.filter((s) => isOn(s.p1) && isOn(s.p2))
        .reduce((sum, s) => sum + Segment.length2d(s), 0);
    return Math.abs(drawn - Point.distance2d(a, b)) < 3 * CP_TOLERANCE;
}

// Points of each straight line of creases, from one end to the other, the longest lines first
function cpLines(creases) {
    const remaining = new Set([...creases].sort((a, b) => Segment.length2d(b) - Segment.length2d(a)));
    const lines = [];
    for (const {p1, p2} of remaining) {
        const isAligned = (p) => Math.abs(Face.distance2dLineToPoint(p1, p2, p)) / Point.distance2d(p1, p2) < CP_TOLERANCE;
        const aligned = [...remaining].filter((s) => isAligned(s.p1) && isAligned(s.p2));
        const points = new Set([p1, p2]);
        for (let size = 0; size < points.size;) {
            size = points.size;
            for (const s of aligned) {
                if (!points.has(s.p1) && !points.has(s.p2)) continue;
                points.add(s.p1).add(s.p2);
                remaining.delete(s);
            }
        }
        const along = (p) => (p.xf - p1.xf) * (p2.xf - p1.xf) + (p.yf - p1.yf) * (p2.yf - p1.yf);
        lines.push([...points].sort((a, b) => along(a) - along(b)));
    }
    const length = (line) => Point.distance2d(line[0], line.at(-1));
    return lines.sort((a, b) => length(b) - length(a));
}

function expandCpFace(model, face) {
    const expanded = [];
    for (let i = 0; i < face.points.length; i++) {
        const a = face.points[i];
        const b = face.points[(i + 1) % face.points.length];
        expanded.push(a);
        const intermediates = model.points.flatMap((point) => {
            const t = cpSegmentRatio(point, a, b);
            return t === null ? [] : [{point, t}];
        }).sort((a, b) => a.t - b.t);
        for (const entry of intermediates) expanded.push(entry.point);
    }
    face.points = expanded.filter((point, i) => i === 0 || point !== expanded[i - 1]);
}

export class ReadWrite {

    static chooseFile() {
        return new Promise((resolve) => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = '.txt,.fold,.cp,text/plain,application/json';
            input.onchange = (e) => {
                resolve(/** @type {HTMLInputElement} */ (e.target).files?.[0] || null);
            };
            input.onabort = () => resolve(null);
            input.oncancel = () => resolve(null);
            input.click();
        });
    }

    static loadModel(command, loaded, format) {
        const keep = {
            labels: command.model.labels,
            textures: command.model.textures,
            lines: command.model.lines,
            snap: command.model.snap,
        };
        Object.assign(command.model, loaded, keep);
        command.reset();
        // No instruction will follow: ask for the 3d buffers of the new model
        command.changed = true;
        ReadWrite.syncCommandArea(command, '');
        return format;
    }

    static isCpText(text) {
        const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/)
            .map((line) => line.trim())
            .filter((line) => line && !line.startsWith('#') && !line.startsWith('//'));
        return lines.length > 0 && /^\d+\s/.test(lines[0]) && lines.some((line) => parseCpLine(line));
    }

    static loadText(command, text) {
        const trimmed = String(text ?? '').replace(/^\uFEFF/, '').trim();
        if (!trimmed) return 'empty';
        let fold = null;
        if (trimmed.startsWith('{')) {
            try {
                fold = ReadWrite.jsonFoldToModel(trimmed);
            } catch {
                fold = null;
            }
        }
        if (fold) return ReadWrite.loadModel(command, fold, 'fold');
        if (ReadWrite.isCpText(trimmed)) {
            const instructions = ReadWrite.cpToInstructions(trimmed);
            if (instructions) {
                ReadWrite.loadScript(command, instructions);
                return 'cp';
            }
            ReadWrite.loadModel(command, ReadWrite.cpToModel(trimmed), 'cp');
            command.commandArea?.addLine?.('// Patron .cp non traduit en instructions : exporter en .cp ou .fold');
            return 'cp';
        }
        ReadWrite.loadScript(command, trimmed);
        return 'script';
    }

    static loadScript(command, text) {
        command.reset();
        const area = command.commandArea;
        command.commandArea = undefined;
        command.command(text);
        command.commandArea = area;
        ReadWrite.syncCommandArea(command, text);
    }

    // Script drawing the pattern: the sheet, one 'by2d' per line of creases with the 'split' giving
    // its ends, then the marks. A face is only split by a line crossing it: null when a crease can't
    // be drawn that way, or when the sheet is not a rectangle.
    static cpToInstructions(text) {
        const pattern = ReadWrite.cpToModel(text);
        const {xMin, yMin, xMax, yMax} = pattern.get2DBounds();
        const round = (value, digits) => Number(value.toFixed(digits));
        const width = round((xMax - xMin) / 2, 6), height = round((yMax - yMin) / 2, 6);
        if (!(width > 0 && height > 0)) return null;
        // 'd' centers the sheet
        pattern.points.forEach((p) => {
            p.xf -= (xMin + xMax) / 2;
            p.yf -= (yMin + yMax) / 2;
        });
        const model = new Model().init(width, height);
        const instructions = [`d ${width} ${height}`];
        const [borders, creases] = [true, false].map((border) =>
            pattern.segments.filter((s) => (s.assignment === 'B') === border));
        if (!model.segments.every((s) => cpIsDrawn({segments: borders}, s.p1, s.p2))
            || !borders.every((s) => model.segments.some((side) => [s.p1, s.p2].every((p) =>
                cpSamePoint(p, side.p1) || cpSamePoint(p, side.p2)
                || cpSegmentRatio(p, side.p1, side.p2, CP_TOLERANCE) !== null)))) return null;
        const find = (point) => model.points.findIndex((p) => cpSamePoint(p, point));
        const carrier = (point) => model.segments.findIndex((s) => cpSegmentRatio(point, s.p1, s.p2, CP_TOLERANCE) !== null);
        // Index of a point of the pattern, added on the segment it lies on if needed
        const locate = (point) => {
            if (find(point) === -1) {
                const i = carrier(point);
                const segment = model.segments[i];
                // Fewer digits move the points enough for the next splits to miss them
                const ratio = round(cpSegmentRatio(point, segment.p1, segment.p2, CP_TOLERANCE), 12);
                model.splitSegmentByRatio2d(segment, ratio);
                instructions.push(`split s${i} ${ratio}`);
            }
            return find(point);
        };
        // A line may need others to be drawn first: go round again as long as something is drawn
        let lines = cpLines(creases);
        for (let drawn = true; drawn;) {
            drawn = false;
            lines = lines.filter((line) => !cpIsDrawn(model, line[0], line.at(-1)));
            for (const line of lines) {
                const reachable = line.filter((p) => find(p) !== -1 || carrier(p) !== -1);
                if (reachable.length < 2 || cpIsDrawn(model, reachable[0], reachable.at(-1))) continue;
                const a = locate(reachable[0]), b = locate(reachable.at(-1));
                const faces = model.faces.length;
                model.splitBy2d(model.points[a], model.points[b]);
                if (model.faces.length === faces) continue;
                instructions.push(`by2d p${a} p${b}`);
                drawn = true;
            }
        }
        if (lines.length) return null;
        // A straight line can hold other points, where its mark changes
        for (const point of new Set(creases.flatMap((s) => [s.p1, s.p2]))) locate(point);
        const marks = {M: [], V: []};
        for (const [i, {p1, p2, assignment}] of model.segments.entries()) {
            if (assignment === 'B') continue;
            const middle = new Point((p1.xf + p2.xf) / 2, (p1.yf + p2.yf) / 2);
            const crease = creases.find((s) => cpSegmentRatio(middle, s.p1, s.p2, CP_TOLERANCE) !== null);
            if (!crease) return null;
            marks[crease.assignment]?.push(`s${i}`);
        }
        if (marks.M.length) instructions.push(`mountain ${marks.M.join(' ')}`);
        if (marks.V.length) instructions.push(`valley ${marks.V.join(' ')}`);
        return instructions.join('\n');
    }

    static cpToModel(text) {
        const model = new Model();
        const lines = String(text).replace(/^\uFEFF/, '').split(/\r?\n/).map(parseCpLine).filter(Boolean);
        if (!lines.length) return model;
        const xs = lines.flatMap((line) => [line.x1, line.x2]);
        const ys = lines.flatMap((line) => [line.y1, line.y2]);
        const min = (values) => values.reduce((a, b) => Math.min(a, b), Infinity);
        const max = (values) => values.reduce((a, b) => Math.max(a, b), -Infinity);
        const xMin = min(xs), yMin = min(ys);
        const ratio = Math.max(max(xs) - xMin, max(ys) - yMin) / 400 || 1;
        // Scaled first, so that addPoint() merges ends that differ only by rounding noise
        // with the same tolerance whatever the size of the file
        const point = (x, y) => {
            const xf = (x - xMin) / ratio - 200, yf = (y - yMin) / ratio - 200;
            return model.addPoint(xf, yf, xf, yf, 0);
        };
        for (const line of lines) {
            const p1 = point(line.x1, line.y1);
            const p2 = point(line.x2, line.y2);
            if (p1 === p2) continue;
            model.addSegment(p1, p2).assignment = CP_ASSIGNMENTS[line.type] ?? 'F';
        }
        ReadWrite.rebuildCpFaces(model);
        return model;
    }

    static rebuildCpFaces(model) {
        const addFace = model.addFace;
        model.addFace = (points) => {
            const existing = model.getFace(points);
            if (existing) return existing;
            const face = new Face(points);
            model.faces.push(face);
            return face;
        };
        try {
            const boundary = model.segments.filter((segment) => segment.assignment === 'B');
            if (boundary.length >= 3) {
                const first = boundary[0];
                const loop = [first.p1, first.p2];
                const used = new Set([first]);
                let current = first.p2;
                while (used.size < boundary.length && current !== loop[0]) {
                    const next = boundary.find((segment) => !used.has(segment)
                        && (segment.p1 === current || segment.p2 === current));
                    if (!next) break;
                    used.add(next);
                    current = next.p1 === current ? next.p2 : next.p1;
                    if (current !== loop[0]) loop.push(current);
                }
                if (current === loop[0] && used.size === boundary.length && loop.length >= 3) {
                    // Counterclockwise, whatever the order of the lines: the front towards the viewer
                    const area = loop.reduce((sum, p, i) => {
                        const next = loop[(i + 1) % loop.length];
                        return sum + p.xf * next.yf - next.xf * p.yf;
                    }, 0);
                    model.addFace(area < 0 ? loop.reverse() : loop);
                }
            }
            for (const segment of model.segments.filter((candidate) => candidate.assignment !== 'B')) {
                const [start, end] = cpSplitEndpoints(model, segment);
                model.splitAllFacesBySegment2d(start, end);
            }
        } finally {
            model.addFace = addFace;
        }
        for (const face of model.faces) expandCpFace(model, face);
    }

    // Push loaded text into the command area: a textarea (tests / old console)
    // is replaced in place; a log panel is cleared then addLine'd. Missing
    // hooks are ignored so a log-only area no longer throws on .textarea.
    static syncCommandArea(command, text) {
        const area = command.commandArea;
        if (!area) return;
        if (area.textarea) {
            let withNl = '';
            if (text !== '') withNl = text.endsWith('\n') ? text : `${text}\n`;
            area.textarea.value = withNl;
            area.textarea.selectionStart = area.textarea.selectionEnd = withNl.length;
            return;
        }
        area.clear?.();
        if (text) area.addLine?.(text);
    }

    // Read with FileReader return text or null
    static async readFileAsText(filename) {
        if (typeof Deno !== "undefined") {
            if (!filename) return null;
            return await Deno.readTextFile(filename);
        }
        const file = await this.chooseFile();
        if (!file) return null;
        return await file.text();
    }

    static async writeFold(model, filename = 'OriSim3d.fold') {
        const json = this.toJSONFold(model);
        if (!filename.endsWith('.fold')) filename = `${filename}.fold`;
        await ReadWrite.saveTextFile(json, filename, 'application/json');
        return json;
    }

    static modelToCp(model) {
        const lines = model.segments.map((segment) => {
            return `${cpType(model, segment)} ${cpNumber(segment.p1.xf)} ${cpNumber(segment.p1.yf)} ${cpNumber(segment.p2.xf)} ${cpNumber(segment.p2.yf)}`;
        });
        return lines.length ? `${lines.join('\n')}\n` : '';
    }

    static async writeCp(model, filename = 'OriSim3d.cp') {
        const text = ReadWrite.modelToCp(model);
        if (!filename.endsWith('.cp')) filename = `${filename}.cp`;
        await ReadWrite.saveTextFile(text, filename, 'text/plain');
        return text;
    }

    // Save text content to disk: a real file under Deno, or a browser download otherwise.
    static async saveTextFile(text, filename, mimeType) {
        if (typeof Deno !== "undefined") {
            await Deno.writeTextFile(filename, text);
            return;
        }
        const data = new Blob([text], {type: mimeType});
        const link = document.createElement("a");
        link.setAttribute("download", filename);
        link.setAttribute("href", globalThis.URL.createObjectURL(data));
        link.click();
    }

    // Face fill color for SVG export: blue tint on the front (normal z > 0),
    // yellow on the back (normal z < 0), lit by a fixed overhead light. Model
    // space only, so the tint reflects the face's own orientation, not the
    // camera's.
    /**
     * @param {{ points: import('./Point.js').Point[] }} face
     */
    static svgFaceFillColor(face) {
        const n = Model.normal(face);
        const front = n[2] > 0;
        const lightLen = Math.hypot(0.1, 0.1, 0.75);
        const directional = (n[0] * 0.1 + n[1] * 0.1 + n[2] * 0.75) / lightLen;
        const lighting = Math.max(0, front ? 0.1 + directional : 0.1 - directional);
        const base = front ? [0x70, 0xAC, 0xF3] : [0xFF, 0xFF, 0x00];
        const channel = (c) => Math.round(Math.min(255, c * lighting)).toString(16).padStart(2, '0');
        return `#${channel(base[0])}${channel(base[1])}${channel(base[2])}`;
    }

    // Average z of a face's points, shifted along the face normal by its offset
    // (the same offset View3d applies per-vertex when rendering), so faces
    // piled up by folding or by the offset command sort correctly here too.
    static svgFaceDepth(face) {
        return Model.layerDepth(face);
    }

    // Pure render of the current xCanvas/yCanvas projection to SVG polygons+lines and their
    // bounds. Shared by writeSVG (single 3D view) and writeDiagrams (one 3D view per step).
    /**
     * @param {import('./Model.js').Model} model
     */
    static buildSVG(model, ...args) {
        const arrows = [args[0] ?? []].flat();
        let xMin = Infinity, yMin = Infinity, xMax = -Infinity, yMax = -Infinity;
        for (const p of model.points) {
            if (p.xCanvas == null || p.yCanvas == null) continue;
            xMin = Math.min(xMin, p.xCanvas);
            yMin = Math.min(yMin, p.yCanvas);
            xMax = Math.max(xMax, p.xCanvas);
            yMax = Math.max(yMax, p.yCanvas);
        }
        for (const arrow of arrows) {
            const arrowBounds = Arrow.bounds(arrow);
            if (!arrowBounds) continue;
            xMin = Math.min(xMin, arrowBounds.xMin);
            yMin = Math.min(yMin, arrowBounds.yMin);
            xMax = Math.max(xMax, arrowBounds.xMax);
            yMax = Math.max(yMax, arrowBounds.yMax);
        }
        if (!Number.isFinite(xMin)) {
            throw new Error('buildSVG: no projected canvas coordinates (set xCanvas/yCanvas first)');
        }
        const pad = 10;
        const width = Math.max(xMax - xMin, 1) + 2 * pad;
        const height = Math.max(yMax - yMin, 1) + 2 * pad;
        const toSvg = (p) => `${(p.xCanvas - xMin + pad).toFixed(2)},${(p.yCanvas - yMin + pad).toFixed(2)}`;
        const faces = [...model.faces].sort((a, b) =>
            ReadWrite.svgFaceDepth(a) - ReadWrite.svgFaceDepth(b));
        const polygons = faces.map((f) => {
            const pts = f.points;
            if (!pts?.length || pts.some(p => p.xCanvas == null || p.yCanvas == null)) return '';
            const points = pts.map(toSvg).join(' ');
            const fill = ReadWrite.svgFaceFillColor(f);
            return `<polygon points="${points}" fill="${fill}" stroke="none"/>`;
        }).filter(Boolean).join('\n  ');
        const lines = model.segments.map((s) => {
            if (s.p1.xCanvas == null || s.p2.xCanvas == null) return '';
            const x1 = (s.p1.xCanvas - xMin + pad).toFixed(2);
            const y1 = (s.p1.yCanvas - yMin + pad).toFixed(2);
            const x2 = (s.p2.xCanvas - xMin + pad).toFixed(2);
            const y2 = (s.p2.yCanvas - yMin + pad).toFixed(2);
            return `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}"/>`;
        }).filter(Boolean).join('\n  ');
        const arrowContent = arrows.map((arrow) => Arrow.svg(arrow)).filter(Boolean).join('\n  ');
        const arrowGroup = arrowContent
            ? `\n  <g transform="translate(${(pad - xMin).toFixed(2)},${(pad - yMin).toFixed(2)})">\n  ${arrowContent}\n  </g>` : '';
        const content = `${polygons}\n  ${lines}${arrowGroup}`;
        return {width, height, content};
    }

    // Export current 3D view as SVG (projected xCanvas, yCanvas faces and edges)
    /**
     * @param {import('./Model.js').Model} model
     * @param {string} [filename]
     */
    static async writeSVG(model, filename = 'OriSim3d.svg', ...args) {
        const {width, height, content} = ReadWrite.buildSVG(model, args[0]);
        const svg = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width.toFixed(2)}" height="${height.toFixed(2)}" viewBox="0 0 ${width.toFixed(2)} ${height.toFixed(2)}" fill="none" stroke="#111" stroke-width="1">
  ${content}
</svg>
`;
        if (!filename.endsWith('.svg')) filename = `${filename}.svg`;
        await ReadWrite.saveTextFile(svg, filename, 'image/svg+xml');
        return svg;
    }

    // Simple orthographic (x,y) -> canvas projection for a model with no live WebGL view,
    // e.g. a step snapshot from Command.steps(). y is flipped (SVG y grows down).
    static projectOrtho(model) {
        for (const p of model.points) {
            p.xCanvas = p.x;
            p.yCanvas = -p.y;
        }
    }

    // Lay out a sequence of Model snapshots as a grid of 3D-view SVG cells, one cell per step:
    // reuses buildSVG (the same renderer as writeSVG) so both stay in sync, including the
    // same front/back blue/yellow face tinting.
    // folds[i] lists the 3d folds to draw as arrows on models[i], see Command.nextFolds().
    /**
     * @param {import('./Model.js').Model[]} models
     * @param {{cols?: number, cellSize?: number, pad?: number, folds?: object[][]}} [options]
     */
    static diagramsToSVG(models, {cols = 4, cellSize = 220, pad = 12, folds = []} = {}) {
        const rows = Math.max(1, Math.ceil(models.length / cols));
        const width = cols * cellSize;
        const height = rows * cellSize;
        const cells = models.map((model, i) => {
            ReadWrite.projectOrtho(model);
            // Arrows keep the same size on the page whatever the scale of the cell
            const {xMin, yMin, xMax, yMax} = model.get3DBounds();
            const unit = Math.max(xMax - xMin, yMax - yMin, 1) / (cellSize - 2 * pad);
            const arrows = (folds[i] ?? []).map((fold) => Arrow.project(fold, (p) => ({x: p.x, y: -p.y, z: p.z}),
                {width: 1.5 * unit, headLength: 12 * unit, headWidth: 9 * unit}))
                // Seen edge-on, a small move would only leave an arrow head
                .filter((a) => Math.hypot(a.x2 - a.x1, a.y2 - a.y1) > a.headLength);
            const {width: w, height: h, content} = ReadWrite.buildSVG(model, arrows);
            const scale = (cellSize - 2 * pad) / Math.max(w, h);
            const col = i % cols, row = Math.floor(i / cols);
            const ox = col * cellSize + (cellSize - w * scale) / 2;
            const oy = row * cellSize + (cellSize - h * scale) / 2;
            const label = `<text x="${col * cellSize + 4}" y="${row * cellSize + 16}" font-size="12" stroke="none" fill="#333">${i + 1}</text>`;
            return `<g transform="translate(${ox.toFixed(2)},${oy.toFixed(2)}) scale(${scale.toFixed(4)})" stroke-width="${(1 / scale).toFixed(3)}">\n    ${content}\n  </g>\n  ${label}`;
        }).join('\n  ');
        return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" fill="none" stroke="#111" stroke-width="1">
  ${cells}
</svg>
`;
    }

    // Export a sequence of Model snapshots (one per folding instruction) as a single SVG:
    // one 3D-view diagram per step, the same rendering writeSVG uses for the live view.
    static async writeDiagrams(models, filename = 'OriSim3d-diagrams.svg', folds = []) {
        const svg = ReadWrite.diagramsToSVG(models, {folds});
        if (!filename.endsWith('.svg')) filename = `${filename}.svg`;
        await ReadWrite.saveTextFile(svg, filename, 'image/svg+xml');
        return svg;
    }

    static toJSONFold(model) {
        const points = model.points;
        const is3d = points.some((p) => p.z !== 0);
        const vertices_coords = [];
        points.forEach((p) => {
            vertices_coords.push(is3d ? [p.x, p.y, p.z] : [p.xf, p.yf]);
        })
        const segments = model.segments;
        const edges_vertices = [];
        segments.forEach((s) => {
            const indexes = [points.indexOf(s.p1), points.indexOf(s.p2)]
            edges_vertices.push(indexes);
        });
        const edges_assignment = [];
        segments.forEach((s) => {
            if (s.assignment && s.assignment !== 'U') {
                edges_assignment.push(s.assignment);
                return;
            }
            const faces = model.searchFacesWithAB(s.p1, s.p2);
            if (faces.length !== 2) {
                edges_assignment.push(faces.length === 1 ? "B" : "F");
                return;
            }
            // Only a folded (3D) model carries real dihedral-angle information;
            // a flat crease pattern has all faces coplanar, so it's always "F".
            if (!is3d) {
                edges_assignment.push("F");
                return;
            }
            const angle = Model.signedDihedralAngle(faces[0], faces[1], s.p1, s.p2);
            if (Math.abs(angle) < 1) {
                edges_assignment.push("F");
            } else {
                edges_assignment.push(angle < 0 ? "M" : "V");
            }
        });
        const faces = model.faces;
        const faces_vertices = [];
        faces.forEach((f) => {
            const indexes = [];
            f.points.forEach((p) => {
                indexes.push(points.indexOf(p));
            });
            faces_vertices.push(indexes);
        });
        const faces_edges = [];
        faces.forEach((f) => {
            const indexes = [];
            const len = f.points.length;
            for (let i = 0; i < len; i++) {
                const p1 = f.points[i];
                const p2 = f.points[(i + 1) % len];
                const edgeIndex = segments.findIndex((s) => (s.p1 === p1 && s.p2 === p2) || (s.p1 === p2 && s.p2 === p1));
                if (edgeIndex !== -1) {
                    indexes.push(edgeIndex);
                }
            }
            faces_edges.push(indexes);
        });
        const FOLD = {
            file_spec: 1.1,
            file_creator: "OriSim3D",
            file_classes: ["singleModel"],
            frame_classes: ["creasePattern"],
            ...(is3d && {frame_attributes: ["3D"]}),
            vertices_coords: vertices_coords,
            edges_vertices: edges_vertices,
            edges_assignment: edges_assignment,
            faces_vertices: faces_vertices,
            faces_edges: faces_edges
        };
        let json = JSON.stringify(FOLD, undefined, 2);

        // Cosmetic
        let reg = /\[\s*(-?\d+),\s*(-?\d+)\s*]/mg;
        json = json.replaceAll(reg, (_match, g1, g2) => `[${g1},${g2}]`);
        reg = /\[\s*-?\d+(?:\s*,\s*-?\d+)*\s*]/g;
        // More cosmetics
        json = json.replaceAll(reg, (match) => {
            return match.replaceAll(/\s*/g, '');
        });

        return json;
    }

// Read fold and return model
    static jsonFoldToModel(json) {
        const fold = JSON.parse(json, reviverFold);
        const model = new Model();
        model.points = fold.vertices_coords;
        // Valid FOLD crease assignments; anything else (or missing) stays 'U' unassigned
        const VALID_ASSIGNMENTS = new Set(['M', 'V', 'B', 'F', 'U']);
        model.segments = fold.edges_vertices.map((edge, i) => {
            const segment = new Segment(model.points[edge[0]], model.points[edge[1]]);
            const assignment = fold.edges_assignment?.[i]?.toUpperCase?.();
            if (assignment && VALID_ASSIGNMENTS.has(assignment)) segment.assignment = assignment;
            return segment;
        });
        model.faces = fold.faces_vertices.map((face) => {
            return new Face(face.map((index) => model.points[index]));
        });
        // Rescale crease-pattern coords to roughly [-200, 200]
        const {xMin, yMin, xMax, yMax} = model.get2DBounds();
        const width = xMax - xMin;
        const height = yMax - yMin;
        const ratio = Math.max(width, height) / 400 || 1;
        const is3d = !!(fold.is3d || (Array.isArray(fold.frame_attributes) && fold.frame_attributes.includes('3D')));
        model.points.forEach((p) => {
            const xf = (p.xf - xMin) / ratio - 200;
            const yf = (p.yf - yMin) / ratio - 200;
            if (is3d) {
                p.x = (p.x - xMin) / ratio - 200;
                p.y = (p.y - yMin) / ratio - 200;
                p.z = p.z / ratio;
                p.xf = xf;
                p.yf = yf;
            } else {
                p.xf = xf;
                p.yf = yf;
                p.x = xf;
                p.y = yf;
                p.z = 0;
            }
        });

        return model;
    }

    static async writeFile(text, filename = 'OriSim3d.txt') {
        if (!filename.endsWith('.txt')) filename = `${filename}.txt`;
        await ReadWrite.saveTextFile(text, filename, 'text/plain');
    }

}

// 135
