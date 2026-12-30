// An arrow is {x1, y1, x2, y2, mountain, straight, color, width, headLength, headWidth}: a mountain
// fold bends to the other side and is hollow, a crease is straight as the paper stays flat.
export class Arrow {
    static FOLD_COLOR = '#e6a817';

    // Screen arrow of a 3d fold {from, over, to} (see Command.foldArrows). `project` gives
    // the drawing position of a 3d point, z growing towards the viewer: paper passing in
    // front is a valley fold as seen from here, paper passing behind a mountain fold.
    static project(fold, project, options = {}) {
        const [from, over, to] = [fold.from, fold.over, fold.to].map((p) => project(p));
        const mountain = over.z < (from.z + to.z) / 2;
        return {x1: from.x, y1: from.y, x2: to.x, y2: to.y, mountain, color: Arrow.FOLD_COLOR, ...options};
    }

    // Closed outline of the shaft and the head; null for a zero-length arrow. The points follow
    // one side of the shaft (start, control, end), the head, then the other side backwards.
    // `tangent` is the unit direction of the tip.
    static shape({
        x1, y1, x2, y2, mountain = false, straight = false,
        color = '#111', width = 2, headLength = 18, headWidth = 12,
    }) {
        const dx = x2 - x1, dy = y2 - y1;
        const length = Math.hypot(dx, dy);
        if (length < 1e-9) return null;
        let bend = mountain ? -0.18 : 0.18;
        if (straight) bend = 0;
        const cx = (x1 + x2) / 2 - dy * bend, cy = (y1 + y2) / 2 + dx * bend;
        // Unit tangents at the start and at the tip, both at the same distance from the control point
        const arm = Math.hypot(x2 - cx, y2 - cy);
        const sx = (cx - x1) / arm, sy = (cy - y1) / arm;
        const tx = (x2 - cx) / arm, ty = (y2 - cy) / arm;
        const headL = Math.min(headLength, length * 0.45);
        const half = Math.min(headWidth, headL * 1.2) / 2;
        const bx = x2 - tx * headL, by = y2 - ty * headL;
        // A filled shaft has no thickness of its own, only the one of the stroke
        const shaft = mountain ? half * 0.45 : 0;
        const miter = shaft / (1 + sx * tx + sy * ty);
        const side = (sign) => [
            [x1 - sign * sy * shaft, y1 + sign * sx * shaft],
            [cx - sign * (sy + ty) * miter, cy + sign * (sx + tx) * miter],
            [bx - sign * ty * shaft, by + sign * tx * shaft],
            [bx - sign * ty * half, by + sign * tx * half],
        ];
        const points = [...side(1), [x2, y2], ...side(-1).reverse()];
        return {points, tangent: [tx, ty], color, width, fill: mountain ? '#fff' : color};
    }

    static draw(context, arrow) {
        const shape = Arrow.shape(arrow);
        if (!shape) return;
        const [start, control, end, ...rest] = shape.points;
        const [backStart, backControl] = [rest.at(-1), rest.at(-2)];
        context.strokeStyle = shape.color;
        context.fillStyle = shape.fill;
        context.lineWidth = shape.width;
        context.lineCap = context.lineJoin = 'round';
        context.beginPath();
        context.moveTo(...start);
        context.quadraticCurveTo(...control, ...end);
        rest.slice(0, -2).forEach((point) => context.lineTo(...point));
        context.quadraticCurveTo(...backControl, ...backStart);
        context.closePath();
        context.fill();
        context.stroke();
    }

    static svg(arrow) {
        const shape = Arrow.shape(arrow);
        if (!shape) return '';
        const [start, control, end, ...rest] = shape.points.map(([x, y]) => `${x.toFixed(2)},${y.toFixed(2)}`);
        const d = `M${start} Q${control} ${end} L${rest.slice(0, -2).join(' ')} Q${rest.slice(-2).join(' ')} Z`;
        return `<path d="${d}" fill="${shape.fill}" stroke="${shape.color}" stroke-width="${shape.width}" stroke-linejoin="round"/>`;
    }

    // The control points are a little outside the curve: the bounds are slightly generous
    static bounds(arrow) {
        const shape = Arrow.shape(arrow);
        if (!shape) return null;
        const xs = shape.points.map(([x]) => x), ys = shape.points.map(([, y]) => y);
        return {xMin: Math.min(...xs), xMax: Math.max(...xs), yMin: Math.min(...ys), yMax: Math.max(...ys)};
    }
}
