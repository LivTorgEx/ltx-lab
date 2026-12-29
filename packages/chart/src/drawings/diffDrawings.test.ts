import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor } from "../display/chartColor";
import { diffDrawings } from "./diffDrawings";
import { newDrawing, newDrawingBase } from "./serialize";
import type { ChartDrawingPoint, Drawing, DrawingTool } from "./types";

function drawingOf(
  id: string,
  tool: DrawingTool,
  points: ChartDrawingPoint[],
  locked = false
): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id, zIndex: 0, updatedAt: 1, locked }),
    tool,
    points
  );
  assert.ok(drawing !== null);
  return drawing;
}

function ray(id: string, value: number, locked = false): Drawing {
  return drawingOf(
    id,
    "ray",
    [
      { timestamp: 60_000, value },
      { timestamp: 120_000, value: value + 1 },
    ],
    locked
  );
}

function savedLine(id: string): Drawing {
  return drawingOf(id, "trendLine", [
    { timestamp: 60_000, value: 1 },
    { timestamp: 120_000, value: 2 },
  ]);
}

test("a reload touches only the drawings that changed", () => {
  const unchanged = ray("unchanged", 1);
  const moved = ray("moved", 2);
  const locked = ray("locked", 3);
  const gone = ray("gone", 4);
  const current = new Map(
    [unchanged, moved, locked, gone].map((drawing) => [drawing.id, drawing])
  );

  const diff = diffDrawings(current, [
    // Only the change time differs: nothing to redraw.
    { ...unchanged, updatedAt: 99 },
    ray("moved", 20),
    ray("locked", 3, true),
    ray("added", 5),
  ]);

  assert.deepEqual(
    diff.create.map(({ id }) => id),
    ["added"]
  );
  assert.deepEqual(
    diff.update.map(({ id }) => id),
    ["moved", "locked"]
  );
  assert.deepEqual(diff.remove, ["gone"]);
});

test("a changed tool redraws the overlay", () => {
  const drawn = ray("same-id", 1);
  const rectangle = drawingOf("same-id", "rectangle", [
    { timestamp: 60_000, value: 1 },
    { timestamp: 120_000, value: 2 },
  ]);

  const diff = diffDrawings(new Map([[drawn.id, drawn]]), [rectangle]);

  assert.deepEqual(diff.remove, ["same-id"]);
  assert.deepEqual(diff.create, [rectangle]);
  assert.deepEqual(diff.update, []);
});

test("a changed note text is an update", () => {
  const blank = drawingOf("note", "textNote", [
    { timestamp: 60_000, value: 1 },
  ]);
  assert.ok(blank.tool === "textNote");
  const note = (content: string): Drawing => ({
    ...blank,
    properties: {
      ...blank.properties,
      text: { ...blank.properties.text, content },
    },
  });

  const diff = diffDrawings(new Map([["note", note("before")]]), [
    note("after"),
  ]);

  assert.deepEqual(
    diff.update.map(({ id }) => id),
    ["note"]
  );
});

test("saved drawings: a style, order or visibility change updates; a pane change redraws", () => {
  const line = savedLine("line");
  assert.ok(line.tool === "trendLine");
  const recoloured: Drawing = {
    ...line,
    properties: {
      ...line.properties,
      stroke: { ...line.properties.stroke, color: paletteColor("#22c55e") },
    },
  };
  const current = new Map([
    ["line", line],
    ["order", savedLine("order")],
    ["hidden", savedLine("hidden")],
    ["pane", savedLine("pane")],
    ["same", savedLine("same")],
  ]);

  const diff = diffDrawings(current, [
    recoloured,
    { ...savedLine("order"), zIndex: 3 },
    { ...savedLine("hidden"), hidden: true },
    { ...savedLine("pane"), pane: { kind: "indicator", indicatorId: "rsi" } },
    { ...savedLine("same"), updatedAt: 50 },
  ]);

  assert.deepEqual(
    diff.update.map(({ id }) => id),
    ["line", "order", "hidden"]
  );
  assert.deepEqual(
    diff.create.map(({ id }) => id),
    ["pane"]
  );
  assert.deepEqual(diff.remove, ["pane"]);
});
