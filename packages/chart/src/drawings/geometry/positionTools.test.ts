import assert from "node:assert/strict";
import { test } from "node:test";

import { DRAWING_DEFAULTS } from "../drawingDefaults";
import type { DrawingPrimitive } from "../figures";
import type { PositionTool, RiskRewardProperties } from "../types";
import {
  firstTouch,
  placedPositionPoints,
  positionLabels,
  positionOutcome,
  positionPnl,
  positionPlacementScale,
  positionPrimitives,
  positionQuantity,
  positionRiskAmount,
  positionStats,
  qtyText,
  shareEndTime,
  type PositionBar,
} from "./positionTools";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const LONG = { entry: 100, profit: 110, stop: 95 };
const SHORT = { entry: 100, profit: 92, stop: 104 };

function inputs(
  change: Partial<RiskRewardProperties["inputs"]> = {}
): RiskRewardProperties["inputs"] {
  return { ...DRAWING_DEFAULTS.riskReward("longPosition").inputs, ...change };
}

function bar(
  minute: number,
  high: number,
  low: number,
  close = (high + low) / 2
): PositionBar {
  return { timestamp: T0 + minute * MINUTE, high, low, close };
}

test("the risk is a share of the account in percents and the amount itself in money", () => {
  assert.equal(positionRiskAmount(inputs()), 250);
  assert.equal(
    positionRiskAmount(inputs({ riskDisplayMode: "money", risk: 30 })),
    30
  );
});

test("a long position's Qty loses the risk at the stop: RiskSize / (Entry − Stop) / LotSize", () => {
  assert.equal(positionQuantity(LONG, inputs()).qty, 50);
  assert.equal(positionQuantity(LONG, inputs({ lotSize: 2 })).qty, 25);
  assert.equal(
    positionQuantity(LONG, inputs({ riskDisplayMode: "money", risk: 30 })).qty,
    6
  );
});

test("a short position's Qty counts the stop above the entry", () => {
  assert.equal(positionQuantity(SHORT, inputs()).qty, 62.5);
});

test("the leverage caps the quantity at Account · Leverage / Entry / LotSize", () => {
  const capped = positionQuantity(LONG, inputs({ leverage: 2 }));
  assert.equal(capped.byRisk, 50);
  assert.equal(capped.byLeverage, 20);
  assert.equal(capped.qty, 20);
  // A leverage that buys more than the risk allows does not raise it.
  assert.equal(positionQuantity(LONG, inputs({ leverage: 10 })).qty, 50);
  // Without a stop distance only the leverage limits it; without a leverage nothing does.
  const flat = { entry: 100, profit: 110, stop: 100 };
  assert.equal(positionQuantity(flat, inputs({ leverage: 3 })).qty, 30);
  assert.equal(positionQuantity(flat, inputs()).qty, 0);
});

test("Qty precision rounds the quantity down to its decimals", () => {
  assert.equal(positionQuantity(SHORT, inputs({ qtyPrecision: 0 })).qty, 62);
  assert.equal(positionQuantity(SHORT, inputs({ qtyPrecision: 1 })).qty, 62.5);
  // 0.3 / 0.1 is 2.999… in floating point: still 3 whole units.
  const tiny = { entry: 1, profit: 2, stop: 0.9 };
  assert.equal(
    positionQuantity(
      tiny,
      inputs({ riskDisplayMode: "money", risk: 0.3, qtyPrecision: 0 })
    ).qty,
    3
  );
  assert.equal(qtyText(62, 2), "62.00");
  assert.equal(qtyText(1 / 3, null), "0.3333");
  assert.equal(qtyText(50, null), "50");
});

