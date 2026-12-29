import {
  utils,
  type Chart,
  type Indicator,
  type KLineData,
  type OverlayCreate,
  type OverlayFigure,
  type OverlayTemplate,
  type YAxis,
} from "klinecharts";

import { resolveChartColor, themeColor } from "../display/chartColor";
import { readChartTheme } from "../display/chartTheme";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import {
  LEGEND_CLEARANCE,
  placeClearOfLegend,
  topBelowLegend,
  type LabelSize,
  type PaneBox,
  type PlacedLabel,
} from "../legend/legendArea";
import type { ChartColor } from "../types/client/color";
import { rowNumber } from "../utils/indicatorTooltip";
import { forecastDataIndex, forecastPeriodMs } from "./forecastDisplayBars";
import type { ForecastOrigin } from "./types";

/** The registered overlay template of the forecast's start mark (never saved). */
export const FORECAST_START_OVERLAY = "ltxForecastStart";
/** The id of the start mark on a chart. */
export const FORECAST_START_ID = "ltx_forecast_start";
/** The forecast's name in its start label. */
export const FORECAST_START_LABEL = "Forecast";

/** The colours of the start mark (theme tokens, resolved at each draw). */
export type ForecastColors = {
  /** The dashed boundary at T0. */
  boundary: ChartColor;
  /** "Forecast · HH:MM". */
  label: ChartColor;
};

/** The start mark's colours: the theme's primary. */
export const FORECAST_COLORS: Readonly<ForecastColors> = {
  boundary: themeColor("primary", 0.7),
  label: themeColor("primary"),
};

/** Gap (px) between the boundary and its label, and between the label and the pane's edges. */
const LABEL_INSET = 4;
const LABEL_FONT_SIZE = 11;
const BOUNDARY_DASH = [4, 4];

/** Key of the boundary label among the labels placed clear of the legend. */
const BOUNDARY_LABEL = "forecast_boundary";

/** Where "Forecast · HH:MM" is drawn: the top left of its text and the box it takes. */
export type ForecastLabelPlace = { x: number; y: number } & PlacedLabel;

/** The size of the pane the start mark is drawn on, px. */
export type ForecastLabelPane = { width: number; height: number };

/**
 * The place of "Forecast · HH:MM" (`size` px) at the boundary `originX` of `pane`: the whole
 * label inside the pane, `LABEL_INSET` from its edges, on the first row from the pane's top
 * where it keeps clear of `over` (what lies over it: the price pane legend's texts, its pane
 * buttons and backgrounds, the line labels and the other controls over the pane, in pane
 * pixels), of `bars` (the candles, `forecastBarBoxes`) and of `indicatorBars` (the bars
 * indicators draw on the pane, such as Volume's, `forecastIndicatorBarBoxes`). It goes
 * `LABEL_INSET` right of the boundary, at the pane's left edge while the boundary is left of
 * the pane (the forecast candles then fill the view), or `LABEL_INSET` left of the boundary
 * where it does not fit or finds no clear row on the right. Where no side has a row clear of
 * all of them, it keeps clear of `over` and the candles only, then of `over` only, on the
 * first side that fits, or at the top when it would not fit above the pane's bottom then.
 */
export function forecastLabelPlace(
  originX: number,
  size: LabelSize,
  over: readonly PaneBox[],
  bars: readonly PaneBox[],
  pane: ForecastLabelPane,
  indicatorBars: readonly PaneBox[] = []
): ForecastLabelPlace {
  const at = (x: number, top: number): ForecastLabelPlace => ({
    x,
    y: top,
    box: { left: x, top, right: x + size.width, bottom: top + size.height },
  });
  const right = Math.max(originX, 0) + LABEL_INSET;
  const lastLeft = pane.width - LABEL_INSET - size.width;
  const sides = [right, originX - LABEL_INSET - size.width].filter(
    (x) => x >= LABEL_INSET && x <= lastLeft
  );
  const bottom = pane.height - LABEL_INSET;
  const clearOfCandles = [...over, ...bars];
  const tries =
    indicatorBars.length === 0
      ? [clearOfCandles]
      : [[...clearOfCandles, ...indicatorBars], clearOfCandles];
  for (const clearOf of tries) {
    for (const x of sides) {
      const top = topBelowLegend(at(x, LABEL_INSET).box, clearOf, bottom);
      if (top !== null) {
        return at(x, top);
      }
    }
  }
  const x = sides[0] ?? Math.max(LABEL_INSET, Math.min(right, lastLeft));
  return at(
    x,
    topBelowLegend(at(x, LABEL_INSET).box, over, bottom) ?? LABEL_INSET
  );
}

