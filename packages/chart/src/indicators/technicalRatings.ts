import { registerIndicator, type Chart, type KLineData } from "klinecharts";
import {
  RisingCount,
  TechnicalRatings,
  higherTimeframeBars,
  technicalRatingStatus,
  type MultiTimePeriod,
  type TechnicalRatingStatus,
  type TechnicalRatingsOutput,
} from "@ltx-lab/ta";

import {
  barVolume,
  calcFlag,
  calcParam,
  chartTimeframe,
  drawLevels,
  mixColors,
  themeLineColor,
  themeToneColor,
  timeframeName,
} from "./indicatorSeries";
import { drawIndicatorTable, type IndicatorTableCell } from "./indicatorTable";

/** "Rating is based on" choices, stored as their index. */
const SIGNALS = ["movingAverages", "oscillators", "total"] as const;

type Signal = (typeof SIGNALS)[number];

const MINUTE = 60_000;
const DAY = 1440 * MINUTE;
// `timeframe.in_seconds` of one month, in ms.
const MONTH = 2_628_003_000;

/** TradingView's default MTF 1–5 timeframes: 60, 240, 1D, 1W, 1M. */
const MTF_TIMEFRAMES: readonly {
  name: string;
  period: MultiTimePeriod;
  length: number;
}[] = [
  { name: "60", period: { kind: "minutes", minutes: 60 }, length: 60 * MINUTE },
  {
    name: "240",
    period: { kind: "minutes", minutes: 240 },
    length: 240 * MINUTE,
  },
  { name: "1D", period: { kind: "calendar", period: "day" }, length: DAY },
  {
    name: "1W",
    period: { kind: "calendar", period: "week" },
    length: 7 * DAY,
  },
  {
    name: "1M",
    period: { kind: "calendar", period: "month" },
    length: MONTH,
  },
];

const MTF_DEFAULTS = [false, false, true, true, true];

// Text sizes tiny, small, normal, large, huge (px); "auto" uses the theme's.
const TEXT_SIZES: readonly (number | undefined)[] = [
  8,
  10,
  14,
  20,
  36,
  undefined,
];
const HORIZONTAL = ["left", "center", "right"] as const;
const VERTICAL = ["top", "middle", "bottom"] as const;

type RatingStatuses = {
  timeframe: string;
  total: TechnicalRatingStatus | undefined;
  oscillators: TechnicalRatingStatus | undefined;
  movingAverages: TechnicalRatingStatus | undefined;
};

type TechnicalRatingsValue = {
  rating?: number;
  /** Rising count of the buy or sell rating (TradingView's gradient level). */
  level: number;
  table?: readonly RatingStatuses[];
};

function statuses(
  timeframe: string,
  rating: TechnicalRatingsOutput | undefined
): RatingStatuses {
  return {
    timeframe,
    total: technicalRatingStatus(rating?.total),
    oscillators: technicalRatingStatus(rating?.oscillators),
    movingAverages: technicalRatingStatus(rating?.movingAverages),
  };
}

function ratingBar(bar: KLineData) {
  return {
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume: barVolume(bar),
  };
}

/** The rating of the newest bar of `period`, built from the chart bars. */
function higherTimeframeRating(
  dataList: readonly KLineData[],
  period: MultiTimePeriod
): TechnicalRatingsOutput | undefined {
  const ratings = new TechnicalRatings();
  let last: TechnicalRatingsOutput | undefined;
  for (const bar of higherTimeframeBars(dataList, period)) {
    last = ratings.next(bar);
  }
  return last;
}

const STATUS_TEXT: Record<TechnicalRatingStatus, string> = {
  strongSell: "Strong\nSell",
  sell: "Sell",
  neutral: "Neutral",
  buy: "Buy",
  strongBuy: "Strong\nBuy",
};

function statusCell(
  chart: Chart,
  status: TechnicalRatingStatus | undefined,
  text: string
): IndicatorTableCell {
  const tone = (
    kind: "up" | "down" | "noChange",
    alpha: number
  ): IndicatorTableCell => ({
    text: status === undefined ? "-" : STATUS_TEXT[status],
    background: themeToneColor(chart, kind),
    alpha,
    color: text,
    align: status === undefined ? "center" : "left",
  });
  switch (status) {
    case "strongBuy":
      return tone("up", 1);
    case "buy":
      return tone("up", 0.6);
    case "strongSell":
      return tone("down", 1);
    case "sell":
      return tone("down", 0.6);
    case "neutral":
    case undefined:
      return tone("noChange", 1);
  }
}

