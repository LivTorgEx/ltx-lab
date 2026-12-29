import assert from "node:assert/strict";
import { test } from "node:test";

import {
  projectBacktestResultAt,
  type BacktestColumn,
  type BacktestIndicator,
  type BacktestMarker,
  type BacktestOpenPositionSeries,
  type BacktestOrder,
  type BacktestPosition,
  type BacktestResult,
} from "@ltx-lab/backtest";

import {
  backtestBarsFromResult,
  backtestRunFromResult,
  backtestRunIndicator,
} from "./backtestResult";

const MINUTE = 60_000;
/** 2026-11-02 10:00:00 UTC. */
const T0 = Date.UTC(2026, 10, 2, 10, 0, 0);
const at = (minutes: number): number => T0 + minutes * MINUTE;
const END = at(600);
const SYMBOL_KEY = "exchange#base-quote#swap";

function order(overrides: Partial<BacktestOrder> = {}): BacktestOrder {
  return {
    id: 7,
    mark: "grid-1-3",
    position_side: "long",
    side: "buy",
    order_type: "limit",
    price: 99.5,
    qty: 2,
    filled_qty: 0,
    reduce_only: false,
    placed_at: at(3),
    ended_at: null,
    status: "new",
    fee: null,
    realized_pnl: null,
    bar_time: at(2),
    ended_bar_time: null,
    ...overrides,
  };
}

const position: BacktestPosition = {
  id: 1,
  side: "short",
  total_profit: 12,
  fee: 0.5,
  max_profit: 14,
  max_loss: -2,
  open_notional: 200,
  max_notional: 200,
  min_notional: 200,
  orders: [
    {
      id: 10,
      price: 100,
      qty: -2,
      side: "sell",
      order_type: "market",
      amount: 200,
      fee: 0.2,
      realized_pnl: null,
      stop_price: 0,
      created_at: at(1),
      update_at: at(1),
      note: null,
      mark: "entry",
      bar_time: at(0),
    },
    {
      id: 11,
      price: 0,
      qty: 2,
      side: "buy",
      order_type: "stop_market",
      amount: 188,
      fee: 0.3,
      realized_pnl: 12,
      stop_price: 94,
      created_at: at(5),
      update_at: at(5),
      note: "take profit",
      mark: null,
      bar_time: at(5),
    },
  ],
  bar_time: at(0),
  closed_bar_time: at(5),
};

const alert: BacktestMarker = {
  id: 3,
  time: at(10),
  price: 100,
  count: 1,
  last_time: at(10),
  bar_time: at(9),
  last_bar_time: at(9),
  kind: "alert",
  severity: "warning",
  message: "spread is wide",
};

function column(...values: number[]): BacktestColumn {
  return Float64Array.from(values);
}

function openPositionSeries(
  values: Partial<Record<keyof BacktestOpenPositionSeries, number[]>> = {}
): BacktestOpenPositionSeries {
  return {
    total_profit: column(...(values.total_profit ?? [])),
    fee: column(...(values.fee ?? [])),
    max_profit: column(...(values.max_profit ?? [])),
    max_loss: column(...(values.max_loss ?? [])),
    open_notional: column(...(values.open_notional ?? [])),
    max_notional: column(...(values.max_notional ?? [])),
    min_notional: column(...(values.min_notional ?? [])),
  };
}

function result(overrides: Partial<BacktestResult> = {}): BacktestResult {
  return {
    symbol_key: SYMBOL_KEY,
    quality: "candle_1m",
    start: T0,
    end: END,
    indicators: [],
    orders: [],
    positions: [],
    pnl: [],
    markers: [],
    summary: { margin: 1000, margin_leverage: 1, profit: 0, fee: 0, volume: 0 },
    diagnostics: [],
    candles: {
      timestamp: column(),
      open: column(),
      high: column(),
      low: column(),
      close: column(),
      volume: column(),
      qty_buy: column(),
      qty_sell: column(),
    },
    equity: {
      pnl: column(),
      profit: column(),
      fee: column(),
      volume: column(),
      long_pnl: column(),
      short_pnl: column(),
      min_pnl: column(),
      max_pnl: column(),
    },
    open_positions: {
      long: openPositionSeries(),
      short: openPositionSeries(),
    },
    forecast_boundary: null,
    ...overrides,
  };
}

// --- run -----------------------------------------------------------------------

