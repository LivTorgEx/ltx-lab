import { useState } from "react";
import { Badge } from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { usePointerInput } from "../hooks/ui/usePointerInput";
import { usePaneBounds } from "../legend/usePaneBounds";
import { useDrawingSession } from "./drawingSessionContext";
import { drawingHintText } from "./toolbarGroups";

/**
 * The chip at the bottom centre of the panes while the armed tool waits for clicks, as
 * TradingView's "Click to set the start and the end of the measurement". It is part of the
 * chart (no message pop-up) and takes no pointer events. Its wording follows the input of the
 * latest press: after a tap the measure hint says "Tap to set the start and the end of the
 * measurement" and the forecast hint says "Tap to add points, double-tap to finish".
 * The chip stays inside the bottom pane's drawing area: a text wider than the pane (at 390 px)
 * wraps onto more lines, so it never covers the drawing toolbar or the price axis.
 */
export function DrawingHint() {
  const session = useDrawingSession();
  const chart = useChart();
  const input = usePointerInput();
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const text = session === null ? null : drawingHintText(session.armed, input);
  // The panes are measured only while a hint shows.
  const panes = usePaneBounds(chart, text === null ? null : root);
  const bottom = panes[panes.length - 1];

  return (
    <div ref={setRoot} className="pointer-events-none absolute inset-0">
      {text !== null && bottom !== undefined ? (
        <div
          className="pointer-events-none absolute flex items-end justify-center px-2 pb-2"
          style={{
            top: bottom.top,
            left: bottom.left,
            width: bottom.width,
            height: bottom.height,
          }}
        >
          <div role="status">
            <Badge variant="default" wrap>
              {text}
            </Badge>
          </div>
        </div>
      ) : null}
    </div>
  );
}