// Inputs: Rating is based on (MAs / Oscillators / All as 0–2), MTF 1–5 on /
// off (60, 240, 1D, 1W, 1M), table Size (tiny / small / normal / large /
// huge / auto as 0–5), Position (top / middle / bottom and left / center /
// right as 0–2 each). The rating is a column coloured from the theme's
// neutral colour to its up / down colour; the table lists the statuses of
// the chart timeframe and the enabled MTF timeframes, built from the chart
// bars (a timeframe below the chart's shows "-").
registerIndicator<TechnicalRatingsValue, number>({
  name: "Technical ratings",
  shortName: "Technicals",
  precision: 2,
  calcParams: [2, ...MTF_DEFAULTS.map((on) => (on ? 1 : 0)), 1, 1, 2],
  figures: [
    {
      key: "rating",
      title: "Rating (indicator timeframe): ",
      type: "bar",
      baseValue: 0,
      styles: ({ data, defaultStyles }) => {
        const row = data.current;
        const bar = defaultStyles?.bars[0];
        if (row?.rating === undefined || bar === undefined) {
          return {};
        }
        const rating = row.rating;
        const neutral = bar.noChangeColor;
        const buy = mixColors(neutral, bar.upColor, rating / 0.2, 1);
        const sell = mixColors(bar.downColor, neutral, (rating + 0.2) / 0.2, 1);
        const color = mixColors(
          sell,
          buy,
          (rating + 0.2) / 0.4,
          Math.min(1, 0.5 + row.level * 0.1)
        );
        return { color, borderColor: color, style: "fill" };
      },
    },
  ],
  calc: (dataList, indicator) => {
    const params = indicator.calcParams;
    const signal: Signal =
      SIGNALS[Math.floor(calcParam(params, 0, 2))] ?? "total";
    const ratings = new TechnicalRatings();
    const risingBuys = new RisingCount();
    const fallingSells = new RisingCount();
    let last: TechnicalRatingsOutput | undefined;
    const rows = dataList.map((bar): TechnicalRatingsValue => {
      last = ratings.next(ratingBar(bar));
      const rating = last[signal];
      const buy = rating !== undefined && rating > 0.1;
      const sell = rating !== undefined && rating < -0.1;
      const buys = risingBuys.next(buy ? (rating ?? 0) : 0);
      const sells = fallingSells.next(sell ? (rating ?? 0) : 0);
      return {
        rating,
        level: (buy ? buys : sell ? sells : 0) ?? 0,
      };
    });
    const interval = chartTimeframe(dataList);
    const chartName = timeframeName(interval);
    const table: RatingStatuses[] = [statuses(chartName, last)];
    const shown = new Set([chartName]);
    MTF_TIMEFRAMES.forEach((timeframe, index) => {
      if (
        !calcFlag(params, 1 + index, MTF_DEFAULTS[index] ?? false) ||
        shown.has(timeframe.name)
      ) {
        return;
      }
      shown.add(timeframe.name);
      table.push(
        statuses(
          timeframe.name,
          timeframe.length >= interval
            ? higherTimeframeRating(dataList, timeframe.period)
            : undefined
        )
      );
    });
    const lastRow = rows[rows.length - 1];
    if (lastRow !== undefined) {
      lastRow.table = table;
    }
    return rows;
  },
  draw: (params) => {
    const { ctx, chart, indicator, bounding } = params;
    drawLevels(params, [1, 0.5, -0.5, -1]);
    const table = indicator.result[indicator.result.length - 1]?.table;
    if (table === undefined) {
      return false;
    }
    const calcParams = indicator.calcParams;
    const signal: Signal =
      SIGNALS[Math.floor(calcParam(calcParams, 0, 2))] ?? "total";
    const text = chart.getStyles().crosshair.horizontal.text.color;
    const title = (
      value: string,
      align: "left" | "center"
    ): IndicatorTableCell => ({
      text: value,
      background: themeLineColor(chart, 0),
      color: text,
      align,
    });
    const header: IndicatorTableCell[] = [
      title("TF", "left"),
      ...(signal === "total"
        ? [
            title("MAs", "center"),
            title("Osc", "center"),
            title("All", "center"),
          ]
        : [title(signal === "oscillators" ? "Osc" : "MAs", "center")]),
    ];
    const rows: IndicatorTableCell[][] = [
      header,
      ...table.map((row) => [
        title(row.timeframe, "left"),
        ...(signal === "total"
          ? [
              statusCell(chart, row.movingAverages, text),
              statusCell(chart, row.oscillators, text),
              statusCell(chart, row.total, text),
            ]
          : [statusCell(chart, row[signal], text)]),
      ]),
    ];
    drawIndicatorTable(ctx, chart, bounding, rows, {
      horizontal:
        HORIZONTAL[Math.floor(calcParam(calcParams, 8, 2))] ?? "right",
      vertical: VERTICAL[Math.floor(calcParam(calcParams, 7, 1))] ?? "middle",
      width: 0,
      height: 0,
      gap: 1,
      fontSize: TEXT_SIZES[Math.floor(calcParam(calcParams, 6, 1))],
    });
    return false;
  },
});
