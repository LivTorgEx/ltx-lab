import assert from "node:assert/strict";
import { test } from "node:test";

import { drawingPaneAt, drawingPaneId } from "./paneAnchor";

const INDICATORS = [
  { id: "volume", paneId: "candle_pane" },
  { id: "rsi", paneId: "pane_2" },
  { id: "macd", paneId: "pane_3" },
];

test("a drawing saves the indicator of its pane, not the pane id", () => {
  assert.deepEqual(drawingPaneAt("candle_pane", INDICATORS), {
    kind: "candle",
  });
  assert.deepEqual(drawingPaneAt("pane_2", INDICATORS), {
    kind: "indicator",
    indicatorId: "rsi",
  });
  // A pane without an indicator saves as the candle pane.
  assert.deepEqual(drawingPaneAt("pane_9", INDICATORS), { kind: "candle" });
});

test("a saved drawing is drawn on its indicator's current pane", () => {
  const rsi = { kind: "indicator", indicatorId: "rsi" } as const;
  assert.equal(drawingPaneId(rsi, INDICATORS), "pane_2");
  // The panes were rebuilt in another order: the drawing follows its indicator.
  assert.equal(
    drawingPaneId(rsi, [
      { id: "rsi", paneId: "pane_5" },
      { id: "macd", paneId: "pane_4" },
    ]),
    "pane_5"
  );
  assert.equal(drawingPaneId({ kind: "candle" }, []), "candle_pane");
});

test("a drawing of a missing indicator is not drawn", () => {
  assert.equal(
    drawingPaneId({ kind: "indicator", indicatorId: "stoch" }, INDICATORS),
    null
  );
});