/**
 * Whether the start mark labels its boundary at `originX` on a pane `width` px wide: not while
 * the boundary is right of the pane, where no forecast candle is in view.
 */
export function forecastLabelShown(originX: number, width: number): boolean {
  return originX <= width;
}

/**
 * The boxes of the candles a label beside the boundary must keep clear of: each bar of `bars`
 * from `from` to `to` (exclusive) whose box comes within `LEGEND_CLEARANCE` of the columns
 * `left` to `right`, from its high to its low (`toY`, either way up) and `halfWidth` px each
 * side of its centre (`toX`): its body and wicks as drawn.
 */
export function forecastBarBoxes(
  bars: readonly Pick<KLineData, "high" | "low">[],
  from: number,
  to: number,
  columns: { left: number; right: number },
  toX: (index: number) => number,
  toY: (price: number) => number,
  halfWidth: number
): PaneBox[] {
  const boxes: PaneBox[] = [];
  const end = Math.min(to, bars.length);
  for (let index = Math.max(from, 0); index < end; index += 1) {
    const bar = bars[index];
    if (
      bar === undefined ||
      !Number.isFinite(bar.high) ||
      !Number.isFinite(bar.low)
    ) {
      continue;
    }
    const x = toX(index);
    const left = x - halfWidth;
    const right = x + halfWidth;
    if (
      right + LEGEND_CLEARANCE <= columns.left ||
      left - LEGEND_CLEARANCE >= columns.right
    ) {
      continue;
    }
    const high = toY(bar.high);
    const low = toY(bar.low);
    boxes.push({
      left,
      top: Math.min(high, low),
      right,
      bottom: Math.max(high, low),
    });
  }
  return boxes;
}

/** An indicator of the pane, as `forecastIndicatorBarBoxes` reads it. */
export type ForecastPaneIndicator<D> = Pick<
  Indicator<D>,
  "visible" | "yAxisId" | "figures" | "result"
>;

/** The axis of an indicator of the pane, as `forecastIndicatorBarBoxes` reads it. */
export type ForecastPaneAxis = Pick<
  YAxis,
  "id" | "convertToPixel" | "getRange"
>;

/**
 * The boxes of the bars the visible `indicators` of the pane draw (their `bar` and `rect`
 * figures, such as Volume's) at the bars `from` to `to` (exclusive) whose box comes within
 * `LEGEND_CLEARANCE` of the columns `left` to `right`, as klinecharts draws them: from the value
 * to the figure's `baseValue` (else the bottom of the indicator's axis, `axes` by `yAxisId`), at
 * least 1 px high unless the value is the base, and `halfWidth` px each side of the bar's centre
 * (`toX`).
 */
