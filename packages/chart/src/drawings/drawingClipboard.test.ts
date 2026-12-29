import assert from "node:assert/strict";
import { test } from "node:test";

import type { CopiedIndicator } from "../indicators/indicatorOperations";
import { createChartClipboard, pastedDrawings } from "./drawingClipboard";
import { newDrawing, newDrawingBase } from "./serialize";
import type { Drawing, DrawingBase } from "./types";

const MINUTE = 60_000;

function ray(id: string, base: Partial<DrawingBase> = {}): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id, zIndex: 3, updatedAt: 1, ...base }),
    "ray",
    [
      { timestamp: MINUTE, value: 100 },
      { timestamp: 2 * MINUTE, value: 101 },
    ]
  );
  assert.ok(drawing, "ray drawing fits");
  return drawing;
}

const RSI: CopiedIndicator = {
  item: { indicator: { name: "RSI" }, isStack: false },
  pane: "own",
};

test("the clipboard holds either drawings or one indicator, the latest copy", () => {
  const clipboard = createChartClipboard();
  let changes = 0;
  clipboard.subscribe(() => {
    changes += 1;
  });
  assert.equal(clipboard.read(), null);

  clipboard.copyDrawings([ray("a"), ray("b")]);
  const drawings = clipboard.read();
  assert.equal(drawings?.kind, "drawings");
  assert.deepEqual(
    drawings?.kind === "drawings" ? drawings.drawings.map(({ id }) => id) : [],
    ["a", "b"]
  );

  // A copied indicator replaces the drawings; it pastes as an indicator.
  clipboard.copyIndicator(RSI);
  const indicator = clipboard.read();
  assert.deepEqual(indicator, { kind: "indicator", indicator: RSI });

  // Copying nothing keeps the content.
  clipboard.copyDrawings([]);
  assert.deepEqual(clipboard.read(), { kind: "indicator", indicator: RSI });
  assert.equal(changes, 2);
});

test("the copied drawings are a snapshot of the copy", () => {
  const clipboard = createChartClipboard();
  const copied = [ray("a")];
  clipboard.copyDrawings(copied);
  copied.push(ray("b"));
  const content = clipboard.read();
  assert.equal(content?.kind === "drawings" ? content.drawings.length : 0, 1);
});

test("pasted drawings get new ids at the same times and prices, on top, unlocked and shown", () => {
  const group = { id: "g", name: "Levels" };
  const copied = [
    ray("a", { locked: true, hidden: true, group }),
    ray("b", { pane: { kind: "indicator", indicatorId: "rsi_1" } }),
  ];
  let next = 0;
  const pasted = pastedDrawings(copied, {
    createId: () => `new_${(next += 1)}`,
    now: 9_000,
    firstZIndex: 7,
    sync: { kind: "chart", chartId: "other_chart" },
    // This chart has no RSI: that drawing goes on the candle pane.
    pane: (pane) => (pane.kind === "indicator" ? { kind: "candle" } : pane),
  });

  assert.deepEqual(
    pasted.map(
      ({
        id,
        zIndex,
        locked,
        hidden,
        group: pastedGroup,
        pane,
        updatedAt,
      }) => ({
        id,
        zIndex,
        locked,
        hidden,
        group: pastedGroup,
        pane,
        updatedAt,
      })
    ),
    [
      {
        id: "new_1",
        zIndex: 7,
        locked: false,
        hidden: false,
        group: null,
        pane: { kind: "candle" },
        updatedAt: 9_000,
      },
      {
        id: "new_2",
        zIndex: 8,
        locked: false,
        hidden: false,
        group: null,
        pane: { kind: "candle" },
        updatedAt: 9_000,
      },
    ]
  );
  for (const [index, drawing] of pasted.entries()) {
    const source = copied[index];
    assert.ok(source);
    assert.deepEqual(drawing.points, source.points);
    assert.deepEqual(drawing.properties, source.properties);
    assert.equal(drawing.tool, source.tool);
    assert.deepEqual(drawing.sync, { kind: "chart", chartId: "other_chart" });
  }
  // The copies are not the copied drawings.
  assert.equal(copied[0]?.id, "a");
  assert.equal(copied[0]?.locked, true);
});
