/** One undoable change: what Undo and Redo do, and the label the menus show ("Undo {label}"). */
export type UndoEntry = {
  label: string;
  undo: () => void;
  redo: () => void;
};

/** The changes that can be undone (`past`, last = next undo) and redone (`future`, last = next redo). */
export type UndoStack = {
  readonly past: readonly UndoEntry[];
  readonly future: readonly UndoEntry[];
};

function last(entries: readonly UndoEntry[]): UndoEntry | undefined {
  return entries.length === 0 ? undefined : entries[entries.length - 1];
}

/** A change taken off one side of the stack, and the stack after it. */
export type UndoStep = { stack: UndoStack; entry: UndoEntry };

/** Most changes a chart can undo; pushing one more drops the oldest. */
export const UNDO_LIMIT = 100;

export const EMPTY_UNDO_STACK: UndoStack = { past: [], future: [] };

/** `stack` after a new change: it can be undone, and the changes undone before can no longer be redone. */
export function pushUndo(stack: UndoStack, entry: UndoEntry): UndoStack {
  const past = [...stack.past, entry];
  return {
    past:
      past.length > UNDO_LIMIT ? past.slice(past.length - UNDO_LIMIT) : past,
    future: [],
  };
}

/** The change to undo and the stack after it, or `null` when nothing can be undone. */
export function undoStep(stack: UndoStack): UndoStep | null {
  const entry = last(stack.past);
  if (entry === undefined) {
    return null;
  }
  return {
    entry,
    stack: { past: stack.past.slice(0, -1), future: [...stack.future, entry] },
  };
}

/** The change to redo and the stack after it, or `null` when nothing can be redone. */
export function redoStep(stack: UndoStack): UndoStep | null {
  const entry = last(stack.future);
  if (entry === undefined) {
    return null;
  }
  return {
    entry,
    stack: { past: [...stack.past, entry], future: stack.future.slice(0, -1) },
  };
}

/** The label of the change Undo reverts, or `null`. */
export function undoLabel(stack: UndoStack): string | null {
  return last(stack.past)?.label ?? null;
}

/** The label of the change Redo applies again, or `null`. */
export function redoLabel(stack: UndoStack): string | null {
  return last(stack.future)?.label ?? null;
}
