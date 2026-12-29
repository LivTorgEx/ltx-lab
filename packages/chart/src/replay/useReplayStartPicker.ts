import { useEffect, useRef } from "react";
import { registerOverlay, type Chart, type OverlayFigure } from "klinecharts";

import { readChartTheme } from "../display/chartTheme";
import {
  PRICE_LABEL_PADDING,
  PRICE_LABEL_TEXT_SIZE,
} from "../display/priceScaleLabels";
import { removeInProgressOverlay } from "../drawings/inProgressOverlay";

/** Overlay group of the start line. */
export const REPLAY_PICK_GROUP_ID = "ltx-replay";

/** Name of the replay start point overlay: the pane outline, the start line and its date label. */
export const REPLAY_START_POINT_OVERLAY = "replayStartPoint";

/** What the start point overlay draws (`overlay.extendData`). */
export type ReplayStartPointExtendData = {
  /** The start date as the time axis shows it. */
  label: string;
  /** Colour of the outline, the line and the label's background. */
  color: string;
  /** Colour of the label's text. */
  textColor: string;
  fontFamily: string;
};

/**
 * The start point of a running replay, as TradingView's replay promo shows it: an outline
 * around the price pane, a vertical line at the start bar and the start date on the time
 * axis. It is locked and takes no events.
 */
registerOverlay<ReplayStartPointExtendData>({
  name: REPLAY_START_POINT_OVERLAY,
  totalStep: 2,
  lock: true,
  zLevel: 10,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ coordinates, bounding, overlay }) => {
    const { color } = overlay.extendData;
    const outline: OverlayFigure = {
      type: "rect",
      ignoreEvent: true,
      attrs: {
        x: 0.5,
        y: 0.5,
        width: Math.max(0, bounding.width - 1),
        height: Math.max(0, bounding.height - 1),
      },
      styles: { style: "stroke", borderColor: color, borderSize: 1 },
    };
    const point = coordinates[0];
    if (point === undefined) {
      return [outline];
    }
    const line: OverlayFigure = {
      type: "line",
      ignoreEvent: true,
      attrs: {
        coordinates: [
          { x: point.x, y: 0 },
          { x: point.x, y: bounding.height },
        ],
      },
      styles: { style: "solid", size: 1, color },
    };
    return [outline, line];
  },
  createXAxisFigures: ({ coordinates, overlay }) => {
    const data = overlay.extendData;
    const point = coordinates[0];
    if (point === undefined || data.label === "") {
      return [];
    }
    const figure: OverlayFigure = {
      type: "text",
      ignoreEvent: true,
      attrs: {
        x: point.x,
        y: 0,
        text: data.label,
        align: "center",
        baseline: "top",
      },
      styles: {
        style: "fill",
        color: data.textColor,
        backgroundColor: data.color,
        size: PRICE_LABEL_TEXT_SIZE,
        family: data.fontFamily,
        weight: "normal",
        paddingLeft: PRICE_LABEL_PADDING,
        paddingRight: PRICE_LABEL_PADDING,
        paddingTop: PRICE_LABEL_PADDING,
        paddingBottom: PRICE_LABEL_PADDING,
        borderRadius: 2,
        borderSize: 0,
      },
    };
    return [figure];
  },
});

/** The start point the chart marks while a replay runs. */
export type ReplayStartMark = {
  /** Time (ms) of the start bar. */
  time: number;
  /** The start date as the time axis shows it. */
  label: string;
};

type Options = {
  chart: Chart | null;
  /** The user is choosing the start bar. */
  picking: boolean;
  /**
   * The user clicked the bar that opens at `time`. Returns whether the replay starts there;
   * otherwise the line comes back for another click.
   */
  onPick: (time: number) => boolean;
  /** The line was removed by something else: a drawing tool armed, or a right-click. */
  onCancel: () => void;
  /** The start point of the running replay; `null` while none runs. */
  mark: ReplayStartMark | null;
};

/**
 * While `picking`, a vertical line on the candle pane follows the pointer; a click picks the
 * bar under it. Starting the line removes the overlay in progress of any other tool (one tool
 * at a time), and a tool started later removes the line, which cancels picking. While a
 * replay runs, the pane outline and the start line with its date label mark the start point.
 */
export function useReplayStartPicker({
  chart,
  picking,
  onPick,
  onCancel,
  mark,
}: Options) {
  const onPickRef = useRef(onPick);
  const onCancelRef = useRef(onCancel);
  useEffect(() => {
    onPickRef.current = onPick;
    onCancelRef.current = onCancel;
  }, [onPick, onCancel]);

  useEffect(() => {
    if (chart === null || !picking) {
      return;
    }
    let running = true;
    let attempt = 0;
    /** Id of the line in progress; `null` once it is finished or removed by us. */
    let current: string | null = null;

    const begin = () => {
      removeInProgressOverlay(chart);
      attempt += 1;
      const { primary } = readChartTheme(chart.getDom());
      const created = chart.createOverlay({
        id: `ltx-replay-start-${attempt}`,
        name: "verticalStraightLine",
        groupId: REPLAY_PICK_GROUP_ID,
        paneId: "candle_pane",
        styles: {
          line: { color: primary },
          point: { color: primary, activeColor: primary },
        },
        onDrawEnd: ({ overlay }) => {
          if (overlay.id !== current) {
            return;
          }
          current = null;
          chart.removeOverlay({ id: overlay.id });
          const time = overlay.points[0]?.timestamp;
          if (time !== undefined && onPickRef.current(time)) {
            return;
          }
          // Ignored (a bar in the future): wait for the click handling to finish, then show
          // the line again.
          void Promise.resolve().then(() => {
            if (running && current === null) {
              begin();
            }
          });
        },
        onRemoved: ({ overlay }) => {
          if (overlay.id !== current) {
            return;
          }
          current = null;
          if (running) {
            onCancelRef.current();
          }
        },
      });
      current = typeof created === "string" ? created : null;
    };

    begin();

    return () => {
      running = false;
      if (current !== null) {
        const id = current;
        current = null;
        chart.removeOverlay({ id });
      }
    };
  }, [chart, picking]);

  const markTime = mark?.time ?? null;
  const markLabel = mark?.label ?? "";
  useEffect(() => {
    if (chart === null || markTime === null) {
      return;
    }
    const theme = readChartTheme(chart.getDom());
    const extendData: ReplayStartPointExtendData = {
      label: markLabel,
      color: theme.primary,
      textColor: theme.foreground,
      fontFamily: theme.fontFamily,
    };
    const created = chart.createOverlay({
      name: REPLAY_START_POINT_OVERLAY,
      groupId: REPLAY_PICK_GROUP_ID,
      paneId: "candle_pane",
      points: [{ timestamp: markTime }],
      extendData,
    });
    const id = typeof created === "string" ? created : null;

    return () => {
      if (id !== null) {
        chart.removeOverlay({ id });
      }
    };
  }, [chart, markTime, markLabel]);
}