test("the balance at the target and at the stop follows the P&L of the quantity", () => {
  const long = positionStats("longPosition", LONG, inputs(), 0.01);
  assert.equal(long.profitAmount, 500);
  assert.equal(long.profitBalance, 1500);
  assert.equal(long.stopAmount, 250);
  assert.equal(long.stopBalance, 750);
  assert.equal(long.riskReward, 2);
  assert.equal(long.profitTicks, 1000);
  const short = positionStats("shortPosition", SHORT, inputs(), null);
  assert.equal(short.profitAmount, 500);
  assert.equal(short.stopAmount, 250);
  assert.equal(short.profitBalance, 1500);
  assert.equal(short.stopBalance, 750);
  assert.equal(short.profitTicks, null);
  assert.equal(positionPnl("shortPosition", 100, 101, 2, 1), -2);
});

test("a bar that reaches both levels closes the position at the stop", () => {
  assert.equal(firstTouch("longPosition", LONG, bar(1, 111, 94)), "stop");
  assert.equal(firstTouch("longPosition", LONG, bar(1, 111, 96)), "profit");
  assert.equal(firstTouch("longPosition", LONG, bar(1, 101, 99)), null);
  assert.equal(firstTouch("shortPosition", SHORT, bar(1, 105, 91)), "stop");
  assert.equal(firstTouch("shortPosition", SHORT, bar(1, 101, 91)), "profit");
});

test("the walk starts after the entry bar and stops at the first touch or the end time", () => {
  const bars = [
    bar(0, 120, 80),
    bar(1, 105, 97, 104),
    bar(2, 111, 99),
    bar(3, 101, 90),
  ];
  assert.deepEqual(
    positionOutcome("longPosition", LONG, bars, T0, T0 + 10 * MINUTE),
    { kind: "profit", price: 110, timestamp: T0 + 2 * MINUTE }
  );
  assert.deepEqual(
    positionOutcome("longPosition", LONG, bars, T0, T0 + MINUTE),
    { kind: "open", price: 104, timestamp: T0 + MINUTE }
  );
  assert.deepEqual(
    positionOutcome(
      "longPosition",
      LONG,
      bars,
      T0 + 5 * MINUTE,
      T0 + 9 * MINUTE
    ),
    { kind: "open", price: null, timestamp: null }
  );
});

test("the labels show the target, the stop, the P&L, Qty, ratio and the balance once closed", () => {
  const stats = positionStats("longPosition", LONG, inputs(), 0.01);
  const closed = positionLabels(
    stats,
    { kind: "profit", price: 110, timestamp: T0 },
    500,
    1000,
    { qtyPrecision: null, compact: false },
    (price) => price.toFixed(2)
  );
  assert.deepEqual(closed, {
    target: ["Target: 10.00 (10.00%) 1000, Amount: 500.00"],
    stop: ["Stop: 5.00 (5.00%) 500, Amount: 250.00"],
    center: [
      "Closed P&L: 500.00, Qty: 50",
      "Risk/Reward Ratio: 2.00",
      "Balance: 1500.00",
    ],
  });
  const compact = positionLabels(
    stats,
    { kind: "open", price: 104, timestamp: T0 },
    200,
    1000,
    { qtyPrecision: 1, compact: true },
    (price) => price.toFixed(2)
  );
  assert.deepEqual(compact.target, ["10.00 (10.00%), 500.00"]);
  assert.deepEqual(compact.center, ["200.00, 50.0", "2.00"]);
});

function positionGeometry(
  tool: PositionTool,
  labels: boolean,
  exit: { x: number; y: number } | null
): DrawingPrimitive[] {
  const properties = DRAWING_DEFAULTS.riskReward(tool);
  return positionPrimitives({
    properties,
    entry: { x: 100, y: 200 },
    profit: { x: 300, y: 100 },
    stop: { x: 300, y: 250 },
    exit,
    outcome: "open",
    labels: labels
      ? { target: ["target"], stop: ["stop"], center: ["centre"] }
      : null,
    box: { width: 800, height: 400 },
    measure: (text) => text.length * 6,
  });
}

