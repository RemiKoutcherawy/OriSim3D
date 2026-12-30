import { View2d } from "../js/View2d.js";
import { Model } from "../js/Model.js";
import { describe, it } from "node:test";
import { assertAlmostEquals, assertEquals } from "@std/assert";

describe("View2d", () => {
    const calls: { method: string; args: unknown[] }[] = [];
    const mockContext = {
        font: "",
        lineWidth: 1,
        strokeStyle: "",
        fillStyle: "",
        beginPath: () => calls.push({ method: "beginPath", args: [] }),
        arc: (...args: unknown[]) => calls.push({ method: "arc", args }),
        moveTo: (...args: unknown[]) => calls.push({ method: "moveTo", args }),
        lineTo: (...args: unknown[]) => calls.push({ method: "lineTo", args }),
        closePath: () => calls.push({ method: "closePath", args: [] }),
        stroke: () => calls.push({ method: "stroke", args: [] }),
        fill: () => calls.push({ method: "fill", args: [] }),
        fillText: (...args: unknown[]) => calls.push({ method: "fillText", args }),
        save: () => calls.push({ method: "save", args: [] }),
        restore: () => calls.push({ method: "restore", args: [] }),
        setTransform: (...args: unknown[]) => calls.push({ method: "setTransform", args }),
        fillRect: (...args: unknown[]) => calls.push({ method: "fillRect", args }),
        setLineDash: (...args: unknown[]) => calls.push({ method: "setLineDash", args }),
    };

    const mockCanvas = {
        width: 800,
        height: 600,
        clientLeft: 0,
        clientTop: 0,
        getBoundingClientRect: () => ({ width: 800, height: 600 }),
        getContext: () => mockContext,
    };

    const model = new Model().init(200, 200);
    // Split model to have 2 faces and an internal segment
    model.splitCross2d(model.points[0], model.points[2]);

    // deno-lint-ignore no-explicit-any
    const view2d = new View2d(model, mockCanvas as any);

    it("draws no text when labels are off", () => {
        calls.length = 0;
        model.labels = false;
        view2d.drawModel();
        assertEquals(calls.filter((c) => c.method === "fillText").length, 0);
        model.labels = true;
    });

    it("labels only what is hovered when labels are off", () => {
        model.labels = false;
        const texts = (hovered: { hover: boolean }) => {
            calls.length = 0;
            hovered.hover = true;
            view2d.drawModel();
            hovered.hover = false;
            return calls.filter((c) => c.method === "fillText").map((c) => c.args[0]);
        };
        assertEquals(texts(model.points[2]), ["2"]);
        assertEquals(texts(model.segments[1]), ["1"]);
        assertEquals(texts(model.faces[1]), ["1", "+"]);
        model.labels = true;
    });

    it("zoomAt() keeps the drawing under the pointer in place, resetZoom() restores the fit", () => {
        view2d.fit();
        const { scale, xOffset, yOffset } = view2d;
        const xf = (100 - xOffset) / scale, yf = (50 - yOffset) / scale;
        view2d.zoomAt(2, 100, 50);
        assertEquals(view2d.scale, 2 * scale);
        assertAlmostEquals(xf * view2d.scale + view2d.xOffset, 100);
        assertAlmostEquals(yf * view2d.scale + view2d.yOffset, 50);
        view2d.resetZoom();
        assertEquals([view2d.scale, view2d.xOffset, view2d.yOffset], [scale, xOffset, yOffset]);
    });

    it("drawFaces renders face index and normal sign", () => {
        calls.length = 0;
        view2d.drawFaces(model.faces);
        const textCalls = calls.filter((c) => c.method === "fillText");
        // For each of 2 faces: index and normal ('+')
        const texts = textCalls.map((c) => c.args[0]);
        assertEquals(texts.includes("0"), true);
        assertEquals(texts.includes("1"), true);
        assertEquals(texts.includes("+"), true);
    });

    it("drawSegments renders segment index and angle between faces", () => {
        calls.length = 0;
        view2d.drawSegments(model.segments);
        const textCalls = calls.filter((c) => c.method === "fillText");
        const texts = textCalls.map((c) => c.args[0]);
        // Internal diagonal segment connects 2 coplanar faces, so angle 0 is drawn
        assertEquals(texts.includes("0"), true);
    });

    it("drawModel executes completely without errors", () => {
        calls.length = 0;
        view2d.drawModel();
        assertEquals(calls.length > 0, true);
    });
});
