import type {
  DeepPartial,
  IndicatorCreateTooltipDataSourceParams,
  IndicatorDrawParams,
  IndicatorFigure,
  IndicatorStyle,
  IndicatorTemplate,
  IndicatorTooltipData,
  KLineData,
  TooltipLegend,
  TooltipLegendChild,
} from "klinecharts";

import { readOnlyTooltipDataSource } from "../utils/indicatorTooltip";

/**
 * A PnL over time (quote currency): each value holds from its time until the next one. One
 * shape for every source: a browser run (its account at each bar close), a server run (its
 * cumulative hourly rows) and a bot report (its hourly rows as running totals); an hourly value
 * holds from the end of its hour.
 */
export type PnlSeries = {
  /** Milliseconds, ascending. */
  readonly time: readonly number[];
  /** The net PnL at each time. */
  readonly pnl: readonly number[];
  /**
   * The lowest and highest net PnL inside the span that ends at each time: a bar of a
   * browser run, an hour of a server run or of a bot report.
   */
  readonly pnlLow: readonly number[];
  readonly pnlHigh: readonly number[];
  /** The net PnL of the long positions and of the short positions at each time. */
  readonly longPnl: readonly number[];
  readonly shortPnl: readonly number[];
};

/** The series a PnL series indicator draws on a chart period (ms): a bar shows it at its close. */
export type PnlSeriesData = {
  readonly series: PnlSeries;
  readonly periodMs: number;
};

/**
 * What a PnL series indicator draws, in its `extendData`. The data is read through a
 * function: klinecharts merges plain objects and arrays into the previous data on
 * `overrideIndicator`, which would keep the tail of a longer series.
 */
export type PnlSeriesFeed = {
  readonly data: () => PnlSeriesData;
};

/**
 * Where a "Bot PnL" line is drawn: the pane all bots share, or a pane of its own (the legend's
 * Move to).
 */
export type PnlSeriesPane = "shared" | "own";

/**
 * The lines of a PnL series indicator ("Backtest PnL" and every "Bot PnL" line), in legend
 * order; its settings can hide each.
 */
export const BACKTEST_PNL_LINES = [
  "pnl",
  "long",
  "short",
  "band",
  "zero",
] as const;

export type BacktestPnlLine = (typeof BACKTEST_PNL_LINES)[number];

export const BACKTEST_PNL_LINE_LABELS: Readonly<
  Record<BacktestPnlLine, string>
> = {
  pnl: "PnL",
  long: "Long PnL",
  short: "Short PnL",
  band: "Min / max band",
  zero: "Zero line",
};

/**
 * The settings of a PnL series indicator (its settings dialog), one type for "Backtest PnL" and
 * every "Bot PnL" line: the lines it does not draw.
 */
export type PnlSeriesSettings = {
  readonly hidden: readonly BacktestPnlLine[];
};

/** The "Backtest PnL" default: every line drawn. */
export const DEFAULT_PNL_SERIES_SETTINGS: PnlSeriesSettings = {
  hidden: [],
};

/**
 * The "Bot PnL" default of every bot's line: only the PnL drawn; the long and short PnL, the
 * band and the zero line start hidden (its settings show them).
 */
export const DEFAULT_BOT_PNL_SETTINGS: PnlSeriesSettings = {
  hidden: ["long", "short", "band", "zero"],
};

/** The PnL series indicators: "Backtest PnL" draws a run, "Bot PnL" a bot report. */
export type PnlSeriesKind = "run" | "report";

/** One calculation parameter of a PnL series: a line it hides. */
export type PnlSeriesParam = BacktestPnlLine;

/** The registered name of the run PnL indicator (own pane under the candles). */
export const BACKTEST_PNL_INDICATOR = "Backtest PnL";

/** "Backtest PnL" in the Indicators dialog of a chart that shows a run with PnL data. */
export type BacktestPnlEntry = {
  /** It is on the chart: listed, not added again. */
  readonly shown: boolean;
  /** Draws it again after it was removed. */
  readonly onAdd: () => void;
};

/** The registered name of a bot's report PnL (one per bot toggled in the consumer). */
export const BOT_PNL_INDICATOR = "Bot PnL";

/** The registered indicator of each kind of PnL series. */
export const PNL_SERIES_INDICATORS: Readonly<Record<PnlSeriesKind, string>> = {
  run: BACKTEST_PNL_INDICATOR,
  report: BOT_PNL_INDICATOR,
};

