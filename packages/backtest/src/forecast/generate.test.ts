import assert from "node:assert/strict";
import { test } from "node:test";

import { AverageTrueRange } from "@ltx-lab/ta";
import {
  DEFAULT_FORECAST_SWING_SIZE,
  FORECAST_STEP_MS,
  FORECAST_SWING_SIZES,
  FORECAST_VOLATILITY_SCALES,
  forecastSpecError,
  forecastSwingSizeChoice,
  forecastVolatilityChoice,
  forecastWavePivots,
  generateForecast,
} from "./generate";
import type { Candle } from "@ltx-lab/ta";
import type { BacktestForecastSpec, ForecastErrorReason } from "../protocol";
import type { ForecastInput } from "./generate";

const MINUTE = FORECAST_STEP_MS;
/** T0: 30 Sep 2025 12:00 UTC. */
const T0 = Date.UTC(2025, 8, 30, 12);
const P0 = 100;

function near(actual: number, expected: number, label: string): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `${label}: expected ${expected}, got ${actual}`
  );
}

/**
 * `count` closed 1m bars ending with the bar at T0: flat at P0 with a range
 * of 1 (true range 1, so ATR 1) and volumes 1…`count`.
 */
function flatHistory(count: number): Candle[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: T0 - (count - 1 - index) * MINUTE,
    open: P0,
    high: P0 + 0.5,
    low: P0 - 0.5,
    close: P0,
    volume: index + 1,
    qty_buy: (index + 1) / 2,
    qty_sell: (index + 1) / 2,
  }));
}

function input(parts: Partial<ForecastInput> = {}): ForecastInput {
  return {
    origin: { time: T0, price: P0 },
    anchors: [
      { time: T0 + 30 * MINUTE, price: 110 },
      { time: T0 + 90 * MINUTE, price: 95 },
      { time: T0 + 120 * MINUTE, price: 105 },
    ],
    volatilityScale: 2,
    swings: 0,
    swingSize: 25,
    history: flatHistory(120),
    ...parts,
  };
}

function generated(forecast: ForecastInput): {
  candles: Candle[];
  atr: number;
} {
  const outcome = generateForecast(forecast);
  if (!outcome.ok) {
    throw new Error(`generation failed: ${JSON.stringify(outcome.error)}`);
  }
  return outcome;
}

function assertValidBars(candles: readonly Candle[]): void {
  for (const candle of candles) {
    const bodyLow = Math.min(candle.open, candle.close);
    const bodyHigh = Math.max(candle.open, candle.close);
    assert.ok(
      candle.low > 0 && candle.low <= bodyLow && bodyHigh <= candle.high,
      `bar ${candle.timestamp}: ${JSON.stringify(candle)}`
    );
    assert.ok(Number.isFinite(candle.high), `bar ${candle.timestamp}`);
  }
}

test("the same input gives the same bars; another volatility gives other bars", () => {
  const first = generated(input());
  const again = generated(input());
  assert.deepEqual(again, first);
  const other = generated(input({ volatilityScale: 4 }));
  assert.notDeepEqual(
    other.candles.map((candle) => candle.close),
    first.candles.map((candle) => candle.close)
  );
});

test("bars sit on the 1m grid from T0 + 1m, chain their opens and close at the anchors", () => {
  const forecast = input();
  const { candles } = generated(forecast);
  assert.equal(candles.length, 120);
  for (const [index, candle] of candles.entries()) {
    assert.equal(candle.timestamp, T0 + (index + 1) * MINUTE);
    const previous = candles[index - 1];
    assert.equal(candle.open, previous === undefined ? P0 : previous.close);
  }
  for (const anchor of forecast.anchors) {
    const bar = candles.find((candle) => candle.timestamp === anchor.time);
    assert.ok(bar !== undefined);
    assert.equal(bar.close, anchor.price);
  }
  assertValidBars(candles);
});

test("ATR(14) over the last 100 history bars scales the noise; volume is their median", () => {
  // Older bars with a wide range do not count: only the last 100 do.
  const wide = flatHistory(130).map((candle, index) =>
    index < 30 ? { ...candle, high: P0 + 20, low: P0 - 20 } : candle
  );
  const { candles, atr } = generated(input({ history: wide }));
  const expected = new AverageTrueRange(14);
  let value = 0;
  for (const candle of wide.slice(-100)) {
    value = expected.next(candle);
  }
  assert.equal(atr, value);
  assert.ok(Math.abs(atr - 1) < 1e-12, `ATR ${atr}`);
  // Volumes 31…130: median (80 + 81) / 2, split half buy, half sell.
  for (const candle of candles) {
    assert.equal(candle.volume, 80.5);
    assert.equal(candle.qty_buy, 40.25);
    assert.equal(candle.qty_sell, 40.25);
  }
});

