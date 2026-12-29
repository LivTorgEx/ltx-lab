import test from "node:test";
import assert from "node:assert/strict";

import { formatEngineError } from "../runtime/errors";
import { NULL_VALUE, stringValue } from "../value/value";
import { createIndicatorConfig } from "./catalog";
import {
  TaContext,
  TaState,
  TimeframeWindow,
  requiredBars,
  taRequirements,
} from "./context";
import { calculateSeries } from "./series";
import type { Candle } from "@ltx-lab/ta";
import type { EngineResult } from "../runtime/errors";
import type { Value } from "../value/value";
import type { TaDependency } from "./context";

const MINUTE = 60;
const FIVE_MINUTES = 300;

/** Bar `index` of a timeframe; high/low are close ± 1. */
function bar(index: number, close: number, timeframe = MINUTE): Candle {
  return {
    timestamp: index * timeframe * 1000,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 5,
    qty_buy: 2,
    qty_sell: 3,
  };
}

function bars(closes: readonly number[], timeframe = MINUTE): Candle[] {
  return closes.map((close, index) => bar(index, close, timeframe));
}

function number(value: number): Value {
  return { type: "number", value };
}

function value(result: EngineResult<Value>): Value {
  if (!result.ok) {
    throw new Error(formatEngineError(result.error));
  }
  return result.value;
}

function numberOf(result: EngineResult<Value>): number {
  const resolved = value(result);
  if (resolved.type !== "number") {
    throw new Error(`expected a number, got ${resolved.type}`);
  }
  return resolved.value;
}

function failure(result: EngineResult<Value>): string {
  if (result.ok) {
    throw new Error("expected an error");
  }
  assert.equal(result.error.kind, "runtime");
  return result.error.message;
}

function dependency(
  indicator: string,
  parameters: number[],
  offset = 0,
  timeframe = MINUTE,
  output = "value"
): TaDependency {
  return { indicator, output, timeframe, parameters, offset };
}

function closesOf(candles: readonly Candle[]): number[] {
  return candles.map((candle) => candle.close);
}

test("a dependency needs its offset plus its largest whole-number parameter", () => {
  assert.equal(requiredBars(dependency("ema", [9])), 9);
  assert.equal(requiredBars(dependency("ema", [9], 2)), 11);
  assert.equal(requiredBars(dependency("emacross", [12, 26])), 26);
  assert.equal(requiredBars(dependency("sar", [14, 0.02, 0.2])), 14);
  // Whole-number `number` parameters count too, as live.
  assert.equal(requiredBars(dependency("sar", [2, 5, 6])), 6);
  assert.equal(requiredBars(dependency("chandelierexit", [22, 3])), 22);
  // `ta.candle()` needs at least the bar it reads.
  assert.equal(requiredBars(dependency("candle", [])), 1);
  assert.equal(requiredBars(dependency("candle", [], 3)), 4);
});

test("requirements keep the largest need per timeframe and one bar per @on_indicator timeframe", () => {
  assert.deepEqual(
    taRequirements(
      [
        dependency("ema", [9]),
        dependency("ema", [3], 1),
        dependency("candle", [], 0, FIVE_MINUTES),
      ],
      [900, MINUTE]
    ),
    [
      { timeframe: MINUTE, bars: 9 },
      { timeframe: FIVE_MINUTES, bars: 1 },
      { timeframe: 900, bars: 1 },
    ]
  );
  // A handler timeframe alone still needs one bar.
  assert.deepEqual(taRequirements([], [FIVE_MINUTES]), [
    { timeframe: FIVE_MINUTES, bars: 1 },
  ]);
  assert.deepEqual(taRequirements([], []), []);
});

test("a bar closes once its open time plus the timeframe has passed", () => {
  const window = new TimeframeWindow(
    FIVE_MINUTES,
    2,
    bars([10, 11, 12], FIVE_MINUTES)
  );
  assert.equal(window.advance(299_999), false);
  assert.deepEqual(window.window(), []);
  assert.equal(window.advance(300_000), true);
  assert.deepEqual(closesOf(window.window()), [10]);
  // Nothing new closed: no update.
  assert.equal(window.advance(300_000), false);
  assert.equal(window.advance(599_999), false);
  assert.equal(window.advance(600_000), true);
  assert.deepEqual(closesOf(window.window()), [10, 11]);
  // The window keeps the last `bars` closed bars.
  assert.equal(window.advance(10_000_000), true);
  assert.deepEqual(closesOf(window.window()), [11, 12]);
  assert.equal(window.closedCount, 3);
  // Time going back changes nothing.
  assert.equal(window.advance(0), false);
  assert.deepEqual(closesOf(window.window()), [11, 12]);
});