test("positions and fills pass unchanged and indicators are converted; orders and markers are not drawn", () => {
  const ema: BacktestIndicator = {
    name: "ema",
    params: [9],
    timeframe: 300,
    pane: "main",
    title: "ema(9) 5m",
  };
  const run = backtestRunFromResult(
    result({
      positions: [position],
      orders: [order()],
      markers: [alert],
      indicators: [ema],
    })
  );

  // A result without bars has nothing to replay.
  assert.deepEqual(run, {
    id: 0,
    symbol_key: SYMBOL_KEY,
    positions: [position],
    indicators: [backtestRunIndicator(ema)],
    pnl_series: {
      time: [],
      pnl: [],
      pnlLow: [],
      pnlHigh: [],
      longPnl: [],
      shortPnl: [],
    },
  });
});

// --- bars and replay ------------------------------------------------------------

/**
 * Four 1m bars from T0: bar 2 opens the short position; bar 3 closes it. The
 * last bar has no taker split.
 */
function replayResult(): BacktestResult {
  const [entry, exit] = position.orders;
  assert.ok(entry !== undefined && exit !== undefined);
  const short: BacktestPosition = {
    ...position,
    orders: [
      { ...entry, created_at: at(1), update_at: at(2), bar_time: at(2) },
      { ...exit, created_at: at(4), update_at: at(4), bar_time: at(3) },
    ],
    bar_time: at(2),
    closed_bar_time: at(3),
  };
  const nan = Number.NaN;
  return result({
    end: at(4),
    positions: [short],
    candles: {
      timestamp: column(at(0), at(1), at(2), at(3)),
      open: column(100, 100, 101, 99),
      high: column(101, 102, 102, 100),
      low: column(99, 99, 98, 94),
      close: column(100, 101, 99, 95),
      volume: column(10, 12, 8, 6),
      qty_buy: column(6, 7, 3, nan),
      qty_sell: column(4, 5, 5, nan),
    },
    equity: {
      pnl: column(0, 0, 1.8, 11.5),
      profit: column(0, 0, 0, 12),
      fee: column(0, 0, 0.2, 0.5),
      volume: column(0, 0, 200, 388),
      long_pnl: column(0, 0, 0, 0),
      short_pnl: column(0, 0, 1.8, 11.5),
      min_pnl: column(0, 0, -0.2, 1.8),
      max_pnl: column(0, 0, 2.8, 12.5),
    },
    open_positions: {
      long: openPositionSeries({
        total_profit: [nan, nan, nan, nan],
        fee: [nan, nan, nan, nan],
        max_profit: [nan, nan, nan, nan],
        max_loss: [nan, nan, nan, nan],
        open_notional: [nan, nan, nan, nan],
        max_notional: [nan, nan, nan, nan],
        min_notional: [nan, nan, nan, nan],
      }),
      short: openPositionSeries({
        total_profit: [nan, nan, 0, nan],
        fee: [nan, nan, 0.2, nan],
        max_profit: [nan, nan, 1.8, nan],
        max_loss: [nan, nan, 0, nan],
        open_notional: [nan, nan, 200, nan],
        max_notional: [nan, nan, 200, nan],
        min_notional: [nan, nan, 198, nan],
      }),
    },
  });
}

test("the bars of a result are chart bars; a bar without taker split shows half its volume per side", () => {
  assert.deepEqual(backtestBarsFromResult(replayResult()), [
    {
      time: at(0),
      open: 100,
      close: 100,
      high: 101,
      low: 99,
      qty_buy: 6,
      qty_sell: 4,
    },
    {
      time: at(1),
      open: 100,
      close: 101,
      high: 102,
      low: 99,
      qty_buy: 7,
      qty_sell: 5,
    },
    {
      time: at(2),
      open: 101,
      close: 99,
      high: 102,
      low: 98,
      qty_buy: 3,
      qty_sell: 5,
    },
    {
      time: at(3),
      open: 99,
      close: 95,
      high: 100,
      low: 94,
      qty_buy: 3,
      qty_sell: 3,
    },
  ]);
  assert.deepEqual(backtestBarsFromResult(result()), []);
});

