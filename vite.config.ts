import { defineConfig } from 'vitest/config';
import { oneFile } from './scripts/oneFile.ts';

export default defineConfig({
  // Relative paths, so the built game works from any folder.
  base: './',
  server: { port: 5190 },
  plugins: [oneFile()],
  build: { target: 'es2023', chunkSizeWarningLimit: 9000, modulePreload: false, rolldownOptions: { output: { codeSplitting: false } } },
  test: {
    maxWorkers: 4,
    projects: [
      {
        test: {
          name: 'quick',
          testTimeout: 60_000,
          include: ['tests/*.test.ts'],
          exclude: ['tests/speed.test.ts'],
          sequence: { groupOrder: 0 },
        },
      },
      {
        // Ten simulated minutes per creature, one file each so they run in parallel.
        test: {
          name: 'endurance',
          include: ['tests/endurance/*.test.ts'],
          sequence: { groupOrder: 1 },
        },
      },
      {
        // Runs last and alone, so the other tests cannot slow it down.
        test: {
          name: 'speed',
          include: ['tests/speed.test.ts'],
          sequence: { groupOrder: 2 },
        },
      },
    ],
  },
});
