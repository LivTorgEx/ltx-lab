import assert from "node:assert/strict";
import { test } from "node:test";

import { getOverlayClass } from "klinecharts";

import {
  ORDER_BOOK_LINE_OVERLAY,
  keepOrderBookLineOnRightClick,
  orderBookLabelText,
} from "./orderBookLine";

test("bug 00247: an order book line's label shows only its level's amounts, never the spread", () => {
  const level = {
    price: 0.007261,
    quantity: 1000,
    total_amount: 7.261,
    filled: null,
  };
  assert.equal(orderBookLabelText(level), "7.26₮ [7.26₮] ");
  assert.equal(
    orderBookLabelText({ ...level, filled: 100 }),
    "7.26₮ [7.26₮] (0.7261₮)"
  );
});

test("bug 00341: a right-click on an order book line keeps the line on the chart", () => {
  // klinecharts runs a right-clicked overlay's `onRightClick` and then removes the overlay
  // unless the handler prevented that (`OverlayView._figureMouseRightClickEvent`). The chart
  // menu opens from the chart's own `contextmenu` listener either way.
  const Line = getOverlayClass(ORDER_BOOK_LINE_OVERLAY);
  assert.ok(Line !== null);
  assert.equal(new Line().onRightClick, keepOrderBookLineOnRightClick);

  let prevented = false;
  keepOrderBookLineOnRightClick({
    preventDefault: () => {
      prevented = true;
    },
  });
  assert.equal(prevented, true);
});
