import {Collapse} from '../js/Collapse.js';
import {Command} from '../js/Command.js';
import {FoldingSteps} from '../js/FoldingSteps.js';
import {Interpolator} from '../js/Interpolator.js';
import {Model} from '../js/Model.js';
import {Point} from '../js/Point.js';
import {ReadWrite} from '../js/ReadWrite.js';
import {Segment} from '../js/Segment.js';
import {describe, it} from "node:test";
import {assertEquals} from "@std/assert";

const SHEET = '1 0 0 400 0\n1 400 0 400 400\n1 400 400 0 400\n1 0 400 0 0\n';
const read = (name: string) => Deno.readTextFileSync(`test/fixtures/${name}.cp`);

// Largest difference between the lengths in 3d and on the pattern
const stretch = (model: Model) => Math.max(...model.segments.map((s) =>
    Math.abs(Segment.length3d(s) / model.scale - Segment.length2d(s))));

const isFolded = (model: Model) => model.segments.every((s) =>
    Math.abs(model.foldAngle(s)) === (s.assignment === 'M' || s.assignment === 'V' ? 180 : 0));

const open = (text: string) => {
    const messages: string[] = [];
    const command = new Command(new Model());
    // @ts-ignore: a log only area
    command.commandArea = {addLine: (line: string) => messages.push(line)};
    ReadWrite.loadText(command, text);
    return {command, messages};
};

// Run the queue and the animations on a clock of our own
const play = (command: Command, step = 50) => {
    const now = performance.now;
    let time = now.call(performance);
    performance.now = () => time;
    try {
        for (let i = 0; i < 1000 && (command.playing || command.animating); i++) {
            time += step;
            command.anim();
        }
    } finally {
        performance.now = now;
    }
};

