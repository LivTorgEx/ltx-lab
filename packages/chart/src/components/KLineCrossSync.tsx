import { useEffect } from "react";
import { Chart, KLineData, LineType, Nullable } from "klinecharts";

/**
 * The crosshair of one chart of a layout, which the other charts draw (`KLineChart`
 * `onTimestampSelect` and `syncedTimestamp`).
 */
export type SyncedCursor = {
  /** The time (ms) of the bar under the crosshair. */
  timestamp: number;
  /** The price under the crosshair; `null` on another pane (only the time line is drawn). */
  price: number | null;
  /** The `chartSettingName` of the chart the crosshair is on. */
  source: string;
};

/** Overlay id of the line "Lock vertical cursor line by time" draws. */
export const LOCKED_CURSOR_LINE_ID = "locked-cursor-vertical-line";

/** The bar of `dataList` (sorted by time, not empty) nearest to `time`. */
function nearestBar(dataList: readonly KLineData[], time: number): KLineData {
  let lo = 0;
  let hi = dataList.length - 1;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (dataList[mid].timestamp < time) {
      lo = mid + 1;
    } else {
      hi = mid;
    }
  }
  let nearest = dataList[lo];
  if (lo > 0) {
    const prev = dataList[lo - 1];
    if (Math.abs(prev.timestamp - time) < Math.abs(nearest.timestamp - time)) {
      nearest = prev;
    }
  }
  return nearest;
}

type Props = {
  chart: Nullable<Chart>;
  /** The synced crosshair's time (ms); missing draws neither synced line. */
  selectedTime?: number;
  /** The synced crosshair's price; missing draws only the vertical line. */
  selectedPrice?: number;
  /**
   * Lock vertical cursor line by time (chart menu): the time (ms) the vertical line stays at,
   * on the bar nearest to it; `null` or missing draws no line.
   */
  fixedTime?: number | null;
  themeMode?: "light" | "dark";
};

export function KLineCrossSync({
  chart,
  selectedTime,
  selectedPrice,
  fixedTime = null,
  themeMode = "dark",
}: Props) {
  const lineColor = themeMode === "dark" ? "#929AA5" : "#76808F";
  // Render synced cross overlays
  useEffect(() => {
    const currentChart = chart;
    const verticalOverlayId = "synced-crosshair-vertical-line";
    const horizontalOverlayId = "synced-crosshair-horizontal-line";

    if (!currentChart) {
      return;
    }

    if (!selectedTime) {
      currentChart.removeOverlay({ id: verticalOverlayId });
      currentChart.removeOverlay({ id: horizontalOverlayId });
      return;
    }
    if (selectedPrice === undefined) {
      currentChart.removeOverlay({ id: horizontalOverlayId });
    }

    let retryTimer: number | undefined;

    const syncOverlay = () => {
      const activeChart = currentChart;
      if (!activeChart || !selectedTime) {
        return true;
      }

      const dataList = activeChart.getDataList();
      if (!Array.isArray(dataList) || dataList.length === 0) {
        return false;
      }

      const nearest = nearestBar(dataList, selectedTime);

      const verticalPoints = [
        {
          timestamp: nearest.timestamp,
          value: nearest.close,
        },
      ];
      const verticalExists =
        activeChart.getOverlays({ id: verticalOverlayId }).length > 0;

      if (verticalExists) {
        activeChart.overrideOverlay({
          id: verticalOverlayId,
          points: verticalPoints,
        });
      } else {
        activeChart.createOverlay({
          id: verticalOverlayId,
          name: "verticalStraightLine",
          points: verticalPoints,
          lock: true,
          styles: {
            line: {
              style: "dashed",
              dashedValue: [4, 2],
              color: lineColor,
              size: 1,
            },
          },
        });
      }

      if (selectedPrice === undefined) {
        return true;
      }
      const horizontalPoints = [
        {
          timestamp: nearest.timestamp,
          value: selectedPrice,
        },
      ];
      const horizontalExists =
        activeChart.getOverlays({ id: horizontalOverlayId }).length > 0;

      if (horizontalExists) {
        activeChart.overrideOverlay({
          id: horizontalOverlayId,
          points: horizontalPoints,
        });
      } else {
        activeChart.createOverlay({
          id: horizontalOverlayId,
          name: "horizontalStraightLine",
          points: horizontalPoints,
          lock: true,
          styles: {
            line: {
              style: "dashed",
              dashedValue: [4, 2],
              color: lineColor,
              size: 1,
            },
          },
        });
      }

      return true;
    };

    const ensureOverlay = () => {
      const applied = syncOverlay();
      if (!applied) {
        retryTimer = window.setTimeout(ensureOverlay, 120);
      }
    };

    ensureOverlay();

    return () => {
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [chart, lineColor, selectedPrice, selectedTime]);

  // The locked vertical line: it stays at its bar while the cursor moves on.
  useEffect(() => {
    if (!chart) {
      return;
    }
    if (fixedTime === null) {
      chart.removeOverlay({ id: LOCKED_CURSOR_LINE_ID });
      return;
    }

    let retryTimer: number | undefined;

    const placeLine = () => {
      const dataList = chart.getDataList();
      if (!Array.isArray(dataList) || dataList.length === 0) {
        return false;
      }
      const nearest = nearestBar(dataList, fixedTime);
      const points = [{ timestamp: nearest.timestamp, value: nearest.close }];
      const style: LineType = "dashed";
      const styles = {
        line: {
          style,
          dashedValue: [4, 2],
          color: lineColor,
          size: 1,
        },
      };
      if (chart.getOverlays({ id: LOCKED_CURSOR_LINE_ID }).length > 0) {
        chart.overrideOverlay({ id: LOCKED_CURSOR_LINE_ID, points, styles });
      } else {
        chart.createOverlay({
          id: LOCKED_CURSOR_LINE_ID,
          name: "verticalStraightLine",
          points,
          lock: true,
          styles,
          // A right-click on the line opens the chart menu; it does not remove the line.
          onRightClick: (event) => event.preventDefault?.(),
        });
      }
      return true;
    };

    const ensureLine = () => {
      if (!placeLine()) {
        retryTimer = window.setTimeout(ensureLine, 120);
      }
    };

    ensureLine();

    return () => {
      if (retryTimer !== undefined) {
        window.clearTimeout(retryTimer);
      }
    };
  }, [chart, fixedTime, lineColor]);

  return null;
}
