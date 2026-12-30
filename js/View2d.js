import {Model} from './Model.js';
import {Segment} from './Segment.js';

function viewValue(item, hovered, selected, normal) {
    if (item.hover) return hovered;
    if (item.select) return selected;
    return normal;
}

function viewColor(item, normal) {
    if (item.select) return 'red';
    if (item.hover) return 'blue';
    return normal;
}

export class View2d {
    zoom = 1;

    constructor(model, canvas2d) {
        this.model = model;
        this.canvas2d = canvas2d;
        // User zoom and pan (canvas pixels), on top of the scale and center set by fit()
        this.panX = this.panY = 0;
        this.scale = 1;
        this.xOffset = this.yOffset = 0;

        // Resize
        globalThis.addEventListener('resize', () => {
            this.fit();
            this.drawModel();
        });
    }

    getFaceVerticesCCW(face) {
        return face?.points ?? [];
    }

    // Fit to show all the model in the view
    fit() {
        // Model
        const {xMin, yMin, xMax, yMax} = this.model.get2DBounds();
        const modelWidth = xMax - xMin;
        const modelHeight = yMax - yMin;
        // <div> containing Canvas
        const rect = this.canvas2d.getBoundingClientRect();
        const viewWidth = rect.width;
        const viewHeight = rect.height;
        // Resize canvas2d to fit inside <div>
        this.canvas2d.width = viewWidth - 2 * this.canvas2d.clientLeft;
        this.canvas2d.height = viewHeight - 2 * this.canvas2d.clientTop;
        // Compute scale to fit
        const scale = this.zoom * Math.min(viewWidth / modelWidth, viewHeight / modelHeight) / 1.2;
        // Compute offset to center drawing
        const xOffset = viewWidth / 2 + this.panX;
        const yOffset = viewHeight / 2 + this.panY;
        // Kept so pointer events (Helper) can invert canvas pixels back to xf,yf
        this.scale = scale;
        this.xOffset = xOffset;
        this.yOffset = yOffset;

        const context2d = this.canvas2d.getContext('2d');
        context2d.setTransform(scale, 0, 0, scale, xOffset, yOffset);
    }

    pan(dx, dy) {
        this.panX += dx;
        this.panY += dy;
        this.fit();
    }

    // Zoom by ratio, the drawing under canvas pixel x,y staying in place
    zoomAt(ratio, x, y) {
        const zoom = Math.max(0.5, Math.min(10, this.zoom * ratio));
        const k = zoom / this.zoom;
        this.zoom = zoom;
        this.pan((x - this.xOffset) * (1 - k), (y - this.yOffset) * (1 - k));
    }

    resetZoom() {
        this.zoom = 1;
        this.panX = this.panY = 0;
        this.fit();
    }

    // Draw points
    drawPoints(points) {
        const context2d = this.canvas2d.getContext('2d');
        context2d.font = '18px serif';
        // Small dots of constant size on screen, bigger when they hold a label
        const unit = 1 / this.scale;
        const radius = this.model.labels ? 8 : 3 * unit;
        const hoverRadius = 12;
        points.forEach(p => {
            const xc = p.xf;
            const yc = -p.yf;
            context2d.beginPath();
            context2d.arc(xc, yc, viewValue(p, hoverRadius, 2 * radius, radius), 0, 2 * Math.PI);
            context2d.fillStyle = viewColor(p, this.model.labels ? 'skyblue' : 'black');
            context2d.fill();

            // Label, always on the hovered point
            if (!this.model.labels && !p.hover) return;
            context2d.fillStyle = p.hover ? 'white' : 'black';
            const label = String(this.model.points.indexOf(p));
            context2d.fillText(label, xc - 4 * label.length, yc + 5);
        });
    }

