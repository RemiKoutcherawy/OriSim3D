import { Model, State } from '../js/Model.js';
import { Command } from '../js/Command.js';
import { Point } from '../js/Point.js';
import { Interpolator } from '../js/Interpolator.js';
import { Vector3 } from '../js/Vector3.js';
import { describe, it } from "node:test";
import { assertEquals } from "@std/assert";

function installClock(start = 0) {
    const original = performance.now.bind(performance);
    const clock = {
        now: start,
        restore() {
            performance.now = original;
        },
    };
    performance.now = () => clock.now;
    return clock;
}

describe('Command', () => {
    const model = new Model().init(200, 200);
    const cde = new Command(model);

    it('tokenize', () => {
        const text = `
    d 200 200
    c P0 P1 c P0 P3 c P0 P2; c P1 P3 // List of commands
    // Comment
    t 500 ty 180;
    t 1000 r S35 179 P8 P17 P3 // Pas mal
`;
        const tokens = cde.tokenize(text);
        assertEquals(tokens.length, 30);
    });

    it('listObjects P', () => {
        const tokens = cde.tokenize('P0 p1 pX p2\n');
        const list = cde.listTokens(tokens, 0, 'P');
        assertEquals(list.length, 2);
        // The second point should be (200,-200)
        assertEquals(list[1].x, 200);
        assertEquals(list[1].y, -200);
        assertEquals(list[1].z, 0);
    });
    it('listObjects P99', () => {
        const tokens = cde.tokenize('P0 P1 P99'); // P99 is not a point
        const list = cde.listTokens(tokens, 0, 'P')
        assertEquals(list.length, 2);
    });
    it('listObjects S', () => {
        const tokens = cde.tokenize('S0 S1 ');
        const list = cde.listTokens(tokens, 0, 'S');
        assertEquals(list.length, 2);
    });
    it('listObjects F', () => {
        const tokens = cde.tokenize('F0 F1');
        const list = cde.listTokens(tokens, 0, 'F');
        assertEquals(list.length, 1);
    });

    // Define command
    it('command d define', () => {
        cde.command('d 200 200').anim();
        assertEquals(cde.iToken, 3);
        assertEquals(model.points.length, 4);
    });

    // Creases
    it('command path2d cuts a face along a broken line', () => {
        const cde = new Command(new Model().init(200, 200));
        cde.command('path2d p0 0 50 p1').anim();
        const {model} = cde;
        assertEquals([model.points.length, model.segments.length, model.faces.length], [5, 6, 2]);
        assertEquals(model.faces.map((f) => f.points.map((p: Point) => model.indexOf(p))), [[0, 1, 4], [1, 2, 3, 0, 4]]);
        // Outside the sheet, crossing a side, on itself, or without its end: nothing changes
        for (const line of ['path2d p2 0 300 p3', 'path2d p2 0 -100 p3', 'path2d p2 100 100 p2', 'path2d p2 0 100']) {
            cde.command(line);
            for (let i = 0; i < 5; i++) cde.anim();
            assertEquals([model.points.length, model.faces.length], [5, 2], line);
        }
    });

    it('command path2d places its points on the folded face', () => {
        const cde = new Command(new Model().init(200, 200));
        cde.command('by2d p0 p2\nr s4 90 p3\npath2d p2 -100 50 p0');
        for (let i = 0; i < 10; i++) cde.anim();
        const {points, faces} = cde.model;
        assertEquals(faces.length, 3);
        // Same distances to the three corners as on the pattern
        for (const p of [points[0], points[2], points[3]]) {
            assertEquals(Math.abs(Point.distance2d(points[4], p) - Vector3.distance(points[4], p)) < 1e-6, true);
        }
    });

    it('command by : by3d by2d', () => {
        cde.command('by3d P0 P2').anim();
        assertEquals(model.points.length, 4);
        assertEquals(model.segments.length, 5);
        cde.command('by2d P1 P3').anim();
        // cde.tokenTodo = cde.tokenize('by3d P0 P2 by2d P1 P3');
        // cde.iToken = 0;
        // cde.execute(cde.iToken);
        // cde.execute(cde.iToken);
        assertEquals(model.points.length, 5);
        assertEquals(model.segments.length, 8);
    });

    it('command across3d or c3d', () => {
        // Cross between 0 and 2 should produce a new segment 1 3
        cde.command('d 200 200').anim();
        cde.command('c3d P0 P2').anim();
        assertEquals(model.faces.length, 2);
        assertEquals(model.points.length, 4);
        assertEquals(model.segments.length, 5);
        cde.command('c3d P1 P3').anim();
        assertEquals(model.faces.length, 4);
        assertEquals(model.points.length, 5);
        assertEquals(model.segments.length, 8);
    });

    it('command across2d or c2d', () => {
        cde.command('d 200 200').anim();
        cde.command('c2d P0 P3').anim();
        cde.tokenTodo = cde.tokenize('c2d P0 P3');
        cde.iToken = 0;
        cde.execute(cde.iToken);
        assertEquals(model.faces.length, 2);
        assertEquals(model.points.length, 6);
        assertEquals(model.segments.length, 7);
    });

    it('command cross c2d', () => {
        cde.command('d 200 200').anim();
        cde.command('c2d P0 P2').anim();
        assertEquals(model.faces.length, 2);
        assertEquals(model.points.length, 4);
        assertEquals(model.segments.length, 5);
        cde.command('c2d P1 P3').anim();
        assertEquals(model.faces.length, 4);
        assertEquals(model.points.length, 5);
        assertEquals(model.segments.length, 8);
    });

    it('command perpendicular 3d', () => {
        cde.command('d 200 200').anim();
        cde.command('p3d S0 P1').anim();
        assertEquals(model.segments.length, 4);
        model.points.push(new Point(0, 0, 0, 0, 0));
        cde.command('p3d S0 P4').anim();
        assertEquals(model.segments.length, 7);
    });
    it('command perpendicular 2d', () => {
        cde.command('d 200 200').anim();
        cde.command('p2d S0 P1').anim();
        assertEquals(model.segments.length, 4);
        model.points.push(new Point(0, 0, 0, 0, 0));
        cde.command('p2d S0 P4').anim();
        assertEquals(model.segments.length, 4);
    });
    it('command parallel 3d', () => {
        cde.command('d 200 200').anim();
        model.points.push(new Point(0, 0, 0, 0, 0));
        cde.command('parallel3d S0 P4').anim();
        assertEquals(model.faces.length, 2);
        assertEquals(model.segments.length, 7);
    });
    it('command parallel 2d', () => {
        cde.command('d 200 200').anim();
        model.points.push(new Point(200, 0, 200, 0, 0));
        cde.command('parallel2d S0 P4').anim();
        assertEquals(model.faces.length, 2);
        assertEquals(model.segments.length, 7);
    });
    it('command bisector2d', () => {
        cde.command('d 200 200').anim();
        cde.command('bisector2d S0 S1').anim();
        assertEquals(model.segments.length, 5);
    });

    it('command bisector3d', () => {
        cde.command('d 200 200').anim();
        cde.command('bisector3d S0 S1').anim();
        assertEquals(model.segments.length, 5);
    });

    it('command bisector2dPoints', () => {
        cde.command('d 200 200').anim();
        cde.command('bisector2dPoints P0 P1 P2').anim();
        assertEquals(model.segments.length, 5);
    });

    it('command bisector3dPoints', () => {
        cde.command('d 200 200').anim();
        cde.command('bisector3dPoints P0 P1 P2').anim();
        assertEquals(model.segments.length, 5);
    });

    it('command splitSegment2d', () => {
        // Split by ratio n / d
        cde.command('d 200 200').anim();
        cde.command('splitSegment2d S0 0.5').anim();
        cde.command('splitSegment2d S0 1').anim();
        cde.command('splitSegment2d S0 -1').anim();
        assertEquals(model.points.length, 5);
    });

    it('command r rotate', () => {
        cde.command('d 200 200').anim();
        let pt = model.points[2];
        // Rotate with axe bottom edge [0,1] by 90 points 0,2
        cde.command('rotate S0 90 P0 P2').anim();
        assertEquals(Math.round(pt.x), 200);
        assertEquals(Math.round(pt.y), -200);
        assertEquals(Math.round(pt.z), 400);
        pt = model.points[0];
        assertEquals(Math.round(pt.x), -200);
        assertEquals(Math.round(pt.y), -200);
        assertEquals(Math.round(pt.z), 0);
    });

    it('command r rotate: axis stays fixed even when one of its endpoints is itself rotated by another simultaneous rotation on the same line', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('d 200 200').anim();
        // s0 = p0-p1 (bottom edge): rotation A turns P2 around it.
        // s1 = p1-p2: P2 is exactly the point rotation A moves, so s1's axis
        // would drift mid-animation if it were re-read live each substep
        // instead of frozen at the start of the line.
        const p1Start = { x: m.points[1].x, y: m.points[1].y, z: m.points[1].z };
        const p2Start = { x: m.points[2].x, y: m.points[2].y, z: m.points[2].z };
        const p3Copy = new Point(0, 0, m.points[3].x, m.points[3].y, m.points[3].z);
        // Ground truth: rotate a copy of P3 by 45° around s1's *starting* axis.
        m.rotate({p1: p1Start, p2: p2Start}, 45, [p3Copy]);

        cmd.command('t 50 r S0 90 P2 r S1 45 P3');
        while (cmd.anim()) { /* wait for animation to finish */ }

        // Whole-unit precision: S0 and S1 share a substep, so S1's very first
        // cached snapshot trails S0's already-applied first increment by at
        // most one substep (bounded, ~1% of S0's motion) — negligible next to
        // the original bug, where the axis tracked the *entire* rotation and
        // landed over a hundred units away from this expected position.
        const p3 = m.points[3];
        assertEquals(Math.round(p3.x), Math.round(p3Copy.x));
        assertEquals(Math.round(p3.y), Math.round(p3Copy.y));
        assertEquals(Math.round(p3.z), Math.round(p3Copy.z));
    });

    it('command r rotate: every axis of an animated line is frozen before the first rotation runs', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('d 200 200 by2d p0 p2 by2d p1 p3 c2d p0 p1 c2d p1 p2').anim();
        while (cmd.anim() && m.points.length < 9) { /* build the pattern */ }
        // s13 = p7-p4 is the axis of p5's rotation, but p7 is itself rotated by
        // the r before it: snapshotting s13 only when its own r runs sees p7
        // already moved by one substep, and p5 lands ~0.1 off the x axis.
        cmd.command('t 50 r s6 180 p7 r s13 -180 p5');
        while (cmd.anim()) { /* wait for animation to finish */ }
        const [p5, p6, p7] = [m.points[5], m.points[6], m.points[7]];
        assertEquals(Math.abs(p5.x) < 1e-6, true);
        assertEquals(Math.round(p5.y), Math.round(p6.y));
        assertEquals(Math.round(p5.z), 0);
        assertEquals(Math.round(p7.y), Math.round(p6.y));
    });

    it('a line queued while another is animating runs as its own line, like in a script', () => {
        const clock = installClock();
        const lines = ['d 200 200', 'by2d p0 p2 by2d p1 p3', 'c2d p0 p1 c2d p1 p2', 't 1000 r s5 -180 p8 r s6 180 p7 a p2 p3 p5', 't 1000 r s11 90 p2 r s11 -90 p3 a p5'];
        const run = (queueLastDuringAnimation: boolean) => {
            const m = new Model().init(200, 200);
            const cmd = new Command(m);
            cmd.command(lines.slice(0, queueLastDuringAnimation ? 4 : 5).join('\n'));
            for (let i = 0; i < 400; i++) {
                clock.now += 16;
                cmd.anim();
                if (queueLastDuringAnimation && i === 20) cmd.command(lines[4]);
            }
            return cmd;
        };
        try {
            const queued = run(true);
            const script = run(false);
            assertEquals(queued.instructions.slice(-2), lines.slice(3));
            assertEquals(queued.model.serialize(), script.model.serialize());
        } finally {
            clock.restore();
        }
    });

    it("command a adjust: points stacked flat snap exactly onto the point they fold onto (template 'test')", () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command(`d 200 200
            by2d p0 p2 by2d p1 p3
            c2d p0 p1 c2d p1 p2
            t 50 r s5 -180 p8 r s6 180 p7 r s13 -180 p5 p2 p3`).anim();
        while (cmd.anim()) { /* wait for animation to finish */ }
        // p5 and p7 end up stacked on p6, so p2 could sit anywhere on a circle
        // around p4-p6; the flat fold puts it exactly on p1 (and p3 on p0).
        const [p0, p1, p2, p3] = m.points;
        for (const [a, b] of [[p2, p1], [p3, p0]]) {
            assertEquals(Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z) < 1e-6, true);
        }
    });

    it('command move', () => {
        cde.command('d 200 200').anim();
        const pt = model.points[2];
        assertEquals(Math.round(pt.x), 200);
        cde.command('move 10 20 30 P2').anim();
        assertEquals(Math.round(pt.x), 210);
        assertEquals(Math.round(pt.y), 220);
        assertEquals(Math.round(pt.z), 30);
    });

    it('command move adjust check as sent by Helper', () => {
        cde.command('d 200 200').anim();
        const pt = model.points[2];
        cde.command('move 10 0 0 p2 adjust p2 check');
        while (cde.anim()) { /* drain */ }
        assertEquals(pt.select, false);
    });

    it('command adjust', () => {
        cde.command('d 200 200').anim();
        const pt = model.points[2];
        assertEquals(Math.round(pt.x), 200);
        cde.command('move 10 1 0 P2').anim();
        assertEquals(Math.round(pt.x), 210);
        cde.command('adjust 2').anim();
        assertEquals(Math.round(pt.x), 200);
        assertEquals(Math.round(pt.y), 201);
        assertEquals(Math.round(pt.z), 0);
    });

    it('multiline command', () => {
        cde.command('d 200 200').anim();
        cde.command(`
        by2d P0 P2
        by3d P1 P3
        `);
        while(cde.anim()) {/* wait for all commands to finish */}
        assertEquals(model.points.length, 5);
        assertEquals(model.segments.length, 8);
    });

    // Undo
    it('undo', () => {
        cde.command('d 200 200').anim();
        cde.command('d 200 200').anim();
        assertEquals(Math.round(model.points[2].y), 200);
        // Rotate around axe [0,1] by 90 points [2,3]
        cde.command('rotate S0 90 P2 P3');
        while(cde.anim()) {/* wait for animation to finish */}
        assertEquals(Math.round(model.points[2].y), -200);
        // Undo
        cde.command('undo');
        while(cde.anim()) {/* wait for animation to finish */}
        assertEquals(Math.round(model.points[2].y), 200);
    });

    it('undo', () => {
        cde.command('d 200 200').anim();
        assertEquals(Math.round(model.points[2].y), 200);
        cde.command('time 10 rotate S0 90 P2 P3');
        while(cde.anim()) {/* wait for animation to finish */}
        assertEquals(Math.round(model.points[2].y), -200);
        cde.command('undo');
        while(cde.anim()) {/* wait for animation to finish */}
        assertEquals(Math.round(model.points[2].y), 200);
    });

    it('undo then new commands still run', () => {
        // Mouse-like: only `t … r …`, no prior execute() snapshot with state=run
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('t 10 rotate S0 90 P2 P3');
        let n = 0;
        while (cmd.anim()) { /* drain anim */ }
        assertEquals(n < 10000, true, 'animation should finish');
        assertEquals(Math.round(m.points[2].y), -200);
        cmd.command('\nundo\n'); // template textContent is rarely exactly "undo"
        n = 0;
        while (cmd.anim()) { /* drain undo */ }
        assertEquals(n < 10000, true, 'undo should finish');
        assertEquals(m.state, State.run, 'undo must return to run');
        assertEquals(Math.round(m.points[2].y), 200);
        cmd.command('m 0 10 0 p2').anim();
        assertEquals(Math.round(m.points[2].y), 210, 'command after undo must execute');
    });

    it('undo with empty stack returns to run', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('undo').anim();
        assertEquals(m.state, State.run);
        cmd.command('m 0 10 0 p2').anim();
        assertEquals(Math.round(m.points[2].y), 210);
    });

    it('undo drops last diagonal from recorded instructions', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('d 200 200').anim();
        cmd.command('c2d P0 P2').anim();
        cmd.command('c2d P1 P3').anim();
        cmd.command('undo');
        while (cmd.anim()) { /* drain undo */ }
        const done = cmd.instructions.slice(0, cmd.cursor);
        const recorded = done.join('\n');
        const diagonals = done.filter((line) => /c2d/i.test(line));
        assertEquals(diagonals.length, 1, recorded);
    });

    // Animation commands
    it('one snapshot per instruction, and a path of positions per animated instruction', () => {
        const clock = installClock(0);
        try {
            const m = new Model().init(200, 200);
            const cmd = new Command(m);
            cmd.command('d 200 200').anim();
            cmd.command('by2d p0 p2').anim();
            cmd.command('t 100 rotate S0 90 P2 P3');
            cmd.anim();
            for (let i = 1; i <= 10; i++) {
                clock.now = i * 10;
                cmd.anim();
            }
            assertEquals(cmd.instructions, ['d 200 200', 'by2d p0 p2', 't 100 rotate S0 90 P2 P3']);
            assertEquals(cmd.snapshots.length, 4);
            assertEquals(cmd.cursor, 3);
            assertEquals([cmd.paths[1], cmd.paths[2]], [null, null]);
            const frames = cmd.paths[3].frames;
            assertEquals(cmd.paths[3].duration, 100);
            assertEquals(frames.length, 11);
            assertEquals([frames[0].tn, frames.at(-1).tn], [0, 1]);
            assertEquals(frames.every((f: { coords: Float64Array }) => f.coords.length === m.points.length * 3), true);
        } finally {
            clock.restore();
        }
    });

    it('undo interpolates back along the recorded path, redo forward', () => {
        const clock = installClock(0);
        try {
            const m = new Model().init(200, 200);
            const cmd = new Command(m);
            cmd.command('d 200 200').anim();
            cmd.command('t 100 rotate S0 180 P2 P3');
            for (let i = 0; i <= 10; i++) {
                clock.now = i * 10;
                cmd.anim();
            }
            assertEquals([Math.round(m.points[2].y), Math.round(m.points[2].z)], [-600, 0]);
            clock.now = 1000;
            cmd.command('undo');
            assertEquals(m.state, State.undo);
            assertEquals(cmd.cursor, 1);
            clock.now = 1050;
            cmd.anim();
            assertEquals(Math.abs(Math.round(m.points[2].y) + 200) <= 20, true);
            assertEquals(Math.abs(Math.round(Math.abs(m.points[2].z)) - 400) <= 20, true);
            clock.now = 1100;
            cmd.anim();
            assertEquals(m.state, State.run);
            assertEquals([Math.round(m.points[2].y), Math.round(m.points[2].z)], [200, 0]);
            cmd.command('redo');
            clock.now = 1150;
            cmd.anim();
            assertEquals(Math.abs(Math.round(Math.abs(m.points[2].z)) - 400) <= 20, true);
            clock.now = 1200;
            cmd.anim();
            assertEquals([Math.round(m.points[2].y), cmd.cursor, m.state], [-600, 2, State.run]);
        } finally {
            clock.restore();
        }
    });

    it('undo keeps the undone steps for redo until a new instruction replaces them', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('d 200 200').anim();
        cmd.command('c2d P0 P2').anim();
        cmd.command('c2d P1 P3').anim();
        cmd.command('undo').anim();
        cmd.command('undo').anim();
        assertEquals([cmd.cursor, cmd.instructions.length, m.faces.length], [1, 3, 1]);
        cmd.command('undo').anim();
        assertEquals(cmd.cursor, 1, 'define cannot be undone');
        cmd.command('redo').anim();
        assertEquals([cmd.cursor, m.faces.length], [2, 2]);
        cmd.command('by2d P0 P2').anim();
        assertEquals(cmd.instructions, ['d 200 200', 'c2d P0 P2', 'by2d P0 P2']);
        cmd.command('redo').anim();
        assertEquals(cmd.cursor, 3);
    });

    it('run plays the undone steps as animated redo, until a pause instruction', () => {
        const clock = installClock(0);
        try {
            const m = new Model().init(200, 200);
            const cmd = new Command(m);
            const settle = () => {
                for (let i = 0; i < 100 && (cmd.busy || cmd.playing || m.state === State.undo); i++) {
                    clock.now += 20;
                    cmd.anim();
                }
            };
            cmd.command('d 200 200\nc2d P0 P2\nt 100 rotate S0 90 P2 P3\npause\nc2d P1 P3');
            settle();
            assertEquals([cmd.cursor, m.state], [4, State.pause]);
            cmd.command('run');
            settle();
            assertEquals(cmd.cursor, 5);
            const end = m.serialize();
            cmd.goTo(1);
            cmd.command('run');
            assertEquals(cmd.playing, true);
            settle();
            assertEquals([cmd.cursor, cmd.playing], [4, false], 'stops after the pause instruction');
            cmd.command('run');
            settle();
            assertEquals([cmd.cursor, m.serialize()], [5, end]);
        } finally {
            clock.restore();
        }
    });

    it('pause stops a running script at the end of the current line, run resumes it', () => {
        const clock = installClock(0);
        try {
            const m = new Model().init(200, 200);
            const cmd = new Command(m);
            cmd.command('d 200 200\nt 100 rotate S0 90 P2 P3\nc2d P0 P2');
            cmd.anim();
            cmd.anim();
            clock.now = 50;
            cmd.anim();
            assertEquals([m.state, cmd.playing], [State.anim, true]);
            cmd.command('pause');
            assertEquals(cmd.playing, false);
            for (let i = 0; i < 5; i++) {
                clock.now += 50;
                cmd.anim();
            }
            assertEquals([cmd.cursor, m.state, cmd.busy], [2, State.pause, true]);
            cmd.command('run');
            while (cmd.anim()) { /* finish */ }
            assertEquals([cmd.cursor, m.faces.length], [3, 2]);
        } finally {
            clock.restore();
        }
    });

    it('command t 10 rotate S0 90 P2 P3', () => {
        cde.command('t 10 rotate S0 90 P2 P3');
        while(cde.anim()) {/* wait for animation to finish */}
        const pt = model.points[2];
        assertEquals(Math.round(pt.x), 200);
        assertEquals(Math.round(pt.y), -200);
        assertEquals(Math.round(pt.z), 400);
    });

    // Presentation commands
    it('command tx ty tz', () => {
        cde.command('d 200 200');
        cde.command('c3d P0 P1 c3d P0 P3 c3d P0 P2 c3d P1 P3');
        cde.command('c3d P0 P8 c3d P8 P3 c3d P0 P4 c3d P4 P1');
        cde.command('c3d P6 P0 c3d P6 P1 c3d P6 P2 c3d P6 P3');
        cde.command('r S48 179 P21 P0 P9').anim();
        while(cde.anim()) {/* wait for all commands to finish */}
        cde.command('ty 90').anim();
        assertEquals(model.segments.length, 56);
        assertEquals(model.points.length, 25);
    });

    it('command turn 180', () => {
        const cdeReset = new Command(model);
        cdeReset.command('d 200 200').anim();
        cdeReset.command('tx 180').anim();
        // Model points rotated around X axis
        assertEquals(Math.round(model.points[0].x), -200);
        assertEquals(Math.round(model.points[0].y), 200);
        cdeReset.command('ty 180').anim();
        // Model points rotated around Y axis
        assertEquals(Math.round(model.points[0].x), 200);
    });

    it('end', () => {
        cde.command('d 200 200 end c P0 2P c P1 P3').anim();
        assertEquals(model.segments.length, 4);
        assertEquals(model.points.length, 4);
    });
    // Interpolator
    it('Interpolator', () => {
        cde.command('d 200 200').anim();
        cde.command('il').anim();
        assertEquals(cde.interpolator, Interpolator.LinearInterpolator);
        cde.command('iad').anim();
        assertEquals(cde.interpolator, Interpolator.AccelerateDecelerateInterpolator);
        cde.command('iso').anim();
        assertEquals(cde.interpolator, Interpolator.SpringOvershootInterpolator);
        cde.command('isb').anim();
        assertEquals(cde.interpolator, Interpolator.SpringBounceInterpolator);
        cde.command('igb').anim();
        assertEquals(cde.interpolator, Interpolator.GravityBounceInterpolator);
        cde.command('ib').anim();
        assertEquals(cde.interpolator, Interpolator.BounceInterpolator);
        cde.command('io').anim();
        assertEquals(cde.interpolator, Interpolator.OvershootInterpolator);
        cde.command('ia').anim();
        assertEquals(cde.interpolator, Interpolator.AnticipateInterpolator);
        cde.command('iao').anim();
        assertEquals(cde.interpolator, Interpolator.AnticipateOvershootInterpolator);
    });
    // Offset
    it('command offset', () => {
        cde.command('d 200 200').anim();
        cde.command('c3d P0 P2').anim();
        // cde.command('o 42 F1').anim();
        cde.tokenTodo = cde.tokenize('o 42  F1');
        cde.iToken = 0;
        cde.execute(cde.iToken);
        assertEquals(model.faces[0].offset, 0);
        assertEquals(Math.round(model.faces[1].offset*100)/100, 0.42);
    });

    it('toggles labels lines snap textures', () => {
        cde.command('d 200 200').anim();
        const before = {
            labels: model.labels,
            lines: model.lines,
            snap: model.snap,
            textures: model.textures,
        };
        cde.command('labels lines snap textures');
        while (cde.anim()) { /* wait */ }
        assertEquals(model.labels, !before.labels);
        assertEquals(model.lines, !before.lines);
        assertEquals(model.snap, !before.snap);
        assertEquals(model.textures, !before.textures);
    });

    it('layers landing together on both sides of a closed crease are separated', () => {
        const command = new Command(new Model().init(200, 200));
        const { model } = command;
        const original = performance.now.bind(performance);
        let now = 0;
        performance.now = () => now;
        try {
            for (const line of ['d 200 200', 'by2d p1 p3', 't 200 r s4 -180 p2', 'split s4 0.5', 'p3d s0 p4', 'b3d s7 s5',
                't 500 r s7 -180 p8 a p1', 't 500 r s7 180 p8 a p1']) {
                command.command(line);
                while (command.busy) {
                    now += 16;
                    command.anim();
                }
            }
        } finally {
            performance.now = original;
        }
        const s13 = model.segments[13];
        assertEquals([s13.assignment, Math.abs(model.foldAngle(s13))], ['V', 180]);
        // A valley: the fronts face each other, see Model.checkAssignments()
        const [f, g] = Model.incidentFaces(model, s13);
        assertEquals(Math.round((f.offset + g.offset) * 10) / 10, -0.1);
    });

    it('check reports the creases folded against their mark', () => {
        const check = (script: string) => {
            const lines: string[] = [];
            const command = new Command(new Model().init(200, 200));
            command.command(script);
            while (command.anim()) { /* wait */ }
            command.commandArea = { addLine: (line: string) => lines.push(line) };
            command.command('check');
            while (command.anim()) { /* wait */ }
            return { reports: lines.filter((line) => line.startsWith('// check')), segments: command.model.segments };
        };
        const crease = 'd 200 200\nby2d p0 p2\n';
        // Flat, a mark contradicts nothing
        assertEquals(check(`${crease}mountain s4`).reports, []);
        assertEquals(check(`${crease}r s4 90 p1`).reports, []);
        assertEquals(check(`${crease}r s4 -90 p1`).reports, []);
        // Closed, the layers tell the side
        assertEquals(check(`${crease}r s4 180 p1`).reports, []);
        assertEquals(check(`${crease}r s4 -180 p1`).reports, []);
        for (const angle of [90, -90, 180, -180]) {
            const { segments: [, , , , s4] } = check(`${crease}r s4 ${angle} p1`);
            const [mark, wrong] = s4.assignment === 'V' ? ['mountain', 'M'] : ['valley', 'V'];
            const { reports, segments } = check(`${crease}r s4 ${angle} p1\n${mark} s4`);
            const folded = wrong === 'M' ? Math.abs(angle) : -Math.abs(angle);
            assertEquals(reports, [`// check assignment s4(${folded}) ${wrong}`]);
            assertEquals(segments[4].select, true);
        }
    });

    it('selectPoints selectSegments selectFaces', () => {
        cde.command('d 200 200').anim();
        cde.command('c3d P0 P2').anim();
        cde.command('sp p0 p2').anim();
        assertEquals(model.points[0].select, true);
        assertEquals(model.points[2].select, true);
        assertEquals(model.points[1].select, false);
        cde.command('ss s0').anim();
        assertEquals(model.segments[0].select, true);
        cde.command('sf f0').anim();
        assertEquals(model.faces[0].select, true);
    });

    it('moveOnPoint mop and moveOnSegment mos', () => {
        cde.command('d 200 200').anim();
        cde.command('mop p0 p2').anim();
        assertEquals(model.points[2].x, model.points[0].x);
        assertEquals(model.points[2].y, model.points[0].y);
        assertEquals(model.points[2].z, model.points[0].z);
        cde.command('d 200 200').anim();
        cde.command('mos s0 p2').anim();
        assertEquals(Math.round(model.points[2].y), Math.round(model.points[0].y));
    });

    it('animated zoom and fit', () => {
        const cdeZoom = new Command(model);
        cdeZoom.command('d 200 200').anim();
        cdeZoom.command('z 2 0 0').anim();
        assertEquals(Math.round(model.points[1].x), 400);
        cdeZoom.command('fit').anim();
        assertEquals(Math.round(model.points[1].x), 200);
    });

    it('animated turn around Y: ty angle', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        const clock = installClock(1000);
        try {
            cmd.command('t 1000 ty 180');
            cmd.anim(); // runNext: start animation
            clock.now = 1500; // halfway
            cmd.anim();
            // (-200,-200,0) around Y by 90° → (0,-200,200)
            assertEquals(Math.round(m.points[0].x), 0);
            assertEquals(Math.round(m.points[0].y), -200);
            assertEquals(Math.round(m.points[0].z), 200);
            clock.now = 2000;
            cmd.anim();
            assertEquals(Math.round(m.points[0].x), 200);
            assertEquals(Math.round(m.points[0].y), -200);
            assertEquals(Math.round(m.points[0].z), 0);
            assertEquals(m.state, State.run);
        } finally {
            clock.restore();
        }
    });

    it('animated tx tz', () => {
        for (const cde of ['tx 90', 'tz -45']) {
            const instant = new Model().init(200, 200);
            new Command(instant).command(cde).anim();
            const animated = new Model().init(200, 200);
            const cmd = new Command(animated);
            const clock = installClock(0);
            try {
                cmd.command(`t 400 ${cde}`);
                cmd.anim();
                clock.now = 200;
                cmd.anim();
                clock.now = 400;
                cmd.anim();
            } finally {
                clock.restore();
            }
            for (let i = 0; i < instant.points.length; i++) {
                assertEquals(Math.round(animated.points[i].x), Math.round(instant.points[i].x), `${cde} x`);
                assertEquals(Math.round(animated.points[i].y), Math.round(instant.points[i].y), `${cde} y`);
                assertEquals(Math.round(animated.points[i].z), Math.round(instant.points[i].z), `${cde} z`);
            }
        }
    });

    it('animated fit', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('z 2 0 0').anim();
        assertEquals(Math.round(m.points[1].x), 400);
        const clock = installClock(0);
        try {
            cmd.command('t 1000 fit');
            cmd.anim(); // start
            clock.now = 500;
            cmd.anim();
            // s=0.5, centered at origin: x(t) = 400 * (1 - 0.5 t) → 300 at t=0.5
            assertEquals(Math.round(m.points[1].x), 300);
            clock.now = 1000;
            cmd.anim();
            assertEquals(Math.round(m.points[1].x), 200);
            assertEquals(Math.round(m.points[1].y), -200);
            assertEquals(m.state, State.run);
        } finally {
            clock.restore();
        }
    });

    it('animated fit recenters a translated model', () => {
        const m = new Model().init(200, 200);
        const cmd = new Command(m);
        cmd.command('move 100 0 0').anim();
        const clock = installClock(0);
        try {
            cmd.command('t 200 fit');
            cmd.anim();
            clock.now = 200;
            cmd.anim();
        } finally {
            clock.restore();
        }
        const b = m.get3DBounds();
        assertEquals(Math.round((b.xMin + b.xMax) / 2), 0);
        assertEquals(Math.round(b.xMax - b.xMin), 400);
    });

    it('pause and run', () => {
        cde.command('d 200 200').anim();
        cde.command('pause').anim();
        assertEquals(cde.anim(), false);
        cde.command('run');
        assertEquals(model.state, State.run);
    });

    it('stop discards the not-yet-executed tail of the queue', () => {
        cde.command('d 200 200').anim();
        // Queue three instructions but only let the first one run.
        cde.command('by2d p0 p2\nby2d p1 p3\nc2d p0 p1');
        cde.anim();
        const consumed = cde.iToken;
        assertEquals(consumed > 0, true);
        assertEquals(cde.tokenTodo.length > consumed, true);

        cde.command('stop');
        assertEquals(cde.tokenTodo.length, consumed);
        assertEquals(cde.iToken, consumed);
        assertEquals(cde.anim(), false); // nothing left queued to run

        // A freshly typed instruction runs normally, unaffected by the discarded tail.
        const facesBefore = model.faces.length;
        cde.command('c2d p1 p2');
        cde.anim();
        assertEquals(model.faces.length > facesBefore, true);
    });

    it('stop as a token embedded in a loaded script halts it there', () => {
        // Simulates a whole template loaded in one command() call (e.g., from index.html)
        // with a 'stop' line inserted partway through, as a breakpoint.
        cde.command('d 200 200\nstop\nby2d p0 p2\nby2d p1 p3\nc2d p0 p1');
        let guard = 0;
        while (cde.anim() && guard < 100) guard++;
        assertEquals(cde.iToken, cde.tokenTodo.length); // nothing left queued
        assertEquals(model.points.length, 4); // creases after 'stop' never ran

        const facesBefore = model.faces.length;
        cde.command('c2d p1 p2');
        cde.anim();
        assertEquals(model.faces.length > facesBefore, true);
    });

    // execute one instruction directly from tokenTodo
    it('execute', () => {
        cde.command('d 200 200').anim();
        assertEquals(model.points.length, 4);
        assertEquals(model.faces.length, 1);

        // Directly execute a cross-split instruction
        cde.tokenTodo = cde.tokenize('c3d P0 P2');
        cde.iToken = 0;
        cde.execute(cde.iToken);

        // The face should be split in two
        assertEquals(model.faces.length, 2);
        assertEquals(model.points.length, 4);
        assertEquals(model.segments.length, 5);
        assertEquals(cde.iToken > 0, true);
    });

    it('steps() returns one Model snapshot per instruction', () => {
        const cmd = new Command(new Model());
        cmd.command('d 200 200').anim();
        cmd.command('by3d P0 P2').anim();
        const steps = cmd.steps();
        assertEquals(steps.length, 2);
        assertEquals(steps[0].faces.length, 1, 'after define: still 1 face');
        assertEquals(steps[1].faces.length, 2, 'after split: 2 faces');
        // Independent snapshots: mutating one does not affect the other
        steps[0].points[0].x = 999;
        assertEquals(steps[1].points[0].x !== 999, true);
    });

    it('steps() holds the settled result of an animated (t ...) instruction', () => {
        const cmd = new Command(new Model());
        cmd.command('d 200 200').anim();
        cmd.command('t 500 tz 90');
        while (cmd.anim()) cmd.tStart = performance.now() - cmd.duration - 1;
        const steps = cmd.steps();
        assertEquals(steps.length, 2);
        const p0 = steps[1].points[0];
        // Quarter turn around z: (x,y) -> (-y, x)
        assertEquals(Math.round(p0.x), 200);
        assertEquals(Math.round(p0.y), -200);
    });

    describe('mountain and valley set by folding', () => {
        const run = (cmd: Command, text: string) => {
            const clock = installClock();
            try {
                cmd.command(text);
                for (let i = 0; i < 100; i++) { cmd.anim(); clock.now += 100; }
            } finally {
                clock.restore();
            }
        };
        const folded = (line: string) => {
            const cmd = new Command(new Model().init(200, 200));
            run(cmd, 'by2d p0 p2');
            run(cmd, line);
            return cmd;
        };

        it('the side is kept once flat, animated or not', () => {
            for (const time of ['', 't 1000 ']) {
                const marks = [180, -180].map((angle) => folded(`${time}r s4 ${angle} p1`).model.segments[4].assignment);
                assertEquals([...marks].sort(), ['M', 'V']);
                // Same side as a fold at right angle, whose side can be seen
                const half = folded(`${time}r s4 90 p1`).model;
                assertEquals(marks[0], half.points[1].z > 0 ? 'V' : 'M');
            }
        });

        it('the borders are never marked, unfolding keeps the mark, undo takes it back', () => {
            const cmd = folded('t 1000 r s4 180 p1');
            const mark = cmd.model.segments[4].assignment;
            run(cmd, 'mountain s0 s1 s2 s3');
            assertEquals(cmd.model.segments.slice(0, 4).map((s) => s.assignment), ['B', 'B', 'B', 'B']);
            run(cmd, 't 1000 r s4 -180 p1');
            assertEquals(cmd.model.segments[4].assignment, mark);
            cmd.goTo(1);
            assertEquals(cmd.model.segments[4].assignment, 'U');
        });
    });

    describe('layers piled up by folding', () => {
        const run = (cmd: Command, text: string) => {
            const clock = installClock();
            try {
                cmd.command(text);
                for (let i = 0; i < 60; i++) { cmd.anim(); clock.now += 100; }
            } finally {
                clock.restore();
            }
        };
        // Faces from back to front, and their heights
        const pile = (cmd: Command) => cmd.model.faces
            .map((face) => ({face, depth: Model.layerDepth(face)}))
            .sort((a, b) => a.depth - b.depth);

        it('the folded face lands on the side it comes from, animated or not', () => {
            for (const time of ['', 't 1000 ']) {
                for (const angle of [180, -180]) {
                    const cmd = new Command(new Model().init(200, 200));
                    run(cmd, 'by2d p0 p2');
                    const moving = cmd.model.faces.find((face) => face.points.includes(cmd.model.points[1]))!;
                    run(cmd, `r s4 ${angle / 2} p1`);
                    const front = cmd.model.points[1].z > 0;
                    run(cmd, `${time}r s4 ${angle / 2} p1`);
                    const layers = pile(cmd);
                    assertEquals(layers[1].depth - layers[0].depth > 0.05, true);
                    assertEquals(layers[front ? 1 : 0].face, moving);
                }
            }
        });

        it('layers landing together from two different folds are all ordered', () => {
            const clock = installClock(0);
            try {
                const cmd = new Command(new Model().init(200, 200));
                // Paper hat, opened and flattened the other way: four layers turn around s15, the others around s11
                cmd.command(`d 210 297
                b2d s2 s0
                r s6 180 p2 p3
                c3d p4 p5
                b3d s6 s9
                r s13 180 p4 p10
                b3d s7 s9
                r s17 -180 p5 p12
                by2d p9 p12
                r s21 180 p9 p7 p3 p2
                b3d s18 s5
                r s17 180 p12 p2 p14
                b3d s3 s4
                r s26 180 p3
                by2d p10 p11
                r s28 -180 p8 p1 p10 p0
                b2d s28 s1
                r s31 -180 p1
                b2d s14 s29
                r s33 180 p0
                by3d p15 p14
                t 1000 r s15 109.47 p4 p5 p13 p7 p20 p25 p26 r s11 90 p1 p2 p14 p17 p11 p12 p21 p23
                t 1000 r s15 70.53 p4 p5 p13 p7 p20 p25 p26 r s11 90 p1 p2 p14 p17 p11 p12 p21 p23`);
                for (let i = 0; i < 300; i++) {
                    clock.now += 16;
                    cmd.anim();
                }
                const {faces} = cmd.model;
                assertEquals(faces.every((face) => face.points.every((p: Point) => Math.abs(p.z) < 1)), true, 'the hat should be flat');
                // f10 is the brim, in front of the layer f21 that it covers, itself in front of f17
                const level = (f: number) => Model.facing(faces[f]) * faces[f].offset;
                assertEquals(level(10) - level(21) > 0.05, true, `f10 ${level(10)} should be above f21 ${level(21)}`);
                assertEquals(level(21) - level(17) > 0.05, true, `f21 ${level(21)} should be above f17 ${level(17)}`);
                // f20 and f3 are one sheet, the crease between them is not folded
                assertEquals(Math.abs(level(20) - level(3)) < 1e-6, true, `f20 ${level(20)} should be level with f3 ${level(3)}`);
            } finally {
                clock.restore();
            }
        });
        it('two layers folded together are reversed on top of the others, undo takes it back', () => {
            const cmd = new Command(new Model().init(200, 200));
            run(cmd, 'by2d p0 p2');
            run(cmd, 't 1000 r s4 180 p1');
            const before = pile(cmd).map(({face}) => cmd.model.faces.indexOf(face));
            run(cmd, 'by3d p1 p4');
            run(cmd, 'c3d p0 p2');
            const axis = cmd.model.segments.find((s) => Model.incidentFaces(cmd.model, s).length === 2
                && !s.p1.xf && !s.p1.yf && s.p2 === cmd.model.points[1])!;
            const model = cmd.model;
            const mobile = model.mobileFaces(model.faces.find((f) => f.points.includes(model.points[0]))!, axis);
            const ids = [...new Set(mobile.flatMap((f) => f.points))].filter((p) => !model.onFoldLine(p, p, axis))
                .map((p) => `p${model.points.indexOf(p)}`).join(' ');
            const still = pile(cmd).filter(({face}) => !mobile.includes(face)).map(({face}) => face);
            const moved = pile(cmd).filter(({face}) => mobile.includes(face)).map(({face}) => face);
            assertEquals([mobile.length, still.length], [2, 2]);
            run(cmd, `r s${model.segments.indexOf(axis)} 90 ${ids}`);
            const front = model.points[0].z > 0;
            run(cmd, `t 1000 r s${model.segments.indexOf(axis)} 90 ${ids}`);
            const layers = pile(cmd);
            assertEquals(layers.map(({face}) => face), front ? [...still, ...moved.reverse()] : [...moved.reverse(), ...still]);
            assertEquals(layers.every(({depth}, i) => i === 0 || depth - layers[i - 1].depth > 0.05), true);
            cmd.goTo(2);
            assertEquals(pile(cmd).map(({face}) => cmd.model.faces.indexOf(face)), before);
        });
    });
});