/** What the "Backtest PnL" settings dialog says about its data. */
export const BACKTEST_PNL_DESCRIPTION =
  "The run's net PnL over time, its long and short PnL, the lowest and highest PnL inside each bar and the zero line. A server run's PnL is hourly: on intervals below 1h its lines step once per hour.";

/** What the "Bot PnL" settings dialog says about its data. */
export const BOT_PNL_DESCRIPTION =
  "The bot's net PnL over time, its long and short PnL, the lowest and highest PnL inside each hour and the zero line: hourly report rows as running totals from the first hour of the loaded bars. On intervals below 1h its lines step once per hour.";

/** The pane every "Bot PnL" line shares unless the legend's Move to gives it its own. */
export const BOT_PNL_PANE_ID = "bot_pnl_pane";

/** The legend name of a "Bot PnL" line of the bot `name`. */
export function botPnlLegendName(name: string): string {
  return `${BOT_PNL_INDICATOR} · ${name}`;
}

/** The indicator id of a "Bot PnL" line. */
export function botPnlIndicatorId(lineId: string): string {
  return `bot_pnl_${lineId}`;
}

/** The pane of a "Bot PnL" line with its own pane. */
export function botPnlOwnPaneId(lineId: string): string {
  return `${BOT_PNL_PANE_ID}_${lineId}`;
}

/** One settings object per set of hidden lines, so settings keep their identity between renders. */
const SETTINGS_BY_HIDDEN = new Map<string, PnlSeriesSettings>();

/**
 * The settings that hide the known lines among `values` (a PnL series indicator's
 * `calcParams`), in legend order; any other value is dropped. The same object for the same
 * lines.
 */
export function pnlSeriesSettingsOf<T>(
  values: readonly T[]
): PnlSeriesSettings {
  const hidden = BACKTEST_PNL_LINES.filter((line) =>
    values.some((value) => value === line)
  );
  const key = hidden.join(",");
  const known = SETTINGS_BY_HIDDEN.get(key);
  if (known !== undefined) {
    return known;
  }
  const settings: PnlSeriesSettings = { hidden };
  SETTINGS_BY_HIDDEN.set(key, settings);
  return settings;
}

/**
 * The settings of a "Bot PnL" line as its consumer keeps them. Settings kept from before the
 * lines replaced the Source setting have no `hidden` (only a `source`), and a `hidden` with no
 * known line was not written by these settings: both fall back to the "Bot PnL" default, only
 * the PnL drawn.
 */
export function botPnlSettingsOf(stored: {
  readonly hidden?: readonly string[];
}): PnlSeriesSettings {
  const { hidden } = stored;
  const settings = pnlSeriesSettingsOf(hidden ?? []);
  return hidden === undefined ||
    (hidden.length > 0 && settings.hidden.length === 0)
    ? pnlSeriesSettingsOf(DEFAULT_BOT_PNL_SETTINGS.hidden)
    : settings;
}

/** The `calcParams` of the settings: the lines they hide. */
export function pnlSeriesCalcParams(
  settings: PnlSeriesSettings
): PnlSeriesParam[] {
  return [...settings.hidden];
}

/**
 * Where a bar reads the series: `last` is the latest time at or before its close, `first`
 * the first time inside the bar (after its open), or `last` when no time falls inside it.
 */
export type PnlSeriesSpan = {
  readonly first: number;
  readonly last: number;
};

/**
 * The span of each bar (open time `timestamp`, ascending) in the series times. A bar that
 * closes before the first time, or opens at or after the last time, has none (`null`).
 */
export function pnlSeriesSpans(
  bars: readonly Pick<KLineData, "timestamp">[],
  time: readonly number[],
  periodMs: number
): (PnlSeriesSpan | null)[] {
  const first = time[0];
  const last = time[time.length - 1];
  let atClose = -1;
  let atOpen = -1;
  return bars.map(({ timestamp }) => {
    const close = timestamp + periodMs;
    if (
      first === undefined ||
      last === undefined ||
      close < first ||
      timestamp >= last
    ) {
      return null;
    }
    while (
      atClose + 1 < time.length &&
      (time[atClose + 1] ?? Number.POSITIVE_INFINITY) <= close
    ) {
      atClose += 1;
    }
    while (
      atOpen + 1 < time.length &&
      (time[atOpen + 1] ?? Number.POSITIVE_INFINITY) <= timestamp
    ) {
      atOpen += 1;
    }
    return { first: Math.min(atOpen + 1, atClose), last: atClose };
  });
}

