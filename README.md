# Creature racing lab

Design a creature from limbs, joints and muscles. It teaches itself to move through thousands of attempts. Then race it against others.

**Play it:** https://asherhawk-school.github.io/creature-racing-lab/

Everything runs in your browser. There is no server, and your creatures are saved on your own computer.

**Play without the website:** use the download link at the bottom of the game's first page. The whole game is one file, so you can double-click it, even with no internet. The website also keeps working offline after your first visit. The file and the website save separately. To move a creature, press **Share** on one and **Add from a code** on the other.

## What you can do

- **Build** a body by dragging parts together, or start from one of six: a dog, biped, worm, frog, crab, and Gerald, who is a terrible design on purpose.
- **Train** it and watch it go from flopping to running. A small neural network controls the muscles, and an evolution strategy improves it on every core of your computer.
- **Race** up to eight creatures on five courses: flat, hills, stairs, ice and hurdles.
- **Compete** in knockout tournaments and leagues.
- **Share** a creature as a short code. It is built to race exactly the same on a friend's computer.

New here? Press **Show me how** on the first page for a short tour that ends in your first race.

## Run it yourself

You need [Node.js](https://nodejs.org/) 24 or newer.

```bash
npm install
npm run dev
```

Then open http://localhost:5190. `npm run test:quick` runs the main tests in under a minute, and `npm test` runs all of them. `npm run build` puts the finished game in `dist/index.html`.

It is written in TypeScript with [Rapier](https://rapier.rs/) for physics, [PixiJS](https://pixijs.com/) for graphics, and Vite. The learning code is written by hand. Physics and learning never touch the graphics, so they also run by themselves in Node.

- [creature-racing-plan.md](creature-racing-plan.md): the full plan, stage by stage
- [PROGRESS.md](PROGRESS.md): results for every stage, decisions, and known limits
