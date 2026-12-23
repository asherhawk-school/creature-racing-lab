# Creature racing lab: build plan

**Goal:** Design a creature from limbs, joints, and muscles. An AI learns to control its body through thousands of attempts. Then race it against others.
**Type:** Browser game. Everything runs on the player's computer, with no server.

**First prompt for Claude Code:**
> Read creature-racing-plan.md. Build stage 1 only. Run the tests, commit, tell me how to try it, then stop.

## Rules for building
- One stage at a time. Do not start the next until every "Done when" item passes.
- Commit after each working feature. Keep a `PROGRESS.md` with what is done, what is next, and known bugs.
- Physics and learning must run without graphics, so they can be tested fast.
- Put all tuning numbers in one config file.

## Tech
| Part | Choice |
|---|---|
| Language and build | TypeScript, Vite |
| Physics | Rapier 2D, the deterministic version (`@dimforge/rapier2d-deterministic`) |
| Graphics | PixiJS |
| Learning | Written by hand, running in Web Workers, one per CPU core |
| Saves | IndexedDB |
| Tests | Vitest |

**Why 2D:** side-view creatures learn far faster than 3D ones, so you can watch progress in minutes. The look can still have depth, with shadows and layered backgrounds. 3D could be a sequel.

**Why deterministic:** the same creature on the same course must run the same way on your computer and your friend's. Otherwise shared races would not match.

## Core design

### Building a creature
| Part | What it does | Limit |
|---|---|---|
| Limb | A solid piece with length, thickness, and weight | 2 to 12 |
| Joint | Connects two limbs, with a minimum and maximum angle | Every limb must connect |
| Muscle | Attaches to two limbs and pulls or pushes along that line | 1 to 16 |
| Foot pad | More grip, a little more weight | Up to 4 |

- Where a muscle attaches matters. Farther from the joint gives more strength but less speed.
- Every creature has the same total budget for weight and muscle power, so a huge creature is not automatically better.
- The editor snaps parts together, can mirror left and right, has undo, and has a "drop test" that shows the body falling limp.
- Include 6 starter creatures: biped, dog, worm, frog, crab, and one terrible design as a joke.

### The brain
A small neural network makes a choice 30 times per second.

**It senses:** each joint's angle and speed, body tilt, height and speed, which feet touch the ground, a repeating clock, and 5 points of ground height ahead.
**It controls:** the target length of each muscle, from 60% to 130% of resting length.

One hidden layer of 16 neurons is enough. A creature with 28 inputs and 8 muscles has 600 numbers to learn, which is small enough to train quickly and share in a code.

### Learning
Use an evolution strategy (sep-CMA-ES). It is simple, works well for small brains, and uses every CPU core.

1. Make 64 slightly different brains.
2. Each one gets a 10-second attempt.
3. Score them all.
4. Move toward what worked, and repeat.

100 generations is 6,400 attempts.

**Score for one attempt:**
- Plus distance moved forward
- Plus a small bonus for staying upright early on, which fades out later
- Minus a little for wasted energy, so it does not just twitch
- Stop early if the head hits the ground or it makes no progress for 3 seconds

**Learning in steps:** flat ground first, then gentle bumps, then the harder courses. Randomize the terrain slightly on every attempt so the creature learns to walk instead of memorizing one track.

### Cheating
Evolution will find every physics bug. Expect creatures that vibrate across the floor or launch themselves with a glitch. Handle it this way:
- Limit muscle force, muscle speed, and joint speed
- Fail any attempt with impossible speeds or limbs pulled apart
- Check the winner at half the physics step size. If it only works at one step size, it is using a bug
- Keep a "Hall of Cheaters" screen with the funny ones

### Courses
| Course | Challenge |
|---|---|
| Flat | Pure speed, 100 m |
| Hills | Power uphill, control downhill |
| Stairs | Lifting feet high |
| Ice | Very low grip, about a tenth of normal |
| Hurdles | Jumping at the right time |

## Stages

### Stage 1: Physics and body
- Limbs, joints, muscles, and ground
- Load creatures from a simple JSON format
- Sliders to move muscles by hand
- Run without graphics from a test

**Done when:** a creature stays in one piece for 10 minutes of random muscle movement, the same inputs always give the same final position, and one CPU core simulates at least 50 times faster than real time.

### Stage 2: Learning (prove the idea works)
- The brain, the evolution strategy, and workers
- A basic training screen with the score graph
- Train a hand-made dog and biped before any editor exists

**Done when:** the dog travels at least 20 m in 10 seconds after training, and three different random seeds all learn to move. Record how long training takes on your computer.

This is the riskiest stage. If nothing learns, fix it here before going further.

### Stage 3: Creature editor
- Drag and drop building with all the limits
- Drop test, mirror, undo, starter creatures
- Clear warnings, such as "This leg has no muscle"

**Done when:** a friend can build a creature and start training it in under 3 minutes.

### Stage 4: Watching it learn
- Watch the current best live while training continues in the background
- Speed control from 1x to "as fast as possible"
- A side-by-side replay of generation 1, 10, 50, and now
- A family tree of big improvements
- A simple view of the brain, with neurons lighting up
- Pause, resume, and save training

**Done when:** you can clearly see it go from flopping to running, and closing the tab loses at most one generation.

### Stage 5: Courses
- The five courses, each with a practice mode and a harder version
- Choose which course to train on
- A chart showing how good the creature is at each one

**Done when:** at least one starter creature can finish every course, and the best creature is different on at least three of them.

### Stage 6: Racing
- Up to 8 creatures side by side, each in its own lane with its own physics, so nobody can trip anyone
- Countdown, camera that follows the lead, live positions, photo finish, slow-motion replay
- Commentary text that reacts, such as "Gerald has fallen again"
- Built-in rivals at easy, medium, and hard

**Done when:** 8 creatures race at 60 fps, and replaying the same race gives exactly the same result.

### Stage 7: Tournaments and sharing
- Knockout tournament and a league with points across all five courses
- Creature codes that hold the body, the brain, a name, and a physics version
- Store brain numbers as one byte each, and always race with that same rounded version, so your friend sees exactly what you see
- Codes should be about 1,000 characters, short enough to paste in a message
- Check every code carefully before loading it. Reject anything over the building limits

**Done when:** a code made on one computer races identically on another, and random or edited codes never crash the game.

### Stage 8: Polish
- Eyes, colors, patterns, and hats that do not change the physics
- Sounds, celebrations, sad falls
- A short tutorial that ends with a first race
- Stats, records, and personal bests

**Done when:** a new player gets from opening the page to their first race in 10 minutes.

## Risks
| Risk | Plan |
|---|---|
| Creatures never learn | Prove it in stage 2 with simple bodies first |
| Training is slow | Workers on every core, end bad attempts early, small brains |
| Physics glitches win races | Limits, half-step check, automatic cheating tests |
| Shared races do not match | Deterministic physics, rounded brains, version number in codes |
| One body shape always wins | Shared budget and five very different courses |

## If you run short on usage
Stages 1, 2, 3, and 6 make a complete game. Add sharing next, because racing friends is the best part.
