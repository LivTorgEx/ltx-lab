import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_DISPLAY, decodeDisplay } from "./displaySettings";

test("stored Display rows keep their state and missing rows default", () => {
  const display = decodeDisplay({
    openOrders: false,
    liquidationPrice: true,
    tpSlLabel: "ticks",
    positionPnl: "percentage",
    lineAlignment: "right",
  });

  assert.deepEqual(display, {
    ...DEFAULT_DISPLAY,
    openOrders: false,
    liquidationPrice: true,
    tpSlLabel: "ticks",
    positionPnl: "percentage",
    lineAlignment: "right",
  });
});

test("unknown label units and alignments take their defaults", () => {
  const display = decodeDisplay({
    tpSlLabel: "pips",
    positionPnl: 2,
    lineAlignment: "middle",
    highLowMarks: "off",
  });

  assert.deepEqual(display, DEFAULT_DISPLAY);
});
