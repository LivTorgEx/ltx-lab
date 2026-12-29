import { useEffect } from "react";

import { useChart } from "../context/chart";
import { attachPointerEffect } from "../overlays/pointerEffect";
import { useDrawingSession } from "./drawingSessionContext";

/**
 * Applies the chart's cursor (Cursors group) while it is mounted: the CSS cursor
 * over the panes and the pointer effect (Dot, Demonstration ring and click ripple, Magic
 * trail). Alt with a drawing tool armed shows the Demonstration cursor. It renders nothing; it
 * sits inside the drawing session, so it works while the drawing toolbar is hidden.
 */
export function DrawingPointerEffect() {
  const session = useDrawingSession();
  const chart = useChart();
  const cursor = session?.cursor ?? null;

  useEffect(() => {
    if (chart === null || cursor === null) {
      return;
    }
    return attachPointerEffect(chart, cursor);
  }, [chart, cursor]);

  return null;
}
