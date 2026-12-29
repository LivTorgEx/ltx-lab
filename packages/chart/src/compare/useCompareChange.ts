import { useCallback } from "react";

import { useUndo } from "../undo/undoContext";
import {
  changeCompare,
  chartCompareStore,
  type CompareChange,
} from "./compareModes";

/**
 * Applies a compare change to the list stored under the chart settings name `name`, as one
 * entry of the chart's undo history (`changeCompare`). Returns whether the list changed. The
 * Compare dialog, the compare legend rows and Merge all scales into one (the price-axis menu's
 * `onMergeScales`) use it.
 */
export function useCompareChange(
  name: string
): (change: CompareChange) => boolean {
  const { push } = useUndo();
  return useCallback(
    (change: CompareChange) =>
      changeCompare(chartCompareStore(name), change, push),
    [name, push]
  );
}
