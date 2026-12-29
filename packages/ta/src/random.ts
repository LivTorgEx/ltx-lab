/**
 * Deterministic random numbers, shared by the backtest forecast generator and
 * the chart's drawings that synthesize bars.
 *
 * - `mulberry32(seed)` is the mulberry32 generator: a 32-bit state stepped
 *   with integer additions, `Math.imul` and unsigned shifts, giving uniform
 *   numbers in [0, 1). The same seed gives the same numbers on every
 *   JavaScript engine.
 * - `irwinHallNormal(next)` is an approximately standard normal number: the
 *   sum of 12 uniforms minus 6 (Irwin–Hall). It always lies within ±6.
 */

/** A source of uniform numbers in [0, 1). */
export type UniformSource = () => number;

/** The mulberry32 generator seeded with the uint32 `seed`. */
export function mulberry32(seed: number): UniformSource {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), state | 1);
    mixed ^= mixed + Math.imul(mixed ^ (mixed >>> 7), mixed | 61);
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

/** Uniforms summed per normal number. */
const IRWIN_HALL_TERMS = 12;

/** An approximately standard normal number from 12 uniforms of `next`. */
export function irwinHallNormal(next: UniformSource): number {
  let sum = 0;
  for (let term = 0; term < IRWIN_HALL_TERMS; term += 1) {
    sum += next();
  }
  return sum - 6;
}
