import { memo, useEffect, useEffectEvent, useMemo, useRef } from "react";
import { CalendarArrowUp } from "lucide-react";
import type { Chart, KLineData, Nullable } from "klinecharts";
import { useQueryClient } from "@tanstack/react-query";
import {
  Button,
  Icon,
  Toolbar,
  ToolbarSeparator,
  Tooltip,
} from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import { fetchKLines, getParams } from "../data/klineQuery";
import { realBarCount } from "../forecast/forecastData";
import { reachForecast } from "../forecast/forecastReach";
import { useLabelsFit } from "../hooks/ui/useLabelsFit";
import { useReplaySession, type ReplaySession } from "../replay/replayContext";
import type { KLineChartNotice } from "../types/client/notice";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { DateRangeButtons } from "./DateRangeButtons";
import { GoToDialog } from "./GoToDialog";
import type { GoToTarget } from "./GoToDateForm";
import { TimeZoneMenu } from "./TimeZoneMenu";
import {
  dateRangeStart,
  dateRangeStates,
  type DateRangeState,
} from "./dateRanges";
import {
  barIndexAtOrBefore,
  firstIndexFrom,
  fitBars,
  isIntradayTimeframe,
  periodMatches,
  revealTime,
  showGoToDate,
  type RevealOutcome,
} from "./timeScaleActions";
import { effectiveTimeZone } from "./timeZones";
import { useNavigationHotkeys } from "./useNavigationHotkeys";

type Props = {
  /** The settings the chart reads and the time zone and interval are stored in. */
  chartSettingName: string;
  /** The chart's timeframe in seconds. */
  timeframe: number;
  supportedTimeframes: readonly number[];
  /** The timeframe is locked (a backtest replay runs): the date ranges are off. */
  timeframeLocked: boolean;
  /** The symbol key the bars are loaded with; Go to asks it for older pages. */
  dataSymbolKey: string | undefined;
  /** The end of the chart's data (a backtest), as the bars loader has it. */
  timeEndLoader?: number;
  /** A narrow chart: the date ranges are one menu (also while their buttons do not fit). */
  compact: boolean;
  /** Keyboard shortcuts of this chart are on (the active chart). */
  hotkeysEnabled: boolean;
  /** The Simulation's interval rule while a forecast is shown. */
  isTimeframeAllowed?: (seconds: number) => boolean;
  /** Resets the price scale with Reset chart view (Alt+R). */
  onResetPriceScale?: () => void;
  /** Go to reports a date before the data here. */
  onNotice?: (notice: KLineChartNotice) => void;
  /**
   * The Go to dialog's open state: the chart's, because Quick search opens it too. The
   * button and Alt+G open it only while `goToAvailable` holds.
   */
  goTo: { open: boolean; onOpenChange: (open: boolean) => void };
};

/**
 * Whether Go to can run now: the chart exists, its interval is not locked by a backtest
 * replay and no bar replay is on.
 */
export function goToAvailable(
  chart: Nullable<Chart>,
  timeframeLocked: boolean,
  replay: ReplaySession | null
): boolean {
  return (
    chart !== null &&
    !timeframeLocked &&
    (replay === null || replay.state.status === "off")
  );
}

/** The first and last bar time in view; now for a side without a bar. */
function visibleTimes(chart: Chart): { from: number; to: number } {
  const list = chart.getDataList();
  const range = chart.getVisibleRange();
  const now = Date.now();
  return {
    from: list[range.from]?.timestamp ?? now,
    to: list[Math.max(range.from, range.to - 1)]?.timestamp ?? now,
  };
}

/** A date range waiting for the bars of its interval. */
type PendingRange = { state: DateRangeState; staleList: KLineData[] };

/**
 * The bottom toolbar, as TradingView: the date ranges (1D to All), Go to (Alt+G) and, at the
 * right, the clock with the time zone menu. It also owns the chart's navigation keys. On a
 * narrow chart, and whenever the range buttons, Go to and the clock do not fit in one row (a
 * tile of several charts), the date ranges are one menu; a bar still too narrow for that
 * scrolls sideways with an arrow at each end, so the clock is never cut. Memoized: a chart
 * render with the same props leaves it out.
 */
