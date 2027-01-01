import type { Chart } from "klinecharts";

import type { PriceSpan } from "../display/priceScaleRange";
import { reachForecast } from "../forecast/forecastReach";
import {
  barIndexAtOrBefore,
  firstIndexFrom,
  fitBars,
  fitTimeSpan,
  resetChartView,
  revealTime,
  scrollBars,
  scrollToNewestBar,
  showGoToDate,
  zoomAtCenter,
  ZOOM_IN_SCALE,
  ZOOM_OUT_SCALE,
  type RevealOptions,
  type RevealOutcome,
  type TimeSpanChart,
} from "../navigation/timeScaleActions";
import type { ReplaySession } from "../replay/replayContext";
import type { KLineChartNotice } from "../types/client/notice";
import type { AgentTargetPlace } from "./agentLocate";
import { agentTimeMs, commandDone, commandFailed } from "./chartCommandResult";
import type {
  AgentReplayOp,
  AgentViewOp,
  ChartCommandDone,
  ChartCommandResult,
} from "./chartCommandTypes";

/** What the navigation commands use of the chart now. */
export type AgentViewContext = {
  chart: Chart | null;
  /** Go to can run now (`goToAvailable`: no locked interval, no bar replay). */
  goToAvailable: boolean;
  /** Whether bars exist before the bar at `first` (ms): the chart's next older page. */
  hasOlderBars: (first: number) => Promise<boolean>;
  /** The Canvas right margin (bars) Reset chart view keeps. */
  marginRightBars: number;
  onResetPriceScale?: () => void;
  /**
   * Bring into view: the price axis' Auto fit also shows these prices, until the view next
   * moves (`PriceScaleAutoState.showPrices`); `null` ends it.
   */
  showPrices?: (prices: PriceSpan | null) => void;
  /** Go to's reports (a date before the data, bars that failed to load). */
  onNotice?: (notice: KLineChartNotice) => void;
  /** Stops the Go to that is still loading bars; a new Go to replaces it. */
  reveal: { current: (() => void) | null };
};

/** Go to's report of a date it could not show, as the bottom toolbar reports it. */
function reportFailure(
  outcome: RevealOutcome,
  onNotice: AgentViewContext["onNotice"]
): void {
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
  }
}

/** Loads bars back to `time`, then `onDone`; a Go to still loading stops first. */
function reveal(
  context: Pick<AgentViewContext, "hasOlderBars" | "reveal">,
  chart: RevealOptions["chart"],
  time: number,
  onDone: (outcome: RevealOutcome) => void
): void {
  context.reveal.current?.();
  context.reveal.current = revealTime({
    chart,
    time,
    hasOlderBars: context.hasOlderBars,
    onDone: (outcome) => {
      context.reveal.current = null;
      onDone(outcome);
    },
  });
}

/**
 * A navigation command, as the bottom toolbar's Go to (a date, or a range), the zoom and
 * scroll buttons, Reset chart view and Scroll to the most recent bar do it. Go to loads the
 * older bars it needs first; what it could not show goes to `onNotice`.
 */
export function agentView(
  context: AgentViewContext,
  op: AgentViewOp
): ChartCommandResult<ChartCommandDone> {
  const { chart } = context;
  if (chart === null) {
    return commandFailed("not_available");
  }
  switch (op.kind) {
    case "go_to": {
      const time = agentTimeMs(op.time);
      if (time === null) {
        return commandFailed("invalid_points");
      }
      if (!context.goToAvailable) {
        return commandFailed("not_available");
      }
      reveal(context, chart, time, (outcome) => {
        if (outcome.kind === "revealed") {
          // The chart data takes the forecast page by page: a time in it gets its candles first.
          reachForecast(chart, time);
        }
        showGoToDate(chart, time, outcome);
        reportFailure(outcome, context.onNotice);
      });
      return commandDone();
    }
    case "range": {
      const from = agentTimeMs(op.from);
      const to = agentTimeMs(op.to);
      if (from === null || to === null || to < from) {
        return commandFailed("invalid_points");
      }
      if (!context.goToAvailable) {
        return commandFailed("not_available");
      }
      reveal(context, chart, from, (outcome) => {
        if (outcome.kind === "revealed") {
          reachForecast(chart, to);
          const list = chart.getDataList();
          fitBars(
            chart,
            firstIndexFrom(list, from),
            barIndexAtOrBefore(list, to)
          );
        }
        reportFailure(outcome, context.onNotice);
      });
      return commandDone();
    }
    case "zoom":
      zoomAtCenter(
        chart,
        op.direction === "in" ? ZOOM_IN_SCALE : ZOOM_OUT_SCALE
      );
      return commandDone();
    case "scroll":
      if (!Number.isFinite(op.bars)) {
        return commandFailed("invalid_points");
      }
      scrollBars(chart, op.bars);
      return commandDone();
    case "reset":
      resetChartView(chart, context.marginRightBars, context.onResetPriceScale);
      return commandDone();
    case "newest":
      scrollToNewestBar(chart);
      return commandDone();
  }
}