export function forecastIndicatorBarBoxes<D>(
  indicators: readonly ForecastPaneIndicator<D>[],
  axes: readonly ForecastPaneAxis[],
  from: number,
  to: number,
  columns: { left: number; right: number },
  toX: (index: number) => number,
  halfWidth: number
): PaneBox[] {
  return indicators.flatMap((indicator): PaneBox[] => {
    const axis = axes.find(({ id }) => id === indicator.yAxisId);
    if (!indicator.visible || axis === undefined) {
      return [];
    }
    const figures = indicator.figures.filter(
      ({ type }) => type === "bar" || type === "rect"
    );
    if (figures.length === 0) {
      return [];
    }
    const boxes: PaneBox[] = [];
    const end = Math.min(to, indicator.result.length);
    for (let index = Math.max(from, 0); index < end; index += 1) {
      const x = toX(index);
      const left = x - halfWidth;
      const right = x + halfWidth;
      const row = indicator.result[index];
      if (
        typeof row !== "object" ||
        row === null ||
        right + LEGEND_CLEARANCE <= columns.left ||
        left - LEGEND_CLEARANCE >= columns.right
      ) {
        continue;
      }
      figures.forEach((figure) => {
        const value = rowNumber(row, figure.key);
        if (value === null) {
          return;
        }
        const base = figure.baseValue ?? axis.getRange().from;
        const valueY = axis.convertToPixel(value);
        const baseY = axis.convertToPixel(base);
        const top = Math.min(valueY, baseY);
        const bottom = Math.max(valueY, baseY);
        boxes.push({
          left,
          top,
          right,
          bottom: value === base ? bottom : Math.max(bottom, top + 1),
        });
      });
    }
    return boxes;
  });
}

/** Time formats by time zone, as klinecharts builds them for its labels. */
const DATE_TIME_FORMATS = new Map<string, Intl.DateTimeFormat>();

function dateTimeFormatOf(timeZone: string): Intl.DateTimeFormat {
  const known = DATE_TIME_FORMATS.get(timeZone);
  if (known !== undefined) {
    return known;
  }
  const parts = {
    hour12: false,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
  } as const;
  let format: Intl.DateTimeFormat;
  try {
    format = new Intl.DateTimeFormat(
      "en",
      timeZone === "" ? parts : { ...parts, timeZone }
    );
  } catch {
    // An unknown zone name: the runtime zone, as the time axis falls back to it.
    format = new Intl.DateTimeFormat("en", parts);
  }
  DATE_TIME_FORMATS.set(timeZone, format);
  return format;
}

/** "Forecast · 14:05": T0 as a time of the time axis (its time zone and 12/24 hours). */
export function forecastBoundaryLabel(
  chart: Pick<Chart, "getFormatter" | "getTimezone">,
  origin: Pick<ForecastOrigin, "time">
): string {
  const clock = chart.getFormatter().formatDate({
    dateTimeFormat: dateTimeFormatOf(chart.getTimezone()),
    timestamp: origin.time,
    template: "HH:mm",
    type: "xAxis",
  });
  return `${FORECAST_START_LABEL} · ${clock}`;
}

/** What the start mark draws (`overlay.extendData`). */
export type ForecastStartData = {
  readonly origin: ForecastOrigin;
  /** The chart's interval (seconds). */
  readonly timeframe: number;
  readonly colors: Readonly<ForecastColors>;
};

/** What `forecastStartFigures` draws, in pane pixels and resolved colours. */
export type ForecastStartLook = {
  /** The pixel column of the boundary: the slot of T0, floored. */
  column: number;
  height: number;
  text: string;
  /** `null`: the boundary only (`forecastLabelShown`). */
  place: Pick<ForecastLabelPlace, "x" | "y"> | null;
  boundary: string;
  label: string;
  fontFamily: string;
};

/**
 * The start mark's figures: the dashed 1 px boundary down the pane at `column` (klinecharts
 * puts a 1 px vertical line on the pixel's middle) and the label at `place`. No figure takes an
 * event, so clicks, taps, presses and the crosshair pass through.
 */
export function forecastStartFigures(look: ForecastStartLook): OverlayFigure[] {
  const boundary: OverlayFigure = {
    type: "line",
    ignoreEvent: true,
    attrs: {
      coordinates: [
        { x: look.column, y: 0 },
        { x: look.column, y: look.height },
      ],
    },
    styles: {
      style: "dashed",
      size: 1,
      color: look.boundary,
      dashedValue: BOUNDARY_DASH,
    },
  };
  if (look.place === null) {
    return [boundary];
  }
  return [
    boundary,
    {
      type: "text",
      ignoreEvent: true,
      attrs: {
        x: look.place.x,
        y: look.place.y,
        text: look.text,
        align: "left",
        baseline: "top",
      },
      styles: {
        style: "fill",
        color: look.label,
        size: LABEL_FONT_SIZE,
        weight: "normal",
        family: look.fontFamily,
        backgroundColor: "transparent",
        borderSize: 0,
        paddingLeft: 0,
        paddingRight: 0,
        paddingTop: 0,
        paddingBottom: 0,
      },
    },
  ];
}

