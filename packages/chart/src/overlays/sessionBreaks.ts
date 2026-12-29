import { registerOverlay, type OverlayFigure } from "klinecharts";

/** The overlay that draws the session breaks (Time axis menu → Session breaks). */
export const SESSION_BREAKS_OVERLAY = "sessionBreaks";

/** What the session breaks overlay draws: a line before each bar of `times`, in `color`. */
export type SessionBreaksData = {
  times: readonly number[];
  color: string;
};

/**
 * A dashed vertical line between the last bar of a day and the first bar of the next, over
 * the pane's height. It takes no pointer events: it cannot be selected or moved.
 */
registerOverlay<SessionBreaksData>({
  name: SESSION_BREAKS_OVERLAY,
  totalStep: 2,
  lock: true,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,

  createPointFigures: ({ chart, overlay, bounding, xAxis }) => {
    const times = overlay.extendData?.times ?? [];
    const color = overlay.extendData?.color;
    if (xAxis === null || color === undefined) {
      return [];
    }
    const halfBar = chart.getBarSpace().halfBar;
    return times.flatMap((time): OverlayFigure[] => {
      const x = Math.round(xAxis.convertTimestampToPixel(time) - halfBar);
      if (x < 0 || x > bounding.width) {
        return [];
      }
      return [
        {
          type: "line",
          ignoreEvent: true,
          attrs: {
            coordinates: [
              { x, y: 0 },
              { x, y: bounding.height },
            ],
          },
          styles: { style: "dashed", size: 1, color, dashedValue: [4, 4] },
        },
      ];
    });
  },
});
