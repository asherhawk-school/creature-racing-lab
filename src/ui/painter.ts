import type { Graphics } from 'pixi.js';

/** The few drawing moves a creature needs, so one drawing works everywhere. */
export interface Painter {
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha?: number): void;
  circle(x: number, y: number, radius: number, color: number, alpha?: number): void;
  polygon(points: number[], color: number, alpha?: number): void;
}

/** Draws into the moving game picture. */
export class PixiPainter implements Painter {
  readonly #g: Graphics;
  constructor(graphics: Graphics) {
    this.#g = graphics;
  }
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha = 1): void {
    this.#g.moveTo(x1, y1).lineTo(x2, y2).stroke({ width, color, alpha, cap: 'round' });
  }
  circle(x: number, y: number, radius: number, color: number, alpha = 1): void {
    this.#g.circle(x, y, radius).fill({ color, alpha });
  }
  polygon(points: number[], color: number, alpha = 1): void {
    this.#g.poly(points).fill({ color, alpha });
  }
}

const css = (color: number) => `#${color.toString(16).padStart(6, '0')}`;

/** Draws onto a plain canvas, for the editor and small pictures. */
export class CanvasPainter implements Painter {
  readonly #c: CanvasRenderingContext2D;
  constructor(context: CanvasRenderingContext2D) {
    this.#c = context;
  }
  line(x1: number, y1: number, x2: number, y2: number, width: number, color: number, alpha = 1): void {
    const c = this.#c;
    c.globalAlpha = alpha;
    c.strokeStyle = css(color);
    c.lineWidth = width;
    c.lineCap = 'round';
    c.beginPath();
    c.moveTo(x1, y1);
    c.lineTo(x2, y2);
    c.stroke();
    c.globalAlpha = 1;
  }
  circle(x: number, y: number, radius: number, color: number, alpha = 1): void {
    const c = this.#c;
    c.globalAlpha = alpha;
    c.fillStyle = css(color);
    c.beginPath();
    c.arc(x, y, radius, 0, Math.PI * 2);
    c.fill();
    c.globalAlpha = 1;
  }
  polygon(points: number[], color: number, alpha = 1): void {
    const c = this.#c;
    c.globalAlpha = alpha;
    c.fillStyle = css(color);
    c.beginPath();
    for (let i = 0; i < points.length; i += 2) c.lineTo(points[i]!, points[i + 1]!);
    c.closePath();
    c.fill();
    c.globalAlpha = 1;
  }
}