test("the bars after a time are the result's bars that open after it", () => {
  const all = backtestBarsFromResult(replayResult());
  // On a bar's open time: the later bars only.
  assert.deepEqual(backtestBarsFromResult(replayResult(), at(1)), all.slice(2));
  // Between two opens: from the next bar.
  assert.deepEqual(
    backtestBarsFromResult(replayResult(), at(1) + 1),
    all.slice(2)
  );
  assert.deepEqual(backtestBarsFromResult(replayResult(), at(0) - 1), all);
  assert.deepEqual(backtestBarsFromResult(replayResult(), at(3)), []);
  assert.deepEqual(backtestBarsFromResult(result(), at(0)), []);
});

test("the replay is locked to the run's timeframe and range and loads the run's bars", async () => {
  const replay = backtestRunFromResult(replayResult()).replay;
  assert.ok(replay !== undefined);
  assert.equal(replay.timeframe, 60);
  assert.equal(replay.start, T0);
  assert.equal(replay.end, at(4));
  const times = async (
    params: Omit<Parameters<typeof replay.loadBars>[0], "symbolKey">
  ): Promise<number[]> =>
    (await replay.loadBars({ symbolKey: SYMBOL_KEY, ...params })).map(
      (bar) => bar.time
    );
  // Bars that open in [timeStart, timeEnd), oldest first.
  assert.deepEqual(
    await times({ timeframe: 60, timeStart: at(1), timeEnd: at(3) }),
    [at(1), at(2)]
  );
  // At most `limit`: the newest.
  assert.deepEqual(await times({ timeframe: 60, timeEnd: at(3), limit: 2 }), [
    at(1),
    at(2),
  ]);
  assert.deepEqual(await times({ timeframe: 60 }), [
    at(0),
    at(1),
    at(2),
    at(3),
  ]);
  // The run has no bars of another timeframe.
  assert.deepEqual(await times({ timeframe: 300 }), []);
});

test("replay.at(cursor) is the adapted projection at the cursor", () => {
  const source = replayResult();
  const run = backtestRunFromResult(source);
  const replay = run.replay;
  assert.ok(replay !== undefined);
  for (const cursor of [at(-1), at(0), at(1), at(2), at(2) + 30_000, at(3)]) {
    const { replay: _replay, ...expected } = backtestRunFromResult(
      projectBacktestResultAt(source, cursor)
    );
    const frame = replay.at(cursor);
    assert.deepEqual(frame, expected, `cursor ${cursor}`);
    // The same cursor gives the same frame; every frame shares the indicators.
    assert.equal(replay.at(cursor), frame);
    assert.equal(frame.indicators, run.indicators);
    assert.equal(frame.replay, undefined);
  }
  // Before its entry bar the position is not there.
  assert.deepEqual(replay.at(at(1)).positions, []);
  // In the bar it opened the position is open with the figures of that bar.
  const open = replay.at(at(2));
  assert.deepEqual(
    open.positions?.map((item) => [
      item.total_profit,
      item.fee,
      item.orders.length,
    ]),
    [[0, 0.2, 1]]
  );
  // At the last bar the frame is the whole run.
  const { replay: _last, ...whole } = run;
  assert.deepEqual(replay.at(at(3)), whole);
});

// --- PnL series -----------------------------------------------------------------

test("the PnL series is the account at each bar close; the last close shows the final values", () => {
  const source = replayResult();
  assert.deepEqual(backtestRunFromResult(source).pnl_series, {
    time: [at(1), at(2), at(3), at(4)],
    pnl: [0, 0, 1.8, 11.5],
    pnlLow: [0, 0, -0.2, 1.8],
    pnlHigh: [0, 0, 2.8, 12.5],
    longPnl: [0, 0, 0, 0],
    shortPnl: [0, 0, 1.8, 11.5],
  });

  // The final hourly row has the positions closed at the run's end.
  const finished: BacktestResult = {
    ...source,
    pnl: [
      {
        time: T0,
        pnl: 11.2,
        min_pnl: 0,
        max_pnl: 11.5,
        fee: 0.8,
        funding_fee: 0,
        volume: 588,
        long_pnl: 0,
        short_pnl: 11.2,
      },
    ],
  };
  // The totals of the result views: net PnL and the short side; the band holds the end.
  assert.deepEqual(backtestRunFromResult(finished).pnl_series, {
    time: [at(1), at(2), at(3), at(4)],
    pnl: [0, 0, 1.8, 11.2],
    pnlLow: [0, 0, -0.2, 1.8],
    pnlHigh: [0, 0, 2.8, 12.5],
    longPnl: [0, 0, 0, 0],
    shortPnl: [0, 0, 1.8, 11.2],
  });
  // An end below the last bar's range widens it.
  const lossAtEnd: BacktestResult = {
    ...finished,
    pnl: finished.pnl.map((row) => ({ ...row, pnl: 1.5, short_pnl: 1.5 })),
  };
  assert.deepEqual(
    backtestRunFromResult(lossAtEnd).pnl_series?.pnlLow,
    [0, 0, -0.2, 1.5]
  );

  // A replay frame ends at its cursor's bar.
  assert.deepEqual(
    backtestRunFromResult(finished).replay?.at(at(2)).pnl_series,
    {
      time: [at(1), at(2), at(3)],
      pnl: [0, 0, 1.8],
      pnlLow: [0, 0, -0.2],
      pnlHigh: [0, 0, 2.8],
      longPnl: [0, 0, 0],
      shortPnl: [0, 0, 1.8],
    }
  );
});