export const BottomToolbar = memo(function BottomToolbar({
  chartSettingName,
  timeframe,
  supportedTimeframes,
  timeframeLocked,
  dataSymbolKey,
  timeEndLoader,
  compact,
  hotkeysEnabled,
  isTimeframeAllowed,
  onResetPriceScale,
  onNotice,
  goTo,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const replay = useReplaySession();
  const adapter = useKLineChartDataAdapter();
  const queryClient = useQueryClient();
  const stopReveal = useRef<(() => void) | null>(null);
  const pendingRange = useRef<PendingRange | null>(null);
  const { labelsFit, onToolbarMetrics } = useLabelsFit();

  const timeZone = effectiveTimeZone(settings.timeScale.timezone);
  const marginRightBars = settings.canvas.marginRightBars;
  const canGoTo = goToAvailable(chart, timeframeLocked, replay);
  const states = useMemo(
    () =>
      dateRangeStates({
        supported: supportedTimeframes,
        locked: timeframeLocked,
        ...(isTimeframeAllowed === undefined ? {} : { isTimeframeAllowed }),
      }),
    [supportedTimeframes, timeframeLocked, isTimeframeAllowed]
  );

  const cancelReveal = () => {
    stopReveal.current?.();
    stopReveal.current = null;
  };

  /** Whether bars exist before `first`: the chart's own next older page, through the cache. */
  const hasOlderBars = (first: number): Promise<boolean> => {
    const params = getParams(
      timeframe,
      { type: "forward", timestamp: first },
      timeEndLoader,
      Date.now()
    );
    if (
      params === undefined ||
      dataSymbolKey === undefined ||
      (timeEndLoader !== undefined && first > timeEndLoader)
    ) {
      return Promise.resolve(false);
    }
    return fetchKLines(
      queryClient,
      adapter.loadBars,
      dataSymbolKey,
      params
    ).then((bars) => bars.length > 0);
  };

  const reveal = (
    time: number | null,
    onDone: (outcome: RevealOutcome) => void
  ) => {
    cancelReveal();
    if (chart === null) {
      return;
    }
    stopReveal.current = revealTime({
      chart,
      time,
      hasOlderBars,
      onDone: (outcome) => {
        stopReveal.current = null;
        onDone(outcome);
      },
    });
  };

  const reportFailure = (outcome: RevealOutcome) => {
    switch (outcome.kind) {
      case "revealed":
        return;
      case "before_data":
        onNotice?.({
          kind: "failed",
          message: "No data at this date",
          error: null,
        });
        return;
      case "failed":
        onNotice?.({
          kind: "failed",
          message: "Could not load the bars",
          error: outcome.error,
        });
        return;
      default: {
        const unexpected: never = outcome;
        throw new Error(`Unexpected outcome: ${String(unexpected)}`);
      }
    }
  };

  const goToTarget = (target: GoToTarget) => {
    if (chart === null) {
      return;
    }
    switch (target.kind) {
      case "date":
        reveal(target.time, (outcome) => {
          if (outcome.kind === "revealed") {
            // The chart data takes the forecast page by page: a time in it gets its
            // candles first, here and for a range.
            reachForecast(chart, target.time);
          }
          showGoToDate(chart, target.time, outcome);
          reportFailure(outcome);
        });
        return;
      case "range":
        reveal(target.from, (outcome) => {
          if (outcome.kind === "revealed") {
            reachForecast(chart, target.to);
            const list = chart.getDataList();
            fitBars(
              chart,
              firstIndexFrom(list, target.from),
              barIndexAtOrBefore(list, target.to)
            );
          }
          reportFailure(outcome);
        });
        return;
      default: {
        const unexpected: never = target;
        throw new Error(`Unexpected Go to target: ${String(unexpected)}`);
      }
    }
  };

  /** Shows a date range on bars of its interval: from its start to the last real bar. */
  const showRange = (state: DateRangeState) => {
    if (chart === null) {
      return;
    }
    const start = dateRangeStart(state.range.span, Date.now(), timeZone);
    reveal(start, (outcome) => {
      if (outcome.kind === "failed") {
        reportFailure(outcome);
        return;
      }
      const list = chart.getDataList();
      fitBars(
        chart,
        start === null ? 0 : firstIndexFrom(list, start),
        realBarCount(list) - 1
      );
    });
  };
  const onRangeReady = useEffectEvent((state: DateRangeState) =>
    showRange(state)
  );

  const selectRange = (state: DateRangeState) => {
    const interval = state.interval;
    if (chart === null || state.disabled || interval === null) {
      return;
    }
    cancelReveal();
    if (interval === timeframe) {
      pendingRange.current = null;
      showRange(state);
      return;
    }
    pendingRange.current = { state, staleList: chart.getDataList() };
    partialUpdateChartSettings(chartSettingName, { timeframe: interval });
    notifyChartSettingsUpdated(chartSettingName);
  };

  // A range that changed the interval waits for the first bars of the new interval.
  useEffect(() => {
    const pending = pendingRange.current;
    if (chart === null || pending === null) {
      return;
    }
    if (pending.state.interval !== timeframe) {
      // Another interval was chosen meanwhile: the range is dropped.
      pendingRange.current = null;
      return;
    }
    const ready = () =>
      periodMatches(chart.getPeriod(), timeframe) &&
      chart.getDataList() !== pending.staleList &&
      chart.getDataList().length > 0;
    const start = () => {
      chart.unsubscribeAction("onVisibleRangeChange", listener);
      pendingRange.current = null;
      onRangeReady(pending.state);
    };
    const listener = () => {
      if (ready()) {
        start();
      }
    };
    chart.subscribeAction("onVisibleRangeChange", listener);
    if (ready()) {
      start();
    }
    return () => chart.unsubscribeAction("onVisibleRangeChange", listener);
  }, [chart, timeframe]);

  // Loading older bars stops with a new symbol or interval and with the chart.
  useEffect(() => {
    const reveals = stopReveal;
    return () => {
      reveals.current?.();
      reveals.current = null;
    };
  }, [chart, dataSymbolKey, timeframe]);

  const openGoTo = () => {
    if (canGoTo) {
      goTo.onOpenChange(true);
    }
  };

  useNavigationHotkeys({
    chart,
    enabled: hotkeysEnabled,
    marginRightBars,
    onGoTo: openGoTo,
    ...(onResetPriceScale === undefined ? {} : { onResetPriceScale }),
  });

  return (
    <Toolbar
      ariaLabel="Date range and time zone"
      edge="start"
      density="compact"
      scroll
      onScrollMetrics={onToolbarMetrics}
    >
      <DateRangeButtons
        states={states}
        onSelect={selectRange}
        compact={compact || !labelsFit}
      />
      <ToolbarSeparator />
      <Tooltip content="Go to">
        <span className="inline-flex">
          <Button
            type="button"
            variant="icon-ghost"
            size="xs"
            aria-label="Go to"
            disabled={!canGoTo}
            onClick={openGoTo}
          >
            <Icon icon={CalendarArrowUp} size="sm" tone="current" />
          </Button>
        </span>
      </Tooltip>
      <div className="flex-1" />
      <TimeZoneMenu
        chartSettingName={chartSettingName}
        timeScale={settings.timeScale}
      />
      {goTo.open && chart !== null ? (
        <GoToDialog
          open
          onOpenChange={goTo.onOpenChange}
          timeZone={timeZone}
          withTime={isIntradayTimeframe(timeframe)}
          readVisible={() => visibleTimes(chart)}
          onGoTo={goToTarget}
        />
      ) : null}
    </Toolbar>
  );
});
