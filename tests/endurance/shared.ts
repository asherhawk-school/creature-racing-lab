import { beforeAll, expect, test } from 'vitest';
import { CONFIG } from '../../src/core/config.ts';
import type { Creature } from '../../src/core/creature.ts';
import { initPhysics } from '../../src/core/simulation.ts';
import { shake } from '../helpers.ts';

const TEN_MINUTES = 600;

/**
 * Stage 1, "stays in one piece for 10 minutes of random muscle movement".
 * Each creature has its own file, so the long runs share the CPU cores.
 */
export function enduranceTests(creature: Creature): void {
  beforeAll(initPhysics);

  test.for([
    { style: 'wild shaking (new random targets 30 times a second)', maxHold: 1 },
    { style: 'big slow slams (each target held up to half a second)', maxHold: 15 },
  ])(`${creature.name}: 10 minutes of $style`, { timeout: 300_000 }, ({ maxHold }) => {
    const result = shake(creature, TEN_MINUTES, { seed: 7, maxHold });
    expect(result.worstGap).toBeLessThanOrEqual(CONFIG.health.maxJointGap);
    expect(result.worstSpeed).toBeLessThanOrEqual(CONFIG.health.maxLimbSpeed);
    expect(result.alwaysOk).toBe(true);
  });
}