/** The drawn line of the default path at bar `k` after T0. */
function lineAt(k: number): number {
  return k <= 30
    ? P0 + ((110 - P0) * k) / 30
    : k <= 90
      ? 110 + ((95 - 110) * (k - 30)) / 60
      : 95 + ((105 - 95) * (k - 90)) / 30;
}

test("scale 0 puts every close on the drawn line, with no wicks", () => {
  const { candles } = generated(input({ volatilityScale: 0 }));
  for (const [index, candle] of candles.entries()) {
    const k = index + 1;
    assert.ok(Math.abs(candle.close - lineAt(k)) < 1e-9, `bar ${k}`);
    assert.equal(candle.high, Math.max(candle.open, candle.close));
    assert.equal(candle.low, Math.min(candle.open, candle.close));
  }
});

test("each 5-wave group goes with the line on waves 1, 3, 5 and back by the swing size of the wave before on 2 and 4", () => {
  // 100 → 110 over 30 bars, 2 groups: each group moves 5; waves 1, 3 and 5 go up
  // 5 / (3 − 2 · 0.25) = 2, waves 2 and 4 go back 25 % of 2 = 0.5.
  assert.deepEqual(forecastWavePivots(100, 110, 30, 2, 25), [
    { step: 3, price: 102 },
    { step: 6, price: 101.5 },
    { step: 9, price: 103.5 },
    { step: 12, price: 103 },
    { step: 15, price: 105 },
    { step: 18, price: 107 },
    { step: 21, price: 106.5 },
    { step: 24, price: 108.5 },
    { step: 27, price: 108 },
    { step: 30, price: 110 },
  ]);
  // Where the line goes down, waves 1, 3 and 5 go down and 2 and 4 back up: 110 → 95 in one
  // group at 50 %, waves of 15 / 2 = 7.5 down and 3.75 up.
  assert.deepEqual(forecastWavePivots(110, 95, 60, 1, 50), [
    { step: 12, price: 102.5 },
    { step: 24, price: 106.25 },
    { step: 36, price: 98.75 },
    { step: 48, price: 102.5 },
    { step: 60, price: 95 },
  ]);
  // Swings 0: the straight line to the point.
  assert.deepEqual(forecastWavePivots(100, 110, 30, 0, 25), [
    { step: 30, price: 110 },
  ]);
});

test("every wave end stays between its group's start and end price, for every swing size", () => {
  for (const swingSize of FORECAST_SWING_SIZES) {
    for (const [from, to] of [
      [100, 130],
      [130, 100],
    ] as const) {
      const pivots = forecastWavePivots(from, to, 400, 4, swingSize);
      assert.equal(pivots.length, 20, `${swingSize} %`);
      for (const [index, pivot] of pivots.entries()) {
        const group = Math.floor(index / 5);
        const low = Math.min(
          from + (to - from) * (group / 4),
          from + (to - from) * ((group + 1) / 4)
        );
        const high = Math.max(
          from + (to - from) * (group / 4),
          from + (to - from) * ((group + 1) / 4)
        );
        assert.ok(
          pivot.price >= low - 1e-9 && pivot.price <= high + 1e-9,
          `${swingSize} % wave ${index + 1}`
        );
      }
      assert.deepEqual(pivots[pivots.length - 1], { step: 400, price: to });
    }
  }
});

