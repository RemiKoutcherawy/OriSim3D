import {ReadWrite} from "../js/ReadWrite.js";
import {Model} from "../js/Model.js";
import {Point} from "../js/Point.js";
import {Segment} from "../js/Segment.js";
import {Face} from "../js/Face.js";
import {Command} from "../js/Command.js";
import { describe, it } from "node:test";
import { assertEquals } from "@std/assert";

describe("ReadWrite", () => {

    it('readFileAsText', async () => {
        const text = await ReadWrite.readFileAsText('models/box.fold');
        if (text) assertEquals((text as string).length, 4322, "writeFold should be tested");
    });
    it('writeFold', async () => {
        const model = new Model().init(200, 200);
        const filename = 'test/test.fold';
        const json = await ReadWrite.writeFold(model, filename);
        assertEquals(json.length > 0, true, "writeFold should be tested");
        await Deno.remove(filename);
    });

    it('consistency toJSONFold / jsonFoldToModel', () => {
        const model = new Model();
        model.init(200, 200);
        const originalPoints = [...model.points];
        const json = ReadWrite.toJSONFold(model);
        // ToJSONFold must not mutate model
        assertEquals(model.points.length, 4, "Model points count unchanged");
        assertEquals(model.points[0], originalPoints[0], "Point instances unchanged");

        const parsedFold = JSON.parse(json);
        assertEquals(parsedFold.faces_vertices, [[0, 1, 2, 3]]);
        assertEquals(parsedFold.faces_edges, [[0, 1, 2, 3]]);

        const model2 = ReadWrite.jsonFoldToModel(json);
        assertEquals(model.points.length, model2.points.length, "Points length should be equal");
        assertEquals(model.segments.length, model2.segments.length, "Segments length should be equal");
        assertEquals(model.faces.length, model2.faces.length, "Faces length should be equal");
        assertEquals(model2.points[0] instanceof Point, true, "jsonFoldToModel should keep Point instances");
    });

    it('loadText script fold and empty', () => {
        const model = new Model().init(200, 200);
        model.labels = false;
        const command = new Command(model);
        const area = {textarea: {value: 'old', selectionStart: 0, selectionEnd: 0}};
        command.commandArea = area;

        assertEquals(ReadWrite.loadText(command, '   '), 'empty');
        assertEquals(area.textarea.value, 'old');

        const kindScript = ReadWrite.loadText(command, 'd 200 200\nlabels');
        assertEquals(kindScript, 'script');
        assertEquals(area.textarea.value.startsWith('d 200 200'), true);
        command.anim();

        const json = ReadWrite.toJSONFold(new Model().init(200, 200));
        model.labels = false;
        const kindFold = ReadWrite.loadText(command, json);
        assertEquals(kindFold, 'fold');
        assertEquals(command.model.points[0] instanceof Point, true);
        assertEquals(command.model.labels, false, 'display flags are kept');
        assertEquals(area.textarea.value, '');
        assertEquals(command.model.points.length, 4);
    });

    it('loadText updates addLine commandArea without a textarea', () => {
        const model = new Model().init(200, 200);
        const command = new Command(model);
        const lines: string[] = [];
        command.commandArea = {
            addLine(text: string) { lines.push(text); },
            clear() { lines.length = 0; },
        };

        const kindScript = ReadWrite.loadText(command, 'd 200 200\nlabels');
        assertEquals(kindScript, 'script');
        assertEquals(lines, ['d 200 200\nlabels']);
        command.anim();

        const json = ReadWrite.toJSONFold(new Model().init(200, 200));
        const kindFold = ReadWrite.loadText(command, json);
        assertEquals(kindFold, 'fold');
        assertEquals(lines, [], 'FOLD load clears the log');
    });

    function setupModelWithCanvasCoords(): Model {
        const model = new Model().init(200, 200);
        model.points[0].xCanvas = 10; model.points[0].yCanvas = 20;
        model.points[1].xCanvas = 110; model.points[1].yCanvas = 20;
        model.points[2].xCanvas = 110; model.points[2].yCanvas = 120;
        model.points[3].xCanvas = 10; model.points[3].yCanvas = 120;
        return model;
    }

    it('writeSVG exports 3D view from xCanvas/yCanvas', async () => {
        const model = setupModelWithCanvasCoords();
        const filename = 'test/test.svg';
        const svg = await ReadWrite.writeSVG(model, filename);
        assertEquals(svg.includes('<svg'), true);
        assertEquals(svg.includes('<polygon'), true);
        assertEquals(svg.includes('<line'), true);
        assertEquals(svg.includes('x1="10.00"'), true, 'uses xCanvas not xf');
        assertEquals(svg.includes('y1="10.00"'), true, 'uses yCanvas not yf');
        assertEquals(svg.includes('-200'), false, 'does not use crease-pattern xf');
        assertEquals((await Deno.readTextFile(filename)).startsWith('<?xml'), true);
        await Deno.remove(filename);
    });

    it('writeSVG colors faces by front/back (model-space normal)', async () => {
        const model = new Model().init(200, 200);
        for (const p of model.points) {
            p.xCanvas = p.xf + 100;
            p.yCanvas = p.yf + 100;
        }
        const front = ReadWrite.svgFaceFillColor(model.faces[0]);
        assertEquals(front.startsWith('#'), true);
        assertEquals(front.includes('hsl'), false, 'uses front/back hex, not an HSL fallback');
        // Blue front tint (#70ACF3 * lighting) vs yellow back
        const flipped = {
            points: [...model.faces[0].points].reverse(),
        };
        const back = ReadWrite.svgFaceFillColor(flipped);
        assertEquals(front !== back, true, 'front and back get different fills');

        const svg = await ReadWrite.writeSVG(model, 'test/test-faces.svg');
        assertEquals(svg.includes('fill="#'), true, 'polygons use hex front/back fills');
        assertEquals(svg.includes('hsl('), false);
        await Deno.remove('test/test-faces.svg');
    });

    it('svgFaceDepth accounts for the face offset (folding, offset command)', () => {
        const model = new Model().init(200, 200);
        const face = model.faces[0];
        const flatDepth = ReadWrite.svgFaceDepth(face);
        face.offset = 5;
        const offsetDepth = ReadWrite.svgFaceDepth(face);
        assertEquals(offsetDepth !== flatDepth, true, 'offset shifts the depth used for sorting');
    });

    it('buildSVG throws without projected canvas coordinates', () => {
        const model = new Model().init(200, 200);
        let threw = false;
        try { ReadWrite.buildSVG(model); } catch { threw = true; }
        assertEquals(threw, true);
    });

    it('buildSVG content matches writeSVG output', async () => {
        const model = setupModelWithCanvasCoords();
        const {width, height, content} = ReadWrite.buildSVG(model);
        assertEquals(Math.round(width), 120, '100 span + 2*10 pad');
        assertEquals(Math.round(height), 120);
        assertEquals(content.includes('<polygon'), true);
        assertEquals(content.includes('x1="10.00"'), true);
        const filename = 'test/test-build.svg';
        const svg = await ReadWrite.writeSVG(model, filename);
        assertEquals(svg.includes(content.split('\n')[0]), true, 'writeSVG embeds the same buildSVG content');
        await Deno.remove(filename);
    });

    it('projectOrtho projects the folded 3D x,y (not the flat crease pattern)', () => {
        const model = new Model().init(200, 200);
        model.points[0].x = 999;
        model.points[0].y = 888;
        ReadWrite.projectOrtho(model);
        assertEquals(model.points[0].xCanvas, 999);
        assertEquals(model.points[0].yCanvas, -888, 'y flipped for SVG (y grows down)');
    });

    it('diagramsToSVG renders the folded 3D view per step, not the crease pattern', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('d 200 200').anim();
        cmd.command('rotate S0 90 P2 P3').anim();
        const steps = cmd.steps();
        assertEquals(steps.length, 2);
        assertEquals(Math.abs(steps[1].points[2].z) > 1, true, 'step 2 is actually folded (z != 0)');
        const svg = ReadWrite.diagramsToSVG(steps, {cols: 2, cellSize: 150});
        assertEquals(svg.includes('<svg'), true);
        assertEquals((svg.match(/<g /g) || []).length, 2, 'one <g> cell per step');
        assertEquals((svg.match(/<polygon/g) || []).length, 2, '1 face per step');
        assertEquals(svg.includes('width="300"'), true, '2 cols * 150 cellSize');
        assertEquals(svg.includes('fill="#'), true, 'uses front/back hex tinting, like writeSvg');
        assertEquals(svg.includes('hsl('), false, 'does not fall back to the arbitrary rainbow HSL colors');
    });

    it('diagrams show each fold as an arrow on the step before it', () => {
        const cmd = new Command(new Model().init(200, 200));
        const run = (text: string) => { cmd.command(text); while (cmd.busy) cmd.anim(); };
        run('d 200 200');
        run('c2d p0 p1');
        run('r s6 180 p1 p2');
        // Middle of the right edge, over the center crease, to the left edge
        const [{from, over, to}] = cmd.foldArrows();
        const round = (p: {x: number, y: number, z: number}) => [p.x, p.y, Math.abs(p.z)].map((v) => Math.round(v) + 0);
        assertEquals([from, over, to].map(round), [[200, 0, 0], [0, 0, 200], [-200, 0, 0]]);
        assertEquals(cmd.nextFolds().map((f) => f.length), [0, 1, 0]);
        const svg = ReadWrite.diagramsToSVG(cmd.steps(), {folds: cmd.nextFolds()});
        assertEquals((svg.match(/<path /g) ?? []).length, 1);
        // The arrow follows the history, it does not outlive an undo
        cmd.command('undo');
        assertEquals(cmd.foldArrows(), []);
        assertEquals(cmd.nextFolds().flat(), []);
    });

    it('foldArrows() chains the rotations of one animated line', () => {
        const cmd = new Command(new Model().init(200, 200));
        const run = (text: string) => { cmd.command(text); while (cmd.busy) cmd.anim(); };
        run('d 200 200');
        run('c2d p0 p1');
        run('t 1 r s6 45 p1 p2 r s6 45 p1 p2');
        const [first, second, ...more] = cmd.foldArrows();
        assertEquals(more, []);
        const xz = (p: {x: number, z: number}) => [Math.round(p.x) + 0, Math.round(Math.abs(p.z))];
        assertEquals([first.from, first.to].map(xz), [[200, 0], [141, 141]]);
        assertEquals([second.from, second.to].map(xz), [[141, 141], [0, 200]]);
    });

    it('writeDiagrams writes the instruction sheet to disk', async () => {
        const steps = [new Model().init(200, 200), new Model().init(150, 150)];
        const filename = 'test/test-diagrams.svg';
        const svg = await ReadWrite.writeDiagrams(steps, filename);
        assertEquals(svg.includes('<?xml'), true);
        assertEquals((await Deno.readTextFile(filename)), svg);
        await Deno.remove(filename);
    });

    it('jsonFoldToModel preserves 3D z', () => {
        const fold = {
            file_spec: 1.1,
            frame_attributes: ['3D'],
            vertices_coords: [[0, 0, 5], [100, 0, 5], [100, 100, 0], [0, 100, 0]],
            edges_vertices: [[0, 1], [1, 2], [2, 3], [3, 0]],
            faces_vertices: [[0, 1, 2, 3]],
        };
        const model = ReadWrite.jsonFoldToModel(JSON.stringify(fold));
        assertEquals(model.points.length, 4);
        const zs = model.points.map((p) => p.z);
        assertEquals(zs.some((z) => z !== 0), true, '3D fold should keep non-zero z');
    });

    it('jsonFoldToModel reads a flat-foldable crease pattern with M/V/B assignment', () => {
        // Single interior vertex, 4 creases, alternating mountain/valley (Kawasaki-valid)
        const fold = {
            file_spec: 1.1,
            frame_classes: ['creasePattern'],
            vertices_coords: [[0, 0], [1, -1], [1, 1], [-1, 1], [-1, -1]],
            edges_vertices: [[0, 1], [0, 2], [0, 3], [0, 4], [1, 2], [2, 3], [3, 4], [4, 1]],
            edges_assignment: ['M', 'v', 'M', 'V', 'B', 'B', 'B', 'B'],
            faces_vertices: [[0, 1, 2], [0, 2, 3], [0, 3, 4], [0, 4, 1]],
        };
        const model = ReadWrite.jsonFoldToModel(JSON.stringify(fold));
        assertEquals(model.segments.length, 8);
        assertEquals(model.segments[0].assignment, 'M');
        assertEquals(model.segments[1].assignment, 'V', 'lowercase v is normalized to V');
        assertEquals(model.segments[2].assignment, 'M');
        assertEquals(model.segments[3].assignment, 'V');
        assertEquals(model.segments[4].assignment, 'B', 'boundary edge');
        // Loaded as a flat crease pattern: still unfolded (z=0)
        assertEquals(model.points.every((p) => p.z === 0), true, 'crease pattern loads flat');
    });

    it('jsonFoldToModel defaults missing or invalid assignment to U', () => {
        const fold = {
            vertices_coords: [[0, 0], [1, 0], [1, 1]],
            edges_vertices: [[0, 1], [1, 2], [2, 0]],
            edges_assignment: ['M', 'bogus'], // third edge has no entry at all
            faces_vertices: [[0, 1, 2]],
        };
        const model = ReadWrite.jsonFoldToModel(JSON.stringify(fold));
        assertEquals(model.segments[0].assignment, 'M');
        assertEquals(model.segments[1].assignment, 'U', 'invalid assignment falls back to U');
        assertEquals(model.segments[2].assignment, 'U', 'missing assignment falls back to U');
    });

    it('toJSONFold round-trips a folded (non-flat) model without flattening it', () => {
        const model = new Model().init(200, 200);
        // Simulate a fold: lift one point off the z=0 plane
        model.points[0].z = 50;
        const json = ReadWrite.toJSONFold(model);
        const parsedFold = JSON.parse(json);
        assertEquals(parsedFold.frame_attributes, ['3D'], 'flags the frame as 3D');
        assertEquals(parsedFold.vertices_coords[0].length, 3, 'writes x,y,z triples, not xf,yf pairs');

        const reloaded = ReadWrite.jsonFoldToModel(json);
        assertEquals(reloaded.points.some((p) => p.z !== 0), true, 'folded model stays 3D after a round-trip');
    });

    it('toJSONFold infers Mountain/Valley from geometry when a crease has no explicit assignment', () => {
        // Flat square face1: a,b,c,d in the z=0 plane (CCW from +z)
        const a = new Point(0, 0, 0, 0, 0);
        const b = new Point(1, 0, 1, 0, 0);
        const c = new Point(1, 1, 1, 1, 0);
        const d = new Point(0, 1, 0, 1, 0);
        // face2 shares crease [b, c], its outer edge lifted to +z: a Valley fold
        const bUp = new Point(2, 0, 2, 0, 1);
        const cUp = new Point(2, 1, 2, 1, 1);

        const model = new Model();
        model.points = [a, b, c, d, bUp, cUp];
        const crease = new Segment(b, c); // left as 'U': assignment must come from geometry
        model.segments = [
            new Segment(a, b), crease, new Segment(c, d), new Segment(d, a),
            new Segment(b, bUp), new Segment(bUp, cUp), new Segment(cUp, c),
        ];
        model.faces = [new Face([a, b, c, d]), new Face([b, bUp, cUp, c])];

        const json = ReadWrite.toJSONFold(model);
        const fold = JSON.parse(json);
        const creaseIndex = model.segments.indexOf(crease);
        assertEquals(fold.edges_assignment[creaseIndex], 'V', 'lifted outer edge infers a Valley fold');
        assertEquals(fold.edges_assignment[0], 'B', 'single-face edges stay boundary');
    });

    it('toJSONFold keeps a flat model as 2D (no frame_attributes, xf/yf pairs)', () => {
        const model = new Model().init(200, 200);
        const json = ReadWrite.toJSONFold(model);
        const parsedFold = JSON.parse(json);
        assertEquals(parsedFold.frame_attributes, undefined, 'flat model has no 3D flag');
        assertEquals(parsedFold.vertices_coords[0].length, 2, 'flat model still writes xf,yf pairs');
    });

    it('jsonFoldToModel reads real M/V/B assignment from models/box.fold', async () => {
        const text = await ReadWrite.readFileAsText('models/box.fold');
        const model = ReadWrite.jsonFoldToModel(text as string);
        const counts: Record<string, number> = {M: 0, V: 0, B: 0, U: 0, F: 0};
        for (const s of model.segments) counts[s.assignment] = (counts[s.assignment] ?? 0) + 1;
        assertEquals(counts.M > 0, true, 'has mountain creases');
        assertEquals(counts.V > 0, true, 'has valley creases');
        assertEquals(counts.B > 0, true, 'has boundary edges');
        assertEquals(counts.U, 0, 'every edge in the file got a real assignment');
    });

    it('buildSVG includes the current arrow and expands its bounds', () => {
        const model = setupModelWithCanvasCoords();
        const arrow = {x1: -50, y1: -40, x2: 200, y2: 180, color: '#123456'};
        const {width, height, content} = ReadWrite.buildSVG(model, arrow);
        assertEquals(content.includes('#123456'), true);
        assertEquals((content.match(/<path /g) ?? []).length, 1);
        assertEquals(width > 120 && height > 120, true);
    });

    it('cpToModel reads the public square fixture and modelToCp round-trips it', async () => {
        const text = await Deno.readTextFile('test/fixtures/square.cp');
        const model = ReadWrite.cpToModel(text);
        assertEquals(model.points.length, 5);
        assertEquals(model.segments.length, 6);
        assertEquals(model.faces.length, 2);
        assertEquals(model.segments.filter((s) => s.assignment === 'B').length, 4);
        assertEquals(model.segments.filter((s) => s.assignment === 'M').length, 1);
        assertEquals(model.segments.filter((s) => s.assignment === 'V').length, 1);
        assertEquals(ReadWrite.modelToCp(model), text);

        const filename = 'test/test.cp';
        const written = await ReadWrite.writeCp(model, filename);
        assertEquals(await Deno.readTextFile(filename), written);
        await Deno.remove(filename);
    });

    it('cpToModel keeps a public faceless fixture editable and exportable', async () => {
        const text = await Deno.readTextFile('test/fixtures/faceless.cp');
        const model = ReadWrite.cpToModel(text);
        assertEquals(model.faces.length, 0);
        assertEquals(model.segments.length, 4);
        assertEquals(ReadWrite.modelToCp(model), text);
    });

    it('cpToModel round-trips the public birdbase geometry within floating-point tolerance', async () => {
        const text = await Deno.readTextFile('test/fixtures/birdbase.cp');
        const model = ReadWrite.cpToModel(text);
        const rows = (value: string) => value.trim().split(/\r?\n/).map((line) => {
            const [type, ...coordinates] = line.trim().split(/\s+/);
            return {type: Number(type), coordinates: coordinates.map(Number)};
        });
        const input = rows(text);
        const output = rows(ReadWrite.modelToCp(model));
        assertEquals(model.segments.length, input.length);
        // Ends equal up to rounding noise are one point: V - E + F = 1
        assertEquals([model.points.length, model.faces.length], [13, 14]);
        assertEquals(output.length, input.length);
        for (let i = 0; i < input.length; i++) {
            assertEquals(output[i].type, input[i].type);
            assertEquals(output[i].coordinates.length, input[i].coordinates.length);
            for (let j = 0; j < input[i].coordinates.length; j++) {
                assertEquals(Math.abs(output[i].coordinates[j] - input[i].coordinates[j]) < 1e-6, true);
            }
        }
    });

    it('loadText detects cp and maps auxiliary lines to type 4', async () => {
        const text = await Deno.readTextFile('test/fixtures/square.cp');
        const command = new Command(new Model());
        assertEquals(ReadWrite.loadText(command, text), 'cp');
        assertEquals(command.model.segments.length, 6);
        assertEquals(command.anim(), true, 'the 3d view is refreshed');
        // The front towards the viewer, whatever the order of the lines
        for (const lines of [text, text.trim().split('\n').reverse().join('\n')]) {
            const {faces} = ReadWrite.cpToModel(lines);
            assertEquals(faces.map((face) => Model.normal(face)[2]), faces.map(() => 1));
        }

        const auxiliary = ReadWrite.cpToModel('9 0 0 10 10\n');
        assertEquals(auxiliary.segments[0].assignment, 'F');
        assertEquals(ReadWrite.modelToCp(auxiliary).startsWith('4 '), true);
    });

    describe('cpToInstructions', () => {
        // Total length of the segments of each type
        const lengths = (model: Model) => ['B', 'M', 'V'].map((type) => Math.round(model.segments
            .filter((s) => s.assignment === type).reduce((sum, s) => sum + Segment.length2d(s), 0)));
        const load = (text: string) => {
            const command = new Command(new Model());
            assertEquals(ReadWrite.loadText(command, text), 'cp');
            return command;
        };
        const sheet = '1 0 0 400 0\n1 400 0 400 400\n1 400 400 0 400\n1 0 400 0 0\n';

        it('draws the same pattern, one step per instruction', async () => {
            // The diagonal of 'square' is half mountain, half valley: it can't be folded
            for (const [name, faces, steps] of [['square', 2, 0], ['birdbase', 14, 6]] as const) {
                const text = await Deno.readTextFile(`test/fixtures/${name}.cp`);
                const {model, instructions} = load(text);
                assertEquals(lengths(model), lengths(ReadWrite.cpToModel(text)));
                assertEquals(model.faces.length, faces);
                const drawing = ReadWrite.cpToInstructions(text)!.split('\n');
                assertEquals(instructions.slice(0, drawing.length), drawing);
                assertEquals(instructions.length, drawing.length + steps);
            }
        });

        it('draws a sheet which is not centered, and lines ending on other creases', () => {
            const text = '1 0 0 300 0\n1 300 0 300 100\n1 300 100 0 100\n1 0 100 0 0\n2 0 0 300 100\n3 100 0 100 33.3333333\n';
            const {model, instructions} = load(text);
            assertEquals(instructions[0], 'd 200 66.666667');
            assertEquals(lengths(model), [1067, 422, 44]);
            assertEquals(model.faces.length, 3);
        });

        it('draws a grid with diagonals, crossing at points which are not round', () => {
            const rows = [];
            for (let i = 0; i < 6; i++) {
                for (let j = 0; j < 6; j++) {
                    const [x, y, step] = [i * 400 / 6, j * 400 / 6, 400 / 6];
                    if (i) rows.push(`2 ${x} ${y} ${x} ${y + step}`);
                    if (j) rows.push(`2 ${x} ${y} ${x + step} ${y}`);
                    rows.push(`3 ${x} ${y} ${x + step} ${y + step}`);
                }
            }
            const {model} = load(sheet + rows.join('\n'));
            assertEquals(model.faces.length, 72);
            assertEquals(lengths(model), [1600, 4000, 3394]);
        });

        it('draws creases meeting inside the sheet, none of them crossing it', () => {
            const text = `${sheet}2 0 0 200 200\n2 400 0 200 200\n3 200 400 200 200\n`;
            const {model, instructions} = load(text);
            assertEquals(instructions.filter((line) => line.startsWith('path2d')).length, 1);
            assertEquals(model.faces.length, 3);
            assertEquals(lengths(model), [1600, 566, 200]);
        });

        it('draws a honeycomb, with coordinates rounded in the file', () => {
            const rows = new Set<string>();
            const inside = (v: number) => v > 0 && v < 400;
            for (let i = 1; i < 6; i++) {
                for (let j = 1; j < 5; j++) {
                    const [x, y] = [i * 60, j * 40 * Math.sqrt(3) + (i % 2) * 20 * Math.sqrt(3)];
                    const corner = (k: number) => [x + 40 * Math.cos(k * Math.PI / 3), y + 40 * Math.sin(k * Math.PI / 3)];
                    for (let k = 0; k < 6; k++) {
                        const ends = [corner(k), corner(k + 1)].sort((a, b) => a[0] - b[0] || a[1] - b[1]).flat();
                        assertEquals(ends.every(inside), true);
                        rows.add(`2 ${ends.map((v) => v.toFixed(2)).join(' ')}`);
                    }
                }
            }
            // The honeycomb has to hold to the sheet
            const [x, y] = [60 - 40, 40 * Math.sqrt(3) + 20 * Math.sqrt(3)];
            rows.add(`3 0 ${y.toFixed(2)} ${x} ${y.toFixed(2)}`);
            rows.add(`3 340 ${y.toFixed(2)} 400 ${y.toFixed(2)}`);
            const text = sheet + [...rows].join('\n');
            const {model} = load(text);
            // 20 cells, and the sheet around them in two parts
            assertEquals(model.faces.length, 22);
            assertEquals(model.faces.length, ReadWrite.cpToModel(text).faces.length);
            assertEquals(lengths(model), lengths(ReadWrite.cpToModel(text)));
        });

        it('cuts the creases where they cross, when the file has no point there', () => {
            const text = `${sheet}2 0 0 400 400\n3 400 0 0 400\n`;
            const pattern = ReadWrite.cpToModel(text);
            assertEquals([pattern.points.length, pattern.segments.length, pattern.faces.length], [5, 8, 4]);
            assertEquals(load(text).model.faces.length, 4);
        });

        it('keeps borders and the four marks at a junction when a crease repeats a whole edge', () => {
            const cross = '2 0 200 200 200\n3 400 200 200 200\n3 200 200 200 0\n2 200 200 200 400\n';
            const duplicate = '3 400 0 0 0\n';
            for (const text of [sheet + cross + duplicate, duplicate + sheet + cross]) {
                const {model, instructions} = load(text);
                assertEquals(instructions[0], 'd 200 200');
                const reopened = load(ReadWrite.modelToCp(model)).model;
                assertEquals(reopened.faces.length, 4);
                assertEquals(lengths(reopened), [1600, 400, 400]);
                const center = reopened.points.find((p) => p.xf === 0 && p.yf === 0);
                const marks = reopened.segments.filter((s) => s.p1 === center || s.p2 === center).map((s) => {
                    const p = s.p1 === center ? s.p2 : s.p1;
                    return [p.xf, p.yf, s.assignment];
                });
                assertEquals(marks.sort(), [[-200, 0, 'M'], [0, -200, 'V'], [0, 200, 'M'], [200, 0, 'V']]);
            }
        });

        it('keeps the pattern as it is when it cannot be drawn', () => {
            const deadEnd = `${sheet}2 0 0 200 200\n`;
            const triangle = '1 0 0 100 0\n1 100 0 0 100\n1 0 100 0 0\n';
            for (const text of [deadEnd, triangle]) {
                assertEquals(ReadWrite.cpToInstructions(text), null);
                const {model, instructions} = load(text);
                assertEquals(instructions, []);
                assertEquals(model.segments.length, ReadWrite.cpToModel(text).segments.length);
            }
        });
    });

    it('modelToCp rounds the floating point noise of the coordinates', () => {
        const model = new Model().init(200, 200);
        Object.assign(model.points[0], {xf: -200.0000000000001, yf: -1e-14});
        Object.assign(model.points[1], {xf: 82.84271247461902, yf: 199.99999999999977});
        assertEquals(ReadWrite.modelToCp(model).split('\n')[0], '1 -200.0 0.0 82.84271247 200.0');
    });

    it('modelToCp writes the borders and the folds of a model made here, without any mark', () => {
        const model = new Model().init(200, 200);
        model.splitCross2d(model.points[0], model.points[1]);
        const types = () => ReadWrite.modelToCp(model).trim().split('\n').map((line) => line[0]).sort().join('');
        assertEquals(types(), '1111114');
        const fold = model.segments.find((s) => s.p1.xf === 0 && s.p2.xf === 0)!;
        const right = model.points.filter((p) => p.xf > 0);
        model.rotate(fold, 90, right);
        const up = right.every((p) => p.z > 0);
        assertEquals(types().at(-1), up ? '3' : '2', 'raised towards the front: valley');
        model.rotate(fold, -180, right);
        assertEquals(types().at(-1), up ? '2' : '3');
        fold.assignment = 'F';
        assertEquals(types().at(-1), '4', 'a flat mark stays auxiliary');
        fold.assignment = 'M';
        assertEquals(types(), '1111112', 'the mark wins');
        model.segments.forEach((s) => { s.assignment = 'F'; });
        assertEquals(types(), '4444444', 'on the borders too');
    });
});
