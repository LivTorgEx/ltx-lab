import assert from "node:assert/strict";
import { test } from "node:test";

import type { DrawingArm } from "./drawingController";
import { drawingsTakeEscape } from "./drawingSessionContext";

const IDLE = { armed: null, measureShown: false, selection: null };

test("Esc is the drawings' while any tool is armed, before the replay's start picking", () => {
  const tools: DrawingArm[] = [
    { kind: "drawing", tool: "trendLine" },
    { kind: "drawing", tool: "path" },
    { kind: "glyph", tool: "icon", glyph: "flag" },
    { kind: "measure" },
    { kind: "zoom" },
    { kind: "eraser" },
    { kind: "forecast" },
  ];
  tools.forEach((armed) => {
    assert.equal(drawingsTakeEscape({ ...IDLE, armed }), true, armed.kind);
  });
});

test("Esc is the drawings' with a finished measure or a selection; otherwise the replay's", () => {
  assert.equal(drawingsTakeEscape(IDLE), false);
  assert.equal(drawingsTakeEscape({ ...IDLE, measureShown: true }), true);
  assert.equal(
    drawingsTakeEscape({
      ...IDLE,
      selection: { kind: "stored", ids: ["drawing_1"] },
    }),
    true
  );
  // The selected forecast path (a transient drawing) is deselected first too.
  assert.equal(
    drawingsTakeEscape({
      ...IDLE,
      selection: { kind: "transient", id: "forecast" },
    }),
    true
  );
});
