import { Application, Container, Graphics, Text } from 'pixi.js';
import { limbWeight } from '../core/creature.ts';
import { footPadRadius } from '../core/simulation.ts';
import type { Simulation } from '../core/simulation.ts';

const COLORS = {
  sky: 0xdcebe8,
  ground: 0x8fae8b,
  groundEdge: 0x5f8263,
  mark: 0x4a6a4f,
  outline: 0x3a2a22,
  limb: 0xe8a86a,
  farLimb: 0xb97f4c,
  pad: 0x4a3a33,
  joint: 0xfff6e6,
  rest: 0x8a6f63,
  pull: 0xc8402f,
  push: 0x2b6cb0,
  highlight: 0xffe34d,
};

/** How much ground is visible, in metres. */
const VIEW_WIDTH = 5;
const VIEW_HEIGHT = 2.9;
/** Share of the picture above the ground line. */
const GROUND_LINE = 0.76;

/** Blends two colors. t = 0 gives a, t = 1 gives b. */
function mix(a: number, b: number, t: number): number {
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const from = (a >> shift) & 255;
    const to = (b >> shift) & 255;
    out |= Math.round(from + (to - from) * t) << shift;
  }
  return out;
}

/** Draws a simulation. It only reads from it and never changes it. */
export class Stage {
  /** Index of a muscle to point out, or -1. */
  highlight = -1;

  readonly #app = new Application();
  readonly #ground = new Graphics();
  readonly #creature = new Graphics();
  readonly #labels = new Container();
  #cameraX: number | null = null;

  async start(parent: HTMLElement): Promise<void> {
    await this.#app.init({
      background: COLORS.sky,
      resizeTo: parent,
      antialias: true,
      autoDensity: true,
      resolution: window.devicePixelRatio || 1,
    });
    parent.append(this.#app.canvas);
    this.#app.stage.addChild(this.#ground, this.#labels, this.#creature);
  }

  onFrame(callback: (seconds: number) => void): void {
    this.#app.ticker.add((ticker) => callback(ticker.elapsedMS / 1000));
  }

  /** Jump straight to the creature next time, instead of gliding there. */
  resetCamera(): void {
    this.#cameraX = null;
  }

  draw(sim: Simulation, seconds: number): void {
    const { width, height } = this.#app.screen;
    const scale = Math.min(width / VIEW_WIDTH, height / VIEW_HEIGHT);
    const centreX = sim.centre().x;
    // A broken simulation can report nonsense. Keep the last good view then.
    if (Number.isFinite(centreX)) {
      this.#cameraX = this.#cameraX === null
        ? centreX
        : this.#cameraX + (centreX - this.#cameraX) * (1 - Math.exp(-5 * seconds));
    }
    const cameraX = this.#cameraX ?? 0;
    const x = (metres: number) => width / 2 + (metres - cameraX) * scale;
    const y = (metres: number) => height * GROUND_LINE - metres * scale;

    this.#drawGround(cameraX, width, height, scale, x, y);
    this.#drawCreature(sim, scale, x, y);
  }

  #drawGround(
    cameraX: number, width: number, height: number, scale: number,
    x: (m: number) => number, y: (m: number) => number,
  ): void {
    const g = this.#ground.clear();
    g.rect(0, y(0), width, height - y(0)).fill(COLORS.ground);
    g.rect(0, y(0), width, 3).fill(COLORS.groundEdge);

    const half = width / 2 / scale;
    const first = Math.floor(cameraX - half);
    const last = Math.ceil(cameraX + half);
    let used = 0;
    for (let metre = first; metre <= last; metre++) {
      g.rect(x(metre) - 1, y(0), 2, 14).fill(COLORS.mark);
      g.rect(x(metre + 0.5) - 1, y(0), 2, 7).fill(COLORS.mark);
      let label = this.#labels.children[used] as Text | undefined;
      if (!label) {
        label = new Text({ style: { fontFamily: 'ui-rounded, system-ui, sans-serif', fontSize: 13, fill: COLORS.mark } });
        label.anchor.set(0.5, 0);
        this.#labels.addChild(label);
      }
      label.text = `${metre} m`;
      label.position.set(x(metre), y(0) + 18);
      label.visible = true;
      used++;
    }
    for (let i = used; i < this.#labels.children.length; i++) this.#labels.children[i]!.visible = false;
  }

  #drawCreature(
    sim: Simulation, scale: number, x: (m: number) => number, y: (m: number) => number,
  ): void {
    const g = this.#creature.clear();
    const { limbs, muscles, joints, footPads } = sim.creature;

    // Limbs listed before the heaviest one are behind it, so they are darker.
    let heaviest = 0;
    limbs.forEach((limb, i) => {
      if (limbWeight(limb) > limbWeight(limbs[heaviest]!)) heaviest = i;
    });

    limbs.forEach((limb, i) => {
      const p = sim.limbPose(i);
      for (const pad of footPads) {
        if (pad.limb !== limb.id) continue;
        const [px, py] = pad.end === 'from' ? [p.fromX, p.fromY] : [p.toX, p.toY];
        g.circle(x(px), y(py), footPadRadius(limb.thickness) * scale).fill(COLORS.pad);
      }
      const line = (thickness: number, color: number) =>
        g.moveTo(x(p.fromX), y(p.fromY)).lineTo(x(p.toX), y(p.toY))
          .stroke({ width: thickness, color, cap: 'round' });
      const thickness = limb.thickness * scale;
      line(thickness, COLORS.outline);
      line(Math.max(1, thickness - 4), i < heaviest ? COLORS.farLimb : COLORS.limb);
    });

    muscles.forEach((muscle, i) => {
      const p = sim.musclePose(i);
      const effort = Math.min(1, Math.abs(p.effort));
      const color = mix(COLORS.rest, p.effort < 0 ? COLORS.pull : COLORS.push, Math.sqrt(effort));
      const width = (0.018 + muscle.strength * 0.000024) * scale;
      const line = (w: number, c: number) =>
        g.moveTo(x(p.ax), y(p.ay)).lineTo(x(p.bx), y(p.by)).stroke({ width: w, color: c, cap: 'round' });
      if (i === this.highlight) line(width + 0.05 * scale, COLORS.highlight);
      line(width, color);
    });

    joints.forEach((_, i) => {
      const p = sim.jointPosition(i);
      g.circle(x(p.x), y(p.y), 0.024 * scale).fill(COLORS.joint).stroke({ width: 1.5, color: COLORS.outline });
    });
  }
}
