import assert from "node:assert/strict";
import { test } from "node:test";

import type { DrawingArm } from "../drawings/drawingController";
import { startReplayBarSelection } from "./replayContext";

/** What Select bar does, in order. */
function selectBar(armed: DrawingArm | null, withDrawings = true): string[] {
  const calls: string[] = [];
  startReplayBarSelection(
    { selectBar: () => calls.push("select bar") },
    withDrawings ? { armed, disarm: () => calls.push("disarm") } : null
  );
  return calls;
}

test("Select bar disarms any armed tool first, so the next click picks the start bar", () => {
  const tools: DrawingArm[] = [
    { kind: "drawing", tool: "horizontalLine" },
    { kind: "drawing", tool: "brush" },
    { kind: "drawing", tool: "fibChannel" },
    { kind: "glyph", tool: "emoji", glyph: "🚀" },
    { kind: "measure" },
    { kind: "zoom" },
    { kind: "eraser" },
  ];
  tools.forEach((armed) => {
    assert.deepEqual(selectBar(armed), ["disarm", "select bar"], armed.kind);
  });
});

test("Select bar with the cursor, or on a chart without drawings, only picks the bar", () => {
  assert.deepEqual(selectBar(null), ["select bar"]);
  assert.deepEqual(selectBar(null, false), ["select bar"]);
});
