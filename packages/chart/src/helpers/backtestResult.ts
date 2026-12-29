/**
 * A browser backtest result (`@ltx-lab/backtest`) as the chart's backtest
 * run, `BacktestRunWithPositionsSchema`, so `KLineChartBacktest` draws it
 * like a server run, with bar replay from the result's bars. This is the only
 * chart file that knows the browser result. It uses the backtest replay
 * projection at runtime (`@ltx-lab/backtest`, a required peer of the chart).
 */
import {
  projectBacktestResultAt,
  qualityTimeframe,
  type BacktestCandles,
  type BacktestIndicator,
  type BacktestResult,
} from "@ltx-lab/backtest";

import type { PnlSeries } from "../indicators/pnlSeries";
import type {
  BacktestReplaySource,
  BacktestRunWithPositionsSchema,
} from "../types/backtest/backtestRun";
import type { BacktestRunIndicatorSchema } from "../types/backtest/backtestRunIndicator";
import type {
  KLineChartBar,
  KLineChartDataAdapter,
} from "../types/client/dataAdapter";

/** klinecharts id of the candle (main) pane. */
const CANDLE_PANE_ID = "candle_pane";

/** A chart indicator template and its calculation parameters. */
type ChartIndicatorTemplate = {
  readonly name: string;
  readonly calcParams: number[];
};

/**
 * The chart template that draws each program indicator, with the program's
 * parameters (`params` hold every catalog parameter, defaults included).
 */
const CHART_INDICATORS: {
  readonly [K in BacktestIndicator["name"]]: (
    params: readonly number[]
  ) => ChartIndicatorTemplate;
} = {
  ema: (params) => ({ name: "EMA", calcParams: [...params] }),
  rsi: (params) => ({ name: "LTE_RSI", calcParams: [...params] }),
  natr: (params) => ({ name: "NATR", calcParams: [...params] }),
  // The program's bands are 2 standard deviations wide.
  bollingerbands: (params) => ({ name: "BOLL", calcParams: [...params, 2] }),
  mfi: (params) => ({ name: "MFI", calcParams: [...params] }),
  cci: (params) => ({ name: "CCI", calcParams: [...params] }),
  stoch: (params) => ({ name: "Stochastic", calcParams: [...params] }),
  emacross: (params) => ({ name: "EMACross", calcParams: [...params] }),
  // The program's fixed band multipliers (inner, small, outer, big).
  mrc: (params) => ({
    name: "MRC",
    calcParams: [...params, 1, 1.77, 2.415, 3.04],
  }),
  volume: (params) => ({ name: "VOL", calcParams: [...params] }),
  // `(period, step, max)`: the template takes (start, increment, max) and the
  // program's step is both; the period only sets the program's warm-up.
  sar: (params) => ({
    name: "pSAR",
    calcParams: [...params.slice(1, 2), ...params.slice(1, 3)],
  }),
  chandelierexit: (params) => ({ name: "CE", calcParams: [...params] }),
};

/** A program indicator as a chart indicator of the run's timeframe. */
export function backtestRunIndicator(
  indicator: BacktestIndicator
): BacktestRunIndicatorSchema {
  const template = CHART_INDICATORS[indicator.name](indicator.params);
  const main = indicator.pane === "main";
  return {
    id: `backtest_indicator_${indicator.name}(${indicator.params.join(",")})@${indicator.timeframe}`,
    indicator: { name: template.name, calcParams: template.calcParams },
    isStack: main,
    ...(main ? { paneOptions: { id: CANDLE_PANE_ID } } : {}),
    timeframe: indicator.timeframe,
  };
}

/** Bars `[from, to)` of the result's columns as chart bars. */
function candleBars(
  candles: BacktestCandles,
  from: number,
  to: number
): KLineChartBar[] {
  const bars: KLineChartBar[] = [];
  for (let index = from; index < to; index += 1) {
    const volume = candles.volume[index] ?? 0;
    const qtyBuy = candles.qty_buy[index] ?? Number.NaN;
    const qtySell = candles.qty_sell[index] ?? Number.NaN;
    const split = !Number.isNaN(qtyBuy) && !Number.isNaN(qtySell);
    bars.push({
      time: candles.timestamp[index] ?? 0,
      open: candles.open[index] ?? 0,
      close: candles.close[index] ?? 0,
      high: candles.high[index] ?? 0,
      low: candles.low[index] ?? 0,
      qty_buy: split ? qtyBuy : volume / 2,
      qty_sell: split ? qtySell : volume / 2,
    });
  }
  return bars;
}

/**
 * The bars of a browser backtest result, oldest first. A bar without a taker
 * split shows half its volume on each side. With `after` (ms), only the bars
 * that open after it: they are found by a binary search, so a long run builds
 * only those bars and not one object per bar of the whole run.
 */
