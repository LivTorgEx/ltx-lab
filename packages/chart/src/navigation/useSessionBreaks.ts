import { useEffect } from "react";
import type { Chart, KLineData, Nullable } from "klinecharts";

import { resolveChartColor, themeColor } from "../display/chartColor";
import { readChartTheme } from "../display/chartTheme";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { overrideOverlayData } from "../overlays/overrideOverlayData";
import {
  SESSION_BREAKS_OVERLAY,
  type SessionBreaksData,
} from "../overlays/sessionBreaks";
import { sessionBreakTimes, sessionBreaksAvailable } from "./timeScaleActions";
import { effectiveTimeZone } from "./timeZones";

/** The colour of the session break lines. */
const SESSION_BREAK_COLOR = themeColor("primary", 0.6);

type Options = {
  chart: Nullable<Chart>;
  /** `timeScale.sessionBreaks`. */
  enabled: boolean;
  /** The chart's timeframe in seconds: no breaks on 1D and above. */
  timeframe: number;
  /** `timeScale.timezone` (`""` is the runtime zone): days start at its midnight. */
  timeZone: string;
};

/**
 * Session breaks: a dashed line at each day start in the chart's time zone (24x7 markets have
 * no other session), on intraday intervals while the setting is on. The lines follow new and
 * older bars as they load.
 */
export function useSessionBreaks({
  chart,
  enabled,
  timeframe,
  timeZone,
}: Options): void {
  useEffect(() => {
    if (chart === null || !enabled || !sessionBreaksAvailable(timeframe)) {
      return;
    }
    const zone = effectiveTimeZone(timeZone);
    const color = resolveChartColor(
      SESSION_BREAK_COLOR,
      readChartTheme(chart.getDom())
    );
    let overlayId: string | null = null;
    let drawnList: KLineData[] | null = null;
    let drawnCount = 0;

    const remove = () => {
      if (overlayId !== null) {
        chart.removeOverlay({ id: overlayId });
        overlayId = null;
      }
    };
    const draw = () => {
      const list = chart.getDataList();
      if (list === drawnList && list.length === drawnCount) {
        return;
      }
      drawnList = list;
      drawnCount = list.length;
      const first = list[0];
      if (first === undefined) {
        remove();
        return;
      }
      const extendData: SessionBreaksData = {
        times: sessionBreakTimes(
          list.map((bar) => bar.timestamp),
          timeframe,
          zone
        ),
        color,
      };
      const points = [{ timestamp: first.timestamp, value: 0 }];
      if (overlayId === null) {
        const created = chart.createOverlay({
          name: SESSION_BREAKS_OVERLAY,
          paneId: CANDLE_PANE_ID,
          lock: true,
          points,
          extendData,
        });
        overlayId = typeof created === "string" ? created : null;
      } else {
        // The new list of breaks replaces the old one: a shorter list keeps no old tail.
        overrideOverlayData(chart, { id: overlayId, points, extendData });
      }
    };

    draw();
    chart.subscribeAction("onVisibleRangeChange", draw);
    return () => {
      chart.unsubscribeAction("onVisibleRangeChange", draw);
      remove();
    };
  }, [chart, enabled, timeframe, timeZone]);
}