/**
 * The PnL of each bar (open time `timestamp`, ascending): the series value at the bar's
 * close, so a bar never shows a later value. A bar without a span has none (`null`).
 */
export function pnlSeriesValues(
  bars: readonly Pick<KLineData, "timestamp">[],
  series: Pick<PnlSeries, "time" | "pnl">,
  periodMs: number
): (number | null)[] {
  return pnlSeriesSpans(bars, series.time, periodMs).map((span) =>
    span === null ? null : (series.pnl[span.last] ?? null)
  );
}

/**
 * One bar of the indicator: the values of the lines its settings draw, none outside the
 * series. `zero` is 0 on every bar with the zero line, which keeps 0 in the pane's scale.
 */
export type PnlSeriesBar = {
  pnl?: number;
  high?: number;
  low?: number;
  long?: number;
  short?: number;
  zero?: number;
};

type PnlSeriesLineKey = Exclude<keyof PnlSeriesBar, "zero">;

/** Which colour of `PnlSeriesColors` a line takes. */
type PnlSeriesColorRole = "main" | "long" | "short";

type PnlSeriesFigure = {
  readonly key: PnlSeriesLineKey;
  readonly title: string;
  /** The line of the settings it belongs to. */
  readonly line: BacktestPnlLine;
  readonly role: PnlSeriesColorRole;
  /** Drawn dashed: the band around the PnL, the short side next to the long one. */
  readonly dashed: boolean;
};

const PNL_FIGURE: PnlSeriesFigure = {
  key: "pnl",
  title: "PnL: ",
  line: "pnl",
  role: "main",
  dashed: false,
};
const MAX_FIGURE: PnlSeriesFigure = {
  key: "high",
  title: "Max: ",
  line: "band",
  role: "main",
  dashed: true,
};
const MIN_FIGURE: PnlSeriesFigure = {
  key: "low",
  title: "Min: ",
  line: "band",
  role: "main",
  dashed: true,
};
const LONG_FIGURE: PnlSeriesFigure = {
  key: "long",
  title: "Long: ",
  line: "long",
  role: "long",
  dashed: false,
};
const SHORT_FIGURE: PnlSeriesFigure = {
  key: "short",
  title: "Short: ",
  line: "short",
  role: "short",
  dashed: true,
};

/** Every line figure, in legend order. */
const LINE_FIGURES: readonly PnlSeriesFigure[] = [
  PNL_FIGURE,
  LONG_FIGURE,
  SHORT_FIGURE,
  MAX_FIGURE,
  MIN_FIGURE,
];

/** The line figures the settings draw. */
function shownFigures(settings: PnlSeriesSettings): readonly PnlSeriesFigure[] {
  return LINE_FIGURES.filter(({ line }) => !settings.hidden.includes(line));
}

/** The zero line is drawn unless the settings hide it. */
function showsZeroLine(settings: PnlSeriesSettings): boolean {
  return !settings.hidden.includes("zero");
}

/** The lowest (`pick` = Math.min) or highest value of `values` in the span. */
function spanExtreme(
  values: readonly number[],
  span: PnlSeriesSpan,
  pick: (a: number, b: number) => number
): number | undefined {
  let result: number | undefined;
  for (let index = span.first; index <= span.last; index += 1) {
    const value = values[index];
    if (value !== undefined) {
      result = result === undefined ? value : pick(result, value);
    }
  }
  return result;
}

/**
 * The value of one figure of a bar. The band spans every span (series step) that ends
 * inside the bar.
 */
function figureValue(
  key: PnlSeriesLineKey,
  series: PnlSeries,
  span: PnlSeriesSpan
): number | undefined {
  switch (key) {
    case "pnl":
      return series.pnl[span.last];
    case "high":
      return spanExtreme(series.pnlHigh, span, Math.max);
    case "low":
      return spanExtreme(series.pnlLow, span, Math.min);
    case "long":
      return series.longPnl[span.last];
    case "short":
      return series.shortPnl[span.last];
  }
}

/**
 * The lines `settings` draw at each bar (open time `timestamp`, ascending), forecast candles
 * included, read at the bar's close: a bar never shows a later value. A bar without a span is
 * empty.
 */
export function pnlSeriesBars(
  bars: readonly Pick<KLineData, "timestamp">[],
  data: PnlSeriesData,
  settings: PnlSeriesSettings
): PnlSeriesBar[] {
  const figures = shownFigures(settings);
  const zero = showsZeroLine(settings);
  return pnlSeriesSpans(bars, data.series.time, data.periodMs).map((span) => {
    const bar: PnlSeriesBar = {};
    if (span === null) {
      return bar;
    }
    figures.forEach(({ key }) => {
      const value = figureValue(key, data.series, span);
      if (value !== undefined) {
        bar[key] = value;
      }
    });
    if (zero) {
      bar.zero = 0;
    }
    return bar;
  });
}

