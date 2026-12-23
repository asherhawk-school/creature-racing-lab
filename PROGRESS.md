# Progress

## Done

### Stage 1: Physics and body
| "Done when" | Result | Test |
|---|---|---|
| Stays in one piece for 10 minutes of random muscles | Passes for the dog, biped, worm, and the largest legal creature, in two styles of shaking | `tests/endurance/` |
| Same inputs, same final position | Identical bit for bit, also in Chrome and in Safari's JavaScript engine | `tests/determinism.test.ts` |
| At least 50x real time on one core | 126x to 183x on an Apple M1 that was busy with other work | `tests/speed.test.ts` |

- Creature files are JSON. See `src/creatures/dog.json` for an example and `src/core/creature.ts` for the rules.
- The screen has a slider per muscle, random muscles, and loading a file by button or by dropping it on the page.

## Next
Stage 2: the brain, the evolution strategy, workers, and a basic training screen.

- The creature format has no way to mark the head yet. Stage 2 needs one to stop an attempt when the head hits the ground.
- The simulation does not report which feet touch the ground yet. The brain needs it.
- Run the physics at half the step size to catch cheaters: pass `stepsPerSecond: 240` to `Simulation`.

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Starts the game on http://localhost:5190 |
| `npm test` | Every test. Takes a few minutes, because of the 10-minute runs |
| `npm run test:quick` | Everything except the long runs and the speed test, about 10 seconds |
| `npm run bench` | Prints how fast the physics runs |

## Decisions
- **Physics package:** `@dimforge/rapier2d-deterministic-compat`. It is the same engine as in the plan, with the WebAssembly packed inside the script, so it also loads in tests and workers without extra setup.
- **No `Math.sin` and friends in `src/core/`:** browsers may round them differently, which would make shared races drift apart. Use `dmath.ts`. A test checks this.
- **Muscles run inside Rapier's solver** as motors with a force limit. A first version pushed the limbs from outside, and muscle strength then depended on the order of the muscles.
- **Muscles never aim past a joint's stop.** Otherwise a strong muscle strains against the stop and bends a light limb far past it (43 degrees on the biped's ankle).
- **4 solver passes, 120 steps per second.** 6 passes roughly halve the joint gaps but cost speed.
- **Limbs of one creature pass through each other**, so left and right legs can overlap in side view.
- **Muscle power budget:** the sum of all muscle strengths. Every muscle has the same top speed, so this is also the total power.

## Known bugs and limits
- 300 random legal bodies were shaken for 20 seconds each and none broke. The widest joint gap was 28 mm (seed 26), against a limit of 50 mm. If good creatures ever get failed for this, raise `solverIterations`.
- The rule about never aiming past a stop only covers a muscle whose two limbs share a joint. A muscle that skips over a limb can still strain against a stop.
- Joints can pass their stop by up to about 14 degrees for an instant when a limb slams into it.
- The recorded results in `tests/__snapshots__/` change whenever the physics or a built-in creature changes. Check that the change was meant, then run `npx vitest run --project quick -u`.
