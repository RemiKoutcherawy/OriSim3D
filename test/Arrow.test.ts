import {Arrow} from '../js/Arrow.js';
import {describe, it} from 'node:test';
import {assert, assertEquals} from '@std/assert';

describe('Arrow', () => {
    it('builds a curved shaft and a triangular head', () => {
        const geometry = Arrow.geometry(0, 0, 100, 0, {bend: 0.2});
        assert(geometry);
        assertEquals(geometry.points.length, 13);
        assertEquals(geometry.head.length, 3);
        assertEquals(geometry.head[0], {x: 100, y: 0});
        assert(geometry.points.some((point) => Math.abs(point.y) > 1));
    });

    it('distinguishes valley and mountain styles', () => {
        const valley = Arrow.geometry(0, 0, 100, 0, {variant: 'valley'});
        const mountain = Arrow.geometry(0, 0, 100, 0, {variant: 'mountain'});
        assert(valley && mountain);
        assertEquals(valley.headFill, '#111');
        assertEquals(mountain.headFill, '#fff');
        assert(valley.bend > 0);
        assert(mountain.bend < 0);
    });

    it('draws fold-and-unfold as two vector arrows', () => {
        const svg = Arrow.svg(0, 0, 100, 50, {variant: 'unfold'});
        assertEquals((svg.match(/<path /g) ?? []).length, 2);
        assertEquals((svg.match(/<polygon /g) ?? []).length, 2);
        assert(svg.includes('fill="#fff"'));
    });

    it('includes the curve and head in its bounds', () => {
        const bounds = Arrow.bounds(0, 0, 10, 0, {bend: 0.5});
        assert(bounds);
        assert(bounds.xMin <= 0);
        assert(bounds.xMax >= 10);
        assert(bounds.yMax > 0);
        assert(bounds.yMin <= 0);
    });

    it('ignores a zero-length arrow', () => {
        assertEquals(Arrow.geometry(1, 1, 1, 1), null);
        assertEquals(Arrow.svg(1, 1, 1, 1), '');
        assertEquals(Arrow.bounds(1, 1, 1, 1), null);
    });

    it('project() places a 3d fold, valley when the paper passes in front', () => {
        const fold = {from: {x: 0, y: 0, z: 0}, over: {x: 5, y: 0, z: 5}, to: {x: 10, y: 0, z: 0}};
        const front = Arrow.project(fold, (p: {x: number, y: number, z: number}) => ({x: p.x + 1, y: -p.y, z: p.z}));
        assertEquals([front.x1, front.x2, front.variant], [1, 11, 'valley']);
        const back = Arrow.project(fold, (p: {x: number, y: number, z: number}) => ({x: -p.x, y: -p.y, z: -p.z}));
        assertEquals([back.x2, back.variant], [-10, 'mountain']);
    });
});
