import assert from "node:assert/strict";
import { test } from "node:test";

import { clearOfLegend } from "../legend/legendArea";
import {
  NAVIGATION_BUTTONS_GAP,
  TRADING_ROW_CLEARANCE,
  navigationButtonsLift,
  setTradingRow,
  subscribeTradingRows,
  tradingRowBox,
  tradingRows,
} from "./navigationArea";

/** The price pane of the trade page at 1440 px, and the navigation buttons' box. */
const PANE = { width: 720, height: 400 };
const BUTTONS = { width: 158, height: 38 };
/** The buttons' place without a line in the way: their top. */
const BUTTONS_TOP = PANE.height - NAVIGATION_BUTTONS_GAP - BUTTONS.height;

/** An open order line with its cancel button: from 20 % of the width to the right edge. */
function orderRow(y: number) {
  return tradingRowBox(PANE.width * 0.2 - 21, PANE.width, y, 22);
}

test("the navigation buttons stay at the bottom centre while no trading line is under them", () => {
  assert.equal(navigationButtonsLift(PANE, BUTTONS, []), 0);
  // Lines higher in the pane, and one in their row that ends left of them.
  assert.equal(
    navigationButtonsLift(PANE, BUTTONS, [
      orderRow(100),
      orderRow(BUTTONS_TOP - 11 - TRADING_ROW_CLEARANCE),
      tradingRowBox(0, 200, 380, 22),
    ]),
    0
  );
});

test("over an order line's cancel button the navigation buttons move up just above the line", () => {
  // An order line low in the pane: its label and cancel button inside the buttons' rows.
  const row = orderRow(373);
  assert.equal(
    navigationButtonsLift(PANE, BUTTONS, [row]),
    PANE.height - NAVIGATION_BUTTONS_GAP - (row.top - TRADING_ROW_CLEARANCE)
  );
});

test("the navigation buttons move above every line they would reach on their way up", () => {
  const lower = orderRow(380);
  // Close above the lower line: the buttons would cover it after the first move.
  const upper = orderRow(lower.top - 30);
  const lift = navigationButtonsLift(PANE, BUTTONS, [upper, lower]);
  assert.equal(
    lift,
    PANE.height - NAVIGATION_BUTTONS_GAP - (upper.top - TRADING_ROW_CLEARANCE)
  );
  // Far above the lower line: the buttons fit between the two lines.
  const far = orderRow(100);
  assert.equal(
    navigationButtonsLift(PANE, BUTTONS, [far, lower]),
    PANE.height - NAVIGATION_BUTTONS_GAP - (lower.top - TRADING_ROW_CLEARANCE)
  );
});

test("without room above the lines the navigation buttons have no place", () => {
  const short = { width: PANE.width, height: 60 };
  assert.equal(
    navigationButtonsLift(short, BUTTONS, [
      tradingRowBox(0, short.width, 40, 22),
    ]),
    null
  );
});

test("each trading line keeps one row per chart and pane; a changed row tells the subscribers", () => {
  const chart = { id: "chart-1" };
  let changes = 0;
  const unsubscribe = subscribeTradingRows(chart, () => {
    changes += 1;
  });
  const order = { id: "order-1", paneId: "candle_pane" };
  setTradingRow(chart, order, orderRow(373));
  // A redraw at the same place is no change.
  setTradingRow(chart, order, orderRow(373));
  assert.equal(changes, 1);
  // The line is dragged: its row follows.
  setTradingRow(chart, order, orderRow(300));
  assert.equal(changes, 2);
  assert.deepEqual(tradingRows(chart, "candle_pane"), [orderRow(300)]);
  // Rows of other panes and other charts are their own.
  setTradingRow(chart, { id: "alert-1", paneId: "pane_rsi" }, orderRow(50));
  setTradingRow({ id: "chart-2" }, order, orderRow(200));
  assert.deepEqual(tradingRows(chart, "candle_pane"), [orderRow(300)]);
  // The order is cancelled: its row goes; a line without a row changes nothing.
  setTradingRow(chart, order, null);
  setTradingRow(chart, order, null);
  assert.equal(changes, 4);
  assert.deepEqual(tradingRows(chart, "candle_pane"), []);
  unsubscribe();
  setTradingRow(chart, order, orderRow(373));
  assert.equal(changes, 4);
});

test("in a collapsed price pane the legend and the pane buttons leave the navigation buttons no room", () => {
  // The price pane at 390 px, collapsed: its symbol row at the left, its pane buttons at the
  // right of the top line.
  const collapsed = { width: 236, height: 46 };
  const buttons = { width: 157, height: 36 };
  const symbolRow = { left: 8, top: 4, right: 124, bottom: 40 };
  const paneButtons = { left: 128, top: 4, right: 216, bottom: 32 };
  assert.equal(
    navigationButtonsLift(collapsed, buttons, [symbolRow, paneButtons]),
    null
  );
  // The pane buttons alone are in their way too.
  assert.equal(navigationButtonsLift(collapsed, buttons, [paneButtons]), null);
  // A wide collapsed pane whose legend ends left of them and whose pane buttons sit right of
  // them: they cover neither and keep their place.
  const wide = { width: 720, height: 46 };
  assert.equal(
    navigationButtonsLift(wide, buttons, [
      { left: 8, top: 4, right: 240, bottom: 22 },
      { left: 628, top: 4, right: 716, bottom: 32 },
    ]),
    0
  );
});

test("the navigation buttons lifted over a trading line never go over the legend", () => {
  // A short price pane: a line low in it lifts the buttons into the legend's rows.
  const pane = { width: PANE.width, height: 120 };
  const legend = { left: 8, top: 4, right: 600, bottom: 60 };
  const line = orderRow(100);
  assert.equal(
    navigationButtonsLift(pane, BUTTONS, [line]),
    pane.height - NAVIGATION_BUTTONS_GAP - (line.top - TRADING_ROW_CLEARANCE)
  );
  assert.equal(navigationButtonsLift(pane, BUTTONS, [line, legend]), null);
  // With the legend only at the top, the buttons stay at the bottom centre.
  assert.equal(navigationButtonsLift(PANE, BUTTONS, [legend]), 0);
});

test("bug 00340: in a collapsed price pane the scroll button's place touches the pane buttons, so it has no room", () => {
  // The price pane at 1440 px, collapsed (696 x 46): its symbol row's two lines at the left,
  // Move pane down, Maximize pane and Expand pane at the right end of its top line, and the
  // "Scroll to the most recent bar" button's place at its bottom right, over Expand pane.
  const legend = [
    { left: 8, top: 7, right: 479, bottom: 20 },
    { left: 8, top: 24, right: 132, bottom: 38 },
  ];
  const paneButtons = { left: 584, top: 9, right: 682, bottom: 37 };
  const button = { left: 664, top: 14, right: 692, bottom: 42 };
  assert.equal(clearOfLegend(button, [...legend, paneButtons]), false);
  // Expanded (400 px high), its place at the bottom right is far under them.
  assert.equal(
    clearOfLegend({ ...button, top: 368, bottom: 396 }, [
      ...legend,
      paneButtons,
    ]),
    true
  );
  // With the pane buttons Hidden the legend ends left of its place: it keeps it.
  assert.equal(clearOfLegend(button, legend), true);
  // At 390 px (236 x 46) its place is over Expand pane too.
  assert.equal(
    clearOfLegend({ left: 204, top: 14, right: 232, bottom: 42 }, [
      { left: 8, top: 4, right: 124, bottom: 40 },
      { left: 128, top: 4, right: 216, bottom: 32 },
    ]),
    false
  );
});
