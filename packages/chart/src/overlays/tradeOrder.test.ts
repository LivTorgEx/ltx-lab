import assert from "node:assert/strict";
import { test } from "node:test";
import type { OverlayCreate } from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import {
  paneAxisLabels,
  PRICE_LABEL_HEIGHT,
  type FixedLabel,
  type PaneAxisLabelOverlay,
  type PaneAxisLabels,
} from "../display/priceScaleLabels";
import {
  placeOnLines,
  type LinePlace,
  type StackedLineLabel,
} from "../legend/legendArea";
import { tradingRowBox } from "../navigation/navigationArea";
import { OrderSide, PositionDirection } from "../types/client/direction";
import {
  discardTradeOrderMove,
  endDiscardedMove,
  hasFixedLabel,
  orderAxisLabelFigures,
  orderLabelRoom,
  previewOutOfView,
  type OrderAxisLabelParams,
  type TradeLineDragChart,
  type TradeOrderOverlayData,
} from "./tradeOrder";
import { alertAxisLabelFigures, type AlertOverlayData } from "./alert";

/** act/usdt: 6 decimals, no thousands separator or decimal fold. */
const CHART: OrderAxisLabelParams["chart"] = {
  getSymbol: () => ({
    ticker: "ACTUSDT",
    pricePrecision: 6,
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

const ORDER_PRICE = 0.006029;

/** A buy limit order of 3 ACT at 0.006029, open, as the trading orders layer draws it. */
const OPEN_ORDER: TradeOrderOverlayData = {
  external_order_id: "order-1",
  client_order_id: null,
  symbol_key: "act-usdt",
  side: OrderSide.BUY,
  position_side: PositionDirection.LONG,
  order_type: "limit",
  status: "new",
  quantity: 3,
  filled_quantity: 0,
  price: ORDER_PRICE,
  average_price: null,
  stop_price: null,
  commission: null,
  realized_profit: null,
  created_at: 1,
  updated_at: 1,
  display_price: ORDER_PRICE,
  close_pnl: null,
  isActive: true,
  canCancel: true,
  amendable: true,
};

const AXIS = { fromZero: true, width: 64, height: 400 };

function params(
  order: TradeOrderOverlayData,
  value: number | undefined,
  y: number | undefined,
  axis: OrderAxisLabelParams["axis"] = AXIS,
  fixed: readonly FixedLabel[] = [],
  labels: PaneAxisLabels | null = null
): OrderAxisLabelParams {
  return {
    chart: CHART,
    overlay: { points: [{ timestamp: 1, value }], extendData: order },
    y,
    axis,
    fixed,
    labels,
    textColor: "#ffffff",
    theme: DEFAULT_CHART_THEME,
  };
}

/** The label's background colour. */
function backgroundOf(figureParams: OrderAxisLabelParams): string | null {
  const styles = orderAxisLabelFigures(figureParams)[0]?.styles;
  return typeof styles === "object" &&
    styles !== null &&
    "backgroundColor" in styles &&
    typeof styles.backgroundColor === "string"
    ? styles.backgroundColor
    : null;
}

test("an open order line shows its price on the price axis at the symbol's precision, in the order's colour", () => {
  const buy = params(OPEN_ORDER, ORDER_PRICE, 310);
  const figures = orderAxisLabelFigures(buy);
  assert.equal(figures.length, 1);
  assert.equal(figures[0]?.type, "text");
  // An axis right of the pane: the label starts at the axis' left edge, against the pane.
  assert.deepEqual(figures[0]?.attrs, {
    x: 0,
    y: 310,
    text: "0.006029",
    align: "left",
    baseline: "middle",
  });
  assert.equal(backgroundOf(buy), "#14532d");
  assert.equal(
    backgroundOf(
      params({ ...OPEN_ORDER, side: OrderSide.SELL }, ORDER_PRICE, 310)
    ),
    "#7f1d1d"
  );
});

test("the axis label follows a dragged order line and ends against the pane on a left axis", () => {
  const dragged = params(OPEN_ORDER, 0.0061234567, 290, {
    fromZero: false,
    width: 64,
    height: 400,
  });
  assert.deepEqual(orderAxisLabelFigures(dragged)[0]?.attrs, {
    x: 64,
    y: 290,
    text: "0.006123",
    align: "right",
    baseline: "middle",
  });
});

test("a preview line whose price is outside the visible price range draws nothing", () => {
  // A 400 px tall pane: above its top and under its bottom the preview line draws nothing.
  assert.equal(previewOutOfView(true, -40, 400), true);
  assert.equal(previewOutOfView(true, 520, 400), true);
  // On the pane's edges and inside it, it is drawn at its price.
  assert.equal(previewOutOfView(true, 0, 400), false);
  assert.equal(previewOutOfView(true, 400, 400), false);
  assert.equal(previewOutOfView(true, 210, 400), false);
  // An open order line out of view is still drawn at its price.
  assert.equal(previewOutOfView(false, -40, 400), false);
  assert.equal(previewOutOfView(undefined, 520, 400), false);
});

test("a busy TP/SL line keeps its cancel button's room: its label moved sideways keeps its text where it is when its order goes busy and back", () => {
  // The trading orders layer draws an order busy while its cancel or an amendment is pending:
  // no cancel button. A drag release makes the line amending before that redraw. A TP/SL line's
  // label moves sideways where it would touch another (an open order's stays: `hasFixedLabel`).
  type CancelState = Pick<TradeOrderOverlayData, "canCancel" | "amending">;
  const open: CancelState = { canCancel: true, amending: false };
  const released: CancelState = { canCancel: true, amending: true };
  const busy: CancelState = { canCancel: false, amending: true };
  const width = 1000;
  const textWidth = 190;
  const textHeight = 20;
  /** A TP/SL line's label on the row `y`, its text from `textX`, boxed as `orderLine` does. */
  const label = (
    state: CancelState,
    textX: number,
    y: number
  ): StackedLineLabel => {
    const { cancelGap, rowHeight } = orderLabelRoom(state, textHeight);
    return {
      row: tradingRowBox(textX - cancelGap, textX + textWidth, y, rowHeight),
      height: 600,
      width,
      kind: "order",
    };
  };
  // Left alignment (the text at 20 % of the pane) and Right (it ends at the price axis).
  [
    { textX: 200, placed: { a: 200, b: 424 } },
    { textX: width - textWidth, placed: { a: 810, b: 586 } },
  ].forEach(({ textX, placed }) => {
    let last = new Map<string, LinePlace>();
    /** Line a at 300 and b at `y` in `state`: where their texts start (`openOrderLineFigures`). */
    const draw = (state: CancelState, y: number) => {
      last = placeOnLines(
        new Map([
          ["a", label(open, textX, 300)],
          ["b", label(state, textX, y)],
        ]),
        [],
        last
      );
      const textAt = (key: string, at: CancelState) => {
        const place = last.get(key);
        return place == null
          ? null
          : place.box.left + orderLabelRoom(at, textHeight).cancelGap;
      };
      return { a: textAt("a", open), b: textAt("b", state) };
    };
    // Two TP/SL lines 6 px apart: b's label sits sideways along its line, clear of a's.
    assert.deepEqual(draw(open, 306), placed, String(textX));
    // b's cancel is clicked and fails; b is amended to a price 2 px higher and back, busy while
    // each amendment is pending (after a drag's release the line is amending first, its cancel
    // button still shown).
    const steps: [CancelState, number][] = [
      [busy, 306],
      [open, 306],
      [released, 304],
      [busy, 304],
      [open, 304],
      [busy, 306],
      [open, 306],
    ];
    steps.forEach(([state, y]) => {
      assert.deepEqual(draw(state, y), placed, `${textX} ${y}`);
    });
  });
  // A TP/SL preview line awaiting its answer is amending too, and has no cancel button: no room.
  assert.deepEqual(
    orderLabelRoom(
      { preview: true, canCancel: false, amending: true },
      textHeight
    ),
    { cancelGap: 0, rowHeight: textHeight }
  );
});

test("an open order's and a trigger order's labels are fixed at their own place; a position's TP/SL and a preview line's keep their own rules", () => {
  // A limit order, busy or not, and a stop market or stop limit trigger order without a
  // position (the trading orders layer draws a plain trigger order so).
  const busy: TradeOrderOverlayData = {
    ...OPEN_ORDER,
    amending: true,
    canCancel: false,
  };
  assert.equal(hasFixedLabel(OPEN_ORDER), true);
  assert.equal(hasFixedLabel(busy), true);
  assert.equal(
    hasFixedLabel({
      ...OPEN_ORDER,
      order_type: "stop_market",
      position_id: null,
    }),
    true
  );
  assert.equal(
    hasFixedLabel({
      ...OPEN_ORDER,
      order_type: "stop_limit",
      position_id: null,
    }),
    true
  );
  // A position's stop loss and take profit: their drag amends the position's TP/SL.
  assert.equal(
    hasFixedLabel({
      ...OPEN_ORDER,
      order_type: "stop_market",
      position_id: "p-1",
    }),
    false
  );
  assert.equal(
    hasFixedLabel({
      ...OPEN_ORDER,
      order_type: "take_profit_market",
      position_id: "p-1",
    }),
    false
  );
  // A bot preview order and a TP/SL dragged from a position line (SIM).
  assert.equal(hasFixedLabel({ ...OPEN_ORDER, preview: true }), false);
  assert.equal(
    hasFixedLabel({
      ...OPEN_ORDER,
      order_type: "take_profit_market",
      position_id: "p-1",
      preview: true,
    }),
    false
  );
});

test("No overlapping labels moves an order's price label off the last price label", () => {
  const labelY = (
    order: TradeOrderOverlayData,
    y: number,
    lastPrice: FixedLabel | null
  ) =>
    orderAxisLabelFigures(
      params(order, ORDER_PRICE, y, AXIS, lastPrice === null ? [] : [lastPrice])
    )[0]?.attrs;
  const h = PRICE_LABEL_HEIGHT;
  // The last price label at 203 with the countdown under it.
  const last = { y: 203, top: 193, bottom: 228 };
  const label = (y: number) => ({
    x: 0,
    y,
    text: "0.006029",
    align: "left",
    baseline: "middle",
  });
  // The order 2 px under the last price: its label goes right under the countdown.
  assert.deepEqual(labelY(OPEN_ORDER, 205, last), label(228 + h / 2));
  // On the same pixel: under the countdown too; 3 px above it: right above the last price label.
  assert.deepEqual(labelY(OPEN_ORDER, 203, last), label(228 + h / 2));
  assert.deepEqual(labelY(OPEN_ORDER, 200, last), label(193 - h / 2));
  // Away from it, or nothing to keep clear of: at the line.
  assert.deepEqual(labelY(OPEN_ORDER, 310, last), label(310));
  assert.deepEqual(labelY(OPEN_ORDER, 205, null), label(205));
});

test("No overlapping labels places an open order's price label with the alerts' labels, without fills or preview lines", () => {
  const h = PRICE_LABEL_HEIGHT;
  const pane = "candle_pane";
  const line = (
    id: string,
    name: string,
    value: number,
    extendData: TradeOrderOverlayData | AlertOverlayData,
    visible = true
  ): PaneAxisLabelOverlay => ({
    id,
    name,
    paneId: pane,
    visible,
    points: [{ timestamp: 1, value }],
    extendData,
  });
  const HIGH_ALERT = { id: "high", price: 0.01104, label: "rises to 0.011040" };
  const LOW_ALERT = { id: "low", price: 0.011026, label: "rises to 0.011026" };
  const overlays = [
    line("filled", "tradeOrder", 0.006, {
      ...OPEN_ORDER,
      isActive: false,
      status: "filled",
    }),
    line("preview", "tradeOrder", 0.0061, { ...OPEN_ORDER, preview: true }),
    line("hidden", "tradeOrder", 0.0062, OPEN_ORDER, false),
    line("order", "tradeOrder", ORDER_PRICE, OPEN_ORDER),
    line("high", "alert", 0.01104, HIGH_ALERT),
    line("low", "alert", 0.011026, LOW_ALERT),
  ];
  const chart = { getOverlays: () => overlays };
  // Zoomed out: the alerts and the order within one pixel of the last price (200).
  const pixels = new Map([
    [0.006, 200.3],
    [0.0061, 200.3],
    [0.0062, 200.3],
    [ORDER_PRICE, 200.25],
    [0.01104, 199.4],
    [0.011026, 199.5],
  ]);
  const yAxis = { convertToPixel: (value: number) => pixels.get(value) ?? 0 };
  const labels = paneAxisLabels({
    chart,
    overlay: { id: "order", paneId: pane },
    yAxis,
    bounding: AXIS,
  });
  // The open order and the alerts, in the chart's order; no filled marker, preview line or
  // hidden line. The open order's label keeps its side of the last price label.
  assert.deepEqual(
    { slots: labels?.slots, own: labels?.own },
    {
      slots: [200.25, 199.4, 199.5].map((y) => ({ y, height: h })),
      own: 0,
    }
  );
  assert.equal(typeof labels?.keepSides, "function");
  assert.equal(
    paneAxisLabels({
      chart,
      overlay: { id: "filled", paneId: pane },
      yAxis,
      bounding: AXIS,
    }),
    null
  );
  // The last price label at 200 with the countdown under it: the order's label right under the
  // countdown, the alerts' labels right above the last price label, the lower one nearest.
  const last = { y: 200, top: 190, bottom: 225 };
  const at = (y: number, text: string) => ({
    x: 0,
    y,
    text,
    align: "left",
    baseline: "middle",
  });
  assert.deepEqual(
    orderAxisLabelFigures(
      params(OPEN_ORDER, ORDER_PRICE, 200.25, AXIS, [last], labels)
    )[0]?.attrs,
    at(225 + h / 2, "0.006029")
  );
  const alertLabel = (alert: AlertOverlayData) =>
    alertAxisLabelFigures({
      chart: CHART,
      overlay: {
        points: [{ timestamp: 1, value: alert.price }],
        extendData: alert,
      },
      y: pixels.get(alert.price),
      axis: AXIS,
      fixed: [last],
      labels: paneAxisLabels({
        chart,
        overlay: { id: alert.id, paneId: pane },
        yAxis,
        bounding: AXIS,
      }),
      theme: DEFAULT_CHART_THEME,
    })[0]?.attrs;
  assert.deepEqual(alertLabel(HIGH_ALERT), at(190 - h - h / 2, "0.011040"));
  assert.deepEqual(alertLabel(LOW_ALERT), at(190 - h / 2, "0.011026"));
});

test("a filled order's marker, a preview line and a line without a price point have no axis label", () => {
  assert.deepEqual(
    orderAxisLabelFigures(
      params(
        { ...OPEN_ORDER, isActive: false, status: "filled" },
        ORDER_PRICE,
        310
      )
    ),
    []
  );
  assert.deepEqual(
    orderAxisLabelFigures(
      params({ ...OPEN_ORDER, preview: true }, ORDER_PRICE, 310)
    ),
    []
  );
  assert.deepEqual(
    orderAxisLabelFigures(params(OPEN_ORDER, undefined, 310)),
    []
  );
  assert.deepEqual(
    orderAxisLabelFigures(params(OPEN_ORDER, ORDER_PRICE, undefined)),
    []
  );
});

/** A chart holding the `tradeOrder` lines `lines`; it records every update it is sent. */
function dragChart(
  lines: readonly { id: string; extendData: TradeOrderOverlayData }[]
) {
  const sent: Partial<OverlayCreate>[] = [];
  const chart: TradeLineDragChart = {
    getOverlays: (filter) => (filter.name === "tradeOrder" ? lines : []),
    overrideOverlay: (override) => {
      sent.push(override);
      return true;
    },
  };
  return { chart, sent };
}

test("Esc during an order line drag puts the line back at its price and locks it until the release", () => {
  const { chart, sent } = dragChart([
    { id: "trade_order_order-2", extendData: OPEN_ORDER },
    {
      id: "trade_order_order-1",
      extendData: { ...OPEN_ORDER, updated_at: 5, dragging: true },
    },
  ]);
  assert.equal(discardTradeOrderMove(chart), true);
  // Only the dragged line changes: back at its order's price, at its order's time.
  assert.deepEqual(sent, [
    {
      id: "trade_order_order-1",
      lock: true,
      points: [{ timestamp: 5, value: ORDER_PRICE }],
      extendData: { dragging: false, move_discarded: true },
    },
  ]);
});

test("the release of a discarded order line drag sends no amendment and unlocks the line", () => {
  const { chart, sent } = dragChart([]);
  assert.equal(
    endDiscardedMove(chart, {
      id: "trade_order_order-1",
      extendData: { ...OPEN_ORDER, move_discarded: true },
    }),
    true
  );
  assert.deepEqual(sent, [
    {
      id: "trade_order_order-1",
      lock: false,
      extendData: { move_discarded: false },
    },
  ]);
  // A release without Esc goes on to the amendment, and the next one too.
  assert.equal(
    endDiscardedMove(chart, {
      id: "trade_order_order-1",
      extendData: { ...OPEN_ORDER, move_discarded: false },
    }),
    false
  );
  assert.equal(sent.length, 1);
});

test("Esc after the release or without a drag changes no order line", () => {
  const { chart, sent } = dragChart([
    {
      id: "trade_order_order-1",
      extendData: { ...OPEN_ORDER, dragging: false },
    },
    {
      id: "trade_order_order-2",
      extendData: { ...OPEN_ORDER, amending: true },
    },
  ]);
  assert.equal(discardTradeOrderMove(chart), false);
  assert.deepEqual(sent, []);
});