/** What Bring into view moves of a chart: the time scale of a fit and Go to's older pages. */
export type AgentSpanChart = TimeSpanChart & RevealOptions["chart"];

/** What Bring into view uses of the chart now: the navigation context over the chart it moves. */
export type AgentSpanViewContext<C extends AgentSpanChart> = Pick<
  AgentViewContext,
  "goToAvailable" | "hasOlderBars" | "onNotice" | "reveal" | "showPrices"
> & { chart: C | null };

/**
 * Bring into view: the view moves so a point or a drawing shows (`agentTargetPlace`). A time
 * span to fit moves the view as Go to a range does: the older bars back to its start load first
 * (a Go to still loading stops), then `reach` adds the forecast candles up to its end
 * (`reachForecast`) and the span fits the price pane, also past the last bar (`fitTimeSpan`); a
 * span that starts before the data fits from the first bar. A view that shows the target's
 * times keeps them. Then the price axis shows the target's prices too (`showPrices`), also
 * above or below the bars in view; a fit without prices to show ends the ones shown before.
 * No place (a control, a drawing the chart does not draw now) and a chart where Go to is not
 * available move nothing. Bars that failed to load go to `onNotice`.
 */
export function agentBringIntoView<C extends AgentSpanChart>(
  context: AgentSpanViewContext<C>,
  place: AgentTargetPlace | null,
  reach: (chart: C, time: number) => void
): ChartCommandResult<ChartCommandDone> {
  const { chart } = context;
  if (chart === null || place === null || !context.goToAvailable) {
    return commandFailed("not_available");
  }
  const { span, prices } = place;
  if (span === null) {
    if (prices !== null) {
      context.showPrices?.(prices);
    }
    return commandDone();
  }
  reveal(context, chart, span.from, (outcome) => {
    if (outcome.kind === "failed") {
      reportFailure(outcome, context.onNotice);
      return;
    }
    reach(chart, span.to);
    fitTimeSpan(chart, span.from, span.to);
    context.showPrices?.(prices);
  });
  return commandDone();
}

/**
 * The stop Bring into view moved to is done: the prices it added leave the price axis, whose
 * Auto fits the bars in view alone again (`showPrices(null)`). The time scale stays as it is.
 */
export function agentEndBringIntoView(
  context: Pick<AgentViewContext, "showPrices">
): void {
  context.showPrices?.(null);
}

/** The replay calls the replay commands make (a `ReplaySession`). */
export type AgentReplaySession = Pick<
  ReplaySession,
  | "state"
  | "unavailableReason"
  | "lastSession"
  | "updateIntervals"
  | "sync"
  | "startAtDate"
  | "startAtFirstDay"
  | "startAtRandomBar"
  | "continueLastSession"
  | "stepForward"
  | "play"
  | "pause"
  | "setSpeed"
  | "setUpdateInterval"
  | "jumpToRealtime"
  | "exit"
>;

/**
 * A bar replay command, as the replay button's start menu and the replay panel run it. A start
 * is refused while the chart cannot replay (its chart type); the panel's controls only while
 * the panel shows them (a running replay steps, plays and jumps to real time).
 */
export function agentReplay(
  replay: AgentReplaySession | null,
  op: AgentReplayOp
): ChartCommandResult<ChartCommandDone> {
  if (replay === null) {
    return commandFailed("not_available");
  }
  const status = replay.state.status;
  const start = (run: () => void): ChartCommandResult<ChartCommandDone> => {
    if (replay.unavailableReason !== null) {
      return commandFailed("not_available");
    }
    run();
    return commandDone();
  };
  const when = (
    shown: boolean,
    run: () => void
  ): ChartCommandResult<ChartCommandDone> => {
    if (!shown) {
      return commandFailed("not_available");
    }
    run();
    return commandDone();
  };
  switch (op.kind) {
    case "select_date": {
      const time = agentTimeMs(op.time);
      return time === null
        ? commandFailed("invalid_points")
        : start(() => replay.startAtDate(time));
    }
    case "first_day":
      return start(replay.startAtFirstDay);
    case "random_bar":
      return start(replay.startAtRandomBar);
    case "continue":
      return replay.lastSession === null
        ? commandFailed("not_available")
        : start(replay.continueLastSession);
    case "step":
      return when(status === "active", replay.stepForward);
    case "play":
      return when(status === "active", replay.play);
    case "pause":
      return when(status === "active", replay.pause);
    case "speed":
      return when(status !== "off", () => replay.setSpeed(op.speed));
    case "update_interval":
      return when(
        status !== "off" &&
          (op.seconds === null || replay.updateIntervals.includes(op.seconds)),
        () => replay.setUpdateInterval(op.seconds)
      );
    case "sync": {
      const { sync } = replay;
      return when(sync !== null, () => sync?.setMode(op.mode));
    }
    case "realtime":
      return when(status === "active", replay.jumpToRealtime);
    case "exit":
      return when(status !== "off", replay.exit);
  }
}