test("each pullback goes back the swing size of the wave right before it, and each group ends on the line", () => {
  for (const swingSize of FORECAST_SWING_SIZES) {
    for (const [from, to] of [
      [100, 130],
      [130, 100],
    ] as const) {
      const pivots = forecastWavePivots(from, to, 400, 4, swingSize);
      const prices = [from, ...pivots.map((pivot) => pivot.price)];
      for (let group = 0; group < 4; group += 1) {
        const move = (wave: number): number =>
          (prices[group * 5 + wave] ?? Number.NaN) -
          (prices[group * 5 + wave - 1] ?? Number.NaN);
        const label = `${swingSize} % ${from} → ${to} group ${group + 1}`;
        // 75 %: wave 2 goes back 0.75 × wave 1, wave 4 goes back 0.75 × wave 3.
        near(move(2) / move(1), -swingSize / 100, label);
        near(move(4) / move(3), -swingSize / 100, label);
        near(move(3), move(1), label);
        near(move(5), move(1), label);
        near(
          prices[group * 5 + 5] ?? Number.NaN,
          from + ((to - from) * (group + 1)) / 4,
          label
        );
      }
      assert.deepEqual(pivots[pivots.length - 1], { step: 400, price: to });
    }
  }
});

test("with fewer bars than waves the last wave end of a bar counts and none lies at T0", () => {
  // 5 waves on 3 bars: waves 1 and 2 end at bar 1, waves 3 and 4 at bar 2.
  assert.deepEqual(forecastWavePivots(100, 110, 3, 1, 25), [
    { step: 1, price: 103 },
    { step: 2, price: 106 },
    { step: 3, price: 110 },
  ]);
  // 10 waves on 1 bar: only the point.
  assert.deepEqual(forecastWavePivots(100, 110, 1, 2, 75), [
    { step: 1, price: 110 },
  ]);
});

/**
 * The wave rule read wave by wave: wave w (1…5S − 1) ends at step
 * round(w · count / 5S), the last wave of a step counts, none ends at step 0
 * or replaces the point, and the point ends the segment.
 */
function wavePivotsByWave(
  from: number,
  to: number,
  count: number,
  swings: number,
  swingSize: BacktestForecastSpec["swingSize"]
): { step: number; price: number }[] {
  const waves = 5 * swings;
  const byStep = new Map<number, number>();
  for (let wave = 1; wave < waves; wave += 1) {
    const step = Math.floor((wave * count) / waves + 0.5);
    if (step > 0 && step < count) {
      byStep.set(step, wave);
    }
  }
  const share = swingSize / 100;
  const move = (to - from) / swings;
  // Where waves 1 to 5 of a group end, as a share of its move: impulses of
  // a = 1 / (3 − 2 · share), pullbacks of share · a.
  const impulse = 1 / (3 - 2 * share);
  const ends = [
    impulse,
    impulse - share * impulse,
    2 * impulse - share * impulse,
    2 * impulse - 2 * share * impulse,
    1,
  ];
  return [
    ...[...byStep.entries()].map(([step, wave]) => {
      const within = (wave - 1) % 5;
      const group = (wave - 1 - within) / 5;
      const end = ends[within] ?? Number.NaN;
      return { step, price: from + move * group + move * end };
    }),
    { step: count, price: to },
  ];
}

test("every segment length and swings count follows the wave rule, with more or fewer waves than bars", () => {
  for (let count = 1; count <= 40; count += 1) {
    for (let swings = 1; swings <= 12; swings += 1) {
      const expected = wavePivotsByWave(100, 130, count, swings, 50);
      const pivots = forecastWavePivots(100, 130, count, swings, 50);
      assert.deepEqual(
        pivots.map((pivot) => pivot.step),
        expected.map((pivot) => pivot.step),
        `${count} bars, ${swings} swings`
      );
      for (const [index, pivot] of pivots.entries()) {
        assert.ok(
          Math.abs(pivot.price - (expected[index]?.price ?? Number.NaN)) < 1e-9,
          `${count} bars, ${swings} swings, wave end ${index + 1}`
        );
      }
    }
  }
});

test("far more waves than bars: one wave end per bar, between the two points, and the point is hit", () => {
  // A billion swings on 4 bars: every bar before the point ends a wave.
  const pivots = forecastWavePivots(100, 110, 4, 1_000_000_000, 75);
  assert.deepEqual(
    pivots.map((pivot) => pivot.step),
    [1, 2, 3, 4]
  );
  for (const pivot of pivots) {
    assert.ok(pivot.price >= 100 && pivot.price <= 110, `${pivot.price}`);
  }
  assert.deepEqual(pivots[pivots.length - 1], { step: 4, price: 110 });
  const { candles } = generated(
    input({
      swings: 1_000_000_000,
      anchors: [{ time: T0 + 4 * MINUTE, price: 110 }],
    })
  );
  assert.equal(candles.length, 4);
  assertValidBars(candles);
  assert.equal(candles[3]?.close, 110);
});

