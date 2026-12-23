import RAPIER from '@dimforge/rapier2d-deterministic-compat';
import type {
  ColliderDesc, PrismaticImpulseJoint, RevoluteImpulseJoint, RigidBody, Shape, World,
} from '@dimforge/rapier2d-deterministic-compat';
import { CONFIG } from './config.ts';
import { PI, atan2, clamp, cos, length, sin, wrapAngle } from './dmath.ts';
import { limbLength, limbWeight, muscleRestLength } from './creature.ts';
import type { Creature, Joint, Muscle, Point } from './creature.ts';
import { FLAT_GROUND, groundHeight } from './terrain.ts';
import type { Terrain } from './terrain.ts';

let ready: Promise<void> | null = null;

/** Loads the physics engine. Call once before creating a simulation. */
export function initPhysics(): Promise<void> {
  ready ??= RAPIER.init();
  return ready;
}

/** Numbers per limb in the state array. */
const STRIDE = 8;
// Offsets within one limb's state: centre of mass, angle, velocity, spin, and
// the sine and cosine of the angle.
const X = 0, Y = 1, ANGLE = 2, VX = 3, VY = 4, SPIN = 5, SIN = 6, COS = 7;

const DEGREES = PI / 180;

/** A foot this close to the ground counts as touching it, in metres. */
const TOUCH_MARGIN = 0.015;

/** How deep the ground goes below its lowest corner, in metres. */
const GROUND_DEPTH = 3;

/** Creature parts touch the ground but not each other. */
const GROUND_GROUPS = 0x0001_0002;
const CREATURE_GROUPS = 0x0002_0001;

/** A point fixed to a limb, stored relative to the limb's centre of mass. */
interface Anchor {
  /** Index of the limb's first number in the state array. */
  body: number;
  x: number;
  y: number;
}

interface JointState {
  a: Anchor;
  b: Anchor;
  /** Combined inverse inertia of the two limbs. */
  invInertia: number;
}

interface Reach {
  min: number;
  max: number;
}

interface MuscleState {
  a: Anchor;
  b: Anchor;
  motor: PrismaticImpulseJoint;
  restLength: number;
  /** Shortest and longest the muscle can get before its joint hits a stop. */
  reach: Reach;
  strength: number;
  /** Newtons per metre of length error, and per m/s of length change. */
  stiffness: number;
  damping: number;
  /** Target length as a fraction of resting length. */
  target: number;
  /** The length it is really aiming for, in metres. */
  targetLength: number;
  /** Estimated force right now, in newtons. Positive pushes, negative pulls. */
  force: number;
}

export interface LimbPose {
  /** World position of the limb's "from" and "to" ends. */
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
}

export interface MusclePose {
  ax: number;
  ay: number;
  bx: number;
  by: number;
  /** Current length as a fraction of resting length. */
  stretch: number;
  /** Force as a fraction of full strength, from -1 (pulling) to 1 (pushing). */
  effort: number;
}

export interface Health {
  /** Widest gap at any joint, in metres. */
  jointGap: number;
  /** Speed of the fastest limb, in m/s. */
  limbSpeed: number;
  /** False once a limb has come loose, moved impossibly fast, or gone missing. */
  ok: boolean;
}

/**
 * One creature on its own piece of ground, with no graphics.
 *
 * The same creature and the same setMuscle calls always give the same result,
 * bit for bit. To keep that true, use dmath.ts here, never Math.sin and friends.
 */
export class Simulation {
  readonly creature: Creature;
  readonly terrain: Terrain;
  readonly stepSeconds: number;
  stepCount = 0;
  /** Work done by all muscles so far, in joules. */
  energy = 0;

  readonly #world: World;
  readonly #bodies: RigidBody[] = [];
  readonly #joints: JointState[] = [];
  readonly #muscles: MuscleState[] = [];
  readonly #state: Float64Array;
  readonly #invMass: Float64Array;
  readonly #invInertia: Float64Array;
  readonly #ends: { from: Anchor; to: Anchor }[] = [];
  readonly #pads: { at: Anchor; radius: number }[] = [];
  readonly #head: number;
  /** Without any muscle force, for the editor's drop test. */
  readonly #limp: boolean;
  readonly #scratch = { x: 0, y: 0 };

