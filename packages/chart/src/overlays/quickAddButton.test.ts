import assert from "node:assert/strict";
import { test } from "node:test";
import type { OverlayFigure } from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { PRICE_LABEL_HEIGHT } from "../display/priceScaleLabels";
import {
  holdLineUnderQuickAddButton,
  quickAddButtonBox,
  quickAddButtonFigures,
  releaseLineUnderQuickAddButton,
  setQuickAddButtonPlace,
  type QuickAddButtonFigureParams,
  type TradingLinePress,
} from "./quickAddButton";

const PANE_WIDTH = 800;

/** The crosshair price label's height in the pane, px. */
const LABEL_Y = 299;

function params(side: "left" | "right"): QuickAddButtonFigureParams {
  return {
    y: LABEL_Y,
    paneWidth: PANE_WIDTH,
    data: {
      side,
      fill: DEFAULT_CHART_THEME.background,
      border: DEFAULT_CHART_THEME.border,
      text: DEFAULT_CHART_THEME.foreground,
    },
  };
}

/** The button's square. */
function squareOf(figures: readonly OverlayFigure[]) {
  const attrs = figures.find((figure) => figure.type === "rect")?.attrs;
  assert.ok(
    typeof attrs === "object" &&
      attrs !== null &&
      "x" in attrs &&
      "y" in attrs &&
      "width" in attrs &&
      "height" in attrs
  );
  const { x, y, width, height } = attrs;
  assert.ok(
    typeof x === "number" &&
      typeof y === "number" &&
      typeof width === "number" &&
      typeof height === "number"
  );
  return { x, y, width, height };
}

/** The icon's circle. */
function circleOf(figures: readonly OverlayFigure[]) {
  const attrs = figures.find((figure) => figure.type === "circle")?.attrs;
  assert.ok(
    typeof attrs === "object" &&
      attrs !== null &&
      "x" in attrs &&
      "y" in attrs &&
      "r" in attrs
  );
  const { x, y, r } = attrs;
  assert.ok(
    typeof x === "number" && typeof y === "number" && typeof r === "number"
  );
  return { x, y, r };
}

test("the Plus button is as tall as the crosshair price label and centred on it", () => {
  const square = squareOf(quickAddButtonFigures(params("right")));
  assert.equal(square.height, PRICE_LABEL_HEIGHT);
  assert.equal(square.width, PRICE_LABEL_HEIGHT);
  assert.equal(square.y + square.height / 2, LABEL_Y);
});

test("the Plus button sits at the pane's edge next to the price axis, never on it", () => {
  const right = squareOf(quickAddButtonFigures(params("right")));
  assert.equal(right.x + right.width, PANE_WIDTH - 1);
  const left = squareOf(quickAddButtonFigures(params("left")));
  assert.equal(left.x, 1);
});

test("the Plus button's circle is centred in the square, inside its edges", () => {
  const figures = quickAddButtonFigures(params("right"));
  const square = squareOf(figures);
  const circle = circleOf(figures);
  // The circle's 1 px stroke stays inside the square.
  assert.ok(circle.x - circle.r - 0.5 >= square.x);
  assert.ok(circle.x + circle.r + 0.5 <= square.x + square.width);
  assert.ok(circle.y - circle.r - 0.5 >= square.y);
  assert.ok(circle.y + circle.r + 0.5 <= square.y + square.height);
  assert.ok(Math.abs(circle.x - (square.x + square.width / 2)) <= 0.5);
  assert.ok(Math.abs(circle.y - (square.y + square.height / 2)) <= 0.5);
});

test("the Plus button's press area is the square it draws", () => {
  const figures = quickAddButtonFigures(params("right"));
  const square = squareOf(figures);
  assert.deepEqual(quickAddButtonBox(params("right")), {
    left: square.x,
    top: square.y,
    right: square.x + square.width,
    bottom: square.y + square.height,
  });
});

/** The price pane the Plus button and the lines are drawn on. */
const PANE_ID = "candle_pane";

/** A chart that records the overrides the press rule makes to its overlays. */
function pressChart() {
  const overrides: { id?: string; lock?: boolean }[] = [];
  const chart: TradingLinePress["chart"] = {
    id: "chart-plus-press",
    overrideOverlay: (override) => {
      overrides.push({ id: override.id, lock: override.lock });
      return true;
    },
  };
  return { chart, overrides };
}

/** The Plus button drawn on `chart` at the crosshair label's height, next to a right axis. */
function drawButton(chart: TradingLinePress["chart"]) {
  const box = quickAddButtonBox(params("right"));
  setQuickAddButtonPlace(chart, { paneId: PANE_ID, box });
  return box;
}

const ORDER_LINE = { id: "order-line", paneId: PANE_ID };

test("a press that starts on the Plus button over an order line holds the line until its release, which sends nothing", () => {
  const { chart, overrides } = pressChart();
  const box = drawButton(chart);
  const centre = { x: (box.left + box.right) / 2, y: LABEL_Y };
  assert.equal(
    holdLineUnderQuickAddButton({ chart, overlay: ORDER_LINE, ...centre }),
    true
  );
  assert.deepEqual(overrides, [{ id: ORDER_LINE.id, lock: true }]);
  // The release unlocks the line and its handler sends no amendment.
  assert.equal(releaseLineUnderQuickAddButton(chart, ORDER_LINE), true);
  assert.deepEqual(overrides, [
    { id: ORDER_LINE.id, lock: true },
    { id: ORDER_LINE.id, lock: false },
  ]);
  // The next press elsewhere is the line's own: its release is not held.
  assert.equal(releaseLineUnderQuickAddButton(chart, ORDER_LINE), false);
  // The square's edges belong to the button, as klinecharts hit-tests its click.
  assert.equal(
    holdLineUnderQuickAddButton({
      chart,
      overlay: ORDER_LINE,
      x: box.right,
      y: box.bottom,
    }),
    true
  );
  assert.equal(releaseLineUnderQuickAddButton(chart, ORDER_LINE), true);
});

test("a press on an order line off the Plus button, or once the button is gone, moves the line as before", () => {
  const { chart, overrides } = pressChart();
  const box = drawButton(chart);
  const x = (box.left + box.right) / 2;
  // Just above and below the square, and left of it on the line.
  [
    { x, y: box.top - 1 },
    { x, y: box.bottom + 1 },
    { x: box.left - 1, y: LABEL_Y },
    { x, y: undefined },
  ].forEach((point) => {
    assert.equal(
      holdLineUnderQuickAddButton({ chart, overlay: ORDER_LINE, ...point }),
      false
    );
  });
  // A line on another pane is never under the button.
  assert.equal(
    holdLineUnderQuickAddButton({
      chart,
      overlay: { id: "rsi-line", paneId: "pane_rsi" },
      x,
      y: LABEL_Y,
    }),
    false
  );
  setQuickAddButtonPlace(chart, null);
  assert.equal(
    holdLineUnderQuickAddButton({
      chart,
      overlay: ORDER_LINE,
      x,
      y: LABEL_Y,
    }),
    false
  );
  assert.deepEqual(overrides, []);
  assert.equal(releaseLineUnderQuickAddButton(chart, ORDER_LINE), false);
});
