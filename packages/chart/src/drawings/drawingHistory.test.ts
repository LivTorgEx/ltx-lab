import assert from "node:assert/strict";
import { test } from "node:test";

import type { UndoEntry } from "../undo/undoStack";
import {
  createUndoBatch,
  drawingChangeEntry,
  drawingCommandLabel,
  type DrawingHistoryTarget,
} from "./drawingHistory";
import { newDrawing, newDrawingBase } from "./serialize";
import type { Drawing } from "./types";

const MINUTE = 60_000;

function ray(id: string, value: number): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id, zIndex: 0, updatedAt: 1 }),
    "ray",
    [
      { timestamp: MINUTE, value },
      { timestamp: 2 * MINUTE, value: value + 1 },
    ]
  );
  assert.ok(drawing, "ray drawing fits");
  return drawing;
}

/** A store the entries write to, as the controller's storage and overlays. */
function store(initial: readonly Drawing[]) {
  const drawings = new Map(initial.map((drawing) => [drawing.id, drawing]));
  const target: DrawingHistoryTarget = {
    put: (put) => put.forEach((drawing) => drawings.set(drawing.id, drawing)),
    remove: (ids) => ids.forEach((id) => drawings.delete(id)),
  };
  const values = () =>
    [...drawings.values()].map(
      ({ id, points }) => `${id}:${points[0]?.value ?? ""}`
    );
  return { drawings, target, values };
}

test("labels name the tool of one drawing and say drawings for several", () => {
  assert.equal(drawingCommandLabel("move", ["Ray"]), "Move Ray");
  assert.equal(
    drawingCommandLabel("remove", ["Ray", "Ray"]),
    "Remove drawings"
  );
  assert.equal(
    drawingCommandLabel("create", ["Trend line"]),
    "Create Trend line"
  );
  assert.equal(
    drawingCommandLabel("reorder", ["Ray"]),
    "Change the order of Ray"
  );
  assert.equal(drawingCommandLabel("paste", []), "Paste drawings");
});

test("a change undoes to the drawings before and redoes to the drawings after", () => {
  const { drawings, target, values } = store([ray("a", 10), ray("b", 20)]);
  const before = [ray("a", 10), ray("b", 20)];
  const after = [ray("a", 15)];
  // The change: a moved, b removed, c added.
  drawings.set("a", ray("a", 15));
  drawings.delete("b");
  const added = ray("c", 30);
  drawings.set("c", added);

  const entry = drawingChangeEntry(
    "Change drawings",
    before,
    [...after, added],
    target
  );
  assert.ok(entry);
  assert.equal(entry.label, "Change drawings");

  entry.undo();
  assert.deepEqual(values().sort(), ["a:10", "b:20"]);
  entry.redo();
  assert.deepEqual(values().sort(), ["a:15", "c:30"]);
  entry.undo();
  assert.deepEqual(values().sort(), ["a:10", "b:20"]);
});

test("an entry keeps its own copy of the drawing lists", () => {
  const { target, values } = store([]);
  const after = [ray("a", 10)];
  const entry = drawingChangeEntry("Create Ray", [], after, target);
  after.push(ray("b", 20));
  assert.ok(entry);
  entry.redo();
  assert.deepEqual(values(), ["a:10"]);
  entry.undo();
  assert.deepEqual(values(), []);
});

test("a change that touched nothing has no entry", () => {
  const { target } = store([]);
  assert.equal(drawingChangeEntry("Move Ray", [], [], target), null);
});

test("entries pushed while a batch runs are one undo step, undone in reverse order", () => {
  const pushed: UndoEntry[] = [];
  const batch = createUndoBatch((entry) => pushed.push(entry));
  const log: string[] = [];
  const entry = (name: string): UndoEntry => ({
    label: name,
    undo: () => log.push(`undo ${name}`),
    redo: () => log.push(`redo ${name}`),
  });

  batch.push(entry("alone"));
  batch.run("Remove 1 drawing & 1 indicator", () => {
    batch.push(entry("drawings"));
    // A nested run joins the outer step.
    batch.run("inner", () => batch.push(entry("indicators")));
  });
  assert.deepEqual(
    pushed.map(({ label }) => label),
    ["alone", "Remove 1 drawing & 1 indicator"]
  );

  pushed[1]?.undo();
  assert.deepEqual(log, ["undo indicators", "undo drawings"]);
  pushed[1]?.redo();
  assert.deepEqual(log.slice(2), ["redo drawings", "redo indicators"]);
});

test("a batch of one entry takes the batch label; an empty batch pushes nothing", () => {
  const pushed: UndoEntry[] = [];
  const batch = createUndoBatch((entry) => pushed.push(entry));
  let undone = 0;
  batch.run("Remove 2 drawings", () =>
    batch.push({
      label: "Remove drawings",
      undo: () => (undone += 1),
      redo: () => undefined,
    })
  );
  batch.run("Remove 0 drawings", () => undefined);
  assert.deepEqual(
    pushed.map(({ label }) => label),
    ["Remove 2 drawings"]
  );
  pushed[0]?.undo();
  assert.equal(undone, 1);
});

test("a change that throws still ends the batch", () => {
  const pushed: UndoEntry[] = [];
  const batch = createUndoBatch((entry) => pushed.push(entry));
  assert.throws(() =>
    batch.run("Broken", () => {
      throw new Error("storage full");
    })
  );
  batch.push({ label: "After", undo: () => undefined, redo: () => undefined });
  assert.deepEqual(
    pushed.map(({ label }) => label),
    ["After"]
  );
});
