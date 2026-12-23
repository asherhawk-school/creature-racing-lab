# Progress

All eight stages are built. Numbers were measured on an Apple M1 with 8 cores that was busy with other work.

## Done

### Stage 1: Physics and body
| "Done when" | Result | Check |
|---|---|---|
| Stays in one piece for 10 minutes of random muscles | Passes for the dog, biped, worm, and the largest legal creature, in two styles of shaking | `tests/endurance/` |
| Same inputs, same final position | Identical bit for bit in Chrome's and Safari's JavaScript engines | `tests/determinism.test.ts` |
| At least 50x real time on one core | 53x (dog) to 146x (worm), and 61x for the largest legal creature, while other programs used most of the CPU. 103x to 263x when it was quiet | `tests/speed.test.ts` |

### Stage 2: Learning
| "Done when" | Result | Check |
|---|---|---|
| The dog travels at least 20 m in 10 s | 28.6 m after 120 generations | `scripts/trainStarter.ts` |
| Three seeds all learn to move | 28.6, 24.5 and 30.2 m with seeds 1, 2 and 3 | same |
| Training time recorded | In the game: 54 generations and 14.0 m in 1 min 52 s, using all cores. In the background with 2 workers on a very busy computer: 120 generations in 24 to 30 minutes | same |

### Stage 3: Creature editor
| "Done when" | Result |
|---|---|
| A friend can build and start training in under 3 minutes | 24 s from an empty page, but driven by Claude. **No friend has tried it yet** |

### Stage 4: Watching it learn
| "Done when" | Result |
|---|---|
| You can see it go from flopping to running | Live view, then-and-now replay (generation 1, 10, 50, now), score graph, family tree, brain view |
| Closing the tab loses at most one generation | Reloaded during generation 21. It came back at 20, with nothing else lost |

### Stage 5: Courses
| "Done when" | Result | Check |
|---|---|---|
| One starter can finish every course | The crab does, on the normal level: flat 42.9 s, hills 40.3 s, stairs 53.9 s, ice 23.5 s, hurdles 66.3 s | `tests/rivals.test.ts` |
| The best creature differs on at least three | Three winners: dog on flat (31.5 s), frog on hills (30.1 s), crab on stairs, ice and hurdles | `tests/rivals.test.ts` |

Fine print:
- The hills were made steeper (0.6 to 0.85 m) to separate the bodies. On the old hills the crab won almost everything.
- Training on the new hills was 220 generations each for the crab and dog, and 150 for the frog, which had more practice on the old hills. Every saved brain was then raced.
- The frog's hill win is for the official hills, which are always the same. Before the last 120 generations the crab did better over six other pieces of hilly ground.
- No starter finishes the hard version of hills, stairs or hurdles yet. That is left for players.

### Stage 6: Racing
| "Done when" | Result | Check |
|---|---|---|
| 8 creatures race at 60 fps | 59 to 60 frames per second on a very busy computer. A frame takes 6 ms of work (9 ms for the slowest 5%), and 60 fps allows 16.7 ms | measured in the browser |
| Replaying a race gives the same result | Identical bit for bit with 8 creatures | `tests/race.test.ts` |

### Stage 7: Tournaments and sharing
| "Done when" | Result | Check |
|---|---|---|
| A code races identically on another computer | The same codes raced identically in Chrome's engine, in Safari's engine, and in the Intel version of Safari's engine (emulated). On a second computer (GitHub's, with Linux and a different kind of processor), the recorded physics of all six starters and the ground of every course match exactly. **A shared code has not been raced on a friend's computer yet** | `tests/code.test.ts` |
| Random or edited codes never crash the game | 40,000 bad codes, including ones with a repaired checksum | `tests/code.test.ts` |

Codes are 693 to 1,245 characters for the six starters.

### Stage 8: Polish
| "Done when" | Result |
|---|---|
| From opening the page to the first race in 10 minutes | 18 s with the tour, but driven by Claude. **No new player has tried it yet** |

## Commands
| Command | What it does |
|---|---|
| `npm run dev` | Starts the game on http://localhost:5190 |
| `npm test` | Every test. Takes a few minutes, because of the 10-minute runs |
| `npm run test:quick` | Everything except the long runs and the speed test |
| `npm run bench` | Prints how fast the physics runs |
| `node scripts/trainStarter.ts Dog 4 120` | Trains a starter on every course with 4 workers. Results go to `runs/` |
| `node scripts/pickRivals.ts 4 10 --write` | Races the saved brains and writes the rivals to `src/creatures/trained.json`. Remembers old races in `runs/races.json` |

## Where things are
| Folder | What is in it |
|---|---|
| `src/core/` | Physics, brains, courses, races, codes, cup rules. No graphics and no `Math.sin` |
| `src/learn/` | The evolution strategy, the trainer, and the worker pool |
| `src/ui/` | Drawing, charts, sounds, page parts |
| `src/app/` | Screens, saves, background training, rivals, commentary, the tour |
| `src/core/config.ts` | Every tuning number |

## Decisions
- **Physics package:** `@dimforge/rapier2d-deterministic-compat`. It is the same engine as in the plan, with the WebAssembly packed inside the script, so it also loads in tests and workers without extra setup.
- **No `Math.sin` and friends in `src/core/`:** browsers may round them differently, which would make shared races drift apart. Use `dmath.ts`. A test checks this.
- **Muscles run inside Rapier's solver** as motors with a force limit. A first version pushed the limbs from outside, and muscle strength then depended on the order of the muscles.
- **Joints are created after muscles**, with 4 cheap inner passes per solver pass. The solver works in order, so joints get the last word. Before this, strong muscles bent the crab's leg 60 degrees past its stop.
- **Muscles never aim past a joint's stop.** Otherwise a strong muscle strains against the stop.
- **Bodies snap to whole centimetres**, so a creature code holds them exactly.
- **Brains are one byte per number everywhere**, in training as well as in races. What you train is exactly what your friend gets.
- **Limbs of one creature pass through each other**, so left and right legs can overlap in side view.
- **Muscle power budget:** the sum of all muscle strengths. Every muscle has the same top speed, so this is also the total power.
- **Training ground adapts both ways.** It starts easy, gets harder while most of a generation copes, and gets easier when they do not. Before this, the frog got stuck on hurdles that were too high to learn from.
- **Rivals are picked by real races**, not by their training score, on both the practice and the normal course. A brain that is quick for 10 seconds can still fall over at 50 m.
- **The finished game is one file.** `scripts/oneFile.ts` packs the scripts, styles and training workers into `dist/index.html`, so it opens with a double click. Tried straight from a folder with no internet in Chrome (every page, and reopening it) and in Safari's engine (training, saving and a race). Both gave the same race times. Firefox was not tried.
- **The website keeps a copy of itself** (`public/sw.js`), so it opens offline after one visit. Online it always loads the newest version.
- **Physics version:** raise `CONFIG.physics.version` whenever a change alters how creatures move. Codes carry it, and the game warns about codes from another version.

## Known bugs and limits
- A limb that slams into its stop can pass it by about 7 degrees for an instant.
- The recorded results in `tests/__snapshots__/` change whenever the physics or a starter changes. Check that the change was meant, raise the physics version, retrain the rivals, then run `npx vitest run --project quick -u`.
