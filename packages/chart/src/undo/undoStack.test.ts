import assert from "node:assert/strict";
import { test } from "node:test";

import {
  EMPTY_UNDO_STACK,
  UNDO_LIMIT,
  pushUndo,
  redoLabel,
  redoStep,
  undoLabel,
  undoStep,
  type UndoEntry,
  type UndoStack,
} from "./undoStack";

/** An entry that changes `state.value` between `before` and `after`. */
function change(
  state: { value: number },
  label: string,
  before: number,
  after: number
): UndoEntry {
  return {
    label,
    undo: () => {
      state.value = before;
    },
    redo: () => {
      state.value = after;
    },
  };
}

function runUndo(stack: UndoStack): UndoStack {
  const step = undoStep(stack);
  assert.ok(step);
  step.entry.undo();
  return step.stack;
}

function runRedo(stack: UndoStack): UndoStack {
  const step = redoStep(stack);
  assert.ok(step);
  step.entry.redo();
  return step.stack;
}

test("undo reverts the last change and redo applies it again", () => {
  const state = { value: 2 };
  let stack = pushUndo(
    EMPTY_UNDO_STACK,
    change(state, "change interval", 1, 2)
  );
  stack = pushUndo(stack, change(state, "change chart type", 2, 3));
  state.value = 3;

  stack = runUndo(stack);
  assert.equal(state.value, 2);
  stack = runUndo(stack);
  assert.equal(state.value, 1);
  assert.equal(undoStep(stack), null);

  stack = runRedo(stack);
  assert.equal(state.value, 2);
  stack = runRedo(stack);
  assert.equal(state.value, 3);
  assert.equal(redoStep(stack), null);
});

test("a new change after an undo clears what could be redone", () => {
  const state = { value: 0 };
  let stack = pushUndo(EMPTY_UNDO_STACK, change(state, "first", 0, 1));
  stack = runUndo(stack);
  assert.equal(redoLabel(stack), "first");

  stack = pushUndo(stack, change(state, "second", 0, 5));
  assert.equal(redoStep(stack), null);
  assert.equal(undoLabel(stack), "second");
});

test("the stack keeps the last hundred changes", () => {
  const state = { value: 0 };
  let stack = EMPTY_UNDO_STACK;
  for (let index = 1; index <= UNDO_LIMIT + 5; index += 1) {
    stack = pushUndo(stack, change(state, `change ${index}`, index - 1, index));
  }

  let undone = 0;
  while (undoStep(stack) !== null) {
    stack = runUndo(stack);
    undone += 1;
  }
  assert.equal(undone, UNDO_LIMIT);
  assert.equal(state.value, 5);
  assert.equal(redoLabel(stack), "change 6");
});

test("labels name the next undo and redo", () => {
  const state = { value: 0 };
  assert.equal(undoLabel(EMPTY_UNDO_STACK), null);
  assert.equal(redoLabel(EMPTY_UNDO_STACK), null);

  let stack = pushUndo(EMPTY_UNDO_STACK, change(state, "add indicator", 0, 1));
  stack = pushUndo(stack, change(state, "remove drawing", 1, 2));
  assert.equal(undoLabel(stack), "remove drawing");

  stack = runUndo(stack);
  assert.equal(undoLabel(stack), "add indicator");
  assert.equal(redoLabel(stack), "remove drawing");
});
