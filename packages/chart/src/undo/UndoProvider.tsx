import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type { Chart, Nullable } from "klinecharts";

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

/** An undo stack and the chart its entries were recorded on. */
type ChartUndoStack = {
  chart: Nullable<Chart>;
  stack: UndoStack;
};

/**
 * The undo history of one chart. A change pushed while an Undo or Redo runs is the undo
 * itself writing its state back, so it is not recorded. A new chart in `ChartContext` (a
 * symbol switch re-creates it) starts an empty history: the entries of the previous chart
 * are not replayed on it.
 */
export function UndoProvider({ children }: Props) {
  const chart = useChart();
  const stackRef = useRef<ChartUndoStack>({
    chart,
    stack: EMPTY_UNDO_STACK,
  });
  const applyingRef = useRef(false);
  const [shown, setShown] = useState<ChartUndoStack>({
    chart,
    stack: EMPTY_UNDO_STACK,
  });
  // A stack recorded on another chart shows as empty from the render the chart changes in.
  if (shown.chart !== chart) {
    setShown({ chart, stack: EMPTY_UNDO_STACK });
  }
  const stack = shown.stack;

  const commit = useCallback((next: UndoStack) => {
    stackRef.current = { chart: stackRef.current.chart, stack: next };
    setShown(stackRef.current);
  }, []);

  // From this effect on, Push, Undo and Redo work on the new chart's empty stack.
  useEffect(() => {
    stackRef.current = { chart, stack: EMPTY_UNDO_STACK };
  }, [chart]);

  const push = useCallback(
    (entry: UndoEntry) => {
      if (!applyingRef.current) {
        commit(pushUndo(stackRef.current.stack, entry));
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
    () => apply(undoStep(stackRef.current.stack), (entry) => entry.undo()),
    [apply]
  );
  const redo = useCallback(
    () => apply(redoStep(stackRef.current.stack), (entry) => entry.redo()),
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
