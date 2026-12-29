import { createContext, useContext } from "react";

import type { UndoEntry } from "./undoStack";

/** The undo history of one chart (`UndoProvider`). */
export type UndoHistory = {
  /** Records a change the user made; it can then be undone. */
  push: (entry: UndoEntry) => void;
  undo: () => void;
  redo: () => void;
  canUndo: boolean;
  canRedo: boolean;
  /** Label of the change Undo reverts, or `null`. */
  undoLabel: string | null;
  /** Label of the change Redo applies again, or `null`. */
  redoLabel: string | null;
};

/** Outside an `UndoProvider` changes are not recorded and Undo does nothing. */
const NO_UNDO_HISTORY: UndoHistory = {
  push: () => {},
  undo: () => {},
  redo: () => {},
  canUndo: false,
  canRedo: false,
  undoLabel: null,
  redoLabel: null,
};

export const UndoContext = createContext<UndoHistory>(NO_UNDO_HISTORY);

/** The undo history of the chart; a no-op history outside an `UndoProvider`. */
export function useUndo(): UndoHistory {
  return useContext(UndoContext);
}