test("closes follow the bar times, not epoch alignment", () => {
  const week = 604_800;
  const weekMs = week * 1000;
  // Weekly bars that open four days after an epoch-aligned week boundary.
  const openOffset = 4 * 86_400_000;
  const weekly: Candle[] = [0, 1].map((index) => ({
    ...bar(0, 100 + index),
    timestamp: openOffset + index * weekMs,
  }));
  const window = new TimeframeWindow(week, 5, weekly);
  // An aligned boundary is not a close of these bars.
  assert.equal(window.advance(weekMs), false);
  assert.equal(window.advance(openOffset + weekMs - 1), false);
  assert.equal(window.advance(openOffset + weekMs), true);
  assert.deepEqual(closesOf(window.window()), [100]);
});

test("a gap in the data closes nothing until the next bar ends", () => {
  const candles = [bar(0, 1), bar(1, 2), bar(5, 6)];
  const window = new TimeframeWindow(MINUTE, 10, candles);
  assert.equal(window.advance(120_000), true);
  assert.equal(window.advance(180_000), false);
  assert.equal(window.advance(300_000), false);
  assert.equal(window.advance(360_000), true);
  assert.deepEqual(closesOf(window.window()), [1, 2, 6]);
});

test("unsorted candles are ordered and the later duplicate wins", () => {
  const replaced = { ...bar(1, 20) };
  const window = new TimeframeWindow(MINUTE, 10, [
    bar(2, 3),
    bar(0, 1),
    bar(1, 2),
    replaced,
  ]);
  window.advance(Number.MAX_SAFE_INTEGER);
  assert.deepEqual(closesOf(window.window()), [1, 20, 3]);
});

