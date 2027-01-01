import { useEffect, useMemo, useRef } from "react";
import type { ActionCallback } from "klinecharts";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import type { DrawingArm } from "../drawings/drawingController";
import { useDrawingSession } from "../drawings/drawingSessionContext";
import type { ChartType } from "../types/client/chart";
import type { KLineChartNotice } from "../types/client/notice";
import { forecastTransientRegistration } from "./forecastAnchors";
import {
  forecastAnchorDisplayPoints,
  forecastTimeBased,
} from "./forecastDisplayBars";
import {
  applyForecastContinueRoom,
  applyForecastRightRoom,
  applyForecastScrollReach,
  FORECAST_CONTINUE_ID,
  FORECAST_PATH_COLOR,
  FORECAST_PATH_ID,
  forecastContinueCallbacks,
  forecastContinueOverlay,
  forecastPathActions,
  forecastPathOverlay,
  forecastPathOverlayState,
  forecastToolCallbacks,
  NO_FORECAST_SWINGS,
  releaseForecastRightRoom,
  writeForecastPathPoints,
  type ForecastPathFeed,
  type ForecastPathState,
  type ForecastRightRoom,
  type ForecastSwingFeed,
} from "./forecastPathOverlay";
import { reachForecast } from "./forecastReach";
import {
  FORECAST_START_ID,
  forecastStartOverlay,
} from "./forecastStartOverlay";
import { forecastSwingSegments } from "./forecastSwings";
import type {
  ChartForecastProps,
  ForecastAnchor,
  ForecastOrigin,
} from "./types";

const NO_ANCHORS: readonly ForecastAnchor[] = [];

/** The path's state, and what the hook keeps of the path overlay and its registration. */
type ForecastToolState = ForecastPathState & {
  /** The origin of the path overlay's feed. */
  origin: ForecastOrigin | null;
  /** The swings of the path overlay's feed. */
  swings: ForecastSwingFeed;
  /** The anchor a continuation in progress started from; `null` without one. */
  continuedFrom: ForecastAnchor | null;
  /** Unregisters the path's latest transient registration. */
  unregister: (() => void) | null;
  /** The room right of the last bar while the tool is armed or a path is shown. */
  room: ForecastRightRoom;
};

function pathFeed(
  origin: ForecastOrigin,
  swings: ForecastSwingFeed = NO_FORECAST_SWINGS
): ForecastPathFeed {
  return { origin, color: FORECAST_PATH_COLOR, swings };
}

/**
 * Whether the forecast tool is armed, as the host reads it (`ChartForecastProps.onArmedChange`):
 * the drawing session arms `{kind: "forecast"}` while a forecast is passed on a time-based chart
 * type. An arm the tool cannot use is disarmed at once (`useForecastTool`), so it never counts.
 */
export function forecastToolArmed(
  forecast: ChartForecastProps | null,
  chartType: ChartType,
  armed: DrawingArm | null
): boolean {
  return (
    forecast !== null &&
    forecastTimeBased(chartType) &&
    armed?.kind === "forecast"
  );
}

/**
 * The Simulation's forecast tool on the chart of the surrounding providers:
 * - Arming: the Forecasting fly-out's Forecast row (or the forecast bar's Forecast button, or
 *   the path's Continue drawing) arms `{kind: "forecast"}` in the drawing session; this hook
 *   then starts the path overlay and makes room right of the last bar. With a drawn path it
 *   starts a continuation instead: the forecast candles up to the path's last anchor enter the
 *   data (`reachForecast`), a second overlay starts from that anchor, whose clicks are added
 *   after it, and the chart scrolls to make room after that anchor when it has little
 *   (`applyForecastContinueRoom`); the path stays as it is until the continuation finishes.
 *   Clicks add anchors (any number of them, at any time after T0), a double-click finishes,
 *   Esc and right-click cancel (a continuation's points only). A point that is not placed (at
 *   or before T0, or a continuation's point at or before the path's last point) is reported
 *   through `onNotice`. The tool disarms when the path is finished (Keep drawing never arms it
 *   again), and while it cannot be used (no `forecast`, a price-based chart type, the continued
 *   path changed or was cleared). The host hears each change of that through `onArmedChange`
 *   (`forecastToolArmed`): `true` once armed, `false` once finished, cancelled or unusable.
 * - The drawn path: the overlay at the spec's anchors, re-placed when bars arrive. With
 *   Swings above 0 it draws the waves the synthetic bars follow between the points
 *   (`forecastSwingSegments`), with its straight line as a dashed guide. A dragged
 *   anchor, a point dragged out of the line, Add point and Remove point emit a new spec. The
 *   path is a transient drawing of the session: Volatility, Swings and Swing size in its
 *   floating toolbar and Settings, Continue drawing in its floating toolbar and menu, Add point
 *   and Remove point in its menu, which a right-click or a touch long press on a point or the
 *   line opens; Remove, Delete, Backspace and wheel click call `onClear`.
 * - The start mark (`forecastStartOverlay`): the dashed boundary at T0 with its label while a
 *   path is drawn. The forecast candles are the chart's own data (`KLineDataLoader`).
 * - The room right of the last bar stays while the tool is armed or a path is shown; then the
 *   chart gets its Canvas right margin back, with the view kept after a shown path. Meanwhile
 *   the chart scrolls up to a full pane past the data's newest bar, the path's last point once
 *   its candles are in (`applyForecastScrollReach`); then klinecharts' default limit is back.
 * Nothing is saved; the chart's drawings and indicators are not touched.
 */
