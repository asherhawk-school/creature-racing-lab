import { Application, Container, Graphics, Text } from 'pixi.js';
import type { CourseId } from '../core/courses.ts';
import type { Creature } from '../core/creature.ts';
import { groundHeight } from '../core/terrain.ts';
import type { Terrain } from '../core/terrain.ts';
import { drawCreature } from './drawCreature.ts';
import type { Mood, Pose } from './drawCreature.ts';
import { PixiPainter } from './painter.ts';

interface Theme {
  sky: number;
  sun: number;
  far: number;
  near: number;
  laneA: number;
  laneB: number;
  edge: number;
  front: number;
  text: number;
}

const THEMES: Record<CourseId, Theme> = {
  flat: { sky: 0xd9ecf2, sun: 0xfff3c9, far: 0xb9d6d2, near: 0x9cc2ae, laneA: 0xd98e63, laneB: 0xcf8156, edge: 0xf6e3cf, front: 0x9a5a3a, text: 0xfff6e6 },
  hills: { sky: 0xe4f0da, sun: 0xfff7cf, far: 0xc0d9b0, near: 0x9fc28a, laneA: 0x8db56b, laneB: 0x80a95f, edge: 0xc7dda6, front: 0x6b4f36, text: 0xf5ecd9 },
  stairs: { sky: 0xf4e2d3, sun: 0xffe9c2, far: 0xdfc3b1, near: 0xc9a794, laneA: 0xc9bda9, laneB: 0xbbae99, edge: 0xefe7d8, front: 0x7c6d5c, text: 0xfbf4e6 },
  ice: { sky: 0xdbe7f6, sun: 0xffffff, far: 0xc2d5ec, near: 0xa8c3e2, laneA: 0xcfe6f5, laneB: 0xbddaee, edge: 0xffffff, front: 0x6c93b8, text: 0xffffff },
  hurdles: { sky: 0xe8e4f3, sun: 0xfff0da, far: 0xcdc5e2, near: 0xb0a5cf, laneA: 0x7f9fc4, laneB: 0x7191b8, edge: 0xe6eefb, front: 0x4b5f80, text: 0xf4f7ff },
};

export interface Lane {
  creature: Creature;
  pose: Pose;
  efforts?: Float32Array;
  label?: string;
  mood?: Mood;
}

export interface View {
  terrain: Terrain;
  course: CourseId;
  lanes: Lane[];
  /** Position to look at, in metres. NaN keeps the last one. */
  focus: number;
  /** Finish line, in metres. */
  finish?: number;
  /** How much track to show, in metres. */
  width?: number;
  showMuscles?: boolean;
  /** Skip the smooth camera and jump to the focus. */
  jump?: boolean;
}

/** Width of one repeat of the background, in pixels. */
const BACKDROP = 1600;

/**
 * The moving picture: a track seen from the side, with one strip per lane laid
 * one behind the other. It only draws. It never changes a simulation.
 */
export class Scene {
  readonly #app = new Application();
  readonly #sky = new Graphics();
  readonly #layers = [new Graphics(), new Graphics()] as const;
  readonly #track = new Graphics();
  readonly #actors = new Graphics();
  readonly #painter = new PixiPainter(this.#actors);
  readonly #texts = new Container();
  #usedTexts = 0;
  #camera = NaN;
  #theme: Theme | null = null;
  #size = '';
  #confetti: { x: number; y: number; vx: number; vy: number; color: number; life: number }[] = [];
  #observer: ResizeObserver | null = null;

