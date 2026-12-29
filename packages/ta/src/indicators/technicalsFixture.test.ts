// Shared hand fixture of the Technicals tests: 20 daily bars (UTC, from
// Monday 2024-01-01) whose open is the previous close. The expected values in
// the tests are the ones TradingView's documented formulas give on these bars.
export type FixtureBar = {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

const DAY = 86_400_000;
const START = Date.UTC(2024, 0, 1);

export const CLOSES = [
  10, 11, 13, 12, 15, 14, 16, 18, 17, 19, 18, 16, 15, 17, 20, 21, 19, 18, 22,
  23,
];

export const VOLUMES = [
  100, 200, 150, 300, 250, 100, 400, 350, 200, 300, 150, 250, 180, 220, 400,
  500, 260, 240, 380, 420,
];

export const BARS: readonly FixtureBar[] = CLOSES.map((close, index) => {
  const open = index === 0 ? 9.5 : (CLOSES[index - 1] ?? close);
  return {
    timestamp: START + index * DAY,
    open,
    high: Math.max(open, close) + 0.5 + (index % 3) * 0.25,
    low: Math.min(open, close) - 0.5 - (index % 2) * 0.25,
    close,
    volume: VOLUMES[index] ?? 0,
  };
});

/** Values rounded to 8 decimals (`undefined` stays `undefined`). */
export const round = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(8))
  );

export const U = undefined;

/**
 * A daily wave of `count` bars (from Monday 2024-01-01) with clear swing
 * highs and lows: close = 100 + 10 × sin(2πi / 12) + 0.3i rounded to 0.5,
 * open = the previous close, wicks 1 to 1.5 beyond the body.
 */
export function waveBars(count: number): FixtureBar[] {
  const closes = Array.from(
    { length: count },
    (_, index) =>
      Math.round(
        (100 + 10 * Math.sin((index * 2 * Math.PI) / 12) + 0.3 * index) * 2
      ) / 2
  );
  return closes.map((close, index) => {
    const open = index === 0 ? 99.5 : (closes[index - 1] ?? close);
    return {
      timestamp: START + index * DAY,
      open,
      high: Math.max(open, close) + 1 + (index % 3) * 0.25,
      low: Math.min(open, close) - 1 - (index % 2) * 0.25,
      close,
      volume: 100 + ((index * 37) % 200),
    };
  });
}

/** The first 48 bars of the wave: four swing highs and four swing lows. */
export const WAVE_BARS: readonly FixtureBar[] = waveBars(48);
