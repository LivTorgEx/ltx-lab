import assert from "node:assert/strict";
import { test } from "node:test";

import { CHART_SETTINGS_DF } from "../utils/chart";
import type { ChartSettings } from "../types/client/chart";
import type { KLineChartAlertLine } from "../types/client/dataAdapter";
import { OrderSide, PositionDirection } from "../types/client/direction";
import type { PositionOrder } from "../types/client/order";
import type { TradePosition } from "../types/client/trade";
import {
  BREAKEVEN_UNAVAILABLE_REASON,
  NO_TICK_SIZE_REASON,
  alertLineColor,
  breakevenRowReason,
  fillDetailRows,
  fillSideLabel,
  filledOrderSelection,
  labelUnitDisabledOptions,
  orderPnlLabel,
  orderPnlText,
  orderTriggerPrice,
  pnlPercent,
  pnlTicks,
  pnlValue,
  positionPnlText,
  positionPriceLines,
  shownAlertLines,
  previewLabelShift,
  tradingActionPlaces,
  tradingLabelOptions,
  tradingLineLayout,
  tradingParts,
  type PnlBasis,
  type TradingLabelOptions,
  type TradingLineOptions,
} from "./tradingLabels";

const LONG: PnlBasis = { side: PositionDirection.LONG, entryPrice: 100 };
const SHORT: PnlBasis = { side: PositionDirection.SHORT, entryPrice: 100 };

function settingsWith(change: {
  display?: Partial<ChartSettings["display"]>;
  tradingVisible?: boolean;
  orderHistory?: boolean;
  showFinished?: boolean;
  activeOnly?: boolean;
}): ChartSettings {
  return {
    ...CHART_SETTINGS_DF,
    display: { ...CHART_SETTINGS_DF.display, ...change.display },
    drawings: {
      ...CHART_SETTINGS_DF.drawings,
      tradingVisible:
        change.tradingVisible ?? CHART_SETTINGS_DF.drawings.tradingVisible,
    },
    orderHistory: {
      show: change.orderHistory ?? CHART_SETTINGS_DF.orderHistory.show,
    },
    position: {
      showFinished:
        change.showFinished ?? CHART_SETTINGS_DF.position.showFinished,
    },
    alerts: {
      ...CHART_SETTINGS_DF.alerts,
      activeOnly: change.activeOnly ?? CHART_SETTINGS_DF.alerts.activeOnly,
    },
  };
}

function position(change: Partial<TradePosition>): TradePosition {
  return {
    position_id: "p1",
    symbol_key: "btc-usdt",
    position_side: PositionDirection.LONG,
    quantity: 1,
    entry_price: 100,
    captured_at: 1,
    ...change,
  };
}

test("by default the trading layers draw today's parts", () => {
  assert.deepEqual(tradingParts(CHART_SETTINGS_DF), {
    openOrders: true,
    positions: true,
    liquidationPrice: false,
    breakevenPrice: false,
    // The existing keys: Historical orders on, Historical positions off.
    orderHistory: true,
    positionHistory: false,
  });
});

test("each Display row turns its part off on its own", () => {
  const parts = tradingParts(
    settingsWith({
      display: { openOrders: false, liquidationPrice: true },
      orderHistory: false,
      showFinished: true,
    })
  );

  assert.deepEqual(parts, {
    openOrders: false,
    positions: true,
    liquidationPrice: true,
    breakevenPrice: false,
    orderHistory: false,
    positionHistory: true,
  });
});

test("Hide positions and orders hides every part, whatever the rows say", () => {
  const parts = tradingParts(
    settingsWith({
      tradingVisible: false,
      display: {
        openOrders: true,
        positions: true,
        liquidationPrice: true,
        breakevenPrice: true,
      },
      orderHistory: true,
      showFinished: true,
    })
  );

  assert.deepEqual(Object.values(parts), [
    false,
    false,
    false,
    false,
    false,
    false,
  ]);
});

test("liquidation and breakeven lines are drawn only for prices above 0", () => {
  const positions = [
    position({
      position_id: "a",
      liquidation_price: 80,
      breakeven_price: 101,
    }),
    position({ position_id: "b", liquidation_price: 0, breakeven_price: 0 }),
    position({
      position_id: "c",
      liquidation_price: null,
      breakeven_price: -1,
    }),
    position({ position_id: "d" }),
    position({ position_id: "e", liquidation_price: Number.NaN }),
    // Another symbol and a closed position draw nothing.
    position({
      position_id: "f",
      symbol_key: "eth-usdt",
      liquidation_price: 90,
    }),
    position({ position_id: "g", quantity: 0, liquidation_price: 90 }),
  ];

  assert.deepEqual(
    positionPriceLines(positions, "btc-usdt", {
      liquidationPrice: true,
      breakevenPrice: true,
    }),
    [
      { id: "trade_position_liquidation_a", kind: "liquidation", price: 80 },
      { id: "trade_position_breakeven_a", kind: "breakeven", price: 101 },
    ]
  );
  assert.deepEqual(
    positionPriceLines(positions, "btc-usdt", {
      liquidationPrice: true,
      breakevenPrice: false,
    }),
    [{ id: "trade_position_liquidation_a", kind: "liquidation", price: 80 }]
  );
  assert.deepEqual(
    positionPriceLines(positions, "btc-usdt", {
      liquidationPrice: false,
      breakevenPrice: false,
    }),
    []
  );
});