test("scale 0 with swings puts every close on its wave and hits every point", () => {
  const forecast = input({ volatilityScale: 0, swings: 2, swingSize: 25 });
  const { candles } = generated(forecast);
  const close = (k: number): number => {
    const candle = candles[k - 1];
    assert.ok(candle !== undefined, `bar ${k}`);
    return candle.close;
  };
  const knots = [
    { bar: 0, price: P0 },
    ...forecast.anchors.map((anchor) => ({
      bar: (anchor.time - T0) / MINUTE,
      price: anchor.price,
    })),
  ];
  for (let segment = 1; segment < knots.length; segment += 1) {
    const from = knots[segment - 1];
    const to = knots[segment];
    assert.ok(from !== undefined && to !== undefined);
    const pivots = forecastWavePivots(
      from.price,
      to.price,
      to.bar - from.bar,
      2,
      25
    );
    // Each wave end is a close, and the bars between two wave ends lie on the line between them.
    let previous = { step: 0, price: from.price };
    for (const pivot of pivots) {
      assert.equal(close(from.bar + pivot.step), pivot.price);
      for (let step = previous.step + 1; step < pivot.step; step += 1) {
        const expected =
          previous.price +
          ((pivot.price - previous.price) * (step - previous.step)) /
            (pivot.step - previous.step);
        assert.ok(
          Math.abs(close(from.bar + step) - expected) < 1e-9,
          `bar ${from.bar + step}`
        );
      }
      previous = pivot;
    }
    assert.equal(close(to.bar), to.price);
  }
  // Segment 2 goes down (110 → 95): its closes at the wave ends go down, up, down, up, down.
  const down = forecastWavePivots(110, 95, 60, 2, 25).map((pivot) =>
    close(30 + pivot.step)
  );
  for (let index = 1; index < down.length; index += 1) {
    const move = (down[index] ?? 0) - (down[index - 1] ?? 0);
    assert.ok(
      index % 5 === 1 || index % 5 === 3 ? move > 0 : move < 0,
      `wave ${index + 1}`
    );
  }
  // No noise: no wicks.
  for (const candle of candles) {
    assert.equal(candle.high, Math.max(candle.open, candle.close));
    assert.equal(candle.low, Math.min(candle.open, candle.close));
  }
  assertValidBars(candles);
});

test("the noise lies on top of the waves; with swings 0 the swing size changes nothing", () => {
  const noise = generated(input()).candles;
  const waves = generated(
    input({ volatilityScale: 0, swings: 3, swingSize: 75 })
  ).candles;
  const both = generated(input({ swings: 3, swingSize: 75 })).candles;
  assert.equal(both.length, noise.length);
  for (const [index, candle] of both.entries()) {
    const k = index + 1;
    const wave = waves[index];
    const plain = noise[index];
    assert.ok(wave !== undefined && plain !== undefined);
    // close = wave · noise: the clean wave times the noise of the same bar.
    assert.ok(
      Math.abs(candle.close / wave.close - plain.close / lineAt(k)) < 1e-9,
      `bar ${k}`
    );
  }
  assertValidBars(both);
  assert.deepEqual(generated(input({ swingSize: 75 })), generated(input()));
});

test("a path of months with many points and swings is generated in full: valid, positive, every point hit", () => {
  const DAY = 1440 * MINUTE;
  // Down to 40 % of P0 in a month, up to 80 % in the next, then a point a day for 25 days.
  const anchors = [
    { time: T0 + 30 * DAY, price: 40 },
    { time: T0 + 60 * DAY, price: 80 },
    ...Array.from({ length: 25 }, (_, index) => ({
      time: T0 + (61 + index) * DAY,
      price: index % 2 === 0 ? 90 : 70,
    })),
  ];
  const { candles } = generated(
    input({ volatilityScale: 16, swings: 50, swingSize: 75, anchors })
  );
  assert.equal(candles.length, 85 * 1440);
  assertValidBars(candles);
  for (const anchor of anchors) {
    const bar = candles[(anchor.time - T0) / MINUTE - 1];
    assert.equal(bar?.timestamp, anchor.time);
    assert.equal(bar?.close, anchor.price);
  }
});

