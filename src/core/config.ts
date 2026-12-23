/**
 * Every tuning number in the game lives here.
 * Units: metres, kilograms, seconds, newtons. Angles are degrees in creature
 * files and radians inside the simulation.
 */
export const CONFIG = {
  physics: {
    /** Physics steps per simulated second. */
    stepsPerSecond: 120,
    /** How often a brain (or a slider) may change the muscles. */
    decisionsPerSecond: 30,
    gravity: -9.81,
    /** Rapier solver passes per step. More is stiffer but slower. */
    solverIterations: 4,
  },

  ground: {
    friction: 1.0,
  },

  limb: {
    minCount: 2,
    maxCount: 12,
    minLength: 0.1,
    maxLength: 1.5,
    minThickness: 0.04,
    maxThickness: 0.4,
    /** kg per square metre of side view, used when a limb has no "weight". */
    density: 100,
    /** A custom weight must stay within these multiples of the default one. */
    minWeightFactor: 0.5,
    maxWeightFactor: 2,
    friction: 0.6,
  },

  joint: {
    /** Widest bend allowed either way from the drawn pose, in degrees. */
    maxAngle: 150,
    /** Smallest total range of motion, in degrees. */
    minRange: 5,
    /** Two limbs may not turn against each other faster than this, in rad/s. */
    maxSpeed: 20,
    /** Gentle resistance to turning, as torque per rad/s (N·m·s). */
    friction: 0.3,
    /** How far outside a limb's edge a joint or muscle point may sit. */
    attachTolerance: 0.01,
  },

  muscle: {
    minCount: 1,
    maxCount: 16,
    /** Target length range, as a fraction of resting length. */
    minContraction: 0.6,
    maxExtension: 1.3,
    minRestLength: 0.05,
    minStrength: 20,
    maxStrength: 1500,
    /** A muscle has no force left once it moves this fast, in m/s. */
    maxSpeed: 2.5,
    /** Full force is reached at this length error (fraction of resting length). */
    fullForceError: 0.08,
    /** Damping, as seconds of look-ahead on the length error. */
    dampingTime: 0.03,
  },

  footPad: {
    maxCount: 4,
    /** Pad radius compared with the limb's half thickness. */
    radiusFactor: 1.25,
    weight: 0.3,
    friction: 1.3,
  },

  /** Every creature shares the same totals. */
  budget: {
    /** Limbs plus foot pads, in kg. */
    weight: 60,
    /** Sum of all muscle strengths, in newtons. */
    strength: 6000,
  },

  spawn: {
    /** Gap between the lowest point of the creature and the ground. */
    clearance: 0.02,
  },

  health: {
    /** A joint pulled further apart than this counts as broken, in metres. */
    maxJointGap: 0.05,
    /** Any limb moving faster than this is a physics glitch, in m/s. */
    maxLimbSpeed: 40,
  },
} as const;
