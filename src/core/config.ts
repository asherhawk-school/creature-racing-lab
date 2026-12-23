/**
 * Every tuning number in the game lives here.
 * Units: metres, kilograms, seconds, newtons. Angles are degrees in creature
 * files and radians inside the simulation.
 */
export const CONFIG = {
  physics: {
    /**
     * Raise this whenever a change alters how creatures move (the recorded codes
     * in the tests change). Creature codes carry it, so that two friends know
     * whether their races can match.
     */
    version: 1,
    /** Physics steps per simulated second. */
    stepsPerSecond: 120,
    /** How often a brain (or a slider) may change the muscles. */
    decisionsPerSecond: 30,
    gravity: -9.81,
    /** Rapier solver passes per step. More is stiffer but slower. */
    solverIterations: 4,
    /** Cheaper passes inside each of those. They keep joints within their stops. */
    innerIterations: 4,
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

  course: {
    /** Level ground after the start line, in metres. */
    startPlatform: 1.5,
    /** Distance between ground corners on hills and bumps. */
    spacing: 0.5,
    /** Sizes at full difficulty, in metres. A normal race uses 70% of these. */
    hillHeight: 0.6,
    stairRise: 0.17,
    stairRun: 0.5,
    hurdleHeight: 0.28,
    hurdleWidth: 0.12,
    hurdleGap: 5,
    hardFlatBumps: 0.04,
    /** Grip on ice at difficulty 0, 0.1, 0.2 and so on, up to 1. A race uses 0.7. */
    iceGrip: [1, 0.7, 0.5, 0.35, 0.25, 0.2, 0.15, 0.1, 0.09, 0.08, 0.07],
    /** A race is called off after this many seconds, plus some per metre. */
    baseSeconds: 20,
    secondsPerMetre: 1,
  },

  brain: {
    hidden: 16,
    /** Weights are stored as one byte each, from -maxWeight to maxWeight. */
    maxWeight: 3,
    /** Range of the built-in clock, in beats per second. */
    minClock: 0.5,
    maxClock: 3.5,
    /** How far ahead of the body it sees the ground, in metres. */
    lookAhead: [0.25, 0.5, 0.9, 1.4, 2.0],
    /** Divides each sense so that normal values are around 1. */
    scale: { jointSpeed: 10, height: 0.5, speed: 3, ground: 0.3 },
  },

  attempt: {
    seconds: 10,
    /** Stop when it makes no progress for this long, in seconds. */
    stuckSeconds: 3,
    /** Progress smaller than this does not count, in metres. */
    stuckDistance: 0.25,
    /** Points for staying upright the whole time, before the bonus fades. */
    uprightBonus: 3,
    /** Generations until the upright bonus is gone. */
    uprightFade: 40,
    /** Points lost per unit of (energy used / body weight lifted one metre). */
    energyCost: 0.03,
    /** The body counts as upright within this tilt, in radians. */
    uprightTilt: 0.7,
  },

  learning: {
    population: 64,
    /** First step size of the search, in weight units. */
    firstStep: 0.5,
    /** Smaller first step, and first difficulty, when a trained brain learns more. */
    nextStep: 0.15,
    nextDifficulty: 0.2,
    /**
     * The ground gets harder once the middle attempt gets this share of the
     * furthest it has ever been, within these limits in metres. Below half of
     * that the ground gets easier again, or there would be nothing to learn from.
     */
    readyShare: 0.6,
    minReady: 4,
    maxReady: 10,
    difficultyStep: 0.03,
    /** Random bumps added to training ground, in metres. */
    roughness: 0.015,
    /** Tracks used to check a new champion. */
    checkTracks: 3,
    /** At half the physics step a champion must keep this share of its distance. */
    halfStepShare: 0.5,
    /** Below this distance it is only stumbling, which is not cheating. */
    halfStepFrom: 5,
  },

  race: {
    maxLanes: 8,
    /** A creature is out after this long without getting any further. */
    giveUpSeconds: 8,
    progress: 0.1,
    /** Head hits closer together than this count as one fall, in seconds. */
    fallGap: 1.5,
    /** How long a creature keeps running past the finish line. */
    runOnSeconds: 2.5,
  },

  health: {
    /** A joint pulled further apart than this counts as broken, in metres. */
    maxJointGap: 0.05,
    /** Any limb moving faster than this is a physics glitch, in m/s. */
    maxLimbSpeed: 40,
  },
} as const;
