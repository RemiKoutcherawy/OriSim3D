import { Model } from "../js/Model.js";
import { Command } from "../js/Command.js";
import { Helper } from "../js/Helper.js";
import { Point } from "../js/Point.js";
import { Segment } from "../js/Segment.js";
import { Face } from "../js/Face.js";
import { Plane } from "../js/Plane.js";
import { Vector3 } from "../js/Vector3.js";

import { describe, it } from "node:test";
import { assertEquals } from "@std/assert";

class MockView3d {
  indexMap = new Map();
  scale = 10;
  angleX = 0;
  angleY = 0;
  constructor(model: Model) {
    model.points.forEach((point, index) => {
      this.indexMap.set(point, index);
    });
    model.points[0].xCanvas = -200;
    model.points[0].yCanvas = -200;
    model.points[1].xCanvas = 200;
    model.points[1].yCanvas = -200;
    model.points[2].xCanvas = 200;
    model.points[2].yCanvas = 200;
    model.points[3].xCanvas = -200;
    model.points[3].yCanvas = 200;
  }
  faceDepth(face: { points: { zEye?: number; z?: number }[] }) {
    let z = 0;
    for (const p of face.points) z += p.zEye ?? 0;
    return z / face.points.length;
  }
}

function captureCmd(command: Command) {
  const cmd: string[] = [];
  const original = command.command.bind(command);
  command.command = (cde) => {
    cmd.push(cde);
    return original(cde);
  };
  return cmd;
}

function setup() {
  const model = new Model().init(200, 200);
  const command = new Command(model);
  const helper = new Helper(model, command, null);
  new MockView3d(model);
  return { model, command, helper };
}