test("the Breakeven row says why while no position carries a breakeven price", () => {
  assert.equal(breakevenRowReason([]), BREAKEVEN_UNAVAILABLE_REASON);
  assert.equal(
    breakevenRowReason([
      { breakeven_price: null },
      { breakeven_price: 0 },
      { breakeven_price: undefined },
    ]),
    BREAKEVEN_UNAVAILABLE_REASON
  );
  assert.equal(
    breakevenRowReason([{ breakeven_price: null }, { breakeven_price: 99.5 }]),
    null
  );
});

test("Ticks is disabled without a tick size, and a stored Ticks shows Value there", () => {
  for (const tickSize of [null, 0, -0.1, Number.NaN]) {
    assert.deepEqual(labelUnitDisabledOptions(tickSize), [
      { value: "ticks", reason: NO_TICK_SIZE_REASON },
    ]);
  }
  assert.deepEqual(labelUnitDisabledOptions(0.5), []);

  const stored = { tpSlLabel: "ticks", positionPnl: "ticks" } as const;
  assert.deepEqual(tradingLabelOptions(stored, null), {
    tpSl: "value",
    positionPnl: "value",
    tickSize: null,
  });
  assert.deepEqual(tradingLabelOptions(stored, 0.5), {
    tpSl: "ticks",
    positionPnl: "ticks",
    tickSize: 0.5,
  });
});

test("P&L in percent, ticks and value follows the side of the position", () => {
  // Long: up is profit.
  assert.equal(pnlPercent(110, LONG), 10);
  assert.equal(pnlTicks(110, LONG, 0.5), 20);
  assert.equal(pnlValue(110, LONG, 2), 20);
  // Short: up is loss, and a negative quantity counts by its size.
  assert.equal(pnlPercent(110, SHORT), -10);
  assert.equal(pnlTicks(110, SHORT, 0.5), -20);
  assert.equal(pnlValue(110, SHORT, -2), -20);
  assert.equal(pnlValue(95, SHORT, 2), 10);
  // No entry price or tick size: nothing to measure.
  assert.equal(pnlPercent(110, { ...LONG, entryPrice: 0 }), null);
  assert.equal(pnlTicks(110, LONG, null), null);
});

test("a position line's P&L text follows Position P&L at the last price", () => {
  const options = (
    positionPnl: TradingLabelOptions["positionPnl"]
  ): TradingLabelOptions => ({ tpSl: "value", positionPnl, tickSize: 0.5 });

  // Value: the money PnL as the label has always shown it.
  assert.equal(positionPnlText(options("value"), 110, LONG, 2), "20");
  assert.equal(positionPnlText(options("value"), 110, SHORT, 2), "-20");
  assert.equal(positionPnlText(options("value"), 100, LONG, 2), null);
  assert.equal(positionPnlText(options("percentage"), 110, LONG, 2), "+10.00%");
  assert.equal(
    positionPnlText(options("percentage"), 110, SHORT, 2),
    "-10.00%"
  );
  assert.equal(positionPnlText(options("ticks"), 110, LONG, 2), "+20 ticks");
  assert.equal(positionPnlText(options("ticks"), 99.5, LONG, 2), "-1 tick");
  assert.equal(positionPnlText(options("ticks"), 99.9, LONG, 2), "0 ticks");
  // Without a last price the label has no P&L part.
  assert.equal(positionPnlText(options("percentage"), null, LONG, 2), null);
});

test("a TP/SL label states its Est. PnL in the TP/SL unit at the trigger price", () => {
  const percentage = { tpSl: "percentage", tickSize: 0.5 } as const;
  const ticks = { tpSl: "ticks", tickSize: 0.5 } as const;

  // Take profit of a long at 105, stop loss of a short at 102.
  assert.equal(
    orderPnlText(5, 105, orderPnlLabel("take_profit_market", percentage, LONG)),
    "Est. PnL +5.00%"
  );
  assert.equal(
    orderPnlText(-2, 102, orderPnlLabel("stop_market", percentage, SHORT)),
    "Est. PnL -2.00%"
  );
  assert.equal(
    orderPnlText(-1, 99, orderPnlLabel("stop_market", ticks, LONG)),
    "Est. PnL -2 ticks"
  );
  assert.equal(
    orderPnlText(3, 98.5, orderPnlLabel("take_profit", ticks, SHORT)),
    "Est. PnL +3 ticks"
  );
  // A limit order is not a TP/SL: it keeps the Value text.
  assert.equal(
    orderPnlText(12, 112, orderPnlLabel("limit", percentage, LONG)),
    "Est. PnL +12"
  );
});