test("down to 1 % of P0 with 75 % swings at 16× the bars stay valid and positive", () => {
  const { candles } = generated(
    input({
      volatilityScale: 16,
      swings: 40,
      swingSize: 75,
      anchors: [{ time: T0 + 14_400 * MINUTE, price: P0 / 100 }],
    })
  );
  assertValidBars(candles);
  assert.equal(candles[candles.length - 1]?.close, P0 / 100);
});

test("at 2× the mean bar range is about two ATRs on a long flat segment", () => {
  const { candles, atr } = generated(
    input({ anchors: [{ time: T0 + 1000 * MINUTE, price: P0 }] })
  );
  const meanRange =
    candles.reduce((sum, candle) => sum + candle.high - candle.low, 0) /
    candles.length;
  assert.ok(
    Math.abs(meanRange / (2 * atr) - 1) <= 0.15,
    `mean range ${meanRange}, ATR ${atr}`
  );
});

test("an earlier volatility or swing size maps to a current choice", () => {
  // Each choice stays.
  for (const scale of FORECAST_VOLATILITY_SCALES) {
    assert.equal(forecastVolatilityChoice(scale), scale);
  }
  for (const size of FORECAST_SWING_SIZES) {
    assert.equal(forecastSwingSizeChoice(size), size);
  }
  // Volatility 1× becomes 2× (the nearest, the larger of two equally near), 2× stays.
  assert.equal(forecastVolatilityChoice(1), 2);
  assert.equal(forecastVolatilityChoice(3), 4);
  assert.equal(forecastVolatilityChoice(40), 16);
  // A swing size in ATRs (1×, 2×, 3×) becomes the default 25 %.
  for (const size of [1, 2, 3]) {
    assert.equal(forecastSwingSizeChoice(size), DEFAULT_FORECAST_SWING_SIZE);
  }
});

test("moving anchor 2 leaves segment 1 unchanged", () => {
  const before = generated(input()).candles;
  const after = generated(
    input({
      anchors: [
        { time: T0 + 30 * MINUTE, price: 110 },
        { time: T0 + 75 * MINUTE, price: 90 },
        { time: T0 + 120 * MINUTE, price: 105 },
      ],
    })
  ).candles;
  assert.deepEqual(after.slice(0, 30), before.slice(0, 30));
  assert.notDeepEqual(after.slice(30, 75), before.slice(30, 75));
});

function reason(forecast: ForecastInput): ForecastErrorReason | null {
  const outcome = generateForecast(forecast);
  return outcome.ok ? null : outcome.error.reason;
}

test("each forecast error has its reason", () => {
  const point = (
    minutes: number,
    price = 101
  ): BacktestForecastSpec["anchors"][number] => ({
    time: T0 + minutes * MINUTE,
    price,
  });
  assert.equal(
    reason(input({ history: flatHistory(14) })),
    "too_few_history_bars"
  );
  assert.equal(
    reason(input({ history: flatHistory(120).slice(0, -1) })),
    "origin_missing"
  );
  assert.equal(reason(input({ anchors: [] })), "invalid_anchors");
  assert.equal(reason(input({ anchors: [point(0)] })), "invalid_anchors");
  assert.equal(
    reason(input({ anchors: [{ time: T0 + 90_000, price: 101 }] })),
    "invalid_anchors"
  );
  assert.equal(
    reason(input({ anchors: [point(5), point(5)] })),
    "invalid_anchors"
  );
  assert.equal(
    reason(input({ anchors: [point(5), point(3)] })),
    "invalid_anchors"
  );
  assert.equal(reason(input({ anchors: [point(5, 0)] })), "invalid_anchors");
  assert.equal(
    reason(input({ anchors: [point(5, Number.POSITIVE_INFINITY)] })),
    "invalid_anchors"
  );
  assert.equal(reason(input({ swings: -1 })), "invalid_settings");
  assert.equal(reason(input({ swings: 2.5 })), "invalid_settings");
  // Any number of swings and points, and points any time after T0, are usable.
  assert.equal(reason(input({ swings: 1000 })), null);
  assert.equal(
    reason(
      input({ anchors: Array.from({ length: 500 }, (_, i) => point(i + 1)) })
    ),
    null
  );
  // The spec alone, without history: what a run checks before it fetches.
  assert.equal(forecastSpecError(input()), null);
  assert.equal(
    forecastSpecError(input({ anchors: [point(5), point(10 * 525_600)] })),
    null
  );
  assert.equal(
    forecastSpecError(input({ anchors: [] }))?.reason,
    "invalid_anchors"
  );
});
