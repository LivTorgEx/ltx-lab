import assert from "node:assert/strict";
import { test } from "node:test";

import type { PaneBox } from "../legend/legendArea";
import { OrderSide } from "../types/client/direction";
import {
  orderMarker,
  orderMarkerLabelY,
  placeOrderMarkerLabel,
  type OrderMarker,
  type OrderMarkerPane,
  type PlacedOrderMarkerLabel,
} from "./orderMarker";

const SIZE = { halfWidth: 8, height: 14 };
const PRICE_X = 120;
const PRICE_Y = 240;

test("a buy marker's tip is the order price and the triangle lies below it", () => {
  const marker = orderMarker(OrderSide.BUY, PRICE_X, PRICE_Y, SIZE);
  const [tip, left, right] = marker.points;

  assert.deepEqual(tip, { x: PRICE_X, y: PRICE_Y });
  for (const point of marker.points) {
    assert.ok(point.y >= PRICE_Y, `point y ${point.y} is above the price`);
  }
  assert.deepEqual(left, { x: PRICE_X - 8, y: PRICE_Y + 14 });
  assert.deepEqual(right, { x: PRICE_X + 8, y: PRICE_Y + 14 });
  assert.equal(marker.baseY, PRICE_Y + 14);
});

test("a sell marker's tip is the order price and the triangle lies above it", () => {
  const marker = orderMarker(OrderSide.SELL, PRICE_X, PRICE_Y, SIZE);
  const [tip, left, right] = marker.points;

  assert.deepEqual(tip, { x: PRICE_X, y: PRICE_Y });
  for (const point of marker.points) {
    assert.ok(point.y <= PRICE_Y, `point y ${point.y} is below the price`);
  }
  assert.deepEqual(left, { x: PRICE_X - 8, y: PRICE_Y - 14 });
  assert.deepEqual(right, { x: PRICE_X + 8, y: PRICE_Y - 14 });
  assert.equal(marker.baseY, PRICE_Y - 14);
});

test("the info label sits beyond the base, clear of the triangle", () => {
  const buy = orderMarker(OrderSide.BUY, PRICE_X, PRICE_Y, SIZE);
  const sell = orderMarker(OrderSide.SELL, PRICE_X, PRICE_Y, SIZE);

  assert.equal(orderMarkerLabelY(OrderSide.BUY, buy, 25), PRICE_Y + 14 + 25);
  assert.equal(orderMarkerLabelY(OrderSide.SELL, sell, 25), PRICE_Y - 14 - 25);
});

const PANE = { width: 600, height: 300 };
const LABEL = { width: 200, height: 20 };
const GAP = 25;

/** The label of `marker` (a `LABEL` box, `GAP` px gap) in `pane` with the `legend` boxes. */
function placeLabel(
  side: OrderSide,
  marker: OrderMarker,
  pane: OrderMarkerPane = PANE,
  legend: readonly PaneBox[] = []
): PlacedOrderMarkerLabel {
  return placeOrderMarkerLabel(side, marker, GAP, LABEL, pane, legend);
}

test("a marker's label in free space is centred on the marker, beyond its base", () => {
  const sell = orderMarker(OrderSide.SELL, PRICE_X + 200, PRICE_Y, SIZE);
  const placed = placeLabel(OrderSide.SELL, sell);

  assert.equal(placed.x, PRICE_X + 200);
  assert.equal(placed.y, PRICE_Y - 14 - 25);
  assert.deepEqual(placed.box, {
    left: PRICE_X + 100,
    top: PRICE_Y - 14 - 25 - 10,
    right: PRICE_X + 300,
    bottom: PRICE_Y - 14 - 25 + 10,
  });
});

test("a label of a marker at the pane's right edge ends at the edge", () => {
  const buy = orderMarker(OrderSide.BUY, PANE.width - 4, PRICE_Y - 100, SIZE);
  const placed = placeLabel(OrderSide.BUY, buy);

  assert.equal(placed.box.right, PANE.width);
  assert.equal(placed.box.left, PANE.width - LABEL.width);
  assert.equal(placed.y, PRICE_Y - 100 + 14 + 25);
});

test("a label of a marker at the pane's left edge starts at the edge", () => {
  const sell = orderMarker(OrderSide.SELL, 30, PRICE_Y, SIZE);
  const placed = placeLabel(OrderSide.SELL, sell);

  assert.equal(placed.box.left, 0);
  assert.equal(placed.box.right, LABEL.width);
});

test("a label wider than the pane starts at the pane's left edge", () => {
  const buy = orderMarker(OrderSide.BUY, 100, 50, SIZE);
  const narrow = { width: 150, height: PANE.height };
  const placed = placeLabel(OrderSide.BUY, buy, narrow);

  assert.equal(placed.box.left, 0);
});

test("a sell label under the legend moves below the price", () => {
  const legend = [{ left: 0, top: 0, right: 400, bottom: 40 }];
  // Beyond the base the label's box is 15 to 35 px from the top: under the legend's text.
  const sell = orderMarker(OrderSide.SELL, 300, 64, SIZE);
  const placed = placeLabel(OrderSide.SELL, sell, PANE, legend);

  assert.equal(placed.y, 64 + 25);
  assert.equal(placed.x, 300);
});

test("a sell label above the pane's top moves below the price", () => {
  const sell = orderMarker(OrderSide.SELL, 300, 20, SIZE);
  const placed = placeLabel(OrderSide.SELL, sell);

  assert.equal(placed.y, 20 + 25);
  assert.ok(placed.box.top >= 0);
});

test("a buy label below the pane's bottom moves above the price", () => {
  const buy = orderMarker(OrderSide.BUY, 300, PANE.height - 10, SIZE);
  const placed = placeLabel(OrderSide.BUY, buy);

  assert.equal(placed.y, PANE.height - 10 - 25);
  assert.ok(placed.box.bottom <= PANE.height);
});

test("with no free side the label stays in the pane, under the legend texts", () => {
  const short = { width: PANE.width, height: 70 };
  const legend = [{ left: 0, top: 0, right: 400, bottom: 16 }];
  // Beyond the base (above) it is under the legend; beyond the tip (below) it leaves the pane.
  const sell = orderMarker(OrderSide.SELL, 300, 52, SIZE);
  const placed = placeLabel(OrderSide.SELL, sell, short, legend);

  assert.equal(placed.box.top, 16 + 2);
  assert.ok(placed.box.bottom <= short.height);
});

test("a marker outside the pane keeps its label beyond its base", () => {
  const left = orderMarker(OrderSide.BUY, -40, PRICE_Y - 100, SIZE);
  const above = orderMarker(OrderSide.SELL, 300, -30, SIZE);

  const leftLabel = placeLabel(OrderSide.BUY, left);
  const aboveLabel = placeLabel(OrderSide.SELL, above);

  assert.equal(leftLabel.x, -40);
  assert.equal(leftLabel.y, PRICE_Y - 100 + 14 + 25);
  assert.equal(aboveLabel.y, -30 - 14 - 25);
});