describe('Collapse', () => {
    it('folds a sheet in two, the still half staying in place', () => {
        const model = ReadWrite.cpToModel(`${SHEET}3 100 0 100 400\n`);
        const collapse = new Collapse(model);
        assertEquals(collapse.error, null);
        collapse.moveTo(1);
        assertEquals(model.points.map((p) => Math.round(p.x)).sort((a, b) => a - b), [-100, -100, 0, 0, 200, 200]);
        collapse.stack();
        // A valley brings the small side on the front of the large one
        const [small, large] = [...model.faces].sort((a, b) => Model.layerDepth(b) - Model.layerDepth(a));
        assertEquals([Model.normal(small)[2], Model.normal(large)[2]], [-1, 1]);
        assertEquals(small.points.some((p: Point) => p.xf === -200), true);
    });

    it('goes to the valley side', () => {
        for (const [type, side] of [[3, 1], [2, -1]]) {
            const model = ReadWrite.cpToModel(`${SHEET}${type} 100 0 100 400\n`);
            new Collapse(model).moveTo(0.35);
            const z = model.points.filter((p) => p.xf === -200).map((p) => Math.sign(Math.round(p.z)));
            assertEquals(z, [side, side]);
        }
    });

    it('folds a bird base and a whole crane without stretching the paper', () => {
        for (const [name, tolerance] of [['birdbase', 0.01], ['crane', 0.1]] as const) {
            const model = ReadWrite.cpToModel(read(name));
            const collapse = new Collapse(model);
            assertEquals(collapse.error, null);
            collapse.moveTo(1);
            assertEquals(stretch(model) < 0.01, true, `${name}: length`);
            assertEquals(isFolded(model), true, `${name}: angles`);
            assertEquals(collapse.strain < tolerance, true, `${name}: strain ${collapse.strain}`);
        }
    });

    it('stacks the layers as the marks say', () => {
        const model = ReadWrite.cpToModel(read('crane'));
        const collapse = new Collapse(model);
        collapse.moveTo(1);
        collapse.stack();
        for (const segment of model.segments) {
            const [f, g] = Model.incidentFaces(model, segment);
            if (!g) continue;
            const above = Model.layerDepth(g) > Model.layerDepth(f);
            assertEquals(above === Model.normal(f)[2] > 0, segment.assignment === 'V');
        }
    });

    it('says why a pattern cannot be folded', () => {
        const model = (creases: string) => ReadWrite.cpToModel(SHEET + creases);
        assertEquals(new Collapse(model('4 0 0 400 400\n')).error, 'aucun pli marqué montagne ou vallée');
        assertEquals(new Collapse(model('3 0 0 200 200\n3 400 0 200 200\n3 200 400 200 200\n')).error,
            'les plis marqués ne se referment pas à plat');
        // Four valleys around a point: the angles are right, not the marks
        assertEquals(new Collapse(model('3 0 0 400 400\n3 400 0 0 400\n')).error,
            'aucun empilement des couches ne respecte les montagnes et vallées');
        const folded = model('3 100 0 100 400\n');
        new Collapse(folded).moveTo(1);
        assertEquals(new Collapse(folded).error, 'le papier est déjà plié');
    });

    it('opens a .cp flat, play waits then folds it step by step, undo unfolds the last one', () => {
        for (const name of ['birdbase', 'crane']) {
            const {command} = open(read(name));
            const {model, instructions} = command;
            const marks = model.segments.map((s) => s.assignment);
            const first = instructions.indexOf('t 1000');
            const steps = instructions.slice(first + 1);
            assertEquals(command.cursor, first);
            assertEquals(steps.length > 3 && steps.every((line) => /^t 500 collapse (mountain|valley) s/.test(line)), true);
            assertEquals(model.points.every((p) => p.z === 0 && Math.abs(p.x - p.xf) < 1e-9), true);
            command.play();
            play(command);
            assertEquals(command.cursor, instructions.length);
            assertEquals(isFolded(command.model), true);
            assertEquals(command.model.segments.map((s) => s.assignment), marks);
            // On the way the paper keeps its lengths, but for a few images where a small flap flips over at once
            let measured = 0, stretched = 0;
            for (const {frames} of command.paths.slice(first + 2) as {frames: {coords: Float64Array}[]}[]) {
                for (const {coords} of frames) {
                    command.model.restorePositions(coords);
                    for (const s of command.model.segments) {
                        const length = Segment.length2d(s);
                        measured++;
                        if (Math.abs(Segment.length3d(s) - length) > 0.03 * length + 0.5) stretched++;
                    }
                }
            }
            assertEquals(stretched <= (name === 'birdbase' ? 0 : 0.02 * measured), true);
            command.command('undo');
            play(command);
            assertEquals(command.cursor, instructions.length - 1);
            assertEquals(isFolded(command.model), false);
        }
    });

    it('folds the same way when the steps are read back from a script', () => {
        const opened = open(read('birdbase')).command;
        const played = new Command(new Model());
        played.command(opened.instructions.join('\n'));
        play(played);
        opened.play();
        play(opened);
        assertEquals(played.instructions, opened.instructions);
        assertEquals(isFolded(played.model), true);
        assertEquals(played.model.faces.map((f) => f.offset), opened.model.faces.map((f) => f.offset));
    });

    it('finds steps, simple folds for a paper folded in four', () => {
        const model = ReadWrite.cpToModel(`${SHEET}3 200 0 200 400\n3 0 200 200 200\n2 200 200 400 200\n`);
        const {steps} = new FoldingSteps(model);
        assertEquals(steps.map((changes) => changes.size), [2, 2]);
        // Nothing to fold: no steps
        assertEquals(new FoldingSteps(ReadWrite.cpToModel(`${SHEET}4 0 0 400 400\n`)).steps.length, 0);
    });

    it('keeps the pattern flat, and says so, when it cannot be folded', () => {
        const {command, messages} = open(`${SHEET}3 0 0 400 400\n3 400 0 0 400\n`);
        assertEquals(command.instructions.some((line) => line.includes('collapse')), false);
        assertEquals(command.cursor, command.instructions.length);
        assertEquals(messages.at(-1)?.startsWith('// Pliage non généré'), true);
    });

    it('collapse works in a script, on a model turned and zoomed, with any interpolator', () => {
        for (const line of ['collapse', 't 1000 collapse']) {
            const command = new Command(new Model());
            command.interpolator = Interpolator.AnticipateOvershootInterpolator;
            command.command(`d 200 200\nby2d p0 p2\nvalley s4\nty 30\nz 0.5\n${line}`);
            play(command);
            assertEquals(command.instructions.at(-1), line);
            assertEquals(stretch(command.model) < 0.1, true);
            assertEquals([command.model.foldAngle(command.model.segments[4])].map(Math.abs), [180]);
            assertEquals(command.model.segments[4].assignment, 'V');
        }
    });

    it('collapse on a sheet already folded changes nothing', () => {
        const command = new Command(new Model());
        command.command('d 200 200\nby2d p0 p2\nvalley s4\ncollapse');
        play(command);
        const before = command.model.serialize();
        command.command('t 500 collapse');
        play(command);
        assertEquals(command.model.serialize(), before);
    });
});
