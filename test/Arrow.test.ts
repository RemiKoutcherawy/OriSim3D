import {Arrow} from '../js/Arrow.js';
import {describe, it} from 'node:test';
import {assert, assertAlmostEquals, assertEquals} from '@std/assert';

describe('Arrow', () => {
    it('builds a curved shaft and a triangular head', () => {
        const shape = Arrow.shape({x1: 0, y1: 0, x2: 100, y2: 0});
        assert(shape);
        assertEquals(shape.points.length, 9);
        assertEquals(shape.points[1], [50, 18]);
        assertEquals(shape.points[4], [100, 0]);
    });

    it('a valley arrow is filled, a mountain arrow hollow and bent the other way', () => {
        const valley = Arrow.shape({x1: 0, y1: 0, x2: 100, y2: 0});
        const mountain = Arrow.shape({x1: 0, y1: 0, x2: 100, y2: 0, mountain: true});
        assert(valley && mountain);
        assertEquals([valley.fill, mountain.fill], ['#111', '#fff']);
        // Distance between the two sides of the shaft, at its start and at its end
        const gap = ({points}: {points: number[][]}, a: number, b: number) =>
            Math.hypot(points[a][0] - points[b][0], points[a][1] - points[b][1]);
        assertEquals([gap(valley, 0, 8), gap(valley, 2, 6)], [0, 0]);
        assertAlmostEquals(gap(mountain, 0, 8), 5.4);
        assertAlmostEquals(gap(mountain, 2, 6), 5.4);
        assert(mountain.points[1][1] < 0 && mountain.points[7][1] < 0);
    });

    it('a straight arrow has its control point in the middle', () => {
        const shape = Arrow.shape({x1: 0, y1: 0, x2: 100, y2: 0, straight: true});
        assert(shape);
        assertEquals(shape.points[1], [50, 0]);
    });

    it('svg() writes the shaft and the head as one closed path', () => {
        const svg = Arrow.svg({x1: 0, y1: 0, x2: 100, y2: 0, mountain: true, color: '#123456'});
        assertEquals((svg.match(/<path /g) ?? []).length, 1);
        assertEquals((svg.match(/Q/g) ?? []).length, 2);
        assert(svg.includes(' Z"') && svg.includes('fill="#fff"') && svg.includes('stroke="#123456"'));
    });

    it('includes the curve and head in its bounds', () => {
        const bounds = Arrow.bounds({x1: 0, y1: 0, x2: 10, y2: 0});
        assert(bounds);
        assert(bounds.xMin <= 0);
        assert(bounds.xMax >= 10);
        assert(bounds.yMax > 0);
        assert(bounds.yMin <= 0);
    });

    it('ignores a zero-length arrow', () => {
        const arrow = {x1: 1, y1: 1, x2: 1, y2: 1};
        assertEquals(Arrow.shape(arrow), null);
        assertEquals(Arrow.svg(arrow), '');
        assertEquals(Arrow.bounds(arrow), null);
    });

    it('project() places a 3d fold, valley when the paper passes in front', () => {
        const fold = {from: {x: 0, y: 0, z: 0}, over: {x: 5, y: 0, z: 5}, to: {x: 10, y: 0, z: 0}};
        const front = Arrow.project(fold, (p: {x: number, y: number, z: number}) => ({x: p.x + 1, y: -p.y, z: p.z}));
        assertEquals([front.x1, front.x2, front.mountain], [1, 11, false]);
        const back = Arrow.project(fold, (p: {x: number, y: number, z: number}) => ({x: -p.x, y: -p.y, z: -p.z}));
        assertEquals([back.x2, back.mountain], [-10, true]);
    });
});
