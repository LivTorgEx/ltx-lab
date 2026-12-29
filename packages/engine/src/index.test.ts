// End-to-end: an EMA-cross bot program compiled and run on synthetic candles
// through the public engine API (compile, TA state, runner).
import test from "node:test";
import assert from "node:assert/strict";

import { ExponentialMovingAverage } from "@ltx-lab/ta";
import {
  BotProgramRunner,
  Decimal,
  NO_POSITION_MARGINS,
  TaState,
  compileBotProgram,
  formatEngineError,
} from "./index";
import type { Candle } from "@ltx-lab/ta";
import type {
  BotAction,
  BotConfig,
  BotHost,
  BotOrderSnapshot,
  BotPositionSnapshot,
  BotSymbol,
  PositionSide,
} from "./index";

const MINUTE = 60;
const MINUTE_MS = MINUTE * 1000;

const EMA_CROSS = [
  "// @program(timeframe=60)",
  "fn main():",
  "    return None",
  "",
  "@on_indicator(60)",
  "fn on_bar():",
  "    let diff = ta.emacross(3, 8).value",
  "    let previous = ta.emacross(3, 8)[1].value",
  "    if previous <= 0 and diff > 0:",
  '        position.close("short", "cross up")',
  '        position.open("long", 1)',
  "    if previous >= 0 and diff < 0:",
  '        position.close("long", "cross down")',
  '        position.open("short", 1)',
].join("\n");

/** Down 20 bars, up 20 bars, then a sharper fall over 20 bars. */
function syntheticCandles(): Candle[] {
  const closes: number[] = [];
  for (let step = 0; step < 20; step += 1) {
    closes.push(120 - step);
  }
  for (let step = 1; step <= 20; step += 1) {
    closes.push(101 + step * 1.5);
  }
  for (let step = 1; step <= 20; step += 1) {
    closes.push(131 - step * 3);
  }
  return closes.map((close, index) => {
    const open = closes[index - 1] ?? close;
    return {
      timestamp: 1_696_032_000_000 + index * MINUTE_MS,
      open,
      high: Math.max(open, close) + 0.5,
      low: Math.min(open, close) - 0.5,
      close,
      volume: 10,
    };
  });
}

/** A minimal bot state: market opens and closes fill at once. */
class SimulatedBot implements BotHost {
  readonly symbol: BotSymbol = {
    symbolKey: "exchange#base-quote#swap",
    priceTickSize: new Decimal(BigInt(1), 2),
    qtyStepSize: new Decimal(BigInt(1), 3),
    minOrderQty: new Decimal(BigInt(1), 3),
    maxOrderQty: null,
    minNotional: null,
  };
  price: number | null = null;
  time = 0;
  private held: BotPositionSnapshot[] = [];

  config(): BotConfig {
    return {
      direction: "both",
      margin: new Decimal(BigInt(100), 0),
      leverage: 2,
      realizedPnl: Decimal.ZERO,
      positionMargins: NO_POSITION_MARGINS,
    };
  }

  positions(): readonly BotPositionSnapshot[] {
    return this.held;
  }

  orders(): readonly BotOrderSnapshot[] {
    return [];
  }

  currentPrice(): number | null {
    return this.price;
  }

  apply(actions: readonly BotAction[]): void {
    for (const action of actions) {
      if (action.type === "position.close") {
        this.held = this.held.filter((held) => held.side !== action.side);
      } else if (action.type === "position.open") {
        this.held = [
          ...this.held.filter((held) => held.side !== action.side),
          {
            side: action.side,
            closed: false,
            quantity: action.quantity.toNumber(),
            entryPrice: this.price ?? 0,
            pnl: 0,
            unrealizedPnl: 0,
            realizedPnl: 0,
            fee: 0,
            fundingFee: 0,
            leverage: 2,
            updatedAt: this.time,
          },
        ];
      }
    }
  }

  sides(): PositionSide[] {
    return this.held.map((held) => held.side);
  }
}

type Cross = { readonly bar: number; readonly side: PositionSide };

/**
 * The crosses computed independently: on each closed bar the window is the
 * last 9 closed bars (8 for the slow EMA plus offset 1), both EMAs are seeded
 * at the window start, and the cross compares the last two differences.
 */
function expectedCrosses(
  candles: readonly Candle[],
  firstBar: number
): Cross[] {
  const crosses: Cross[] = [];
  for (let bar = firstBar; bar < candles.length; bar += 1) {
    const window = candles.slice(bar - 8, bar + 1);
    const fast = new ExponentialMovingAverage(3);
    const slow = new ExponentialMovingAverage(8);
    const differences = window.map(
      (candle) => fast.next(candle.close) - slow.next(candle.close)
    );
    const diff = differences[8];
    const previous = differences[7];
    if (diff === undefined || previous === undefined) {
      continue;
    }
    if (previous <= 0 && diff > 0) {
      crosses.push({ bar, side: "long" });
    }
    if (previous >= 0 && diff < 0) {
      crosses.push({ bar, side: "short" });
    }
  }
  return crosses;
}

test("an EMA-cross program opens and reverses positions on closed bars", () => {
  const compiled = compileBotProgram(EMA_CROSS);
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const program = compiled.program;
  assert.deepEqual(program.requirements, [{ timeframe: MINUTE, bars: 9 }]);

  const candles = syntheticCandles();
  const firstBar = 9;
  const firstCandle = candles[firstBar];
  assert.ok(firstCandle !== undefined);
  const bot = new SimulatedBot();
  const ta = new TaState(
    program.requirements,
    new Map([[MINUTE, candles]]),
    firstCandle.timestamp
  );
  bot.time = firstCandle.timestamp;
  const runner = new BotProgramRunner(program, {
    host: bot,
    ta,
    now: () => bot.time,
  });
  const startup = runner.runMain();
  assert.equal(startup.kind, "ok");

  const crosses: Cross[] = [];
  let indicatorRuns = 0;
  for (let bar = firstBar; bar < candles.length; bar += 1) {
    const candle = candles[bar];
    assert.ok(candle !== undefined);
    const closeTime = candle.timestamp + MINUTE_MS;
    bot.time = closeTime;
    bot.price = candle.close;
    for (const timeframe of ta.advance(closeTime)) {
      for (const outcome of runner.runIndicator(timeframe)) {
        indicatorRuns += 1;
        if (outcome.kind === "error") {
          throw new Error(formatEngineError(outcome.error));
        }
        for (const action of outcome.actions) {
          if (action.type === "position.open") {
            crosses.push({ bar, side: action.side });
          }
        }
        bot.apply(outcome.actions);
      }
    }
  }

  const expected = expectedCrosses(candles, firstBar);
  assert.deepEqual(crosses, expected);
  assert.deepEqual(expected, [
    { bar: 22, side: "long" },
    { bar: 42, side: "short" },
  ]);
  assert.equal(indicatorRuns, candles.length - firstBar);
  const last = expected[expected.length - 1];
  assert.deepEqual(bot.sides(), last === undefined ? [] : [last.side]);
});

test("a bar that has not closed does not run @on_indicator", () => {
  const compiled = compileBotProgram(EMA_CROSS);
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const candles = syntheticCandles();
  const start = candles[9];
  assert.ok(start !== undefined);
  const ta = new TaState(
    compiled.program.requirements,
    new Map([[MINUTE, candles]]),
    start.timestamp
  );
  assert.deepEqual(ta.advance(start.timestamp + MINUTE_MS - 1), []);
  assert.deepEqual(ta.advance(start.timestamp + MINUTE_MS), [MINUTE]);
});