/**
 * One hour of a server run's PnL rows (`pnl_chart`, ms): the run's cumulative values at the
 * end of the hour starting at `time`.
 */
export type PnlSeriesHourlyRow = {
  readonly time: number;
  readonly pnl: number;
  /** The lowest and highest cumulative PnL of the run during the hour. */
  readonly min_pnl: number;
  readonly max_pnl: number;
  readonly long_pnl: number;
  readonly short_pnl: number;
};

const HOUR_MS = 3_600_000;

/**
 * Cumulative hourly PnL rows (ascending) as a series: each row holds from the end of its hour,
 * with the hour's lowest and highest PnL as they are (the rows are cumulative). A server run
 * ends at `end` (ms): the row of the hour it ends in (its final values) holds from `end`, so
 * the run's last bar shows them. A bot report (`pnlHourlyRowsFromReportRows`) has no end: every
 * row holds from the end of its hour.
 */
export function pnlSeriesFromHourlyRows(
  rows: readonly PnlSeriesHourlyRow[],
  end: number = Number.POSITIVE_INFINITY
): PnlSeries {
  return {
    time: rows.map(({ time }) => Math.min(time + HOUR_MS, end)),
    pnl: rows.map(({ pnl }) => pnl),
    pnlLow: rows.map(({ min_pnl }) => min_pnl),
    pnlHigh: rows.map(({ max_pnl }) => max_pnl),
    longPnl: rows.map(({ long_pnl }) => long_pnl),
    shortPnl: rows.map(({ short_pnl }) => short_pnl),
  };
}

/**
 * One row of a bot PnL report (`/reports/pnl-chart/bot`, the lead's bot `pnl_chart`): what
 * changed during the UTC hour starting at `time` (ms).
 */
export type PnlReportRow = {
  readonly time: number;
  /** The PnL change during the hour. */
  readonly pnl: number;
  /** The lowest and highest PnL change observed inside the hour, from the hour's start. */
  readonly min_pnl: number;
  readonly max_pnl: number;
  /** The PnL change of the long positions and of the short positions during the hour. */
  readonly long_pnl: number;
  readonly short_pnl: number;
};

/**
 * A bot report's rows (ascending, as the endpoints return them) as cumulative hourly rows, the
 * rows of a server run (`pnlSeriesFromHourlyRows`): running totals from the first row, and the
 * lowest and highest PnL of an hour as its observed change on top of the total at the hour's
 * start.
 */
export function pnlHourlyRowsFromReportRows(
  rows: readonly PnlReportRow[]
): PnlSeriesHourlyRow[] {
  let pnl = 0;
  let longPnl = 0;
  let shortPnl = 0;
  return rows.map((row) => {
    const hourStart = pnl;
    pnl += row.pnl;
    longPnl += row.long_pnl;
    shortPnl += row.short_pnl;
    return {
      time: row.time,
      pnl,
      min_pnl: hourStart + row.min_pnl,
      max_pnl: hourStart + row.max_pnl,
      long_pnl: longPnl,
      short_pnl: shortPnl,
    };
  });
}

/** The line colours of a PnL series by role. */
export type PnlSeriesColors = Readonly<Record<PnlSeriesColorRole, string>>;

/**
 * The line colours of a PnL series: the theme's (`theme`), with the PnL and its band in
 * `color` when it is given (a "Bot PnL" line, coloured by its bot). The long and short PnL keep
 * the theme's colours.
 */
export function pnlSeriesColors(
  theme: PnlSeriesColors,
  color: string | undefined
): PnlSeriesColors {
  return color === undefined ? theme : { ...theme, main: color };
}

/** The line styles of the settings: each line in the colour of its role, the band and short dashed. */
export function pnlSeriesLineStyles(
  settings: PnlSeriesSettings,
  colors: PnlSeriesColors
): DeepPartial<IndicatorStyle> {
  return {
    lines: shownFigures(settings).map(({ role, dashed }) => ({
      color: colors[role],
      size: 1,
      style: dashed ? "dashed" : "solid",
      dashedValue: [4, 3],
    })),
  };
}

function legendPart(
  part: string | TooltipLegendChild,
  color: string
): TooltipLegendChild {
  return typeof part === "string" ? { text: part, color } : { ...part, color };
}