test("the Value TP/SL text is today's estimated close PnL", () => {
  const value = orderPnlLabel(
    "stop_market",
    { tpSl: "value", tickSize: 0.5 },
    LONG
  );

  assert.equal(orderPnlText(12, 112, value), "Est. PnL +12");
  assert.equal(orderPnlText(-3.456, 96, value), "Est. PnL -3.46");
  assert.equal(orderPnlText(0, 100, value), "Est. PnL 0");
  assert.equal(orderPnlText(12, 112, undefined), "Est. PnL +12");
  // An order that closes no position has no Est. PnL part.
  assert.equal(orderPnlText(null, 112, value), "");
});

test("the TP/SL trigger price is the stop price of a stop limit, else the line's price", () => {
  // A stop limit triggers at its stop price, not at its limit price.
  assert.equal(
    orderTriggerPrice({ display_price: 101, price: 101, stop_price: 100 }),
    100
  );
  // A stop market (no limit price) triggers at its line, the amended price while dragged.
  assert.equal(
    orderTriggerPrice({ display_price: 98, price: null, stop_price: 100 }),
    98
  );
  assert.equal(
    orderTriggerPrice({ display_price: 101, price: 101, stop_price: null }),
    101
  );
});

test("a line's label sits by Label alignment and its line starts by Extend lines left", () => {
  const today = tradingLineLayout(1000, 100, {
    extendLeft: false,
    alignment: "left",
  });
  // Today's place: the label at 20 % of the width, the TP/SL button at 55 %.
  assert.deepEqual(today, { labelX: 200, lineStartX: 200, actionX: 550 });

  assert.deepEqual(
    tradingLineLayout(1000, 100, { extendLeft: true, alignment: "left" }),
    { labelX: 200, lineStartX: 0, actionX: 550 }
  );
  assert.deepEqual(
    tradingLineLayout(1000, 100, { extendLeft: false, alignment: "center" }),
    { labelX: 450, lineStartX: 450, actionX: 554 }
  );
  // Right: the label ends at the price axis, the line starts where a Left line does, and
  // the TP/SL button (40 px) sits before the label.
  assert.deepEqual(
    tradingLineLayout(1000, 100, { extendLeft: false, alignment: "right" }, 40),
    { labelX: 900, lineStartX: 200, actionX: 856 }
  );
  assert.deepEqual(
    tradingLineLayout(1000, 100, { extendLeft: true, alignment: "right" }),
    { labelX: 900, lineStartX: 0, actionX: 896 }
  );
  // A label wider than the pane starts at its left edge.
  assert.equal(
    tradingLineLayout(80, 100, { extendLeft: false, alignment: "center" })
      .labelX,
    0
  );
});

test("a left-aligned position line's TP/SL button never covers its label on a narrow pane, and the label keeps its place", () => {
  const left: TradingLineOptions = { extendLeft: false, alignment: "left" };
  // A wide pane: the button (38 px) stays at 55 %, clear of the label; also when the label
  // ends right at the 4 px gap before it.
  assert.deepEqual(tradingLineLayout(1000, 300, left, 38), {
    labelX: 200,
    lineStartX: 200,
    actionX: 550,
  });
  assert.equal(tradingLineLayout(1000, 346, left, 38).actionX, 550);
  // A 400 px pane: 55 % (220 px) lies inside the 154 px label from 80 px, so the button sits
  // right after the label; the label stays at 20 %.
  assert.deepEqual(tradingLineLayout(400, 154, left, 38), {
    labelX: 80,
    lineStartX: 80,
    actionX: 238,
  });
  // A 250 px pane: no room after the 160 px label from 50 px, so the button sits right before
  // it.
  assert.deepEqual(tradingLineLayout(250, 160, left, 38), {
    labelX: 50,
    lineStartX: 50,
    actionX: 8,
  });
  // Less room before the label than the button needs: it starts at the pane's left edge.
  assert.equal(tradingLineLayout(200, 150, left, 38).actionX, 0);
});

