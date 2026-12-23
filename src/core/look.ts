/** How a creature looks. None of this touches the physics. */
export interface Look {
  color: number;
  pattern: number;
  eyes: number;
  hat: number;
}

export const COLORS = ['Apricot', 'Moss', 'Sky', 'Plum', 'Coral', 'Butter', 'Slate', 'Mint', 'Rose', 'Cocoa'] as const;
export const PATTERNS = ['Plain', 'Stripes', 'Spots', 'Socks'] as const;
export const EYES = ['Bright', 'Sleepy', 'Fierce', 'Googly', 'Cyclops'] as const;
export const HATS = ['None', 'Top hat', 'Party hat', 'Crown', 'Beanie', 'Propeller', 'Headband', 'Chef hat'] as const;

export const LOOK_PARTS = { color: COLORS, pattern: PATTERNS, eyes: EYES, hat: HATS } as const;
export const DEFAULT_LOOK: Look = { color: 0, pattern: 0, eyes: 0, hat: 0 };

/** Accepts anything and returns a legal look. Unknown parts become the default. */
export function cleanLook(data: unknown): Look {
  const from = (typeof data === 'object' && data !== null ? data : {}) as Record<string, unknown>;
  const look = { ...DEFAULT_LOOK };
  for (const part of Object.keys(LOOK_PARTS) as (keyof Look)[]) {
    const value = from[part];
    if (Number.isInteger(value) && (value as number) >= 0 && (value as number) < LOOK_PARTS[part].length) {
      look[part] = value as number;
    }
  }
  return look;
}