test("a position draws its areas from the entry time to the end time and its entry line", () => {
  const primitives = positionGeometry("longPosition", false, null);
  assert.deepEqual(
    primitives.map(({ key }) => key),
    ["profit", "stop", "entry"]
  );
  const [profit, stop, entry] = primitives;
  assert.ok(profit?.kind === "polygon" && stop?.kind === "polygon");
  assert.deepEqual(profit.points, [
    { x: 100, y: 200 },
    { x: 300, y: 200 },
    { x: 300, y: 100 },
    { x: 100, y: 100 },
  ]);
  assert.deepEqual(
    stop.points.map(({ y }) => y),
    [200, 200, 250, 250]
  );
  assert.ok(entry?.kind === "segment");
  assert.deepEqual(
    [entry.from, entry.to],
    [
      { x: 100, y: 200 },
      { x: 300, y: 200 },
    ]
  );
});

test("the labels sit past the profit and stop edges and on the entry; the trade line ends at the close", () => {
  const primitives = positionGeometry("longPosition", true, { x: 250, y: 120 });
  const at = (key: string) => {
    const item = primitives.find((primitive) => primitive.key === key);
    assert.ok(item?.kind === "text", key);
    return item.at.y;
  };
  assert.ok(at("label:target:0") < 100);
  assert.ok(at("label:stop:0") > 250);
  assert.ok(at("label:center:0") < 200 && at("label:center:0") > 180);
  const trade = primitives.find(({ key }) => key === "trade");
  assert.ok(trade?.kind === "segment");
  assert.equal(trade.stroke.style, "dashed");
  assert.deepEqual(trade.to, { x: 250, y: 120 });
});

test("one click places the profit and stop levels at the default distance and end time", () => {
  const scale = {
    timeAt: (index: number) => T0 + index * MINUTE,
    priceSpan: 50,
  };
  const entry = { dataIndex: 10, timestamp: T0 + 10 * MINUTE, value: 100 };
  assert.deepEqual(placedPositionPoints("longPosition", entry, scale), [
    entry,
    { dataIndex: 30, timestamp: T0 + 30 * MINUTE, value: 105 },
    { dataIndex: 30, timestamp: T0 + 30 * MINUTE, value: 95 },
  ]);
  const short = placedPositionPoints("shortPosition", entry, scale);
  assert.deepEqual(
    short?.map(({ value }) => value),
    [100, 95, 105]
  );
  // A pane without a price span still gets a distance; an unknown end time places nothing.
  const flat = placedPositionPoints("longPosition", entry, {
    ...scale,
    priceSpan: 0,
  });
  assert.equal(flat?.[1]?.value, 101);
  assert.equal(
    placedPositionPoints("longPosition", entry, {
      timeAt: () => null,
      priceSpan: 50,
    }),
    null
  );
});

test("a placement scale reads bar times and counts on by whole bars past them", () => {
  const bars = [0, 1, 2].map((index) => ({ timestamp: T0 + index * MINUTE }));
  const scale = positionPlacementScale(bars, MINUTE, 300);
  assert.equal(scale.priceSpan, 300);
  assert.equal(scale.timeAt(1), T0 + MINUTE);
  assert.equal(scale.timeAt(22), T0 + 22 * MINUTE);
  assert.equal(scale.timeAt(-2), T0 - 2 * MINUTE);
  // Without one bar's length there is no time past the bars; without bars none at all.
  const unknown = positionPlacementScale(bars, null, 300);
  assert.equal(unknown.timeAt(2), T0 + 2 * MINUTE);
  assert.equal(unknown.timeAt(3), null);
  assert.equal(positionPlacementScale([], MINUTE, 300).timeAt(0), null);
});

test("the profit and stop points share the end time when one of them is dragged", () => {
  const points = [
    { timestamp: T0, value: 100 },
    { timestamp: T0 + 5 * MINUTE, value: 110, dataIndex: 5 },
    { timestamp: T0 + 9 * MINUTE, value: 95 },
  ];
  shareEndTime(points, 1);
  assert.equal(points[2]?.timestamp, T0 + 5 * MINUTE);
  assert.equal(points[2]?.dataIndex, 5);
  points[0] = { timestamp: T0 + MINUTE, value: 101 };
  shareEndTime(points, 0);
  assert.equal(points[1]?.timestamp, T0 + 5 * MINUTE);
});