test("the start builds every context from the warm-up without reporting updates", () => {
  const minute = bars([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  const fiveMinutes = bars([100, 200], FIVE_MINUTES);
  const state = new TaState(
    [
      { timeframe: FIVE_MINUTES, bars: 1 },
      { timeframe: MINUTE, bars: 2 },
      // The same timeframe twice keeps the larger window.
      { timeframe: MINUTE, bars: 3 },
      { timeframe: 900, bars: 1 },
    ],
    new Map([
      [MINUTE, minute],
      [FIVE_MINUTES, fiveMinutes],
    ]),
    300_000
  );
  assert.deepEqual(state.timeframes, [MINUTE, FIVE_MINUTES, 900]);
  // Minute bars 0..4 closed by 300 000 ms; the window keeps the last 3.
  assert.deepEqual(closesOf(state.get(MINUTE)?.candles ?? []), [3, 4, 5]);
  assert.deepEqual(closesOf(state.get(FIVE_MINUTES)?.candles ?? []), [100]);
  // A required timeframe without candles gets an empty context.
  assert.deepEqual(state.get(900)?.candles, []);
  assert.equal(state.get(3600), undefined);

  const slow = state.get(FIVE_MINUTES);
  assert.deepEqual(state.advance(360_000), [MINUTE]);
  assert.deepEqual(closesOf(state.get(MINUTE)?.candles ?? []), [4, 5, 6]);
  // A timeframe without a new closed bar keeps its context.
  assert.equal(state.get(FIVE_MINUTES), slow);

  // Both timeframes closed: both contexts are rebuilt before the return.
  assert.deepEqual(state.advance(600_000), [MINUTE, FIVE_MINUTES]);
  assert.deepEqual(closesOf(state.get(MINUTE)?.candles ?? []), [8, 9, 10]);
  assert.deepEqual(closesOf(state.get(FIVE_MINUTES)?.candles ?? []), [200]);
  assert.notEqual(state.get(FIVE_MINUTES), slow);
  assert.deepEqual(state.advance(600_000), []);
});

test("every indicator is recomputed from the first bar of its window", () => {
  const state = new TaState(
    [{ timeframe: MINUTE, bars: 3 }],
    new Map([[MINUTE, bars([1, 2, 3, 4, 5, 6])]]),
    0
  );
  state.advance(360_000);
  // EMA(3), k = 0.5, seeded with 4 (the window start), not with 1.
  const context = state.get(MINUTE);
  assert.ok(context !== undefined);
  assert.equal(numberOf(context.resolve("ema", 0, "value", [number(3)])), 5.25);
  // Row 1 of the 3-bar window is still warming up.
  assert.equal(
    failure(context.resolve("ema", 1, "value", [number(3)])),
    "insufficient candle history for ema(3) at offset 1"
  );
});

test("calls on one timeframe share the largest window", () => {
  const candles = bars([1, 2, 3, 4, 5, 6]);
  const state = new TaState(
    [{ timeframe: MINUTE, bars: 4 }],
    new Map([[MINUTE, candles]]),
    360_000
  );
  const config = createIndicatorConfig("ema", [2]);
  assert.ok(config.ok);
  // EMA(2) of the 4-bar window [3, 4, 5, 6], seeded with 3.
  const expected = calculateSeries(candles.slice(2), config.config).at(-1);
  assert.ok(
    expected !== undefined &&
      expected !== null &&
      typeof expected.value === "number"
  );
  const context = state.get(MINUTE);
  assert.ok(context !== undefined);
  assert.equal(
    numberOf(context.resolve("ema", 0, "value", [number(2)])),
    expected.value
  );
  // The same EMA over the whole history differs.
  const full = calculateSeries(candles, config.config).at(-1);
  assert.notDeepEqual(full, expected);
});

test("offsets count back from the last closed bar", () => {
  const context = new TaContext(MINUTE, bars([10, 11, 12]));
  assert.equal(numberOf(context.resolve("candle", 0, "close", [])), 12);
  assert.equal(numberOf(context.resolve("candle", 2, "close", [])), 10);
  assert.equal(
    failure(context.resolve("candle", 3, "close", [])),
    "TA candle offset is outside the available history"
  );
  assert.equal(
    failure(context.resolve("ema", 3, "value", [number(1)])),
    "TA candle offset is outside the available history"
  );
});

test("ta.candle reads the raw bar fields without warm-up", () => {
  const context = new TaContext(MINUTE, [
    {
      timestamp: 120_000,
      open: 10,
      high: 14,
      low: 9,
      close: 12,
      volume: 7,
      qty_buy: 3,
      qty_sell: 4,
    },
  ]);
  const read = (output: string) =>
    numberOf(context.resolve("candle", 0, output, []));
  assert.equal(read("open"), 10);
  assert.equal(read("high"), 14);
  assert.equal(read("low"), 9);
  assert.equal(read("close"), 12);
  assert.equal(read("value"), 12);
  assert.equal(read("volume"), 7);
  assert.equal(read("qty_buy"), 3);
  assert.equal(read("qtySell"), 4);
  assert.equal(read("time"), 120_000);
  assert.equal(numberOf(context.resolve("Candle", 0, "CLOSE", [])), 12);

  // Without taker split the quantities are null.
  const plain = new TaContext(MINUTE, [
    { timestamp: 0, open: 1, high: 1, low: 1, close: 1, volume: 2 },
  ]);
  assert.deepEqual(plain.resolve("candle", 0, "qty_buy", []), {
    ok: true,
    value: NULL_VALUE,
  });
});

test("ta.candle rejects parameters and unknown outputs", () => {
  const context = new TaContext(MINUTE, bars([1]));
  assert.equal(
    failure(context.resolve("candle", 0, "close", [number(1)])),
    "ta.candle does not accept parameters"
  );
  assert.equal(
    failure(context.resolve("candle", 0, "quote_volume", [])),
    "ta.candle does not produce output `quote_volume`"
  );
  assert.equal(
    failure(context.resolve("candle", 0, "constructor", [])),
    "ta.candle does not produce output `constructor`"
  );
});

test("indicator and output names are normalized", () => {
  const context = new TaContext(MINUTE, bars([1, 2, 3, 5]));
  const upper = context.resolve("bollingerbands", 0, "upper", [number(2)]);
  assert.deepEqual(
    context.resolve("Bollinger_Bands", 0, "Upper", [number(2)]),
    upper
  );
  assert.deepEqual(
    context.resolve("BOLLINGERBANDS", 0, "UPPER", [number(2)]),
    upper
  );
  const nextSar = context.resolve("sar", 0, "nextsar", [number(2)]);
  assert.ok(nextSar.ok);
  assert.deepEqual(context.resolve("sar", 0, "next_sar", [number(2)]), nextSar);
  assert.deepEqual(context.resolve("SAR", 0, "NextSar", [number(2)]), nextSar);
});

test("a warm-up row is insufficient candle history", () => {
  const context = new TaContext(MINUTE, bars([1, 2, 3]));
  assert.equal(
    failure(context.resolve("ema", 0, "value", [number(5)])),
    "insufficient candle history for ema(5) at offset 0"
  );
  // Row 1 of a 3-bar EMA(3) is still warming up.
  assert.equal(
    failure(context.resolve("ema", 1, "value", [number(3)])),
    "insufficient candle history for ema(3) at offset 1"
  );
  assert.equal(numberOf(context.resolve("ema", 0, "value", [number(3)])), 2.25);
});

test("difference from live: the history error lists parameters as written", () => {
  // Live prints Rust Debug of the parameter list (`sar[2.0, 0.02, 0.2]`).
  const context = new TaContext(MINUTE, bars([1]));
  assert.equal(
    failure(
      context.resolve("Sar", 0, "value", [number(2), number(0.02), number(0.2)])
    ),
    "insufficient candle history for Sar(2, 0.02, 0.2) at offset 0"
  );
});

test("null outputs inside a row are legal values", () => {
  // Bar 1 turns the SAR into an uptrend: the short side is null by design.
  const context = new TaContext(MINUTE, bars([10, 12]));
  const parameters = [number(2)];
  assert.deepEqual(context.resolve("sar", 0, "short", parameters), {
    ok: true,
    value: NULL_VALUE,
  });
  assert.equal(numberOf(context.resolve("sar", 0, "long", parameters)), 9);
  assert.deepEqual(context.resolve("sar", 0, "uptrend", parameters), {
    ok: true,
    value: { type: "boolean", value: true },
  });
  assert.deepEqual(context.resolve("sar", 0, "direction", parameters), {
    ok: true,
    value: stringValue("long"),
  });

  // A non-finite number inside a row is null too (RSI without movement).
  const flat = new TaContext(MINUTE, [
    { timestamp: 0, open: 5, high: 5, low: 5, close: 5, volume: 1 },
    { timestamp: 60_000, open: 5, high: 5, low: 5, close: 5, volume: 1 },
  ]);
  assert.deepEqual(flat.resolve("rsi", 0, "value", [number(2)]), {
    ok: true,
    value: NULL_VALUE,
  });
});

test("catalog errors reach the program with the live texts", () => {
  const context = new TaContext(MINUTE, bars([1, 2, 3]));
  assert.equal(
    failure(context.resolve("macd", 0, "value", [number(3)])),
    "unsupported indicator macd"
  );
  assert.equal(
    failure(context.resolve("get", 0, "value", [number(3)])),
    "unsupported indicator get"
  );
  assert.equal(
    failure(context.resolve("ema", 0, "value", [number(3), number(2)])),
    "unsupported indicator configuration: ema(3, 2)"
  );
  assert.equal(
    failure(context.resolve("ema", 0, "value", [number(2001)])),
    "indicator parameter exceeds the supported maximum of 2000"
  );
  assert.equal(
    failure(context.resolve("ema", 0, "value", [number(0)])),
    "indicator parameters must be positive finite numbers"
  );
  assert.equal(
    failure(context.resolve("ema", 0, "value", [stringValue("3")])),
    "indicator parameters must be finite numbers"
  );
  assert.equal(
    failure(context.resolve("ema", 0, "upper", [number(3)])),
    "unsupported output upper for indicator ema"
  );
  // Declared live but never produced: not an output here either.
  assert.equal(
    failure(context.resolve("rsi", 0, "uptrend", [number(3)])),
    "unsupported output uptrend for indicator rsi"
  );
});

test("ta.ntps is unavailable, as in live bots", () => {
  const context = new TaContext(MINUTE, bars([1]));
  assert.equal(
    failure(context.resolve("ntps", 0, "value", [])),
    "NTPS is unavailable in this TA context"
  );
  assert.equal(
    failure(context.resolve("NTPS", 1, "value", [])),
    "ta.ntps history is unavailable for offset 1"
  );
  assert.equal(
    failure(context.resolve("ntps", 0, "value", [number(1)])),
    "ta.ntps does not accept parameters"
  );
});

test("an empty window has no history to read", () => {
  const context = new TaContext(MINUTE, []);
  assert.equal(
    failure(context.resolve("candle", 0, "close", [])),
    "TA candle offset is outside the available history"
  );
  assert.equal(
    failure(context.resolve("ema", 0, "value", [number(3)])),
    "indicator output is unavailable at candle offset 0"
  );
  assert.equal(
    failure(context.resolve("ema", 0, "value", [number(3), number(1)])),
    "unsupported indicator configuration: ema(3, 1)"
  );
});

test("a static dependency reads its own offset and output", () => {
  const context = new TaContext(MINUTE, bars([1, 2, 3, 4]));
  assert.equal(
    numberOf(context.resolveDependency(dependency("ema", [3]))),
    numberOf(context.resolve("ema", 0, "value", [number(3)]))
  );
  assert.equal(
    numberOf(
      context.resolveDependency(dependency("candle", [], 2, MINUTE, "close"))
    ),
    2
  );
  assert.equal(
    failure(context.resolveDependency(dependency("ema", [3], 2))),
    "insufficient candle history for ema(3) at offset 2"
  );
});