    // Draw segments
    drawSegments(segments) {
        const context2d = this.canvas2d.getContext('2d');
        context2d.font = '18px serif';
        segments.forEach(s => {
            const [xf1, yf1, xf2, yf2] = [s.p1.xf, -s.p1.yf, s.p2.xf, -s.p2.yf];
            const [xc, yc] = [(xf1 + xf2) / 2, (yf1 + yf2) / 2];

            // Thin and black, unless selected or hovered
            Segment.stroke(context2d, s, xf1, yf1, xf2, yf2, {
                color: viewColor(s, 'black'),
                width: viewValue(s, 6, 4, undefined),
                unit: 1 / this.scale,
            });
            // Direction, index and angle only with the labels or on the hovered segment
            if (!this.model.labels && !s.hover) return;
            // Add an arrow on p2
            const arrowLength = 20;
            const arrowAngle = Math.PI / 7;
            const angle = Math.atan2(yf2 - yf1, xf2 - xf1);
            const [arrowX1, arrowY1] = [xf2 - arrowLength * Math.cos(angle + arrowAngle), yf2 - arrowLength * Math.sin(angle + arrowAngle)];
            const [arrowX2, arrowY2] = [xf2 - arrowLength * Math.cos(angle - arrowAngle), yf2 - arrowLength * Math.sin(angle - arrowAngle)];
            context2d.beginPath();
            context2d.moveTo(xf2, yf2);
            context2d.lineTo(arrowX1, arrowY1);
            context2d.lineTo(arrowX2, arrowY2);
            context2d.closePath();
            context2d.fillStyle = viewColor(s, 'skyblue');
            context2d.fill();

            // Circle with color for selected, bigger for hovered
            context2d.beginPath();
            context2d.arc(xc, yc, s.hover ? 12 : 8, 0, 2 * Math.PI);
            context2d.fillStyle = viewColor(s, 'lightgreen');
            context2d.fill();

            // Label
            context2d.fillStyle = s.hover ? 'white' : 'black';
            const n = this.model.segments.indexOf(s);
            context2d.fillText(String(n), xc - (n < 10 ? 4 : 8), yc + 5);

            // Angle of incident faces if there are 2 faces
            const faces = Model.incidentFaces(this.model, s);
            if (faces.length === 2) {
                const angle = Model.dihedralAngle(faces[0], faces[1]);
                const angleStr = String(angle);
                context2d.fillStyle = 'black';
                context2d.fillText(angleStr, xc - 4 * angleStr.length, yc + 22);
            }
        });
    }

    drawFaces(faces) {
        const context2d = this.canvas2d.getContext('2d');
        context2d.font = '18px serif';
        context2d.strokeStyle = 'black';

        faces.forEach(f => {
            const pts = this.getFaceVerticesCCW(f);
            if (!pts || pts.length === 0) return;
            let [cx, cy] = [pts[0].xf, -pts[0].yf];
            context2d.beginPath();
            context2d.moveTo(pts[0].xf, -pts[0].yf);
            for (let i = 1; i < pts.length; i++) {
                const p = pts[i];
                context2d.lineTo(p.xf, -p.yf);
                cx += p.xf;
                cy += -p.yf;
            }
            context2d.closePath();
            context2d.fillStyle = viewValue(f, 'lightcyan', 'pink', 'lightblue');
            context2d.fill();
            // Index and normal only with the labels or on the hovered face
            if (!this.model.labels && !f.hover) return;

            cx /= pts.length;
            cy /= pts.length;
            context2d.beginPath();
            context2d.arc(cx, cy, 12, 0, 2 * Math.PI);
            context2d.fillStyle = 'lightcyan';
            context2d.fill();
            // Label
            context2d.fillStyle = 'black';
            const n = this.model.faces.indexOf(f);
            context2d.fillText(String(n), cx - (n < 10 ? 4 : 8), cy + 5);

            // Normal (+ or -)
            const normal = Model.normal(f);
            const sign = normal[2] >= 0 ? '+' : '-';
            context2d.fillText(sign, cx - 4, cy + 22);
        });
    }

    drawModel() {
        if (this.model.faces.length === 1) { this.fit();}
        const context2d = this.canvas2d.getContext('2d');
        context2d.save();
        context2d.setTransform(1, 0, 0, 1, 0, 0);
        context2d.fillStyle = '#CCE4FF';
        context2d.fillRect(0, 0, this.canvas2d.width, this.canvas2d.height);
        context2d.restore();

        this.drawFaces(this.model.faces);
        this.drawSegments(this.model.segments);
        this.drawPoints(this.model.points);
    }
}
// 145