export function backtestBarsFromResult(
  result: Pick<BacktestResult, "candles">,
  after?: number
): KLineChartBar[] {
  const times = result.candles.timestamp;
  if (after === undefined) {
    return candleBars(result.candles, 0, times.length);
  }
  const from = firstIndexFrom(times, after);
  return candleBars(
    result.candles,
    times[from] === after ? from + 1 : from,
    times.length
  );
}

/** Index of the first of the ascending `times` at or after `time`. */
function firstIndexFrom(times: Float64Array, time: number): number {
  let low = 0;
  let high = times.length;
  while (low < high) {
    const middle = (low + high) >>> 1;
    const value = times[middle];
    if (value !== undefined && value < time) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/**
 * Bars of the result for the replay feed: bars of `timeframe` that open in
 * `[timeStart, timeEnd)`, oldest first, at most `limit` (the newest). Another
 * timeframe has no bars.
 */
function resultBarsLoader(
  candles: BacktestCandles,
  timeframe: number
): KLineChartDataAdapter["loadBars"] {
  return (params) => {
    if (params.timeframe !== timeframe) {
      return Promise.resolve([]);
    }
    const from = firstIndexFrom(
      candles.timestamp,
      params.timeStart ?? Number.NEGATIVE_INFINITY
    );
    const to = firstIndexFrom(
      candles.timestamp,
      params.timeEnd ?? Number.POSITIVE_INFINITY
    );
    const first =
      params.limit === undefined ? from : Math.max(from, to - params.limit);
    return Promise.resolve(candleBars(candles, first, to));
  };
}

/**
 * The account of a result at each bar close: its net PnL, the lowest and highest net PnL
 * inside the bar and the net PnL of each side. The last close shows the result's final
 * values (its last hourly row), with the positions it closed at its end: the totals of the
 * result views (net PnL, long and short).
 */
function resultPnlSeries(result: BacktestResult): PnlSeries {
  const duration = qualityTimeframe(result.quality) * 1000;
  const { equity } = result;
  const time = Array.from(result.candles.timestamp, (open) => open + duration);
  const pnl = Array.from(equity.pnl);
  const pnlLow = Array.from(equity.min_pnl);
  const pnlHigh = Array.from(equity.max_pnl);
  const longPnl = Array.from(equity.long_pnl);
  const shortPnl = Array.from(equity.short_pnl);
  const finalRow = result.pnl[result.pnl.length - 1];
  const last = pnl.length - 1;
  if (finalRow !== undefined && last >= 0) {
    pnl[last] = finalRow.pnl;
    longPnl[last] = finalRow.long_pnl;
    shortPnl[last] = finalRow.short_pnl;
    pnlLow[last] = Math.min(pnlLow[last] ?? finalRow.pnl, finalRow.pnl);
    pnlHigh[last] = Math.max(pnlHigh[last] ?? finalRow.pnl, finalRow.pnl);
  }
  return { time, pnl, pnlLow, pnlHigh, longPnl, shortPnl };
}

/** The chart data of a result (or of a replay frame), without a replay source. */
function backtestRunData(
  result: BacktestResult,
  indicators: BacktestRunIndicatorSchema[]
): BacktestRunWithPositionsSchema {
  return {
    id: 0,
    symbol_key: result.symbol_key,
    positions: result.positions,
    indicators,
    pnl_series: resultPnlSeries(result),
  };
}

/**
 * Bar replay of a result with bars: its timeframe and range, its bars, and
 * the frame at each cursor (the projection at the cursor, the last frame
 * kept). Every frame shares the run's indicators.
 */
function backtestReplaySource(
  result: BacktestResult,
  indicators: BacktestRunIndicatorSchema[]
): BacktestReplaySource | undefined {
  if (result.candles.timestamp.length === 0) {
    return undefined;
  }
  const timeframe = qualityTimeframe(result.quality);
  let last: {
    readonly cursor: number;
    readonly run: BacktestRunWithPositionsSchema;
  } | null = null;
  return {
    timeframe,
    start: result.start,
    end: result.end,
    loadBars: resultBarsLoader(result.candles, timeframe),
    at: (cursor) => {
      if (last !== null && last.cursor === cursor) {
        return last.run;
      }
      const run = backtestRunData(
        projectBacktestResultAt(result, cursor),
        indicators
      );
      last = { cursor, run };
      return run;
    },
  };
}

/**
 * The chart data of a browser backtest result. Positions and fills are
 * passed as they are (the result uses the server position shape); the PnL
 * series is the account at each bar close (`resultPnlSeries`). A browser
 * result is never saved, so it has no run id (`id` 0). A result with bars
 * carries a replay source (`replay`).
 */
export function backtestRunFromResult(
  result: BacktestResult
): BacktestRunWithPositionsSchema {
  const indicators = result.indicators.map(backtestRunIndicator);
  const run = backtestRunData(result, indicators);
  const replay = backtestReplaySource(result, indicators);
  return replay === undefined ? run : { ...run, replay };
}
