// The shared part of the Volume delta and Cumulative volume delta
// registrations: their lower-timeframe input, the candles and how they are
// drawn.
import type {
  IndicatorDrawParams,
  IndicatorFigure,
  KLineData,
} from "klinecharts";
import {
  VolumeDelta,
  calendarPeriodStart,
  groupIntrabars,
  volumeDeltaLowerTimeframe,
  type CalendarPeriod,
  type VolumeDeltaCandle,
} from "@ltx-lab/ta";

import {
  calcFlag,
  calcParam,
  chartTimeframe,
  drawLevels,
  themeToneColor,
} from "./indicatorSeries";

/**
 * The lower-timeframe bars of the chart symbol, set by the app on
 * `extendData` (loaded at `volumeDeltaTimeframe`), oldest first.
 */
export type VolumeDeltaData = { bars: readonly KLineData[] };

export type VolumeDeltaValue = Partial<VolumeDeltaCandle>;

export const VOLUME_DELTA_FIGURES: IndicatorFigure<VolumeDeltaValue>[] = [
  { key: "open", title: "Open: ", type: "none" },
  { key: "high", title: "High: ", type: "none" },
  { key: "low", title: "Low: ", type: "none" },
  { key: "close", title: "Close: ", type: "none" },
];

/**
 * The lower timeframe (ms) the indicator reads: the custom "Timeframe" (in
 * seconds, at `calcParams[first + 1]`) when "Use custom timeframe" (at
 * `first`) is on, else TradingView's automatic choice for the chart.
 */
export function volumeDeltaTimeframe(
  dataList: readonly KLineData[],
  params: readonly number[],
  first: number
): number {
  return calcFlag(params, first, false)
    ? Math.max(1, calcParam(params, first + 1, 60)) * 1000
    : volumeDeltaLowerTimeframe(chartTimeframe(dataList));
}

/**
 * The candle of each chart bar from the intrabars in `data`; with an
 * `anchor` the candles accumulate until a new anchor period (Cumulative
 * volume delta), else each bar starts at 0. A lower timeframe above the
 * chart's gives no candles.
 */
export function volumeDeltaRows(
  dataList: readonly KLineData[],
  data: VolumeDeltaData | undefined,
  lowerTimeframe: number,
  anchor: CalendarPeriod | undefined
): VolumeDeltaValue[] {
  const interval = chartTimeframe(dataList);
  if (data === undefined || lowerTimeframe > interval) {
    return dataList.map(() => ({}));
  }
  const groups = groupIntrabars(
    dataList.map((bar) => bar.timestamp),
    data.bars,
    interval
  );
  const delta = new VolumeDelta();
  return dataList.map((bar, index): VolumeDeltaValue => {
    const previous = dataList[index - 1];
    const newPeriod =
      anchor === undefined ||
      previous === undefined ||
      calendarPeriodStart(bar.timestamp, anchor) !==
        calendarPeriodStart(previous.timestamp, anchor);
    return delta.next(groups[index] ?? [], newPeriod) ?? {};
  });
}

/**
 * Draws the candles (Pine `plotcandle`): up-coloured when the close is at or
 * above the open, down-coloured below, over a zero line.
 */
export function drawVolumeDeltaCandles<E>(
  params: IndicatorDrawParams<VolumeDeltaValue, number, E>
): void {
  const { ctx, chart, indicator, xAxis, yAxis } = params;
  drawLevels(params, [0]);
  const { from, to } = chart.getVisibleRange();
  const space = chart.getBarSpace();
  const up = themeToneColor(chart, "up");
  const down = themeToneColor(chart, "down");
  ctx.save();
  for (let index = from; index < to; index += 1) {
    const row = indicator.result[index];
    if (
      row?.open !== undefined &&
      row.high !== undefined &&
      row.low !== undefined &&
      row.close !== undefined
    ) {
      const color = row.close >= row.open ? up : down;
      const x = xAxis.convertToPixel(index);
      const open = yAxis.convertToPixel(row.open);
      const close = yAxis.convertToPixel(row.close);
      ctx.strokeStyle = color;
      ctx.fillStyle = color;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(Math.round(x) + 0.5, yAxis.convertToPixel(row.high));
      ctx.lineTo(Math.round(x) + 0.5, yAxis.convertToPixel(row.low));
      ctx.stroke();
      ctx.fillRect(
        x - space.halfGapBar,
        Math.min(open, close),
        space.gapBar,
        Math.max(1, Math.abs(close - open))
      );
    }
  }
  ctx.restore();
}
