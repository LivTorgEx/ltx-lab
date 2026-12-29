import assert from "node:assert/strict";
import { test } from "node:test";

import { themeColor } from "../display/chartColor";
import {
  DEFAULT_CANVAS,
  DEFAULT_STATUS_LINE,
  decodeAlerts,
  decodeCanvas,
  decodeReplay,
  decodeStatusLine,
  decodeSymbolSettings,
} from "./appearanceSettings";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";

test("a stored status line keeps its rows and defaults the rest", () => {
  const statusLine = decodeStatusLine({
    ohlc: false,
    titleFormat: "ticker_description",
    backgroundOpacity: 80,
    collapsed: true,
  });

  assert.deepEqual(statusLine, {
    ...DEFAULT_STATUS_LINE,
    ohlc: false,
    titleFormat: "ticker_description",
    backgroundOpacity: 80,
    collapsed: true,
  });
  assert.equal(
    decodeStatusLine({ backgroundOpacity: -1 }).backgroundOpacity,
    DEFAULT_STATUS_LINE.backgroundOpacity
  );
});

test("the price precision is the symbol's own or 0 to 10 decimals", () => {
  assert.equal(decodeSymbolSettings({ precision: 0 }).precision, 0);
  assert.equal(decodeSymbolSettings({ precision: 10 }).precision, 10);
  for (const precision of ["default", 11, -1, 2.5, "4"]) {
    assert.equal(
      decodeSymbolSettings({ precision }).precision,
      "default",
      String(precision)
    );
  }
});

test("a stored canvas keeps its values; out-of-range margins default", () => {
  const canvas = decodeCanvas({
    gridVertical: false,
    crosshairStyle: "solid",
    marginTop: 5,
    marginBottom: 150,
    marginRightBars: 20,
    paneButtons: "always",
    navigationButtons: "sometimes",
    paneSeparatorColor: { kind: "palette", hex: "#333333", opacity: 1 },
  });

  assert.deepEqual(canvas, {
    ...DEFAULT_CANVAS,
    gridVertical: false,
    crosshairStyle: "solid",
    marginTop: 5,
    marginRightBars: 20,
    paneButtons: "always",
    paneSeparatorColor: { kind: "palette", hex: "#333333", opacity: 1 },
  });
  assert.deepEqual(
    decodeCanvas({ paneSeparatorColor: "#333333" }).paneSeparatorColor,
    themeColor("border")
  );
});

test("the last replay session is kept only when complete", () => {
  const lastSession = { symbolKey: SYMBOL, timeframe: 60, cursorTime: 1_000 };

  assert.deepEqual(decodeReplay({ lastSession }), { lastSession });
  for (const stored of [
    { lastSession: { ...lastSession, symbolKey: "" } },
    { lastSession: { ...lastSession, timeframe: 1.5 } },
    { lastSession: { symbolKey: SYMBOL, timeframe: 60 } },
    { lastSession: null },
    null,
  ]) {
    assert.deepEqual(decodeReplay(stored), { lastSession: null });
  }
});

test("alerts choices accept known values only", () => {
  assert.deepEqual(decodeAlerts({ activeOnly: true }), { activeOnly: true });
  assert.deepEqual(decodeAlerts({ activeOnly: 1 }), { activeOnly: false });
});
