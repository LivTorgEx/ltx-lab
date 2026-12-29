import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createTouchLongPress,
  LONG_PRESS_MS,
  type LongPressPoint,
  type LongPressPointer,
  type LongPressTimer,
} from "./touchLongPress";

/** A timer the test runs by hand: `elapse` runs the pending one that was not cancelled. */
function manualTimer() {
  const pending: Array<{ run: () => void; ms: number; cancelled: boolean }> =
    [];
  const timer: LongPressTimer = (run, ms) => {
    const entry = { run, ms, cancelled: false };
    pending.push(entry);
    return () => {
      entry.cancelled = true;
    };
  };
  const elapse = () => {
    const due = pending.splice(0).filter(({ cancelled }) => !cancelled);
    due.forEach(({ run }) => run());
    return due.map(({ ms }) => ms);
  };
  return { timer, elapse };
}

function pointer(
  clientX: number,
  clientY: number,
  pointerType = "touch",
  isPrimary = true
): LongPressPointer {
  return { pointerType, isPrimary, clientX, clientY };
}

function longPresses() {
  const presses: LongPressPoint[] = [];
  const { timer, elapse } = manualTimer();
  const press = createTouchLongPress((point) => presses.push(point), timer);
  return { press, presses, elapse };
}

test("a finger held still for the long-tap time is a long press at the press point", () => {
  const { press, presses, elapse } = longPresses();
  press.down(pointer(100, 200));
  // Less than 5 px (horizontal plus vertical) from the press point.
  press.move(pointer(102, 202));
  assert.deepEqual(elapse(), [LONG_PRESS_MS]);
  assert.deepEqual(presses, [{ x: 100, y: 200 }]);
  // The release after it starts nothing more.
  press.end();
  assert.deepEqual(elapse(), []);
  assert.equal(presses.length, 1);
});

test("a move of 5 px, a release, a cancel or a second finger ends the press", () => {
  const { press, presses, elapse } = longPresses();
  press.down(pointer(100, 200));
  press.move(pointer(103, 202));
  elapse();

  press.down(pointer(100, 200));
  press.end();
  elapse();

  press.down(pointer(100, 200));
  press.down(pointer(300, 200, "touch", false));
  elapse();

  assert.deepEqual(presses, []);
});

test("a mouse or a pen never starts a long press", () => {
  const { press, presses, elapse } = longPresses();
  press.down(pointer(100, 200, "mouse"));
  elapse();
  press.down(pointer(100, 200, "pen"));
  elapse();
  assert.deepEqual(presses, []);
});

test("a new press starts over at its own point", () => {
  const { press, presses, elapse } = longPresses();
  press.down(pointer(100, 200));
  press.down(pointer(10, 20));
  elapse();
  assert.deepEqual(presses, [{ x: 10, y: 20 }]);
});