/**
 * The forecast's start mark (`FORECAST_START_OVERLAY`): the dashed boundary at the slot of T0,
 * labelled "Forecast · HH:MM" whole inside the pane, clear of what lies over the pane and of
 * the candles and indicator bars in view (`forecastLabelPlace`). It is the only forecast drawing: the forecast
 * candles are the chart's own data. Its place is read from the data at each draw, so it
 * follows new bars, the forecast candles and the view by itself.
 */
export const FORECAST_START_TEMPLATE: OverlayTemplate<
  ForecastStartData | undefined
> = {
  name: FORECAST_START_OVERLAY,
  totalStep: 2,
  lock: true,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,
  createPointFigures: ({ chart, overlay, bounding, xAxis, yAxis }) => {
    const data = overlay.extendData;
    const periodMs =
      data === undefined ? null : forecastPeriodMs(data.timeframe);
    if (data === undefined || periodMs === null || xAxis === null) {
      return [];
    }
    const dataList = chart.getDataList();
    const index = forecastDataIndex(data.origin.time, dataList, periodMs);
    if (index === null) {
      return [];
    }
    const theme = readChartTheme(chart.getDom());
    const column = Math.floor(xAxis.convertToPixel(index));
    const originX = column + 0.5;
    const text = forecastBoundaryLabel(chart, data.origin);
    const size: LabelSize = {
      width: utils.calcTextWidth(
        text,
        LABEL_FONT_SIZE,
        "normal",
        theme.fontFamily
      ),
      height: LABEL_FONT_SIZE,
    };
    const pane: ForecastLabelPane = {
      width: bounding.width,
      height: bounding.height,
    };
    let place: ForecastLabelPlace | null = null;
    if (forecastLabelShown(originX, pane.width)) {
      const range = chart.getVisibleRange();
      // The columns the label can take on either side of the boundary.
      const columns = {
        left: originX - LABEL_INSET - size.width,
        right: Math.max(originX, 0) + LABEL_INSET + size.width,
      };
      const toX = (at: number) => xAxis.convertToPixel(at);
      const { halfGapBar } = chart.getBarSpace();
      const candles =
        yAxis === null
          ? []
          : forecastBarBoxes(
              dataList,
              range.realFrom,
              range.realTo,
              columns,
              toX,
              (price) => yAxis.convertToPixel(price),
              halfGapBar
            );
      // The bars indicators draw on the pane, such as the Volume overlay under the candles.
      const indicatorBars = forecastIndicatorBarBoxes(
        chart.getIndicators({ paneId: overlay.paneId }),
        chart.getYAxes({ paneId: overlay.paneId }),
        range.realFrom,
        range.realTo,
        columns,
        toX,
        halfGapBar
      );

      place = placeClearOfLegend(
        chart,
        BOUNDARY_LABEL,
        (texts, _covers, buttons, lines, controls, backgrounds) =>
          forecastLabelPlace(
            originX,
            size,
            [...texts, ...buttons, ...backgrounds, ...lines, ...controls],
            candles,
            pane,
            indicatorBars
          )
      );
    }
    return forecastStartFigures({
      column,
      height: bounding.height,
      text,
      place,
      boundary: resolveChartColor(data.colors.boundary, theme),
      label: resolveChartColor(data.colors.label, theme),
      fontFamily: theme.fontFamily,
    });
  },
};

/** The `createOverlay` options of the start mark at (T0, P0) on the candle pane. */
export function forecastStartOverlay(
  data: Pick<ForecastStartData, "origin" | "timeframe">
): OverlayCreate {
  const extendData: ForecastStartData = { ...data, colors: FORECAST_COLORS };
  return {
    id: FORECAST_START_ID,
    name: FORECAST_START_OVERLAY,
    paneId: CANDLE_PANE_ID,
    points: [{ timestamp: data.origin.time, value: data.origin.price }],
    extendData,
  };
}
