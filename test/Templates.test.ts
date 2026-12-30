import { Model } from '../js/Model.js';
import { Command } from '../js/Command.js';
import { Segment } from '../js/Segment.js';
import { describe, it } from "node:test";
import { assert, assertEquals } from "@std/assert";

function runLine(command: Command, line: string) {
    const original = performance.now.bind(performance);
    let now = 0;
    performance.now = () => now;
    try {
        command.command(line);
        for (let i = 0; command.busy && i < 1000; i++) {
            now += 16;
            command.anim();
        }
        assert(!command.busy, `unfinished: ${line}`);
    } finally {
        performance.now = original;
    }
}

// Paper does not stretch: a wrong point index in a template shows up as a segment
// whose folded length differs from its length on the flat sheet.
describe('Templates', () => {
    for (const name of ['squash-fold', 'rabbit-ear-fold', 'reverse-fold', 'triangle-base', 'square-base']) {
        it(`${name} folds without stretching the paper`, () => {
            const command = new Command(new Model().init(200, 200));
            const stretched: string[] = [];
            for (const line of Deno.readTextFileSync(`templates/${name}.txt`).split('\n')) {
                runLine(command, line);
                const { model } = command;
                const bad = model.segments.filter((s: Segment) => Math.abs(Segment.length3d(s) / model.scale - Segment.length2d(s)) > 1);
                if (bad.length) stretched.push(line);
            }
            assertEquals(stretched, []);
        });
    }
});