/**
 * The tooltip of a PnL series: its values at the crosshair in the indicator's own line
 * colours, and the hide (or show), settings and remove features of a chart indicator.
 */
function pnlSeriesTooltip(
  params: IndicatorCreateTooltipDataSourceParams<PnlSeriesBar>
): IndicatorTooltipData {
  const { indicator } = params;
  const toggle = indicator.visible ? "invisible" : "visible";
  const lines = indicator.styles?.lines ?? [];
  const base = readOnlyTooltipDataSource(params);
  const legends = base.legends.map((legend, index): TooltipLegend => {
    const color = lines[index]?.color;
    return color === undefined
      ? legend
      : {
          title: legendPart(legend.title, color),
          value: legendPart(legend.value, color),
        };
  });
  return {
    ...base,
    calcParamsText: "",
    legends,
    features: params.chart
      .getStyles()
      .indicator.tooltip.features.filter(
        ({ id }) => id === toggle || id === "close" || id === "edit"
      ),
  };
}

/**
 * The klinecharts figures of the settings: their lines, and for the zero line a figure that
 * draws nothing and has no legend (its 0 keeps the level in the scale; `drawZeroLine` draws
 * it).
 */
function indicatorFigures(
  settings: PnlSeriesSettings
): IndicatorFigure<PnlSeriesBar>[] {
  const lines: IndicatorFigure<PnlSeriesBar>[] = shownFigures(settings).map(
    ({ key, title }) => ({ key, title, type: "line" })
  );
  return showsZeroLine(settings)
    ? [...lines, { key: "zero", type: "none" }]
    : lines;
}

/**
 * TradingView `hline(0)`: a dashed line at 0 across the whole pane in the theme's neutral
 * (no-change) colour, as the chart's other indicator levels are drawn.
 */
function drawZeroLine({
  ctx,
  chart,
  bounding,
  yAxis,
}: Pick<
  IndicatorDrawParams<PnlSeriesBar, PnlSeriesParam, PnlSeriesFeed | undefined>,
  "ctx" | "chart" | "bounding" | "yAxis"
>): void {
  const y = Math.round(yAxis.convertToPixel(0)) + 0.5;
  if (y < 0 || y > bounding.height) {
    return;
  }
  ctx.save();
  ctx.strokeStyle = chart.getStyles().indicator.bars[0]?.noChangeColor ?? "";
  ctx.lineWidth = 1;
  ctx.setLineDash([4, 4]);
  ctx.beginPath();
  ctx.moveTo(0, y);
  ctx.lineTo(bounding.width, y);
  ctx.stroke();
  ctx.restore();
}

function sameParams<T>(previous: readonly T[], current: readonly T[]): boolean {
  return (
    previous.length === current.length &&
    previous.every((param, index) => param === current[index])
  );
}

/**
 * The indicator template of a PnL series under `name`; its layer registers it (one
 * implementation for "Backtest PnL" and "Bot PnL"). `calcParams` hold its settings
 * (`pnlSeriesCalcParams`); its tooltip has the settings feature.
 */
export function pnlSeriesTemplate(
  name: string
): IndicatorTemplate<PnlSeriesBar, PnlSeriesParam, PnlSeriesFeed | undefined> {
  return {
    name,
    shortName: name,
    precision: 2,
    shouldFormatBigNumber: true,
    calcParams: pnlSeriesCalcParams(DEFAULT_PNL_SERIES_SETTINGS),
    figures: indicatorFigures(DEFAULT_PNL_SERIES_SETTINGS),
    regenerateFigures: (calcParams) =>
      indicatorFigures(pnlSeriesSettingsOf(calcParams)),
    // The feed is a new function for each new series or period.
    shouldUpdate: (previous, current) => {
      const calc =
        previous.extendData?.data !== current.extendData?.data ||
        !sameParams(previous.calcParams, current.calcParams) ||
        previous.calc !== current.calc;
      return { calc, draw: true };
    },
    calc: (dataList, indicator) => {
      const data = indicator.extendData?.data();
      if (data === undefined) {
        return dataList.map(() => ({}));
      }
      return pnlSeriesBars(
        dataList,
        data,
        pnlSeriesSettingsOf(indicator.calcParams)
      );
    },
    createTooltipDataSource: pnlSeriesTooltip,
    draw: (params) => {
      if (showsZeroLine(pnlSeriesSettingsOf(params.indicator.calcParams))) {
        drawZeroLine(params);
      }
      return false;
    },
  };
}
