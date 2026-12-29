const CURVE_STEPS = 12;

export class Arrow {
    static FOLD_COLOR = '#e6a817';

    // Screen arrow of a 3d fold {from, over, to} (see Command.foldArrows). `project` gives
    // the drawing position of a 3d point, z growing towards the viewer: paper passing in
    // front is a valley fold as seen from here, paper passing behind a mountain fold.
    static project(fold, project, options = {}) {
        const [from, over, to] = [fold.from, fold.over, fold.to].map((p) => project(p));
        const variant = over.z >= (from.z + to.z) / 2 ? 'valley' : 'mountain';
        return {x1: from.x, y1: from.y, x2: to.x, y2: to.y, variant, color: Arrow.FOLD_COLOR, ...options};
    }

    static style(options = {}) {
        const variant = options.variant ?? 'valley';
        const color = options.color ?? '#111';
        return {
            color,
            width: options.width ?? 2,
            headLength: options.headLength ?? 18,
            headWidth: options.headWidth ?? 12,
            bend: options.bend ?? (variant === 'mountain' ? -0.18 : 0.18),
            headFill: options.headFill ?? (variant === 'mountain' ? '#fff' : color),
        };
    }

    static geometry(x1, y1, x2, y2, options = {}) {
        const dx = x2 - x1;
        const dy = y2 - y1;
        const length = Math.hypot(dx, dy);
        if (length < 1e-9) return null;
        const style = Arrow.style(options);
        const ux = dx / length;
        const uy = dy / length;
        const px = -uy;
        const py = ux;
        const cx = (x1 + x2) / 2 + px * length * style.bend;
        const cy = (y1 + y2) / 2 + py * length * style.bend;
        const points = [];
        for (let i = 0; i <= CURVE_STEPS; i++) {
            const t = i / CURVE_STEPS;
            const u = 1 - t;
            points.push({
                x: u * u * x1 + 2 * u * t * cx + t * t * x2,
                y: u * u * y1 + 2 * u * t * cy + t * t * y2,
            });
        }
        const tx = x2 - cx;
        const ty = y2 - cy;
        const tangentLength = Math.hypot(tx, ty) || 1;
        const tangent = {x: tx / tangentLength, y: ty / tangentLength};
        const normal = {x: -tangent.y, y: tangent.x};
        const headLength = Math.min(style.headLength, length * 0.45);
        const headWidth = Math.min(style.headWidth, headLength * 1.2);
        const baseX = x2 - tangent.x * headLength;
        const baseY = y2 - tangent.y * headLength;
        const head = [
            {x: x2, y: y2},
            {x: baseX + normal.x * headWidth / 2, y: baseY + normal.y * headWidth / 2},
            {x: baseX - normal.x * headWidth / 2, y: baseY - normal.y * headWidth / 2},
        ];
        return {...style, points, head};
    }

    static geometries(x1, y1, x2, y2, options = {}) {
        if ((options.variant ?? 'valley') === 'unfold') {
            return [
                Arrow.geometry(x1, y1, x2, y2, {...options, variant: 'valley'}),
                Arrow.geometry(x2, y2, x1, y1, {...options, variant: 'mountain'}),
            ].filter(Boolean);
        }
        const geometry = Arrow.geometry(x1, y1, x2, y2, options);
        return geometry ? [geometry] : [];
    }

    static draw(context, x1, y1, x2, y2, options = {}) {
        for (const geometry of Arrow.geometries(x1, y1, x2, y2, options)) {
            context.strokeStyle = geometry.color;
            context.fillStyle = geometry.headFill;
            context.lineWidth = geometry.width;
            context.lineCap = 'round';
            context.lineJoin = 'round';
            context.beginPath();
            context.moveTo(geometry.points[0].x, geometry.points[0].y);
            for (const point of geometry.points.slice(1)) context.lineTo(point.x, point.y);
            context.stroke();
            context.beginPath();
            context.moveTo(geometry.head[0].x, geometry.head[0].y);
            context.lineTo(geometry.head[1].x, geometry.head[1].y);
            context.lineTo(geometry.head[2].x, geometry.head[2].y);
            context.closePath();
            context.fillStyle = geometry.headFill;
            context.fill();
            context.strokeStyle = geometry.color;
            context.stroke();
        }
    }

    static svg(x1, y1, x2, y2, options = {}) {
        return Arrow.geometries(x1, y1, x2, y2, options).map((geometry) => {
            const path = geometry.points.map((point, i) =>
                `${i === 0 ? 'M' : 'L'}${point.x.toFixed(2)} ${point.y.toFixed(2)}`).join(' ');
            const head = geometry.head.map((point) =>
                `${point.x.toFixed(2)},${point.y.toFixed(2)}`).join(' ');
            return `<path d="${path}" fill="none" stroke="${geometry.color}" stroke-width="${geometry.width}" stroke-linecap="round" stroke-linejoin="round"/>\n<polygon points="${head}" fill="${geometry.headFill}" stroke="${geometry.color}" stroke-width="${geometry.width}" stroke-linejoin="round"/>`;
        }).join('\n');
    }

    static bounds(x1, y1, x2, y2, options = {}) {
        const points = Arrow.geometries(x1, y1, x2, y2, options)
            .flatMap((geometry) => [...geometry.points, ...geometry.head]);
        if (!points.length) return null;
        return points.reduce((bounds, point) => ({
            xMin: Math.min(bounds.xMin, point.x),
            xMax: Math.max(bounds.xMax, point.x),
            yMin: Math.min(bounds.yMin, point.y),
            yMax: Math.max(bounds.yMax, point.y),
        }), {xMin: Infinity, xMax: -Infinity, yMin: Infinity, yMax: -Infinity});
    }
}