  static async create(parent: HTMLElement): Promise<Scene> {
    const scene = new Scene();
    await scene.#app.init({
      backgroundAlpha: 0,
      width: Math.max(1, parent.clientWidth),
      height: Math.max(1, parent.clientHeight),
      antialias: true,
      autoDensity: true,
      resolution: Math.min(2, window.devicePixelRatio || 1),
    });
    scene.#app.canvas.setAttribute('aria-hidden', 'true');
    parent.append(scene.#app.canvas);
    scene.#app.stage.addChild(scene.#sky, ...scene.#layers, scene.#track, scene.#actors, scene.#texts);
    scene.#observer = new ResizeObserver(() => {
      if (parent.clientWidth > 0 && parent.clientHeight > 0) {
        scene.#app.renderer.resize(parent.clientWidth, parent.clientHeight);
      }
    });
    scene.#observer.observe(parent);
    return scene;
  }

  onFrame(callback: (seconds: number) => void): void {
    this.#app.ticker.add((ticker) => callback(Math.min(0.25, ticker.elapsedMS / 1000)));
  }

  /** Stops drawing while the picture is not on screen. */
  set active(on: boolean) {
    if (on) this.#app.ticker.start();
    else this.#app.ticker.stop();
  }

  destroy(): void {
    this.#observer?.disconnect();
    this.#app.destroy({ removeView: true }, { children: true });
  }

  celebrate(): void {
    const { width, height } = this.#app.screen;
    const colors = [0xe5509a, 0xffd83d, 0x2b6cb0, 0x008a63, 0xc8402f];
    for (let i = 0; i < 140; i++) {
      this.#confetti.push({
        x: width * (0.2 + 0.6 * Math.random()), y: height * 0.35,
        vx: (Math.random() - 0.5) * 520, vy: -150 - Math.random() * 420,
        color: colors[i % colors.length]!, life: 2 + Math.random() * 1.5,
      });
    }
  }

  draw(view: View, seconds: number): void {
    const { width, height } = this.#app.screen;
    const theme = THEMES[view.course];
    this.#drawBackdrop(theme, width, height);

    const count = Math.max(1, view.lanes.length);
    const metres = view.width ?? (count > 1 ? 9 : 5);
    const laneGap = count === 1 ? Math.min(70, height * 0.13) : Math.min(64, (height * 0.56) / count);
    const scale = Math.min(width / metres, (height - laneGap * count) / 2.1);
    const top = height - laneGap * count - Math.max(36, height * 0.08);

    if (Number.isFinite(view.focus)) {
      this.#camera = view.jump || !Number.isFinite(this.#camera)
        ? view.focus
        : this.#camera + (view.focus - this.#camera) * (1 - Math.exp(-6 * seconds));
    }
    const camera = Number.isFinite(this.#camera) ? this.#camera : 0;
    // Hills move the picture up and down a little less than they are high.
    const lift = groundHeight(view.terrain, camera) * 0.85;
    const x = (m: number) => width / 2 + (m - camera) * scale;
    const laneY = (lane: number) => (m: number) => top + lane * laneGap - (m - lift) * scale;

    this.#layers[0].x = -((((camera * 14) % BACKDROP) + BACKDROP) % BACKDROP);
    this.#layers[1].x = -((((camera * 34) % BACKDROP) + BACKDROP) % BACKDROP);

    const left = camera - width / 2 / scale - 1;
    const right = camera + width / 2 / scale + 1;
    this.#usedTexts = 0;
    this.#drawTrack(view, theme, { left, right, x, laneY, laneGap, count, height, scale });

    this.#actors.clear();
    view.lanes.forEach((lane, i) => {
      const y = laneY(i + 0.5);
      this.#drawShadow(view.terrain, lane, x, y, scale);
      drawCreature(this.#painter, lane.creature, lane.pose, {
        x, y, scale, efforts: lane.efforts, muscles: view.showMuscles ?? count === 1, mood: lane.mood,
      });
      if (lane.label) this.#drawLabel(lane, x, y, scale, width);
    });
    this.#drawConfetti(seconds, height);
    for (let i = this.#usedTexts; i < this.#texts.children.length; i++) this.#texts.children[i]!.visible = false;
  }

  #drawBackdrop(theme: Theme, width: number, height: number): void {
    const size = `${width}x${height}`;
    if (this.#theme === theme && this.#size === size) return;
    this.#theme = theme;
    this.#size = size;
    this.#sky.clear().rect(0, 0, width, height).fill(theme.sky);
    this.#sky.circle(width * 0.78, height * 0.2, Math.min(width, height) * 0.09).fill(theme.sun);
    // Whole waves per repeat, so the ends meet without a seam.
    const wave = (g: Graphics, base: number, size1: number, waves: [number, number][], color: number) => {
      const points = [0, height];
      for (let px = 0; px <= BACKDROP * 2 + width; px += 20) {
        let py = height * base;
        for (const [k, phase] of waves) py -= (size1 * Math.sin((px / BACKDROP) * Math.PI * 2 * k + phase)) / Math.sqrt(k);
        points.push(px, py);
      }
      points.push(BACKDROP * 2 + width, height);
      g.clear().poly(points).fill(color);
    };
    wave(this.#layers[0], 0.48, height * 0.07, [[2, 0.4], [5, 1.7], [9, 0.2]], theme.far);
    wave(this.#layers[1], 0.62, height * 0.055, [[3, 2.1], [7, 0.6], [11, 1.1]], theme.near);
  }

  #drawTrack(view: View, theme: Theme, o: {
    left: number; right: number; x: (m: number) => number; laneY: (lane: number) => (m: number) => number;
    laneGap: number; count: number; height: number; scale: number;
  }): void {
    const { left, right, x, laneY, laneGap, count, height } = o;
    const { terrain } = view;
    const g = this.#track.clear();

    // The visible part of the surface, as corners.
    const surface: [number, number][] = [[left, groundHeight(terrain, left)]];
    for (let i = 0; i < terrain.x.length; i++) {
      if (terrain.x[i]! > left && terrain.x[i]! < right) surface.push([terrain.x[i]!, terrain.y[i]!]);
    }
    surface.push([right, groundHeight(terrain, right)]);

    for (let lane = 0; lane < count; lane++) {
      const y = laneY(lane);
      const points: number[] = [];
      for (const [mx, my] of surface) points.push(x(mx), y(my));
      for (let i = surface.length - 1; i >= 0; i--) points.push(x(surface[i]![0]), y(surface[i]![1]) + laneGap + 1);
      g.poly(points).fill(lane % 2 ? theme.laneB : theme.laneA);
    }
    // Front face of the ground, below the nearest lane.
    const front = laneY(count);
    const face: number[] = [];
    for (const [mx, my] of surface) face.push(x(mx), front(my));
    face.push(x(right), height, x(left), height);
    g.poly(face).fill(theme.front);

    for (let lane = 0; lane <= count; lane++) {
      const y = laneY(lane);
      surface.forEach(([mx, my], i) => (i === 0 ? g.moveTo(x(mx), y(my)) : g.lineTo(x(mx), y(my))));
      g.stroke({ width: lane === 0 || lane === count ? 2.5 : 1.2, color: theme.edge, alpha: lane === 0 || lane === count ? 1 : 0.6 });
    }

    const stripe = (at: number, color: number, w: number, alpha: number) => {
      const h = groundHeight(terrain, at);
      g.moveTo(x(at), laneY(0)(h)).lineTo(x(at), laneY(count)(h)).stroke({ width: w, color, alpha });
    };
    if (left < 0 && right > 0) stripe(0, theme.edge, 5, 1);
    const every = o.scale > 90 ? 1 : o.scale > 45 ? 2 : 5;
    for (let m = Math.ceil(left / every) * every; m <= right; m += every) {
      const y = front(groundHeight(terrain, m));
      g.rect(x(m) - 1, y, 2, 8).fill(theme.edge);
      if (m >= 0) this.#text(`${m} m`, x(m), y + 12, 12, theme.text, 0.5);
    }
    if (view.finish !== undefined && view.finish > left - 1 && view.finish < right + 1) {
      const h = groundHeight(terrain, view.finish);
      const y0 = laneY(0)(h);
      const y1 = laneY(count)(h);
      const square = 7;
      for (let row = 0; row * square < y1 - y0; row++) {
        for (let col = 0; col < 2; col++) {
          g.rect(x(view.finish) + col * square, y0 + row * square, square, Math.min(square, y1 - y0 - row * square))
            .fill((row + col) % 2 ? 0x2b2b33 : 0xffffff);
        }
      }
    }
  }

  #drawShadow(terrain: Terrain, lane: Lane, x: (m: number) => number, y: (m: number) => number, scale: number): void {
    let lo = Infinity, hi = -Infinity;
    for (let i = 0; i < lane.pose.length; i += 2) {
      lo = Math.min(lo, lane.pose[i]!);
      hi = Math.max(hi, lane.pose[i]!);
    }
    if (!Number.isFinite(lo) || !Number.isFinite(hi)) return;
    const middle = (lo + hi) / 2;
    this.#actors.ellipse(x(middle), y(groundHeight(terrain, middle)) + 2, Math.min(3, (hi - lo) * 0.55) * scale, Math.max(3, 0.05 * scale))
      .fill({ color: 0x1d1a16, alpha: 0.18 });
  }

  #drawLabel(lane: Lane, x: (m: number) => number, y: (m: number) => number, scale: number, width: number): void {
    let high = -Infinity;
    let sum = 0;
    for (let i = 0; i < lane.pose.length; i += 2) {
      sum += lane.pose[i]!;
      high = Math.max(high, lane.pose[i + 1]!);
    }
    if (!Number.isFinite(high) || !Number.isFinite(sum)) return;
    const px = x(sum / (lane.pose.length / 2));
    // Somebody off screen gets a label at the edge that they left by.
    const at = Math.max(8, Math.min(width - 8, px));
    const anchor = px < 8 ? 0 : px > width - 8 ? 1 : 0.5;
    const text = px < 8 ? `‹ ${lane.label}` : px > width - 8 ? `${lane.label} ›` : lane.label!;
    this.#text(text, at, y(high) - 0.16 * scale - 16, 13, 0x23302f, anchor, true);
  }

  #text(value: string, x: number, y: number, size: number, color: number, anchor: number, halo = false): void {
    let text = this.#texts.children[this.#usedTexts] as Text | undefined;
    if (!text) {
      text = new Text({ text: '', style: { fontFamily: 'ui-rounded, "SF Pro Rounded", system-ui, sans-serif', fontSize: 13, fontWeight: '600' } });
      this.#texts.addChild(text);
    }
    this.#usedTexts++;
    if (text.text !== value) text.text = value;
    if (text.style.fontSize !== size) text.style.fontSize = size;
    if (text.style.fill !== color) text.style.fill = color;
    const wantsHalo = halo ? 3 : 0;
    if (((text.style.stroke as { width?: number } | null)?.width ?? 0) !== wantsHalo) {
      text.style.stroke = { color: 0xffffff, width: wantsHalo, join: 'round' };
    }
    text.anchor.set(anchor, 0);
    text.position.set(Math.round(x), Math.round(y));
    text.visible = true;
  }

  #drawConfetti(seconds: number, height: number): void {
    if (this.#confetti.length === 0) return;
    for (const c of this.#confetti) {
      c.vy += 700 * seconds;
      c.vx *= 1 - 1.2 * seconds;
      c.x += c.vx * seconds;
      c.y += c.vy * seconds;
      c.life -= seconds;
      this.#actors.rect(c.x, c.y, 7, 4 + 3 * Math.sin(c.life * 14)).fill({ color: c.color, alpha: Math.min(1, c.life) });
    }
    this.#confetti = this.#confetti.filter((c) => c.life > 0 && c.y < height + 20);
  }
}
