import assert from "node:assert/strict";
import { test } from "node:test";
import type { Overlay } from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import {
  paneAxisLabels,
  PRICE_LABEL_HEIGHT,
  setNoOverlappingLabels,
  type FixedLabel,
  type PaneAxisLabelOverlay,
} from "../display/priceScaleLabels";
import {
  alertAxisLabelFigures,
  alertLabelPlace,
  type AlertAxisLabelParams,
  type AlertLabelParams,
  type AlertOverlayData,
} from "./alert";

/** An alert line as the chart holds it. */
type AlertLine = Pick<
  Overlay<AlertOverlayData>,
  "id" | "name" | "paneId" | "visible" | "points" | "extendData"
>;

/** act/usdt: 6 decimals, no thousands separator or decimal fold. */
const CHART: AlertAxisLabelParams["chart"] = {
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

const ALERT_PRICE = 0.011026116404494383;

function overlayAt(
  value: number | undefined,
  active: boolean
): AlertAxisLabelParams["overlay"] {
  return {
    points: [{ timestamp: 1, value }],
    extendData: {
      id: "alert-1",
      price: ALERT_PRICE,
      label: "act/usdt rises to 0.011026",
      active,
    },
  };
}

/** The label's background colour. */
function backgroundOf(params: AlertAxisLabelParams): string | null {
  const styles = alertAxisLabelFigures(params)[0]?.styles;
  return typeof styles === "object" &&
    styles !== null &&
    "backgroundColor" in styles &&
    typeof styles.backgroundColor === "string"
    ? styles.backgroundColor
    : null;
}

test("an alert line shows its price on the price axis at the symbol's precision, in the line's colour", () => {
  const params: AlertAxisLabelParams = {
    chart: CHART,
    overlay: overlayAt(ALERT_PRICE, true),
    y: 120,
    axis: { fromZero: true, width: 64, height: 400 },
    fixed: [],
    labels: null,
    theme: DEFAULT_CHART_THEME,
  };
  const figures = alertAxisLabelFigures(params);
  assert.equal(figures.length, 1);
  assert.equal(figures[0]?.type, "text");
  // An axis right of the pane: the label starts at the axis' left edge, against the pane.
  assert.deepEqual(figures[0]?.attrs, {
    x: 0,
    y: 120,
    text: "0.011026",
    align: "left",
    baseline: "middle",
  });
  assert.equal(backgroundOf(params), "#ea580c");
});

test("the axis label follows a dragged line, is dimmed with an inactive alert and ends against the pane on a left axis", () => {
  const params: AlertAxisLabelParams = {
    chart: CHART,
    overlay: overlayAt(0.0123456789, false),
    y: 80,
    axis: { fromZero: false, width: 64, height: 400 },
    fixed: [],
    labels: null,
    theme: DEFAULT_CHART_THEME,
  };
  assert.deepEqual(alertAxisLabelFigures(params)[0]?.attrs, {
    x: 64,
    y: 80,
    text: "0.012346",
    align: "right",
    baseline: "middle",
  });
  assert.equal(backgroundOf(params), "rgba(234, 88, 12, 0.45)");
});

test("an alert line without a price point has no axis label", () => {
  const axis = { fromZero: true, width: 64, height: 400 };
  const theme = DEFAULT_CHART_THEME;
  assert.deepEqual(
    alertAxisLabelFigures({
      chart: CHART,
      overlay: overlayAt(undefined, true),
      y: 80,
      axis,
      fixed: [],
      labels: null,
      theme,
    }),
    []
  );
  assert.deepEqual(
    alertAxisLabelFigures({
      chart: CHART,
      overlay: overlayAt(ALERT_PRICE, true),
      y: undefined,
      axis,
      fixed: [],
      labels: null,
      theme,
    }),
    []
  );
});

test("No overlapping labels moves an alert's price label off the last price label", () => {
  const labelY = (y: number, lastPrice: FixedLabel | null) =>
    alertAxisLabelFigures({
      chart: CHART,
      overlay: overlayAt(ALERT_PRICE, true),
      y,
      axis: { fromZero: true, width: 64, height: 400 },
      fixed: lastPrice === null ? [] : [lastPrice],
      labels: null,
      theme: DEFAULT_CHART_THEME,
    }).map(({ attrs }) => attrs);
  const h = PRICE_LABEL_HEIGHT;
  // The last price label at 203 with the countdown under it.
  const last = { y: 203, top: 193, bottom: 228 };
  const label = (y: number) => [
    { x: 0, y, text: "0.011026", align: "left", baseline: "middle" },
  ];
  // The alert 2 px above the last price: its label goes right above the last price label.
  assert.deepEqual(labelY(201, last), label(193 - h / 2));
  // A few ticks under it, still on the countdown: right under the countdown.
  assert.deepEqual(labelY(214, last), label(228 + h / 2));
  // Away from it, or nothing to keep clear of: at the line.
  assert.deepEqual(labelY(100, last), label(100));
  assert.deepEqual(labelY(201, null), label(201));
});

test("No overlapping labels places an alert's price label with the other alerts' and the open order's labels", () => {
  const h = PRICE_LABEL_HEIGHT;
  const pane = "candle_pane";
  const axis = { fromZero: true, width: 64, height: 400 };
  /** Two alerts close together and a buy limit order, the last price at 0.007282. */
  const HIGH = 0.01104;
  const LOW = 0.011026;
  const ORDER = 0.006349;
  const alert = (id: string, price: number): AlertLine => ({
    id,
    name: "alert",
    paneId: pane,
    visible: true,
    points: [{ timestamp: 1, value: price }],
    extendData: { id, price, label: `act/usdt rises to ${price}` },
  });
  const overlays: PaneAxisLabelOverlay[] = [
    {
      id: "order",
      name: "tradeOrder",
      paneId: pane,
      visible: true,
      points: [{ timestamp: 1, value: ORDER }],
      extendData: { isActive: true },
    },
    alert("high", HIGH),
    alert("low", LOW),
  ];
  const chart = { getOverlays: () => overlays };
  /** The rows of the two alerts' axis labels, the axis showing `pixels` for the prices. */
  const alertRows = (
    pixels: ReadonlyMap<number, number>,
    fixed: readonly FixedLabel[]
  ) => {
    const yAxis = { convertToPixel: (value: number) => pixels.get(value) ?? 0 };
    return [alert("high", HIGH), alert("low", LOW)].map(
      (overlay) =>
        alertAxisLabelFigures({
          chart: CHART,
          overlay,
          y: yAxis.convertToPixel(overlay.points[0]?.value ?? 0),
          axis,
          fixed,
          labels: paneAxisLabels({
            chart,
            overlay,
            yAxis,
            bounding: axis,
          }),
          theme: DEFAULT_CHART_THEME,
        })[0]?.attrs
    );
  };
  const at = (y: number, text: string) => ({
    x: 0,
    y,
    text,
    align: "left",
    baseline: "middle",
  });

  // The alerts 0.7 px apart, far from the last price and the order: one above the other.
  const apart = new Map([
    [HIGH, 23],
    [LOW, 23.7],
    [ORDER, 257.5],
  ]);
  const last = { y: 210, top: 200, bottom: 235 };
  assert.deepEqual(alertRows(apart, [last]), [
    at(23, "0.011040"),
    at(23 + h, "0.011026"),
  ]);

  // Zoomed out: the alerts, the order and the last price within one pixel. Both alerts stay
  // above the last price label, the lower one right above it, the higher one above that
  // (the order's label goes under the countdown).
  const crowded = new Map([
    [HIGH, 199.4],
    [LOW, 199.5],
    [ORDER, 200.25],
  ]);
  const atLast = { y: 200, top: 190, bottom: 225 };
  assert.deepEqual(alertRows(crowded, [atLast]), [
    at(190 - h - h / 2, "0.011040"),
    at(190 - h / 2, "0.011026"),
  ]);

  // No overlapping labels off: each label at its line, as before.
  setNoOverlappingLabels(chart, false);
  assert.deepEqual(alertRows(apart, []), [
    at(23, "0.011040"),
    at(23.7, "0.011026"),
  ]);
});

/** A label's drawn width: 7 px a character and 4 px of padding on each side. */
const measure: AlertLabelParams["measure"] = (text) =>
  Array.from(text).length * 7 + 8;

/** The chart's own alert message on act/usdt (its label reads 267 px with the price). */
const MESSAGE = {
  label: "act/usdt drops to 0.007289",
  priceText: "0.007289",
  isLoading: false,
  measure,
};

test("an alert line's label keeps its place where it fits and moves left on a narrow pane to end at the price axis", () => {
  // One chart on a wide page: a quarter of the pane's width in, as it always was.
  assert.deepEqual(alertLabelPlace({ ...MESSAGE, paneWidth: 1003 }), {
    x: 1003 * 0.24,
    text: "act/usdt drops to 0.007289 | 0.007289",
    width: 267,
  });
  // Two charts side by side: it would run 16 px under the price axis, so it ends at its edge.
  assert.deepEqual(alertLabelPlace({ ...MESSAGE, paneWidth: 330 }), {
    x: 63,
    text: "act/usdt drops to 0.007289 | 0.007289",
    width: 267,
  });
});

test("an alert line's label too wide for the pane reads the message alone, and a longer message is cut short", () => {
  // A phone: 247 px from the delete button's room to the axis, the price is on the axis label.
  assert.deepEqual(alertLabelPlace({ ...MESSAGE, paneWidth: 268 }), {
    x: 268 * 0.24,
    text: "act/usdt drops to 0.007289",
    width: 190,
  });
  // Waiting for an update keeps its mark.
  assert.deepEqual(
    alertLabelPlace({ ...MESSAGE, isLoading: true, paneWidth: 268 }),
    { x: 64, text: "act/usdt drops to 0.007289 …", width: 204 }
  );
  // A user's message wider than the pane: the longest start that fits, the delete button whole
  // in the pane (its left edge at 0) and the label's end at the price axis.
  const long = alertLabelPlace({
    ...MESSAGE,
    label: "Sell half of the position when the weekly high breaks",
    paneWidth: 268,
  });
  assert.deepEqual(long, {
    x: 22,
    text: "Sell half of the position when th…",
    width: 246,
  });
  assert.ok(long.x + long.width <= 268);
});
