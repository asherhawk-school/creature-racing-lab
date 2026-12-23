import { expect, test } from 'vitest';
import { atan2, cos, sin, wrapAngle } from '../src/core/dmath.ts';

test('sin and cos match the built-in versions', () => {
  for (let x = -20; x <= 20; x += 0.0137) {
    expect(Math.abs(sin(x) - Math.sin(x))).toBeLessThan(1e-11);
    expect(Math.abs(cos(x) - Math.cos(x))).toBeLessThan(1e-11);
  }
});

test('atan2 matches the built-in version in every direction', () => {
  for (let a = -3.14; a <= 3.14; a += 0.0071) {
    const y = 2.5 * Math.sin(a);
    const x = 2.5 * Math.cos(a);
    expect(Math.abs(atan2(y, x) - Math.atan2(y, x))).toBeLessThan(1e-11);
  }
  expect(atan2(0, 0)).toBe(0);
  expect(atan2(0, -1)).toBeCloseTo(Math.PI, 12);
  expect(atan2(-1, 0)).toBeCloseTo(-Math.PI / 2, 12);
});

test('wrapAngle keeps angles within half a turn', () => {
  expect(wrapAngle(3 * Math.PI + 0.1)).toBeCloseTo(-Math.PI + 0.1, 12);
  expect(wrapAngle(-0.5)).toBe(-0.5);
});
