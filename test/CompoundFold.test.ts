import { Model } from "../js/Model.js";
import { Command } from "../js/Command.js";
import { Segment } from "../js/Segment.js";
import { describe, it } from "node:test";
import { assert, assertEquals } from "@std/assert";

// Longest relative stretch seen on the way, console messages and final model
function play(script: string) {
    const command = new Command(new Model().init(200, 200)), { model } = command;
    const messages: string[] = [];
    command.commandArea = { addLine: (line: string) => { if (line.startsWith("// ")) messages.push(line); } };
    const original = performance.now.bind(performance);
    let now = 0, strain = 0;
    performance.now = () => now;
    try {
        for (const line of script.trim().split("\n")) {
            if (line.startsWith("//") || line === "pause") continue;
            command.command(line);
            while (command.busy) {
                now += 16;
                command.anim();
                for (const s of model.segments) {
                    const length = Segment.length2d(s);
                    strain = Math.max(strain, Math.abs(Segment.length3d(s) / model.scale - length) / length);
                }
            }
        }
    } finally {
        performance.now = original;
    }
    return { command, model, messages, strain };
}

const at = (model: Model, i: number) => {
    const { x, y, z } = model.points[i];
    return [x, y, z].map((v) => Math.round(v) || 0);
};
const half = `d 200 200
by2d p1 p3
r s4 -180 p2
split s4 0.5
`;
const quarter = `d 200 200
c2d p1 p2
c2d p0 p1
r s6 180 p3 p7 p2
`;
const bird = `d 200 200
c2d p0 p1
c2d p1 p2
by2d p1 p3
r s12 -180 p2 p5 p7
t 500 reverseInside p6 p4 p1
t 500 reverseInside p6 p8 p3
t 500 petalFold p0 p6
t 500 petalFold p2 p6
`;

describe("CompoundFold", () => {
    it("reverseInside puts the tip between the layers", () => {
        const { model, messages, strain } = play(`${half}p3d s0 p4\nb3d s7 s5\nt 500 reverseInside p4 p7 p1\ncheck`);
        assertEquals(messages, []);
        assert(strain < 0.02, `strain ${strain}`);
        assertEquals(at(model, 1), [0, -283, 0]);
        // From front to back: front layer, both sides of the tip, back layer
        const heights = [3, 4, 5, 2].map((f) => Model.facing(model.faces[f]) * model.faces[f].offset);
        assert(heights.every((h, i) => !i || h < heights[i - 1]), `${heights}`);
    });

    it("reverseOutside wraps the tip around the layers, or says when it can't", () => {
        const { model, messages } = play(`${half}split s3 0.4\nt 500 reverseOutside p4 p5 p1\ncheck`);
        assertEquals(messages, []);
        assertEquals(at(model, 1), [262, 108, 0]);
        const wrong = play(`${half}p3d s0 p4\nb3d s7 s5\nreverseOutside p4 p7 p1`);
        assertEquals(wrong.messages.length, 1);
        assert(wrong.messages[0].includes("essayer reverseInside"));
        assertEquals([wrong.model.faces.length, at(wrong.model, 1)], [6, [200, -200, 0]]);
    });

    it("crimpFold folds the tip twice", () => {
        const { model, messages } = play(`${half}p3d s0 p4\nb3d s7 s5\nsplit s5 0.3\nsplit s10 0.3\nt 500 crimpFold p4 p7 p9 p10 p1\ncheck`);
        assertEquals(messages, []);
        assertEquals(at(model, 1), [140, -225, 0]);
    });

    it("squashFold lays the folded edge on the hinge, swivelFold elsewhere", () => {
        const squash = play(`${quarter}t 500 squashFold p6 p8 p5\ncheck`);
        assertEquals(squash.messages, []);
        assertEquals([at(squash.model, 5), at(squash.model, 2)], [[0, -200, 0], [-200, -200, 0]]);
        const swivel = play(`${quarter}t 500 swivelFold p6 p8 p5 p1\ncheck`);
        assertEquals(swivel.messages, []);
        assertEquals(at(swivel.model, 5), [141, -141, 0]);
    });

    it("squashFold keeps the rest of the paper still", () => {
        const { command, model } = play(quarter);
        const original = performance.now.bind(performance);
        const places = () => [0, 1, 3, 4, 6, 7, 8].map((i) => at(model, i));
        const before = places();
        let now = 0;
        performance.now = () => now;
        try {
            command.command("t 500 squashFold p6 p8 p5");
            while (command.busy) {
                now += 16;
                command.anim();
                assertEquals(places(), before);
            }
        } finally {
            performance.now = original;
        }
        assertEquals(at(model, 5), [0, -200, 0]);
    });

    it("rabbitEar brings two sides on the third one, with or without creases", () => {
        for (const creases of ["by2d p1 p3", "by2d p0 p2\nby2d p1 p3"]) {
            const { model, messages } = play(`d 200 200\n${creases}\nt 500 rabbitEar p1 p3 p2\ncheck`);
            assertEquals(messages, []);
            assertEquals(at(model, 2), [-83, 83, 0]);
        }
    });

    it("two reverse folds and two petal folds make a bird base", () => {
        const { command, model, messages, strain } = play(`${bird}check`);
        assertEquals(messages, []);
        assert(strain < 0.02, `strain ${strain}`);
        // Two flaps up, the two others down
        assertEquals(at(model, 0), at(model, 2));
        assertEquals(at(model, 1), at(model, 3));
        // The history restores the paper before the cuts
        const faces = model.faces.length;
        command.goTo(command.cursor - 2);
        assert(model.faces.length < faces);
        command.goTo(command.cursor + 2);
        assertEquals(model.faces.length, faces);
    });

    it("works the same on a turned and zoomed model", () => {
        const { model, messages } = play(`${half}p3d s0 p4\nb3d s7 s5\ntx -30\nz 0.5\nt 500 reverseInside p4 p7 p1\ncheck`);
        assertEquals(messages, []);
        const p = model.points;
        assert(Math.abs(Math.hypot(p[1].x - p[4].x, p[1].y - p[4].y, p[1].z - p[4].z) - 0.5 * 200 * Math.SQRT2) < 0.1);
    });

    it("reports a wrong use and leaves the paper alone", () => {
        for (const line of ["reverseInside p4 p1", "squashFold p0 p4 p1", "petalFold p0 p1", "reverseInside p1 p3 p4", "rabbitEar p1 p4 p3"]) {
            const { model, messages } = play(`${half}t 100 ${line}`);
            assertEquals([messages.length, model.faces.length, model.points.length], [1, 2, 5], line);
        }
        assertEquals(play(`${half}r s4 90 p2\nreverseInside p4 p0 p1`).messages.length, 1);
    });
});
