import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChartDrawingCursor } from "../types/client/chart";
import {
  EMPTY_POINTER_EFFECT,
  RIPPLE_DURATION,
  TRAIL_DURATION,
  addRipple,
  cursorCss,
  cursorStyles,
  expirePointerEffects,
  leavePointer,
  movePointer,
  pointerEffectAnimating,
  pointerEffectFigures,
  pointerEffectLook,
  type PointerEffectColors,
} from "./pointerEffect";

const COLORS: PointerEffectColors = {
  dot: "#ffffff",
  accent: (alpha) => `rgba(0, 0, 255, ${alpha})`,
};

const CURSORS: readonly ChartDrawingCursor[] = [
  "cross",
  "horizontal",
  "vertical",
  "dot",
  "arrow",
  "demonstration",
  "magic",
];

test("the horizontal and vertical cursors keep one crosshair line; dot and arrow none", () => {
  const lines = (cursor: ChartDrawingCursor) => {
    const { horizontal, vertical } = cursorStyles(cursor).crosshair;
    return [horizontal.line.show, vertical.line.show];
  };
  assert.deepEqual(lines("cross"), [true, true]);
  assert.deepEqual(lines("horizontal"), [true, false]);
  assert.deepEqual(lines("vertical"), [false, true]);
  assert.deepEqual(lines("dot"), [false, false]);
  assert.deepEqual(lines("arrow"), [false, false]);
  assert.deepEqual(lines("demonstration"), [true, true]);
  assert.deepEqual(lines("magic"), [true, true]);
});

test("only the dot and the arrow replace the library's pointer", () => {
  const replaced = CURSORS.filter((cursor) => cursorCss(cursor) !== null);
  assert.deepEqual(replaced, ["dot", "arrow"]);
});

test("the dot cursor draws one dot at the pointer, and nothing once the pointer left", () => {
  const look = pointerEffectLook("dot");
  const state = movePointer(
    EMPTY_POINTER_EFFECT,
    "candle_pane",
    40,
    25,
    0,
    false
  );
  const figures = pointerEffectFigures(state, look, 0, COLORS);
  assert.equal(figures.length, 1);
  assert.deepEqual(figures[0]?.attrs, { x: 40, y: 25, r: 3 });
  assert.equal(figures[0]?.ignoreEvent, true);
  assert.deepEqual(
    pointerEffectFigures(leavePointer(state), look, 0, COLORS),
    []
  );
});

test("a demonstration click ripples at the pointer and fades out over its duration", () => {
  const look = pointerEffectLook("demonstration");
  let state = movePointer(
    EMPTY_POINTER_EFFECT,
    "candle_pane",
    10,
    10,
    0,
    false
  );
  state = addRipple(state, 100);
  assert.equal(pointerEffectAnimating(state), true);

  const early = pointerEffectFigures(state, look, 100, COLORS);
  const late = pointerEffectFigures(
    state,
    look,
    100 + RIPPLE_DURATION / 2,
    COLORS
  );
  // The ripple and the ring at the pointer.
  assert.equal(early.length, 2);
  const radius = (figures: typeof early) => {
    const attrs = figures[0]?.attrs;
    return typeof attrs === "object" && attrs !== null && "r" in attrs
      ? attrs.r
      : null;
  };
  const earlyRadius = radius(early);
  const lateRadius = radius(late);
  assert.ok(typeof earlyRadius === "number" && typeof lateRadius === "number");
  assert.ok(lateRadius > earlyRadius);

  state = expirePointerEffects(state, 100 + RIPPLE_DURATION);
  assert.equal(pointerEffectAnimating(state), false);
  assert.equal(
    pointerEffectFigures(state, look, 100 + RIPPLE_DURATION, COLORS).length,
    1
  );
});

test("a click without the pointer on a pane starts no ripple", () => {
  assert.equal(addRipple(EMPTY_POINTER_EFFECT, 0), EMPTY_POINTER_EFFECT);
});

test("the magic trail leaves spaced sparkles that fade, and moving to another pane drops them", () => {
  const look = pointerEffectLook("magic");
  let state = movePointer(EMPTY_POINTER_EFFECT, "candle_pane", 0, 0, 0, true);
  state = movePointer(state, "candle_pane", 1, 1, 10, true);
  assert.equal(state.trail.length, 1, "too close to leave another sparkle");
  state = movePointer(state, "candle_pane", 20, 0, 20, true);
  assert.equal(state.trail.length, 2);
  assert.equal(pointerEffectFigures(state, look, 20, COLORS).length, 2);

  const faded = expirePointerEffects(state, TRAIL_DURATION + 10);
  assert.equal(faded.trail.length, 1);
  assert.equal(
    expirePointerEffects(state, TRAIL_DURATION + 20).trail.length,
    0
  );

  const moved = movePointer(state, "pane_rsi", 5, 5, 30, true);
  assert.equal(moved.paneId, "pane_rsi");
  assert.deepEqual(moved.trail, [{ x: 5, y: 5, time: 30 }]);
});

test("the cursors without an effect draw nothing", () => {
  const state = addRipple(
    movePointer(EMPTY_POINTER_EFFECT, "candle_pane", 3, 3, 0, true),
    0
  );
  for (const cursor of [
    "cross",
    "horizontal",
    "vertical",
    "arrow",
  ] satisfies ChartDrawingCursor[]) {
    assert.deepEqual(
      pointerEffectFigures(state, pointerEffectLook(cursor), 0, COLORS),
      [],
      cursor
    );
  }
});
