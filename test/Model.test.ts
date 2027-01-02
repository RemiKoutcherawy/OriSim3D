import {Model} from '../js/Model.js';
import {Command} from '../js/Command.js';
import {Plane} from '../js/Plane.js';
import {Point} from '../js/Point.js';
import {Segment} from '../js/Segment.js';
import {Face} from '../js/Face.js';
import {Vector3} from '../js/Vector3.js';
import { describe, it } from "node:test";
import { assert, assertEquals } from "@std/assert";

describe("Model", () => {
    it("init", () => {
        const model = new Model().init(200, 200);
        assertEquals(model.points.length, 4, '4 points');
        assertEquals(model.segments.length, 4, '4 segments');
        assertEquals(model.faces.length, 1, '1 face');
    });
    it("serialize / deserialize", () => {
        const model = new Model().init(200, 200);
        model.points[0].hover = true;
        model.points[0].select = true;
        model.points[0].xCanvas = 12;
        model.points[0].yCanvas = 34;
        // Serialize
        const serialized = model.serialize();
        assertEquals(serialized.includes('"hover"'), false, "UI hover excluded from undo snapshots");
        assertEquals(serialized.includes('"xCanvas"'), false, "UI xCanvas excluded from undo snapshots");
        assertEquals(JSON.parse(serialized).points.length, 4, "serialized has 4 points");

        // Model change should not affect serialized
        model.addPoint(0, 0, 0, 0, 0);
        model.addSegment(model.points[0], model.points[1]);
        model.addFace([model.points[2], model.points[3]]);

        // Deserialize
        Object.assign(model, Model.deserialize(serialized));
        assertEquals(model.points.length, 4, "deserialized should have 4 points");
        assertEquals(model.segments.length, 4, "deserialized should have 4 segments");
        assertEquals(model.faces.length, 1, "deserialized   should have 1 face");
        assertEquals(model.faces[0].points.length, 4, "deserialized face 0 should have 4 points");
        assertEquals(model.faces[0].offset, 0, "deserialized face 0 should have offset 0");
        assertEquals(model.faces[0].points[0].xf, -200, "deserialized face 0 should have point 0 at xf 0");

        // Deserialize from JSON with reverse key order (segments/faces before points)
        const raw = JSON.parse(serialized);
        const reordered = JSON.stringify({
            faces: raw.faces,
            segments: raw.segments,
            points: raw.points,
            scale: raw.scale,
        });
        const deserializedReordered = Model.deserialize(reordered);
        assertEquals(deserializedReordered.points.length, 4);
        assertEquals(deserializedReordered.segments.length, 4);
        assertEquals(deserializedReordered.faces.length, 1);
        assertEquals(deserializedReordered.segments[0].p1 instanceof Point, true);
        assertEquals(deserializedReordered.faces[0].points[0] instanceof Point, true);
    });
    it("serialize / deserialize round-trips segment crease assignment", () => {
        const model = new Model().init(200, 200);
        assertEquals(model.segments[0].assignment, 'B', 'the borders are marked');
        model.segments[0].assignment = 'M';
        model.segments[1].assignment = 'V';
        const serialized = model.serialize();
        assertEquals(serialized.includes('"assignment":"M"'), true, 'assignment kept in undo snapshots');
        const restored = Model.deserialize(serialized);
        assertEquals(restored.segments[0].assignment, 'M');
        assertEquals(restored.segments[1].assignment, 'V');
        assertEquals(restored.segments[2].assignment, 'B');
    });
    it("snapshotPositions / restorePositions", () => {
        const model = new Model().init(200, 200);
        const snapshot = model.snapshotPositions();
        assertEquals(snapshot instanceof Float64Array, true);
        assertEquals(snapshot.length, 12, "4 points * 3 coordinates = 12 floats");

        // Mutate positions
        model.points[0].x = 999;
        model.points[0].y = 888;
        model.points[0].z = 777;

        // Restore positions
        model.restorePositions(snapshot);
        assertEquals(model.points[0].x, -200);
        assertEquals(model.points[0].y, -200);
        assertEquals(model.points[0].z, 0);
    });
    describe("Model hover", () => {
        it("hover2d3d", () => {
            const model = new Model().init(200, 200);
            // Hover on point, segment and face
            model.hover2d3d([model.points[0]], [], []);
            assertEquals(model.points[0].hover, true, 'First point hovered');
            assertEquals(model.segments.some(s => s.hover !== false), false, 'No segment hovered');
            assertEquals(model.faces.some(f => f.hover !== false), false, 'No face hovered');
            model.hover2d3d([], [model.segments[0]], []);
            assertEquals(model.points.some(p => p.hover !== false), false, 'No point hovered');
            assertEquals(model.segments[0].hover, true, 'First segment hovered');
            assertEquals(model.faces.some(f => f.hover !== false), false, 'No face hovered');
            model.hover2d3d([], [], [model.faces[0]]);
            assertEquals(model.points.some(p => p.hover !== false), false, 'No point hovered');
            assertEquals(model.segments.some(s => s.hover !== false), false, 'No segment hovered');
            assertEquals(model.faces[0].hover, true, 'First face hovered');
        });
    });
    it("indexOf", () => {
        const model = new Model().init(200, 200);
        assertEquals(model.indexOf(model.points[0]), 0, 'First point');
        assertEquals(model.indexOf(model.segments[0]), 0, 'First segment');
        assertEquals(model.indexOf(model.faces[0]), 0, 'First face');
    });
    it("addPoint", () => {
        const model = new Model().init(200, 200);
        const p = model.points[0];
        // Should not create a new point but return an existing point.
        const p1 = model.addPoint(p.xf, p.yf, p.x, p.y, p.z);
        assertEquals(model.points.length, 4, 'Model should have 4 points');
        assertEquals(p, p1, 'Point should be the same');
        // Should add and return a new point
        const p2 = model.addPoint(0, 0, 0, 0, 0);
        assertEquals(model.points.length, 5, 'Model should have 5 points');
        assertEquals(model.points[4], p2, 'Model should have the new point');
    });
    it("addSegment", () => {
        const model = new Model().init(200, 200);
        const s0 = model.segments[0];
        // Should not create a new segment but return an existing segment.
        let s = model.addSegment(s0.p1, s0.p2);
        assertEquals(model.segments.length, 4, 'Model should have 4 segments');
        assertEquals(model.segments[0], s, 'Model first segment should be added segment');
        // Should add a new segment with 2 points
        s = model.addSegment(model.points[0], model.points[2]);
        assertEquals(model.segments.length, 5, 'Model should have 5 segments');
        assertEquals(model.segments[4], s, 'Model should have the new segment');
    });
    it("addFace", () => {
        const model = new Model().init(200, 200);
        const f0 = model.faces[0];
        // Should not create a new face but return an existing face.
        const face = model.addFace(f0.points);
        assertEquals(model.faces.length, 1, 'Model should have 1 face');
        assertEquals(model.faces[0], face, 'Model first face should be added face');
        // Same vertices in a new array should reuse the existing face
        assertEquals(model.addFace([...f0.points]), f0, 'Copied points should match existing face');
        assertEquals(model.faces.length, 1, 'Model should still have 1 face');
        // Should add a new face with 3 first points
        model.addFace([f0.points[0], f0.points[1], f0.points[2]]);
        assertEquals(model.faces.length, 2, 'Model should have 2 faces');
        assertEquals(model.segments.length, 5, 'Model should have 5 segments');
    });
    it("searchSegment3d", () => {
        const model = new Model().init(200, 200);
        const s0 = model.segments[0];
        // Should find the first segment.
        let segment = model.getSegment(s0.p1, s0.p2);
        assertEquals(model.segments[0], segment, 'Model first segment should be found');
        // Should find the first segment.
        segment = model.getSegment(model.points[0], model.points[3]);
        assertEquals(model.segments[3], segment, 'Model third segment should be found');
        // Should not find any segment
        segment = model.getSegment(model.points[0], model.points[2]);
        assertEquals(segment, undefined, 'Model should not have segment 0 2');
    });
    it("searchFacesWithAB", () => {
        const model = new Model().init(200, 200);
        // Should find first face.
        const faces = model.searchFacesWithAB(model.points[1], model.points[0]);
        assertEquals(faces.length, 1, 'Model first face should be found');
        assertEquals(faces[0], model.faces[0], 'Model first face should be found');
    });
    it("sharedSegments", () => {
        const model = new Model().init(200, 200);
        model.splitBy2d(model.points[0], model.points[2]);
        const [f0, f1] = model.faces;

        const shared = model.sharedSegments(f0, f1);
        assertEquals(shared.length, 1, 'adjacent faces share exactly one edge');
        assertEquals(shared[0], model.getSegment(model.points[0], model.points[2]));

        // A face with no border segment in common with f0
        const p4 = new Point(0, 0, 500, 500, 0);
        const p5 = new Point(0, 0, 600, 500, 0);
        const p6 = new Point(0, 0, 550, 600, 0);
        model.points.push(p4, p5, p6);
        const unrelated = new Face([p4, p5, p6]);
        model.faces.push(unrelated);
        assertEquals(model.sharedSegments(f0, unrelated).length, 0);
    });
    describe("split", () => {
        it("splitFaceBySegment2d ending inside the face leaves the model unchanged", () => {
            const model = new Model().init(200, 200);
            // Enters through the left edge [3,0] but stops inside the face
            model.splitAllFacesBySegment2d(new Point(-235, 176), new Point(-59, 165));
            assertEquals(model.faces.length, 1, 'face should not be split');
            assertEquals(model.points.length, 4, 'no intersection point added');
            assertEquals(model.segments.length, 4, 'left edge should not be cut');
            assertEquals(model.getSegment(model.points[3], model.points[0]) !== undefined, true, 'segment [3,0] kept');
        });
        it("splitFaceByPlane3d", () => {
            const model = new Model().init(200, 200);
            let plane = Plane.by(model.points[1], model.points[3]);
            model.splitAllFacesByPlane3d(plane);
            assertEquals(model.faces.length, 2, 'model should have 2 faces');
            assertEquals(model.segments.length, 5, 'model should have 5 segments');

            const pt = model.points[2];
            const s = model.getSegment(model.points[1], model.points[3]);
            model.rotate(s, 180.0, [pt]);

            plane = Plane.across(model.points[1], model.points[3]);
            model.splitAllFacesByPlane3d(plane);
            assertEquals(model.faces.length, 4, 'model should have 4 faces');
        });
        it("splitFaceByPlane3d vertical face", () => {
            const model = new Model().init(200, 200);
            // Fold the top edge 90° around the bottom segment → vertical rectangle
            model.rotate(model.segments[0], 90, [model.points[2], model.points[3]]);
            model.splitAllFacesByPlane3d(Plane.across(model.points[0], model.points[1]));
            assertEquals(model.faces.length, 2, 'Vertical face should still split');
        });
        it("splitFaceByPlane3d on side", () => {
            const model = new Model().init(200, 200);
            // Plane by [0] [1] bottom segment
            const plane = Plane.by(model.points[0], model.points[1]);
            const face = model.faces[0];
            model.splitFaceByPlane3d(face, plane);
            assertEquals(model.faces.length, 1, 'Split on side should not add any face');
        });
        function assertDiagonalSplit(model: Model) {
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            assertEquals(model.segments.length, 5, 'Model should have 5 segments');
            assertEquals(model.faces[0].points.length, 3, 'Face 0 should have 3 points');
            assertEquals(model.faces[1].points.length, 3, 'Face 1 should have 3 points');
        }

        it("splitFaceByPlane3d on diagonal", () => {
            const model = new Model().init(200, 200);
            // Plane by [0] [2] split on diagonal
            const plane = Plane.by(model.points[0], model.points[2]);
            const face = model.faces[0];
            model.splitFaceByPlane3d(face, plane);
            assertDiagonalSplit(model);
        });
        it("splitFaceByPlane3d diagonal on triangle", () => {
            const model = new Model().init(200, 200);
            // Plane across [0] [2] split diagonal on triangle
            const plane = Plane.across(model.points[0], model.points[2]);
            const face = model.faces[0];
            model.splitFaceByPlane3d(face, plane);
            assertDiagonalSplit(model);
        });
        it("splitAllFacesByPlane3d two diagonals", () => {
            const model = new Model().init(200, 200);
            // Diagonal Split 0,2
            let plane = Plane.by(model.points[0], model.points[2]);
            model.splitAllFacesByPlane3d(plane);
            assertDiagonalSplit(model);
            // Diagonal Split 1,3
            plane = Plane.by(model.points[1], model.points[3]);
            model.splitAllFacesByPlane3d(plane);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 5, 'Model should have 5 points');
            assertEquals(model.segments.length, 8, 'Model should have 8 segments');
        });
        it("splitAllFacesByPlane two other diagonals", () => {
            const model = new Model().init(200, 200);
            // Diagonal Split 3,1
            let plane = Plane.by(model.points[3], model.points[1]);
            model.splitAllFacesByPlane3d(plane);
            // Diagonal Split 0,2
            plane = Plane.by(model.points[0], model.points[2]);
            model.splitAllFacesByPlane3d(plane);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 5, 'Model should have 5 points');
            assertEquals(model.segments.length, 8, 'Model should have 8 segments');
        });
        it("splitCross3d", () => {
            const model = new Model().init(200, 200);
            // Plane crossing X=0 => 2 faces, and 2 intersections
            model.splitCross3d(model.points[0], model.points[1]);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 6, 'Model should have 6 points');
            assertEquals(model.segments.length, 7, 'Model should have 7 segments');
            // Plane crossing Y=0 => 4 faces, and 3 intersections
            model.splitCross3d(model.points[1], model.points[2]);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 9, 'Model should have 9 points');
            assertEquals(model.segments.length, 12, 'Model should have 12 segments');
        });
        it("splitCross3d on diagonal", () => {
            const model = new Model().init(200, 200);
            // Plane on YZ crossing X=0 => 2 faces, plus 2 intersections
            model.splitCross3d(model.points[0], model.points[1]);
            model.splitCross3d(model.points[0], model.points[3]);
            model.splitCross3d(model.points[0], model.points[2]);
            model.splitCross3d(model.points[1], model.points[3]);
            model.splitCross3d(model.points[0], model.points[8]);
            assertEquals(model.faces.length, 12, 'Model should have 12 faces');
            assertEquals(model.points.length, 14, 'Model should have 14 points');
            assertEquals(model.segments.length, 25, 'Model should have 25 segments');
        });
        it("splitCross2d", () => {
            const model = new Model().init(200, 200);
            function assertSplitCrossState() {
                assertEquals(model.faces.length, 2, 'Model should have 2 faces');
                assertEquals(model.points.length, 6, 'Model should have 6 points');
                assertEquals(model.segments.length, 7, 'Model should have 7 segments');
                assertEquals(model.points[4].y, -200, 'Point 4 should be at y=-200');
                assertEquals(model.points[5].y, 200, 'Point 4 should be at y=200');
            }
            // Plane on YZ crossing X=0 => 2 faces, plus 2 intersections
            // d -200 -200 200 -200 200 200 -200 200; c2d 0 1;
            model.splitCross2d(model.points[0], model.points[1]);
            assertSplitCrossState();

            // The same should not modify anything
            model.splitCross2d(model.points[0], model.points[1]);
            assertSplitCrossState();

            model.splitCross2d(model.points[0], model.points[3]);
            model.splitCross2d(model.points[0], model.points[2]);
            model.splitCross2d(model.points[1], model.points[3]);
            assertEquals(model.faces.length, 8, 'Model should have 8 faces');
        });
        it("splitBy3d", () => {
            const model = new Model().init(200, 200);
            // On edge
            model.splitBy3d(model.points[0], model.points[1]);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            // On diagonal
            model.splitBy3d(model.points[0], model.points[2]);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            // On the other diagonal
            model.splitBy3d(model.points[1], model.points[3]);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 5, 'Model should have 5 points');
        });
        it("splitBy2d", () => {
            const model = new Model().init(200, 200);
            // On edge by_2d 0 1 by_2d 0 2 by_2d 1 3
            model.splitBy2d(model.points[1], model.points[2]);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            // On diagonal
            model.splitBy2d(model.points[0], model.points[2]);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.faces[0].points.length, 3, 'Face should have 3 points');
            assertEquals(model.faces[1].points.length, 3, 'Face should have 3 points');
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            // On the other diagonal
            model.splitBy2d(model.points[1], model.points[3]);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 5, 'Model should have 5 points');
        });
        it("splitBy2d", () => {
            const model = new Model().init(200, 200);
            model.splitBy2d(model.points[1], model.points[2]);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            model.splitBy2d(model.points[1], model.points[2]);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            model.splitBy2d(model.points[2], model.points[1]);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
        });
        it("splitPerpendicular2d", () => {
            const model = new Model().init(200, 200);
            // On edge
            model.splitPerpendicular2d(model.segments[0], model.points[2]);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            // Add center
            const p = model.addPoint(0, 200, 0, 0, 0);
            // Split perpendicular to edge by the top point
            model.splitPerpendicular2d(model.segments[0], p);
            assertEquals(model.faces.length, 2,);
            assertEquals(model.points.length, 6);
            // // Foot outside the segment: infinite-line projection must not throw
            // const outside = model.addPoint(-400, 100, -400, 100, 0);
            // model.splitPerpendicular2d(model.segments[0], outside);
            // assertEquals(model.faces.length >= 2, true);
        });
        it("splitPerpendicular3d", () => {
            const model = new Model().init(200, 200);
            // On edge
            model.splitPerpendicular3d(model.segments[0], model.points[2]);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            // Add center
            const p = model.addPoint(0, 0, 0, 0, 0);
            // Split perpendicular to edge by center
            model.splitPerpendicular3d(model.segments[0], p);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 7, 'Model should have 7 points');
        });
        it("splitParallel2d", () => {
            const model = new Model().init(200, 200);
            // Point on right edge mid; crease halfway to bottom edge s0 → yf = -100
            const p = model.addPoint(200, 0, 200, 0, 0);
            model.splitParallel2d(model.segments[0], p);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            // 4 corners + crease ends + the seed point on the right edge
            assertEquals(model.points.length, 7, 'Model should have 7 points');
            assertEquals(
                model.points.some((q) => Math.abs(q.yf + 100) < 1e-6),
                true,
                'crease at yf=-100 (between point and segment)',
            );
        });
        it("splitParallel3d", () => {
            const model = new Model().init(200, 200);
            // Center to bottom edge: crease halfway at y = -100
            const p = model.addPoint(0, 0, 0, 0, 0);
            model.splitParallel3d(model.segments[0], p);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 7, 'Model should have 7 points');
            const onCrease = model.points.filter((q) => Math.abs(q.y + 100) < 1e-6);
            assertEquals(onCrease.length >= 2, true, 'crease plane y=-100');
        });
        it("splitParallel2d no-op when point is on the line", () => {
            const model = new Model().init(200, 200);
            const before = model.faces.length;
            // p0 is an endpoint of s0
            model.splitParallel2d(model.segments[0], model.points[0]);
            assertEquals(model.faces.length, before);
        });
    });
    describe("bisector", () => {
        it("bisector2d", () => {
            const model = new Model().init(200, 200);
            model.bisector2d(model.segments[0], model.segments[1]);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
            model.bisector2d(model.segments[0], model.segments[2]);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 7, 'Model should have 7 points');
        });
        it("bisector3dPoints", () => {
            const model = new Model().init(200, 200);
            model.bisector3dPoints(model.points[0], model.points[1], model.points[2]);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
        });
        it("bisector2dPoints", () => {
            const model = new Model().init(200, 200);
            model.bisector2dPoints(model.points[0], model.points[1], model.points[2]);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');
        });
        it("bisector3dPoints", () => {
            const model = new Model().init(200, 200);
            // From bottom to right (crossing lines) gives 2 triangles
            model.bisector3d(model.points[0], model.points[1], model.points[1], model.points[2]);
            assertEquals(model.faces.length, 2, 'Model should have 2 faces');
            assertEquals(model.points.length, 4, 'Model should have 4 points');

            // From left to right (parallel lines) the 2 faces are split to 4 faces
            model.bisector3d(model.points[0], model.points[3], model.points[2], model.points[1]);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 7, 'Model should have 7 points');

            // From left to right (parallel lines) the 4 faces are unchanged
            model.bisector3d(model.points[0], model.points[3], model.points[2], model.points[1]);
            assertEquals(model.faces.length, 4, 'Model should have 4 faces');
            assertEquals(model.points.length, 7, 'Model should have 7 points');
        });
    });
    it("bisector3d on two segments with a common end, at any coordinates", () => {
        // Rounding errors used to make the segments look parallel: nothing was cut
        const command = new Command(new Model().init(200, 200)), { model } = command;
        const original = performance.now.bind(performance);
        let now = 0;
        performance.now = () => now;
        try {
            for (const line of ["d 200 200", "by2d p0 p2 by2d p1 p3", "c2d p0 p1 c2d p1 p2",
                "t 200 r s11 -180 p1 r s15 -180 p3 a p5 p2 p7", "t 200 r s6 -90 p7 r s7 -90 p5 a p2", "t 200 fit", "tz 45 z 0.71"]) {
                command.command(line);
                while (command.busy) {
                    now += 16;
                    command.anim();
                }
            }
        } finally {
            performance.now = original;
        }
        const s6 = model.segments[6], s1 = model.segments[1];
        const { p, q } = Segment.closestSegment(s6.p1, s6.p2, s1.p1, s1.p2);
        assertEquals([p, q], [model.points[1], model.points[1]]);
        model.bisector3d(s6.p1, s6.p2, s1.p1, s1.p2);
        assertEquals(model.points.length, 11);
    });
    it("the layers landing together follow the marks set by the fold, whatever its direction", () => {
        // The frame rate must not matter: 60 images per second used to leave p2 above the sheet
        for (const [angle, frame] of [[180, 16], [-180, 16], [180, 16.67], [180, 6.94], [180, 33.3]]) {
            const command = new Command(new Model().init(200, 200)), { model } = command;
            const original = performance.now.bind(performance);
            let now = 0;
            performance.now = () => now;
            try {
                for (const line of ["d 200 200", "by2d p0 p2 by2d p1 p3", "c2d p0 p1 c2d p1 p2",
                    "t 200 r s11 -180 p1 r s15 -180 p3 a p5 p2 p7", "t 200 r s6 -90 p7 r s7 -90 p5 a p2", "t 200 fit",
                    "b3d s6 s1", "b3d s6 s10", "by3d p9 p11", `t 2000 r s31 ${angle} p2 a p5 p7`]) {
                    command.command(line);
                    while (command.busy) {
                        now += frame;
                        command.anim();
                    }
                    assertEquals(model.checkAssignments().map(({ segment }) => model.indexOf(segment)), [], `${line} (${angle}, ${frame} ms)`);
                    if (line.includes(" r ")) assert(model.points.every((p) => Math.abs(p.z) < 0.01) || line.includes("s11"), `${line} flat (${frame} ms)`);
                }
            } finally {
                performance.now = original;
            }
        }
    });
    it("bisector3d compares directions: lines crossing inside or beyond the segments, or parallel", () => {
        const cut = (ends: number[][], turn = 0) => {
            const model = new Model().init(200, 200);
            const points = ends.map(([x, y]) => new Point(x, y, x, y, 0));
            // Any position in space: the segments turn with the sheet
            model.points.push(...points);
            for (const axis of ['x', 'y', 'z']) model.turn(axis, turn);
            model.points.length = 4;
            const [a, b, c, d] = points;
            model.bisector3d(a, b, c, d);
            assertEquals(model.faces.length, 2);
            const crease = model.segments.at(-1)!;
            return [crease.p1, crease.p2].map((p) => [Math.round(p.xf) || 0, Math.round(p.yf) || 0]).sort((p, q) => p[0] - q[0] || p[1] - q[1]);
        };
        for (const turn of [0, 17, 45]) {
            // Crossing beyond the segments, at the center of the sheet
            assertEquals(cut([[50, 0], [150, 0], [0, 80], [0, 150]], turn), [[-200, -200], [200, 200]]);
            // Crossing inside both segments
            assertEquals(cut([[-50, 0], [150, 0], [0, -50], [0, 150]], turn), [[-200, -200], [200, 200]]);
            // Common end
            assertEquals(cut([[-200, -200], [200, -200], [-200, 200], [-200, -200]], turn), [[-200, -200], [200, 200]]);
            // Parallel
            assertEquals(cut([[-100, 50], [100, 50], [-100, -150], [100, -150]], turn), [[-200, -50], [200, -50]]);
            // On the same line, common end
            assertEquals(cut([[-100, 0], [50, 0], [50, 0], [150, 0]], turn), [[50, -200], [50, 200]]);
        }
    });
    it("rotate", () => {
        const model = new Model().init(200, 200);
        // Rotate around diagonal [1][3], by 90°, point [2]
        let pt = model.points[2];
        const s = model.addSegment(model.points[1], model.points[3]);
        model.rotate(s, -90.0, [pt]);
        // after
        assertEquals(Math.round(pt.x), 0, 'Got:' + pt.x);
        assertEquals(Math.round(pt.y), 0, 'Got:' + pt.y);
        assertEquals(Math.round(pt.z), Math.round(Math.sqrt(200 * 200 + 200 * 200)), 'Got:' + pt.z);
        // Should not move
        pt = model.points[1];
        assertEquals(Math.round(pt.x), 200, 'Got:' + pt.x);
        assertEquals(Math.round(pt.y), -200, 'Got:' + pt.y);
        assertEquals(Math.round(pt.z), 0, 'Got:' + pt.z);
    });
    it("turn", () => {
        const model = new Model().init(200, 200);
        const p = model.points[0];
        assertEquals(p.x, -200, 'Got' + p.x);
        assertEquals(p.y, -200, 'Got' + p.y);

        let axis = new Segment(new Point(0, 0), new Point(0, 0, 1, 0, 0));
        model.turn(axis, 180);
        assertEquals(p.x, -200, 'Got' + p.x);
        assertEquals(Math.round(p.y), 200, 'Got' + p.y);

        axis = new Segment(new Point(0, 0), new Point(0, 0, 0, 1, 0));
        model.turn(axis, 180);
        assertEquals(Math.round(p.x), 200, 'Got ' + p.x);
        assertEquals(Math.round(p.y), 200, 'Got ' + p.y);

        axis = new Segment(new Point(0, 0), new Point(0, 0, 0, 0, 1));
        model.turn(axis, 180);
        assertEquals(Math.round(p.x), -200, 'Got' + p.x);
        assertEquals(Math.round(p.y), -200, 'Got' + p.y);
    });
    it("adjust", () => {
        const model = new Model().init(200, 200);
        const p = model.points[0];
        p.x = -100; // arbitrary move
        // Adjusts one point on all segments
        let max = model.adjust(p);
        assertEquals(Math.round(p.x), -200, 'Got:' + p.x);
        assertEquals(max < 0.01, true, 'Got:' + max);
        p.x = -400; // arbitrary move
        // Adjusts one point on the list of segments
        max = model.adjust(p);
        assertEquals(Math.round(p.x), -200, 'Got:' + p.x);
        assertEquals(max < 0.01, true, 'Got:' + max);
    });
    it("adjustList", () => {
        const model = new Model().init(200, 200);
        const p0 = model.points[0];
        const p1 = model.points[1];
        p0.x = -100;
        // Adjust multiple points on all segments
        const max = model.adjustList([p0, p1]);
        assertEquals(Math.round(p0.x), -200, 'Expect -200 Got' + p0.x);
        assertEquals(max < 0.01, true, 'Expect max < 0.01 Got' + max);
    });
    it("move", () => {
        const model = new Model().init(200, 200);
        const p0 = model.points[0];
        const p1 = model.points[1];
        model.movePoints(1, 2, 3, [p0, p1]);
        assertEquals(Math.round(p0.x), -199, 'Got:' + p0.x);
        assertEquals(Math.round(p0.y), -198, 'Got:' + p0.y);
        assertEquals(Math.round(p0.z), 3, 'Got:' + p0.z);
        model.movePoints(1, 2, 3, model.points);
        assertEquals(Math.round(p0.x), -198, 'Got:' + p0.x);
        assertEquals(Math.round(p0.y), -196, 'Got:' + p0.y);
        assertEquals(Math.round(p0.z), 6, 'Got:' + p0.z);
    });
    it("moveOnPoint", () => {
        const model = new Model().init(200, 200);
        const p0 = model.points[0];
        const p1 = model.points[1];
        model.moveOnPoint(p0, [p1]);
        assertEquals(p1.x, -200, 'p.x should be -200');
        assertEquals(p1.y, -200, 'p.y should be -200');
        assertEquals(p1.z, 0, 'p.z should be 0');
    });
    it("moveOnSegment", () => {
        const model = new Model().init(200, 200);
        const p0 = model.points[0];
        const p1 = model.points[1];
        const segment = new Segment(p0, p1);
        const p = new Point(-200, -200, -200, -200, 100);
        model.moveOnSegment(segment, [p]); // p is on p0 -200,-200
        assertEquals(p.x, -200, 'p.x should be -200');
        assertEquals(p.y, -200, 'p.y should be -200');
        assertEquals(p.z, 0, 'p.z should be 0');
        const p2 = model.points[2];
        const diag = new Segment(p0, p2);
        const p3 = new Point(0, -200, 100, 100, 50);
        model.moveOnSegment(diag, [p3]);
        const d3d = Math.round(Math.hypot(p3.x-p0.x, p3.y-p0.y, p3.z-p0.z));
        const d2d = Math.hypot(p3.xf-p0.xf, p3.yf-p0.yf);
        assertEquals(d3d, d2d, 'Distances should be equal');
    });
    it("moveOnSegment measures from the linked end and stays on the segment", () => {
        const model = new Model().init(200, 200);
        const [p0, p1, p2] = model.points;
        // p2 is linked to p1, the second end, at the length of the segment
        model.moveOnSegment(new Segment(p0, p1), [p2]);
        assertEquals([p2.x, p2.y, p2.z], [p0.x, p0.y, p0.z], 'p2 should be at 400 from p1');
        // Linked to none of the ends, and too far from p1
        const far = new Point(200, 200, 0, 0, 0);
        model.moveOnSegment(new Segment(p0, p1), [far]);
        assertEquals([far.x, far.y, far.z], [p1.x, p1.y, p1.z], 'far should stop at the end');
    });
    it("snapPoints brings back to z = 0 a flat model only", () => {
        const model = new Model().init(200, 200);
        const [p0, p1, p2] = model.points;
        p0.z = 5;
        p1.z = -0.004;
        model.snapPoints();
        assertEquals(p0.z, 0, 'flat model: z should be 0');
        // In volume
        p0.z = 5;
        p2.z = 100;
        model.snapPoints();
        assertEquals([p0.z, p2.z], [5, 100], 'model in volume: z should be kept');
    });
    describe("split Segment", () => {
        it("splitSegmentOnPoint2d", () => {
            const model = new Model().init(200, 200);
            const s = model.segments[0];
            const a = s.p1, b = s.p2;
            model.splitSegmentOnPoint2d(s, {xf: 0, yf: -200});
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 5, 'Model should have 5 points');
            assertEquals(model.segments.length, 5, 'Model should have 5 segments');
            const face = model.faces[0];
            const added = model.points[4];
            assertEquals(face.points.length, 5, 'Face should include the new vertex');
            assertEquals(face.points.includes(added), true, 'New point should be on the face');
            const i = face.points.indexOf(added);
            const prev = face.points[(i + 4) % 5];
            const next = face.points[(i + 1) % 5];
            assertEquals((prev === a && next === b) || (prev === b && next === a), true,
                'New point should sit between the split edge vertices');
        });
        it("splitSegmentByRatio2d", () => {
            const model = new Model().init(200, 200);
            const s = model.segments[0];
            const k = 1.0 / 2.0;
            model.splitSegmentByRatio2d(s, k);
            assertEquals(model.faces.length, 1, 'Model should have 1 faces');
            assertEquals(model.points.length, 5, 'Model should have 5 points');
            assertEquals(model.segments.length, 5, 'Model should have 5 segments');
            assertEquals(model.faces[0].points.length, 5, 'Face should include the split vertex');
        });
    });
    it('Offset', () => {
        const model = new Model().init(200, 200);
        model.splitCross3d(model.points[0], model.points[2]);
        model.offset(42, [model.faces[0]]);
        assertEquals(model.faces[0].offset, 4.2, 'Got:' + model.faces[0].offset);
        assertEquals(model.faces[1].offset, 0, 'Got:' + model.faces[1].offset);
        // The other face turned over: the same sign still sends both the same way
        model.offset(0, []);
        model.faces[1].points.reverse();
        model.offset(42, model.faces);
        assertEquals(model.faces.map((f) => f.offset), [4.2, -4.2]);
        assertEquals(model.faces.map((f) => Math.round(Model.layerDepth(f) * 10) / 10), [4.2, 4.2]);
        model.offset(-42, model.faces);
        assertEquals(model.faces.map((f) => f.offset), [0, 0]);
        model.offset(42, []);
        assertEquals(model.faces[0].offset, 0, 'Got:' + model.faces[0].offset);
    });
    it('get2DBounds', () => {
        const model = new Model().init(200, 200);
        const bounds = model.get2DBounds();
        assertEquals(bounds, { xMin: -200, xMax: 200, yMin: -200, yMax: 200 });
    });
    it('get3DBounds', () => {
        const model = new Model().init(200, 200);
        const bounds = model.get3DBounds();
        assertEquals(bounds, { xMin: -200, xMax: 200, yMin: -200, yMax: 200 });
    });
    it('scaleModel', () => {
        const model = new Model().init(200, 200);
        const p0 = model.points[0];
        model.scaleModel(4);
        assertEquals(p0.x, -800, 'Got:' + p0.x);
        assertEquals(p0.y, -800, 'Got:' + p0.y);
        assertEquals(p0.z, 0, 'Got:' + p0.z);
    });
    it('Rotate', () => {
        const model = new Model().init(200, 200);
        model.splitBy3d(model.points[3], model.points[1]);
        model.rotate(model.segments[4], -180, [model.points[2]]);
        model.splitCross3d(model.points[3], model.points[1]);
        assertEquals(model.segments.length, 8, 'Got:' + model.segments.length);
        assertEquals(model.faces[0].points.length, 3, 'Got:' + model.faces[0].points.length);
    });
    describe('Model.normal', () => {
        const face = new Model().init(100, 100).faces[0];

        it("should compute positive normal for CCW xy face", () => {
            const norm = Model.normal(face);
            assertEquals(norm, [0, 0, 1]);
        });

        it("should compute negative normal for flipped face", () => {
            const flippedFace = new Face([...face.points].reverse());
            const norm = Model.normal(flippedFace);
            assertEquals(norm, [0, 0, -1]);
        });
    });
    it('Model.dihedralAngle', () => {
        const p1 = new Point(0, 0, 0, 0, 0);
        const p2 = new Point(10, 0, 10, 0, 0);
        const p3 = new Point(10, 10, 10, 10, 0);
        const p4 = new Point(0, 10, 0, 10, 0);
        const f1 = new Face([p1, p2, p3, p4]);

        const p5 = new Point(10, -10, 10, -10, 0);
        const p6 = new Point(0, -10, 0, -10, 0);
        const f2 = new Face([p1, p6, p5, p2]);

        // Coplanar faces
        assertEquals(Model.dihedralAngle(f1, f2), 0);

        // Perpendicular face (rotated 90 degrees around X)
        const p7 = new Point(10, 10, 10, 0, 10);
        const p8 = new Point(0, 10, 0, 0, 10);
        const f3 = new Face([p1, p2, p7, p8]);
        assertEquals(Model.dihedralAngle(f1, f3), 90);

        // Folded 180 degrees (opposite normal)
        const f4 = new Face([p4, p3, p2, p1]);
        assertEquals(Model.dihedralAngle(f1, f4), 180);
    });
    it('Model.signedDihedralAngle', () => {
        // Flat square face1: a,b,c,d in the z=0 plane (CCW from +z)
        const a = new Point(0, 0, 0, 0, 0);
        const b = new Point(1, 0, 1, 0, 0);
        const c = new Point(1, 1, 1, 1, 0);
        const d = new Point(0, 1, 0, 1, 0);
        const face1 = new Face([a, b, c, d]);

        // Shares edge [b, c], outer edge lifted to +z (same side as face1's normal): Valley
        const bUp = new Point(2, 0, 2, 0, 1);
        const cUp = new Point(2, 1, 2, 1, 1);
        const valleyFace = new Face([b, bUp, cUp, c]);
        assertEquals(Model.signedDihedralAngle(face1, valleyFace, b, c), 45, 'lifted outer edge is a Valley (positive)');

        // Same neighbor but outer edge dipped to -z: Mountain
        const bDown = new Point(2, 0, 2, 0, -1);
        const cDown = new Point(2, 1, 2, 1, -1);
        const mountainFace = new Face([b, bDown, cDown, c]);
        assertEquals(Model.signedDihedralAngle(face1, mountainFace, b, c), -45, 'dipped outer edge is a Mountain (negative)');

        // Coplanar (unfolded) neighbor: flat
        const bFlat = new Point(2, 0, 2, 0, 0);
        const cFlat = new Point(2, 1, 2, 1, 0);
        const flatFace = new Face([b, bFlat, cFlat, c]);
        assertEquals(Model.signedDihedralAngle(face1, flatFace, b, c), 0);
    });
    it('Model.layerDepth includes offset along face normal', () => {
        const face = new Face([
            new Point(0, 0, 0, 0, 0),
            new Point(1, 0, 1, 0, 0),
            new Point(1, 1, 1, 1, 0),
            new Point(0, 1, 0, 1, 0),
        ]);
        face.offset = 2;
        assertEquals(Model.layerDepth(face), 2);
        face.offset = -1;
        assertEquals(Model.layerDepth(face), -1);
    });
    it('Model.incidentFaces', () => {
        const p1 = new Point(0, 0, 0, 0, 0);
        const p2 = new Point(10, 0, 10, 0, 0);
        const p3 = new Point(10, 10, 10, 10, 0);
        const p4 = new Point(0, 10, 0, 10, 0);
        const p5 = new Point(10, -10, 10, -10, 0);
        const p6 = new Point(0, -10, 0, -10, 0);

        const s1 = new Segment(p1, p2);

        const f1 = new Face([p1, p2, p3, p4]);
        const f2 = new Face([p1, p2, p5, p6]);

        const model = { faces: [f1, f2] };
        // deno-lint-ignore no-explicit-any
        const incident = Model.incidentFaces(model as any, s1);
        assertEquals(incident.length, 2);
        assertEquals(incident.includes(f1), true);
        assertEquals(incident.includes(f2), true);
    });

  // Sheet folded in half along x = 0, then creased through both layers
  function foldedInHalf(a: number[], b: number[]) {
    const model = new Model().init(200, 200);
    model.splitCross2d(model.points[0], model.points[1]);
    const half = model.segments.find((s) => s.p1.xf === 0 && s.p2.xf === 0)!;
    model.rotate(half, 180, model.points.filter((p) => p.xf > 0));
    model.splitAllFacesByPlane3d(Plane.by(new Vector3(a[0], a[1], 0), new Vector3(b[0], b[1], 0)));
    const onCrease = (p: { x: number; y: number }) =>
      Math.abs((b[0] - a[0]) * (p.y - a[1]) - (b[1] - a[1]) * (p.x - a[0])) < 1;
    const axis = model.segments.find((s) =>
      onCrease(s.p1) && onCrease(s.p2) && s.p1.xf <= 0 && s.p2.xf <= 0
    )!;
    const [f, g] = Model.incidentFaces(model, axis);
    const flap = Math.abs(Face.area2dFlat(f.points)) < Math.abs(Face.area2dFlat(g.points)) ? f : g;
    return { model, axis, flap };
  }

  it("mobileFaces() takes both layers of a corner on the folded edge", () => {
    const { model, axis, flap } = foldedInHalf([-100, 200], [0, 100]);
    const mobile = model.mobileFaces(flap, axis);
    assertEquals(model.faces.length, 4);
    assertEquals(mobile.length, 2);
    // Both reach the top of the fold line, on either side of the sheet
    assertEquals(mobile.every((f) => f.points.some((p: Point) => p.xf === 0 && p.yf === 200)), true);
  });

  it("mobileFaces() takes a single layer of a corner on the open edge", () => {
    const { model, axis, flap } = foldedInHalf([-100, 200], [-200, 100]);
    assertEquals(model.mobileFaces(flap, axis), [flap]);
  });

  it("mobileFaces() falls back to the face when the crease does not separate the paper", () => {
    const model = new Model().init(200, 200);
    const [p0, p1, p2, p3] = model.points;
    model.splitBy2d(p0, p2);
    model.splitBy2d(p1, p3);
    const center = model.getPoint(0, 0)!;
    // Folding along a half diagonal, whose other half is bent out of line
    p2.z = 100;
    const axis = model.getSegment(p0, center)!;
    const face = Model.incidentFaces(model, axis)[0];
    assertEquals(model.mobileFaces(face, axis), [face]);
    p2.z = 0;
    assertEquals(model.mobileFaces(face, axis).length, 2);
    assertEquals(p3.xf, -200);
  });

  it("splitting a marked crease keeps the mark on both halves", () => {
    const model = new Model().init(200, 200);
    const [p0, p1, p2, p3] = model.points;
    model.splitBy2d(p0, p2);
    model.getSegment(p0, p2)!.assignment = "M";
    model.splitBy2d(p1, p3);
    const center = model.getPoint(0, 0)!;
    assertEquals([p0, p2, p1].map((p) => model.getSegment(p, center)!.assignment), ["M", "M", "U"]);
    model.splitSegmentByRatio2d(model.getSegment(p0, center)!, 0.5);
    assertEquals(model.segments.filter((s) => s.assignment === "M").length, 3);
  });
});