// --- indicators -----------------------------------------------------------------

type Expected = {
  readonly params: number[];
  readonly pane: BacktestIndicator["pane"];
  readonly template: string;
  readonly calcParams: number[];
};

// Every program indicator name; the type fails when one is missing.
const EXPECTED: { readonly [K in BacktestIndicator["name"]]: Expected } = {
  ema: { params: [9], pane: "main", template: "EMA", calcParams: [9] },
  rsi: { params: [14], pane: "sub", template: "LTE_RSI", calcParams: [14] },
  natr: { params: [14], pane: "sub", template: "NATR", calcParams: [14] },
  bollingerbands: {
    params: [20],
    pane: "main",
    template: "BOLL",
    calcParams: [20, 2],
  },
  mfi: { params: [14], pane: "sub", template: "MFI", calcParams: [14] },
  cci: { params: [20], pane: "sub", template: "CCI", calcParams: [20] },
  stoch: {
    params: [14, 1, 3],
    pane: "sub",
    template: "Stochastic",
    calcParams: [14, 1, 3],
  },
  emacross: {
    params: [9, 26],
    pane: "sub",
    template: "EMACross",
    calcParams: [9, 26],
  },
  mrc: {
    params: [200],
    pane: "main",
    template: "MRC",
    calcParams: [200, 1, 1.77, 2.415, 3.04],
  },
  volume: { params: [20], pane: "sub", template: "VOL", calcParams: [20] },
  sar: {
    params: [5, 0.03, 0.3],
    pane: "main",
    template: "pSAR",
    calcParams: [0.03, 0.03, 0.3],
  },
  chandelierexit: {
    params: [22, 3],
    pane: "main",
    template: "CE",
    calcParams: [22, 3],
  },
};

test("every program indicator maps to a chart template with its parameters", () => {
  const names: readonly BacktestIndicator["name"][] = [
    "ema",
    "rsi",
    "natr",
    "bollingerbands",
    "mfi",
    "cci",
    "stoch",
    "emacross",
    "mrc",
    "volume",
    "sar",
    "chandelierexit",
  ];
  assert.deepEqual([...names].sort(), Object.keys(EXPECTED).sort());

  names.forEach((name) => {
    const expected = EXPECTED[name];
    const mapped = backtestRunIndicator({
      name,
      params: expected.params,
      timeframe: 300,
      pane: expected.pane,
      title: name,
    });
    assert.equal(mapped.indicator.name, expected.template, name);
    assert.deepEqual(mapped.indicator.calcParams, expected.calcParams, name);
    assert.equal(mapped.timeframe, 300, name);
  });
});

test("main-pane indicators stack on the candle pane, sub-pane ones get their own", () => {
  const main = backtestRunIndicator({
    name: "ema",
    params: [9],
    timeframe: 60,
    pane: "main",
    title: "ema(9) 1m",
  });
  assert.equal(main.id, "backtest_indicator_ema(9)@60");
  assert.equal(main.isStack, true);
  assert.deepEqual(main.paneOptions, { id: "candle_pane" });

  const sub = backtestRunIndicator({
    name: "rsi",
    params: [14],
    timeframe: 60,
    pane: "sub",
    title: "rsi(14) 1m",
  });
  assert.equal(sub.id, "backtest_indicator_rsi(14)@60");
  assert.equal(sub.isStack, false);
  assert.equal(sub.paneOptions, undefined);
});
