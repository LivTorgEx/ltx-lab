import type { UndoEntry } from "../undo/undoStack";
import type { Drawing } from "./types";

/** What an undo or redo of a drawing change writes: drawings back in place, or ids away. */
export type DrawingHistoryTarget = {
  /** Draws and stores the drawings (added, or replacing the ones with the same ids). */
  put: (drawings: readonly Drawing[]) => void;
  /** Removes the drawings from the chart and the storage. */
  remove: (ids: readonly string[]) => void;
};

/** The drawing commands of the chart history. */
export type DrawingCommand =
  | "create"
  | "move"
  | "clone"
  | "paste"
  | "remove"
  | "erase"
  | "lock"
  | "unlock"
  | "hide"
  | "show"
  | "reorder"
  | "group"
  | "ungroup"
  | "style"
  | "text"
  | "visibility"
  | "sync";

/**
 * Menu label of a command ("Undo {label}"): the tool's name for one drawing, "drawings" for
 * several.
 */
export function drawingCommandLabel(
  command: DrawingCommand,
  toolLabels: readonly string[]
): string {
  const [only] = toolLabels;
  const subject =
    toolLabels.length === 1 && only !== undefined ? only : "drawings";
  switch (command) {
    case "create":
      return `Create ${subject}`;
    case "move":
      return `Move ${subject}`;
    case "clone":
      return `Clone ${subject}`;
    case "paste":
      return `Paste ${subject}`;
    case "remove":
      return `Remove ${subject}`;
    case "erase":
      return `Erase ${subject}`;
    case "lock":
      return `Lock ${subject}`;
    case "unlock":
      return `Unlock ${subject}`;
    case "hide":
      return `Hide ${subject}`;
    case "show":
      return `Show ${subject}`;
    case "reorder":
      return `Change the order of ${subject}`;
    case "group":
      return `Group ${subject}`;
    case "ungroup":
      return `Ungroup ${subject}`;
    case "style":
      return `Change ${subject}`;
    case "text":
      return `Edit the text of ${subject}`;
    case "visibility":
      return `Change the intervals of ${subject}`;
    case "sync":
      return `Change the sync of ${subject}`;
  }
}

function ids(drawings: readonly Drawing[]): Set<string> {
  return new Set(drawings.map(({ id }) => id));
}

/**
 * The undo entry of a drawing change: the drawings it touched as they were (`before`) and as
 * they are (`after`). Undo removes the drawings it added and puts the others back as they
 * were; Redo does the opposite. `null` when nothing was touched.
 */
export function drawingChangeEntry(
  label: string,
  before: readonly Drawing[],
  after: readonly Drawing[],
  target: DrawingHistoryTarget
): UndoEntry | null {
  if (before.length === 0 && after.length === 0) {
    return null;
  }
  const beforeIds = ids(before);
  const afterIds = ids(after);
  const added = [...afterIds].filter((id) => !beforeIds.has(id));
  const removed = [...beforeIds].filter((id) => !afterIds.has(id));
  const restore = (gone: readonly string[], drawings: readonly Drawing[]) => {
    if (gone.length > 0) {
      target.remove(gone);
    }
    if (drawings.length > 0) {
      target.put(drawings);
    }
  };
  const snapshotBefore = [...before];
  const snapshotAfter = [...after];
  return {
    label,
    undo: () => restore(added, snapshotBefore),
    redo: () => restore(removed, snapshotAfter),
  };
}

/**
 * Pushes undo entries, and groups the entries pushed while `run` runs into one entry
 * ("Remove N drawings & N indicator(s)" is one undo step for both kinds).
 */
export type UndoBatch = {
  push: (entry: UndoEntry) => void;
  run: (label: string, change: () => void) => void;
};

/** An undo batch over `push` (the chart's `UndoHistory.push`). */
export function createUndoBatch(push: (entry: UndoEntry) => void): UndoBatch {
  let collected: UndoEntry[] | null = null;
  return {
    push: (entry) => {
      if (collected === null) {
        push(entry);
      } else {
        collected.push(entry);
      }
    },
    run: (label, change) => {
      if (collected !== null) {
        // Already grouping: the outer group takes these entries too.
        change();
        return;
      }
      const entries: UndoEntry[] = [];
      collected = entries;
      try {
        change();
      } finally {
        collected = null;
      }
      const [only] = entries;
      if (entries.length === 1 && only !== undefined) {
        push({ ...only, label });
      } else if (entries.length > 1) {
        push({
          label,
          undo: () => [...entries].reverse().forEach((entry) => entry.undo()),
          redo: () => entries.forEach((entry) => entry.redo()),
        });
      }
    },
  };
}