export function useForecastTool(
  forecast: ChartForecastProps | null,
  onNotice: ((notice: KLineChartNotice) => void) | undefined
): void {
  const chart = useChart();
  const session = useDrawingSession();
  const { timeframe, chartType, canvas } = useChartSettings();
  const marginRightBars = canvas.marginRightBars;
  const symbolKey = useSymbolKey();

  const available = forecast !== null && forecastTimeBased(chartType);
  const origin = forecast?.origin ?? null;
  const spec = forecast?.spec ?? null;
  const anchors = spec?.anchors ?? NO_ANCHORS;
  const pathExists = anchors.length > 0;
  const pathShown = available && pathExists;
  const periodMs = timeframe * 1000;
  const armed = session?.armed ?? null;
  const transients = session?.transients ?? null;

  const toolRef = useRef<ForecastToolState>({
    forecast,
    session,
    periodMs,
    onNotice,
    written: [],
    pressing: false,
    linePress: null,
    menuTarget: null,
    origin: null,
    swings: NO_FORECAST_SWINGS,
    continuedFrom: null,
    unregister: null,
    room: { applied: false, marginRightBars },
  });

  // The swing lines of the drawn path: the waves its synthetic bars follow.
  const swingCount = spec?.swings ?? 0;
  const swingSize = spec?.swingSize ?? null;
  const swings = useMemo<ForecastSwingFeed>(() => {
    const segments =
      origin === null || swingSize === null
        ? []
        : forecastSwingSegments(origin, anchors, swingCount, swingSize);
    return segments.length === 0 ? NO_FORECAST_SWINGS : () => segments;
  }, [origin, anchors, swingCount, swingSize]);

  // First, so the effects below and the overlay events read this render's values.
  useEffect(() => {
    const tool = toolRef.current;
    tool.forecast = forecast;
    tool.session = session;
    tool.periodMs = periodMs;
    tool.onNotice = onNotice;
    tool.room.marginRightBars = marginRightBars;
  });

  // Unmount (or another chart): the path overlay and a continuation go, an armed forecast tool
  // disarms and the chart gets its Canvas right margin back.
  useEffect(() => {
    if (chart === null) {
      return;
    }
    const tool = toolRef.current;
    return () => {
      if (tool.session?.armed?.kind === "forecast") {
        tool.session.disarm();
      }
      chart.removeOverlay({ id: FORECAST_CONTINUE_ID });
      chart.removeOverlay({ id: FORECAST_PATH_ID });
      releaseForecastRightRoom(chart, tool.room);
      tool.written = [];
      tool.pressing = false;
      tool.linePress = null;
      tool.menuTarget = null;
      tool.origin = null;
      tool.swings = NO_FORECAST_SWINGS;
      tool.continuedFrom = null;
    };
  }, [chart]);

  // Arming: start the path overlay once the session arms the forecast tool, or a continuation
  // from the last anchor of a drawn path.
  useEffect(() => {
    const tool = toolRef.current;
    const owner = tool.session;
    if (chart === null || owner === null || armed?.kind !== "forecast") {
      return;
    }
    if (!available || origin === null) {
      owner.disarm();
      return;
    }
    const last = anchors[anchors.length - 1];
    const from = tool.continuedFrom;
    if (forecastPathOverlayState(chart, FORECAST_CONTINUE_ID) !== "none") {
      // The path it continues changed or was cleared: the continuation is cancelled.
      if (
        last === undefined ||
        from === null ||
        from.time !== last.time ||
        from.price !== last.price
      ) {
        owner.disarm();
      }
      return;
    }
    if (last !== undefined) {
      tool.continuedFrom = last;
      // The chart data takes the forecast page by page: its candles up to the last point come
      // first, so the room after it is the forecast end's.
      reachForecast(chart, last.time);
      chart.createOverlay(
        forecastContinueOverlay(
          pathFeed(last),
          forecastContinueCallbacks(tool, chart)
        )
      );
      applyForecastContinueRoom(chart, last);
      return;
    }
    if (forecastPathOverlayState(chart) !== "none") {
      return;
    }
    tool.written = [];
    tool.origin = origin;
    tool.swings = NO_FORECAST_SWINGS;
    chart.createOverlay(
      forecastPathOverlay(pathFeed(origin), forecastToolCallbacks(tool, chart))
    );
    applyForecastRightRoom(chart, tool.room);
  }, [chart, armed, available, anchors, origin]);

  // The armed state for the host: `true` once armed, `false` (to the same callback) once the
  // path is finished, the drawing cancelled, the tool unusable or the chart unmounted. The
  // session's `armed` is a `useSyncExternalStore` read (sync lane), whose commit React ends by
  // running these effects, so the host hears an arm or disarm in the task that made it.
  const toolArmed = forecastToolArmed(forecast, chartType, armed);
  const onArmedChange = forecast?.onArmedChange;
  useEffect(() => {
    if (!toolArmed || onArmedChange === undefined) {
      return;
    }
    onArmedChange(true);
    return () => {
      onArmedChange(false);
    };
  }, [toolArmed, onArmedChange]);

  // The drawn path: the overlay at the spec's anchors, gone without a path.
  useEffect(() => {
    if (chart === null) {
      return;
    }
    const tool = toolRef.current;
    const state = forecastPathOverlayState(chart);
    if (!pathShown || origin === null) {
      if (state === "drawn") {
        chart.removeOverlay({ id: FORECAST_PATH_ID });
        tool.written = [];
      }
      return;
    }
    const points = forecastAnchorDisplayPoints(anchors, chart.getDataList());
    switch (state) {
      case "none":
        tool.written = points;
        tool.origin = origin;
        tool.swings = swings;
        chart.createOverlay(
          forecastPathOverlay(
            pathFeed(origin, swings),
            forecastToolCallbacks(tool, chart),
            points
          )
        );
        return;
      case "drawn":
        if (tool.origin !== origin || tool.swings !== swings) {
          tool.origin = origin;
          tool.swings = swings;
          chart.overrideOverlay({
            id: FORECAST_PATH_ID,
            extendData: pathFeed(origin, swings),
          });
        }
        if (!tool.pressing) {
          writeForecastPathPoints(tool, chart, points);
        }
        return;
      case "drawing":
        return;
    }
  }, [chart, pathShown, anchors, origin, swings]);

  // New bars move the slots of the anchors inside the data: the overlay follows them.
  useEffect(() => {
    if (chart === null || !pathShown) {
      return;
    }
    const tool = toolRef.current;
    let queued = false;
    const follow: ActionCallback = () => {
      if (queued) {
        return;
      }
      queued = true;
      // After klinecharts finished the update that reported the range.
      queueMicrotask(() => {
        queued = false;
        const props = tool.forecast;
        if (
          props === null ||
          tool.pressing ||
          forecastPathOverlayState(chart) !== "drawn"
        ) {
          return;
        }
        writeForecastPathPoints(
          tool,
          chart,
          forecastAnchorDisplayPoints(props.spec.anchors, chart.getDataList())
        );
      });
    };
    chart.subscribeAction("onVisibleRangeChange", follow);
    return () => {
      chart.unsubscribeAction("onVisibleRangeChange", follow);
    };
  }, [chart, pathShown]);

  // A period or symbol change: the room for the forecast again.
  useEffect(() => {
    if (chart !== null && pathShown) {
      applyForecastRightRoom(chart, toolRef.current.room);
    }
  }, [chart, pathShown, timeframe, symbolKey]);

  // Neither armed nor shown (cleared, cancelled, hidden by the chart type or interval): the
  // Canvas right margin again. After a shown path (Clear, Exit) the view stays where it is;
  // a tool cancelled without a path returns the view as it came.
  const roomWanted = pathShown || armed?.kind === "forecast";
  const pathShownRef = useRef(pathShown);
  useEffect(() => {
    if (chart !== null && !roomWanted) {
      releaseForecastRightRoom(
        chart,
        toolRef.current.room,
        pathShownRef.current
      );
    }
  }, [chart, roomWanted]);
  // After the release above, so it reads the previous commit's value.
  useEffect(() => {
    pathShownRef.current = pathShown;
  });

  // While the room is wanted, the chart scrolls a full pane past the path's last point (or the
  // newest bar). React runs this cleanup before the release above in the same commit, so the
  // release keeps the view within klinecharts' default limit.
  useEffect(() => {
    if (chart === null || !roomWanted) {
      return;
    }
    return applyForecastScrollReach(chart);
  }, [chart, roomWanted]);

  // The path as a transient drawing, replaced (same id) on every spec change so a selected
  // path stays selected while its fields change.
  useEffect(() => {
    if (chart === null || transients === null || !pathShown || spec === null) {
      return;
    }
    const tool = toolRef.current;
    tool.unregister = transients.register(
      forecastTransientRegistration(
        FORECAST_PATH_ID,
        spec,
        forecastPathActions(tool, chart)
      )
    );
  }, [chart, transients, pathShown, spec]);

  useEffect(() => {
    if (transients === null || !pathShown) {
      return;
    }
    const tool = toolRef.current;
    return () => {
      tool.unregister?.();
      tool.unregister = null;
    };
  }, [transients, pathShown]);

  // The start mark, while a path is drawn.
  useEffect(() => {
    if (chart === null || !pathShown || origin === null) {
      return;
    }
    chart.createOverlay(forecastStartOverlay({ origin, timeframe }));
    return () => {
      chart.removeOverlay({ id: FORECAST_START_ID });
    };
  }, [chart, pathShown, origin, timeframe]);
}