describe("Helper Tests", () => {
  it("id() returns correct identifier strings", () => {
    const { model, helper } = setup();
    assertEquals(helper.id(model.points[0]), "p0");
    assertEquals(helper.id(model.segments[0]), "s0");
    assertEquals(helper.id(model.faces[0]), "f0");
    assertEquals(helper.id(null), "");
  });

  it("down() sets point, segment, or face", () => {
    const { model, helper } = setup();

    helper.down([model.points[0]], [], [], 10, 20);
    assertEquals(helper.downPoint, model.points[0]);
    assertEquals(helper.downSegment, undefined);
    assertEquals(helper.downFace, undefined);

    helper.down([], [model.segments[0]], [], 10, 20);
    assertEquals(helper.downPoint, undefined);
    assertEquals(helper.downSegment, model.segments[0]);
    assertEquals(helper.downFace, undefined);

    helper.down([], [], [model.faces[0]], 10, 20);
    assertEquals(helper.downPoint, undefined);
    assertEquals(helper.downSegment, undefined);
    assertEquals(helper.downFace, model.faces[0]);
    assertEquals(helper.downFaces[0], model.faces[0]);
  });

  it("mark P→P: drag is by, left unassigned regardless of drag direction", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const [p0, _p1, p2] = model.points;

    helper.down([p0], [], [], 0, 0);
    helper.up([p0], [], []);
    assertEquals(p0.select, true);

    // p0-p2 is the diagonal: no existing segment between them, so drag is by
    cmd.length = 0;
    helper.down([p0], [], [], 0, 0);
    helper.currentX = 50;
    helper.currentY = 50; // downward drag
    helper.up([p2], [], []);
    assertEquals(cmd[0], "by3d p0 p2");
    assertEquals(model.getSegment(p0, p2)?.assignment, "U");
  });

  it("mark P→P: drag direction (up/down) doesn't change the command", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const [p0, , p2] = model.points;

    helper.down([p0], [], [], 0, 0);
    helper.currentX = 50;
    helper.currentY = -50; // upward drag
    helper.up([p2], [], []);
    assertEquals(cmd[0], "by3d p0 p2");
  });

  it("mark P→P: drag falls back to across when the two points already share a segment (by would cut nothing)", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const [p0, p1] = model.points; // p0-p1 is an existing edge

    helper.down([p0], [], [], 0, 0);
    helper.currentX = 50;
    helper.currentY = 50;
    helper.up([p1], [], []);
    // The bisector plane crosses the shared edge at its midpoint, splitting it in two
    assertEquals(cmd[0], "c3d p0 p1");
    assertEquals(model.getSegment(p0, p1), undefined);
  });

  it("click on stacked points selects all of them", () => {
    const { model, helper } = setup();
    const p0 = model.points[0];
    // Same canvas projection, distinct model point (folded stack)
    const pExtra = new Point(1, 1, p0.x, p0.y, p0.z);
    pExtra.xCanvas = p0.xCanvas;
    pExtra.yCanvas = p0.yCanvas;
    model.points.push(pExtra);
    const stack = [p0, pExtra];

    helper.down(stack, [], [], 0, 0);
    helper.up(stack, [], []);
    assertEquals(p0.select, true);
    assertEquals(pExtra.select, true);

    // Not a double-click: clear the timer before toggling off
    helper.touchTime = 0;
    helper.lastClickPoints = [];
    helper.down(stack, [], [], 0, 0);
    helper.up(stack, [], []);
    assertEquals(p0.select, false);
    assertEquals(pExtra.select, false);
  });

  it("double-click on a point sends adjust", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const p0 = model.points[0];

    helper.down([p0], [], [], 0, 0);
    helper.up([p0], [], []);
    assertEquals(p0.select, true);

    cmd.length = 0;
    helper.touchTime = Date.now();
    helper.lastClickPoints = [p0];
    helper.down([p0], [], [], 0, 0);
    helper.up([p0], [], []);
    assertEquals(cmd[0], "adjust p0");
  });

  it("point<->segment: drag direction picks perpendicular vs parallel", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const [p0, , p2] = model.points; // p2 is the opposite corner, not on s0
    const s0 = model.segments[0]; // p0-p1

    // Point -> segment: always perpendicular through the point
    helper.down([p0], [], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 0;
    helper.up([], [s0], []);
    assertEquals(cmd[0], "p3d s0 p0");

    // Segment -> point (not on the segment): always the line-onto-point fold
    cmd.length = 0;
    helper.down([], [s0], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 0;
    helper.up([p2], [], []);
    assertEquals(cmd[0], "parallel3d s0 p2");

    // Segment -> a point that lies on it: still the parallel gesture (a no-op split)
    cmd.length = 0;
    helper.down([], [s0], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 0;
    helper.up([p0], [], []);
    assertEquals(cmd[0], "parallel3d s0 p0");
  });

  it("point<->segment on 2d canvas sends p2d / parallel2d", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const [p0, , p2] = model.points;
    const s0 = model.segments[0];
    helper.currentCanvas = "2d";

    helper.down([p0], [], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 0;
    helper.up([], [s0], []);
    assertEquals(cmd[0], "p2d s0 p0");

    cmd.length = 0;
    helper.down([], [s0], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 0;
    helper.up([p2], [], []);
    assertEquals(cmd[0], "parallel2d s0 p2");

    cmd.length = 0;
    helper.down([], [s0], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 0;
    helper.up([p0], [], []);
    assertEquals(cmd[0], "parallel2d s0 p0");
  });

  it("a pull below the first snapped angle neither folds nor creases", () => {
    const { model, command, helper } = setup();
    model.segments[0].select = true;
    const cmd = captureCmd(command);
    helper.down([], [], [model.faces[0]], 0, 0);
    helper.move([], [], [], 0, -15);
    helper.up([], [], [model.faces[0]]);
    assertEquals(cmd, []);
  });

  it("dragging one face folds its whole side, a selected face restores the manual choice", () => {
    const { model, helper } = setup();
    const [p0, p1, p2, p3] = model.points;
    model.splitBy2d(p0, p2);
    model.splitBy2d(p1, p3);
    const axis = model.getSegment(p0, model.getPoint(0, 0)!)!;
    const [face] = Model.incidentFaces(model, axis);
    helper.down([], [], [face], 0, 0);
    // Two triangles on this side of the diagonal: one corner besides the axis line
    assertEquals(helper.foldFaces(axis).length, 2);
    const other = helper.foldFaces(axis).find((f: Face) => f !== face)!;
    face.select = true;
    assertEquals(helper.foldFaces(axis), [face]);
    assertEquals(other.select, false);
  });

  it("m and v mark the hovered crease, twice clears, and undo works", () => {
    const { model, command, helper } = setup();
    model.splitBy2d(model.points[0], model.points[2]);
    const cmd = captureCmd(command);
    const press = (key: string, tagName = "BODY") => helper.keydown({ key, target: { tagName } });
    press("m");
    assertEquals(cmd, []);
    model.segments[4].hover = true;
    press("m", "TEXTAREA");
    assertEquals(cmd, []);
    press("m");
    assertEquals(model.segments[4].assignment, "M");
    press("v");
    assertEquals(model.segments[4].assignment, "V");
    press("v");
    assertEquals(model.segments[4].assignment, "U");
    assertEquals(cmd, ["mountain s4", "valley s4", "unassign s4"]);
    command.command("undo");
    assertEquals(model.segments[4].assignment, "V");
  });

  it("the armed axis is marked when nothing is hovered, a border never is", () => {
    const { model, helper } = setup();
    model.splitBy2d(model.points[0], model.points[2]);
    model.segments[4].select = true;
    helper.assign("V");
    assertEquals(model.segments[4].assignment, "V");
    model.segments[2].hover = true;
    helper.assign("M");
    assertEquals([model.segments[2].assignment, model.segments[4].assignment], ["B", "V"]);
  });

  it("2d view: drag outside the paper pans, two fingers zoom, neither creases", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const calls: (string | number)[][] = [];
    helper.view2d = {
      scale: 1, xOffset: 0, yOffset: 0,
      canvas2d: { getBoundingClientRect: () => ({ left: 0, top: 0 }) },
      pan: (x: number, y: number) => calls.push(["pan", x, y]),
      zoomAt: (r: number, x: number, y: number) => calls.push(["zoom", r, x, y]),
    };
    const at = (x: number, y: number, more = {}) => ({ clientX: x, clientY: y, button: 0, buttons: 1, ...more });
    model.points[0].select = true;
    helper.down2d(at(300, 0));
    helper.move2d(at(305, 0)); // still a click
    helper.move2d(at(330, 0));
    helper.up2d(at(330, 0));
    assertEquals(calls, [["pan", 30, 0]]);
    assertEquals(model.points[0].select, true);

    calls.length = 0;
    const touch = (id: number, x: number) => at(x, 0, { pointerId: id, pointerType: "touch" });
    if (!helper.pinchDown(touch(1, -50))) helper.down2d(touch(1, -50));
    assertEquals(helper.pinchDown(touch(2, 50)), true);
    assertEquals(helper.pinchMove(touch(2, 150)), true);
    assertEquals(calls, [["pan", 50, 0], ["zoom", 2, 50, 0]]);
    assertEquals([helper.pinchUp(touch(1, -50)), helper.pinchUp(touch(2, 150))], [true, true]);
    assertEquals(cmd, []);
  });

  it("a face folds on a crease lying under the armed one, on another layer", () => {
    const { model, helper } = setup();
    model.splitCross2d(model.points[0], model.points[1]);
    const half = model.segments.find((s) => s.p1.xf === 0 && s.p2.xf === 0)!;
    model.rotate(half, 180, model.points.filter((p) => p.xf > 0));
    model.splitAllFacesByPlane3d(Plane.by(new Vector3(-100, 200, 0), new Vector3(-200, 100, 0)));
    const [axis, twin] = model.segments.filter((s) =>
      Math.abs(s.p1.x - s.p1.y + 300) < 1 && Math.abs(s.p2.x - s.p2.y + 300) < 1
    );
    const flap = Model.incidentFaces(model, twin).find((f: Face) => f.points.length === 3)!;
    helper.down([], [], [flap], 0, 0);
    assertEquals(model.hinge(flap, axis), twin);
    assertEquals(helper.canFoldOn(axis), true);
    assertEquals(helper.foldFaces(axis), [flap]);
  });

  it("Shift + drag turns the 3d view without touching the paper", () => {
    const { model, helper } = setup();
    helper.eventCanvas3d = (e: { xCanvas: number; yCanvas: number }) => e;
    helper.search3d = () => ({ points: [], segments: [], faces: [model.faces[0]] });
    helper.down3d({ xCanvas: 0, yCanvas: 0, button: 0, shiftKey: true });
    assertEquals([helper.orbiting, helper.downFace], [true, undefined]);
    helper.down3d({ xCanvas: 0, yCanvas: 0, button: 0, shiftKey: false });
    assertEquals([helper.orbiting, helper.downFace], [false, model.faces[0]]);
  });

  it("rotationLabel(): pulling the grabbed point toward the axis folds it", () => {
    const { model, helper } = setup();
    const s0 = model.segments[0]; // canvas (-200,-200)-(200,-200), 200 away from (0,0)

    // Pulled halfway to the axis: quarter turn
    assertEquals(helper.rotationLabel(s0, 0, 0, 0, -100), -90);

    // Onto the axis: folded flat
    assertEquals(helper.rotationLabel(s0, 0, 0, 200, -200), -180);

    // Moving parallel to the axis, or away from it, never folds
    assertEquals(helper.rotationLabel(s0, 0, 0, 150, 0), 0);
    assertEquals(helper.rotationLabel(s0, 0, 0, 0, 100), 0);

    // A small pull, below the 10° dead zone, snaps to 0
    assertEquals(helper.rotationLabel(s0, 0, 0, 0, -2), 0);

    // Degenerate: a reference point sitting on the axis has no distance to it
    assertEquals(helper.rotationLabel(s0, 0, -200, 50, -150), 0);
  });

  it("rotationLabel on 2d uses xf/-yf even when xCanvas is stale", () => {
    const { model, helper } = setup();
    const f0 = model.faces[0];
    const s0 = model.segments[0]; // bottom edge yf=-200 → drawing y=200
    s0.select = true; // armed as fold axis (explicit prior click), borders f0
    // Poison 3d projection so a bug that still reads xCanvas would give a wrong angle
    model.points.forEach((p) => {
      p.xCanvas = 999;
      p.yCanvas = 999;
    });
    helper.currentCanvas = "2d";
    helper.down([], [], [f0], 0, 0);
    // Pull toward the hinge, in drawing space
    helper.move([], [], [f0], 0, 150);
    const label = helper.label as number;
    assertEquals(typeof label, "number");
    assertEquals(label !== 0 && label !== undefined, true);
  });

  it("mark S→S toggle and bisector", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const [s0, s1] = model.segments;

    helper.down([], [s0], [], 0, 0);
    helper.up([], [s0], []);
    assertEquals(s0.select, true);
    assertEquals(cmd[0], `// selectSegments s0(${Math.round(Segment.length2d(s0))},${Math.round(Segment.length3d(s0))}) B`);

    cmd.length = 0;
    helper.down([], [s0], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 40;
    helper.up([], [s1], []);
    assertEquals(cmd[0], "b3d s0 s1");
  });

  it("click on a stacked segment arms only the topmost one as axis", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const s0 = model.segments[0];
    const sExtra = new Segment(s0.p1, s0.p2);
    model.segments.push(sExtra);
    const stack = [s0, sExtra];

    helper.down([], stack, [], 0, 0);
    helper.up([], stack, []);
    // An axis is a single line: only the topmost of the stack gets armed
    assertEquals(s0.select, true);
    assertEquals(sExtra.select, false);
    assertEquals(cmd[0], `// selectSegments ${helper.id(s0)}(${Math.round(Segment.length2d(s0))},${Math.round(Segment.length3d(s0))}) B`);
  });

  it("click on a point logs its place on the pattern and in space", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const p0 = model.points[0];
    p0.y = -86.6025;
    p0.z = 100;
    helper.down([p0], [], [], 0, 0);
    helper.up([p0], [], []);
    assertEquals(cmd, ["// selectPoints p0(-200,-200)(-200,-86.6,100)"]);
  });

  it("click on stacked faces selects all of them, toggles off, and logs ids", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    // Two overlapping faces in one pile (depth order)
    model.splitBy2d(model.points[0], model.points[2]);
    const f0 = model.faces[0];
    const f1 = model.faces[1];
    const stack = [f0, f1];

    helper.down([], [], stack, 0, 0);
    helper.up([], [], stack);
    assertEquals(f0.select, true);
    assertEquals(f1.select, true);
    assertEquals(cmd[0], `// selectFaces ${helper.id(f0)}(${f0.offset}) ${helper.id(f1)}(${f1.offset})`);

    cmd.length = 0;
    helper.down([], [], stack, 0, 0);
    helper.up([], [], stack);
    assertEquals(f0.select, false);
    assertEquals(f1.select, false);
    assertEquals(cmd.length, 0);

    // Points/segments untouched by the face-stack toggle
    model.points[0].select = true;
    model.segments[0].select = true;
    helper.toggleStack(stack);
    assertEquals(f0.select, true);
    assertEquals(f1.select, true);
    helper.toggleStack(stack);
    assertEquals(f0.select, false);
    assertEquals(f1.select, false);
    assertEquals(model.points[0].select, true);
    assertEquals(model.segments[0].select, true);
  });

  it("mark F→F different faces selects Up front only", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    model.splitBy2d(model.points[0], model.points[2]);
    const f0 = model.faces[0];
    const f1 = model.faces[1];
    model.points[0].select = true;
    model.segments[0].select = true;

    helper.down([], [], [f0], 0, 0);
    helper.up([], [], [f1]);
    assertEquals(f1.select, true);
    assertEquals(f0.select, false);
    assertEquals(model.points[0].select, true);
    assertEquals(model.segments[0].select, true);
    assertEquals(cmd[0], `// selectFaces f1(${f1.offset})`);
  });

  it("empty click clears selection", () => {
    const { model, helper } = setup();
    model.points[0].select = true;
    model.segments[0].select = true;
    model.faces[0].select = true;

    helper.down([], [], [], 0, 0);
    helper.up([], [], []);
    assertEquals(model.points[0].select, false);
    assertEquals(model.segments[0].select, false);
    assertEquals(model.faces[0].select, false);
  });

  it("fold blocks crease gestures; allows P/S toggle", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    model.faces[0].select = true;
    const [p0, p1] = model.points;
    const [s0, s1] = model.segments;

    helper.down([p0], [], [], 0, 0);
    helper.currentX = 50;
    helper.currentY = 50;
    helper.up([p1], [], []);
    assertEquals(cmd.length, 0);

    helper.down([p0], [], [], 0, 0);
    helper.up([p0], [], []);
    assertEquals(p0.select, true);

    cmd.length = 0;
    helper.down([], [s0], [], 0, 0);
    helper.currentX = 40;
    helper.currentY = 40;
    helper.up([], [s1], []);
    assertEquals(cmd.length, 0);

    helper.down([], [s0], [], 0, 0);
    helper.up([], [s0], []);
    assertEquals(s0.select, true);
  });

  it("screenRatioToSegmentT is perspective-correct", () => {
    // Equal depth → screen ratio equals segment parameter
    assertEquals(Helper.screenRatioToSegmentT(0.5, 1, 1), 0.5);
    // Farther endpoint (larger w) → screen midpoint maps before geometric midpoint
    assertEquals(Helper.screenRatioToSegmentT(0.5, 1, 3), 0.25);
    assertEquals(Helper.screenRatioToSegmentT(0, 2, 5), 0);
    assertEquals(Helper.screenRatioToSegmentT(1, 2, 5), 1);
  });

  it("splitSegments uses clip w not model z for the ratio", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const s1 = model.segments[1]; // vertical at xCanvas=200
    // Fake a perspective projection: screen from y=-200..200, unequal clip w
    s1.p1.xCanvas = 200;
    s1.p1.yCanvas = -200;
    s1.p2.xCanvas = 200;
    s1.p2.yCanvas = 200;
    s1.p1.z = 0;
    s1.p2.z = 0;
    // clipW from a stub canvasView: w = 1 at p1, w = 3 at p2
    // Row3 of mat4 column-major: m[3],m[7],m[11],m[15] → w = m[15] + m[11]*z
    // Use identity-like with constant w via m[15], but we need different w per point.
    // Easier: set zEye so clipW uses -zEye
    s1.p1.zEye = -1;
    s1.p2.zEye = -3;

    // Drag crosses the segment at its screen midpoint (y=0)
    helper.firstX = 100;
    helper.firstY = 0;
    helper.currentX = 300;
    helper.currentY = 0;
    helper.splitSegments();

    // r=0.5, w1=1, w2=3 → t=0.25
    assertEquals(cmd.some((c) => c === "split s1 0.25"), true);
  });

  it("splitSegments in 3d ignores a segment occluded behind the dragged face", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const f0 = model.faces[0];
    const s1 = model.segments[1]; // right edge, xCanvas=200, y from -200..200
    // deno-lint-ignore no-explicit-any
    (f0.points as any[]).forEach((p) => { p.zEye = -10; }); // close to the camera

    // A second face, far behind, whose own edge happens to project onto the
    // same screen line as s1 — a real thing once paper is actually folded.
    // deno-lint-ignore no-explicit-any
    const back1: any = new Point(0, 0, 200, -200, 500);
    // deno-lint-ignore no-explicit-any
    const back2: any = new Point(0, 0, 200, 200, 500);
    // deno-lint-ignore no-explicit-any
    const back3: any = new Point(0, 0, 260, 0, 500);
    back1.xCanvas = 200; back1.yCanvas = -200; back1.zEye = 500;
    back2.xCanvas = 200; back2.yCanvas = 200; back2.zEye = 500;
    back3.xCanvas = 260; back3.yCanvas = 0; back3.zEye = 500;
    model.points.push(back1, back2, back3);
    const backSegment = new Segment(back1, back2);
    model.segments.push(backSegment);
    model.faces.push(new Face([back1, back2, back3]));

    helper.view3d = {
      // deno-lint-ignore no-explicit-any
      faceDepth: (face: any) => {
        let z = 0;
        for (const p of face.points) z += p.zEye ?? 0;
        return z / face.points.length;
      },
    };
    helper.currentCanvas = '3d';
    helper.downFace = f0;

    // Drag straight across both overlapping screen-space lines
    helper.firstX = 100;
    helper.firstY = 0;
    helper.currentX = 300;
    helper.currentY = 0;
    helper.splitSegments();

    const s1Index = model.segments.indexOf(s1);
    const backIndex = model.segments.indexOf(backSegment);
    assertEquals(cmd.some((c) => c.startsWith(`split s${s1Index} `)), true);
    assertEquals(cmd.some((c) => c.startsWith(`split s${backIndex} `)), false);
  });

  it("drag across a segment scores it, no prior selection needed", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const f0 = model.faces[0];

    helper.down([], [], [f0], -100, 0);
    helper.currentX = 250;
    helper.currentY = 0;
    // Dragging from inside the face straight out past its own border ("to
    // nothing") previews as filled, not hollow: it will score, not fold.
    assertEquals(helper.willFold(), false);
    helper.up([], [], []);
    assertEquals(cmd.some((c) => c.startsWith("split ")), true);
    assertEquals(f0.select, false);
  });

  it("drag on an unselected face arms it instead of folding (select-first step)", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const f0 = model.faces[0];
    assertEquals(f0.select, false);

    // Drag toward the top edge s0, staying inside the face (no crossing).
    // Folding is gated on selection, so this can't be a fold yet.
    helper.down([], [], [f0], 0, 0);
    helper.move([], [], [f0], 0, -150);
    assertEquals(helper.label, undefined);
    // Previews as filled: nothing will fold until the face is selected
    assertEquals(helper.willFold(), false);

    helper.up([], [], [f0]);
    assertEquals(cmd.some((c) => c.startsWith("t 1000 r")), false);
    assertEquals(f0.select, true);
    assertEquals(cmd[cmd.length - 1], "// selectFaces f0(0)");
  });

  it("with the axis armed, a drag on the face folds it directly (no face pre-select needed)", () => {
    const { model, command, helper } = setup();
    const s0 = model.segments[0];
    s0.select = true; // armed axis (explicit prior click), borders f0
    const f0 = model.faces[0];
    assertEquals(f0.select, false);

    helper.down([], [], [f0], 0, 0);
    helper.move([], [], [f0], 150, -150); // swing around the hinge
    const label = helper.label as number;
    assertEquals(label !== 0, true);
    assertEquals(helper.willFold(), true);

    const cmd = captureCmd(command);
    helper.up([], [], [f0]);
    assertEquals(cmd[0].startsWith(`t 1000 r s0 ${label}`), true);
    assertEquals(f0.select, false);
    // Axis stays armed: folding the other side along the same crease is a
    // second plain drag, no need to re-click it.
    assertEquals(s0.select, true);
  });

  it("fold-drag move sets the angle label without force-highlighting the axis via hover", () => {
    const { model, helper } = setup();
    const f0 = model.faces[0];
    const s0 = model.segments[0];
    s0.select = true; // armed axis — already shown via its .select styling

    helper.down([], [], [f0], 0, 0);
    helper.move([], [], [f0], 150, -150); // swing around the hinge
    assertEquals(typeof helper.label, "number");
    assertEquals(helper.label !== 0, true);
    assertEquals(s0.hover, false);
  });

  it("fold F→F: axis stays armed after folding, points and faces clear", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const f0 = model.faces[0];
    const s0 = model.segments[0];
    s0.select = true;
    model.points[2].select = true;

    // Swing far enough around the hinge for a non-zero angle
    helper.down([], [], [f0], 0, 0);
    helper.move([], [], [f0], 150, -150);
    const label = helper.label;
    assertEquals(typeof label, "number");
    assertEquals(label !== 0 && label !== undefined, true);

    cmd.length = 0;
    helper.up([], [], [f0]);
    assertEquals(cmd.length, 1);
    assertEquals(cmd[0].startsWith(`t 1000 r s0 ${label}`), true);
    assertEquals(cmd[0].includes("// f0"), true);
    assertEquals(f0.select, false);
    assertEquals(s0.select, true);
    assertEquals(model.points[2].select, false);
  });

  it("without an armed axis, a face drag never folds — even near a border", () => {
    const { model, command, helper } = setup();
    const f0 = model.faces[0];
    f0.select = true; // face selection alone is no longer enough

    helper.down([], [], [f0], 0, 0);
    helper.move([], [], [f0], 0, -150);
    assertEquals(helper.label, undefined);
    assertEquals(helper.willFold(), false);

    const cmd = captureCmd(command);
    helper.up([], [], [f0]);
    assertEquals(cmd.some((c) => c.startsWith("t 1000 r")), false);
  });

  it("with an axis armed, folding takes priority over scoring a crossed crease", () => {
    const { model, command, helper } = setup();
    const f0 = model.faces[0];
    const s1 = model.segments[1]; // right edge, borders f0
    s1.select = true;

    helper.down([], [], [f0], -100, 0);
    helper.move([], [], [f0], 250, 0);
    const label = helper.label as number;
    assertEquals(label !== 0, true);
    assertEquals(helper.willFold(), true);

    const cmd = captureCmd(command);
    helper.up([], [], []);
    assertEquals(cmd.some((c) => c.startsWith("split ")), false);
    assertEquals(cmd[0].startsWith(`t 1000 r s1 ${label}`), true);
  });

  it("an armed axis that doesn't border the dragged face doesn't fold it", () => {
    const { model, command, helper } = setup();
    const f0 = model.faces[0];
    const stray = new Segment(model.points[0], model.points[2]); // diagonal, not a border edge
    model.segments.push(stray);
    stray.select = true; // armed, but doesn't border f0

    helper.down([], [], [f0], 0, 0);
    helper.move([], [], [f0], 0, -150);
    assertEquals(helper.willFold(), false);

    const cmd = captureCmd(command);
    helper.up([], [], [f0]);
    assertEquals(cmd.some((c) => c.startsWith("t 1000 r")), false);
  });

  it("fold drag still folds even when the release lands on a point", () => {
    const { model, command, helper } = setup();
    const f0 = model.faces[0];
    const s0 = model.segments[0];
    const p2 = model.points[2];
    s0.select = true; // armed axis bordering f0

    helper.down([], [], [f0], 0, 0);
    helper.currentX = 150;
    helper.currentY = -150; // swung enough around the hinge
    assertEquals(helper.willFold(), true);

    const cmd = captureCmd(command);
    helper.up([p2], [], []); // release happens to land on a point
    assertEquals(cmd[0].startsWith("t 1000 r s0"), true);
  });

  it("segment selected in mark remains when entering fold", () => {
    const { model, helper } = setup();
    model.segments[0].select = true;
    helper.down([], [], [model.faces[0]], 0, 0);
    helper.up([], [], [model.faces[0]]);
    assertEquals(model.faces[0].select, true);
    assertEquals(model.segments[0].select, true);
  });

  it("clickThreshold is larger for touch", () => {
    const { helper } = setup();
    helper.pointerType = "mouse";
    assertEquals(helper.clickThreshold(), 12);
    helper.pointerType = "touch";
    assertEquals(helper.clickThreshold(), 24);
  });

  it("down2d/down3d record event.pointerType, defaulting to mouse", () => {
    const { helper } = setup();
    // deno-lint-ignore no-explicit-any
    const none = () => ({ points: [], segments: [], faces: [] } as any);
    helper.search2d = none;
    helper.search3d = none;
    // Inject already-resolved coordinates: no real DOM element behind view2d/view3d
    // deno-lint-ignore no-explicit-any
    helper.event2d = (e: any) => e;
    // deno-lint-ignore no-explicit-any
    helper.eventCanvas3d = (e: any) => e;
    // deno-lint-ignore no-explicit-any
    helper.down3d({ pointerType: "touch", xCanvas: 0, yCanvas: 0 } as any);
    assertEquals(helper.pointerType, "touch");
    assertEquals(helper.clickThreshold(), 24);
    // A stylus is as precise as a cursor
    // deno-lint-ignore no-explicit-any
    helper.down3d({ pointerType: "pen", xCanvas: 0, yCanvas: 0 } as any);
    assertEquals(helper.pointerType, "pen");
    assertEquals(helper.clickThreshold(), 12);
    // deno-lint-ignore no-explicit-any
    helper.down2d({ pointerType: "touch", xf: 0, yf: 0 } as any);
    assertEquals(helper.pointerType, "touch");
    // Synthetic events without pointerType stay on the mouse behavior
    // deno-lint-ignore no-explicit-any
    helper.down2d({ xf: 0, yf: 0 } as any);
    assertEquals(helper.pointerType, "mouse");
  });

  it("pick radii are widened for touch", () => {
    const { helper } = setup();
    helper.pointerType = "mouse";
    assertEquals(helper.pickFactor(), 1);
    helper.pointerType = "touch";
    assertEquals(helper.pickFactor(), 2);
  });

  it("search3d() points, segments, faces near x,y", () => {
    const model = new Model().init(200, 200);
    const command = new Command(model);
    const mockView3d = new MockView3d(model);
    const helper = new Helper(model, command, mockView3d);

    const result = helper.search3d(200, 200);
    assertEquals(result.points.length, 1);
    assertEquals(result.segments.length, 2);
    assertEquals(result.faces.length, 1);
  });

  it("pickFaces3d(contextFace) narrows to faces adjacent to it, via Model.sharedSegments", () => {
    const model = new Model().init(200, 200);
    const command = new Command(model);
    // deno-lint-ignore no-explicit-any
    const pt = (x: number, y: number): any => {
      const p = new Point(0, 0, 0, 0, 0);
      Object.assign(p, { xCanvas: x, yCanvas: y });
      return p;
    };

    // Two rectangles sharing edge a-b, both overlapping screen point (0,0) —
    // as happens once paper is actually folded into overlapping layers.
    const a = pt(-10, -10), b = pt(10, -10), c = pt(10, 10), h = pt(-10, 10);
    model.points.push(a, b, c, h);
    const faceA = new Face([a, b, c, h]); // y: -10..10
    const i = pt(10, 5), j = pt(-10, 5);
    model.points.push(i, j);
    const faceB = new Face([a, b, i, j]); // shares edge a-b; y: -10..5
    model.segments.push(new Segment(a, b));
    model.faces.push(faceA, faceB);

    // An unrelated rectangle, same footprint but distinct points/no shared segment
    const e = pt(-10, -10), f = pt(10, -10), g = pt(10, 10), k = pt(-10, 10);
    model.points.push(e, f, g, k);
    const unrelated = new Face([e, f, g, k]);
    model.faces.push(unrelated);

    const indexMap = new Map();
    model.points.forEach((p, i2) => indexMap.set(p, i2));
    const view3d = { indexMap, faceDepth: () => 0 };
    const helper = new Helper(model, command, view3d);

    // deno-lint-ignore no-explicit-any
    const picked = helper.pickFaces3d(0, 0, faceA as any);
    assertEquals(picked.includes(faceB), true);
    assertEquals(picked.includes(faceA), false);
    assertEquals(picked.includes(unrelated), false);
  });

  it("pickFaces3d() breaks an exact depth tie in favor of the already-selected face", () => {
    const model = new Model().init(200, 200);
    const command = new Command(model);
    // deno-lint-ignore no-explicit-any
    const pt = (x: number, y: number): any => {
      const p = new Point(0, 0, 0, 0, 0);
      Object.assign(p, { xCanvas: x, yCanvas: y });
      return p;
    };

    // Two faces folded exactly flat onto each other: same footprint, same depth —
    // faceDepth alone can't order them, so a plain stable sort always keeps
    // whichever was pushed first, regardless of which one the user picked.
    const a = pt(-10, -10), b = pt(10, -10), c = pt(10, 10), h = pt(-10, 10);
    model.points.push(a, b, c, h);
    const first = new Face([a, b, c, h]);
    const second = new Face([a, b, c, h]);
    model.faces.push(first, second);

    const indexMap = new Map();
    model.points.forEach((p, i) => indexMap.set(p, i));
    const view3d = { indexMap, faceDepth: () => 0 };
    const helper = new Helper(model, command, view3d);

    assertEquals(helper.pickFaces3d(0, 0)[0], first);

    second.select = true;
    assertEquals(helper.pickFaces3d(0, 0)[0], second);
  });

  // deno-lint-ignore no-explicit-any
  function mockOverlayCanvas(
    onStroke: (ctx: any) => void,
    onText: (text: unknown, x: number, y: number) => void = () => {},
  ) {
    return {
      getContext: () => ({
        lineWidth: 0,
        lineCap: "",
        lineJoin: "",
        strokeStyle: "",
        fillStyle: "",
        font: "",
        beginPath() {},
        closePath() {},
        moveTo() {},
        lineTo() {},
        quadraticCurveTo(cx: number, cy: number) { this.control = [cx, cy]; },
        control: [0, 0],
        save() {},
        restore() {},
        stroke() { onStroke(this); },
        fill() {},
        arc() {},
        fillText(text: unknown, x: number, y: number) { onText(text, x, y); },
      }),
    };
  }

  it("draw() uses a green straight arrow when creasing (downPoint)", () => {
    const { model, command } = setup();
    let strokeStyle = "";
    let control: number[] = [];
    const overlay = mockOverlayCanvas((ctx) => { strokeStyle = ctx.strokeStyle; control = ctx.control; });
    const helper = new Helper(model, command, null);
    helper.view3d = { overlay };
    helper.downPoint = model.points[0];
    helper.firstX = 0;
    helper.firstY = 0;
    helper.currentX = 10;
    helper.currentY = 10;
    helper.draw();
    assertEquals(strokeStyle, "green");
    assertEquals(control, [5, 5]);
  });

  it("draw() puts the angle label past the tip, off the arrow", () => {
    const { model, command } = setup();
    const texts: [unknown, number, number][] = [];
    const overlay = mockOverlayCanvas(() => {}, (...args) => { texts.push(args); });
    const helper = new Helper(model, command, null);
    helper.view3d = { overlay };
    helper.downFace = model.faces[0];
    helper.label = -90;
    helper.firstX = helper.firstY = helper.currentX = 0;
    helper.currentY = -150;
    helper.draw();
    const [text, x, y] = texts[0];
    assertEquals(text, -90);
    // Farther than the radius of the disc from the tip, on the side the arrow points to
    assertEquals(Math.hypot(x, y + 150) > 20, true);
    assertEquals(y < -170, true);
  });

  it("draw() uses an amber hollow arrow when folding (downFace)", () => {
    const { model, command } = setup();
    let strokeStyle = "";
    let fillStyle = "";
    const overlay = mockOverlayCanvas((ctx) => { strokeStyle = ctx.strokeStyle; fillStyle = ctx.fillStyle; });
    const helper = new Helper(model, command, null);
    helper.view3d = { overlay };
    helper.downFace = model.faces[0];
    model.segments[0].select = true; // armed axis, borders the face
    helper.firstX = 0;
    helper.firstY = 0;
    helper.currentX = 0;
    helper.currentY = -150; // pulled toward the hinge
    helper.draw();
    assertEquals(strokeStyle, Helper.FOLD_AMBER);
    assertEquals(fillStyle, "#fff");
  });

  it("with the axis armed, a drag on a point folds it with a hollow arrow", () => {
    const { model, command } = setup();
    let strokeStyle = "";
    const overlay = mockOverlayCanvas((ctx) => { strokeStyle = ctx.strokeStyle; });
    const helper = new Helper(model, command, null);
    helper.view3d = { overlay };
    const s0 = model.segments[0]; // (-200,-200)-(200,-200) on canvas
    s0.select = true;
    const p2 = model.points[2];
    const {xCanvas, yCanvas} = p2;
    helper.down([p2], [], [], xCanvas, yCanvas);
    helper.currentX = xCanvas;
    helper.currentY = -200; // pulled onto the hinge
    assertEquals(helper.willFold(), true);
    helper.draw();
    assertEquals(strokeStyle, Helper.FOLD_AMBER);

    const cmd = captureCmd(command);
    helper.up([], [], []);
    assertEquals(cmd.length, 1);
    assertEquals(cmd[0].startsWith("t 1000 r s0 "), true);
    assertEquals(cmd[0].includes(" p2"), true);
    assertEquals(s0.select, true);
  });

  it("a drag on an end of the armed axis doesn't fold", () => {
    const { model, helper } = setup();
    const s0 = model.segments[0];
    s0.select = true;
    helper.down([s0.p1], [], [], s0.p1.xCanvas, s0.p1.yCanvas);
    helper.currentX = 0;
    helper.currentY = 0;
    assertEquals(helper.willFold(), false);
  });

  it("down on selected point in 3d sets moving; 2d does not", () => {
    const { model, helper } = setup();
    const p0 = model.points[0];
    helper.currentCanvas = "3d";
    helper.down([p0], [], [], 10, 20);
    assertEquals(helper.moving, false);

    p0.select = true;
    helper.down([p0], [], [], 10, 20);
    assertEquals(helper.moving, true);

    helper.currentCanvas = "2d";
    helper.down([p0], [], [], 10, 20);
    assertEquals(helper.moving, false);
  });

  it("moving selected point sends animated m then adjust other selected", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const [p0, p1] = model.points;
    p0.select = true;
    p1.select = true;

    helper.currentCanvas = "3d";
    helper.moving = true;
    helper.downPoint = p0;
    helper.downPoints = [p0];
    helper.firstX = 0;
    helper.firstY = 0;
    helper.currentX = 40;
    helper.currentY = -20;
    helper.fromPoint();
    assertEquals(cmd[0], "t 1000 m 40 20 0 p0 adjust p1");

    // Only the hovered point is listed in m; move wins over crease toward another point
    cmd.length = 0;
    p0.select = true;
    p1.select = true;
    helper.moving = true;
    helper.downPoint = p0;
    helper.upPoint = p1;
    helper.firstX = 0;
    helper.firstY = 0;
    helper.currentX = 40;
    helper.currentY = 0;
    helper.fromPoint();
    assertEquals(cmd[0], "t 1000 m 40 0 0 p0 adjust p1");
  });

  it("moving with only the hovered point selected has no adjust", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const p0 = model.points[0];
    p0.select = true;
    helper.moving = true;
    helper.downPoint = p0;
    helper.firstX = 0;
    helper.firstY = 0;
    helper.currentX = 40;
    helper.currentY = 0;
    helper.fromPoint();
    assertEquals(cmd[0], "t 1000 m 40 0 0 p0");
  });

  it("moving click without drag falls through to a normal single-click toggle", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const p0 = model.points[0];
    p0.select = true;
    helper.currentCanvas = "3d";

    helper.down([p0], [], [], 0, 0);
    assertEquals(helper.moving, true);
    helper.up([p0], [], []);
    assertEquals(p0.select, false);
    assertEquals(cmd.length, 0);
  });

  it("double-click on an already-selected point in 3d sends adjust", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const p0 = model.points[0];
    helper.currentCanvas = "3d";

    // First click selects the point (moving is false: not selected yet).
    helper.down([p0], [], [], 0, 0);
    assertEquals(helper.moving, false);
    helper.up([p0], [], []);
    assertEquals(p0.select, true);

    // Second click within the double-click window: down() now sets moving
    // true (point already selected), but a plain click must still reach the
    // double-click/adjust logic instead of being swallowed by moveSelectedPoint().
    cmd.length = 0;
    helper.down([p0], [], [], 0, 0);
    assertEquals(helper.moving, true);
    helper.up([p0], [], []);
    assertEquals(cmd[0], "adjust p0");
  });

  it("canvasDragToWorld3d unprojects at constant depth", async () => {
    const { model, command } = setup();
    const { mat4 } = await import("../js/View3d.js");
    const helper = new Helper(model, command, { canvasView: mat4.create() });
    const p = model.points[0];
    p.x = 10;
    p.y = 20;
    p.z = 30;
    const delta = helper.canvasDragToWorld3d(10, 20, 15, 25, p);
    assertEquals(Math.round(delta.dx), 5);
    assertEquals(Math.round(delta.dy), 5);
    assertEquals(Math.round(delta.dz), 0);
  });

  it("draw() uses orange while moving a selected point", () => {
    const { model, command } = setup();
    let strokeStyle = "";
    const overlay = mockOverlayCanvas((ctx) => { strokeStyle = ctx.strokeStyle; });
    const helper = new Helper(model, command, null);
    helper.view3d = { overlay };
    helper.currentCanvas = "3d";
    helper.downPoint = model.points[0];
    helper.moving = true;
    helper.firstX = 0;
    helper.firstY = 0;
    helper.currentX = 10;
    helper.currentY = 10;
    helper.draw();
    assertEquals(strokeStyle, "orange");
  });

  it("right or middle button in 3d never starts a gesture on the paper", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const view3d = new MockView3d(model);
    // deno-lint-ignore no-explicit-any
    helper.view3d = view3d as any;
    // deno-lint-ignore no-explicit-any
    helper.eventCanvas3d = (e: any) => e;
    const [p0, p1] = model.points;
    // deno-lint-ignore no-explicit-any
    helper.search3d = () => ({ points: [], segments: [], faces: [model.faces[0]] } as any);
    // deno-lint-ignore no-explicit-any
    helper.down3d({ button: 2, shiftKey: false, xCanvas: 0, yCanvas: 0 } as any);
    assertEquals(helper.downFace, undefined);
    helper.currentX = 300;
    // deno-lint-ignore no-explicit-any
    helper.search3d = () => ({ points: [p1], segments: [], faces: [] } as any);
    // deno-lint-ignore no-explicit-any
    helper.up3d({ button: 2, xCanvas: 300, yCanvas: 0 } as any);
    assertEquals(cmd.length, 0);
    assertEquals(p0.select, false);
  });

  it("a click on a point then on the empty 3d view does not reset the view", () => {
    const { model, helper } = setup();
    const view3d = new MockView3d(model);
    // deno-lint-ignore no-explicit-any
    helper.view3d = view3d as any;
    // deno-lint-ignore no-explicit-any
    helper.eventCanvas3d = (e: any) => e;
    // deno-lint-ignore no-explicit-any
    (view3d as any).angleX = 30;
    const p0 = model.points[0];
    helper.currentCanvas = "3d";
    // deno-lint-ignore no-explicit-any
    helper.search3d = () => ({ points: [p0], segments: [], faces: [] } as any);
    // deno-lint-ignore no-explicit-any
    helper.down3d({ button: 0, shiftKey: false, xCanvas: 0, yCanvas: 0 } as any);
    // deno-lint-ignore no-explicit-any
    helper.up3d({ button: 0, xCanvas: 0, yCanvas: 0 } as any);
    // deno-lint-ignore no-explicit-any
    helper.search3d = () => ({ points: [], segments: [], faces: [] } as any);
    // deno-lint-ignore no-explicit-any
    helper.down3d({ button: 0, shiftKey: false, xCanvas: 0, yCanvas: 0 } as any);
    // deno-lint-ignore no-explicit-any
    helper.up3d({ button: 0, xCanvas: 0, yCanvas: 0 } as any);
    // deno-lint-ignore no-explicit-any
    assertEquals((view3d as any).angleX, 30);
  });

  it("two clicks on the empty 3d view reset it, a turn of the view does not count as one", () => {
    const { model, command, helper } = setup();
    const cmd = captureCmd(command);
    const view3d = new MockView3d(model);
    // deno-lint-ignore no-explicit-any
    helper.view3d = view3d as any;
    // deno-lint-ignore no-explicit-any
    helper.eventCanvas3d = (e: any) => e;
    // deno-lint-ignore no-explicit-any
    helper.search3d = () => ({ points: [], segments: [], faces: [] } as any);
    // deno-lint-ignore no-explicit-any
    (view3d as any).angleX = 30;
    // deno-lint-ignore no-explicit-any
    const click = () => { helper.down3d({ button: 0, shiftKey: false, xCanvas: 0, yCanvas: 0 } as any); helper.up3d({ button: 0, xCanvas: 0, yCanvas: 0 } as any); };
    // A turn of the view, far from a click
    // deno-lint-ignore no-explicit-any
    helper.down3d({ button: 0, shiftKey: false, xCanvas: 0, yCanvas: 0 } as any);
    // deno-lint-ignore no-explicit-any
    helper.currentX = 200;
    // deno-lint-ignore no-explicit-any
    helper.up3d({ button: 0, xCanvas: 200, yCanvas: 0 } as any);
    click();
    assertEquals(cmd.includes("fit"), false);
    click();
    assertEquals(cmd.includes("fit"), true);
    // deno-lint-ignore no-explicit-any
    assertEquals((view3d as any).angleX, 0);
  });

  it("orbiting is locked at pointerdown in 3d", () => {
    const { model, helper } = setup();
    const view3d = new MockView3d(model);
    // deno-lint-ignore no-explicit-any
    (view3d as any).angleX = 0;
    // deno-lint-ignore no-explicit-any
    (view3d as any).angleY = 0;
    // deno-lint-ignore no-explicit-any
    (view3d as any).initModelView = () => {};
    // deno-lint-ignore no-explicit-any
    (view3d as any).initPerspective = () => {};
    // deno-lint-ignore no-explicit-any
    helper.view3d = view3d as any;

    // Test orbit detection logic in down3d
    // deno-lint-ignore no-explicit-any
    helper.search3d = () => ({ points: [model.points[0]], segments: [], faces: [] } as any);
    // Inject already-resolved coordinates: no real DOM element behind view3d.overlay
    // deno-lint-ignore no-explicit-any
    helper.eventCanvas3d = (e: any) => e;
    const shiftEvent = { button: 0, shiftKey: true, xCanvas: 0, yCanvas: 0, target: { height: 600 } };
    // deno-lint-ignore no-explicit-any
    helper.down3d(shiftEvent as any);
    assertEquals(helper.orbiting, true);

    const midClickEvent = { button: 1, shiftKey: false, xCanvas: 0, yCanvas: 0, target: { height: 600 } };
    // deno-lint-ignore no-explicit-any
    helper.down3d(midClickEvent as any);
    assertEquals(helper.orbiting, true);

    // Orbit is locked: move3d should rotate even if search3d finds a point
    helper.orbiting = true;
    helper.firstX = helper.currentX = 0;
    helper.firstY = helper.currentY = 0;
    const moveEvent = { buttons: 1, xCanvas: 10, yCanvas: 10, target: { height: 600 } };
    // deno-lint-ignore no-explicit-any
    helper.move3d(moveEvent as any);
    // dx = 10, dy = 10 -> angles should be > 0
    // deno-lint-ignore no-explicit-any
    assertEquals((view3d as any).angleX > 0, true);
    // deno-lint-ignore no-explicit-any
    assertEquals((view3d as any).angleY > 0, true);
  });
});