test("the TP/SL button's places beside a label anywhere on its line follow Label alignment, best first", () => {
  // Left, the 100 px label at its own place (20 %): 55 % first, then right after the label, then
  // right before it.
  assert.deepEqual(tradingActionPlaces(1000, 200, 100, "left", 38), [
    { side: "share", x: 550 },
    { side: "after", x: 304 },
    { side: "before", x: 158 },
  ]);
  // The label moved right along its line past 55 %: right after it, then right before it.
  assert.deepEqual(tradingActionPlaces(1000, 600, 100, "left", 38), [
    { side: "after", x: 704 },
    { side: "before", x: 558 },
  ]);
  // Center: right after the label, then right before it; Right the other way round.
  assert.deepEqual(tradingActionPlaces(1000, 450, 100, "center", 38), [
    { side: "after", x: 554 },
    { side: "before", x: 408 },
  ]);
  assert.deepEqual(tradingActionPlaces(1000, 900, 100, "right", 38), [
    { side: "before", x: 858 },
    { side: "after", x: 1004 },
  ]);
});

test("a preview line's label moves left to end at the price axis on a narrow pane; one wider than the pane is not drawn", () => {
  // A wide pane: the label at 20 % of it fits, so it stays.
  assert.equal(previewLabelShift(200, 420, 1000), 0);
  // A 200 px pane: the 180 px label at 20 % would run 20 px under the price axis, so it moves
  // left until it ends at the axis; one as wide as the pane starts at its left edge.
  assert.equal(previewLabelShift(40, 220, 200), -20);
  assert.equal(previewLabelShift(40, 240, 200), -40);
  // A label wider than the pane has no place.
  assert.equal(previewLabelShift(40, 250, 200), null);
  // A button before a label at the pane's left edge: both move right into the pane.
  assert.equal(previewLabelShift(-21, 100, 200), 21);
});

test("a fill marker click tells its chart's popover the fill and the click point", () => {
  const order: PositionOrder = {
    id: 7,
    price: 101.5,
    qty: -2,
    side: OrderSide.SELL,
    order_type: "take_profit_market",
    status: "filled",
    qty_filled: 2,
    realized_pnl: 3,
    fee: 0.1,
    original_id: "ex-7",
    note: "closed by TP",
  };

  assert.deepEqual(
    filledOrderSelection(order, "chart-1", { pageX: 40, pageY: 60 }),
    {
      order,
      chartId: "chart-1",
      anchor: { pageX: 40, pageY: 60 },
    }
  );
  assert.equal(
    filledOrderSelection(order, "chart-1", { pageX: 40 }).anchor,
    null
  );

  assert.equal(fillSideLabel(order), "Sell");
  assert.equal(fillSideLabel({ qty: 1 }), "Buy");
  assert.deepEqual(
    fillDetailRows(order, (price) => price.toFixed(2)).map((row) => [
      row.label,
      row.value,
    ]),
    [
      ["Type", "Take Profit Market"],
      ["Price", "101.50"],
      ["Stop price", "—"],
      ["Qty", "2.00"],
      ["Qty filled", "2.00"],
      ["Amount", "203 $"],
      ["Realized PnL", "3.00 $"],
      ["Fee", "0.1000 $"],
      ["Status", "filled"],
      ["Order ID", "ex-7"],
      ["Notes", "closed by TP"],
    ]
  );
});

test("a fill's price and stop price are written as the price axis writes them", () => {
  // A run's end close at a synthetic forecast close, on a symbol with 6 price decimals.
  const order: PositionOrder = {
    id: 257,
    price: 0.0072459649402390434,
    stop_price: 0.0072459649402390434,
    qty: -372,
    side: OrderSide.SELL,
    order_type: "market",
  };
  const rows = fillDetailRows(order, (price) => price.toFixed(6));
  assert.equal(rows.find((row) => row.id === "price")?.value, "0.007246");
  assert.equal(rows.find((row) => row.id === "stop_price")?.value, "0.007246");
});

test("an alert that can no longer trigger is dimmed, and hidden with active only", () => {
  const alerts: KLineChartAlertLine[] = [
    { id: "a", price: 100, label: "Above", color: "#ea580c" },
    { id: "b", price: 90, label: "Below", active: false },
    { id: "c", price: 95, label: "Cross", active: true },
  ];

  assert.deepEqual(
    shownAlertLines(alerts, settingsWith({})).map((alert) => alert.id),
    ["a", "b", "c"]
  );
  assert.deepEqual(
    shownAlertLines(alerts, settingsWith({ activeOnly: true })).map(
      (alert) => alert.id
    ),
    ["a", "c"]
  );
  // Display Price alerts off: no alert lines.
  assert.deepEqual(
    shownAlertLines(alerts, settingsWith({ display: { priceAlerts: false } })),
    []
  );

  assert.equal(
    alertLineColor("#ea580c", { isLoading: false, active: true }),
    "#ea580c"
  );
  assert.equal(
    alertLineColor("#ea580c", { isLoading: false, active: false }),
    "rgba(234, 88, 12, 0.45)"
  );
  // Waiting for its update: the look it has always had.
  assert.equal(
    alertLineColor("#ea580c", { isLoading: true, active: false }),
    "#ea580c73"
  );
});
