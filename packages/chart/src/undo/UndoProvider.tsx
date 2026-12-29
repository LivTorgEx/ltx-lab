import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { useChart } from "../context/chart";
import { UndoContext, type UndoHistory } from "./undoContext";
import {
  EMPTY_UNDO_STACK,
  pushUndo,
  redoLabel,
  redoStep,
  undoLabel,
  undoStep,
  type UndoEntry,
  type UndoStack,
  type UndoStep,
} from "./undoStack";

type Props = {
  children: ReactNode;
};

/**
 * The undo history of one chart. A change pushed while an Undo or Redo runs is the undo
 * itself writing its state back, so it is not recorded. A new chart in `ChartContext` (a
 * symbol switch re-creates it) starts an empty history: the entries of the previous chart
 * are not replayed on it.
 */
export function UndoProvider({ children }: Props) {
  const chart = useChart();
  const stackRef = useRef<UndoStack>(EMPTY_UNDO_STACK);
  const applyingRef = useRef(false);
  const [stack, setStack] = useState<UndoStack>(EMPTY_UNDO_STACK);

  const commit = useCallback((next: UndoStack) => {
    stackRef.current = next;
    setStack(next);
  }, []);

  useEffect(() => {
    commit(EMPTY_UNDO_STACK);
  }, [chart, commit]);

  const push = useCallback(
    (entry: UndoEntry) => {
      if (!applyingRef.current) {
        commit(pushUndo(stackRef.current, entry));
      }
    },
    [commit]
  );

  const apply = useCallback(
    (step: UndoStep | null, run: (entry: UndoEntry) => void) => {
      if (step === null) {
        return;
      }
      commit(step.stack);
      applyingRef.current = true;
      try {
        run(step.entry);
      } finally {
        applyingRef.current = false;
      }
    },
    [commit]
  );

  const undo = useCallback(
    () => apply(undoStep(stackRef.current), (entry) => entry.undo()),
    [apply]
  );
  const redo = useCallback(
    () => apply(redoStep(stackRef.current), (entry) => entry.redo()),
    [apply]
  );

  const history = useMemo<UndoHistory>(
    () => ({
      push,
      undo,
      redo,
      canUndo: stack.past.length > 0,
      canRedo: stack.future.length > 0,
      undoLabel: undoLabel(stack),
      redoLabel: redoLabel(stack),
    }),
    [push, undo, redo, stack]
  );

  return (
    <UndoContext.Provider value={history}>{children}</UndoContext.Provider>
  );
}
