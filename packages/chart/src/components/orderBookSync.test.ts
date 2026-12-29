import assert from "node:assert/strict";
import { test } from "node:test";

import type {
  Chart,
  KLineData,
  OverlayCreate,
  OverlayFilter,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { orderBookLabelText } from "../overlays/orderBookLine";
import { orderBookSpread } from "../overlays/orderBookSpread";
import type {
  MarketDecision,
  MarketDecisionOrderBookLevel,
} from "../types/client/marketDecision";
import {
  ORDER_BOOK_LINES_GROUP,
  ORDER_BOOK_SPREAD_ID,
  orderBookLines,
  orderBookSpreadBlock,
  syncOrderBookLines,
  syncOrderBookSpread,
  type OrderBook,
  type OrderBookChart,
  type OrderBookSpreadChart,
} from "./orderBookSync";

const T0 = Date.UTC(2026, 11, 27, 10, 0, 0);
const MINUTE = 60_000;

/**
 * A chart that records the overlay calls the order book layer makes, in order; each one
 * repaints the overlay's pane and the time axis. Its symbol has 4 price decimals, and it holds
 * `bars`.
 */
function fakeChart(bars: KLineData[] = []) {
  const calls: {
    create: Parameters<Chart["createOverlay"]>[0][];
    override: Partial<OverlayCreate>[];
    remove: (OverlayFilter | undefined)[];
    /** Every call in order: "create:<ids>", "override:<id or group>", "remove:<id>". */
    log: string[];
  } = { create: [], override: [], remove: [], log: [] };
  const chart: OrderBookChart & OrderBookSpreadChart = {
    createOverlay(value) {
      calls.create.push(value);
      const ids = (Array.isArray(value) ? value : [value]).map((item) =>
        typeof item === "string" ? item : item.id
      );
      calls.log.push(`create:${ids.join(",")}`);
      return null;
    },
    overrideOverlay(override) {
      calls.override.push(override);
      calls.log.push(`override:${override.id ?? override.groupId ?? ""}`);
      return true;
    },
    removeOverlay(filter) {
      calls.remove.push(filter);
      calls.log.push(`remove:${filter?.id ?? ""}`);
      return true;
    },
    getDataList: () => bars,
    getSymbol: () => ({
      ticker: "TEST",
      pricePrecision: 4,
      volumePrecision: 0,
    }),
    getThousandsSeparator: () => ({
      sign: "",
      format: (value: string | number) => String(value),
    }),
    getDecimalFold: () => ({
      threshold: 3,
      format: (value: string | number) => String(value),
    }),
  };
  const clear = () => {
    calls.create = [];
    calls.override = [];
    calls.remove = [];
    calls.log = [];
  };
  return { chart, calls, clear };
}

function level(
  price: number,
  quantity: number,
  totalAmount: number,
  timeStart = T0
): MarketDecisionOrderBookLevel {
  return {
    price,
    quantity,
    total_amount: totalAmount,
    filled: null,
    time_start: timeStart,
    duration: 0,
  };
}

function book(
  asks: MarketDecisionOrderBookLevel[],
  bids: MarketDecisionOrderBookLevel[],
  summed: { bid: number; ask: number } = { bid: 1_200_000, ask: 900_000 }
): OrderBook {
  return {
    asks,
    bids,
    ask_amount: summed.ask,
    ask_price: 10.0005,
    bid_amount: summed.bid,
    bid_price: 9.9995,
  };
}

const ASK_0 = level(10.2, 1000, 10_200);
const ASK_1 = level(10.5, 2000, 31_200);
const BID_0 = level(9.8, 1500, 14_700);
const BID_1 = level(9.5, 500, 19_450);

function points(price: number, timeStart = T0) {
  return [
    { timestamp: timeStart, value: price },
    { timestamp: timeStart + 1, value: price },
  ];
}

test("bug 00341: the first book frame draws a line per level, asks then bids, each with its level's label, in one chart call", () => {
  const { chart, calls } = fakeChart();
  const drawn = syncOrderBookLines(
    chart,
    new Map(),
    orderBookLines(book([ASK_0, ASK_1], [BID_0, BID_1]))
  );

  const labels = {
    order_book_ask_0: orderBookLabelText(ASK_0),
    order_book_ask_1: orderBookLabelText(ASK_1),
    order_book_bid_0: orderBookLabelText(BID_0),
    order_book_bid_1: orderBookLabelText(BID_1),
  };
  assert.equal(labels.order_book_ask_0, "10.20k₮ [10.20k₮] ");
  const line = (id: string, side: "ask" | "bid", price: number) => ({
    name: "orderBookLine",
    id,
    groupId: ORDER_BOOK_LINES_GROUP,
    points: points(price),
    extendData: { side, labels },
  });
  assert.deepEqual(calls.log, [
    "create:order_book_ask_0,order_book_ask_1,order_book_bid_0,order_book_bid_1",
  ]);
  assert.deepEqual(calls.create, [
    [
      line("order_book_ask_0", "ask", 10.2),
      line("order_book_ask_1", "ask", 10.5),
      line("order_book_bid_0", "bid", 9.8),
      line("order_book_bid_1", "bid", 9.5),
    ],
  ]);
  assert.deepEqual(
    [...drawn.keys()],
    [
      "order_book_ask_0",
      "order_book_ask_1",
      "order_book_bid_0",
      "order_book_bid_1",
    ]
  );
});

test("bug 00341: a book frame that draws the same lines makes no chart call", () => {
  const { chart, calls, clear } = fakeChart();
  let drawn = syncOrderBookLines(
    chart,
    new Map(),
    orderBookLines(book([ASK_0, ASK_1], [BID_0, BID_1]))
  );
  clear();

  // A later frame of a quiet market: the levels are older and one amount moved by less than
  // its label shows (21,000 and 21,000.0105 both read "21.00k₮").
  drawn = syncOrderBookLines(
    chart,
    drawn,
    orderBookLines(
      book(
        [
          { ...ASK_0, duration: 30 },
          { ...ASK_1, quantity: 2000.001, duration: 30 },
        ],
        [
          { ...BID_0, duration: 30 },
          { ...BID_1, duration: 30 },
        ]
      )
    )
  );
  assert.deepEqual(calls.log, []);
  assert.equal(drawn.size, 4);
});

test("bug 00341: new amounts on every line are one chart call, and it gives each line its level's new label", () => {
  const { chart, calls, clear } = fakeChart();
  const drawn = syncOrderBookLines(
    chart,
    new Map(),
    orderBookLines(book([ASK_0, ASK_1], [BID_0, BID_1]))
  );
  clear();

  const asks = [level(10.2, 1100, 11_220), level(10.5, 2100, 33_270)];
  const bids = [level(9.8, 1400, 13_720), level(9.5, 600, 19_420)];
  syncOrderBookLines(chart, drawn, orderBookLines(book(asks, bids)));

  // Before, each line was updated on its own: four repaints for this frame.
  assert.deepEqual(calls.log, [`override:${ORDER_BOOK_LINES_GROUP}`]);
  assert.deepEqual(calls.override, [
    {
      groupId: ORDER_BOOK_LINES_GROUP,
      extendData: {
        labels: {
          order_book_ask_0: "11.22k₮ [11.22k₮] ",
          order_book_ask_1: "22.05k₮ [33.27k₮] ",
          order_book_bid_0: "13.72k₮ [13.72k₮] ",
          order_book_bid_1: "5.70k₮ [19.42k₮] ",
        },
      },
    },
  ]);
});

test("bug 00341: a level at another price moves only its own line; its new label comes with the lines' group", () => {
  const { chart, calls, clear } = fakeChart();
  const drawn = syncOrderBookLines(
    chart,
    new Map(),
    orderBookLines(book([ASK_0, ASK_1], [BID_0, BID_1]))
  );
  clear();

  const moved = level(10.6, 2000, 31_400, T0 + MINUTE);
  const next = syncOrderBookLines(
    chart,
    drawn,
    orderBookLines(book([ASK_0, moved], [BID_0, BID_1]))
  );

  assert.deepEqual(calls.log, [
    "override:order_book_ask_1",
    `override:${ORDER_BOOK_LINES_GROUP}`,
  ]);
  assert.deepEqual(calls.override.at(0), {
    id: "order_book_ask_1",
    points: points(10.6, T0 + MINUTE),
  });
  assert.equal(next.get("order_book_ask_1")?.price, 10.6);
  assert.equal(next.get("order_book_ask_0")?.price, 10.2);
});

test("bug 00341: lines the book no longer has are removed after the new ones are created, and no book removes every line once", () => {
  const { chart, calls, clear } = fakeChart();
  let drawn = syncOrderBookLines(
    chart,
    new Map(),
    orderBookLines(book([ASK_0, ASK_1], [BID_0, BID_1]))
  );
  clear();

  const bid2 = level(9.2, 3000, 47_050);
  drawn = syncOrderBookLines(
    chart,
    drawn,
    orderBookLines(book([ASK_0], [BID_0, BID_1, bid2]))
  );
  // Created first, so the new line's z-level is the pane's count with the old lines in it.
  assert.deepEqual(calls.log, [
    "create:order_book_bid_2",
    "remove:order_book_ask_1",
  ]);
  clear();

  // "Order book lines" off, the market replayed or another symbol: no book.
  drawn = syncOrderBookLines(chart, drawn, orderBookLines(null));
  assert.deepEqual(calls.log, [
    "remove:order_book_ask_0",
    "remove:order_book_bid_0",
    "remove:order_book_bid_1",
    "remove:order_book_bid_2",
  ]);
  assert.equal(drawn.size, 0);
  clear();

  syncOrderBookLines(chart, drawn, orderBookLines(null));
  assert.deepEqual(calls.log, []);
});

function decision(price: number, orderBook: OrderBook | null): MarketDecision {
  const candle = {
    min: price,
    max: price,
    enter: price,
    exit: price,
    qty: 0,
    asset: 0,
    qtym: 0,
    masset: 0,
  };
  return {
    time: T0,
    system_time: T0,
    symbol_key: "exchange#base-quote#swap",
    price,
    candle,
    fc: null,
    ntp_5s: 0,
    tdt: null,
    order_book: orderBook,
    oi: null,
  };
}

test("bug 00341: with bars loaded the spread block repaints only when its text changes, not on every price", () => {
  const { chart, calls, clear } = fakeChart([
    { timestamp: T0, open: 10, high: 10, low: 10, close: 10 },
  ]);
  const theme = DEFAULT_CHART_THEME;
  const levels = book([ASK_0], [BID_0]);
  const sync = (drawn: string | null, next: MarketDecision | null) =>
    syncOrderBookSpread(chart, drawn, orderBookSpreadBlock(chart, next, theme));

  const spread = orderBookSpread(levels);
  assert.ok(spread !== null);
  assert.equal(spread.bidAmount, 1_200_000);

  let drawn = sync(null, decision(10, levels));
  assert.deepEqual(calls.log, [`create:${ORDER_BOOK_SPREAD_ID}`]);
  assert.deepEqual(calls.create, [
    {
      name: "orderBookSpread",
      id: ORDER_BOOK_SPREAD_ID,
      points: [{ value: 10 }],
      extendData: {
        ...spread,
        background: theme.background,
        border: theme.border,
        foreground: theme.foreground,
        fontFamily: theme.fontFamily,
      },
    },
  ]);
  clear();

  // The block follows the last bar's close on its own; a new price is no repaint.
  drawn = sync(drawn, decision(10.0001, levels));
  assert.deepEqual(calls.log, []);

  // The summed bids now read "1.25m₮" instead of "1.20m₮".
  drawn = sync(
    drawn,
    decision(10.0001, book([ASK_0], [BID_0], { bid: 1_250_000, ask: 900_000 }))
  );
  assert.deepEqual(calls.log, [`override:${ORDER_BOOK_SPREAD_ID}`]);
  clear();

  // The theme changes the block's look.
  drawn = syncOrderBookSpread(
    chart,
    drawn,
    orderBookSpreadBlock(
      chart,
      decision(
        10.0001,
        book([ASK_0], [BID_0], { bid: 1_250_000, ask: 900_000 })
      ),
      { ...theme, background: "#ffffff" }
    )
  );
  assert.deepEqual(calls.log, [`override:${ORDER_BOOK_SPREAD_ID}`]);
  clear();

  // No best ask: no spread, so the block goes, once.
  const noAsk: OrderBook = { ...levels, ask_price: null };
  drawn = sync(drawn, decision(10.0001, noAsk));
  assert.deepEqual(calls.log, [`remove:${ORDER_BOOK_SPREAD_ID}`]);
  assert.equal(drawn, null);
  clear();
  drawn = sync(drawn, decision(10.0002, noAsk));
  drawn = sync(drawn, null);
  assert.deepEqual(calls.log, []);
});

test("bug 00341: before a bar loads the spread block moves with the decision's price", () => {
  const { chart, calls, clear } = fakeChart();
  const levels = book([ASK_0], [BID_0]);
  const sync = (drawn: string | null, next: MarketDecision) =>
    syncOrderBookSpread(
      chart,
      drawn,
      orderBookSpreadBlock(chart, next, DEFAULT_CHART_THEME)
    );

  const drawn = sync(null, decision(10, levels));
  clear();
  sync(drawn, decision(10.0001, levels));
  assert.deepEqual(calls.log, [`override:${ORDER_BOOK_SPREAD_ID}`]);
  assert.deepEqual(calls.override.at(0)?.points, [{ value: 10.0001 }]);
});