  /** The creature must come from parseCreature, which checks all the limits. */
  constructor(creature: Creature, options: { stepsPerSecond?: number; terrain?: Terrain; limp?: boolean } = {}) {
    this.creature = creature;
    this.terrain = options.terrain ?? FLAT_GROUND;
    this.#limp = options.limp ?? false;
    this.stepSeconds = 1 / (options.stepsPerSecond ?? CONFIG.physics.stepsPerSecond);

    this.#head = creature.limbs.findIndex((limb) => limb.id === creature.head);

    const count = creature.limbs.length;
    this.#state = new Float64Array(count * STRIDE);
    this.#invMass = new Float64Array(count);
    this.#invInertia = new Float64Array(count);

    this.#world = new RAPIER.World({ x: 0, y: CONFIG.physics.gravity });
    this.#world.timestep = this.stepSeconds;
    this.#world.numSolverIterations = CONFIG.physics.solverIterations;
    this.#world.numInternalPgsIterations = CONFIG.physics.innerIterations;

    this.#world.createCollider(
      groundShape(this.terrain)
        .setFriction(this.terrain.friction)
        .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
        .setCollisionGroups(GROUND_GROUPS),
    );

    this.#build();
    this.#readState();
  }

  #build(): void {
    const { creature } = this;
    // Start with the front of the creature on the start line, x = 0.
    const shift = -frontPoint(creature);
    const lift = CONFIG.spawn.clearance - lowestPoint(creature) + groundHeight(this.terrain, 0);
    const indexOf = new Map(creature.limbs.map((limb, i) => [limb.id, i]));
    const centres: Point[] = [];

    for (const limb of creature.limbs) {
      const cx = (limb.from[0] + limb.to[0]) / 2;
      const cy = (limb.from[1] + limb.to[1]) / 2;
      centres.push([cx, cy]);

      // Bodies start at angle zero in the drawn pose, so a joint's angle is
      // simply the difference between its two limbs' angles.
      const body = this.#world.createRigidBody(
        RAPIER.RigidBodyDesc.dynamic().setTranslation(cx + shift, cy + lift).setCanSleep(false),
      );
      // Rapier capsules stand upright, so turn them to follow the limb.
      const angle = atan2(limb.to[1] - limb.from[1], limb.to[0] - limb.from[0]) - PI / 2;
      this.#world.createCollider(
        RAPIER.ColliderDesc.capsule(limbLength(limb) / 2, limb.thickness / 2)
          .setRotation(angle)
          .setMass(limbWeight(limb))
          .setFriction(CONFIG.limb.friction)
          .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
          .setCollisionGroups(CREATURE_GROUPS),
        body,
      );
      this.#bodies.push(body);
    }

    for (const pad of creature.footPads) {
      const i = indexOf.get(pad.limb)!;
      const limb = creature.limbs[i]!;
      const end = limb[pad.end];
      this.#world.createCollider(
        RAPIER.ColliderDesc.ball(footPadRadius(limb.thickness))
          .setTranslation(end[0] - centres[i]![0], end[1] - centres[i]![1])
          .setMass(CONFIG.footPad.weight)
          .setFriction(CONFIG.footPad.friction)
          .setFrictionCombineRule(RAPIER.CoefficientCombineRule.Multiply)
          .setCollisionGroups(CREATURE_GROUPS),
        this.#bodies[i]!,
      );
    }

    // Foot pads shift the centre of mass, so ask Rapier where it ended up.
    const centresOfMass = this.#bodies.map((body, i) => {
      body.recomputeMassPropertiesFromColliders();
      this.#invMass[i] = body.invMass();
      this.#invInertia[i] = body.invPrincipalInertia();
      const com = body.localCom();
      return [centres[i]![0] + com.x, centres[i]![1] + com.y] as const;
    });
    const anchor = (i: number, p: Point): Anchor => ({
      body: i * STRIDE,
      x: p[0] - centresOfMass[i]![0],
      y: p[1] - centresOfMass[i]![1],
    });

    for (const [i, limb] of creature.limbs.entries()) {
      this.#ends.push({ from: anchor(i, limb.from), to: anchor(i, limb.to) });
    }

    for (const pad of creature.footPads) {
      const i = indexOf.get(pad.limb)!;
      const limb = creature.limbs[i]!;
      this.#pads.push({ at: anchor(i, limb[pad.end]), radius: footPadRadius(limb.thickness) });
    }

    // The solver gives the last word to whatever was made last. Joints come after
    // muscles, so that a strong muscle cannot bend a joint past its stop.
    for (const muscle of creature.muscles) {
      const a = indexOf.get(muscle.a)!;
      const b = indexOf.get(muscle.b)!;
      const restLength = muscleRestLength(muscle);
      const stiffness = muscle.strength / (restLength * CONFIG.muscle.fullForceError);
      const damping = stiffness * CONFIG.muscle.dampingTime;
      const spring = this.#world.createImpulseJoint(
        RAPIER.JointData.spring(
          restLength, stiffness, damping,
          { x: muscle.aAt[0] - centres[a]![0], y: muscle.aAt[1] - centres[a]![1] },
          { x: muscle.bAt[0] - centres[b]![0], y: muscle.bAt[1] - centres[b]![1] },
        ),
        this.#bodies[a]!, this.#bodies[b]!, true,
      );
      // A spring joint is a motor along the line between its ends, but Rapier's
      // spring class has no way to change it. The prismatic class drives the
      // same motor, so use that as a handle to the spring.
      const motor = new RAPIER.PrismaticImpulseJoint(
        this.#world.impulseJoints.raw, this.#world.bodies, spring.handle,
      );
      motor.configureMotorModel(RAPIER.MotorModel.ForceBased);
      motor.setMotorMaxForce(muscle.strength);
      this.#muscles.push({
        a: anchor(a, muscle.aAt), b: anchor(b, muscle.bAt),
        motor, restLength, reach: muscleReach(creature, muscle), strength: muscle.strength, stiffness, damping,
        target: 1, targetLength: restLength, force: 0,
      });
    }

    for (const joint of creature.joints) {
      const a = indexOf.get(joint.a)!;
      const b = indexOf.get(joint.b)!;
      const data = RAPIER.JointData.revolute(
        { x: joint.at[0] - centres[a]![0], y: joint.at[1] - centres[a]![1] },
        { x: joint.at[0] - centres[b]![0], y: joint.at[1] - centres[b]![1] },
      );
      const made = this.#world.createImpulseJoint(data, this.#bodies[a]!, this.#bodies[b]!, true);
      made.setContactsEnabled(false);
      const hinge = made as RevoluteImpulseJoint;
      hinge.setLimits(joint.min * DEGREES, joint.max * DEGREES);
      hinge.configureMotorModel(RAPIER.MotorModel.ForceBased);
      hinge.configureMotorVelocity(0, CONFIG.joint.friction);
      this.#joints.push({
        a: anchor(a, joint.at),
        b: anchor(b, joint.at),
        invInertia: this.#invInertia[a]! + this.#invInertia[b]!,
      });
    }
  }

  /**
   * Sets a muscle's target length as a fraction of its resting length.
   * Values outside the allowed range are clamped.
   *
   * A muscle also never aims for a length its joint cannot reach. Without that,
   * a strong muscle would strain against the stop for ever and bend the joint
   * far past its limit.
   */
  setMuscle(index: number, target: number): void {
    const muscle = this.#muscles[index];
    if (!muscle) throw new RangeError(`There is no muscle ${index}.`);
    if (!Number.isFinite(target)) throw new RangeError('A muscle target must be a normal number.');
    muscle.target = clamp(target, CONFIG.muscle.minContraction, CONFIG.muscle.maxExtension);
    muscle.targetLength = clamp(
      muscle.restLength * muscle.target, muscle.reach.min, muscle.reach.max,
    );
    muscle.motor.configureMotorPosition(
      muscle.targetLength, muscle.stiffness, muscle.damping,
    );
  }

  /** Target length of a muscle, as a fraction of its resting length. */
  muscleTarget(index: number): number {
    return this.#muscles[index]!.target;
  }

  get muscleCount(): number {
    return this.#muscles.length;
  }

  get seconds(): number {
    return this.stepCount * this.stepSeconds;
  }

  /** Moves the simulation forward by one physics step. */
  step(): void {
    for (const muscle of this.#muscles) this.#limitMuscle(muscle);
    this.#limitJointSpeeds();
    this.#world.step();
    this.#readState();
    this.stepCount++;
  }

  /**
   * A muscle is a damped spring aiming for its target length. Rapier solves it
   * together with the joints and the ground, which keeps it stable and equally
   * strong at any step size. This sets how much force it may use right now.
   */
  #limitMuscle(muscle: MuscleState): void {
    const s = this.#state;
    const a = muscle.a.body;
    const b = muscle.b.body;

    // Offsets from each limb's centre of mass to the muscle's ends.
    const rax = s[a + COS]! * muscle.a.x - s[a + SIN]! * muscle.a.y;
    const ray = s[a + SIN]! * muscle.a.x + s[a + COS]! * muscle.a.y;
    const rbx = s[b + COS]! * muscle.b.x - s[b + SIN]! * muscle.b.y;
    const rby = s[b + SIN]! * muscle.b.x + s[b + COS]! * muscle.b.y;
    const dx = s[b + X]! + rbx - s[a + X]! - rax;
    const dy = s[b + Y]! + rby - s[a + Y]! - ray;
    const len = Math.sqrt(dx * dx + dy * dy);

    /** How fast the muscle is getting longer. */
    let speed = 0;
    if (len > 1e-6) {
      const vx = s[b + VX]! - s[b + SPIN]! * rby - s[a + VX]! + s[a + SPIN]! * ray;
      const vy = s[b + VY]! + s[b + SPIN]! * rbx - s[a + VY]! - s[a + SPIN]! * rax;
      speed = (vx * dx + vy * dy) / len;
    }

    const wanted =
      -muscle.stiffness * (len - muscle.targetLength) - muscle.damping * speed;
    // Force fades to nothing as the muscle nears top speed in the direction it
    // is driving. Resisting motion is always allowed at full strength.
    const driving = wanted * speed > 0;
    const fade = driving ? Math.max(0, 1 - Math.abs(speed) / CONFIG.muscle.maxSpeed) : 1;
    const limit = this.#limp ? 0 : muscle.strength * fade;
    muscle.motor.setMotorMaxForce(limit);
    muscle.force = clamp(wanted, -limit, limit);
    this.energy += Math.abs(muscle.force * speed) * this.stepSeconds;
  }

  /** Stops two joined limbs from turning against each other too fast. */
  #limitJointSpeeds(): void {
    const s = this.#state;
    const max = CONFIG.joint.maxSpeed;
    let changed = false;
    for (const { a, b, invInertia } of this.#joints) {
      const spin = s[b.body + SPIN]! - s[a.body + SPIN]!;
      if (Math.abs(spin) <= max) continue;
      const impulse = (clamp(spin, -max, max) - spin) / invInertia;
      s[a.body + SPIN]! -= impulse * this.#invInertia[a.body / STRIDE]!;
      s[b.body + SPIN]! += impulse * this.#invInertia[b.body / STRIDE]!;
      changed = true;
    }
    if (!changed) return;
    for (let i = 0; i < this.#bodies.length; i++) {
      this.#bodies[i]!.setAngvel(s[i * STRIDE + SPIN]!, true);
    }
  }

  #readState(): void {
    const s = this.#state;
    const v = this.#scratch;
    for (let i = 0; i < this.#bodies.length; i++) {
      const body = this.#bodies[i]!;
      const o = i * STRIDE;
      const angle = body.rotation();
      body.worldCom(v);
      s[o + X] = v.x;
      s[o + Y] = v.y;
      s[o + ANGLE] = angle;
      s[o + SIN] = sin(angle);
      s[o + COS] = cos(angle);
      body.linvel(v);
      s[o + VX] = v.x;
      s[o + VY] = v.y;
      s[o + SPIN] = body.angvel();
    }
  }

  #worldX(p: Anchor): number {
    const s = this.#state;
    return s[p.body + X]! + s[p.body + COS]! * p.x - s[p.body + SIN]! * p.y;
  }

  #worldY(p: Anchor): number {
    const s = this.#state;
    return s[p.body + Y]! + s[p.body + SIN]! * p.x + s[p.body + COS]! * p.y;
  }

  limbPose(index: number): LimbPose {
    const { from, to } = this.#ends[index]!;
    return {
      fromX: this.#worldX(from), fromY: this.#worldY(from),
      toX: this.#worldX(to), toY: this.#worldY(to),
    };
  }

  musclePose(index: number): MusclePose {
    const m = this.#muscles[index]!;
    const ax = this.#worldX(m.a);
    const ay = this.#worldY(m.a);
    const bx = this.#worldX(m.b);
    const by = this.#worldY(m.b);
    const len = Math.sqrt((bx - ax) * (bx - ax) + (by - ay) * (by - ay));
    return { ax, ay, bx, by, stretch: len / m.restLength, effort: m.force / m.strength };
  }

  /** World position of a joint. */
  jointPosition(index: number): { x: number; y: number } {
    const { a } = this.#joints[index]!;
    return { x: this.#worldX(a), y: this.#worldY(a) };
  }

  /** Angle of a joint in radians. Zero is the drawn pose. */
  jointAngle(index: number): number {
    const { a, b } = this.#joints[index]!;
    return wrapAngle(this.#state[b.body + ANGLE]! - this.#state[a.body + ANGLE]!);
  }

  /** Turning speed of a joint in rad/s. */
  jointSpeed(index: number): number {
    const { a, b } = this.#joints[index]!;
    return this.#state[b.body + SPIN]! - this.#state[a.body + SPIN]!;
  }

  /** How far a limb has turned from the drawn pose, in radians. */
  limbAngle(index: number): number {
    return this.#state[index * STRIDE + ANGLE]!;
  }

  /** Position and speed of one limb's centre of mass. */
  limbMotion(index: number): { x: number; y: number; vx: number; vy: number } {
    const s = this.#state;
    const o = index * STRIDE;
    return { x: s[o + X]!, y: s[o + Y]!, vx: s[o + VX]!, vy: s[o + VY]! };
  }

  /** True while a foot pad rests on the ground. */
  padTouches(index: number): boolean {
    const pad = this.#pads[index]!;
    return this.#touches(pad.at, pad.radius);
  }

  /** True while the head touches the ground. Creatures without a head never do. */
  headTouches(): boolean {
    if (this.#head < 0) return false;
    const { from, to } = this.#ends[this.#head]!;
    const radius = this.creature.limbs[this.#head]!.thickness / 2;
    return this.#touches(from, radius) || this.#touches(to, radius);
  }

  #touches(p: Anchor, radius: number): boolean {
    const x = this.#worldX(p);
    const y = this.#worldY(p);
    return y - radius - groundHeight(this.terrain, x) < TOUCH_MARGIN;
  }

  /** Position of the creature's front, which is what crosses the finish line. */
  front(): number {
    let front = -Infinity;
    for (let i = 0; i < this.#ends.length; i++) {
      const { from, to } = this.#ends[i]!;
      const x = Math.max(this.#worldX(from), this.#worldX(to)) + this.creature.limbs[i]!.thickness / 2;
      if (x > front) front = x;
    }
    return front;
  }

  /** Centre of mass of the whole creature. */
  centre(): { x: number; y: number } {
    let x = 0, y = 0, mass = 0;
    for (let i = 0; i < this.#bodies.length; i++) {
      const m = 1 / this.#invMass[i]!;
      x += m * this.#state[i * STRIDE + X]!;
      y += m * this.#state[i * STRIDE + Y]!;
      mass += m;
    }
    return { x: x / mass, y: y / mass };
  }

  health(): Health {
    const s = this.#state;
    let gap2 = 0;
    for (const { a, b } of this.#joints) {
      const dx = this.#worldX(b) - this.#worldX(a);
      const dy = this.#worldY(b) - this.#worldY(a);
      const d2 = dx * dx + dy * dy;
      // Written so that NaN also counts as the worst gap so far.
      if (!(d2 <= gap2)) gap2 = d2;
    }
    let speed2 = 0;
    for (let o = 0; o < s.length; o += STRIDE) {
      const v2 = s[o + VX]! * s[o + VX]! + s[o + VY]! * s[o + VY]!;
      if (!(v2 <= speed2)) speed2 = v2;
    }
    const jointGap = Math.sqrt(gap2);
    const limbSpeed = Math.sqrt(speed2);
    return {
      jointGap,
      limbSpeed,
      ok: jointGap <= CONFIG.health.maxJointGap && limbSpeed <= CONFIG.health.maxLimbSpeed,
    };
  }

  /**
   * A short code for the exact position and speed of every limb. Two runs match
   * only if every bit matches.
   */
  fingerprint(): string {
    const s = this.#state;
    const values = new Float32Array(this.#bodies.length * 6);
    for (let i = 0; i < this.#bodies.length; i++) {
      for (let k = 0; k < 6; k++) values[i * 6 + k] = s[i * STRIDE + k]!;
    }
    let hash = 0x811c9dc5;
    for (const byte of new Uint8Array(values.buffer)) hash = Math.imul(hash ^ byte, 0x01000193);
    return (hash >>> 0).toString(16).padStart(8, '0');
  }

  /** Releases the physics memory. The simulation cannot be used afterwards. */
  free(): void {
    this.#world.free();
  }
}

export function footPadRadius(thickness: number): number {
  return (thickness / 2) * CONFIG.footPad.radiusFactor;
}

/**
 * How short and how long a muscle can get while the joint it crosses turns
 * through its whole range. A muscle that crosses several joints has no simple
 * limit, so it gets none.
 */
function muscleReach(creature: Creature, muscle: Muscle): Reach {
  const crosses = (j: Joint) =>
    (j.a === muscle.a && j.b === muscle.b) || (j.a === muscle.b && j.b === muscle.a);
  const joint = creature.joints.find(crosses);
  if (!joint) return { min: 0, max: Infinity };

  // Hold joint limb a still and swing limb b's end of the muscle around the joint.
  const flipped = joint.a !== muscle.a;
  const still = flipped ? muscle.bAt : muscle.aAt;
  const swinging = flipped ? muscle.aAt : muscle.bAt;
  const sx = still[0] - joint.at[0];
  const sy = still[1] - joint.at[1];
  const wx = swinging[0] - joint.at[0];
  const wy = swinging[1] - joint.at[1];
  const lengthAt = (angle: number) =>
    length(cos(angle) * wx - sin(angle) * wy - sx, sin(angle) * wx + cos(angle) * wy - sy);

  const min = joint.min * DEGREES;
  const max = joint.max * DEGREES;
  const lengths = [lengthAt(min), lengthAt(max)];
  // The muscle is shortest or longest where both ends line up with the joint,
  // which may happen partway through the range.
  const lineUp = atan2(sy, sx) - atan2(wy, wx);
  for (const angle of [wrapAngle(lineUp), wrapAngle(lineUp + PI)]) {
    if (angle > min && angle < max) lengths.push(lengthAt(angle));
  }
  return { min: Math.min(...lengths), max: Math.max(...lengths) };
}

/** Solid ground: one block under each stretch between two corners. */
function groundShape(terrain: Terrain): ColliderDesc {
  const { x, y } = terrain;
  if (x.length < 2) return RAPIER.ColliderDesc.halfspace({ x: 0, y: 1 });
  const bottom = Math.min(...y) - GROUND_DEPTH;
  const blocks: Shape[] = [];
  const places: { x: number; y: number }[] = [];
  for (let i = 0; i + 1 < x.length; i++) {
    const width = x[i + 1]! - x[i]!;
    if (width <= 0) continue; // A wall. The blocks on both sides already make it.
    blocks.push(new RAPIER.ConvexPolygon(new Float32Array([
      0, bottom, width, bottom, width, y[i + 1]!, 0, y[i]!,
    ]), true));
    places.push({ x: x[i]!, y: 0 });
  }
  return RAPIER.ColliderDesc.compound(
    blocks, places, places.map(() => 0), RAPIER.CompoundFlags.FIX_INTERNAL_EDGES,
  );
}

function frontPoint(creature: Creature): number {
  let front = -Infinity;
  for (const limb of creature.limbs) {
    front = Math.max(front, Math.max(limb.from[0], limb.to[0]) + limb.thickness / 2);
  }
  return front;
}

function lowestPoint(creature: Creature): number {
  let low = Infinity;
  for (const limb of creature.limbs) {
    low = Math.min(low, Math.min(limb.from[1], limb.to[1]) - limb.thickness / 2);
  }
  for (const pad of creature.footPads) {
    const limb = creature.limbs.find((l) => l.id === pad.limb)!;
    low = Math.min(low, limb[pad.end][1] - footPadRadius(limb.thickness));
  }
  return low;
}
