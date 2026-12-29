import type {
  CandleBarColor,
  CandleBarColorCallback,
  CandleColorCompareRule,
  CandleType,
  GradientColor,
} from "klinecharts";

import { isBarPriceSource } from "../chartTypes/priceSource";
import type {
  ChartCandleTypeStyle,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import type { UndoEntry } from "../undo/undoStack";
import { resolveChartColor } from "./chartColor";
import { DEFAULT_CHART_THEME, type ChartTheme } from "./chartTheme";
import { colorFunctionToRgb, type Rgb } from "./colorSpaces";

/** Name of each chart type in menus, tooltips and captions (TradingView's names). */
export const CHART_TYPE_LABELS: Readonly<Record<ChartType, string>> = {
  bars: "Bars",
  candles: "Candles",
  hollow_candles: "Hollow candles",
  volume_candles: "Volume candles",
  line: "Line",
  line_with_markers: "Line with markers",
  step_line: "Step line",
  area: "Area",
  hlc_area: "HLC area",
  baseline: "Baseline",
  columns: "Columns",
  high_low: "High-low",
  volume_footprint: "Volume footprint",
  tpo: "Time price opportunity",
  session_volume_profile: "Session volume profile",
  heikin_ashi: "Heikin Ashi",
  renko: "Renko",
  line_break: "Line break",
  kagi: "Kagi",
  point_and_figure: "Point & figure",
};

/** The chart type menu's groups, separated by a line, in TradingView's order. */
export const CHART_TYPE_GROUPS: readonly (readonly ChartType[])[] = [
  ["bars", "candles", "hollow_candles", "volume_candles"],
  ["line", "line_with_markers", "step_line"],
  ["area", "hlc_area", "baseline"],
  ["columns", "high_low"],
  ["volume_footprint", "tpo", "session_volume_profile"],
  ["heikin_ashi", "renko", "line_break", "kagi", "point_and_figure"],
];

/** What a chart type needs and allows. */
type ChartTypeFacts = {
  /** One bar per time slot; `false` for the price-based types, whose bars fill time slots. */
  timeBased: boolean;
  /** Needs the symbol's price tick size (`price_tick_size`). */
  needsTickSize: boolean;
  /** Bar replay can run on it (TradingView Bar replay help: unsupported types). */
  replay: boolean;
  /**
   * Zooms in past klinecharts' 50 px bars, up to half the price pane
   * (`navigation/timeScaleActions.ts` `maxBarSpace`): the Volume footprint's cells need wide
   * bars for their numbers ("to see the cells again, zoom in on the chart", TradingView help
   * 43000726164).
   */
  wideBars: boolean;
};

const TIME_BASED: ChartTypeFacts = {
  timeBased: true,
  needsTickSize: false,
  replay: true,
  wideBars: false,
};

const PRICE_BASED: ChartTypeFacts = {
  timeBased: false,
  needsTickSize: false,
  replay: false,
  wideBars: false,
};

/**
 * The one table of chart-type facts. The menu disables a row by it;
 * the Simulation gate, compare and replay read the time-based and replay facts from it.
 */
const CHART_TYPE_FACTS: Readonly<Record<ChartType, ChartTypeFacts>> = {
  bars: TIME_BASED,
  candles: TIME_BASED,
  hollow_candles: TIME_BASED,
  volume_candles: TIME_BASED,
  line: TIME_BASED,
  line_with_markers: TIME_BASED,
  step_line: TIME_BASED,
  area: TIME_BASED,
  hlc_area: TIME_BASED,
  baseline: TIME_BASED,
  columns: TIME_BASED,
  high_low: TIME_BASED,
  volume_footprint: {
    ...TIME_BASED,
    needsTickSize: true,
    replay: false,
    wideBars: true,
  },
  tpo: { ...TIME_BASED, needsTickSize: true, replay: false },
  session_volume_profile: TIME_BASED,
  heikin_ashi: TIME_BASED,
  renko: PRICE_BASED,
  line_break: PRICE_BASED,
  kagi: PRICE_BASED,
  point_and_figure: PRICE_BASED,
};

/** Whether the chart type draws one bar per time slot (Renko, Line break, Kagi, P&F do not). */
export function isTimeBasedChartType(chartType: ChartType): boolean {
  return CHART_TYPE_FACTS[chartType].timeBased;
}

/** Whether bar replay can run on the chart type. */
export function isReplayableChartType(chartType: ChartType): boolean {
  return CHART_TYPE_FACTS[chartType].replay;
}

/** Whether the chart type zooms in to bars wider than klinecharts' 50 px (Volume footprint). */
export function isWideBarChartType(chartType: ChartType): boolean {
  return CHART_TYPE_FACTS[chartType].wideBars;
}

/** What decides whether a chart type can be chosen. */
export type ChartTypeAvailability = {
  /** The symbol's price tick size; `null` when the symbol has none. */
  priceTickSize: number | null;
  /** A bar replay is being started or runs. */
  replay: boolean;
};

/** Why a chart type cannot be chosen now, shown under its menu row; `null` when it can. */
export function chartTypeDisabledReason(
  chartType: ChartType,
  availability: ChartTypeAvailability
): string | null {
  const facts = CHART_TYPE_FACTS[chartType];
  const { priceTickSize, replay } = availability;
  if (facts.needsTickSize && (priceTickSize === null || !(priceTickSize > 0))) {
    return "No tick size for this symbol";
  }
  if (replay && !facts.replay) {
    return "Not available during bar replay";
  }
  return null;
}

/** One row of the chart type menu. */
export type ChartTypeMenuRow = {
  chartType: ChartType;
  label: string;
  /** Index of the row's group; a separator sits between two groups. */
  group: number;
  checked: boolean;
  favorite: boolean;
  disabledReason: string | null;
};

/** The chart type menu: every type in TradingView's groups and order. */
export function chartTypeMenuRows(
  current: ChartType,
  favorites: readonly ChartType[],
  availability: ChartTypeAvailability
): ChartTypeMenuRow[] {
  return CHART_TYPE_GROUPS.flatMap((types, group) =>
    types.map((chartType) => ({
      chartType,
      label: CHART_TYPE_LABELS[chartType],
      group,
      checked: chartType === current,
      favorite: favorites.includes(chartType),
      disabledReason: chartTypeDisabledReason(chartType, availability),
    }))
  );
}

/**
 * The favourite chart types after a row's star changed: a starred type goes to the end (the
 * toolbar shows them in the order they were starred), an unstarred one leaves the list.
 */
export function toggleFavoriteChartType(
  favorites: readonly ChartType[],
  chartType: ChartType,
  favorite: boolean
): ChartType[] {
  const others = favorites.filter((entry) => entry !== chartType);
  return favorite ? [...others, chartType] : others;
}

/** Where a chart's type is read and written (its stored settings). */
export type ChartTypeStore = {
  read: () => ChartType;
  write: (chartType: ChartType) => void;
};

/** Label of the undo entry of a chart type change ("Undo Change chart type"). */
export const CHART_TYPE_UNDO_LABEL = "Change chart type";

/**
 * Sets the chart type. A real change is one undo entry: Undo writes the previous type back,
 * Redo the new one. Returns whether the type changed.
 */
export function changeChartType(
  store: ChartTypeStore,
  next: ChartType,
  push: (entry: UndoEntry) => void
): boolean {
  const previous = store.read();
  if (previous === next) {
    return false;
  }
  store.write(next);
  push({
    label: CHART_TYPE_UNDO_LABEL,
    undo: () => store.write(previous),
    redo: () => store.write(next),
  });
  return true;
}

/** What klinecharts draws natively for a chart type. */
export type ChartTypeNative =
  | "candles"
  | "hollow_candles"
  | "line"
  | "area"
  | "none";

/** How a chart type is drawn: natively, by the main-series indicator, or both. */
export type ChartTypeDrawing = {
  native: ChartTypeNative;
  /** The main-series indicator (`indicators/mainSeries.ts`) paints the type. */
  mainSeries: boolean;
};

const NATIVE_CANDLES: ChartTypeDrawing = {
  native: "candles",
  mainSeries: false,
};
const MAIN_SERIES: ChartTypeDrawing = { native: "none", mainSeries: true };

/**
 * How `chartType` is drawn with these settings. The native line follows a field of
 * the bar with a solid line only; another price source or line style is painted by the main
 * series, as are the types klinecharts has no style for.
 */
export function chartTypeDrawing(
  chartType: ChartType,
  styles: ChartTypeStyles
): ChartTypeDrawing {
  switch (chartType) {
    case "candles":
    case "heikin_ashi":
    case "renko":
    case "line_break":
      return NATIVE_CANDLES;
    case "hollow_candles":
      return { native: "hollow_candles", mainSeries: false };
    case "line": {
      const { priceSource, lineStyle } = styles.line;
      return isBarPriceSource(priceSource) && lineStyle === "solid"
        ? { native: "line", mainSeries: false }
        : MAIN_SERIES;
    }
    case "area":
      return isBarPriceSource(styles.area.priceSource)
        ? { native: "area", mainSeries: false }
        : MAIN_SERIES;
    case "session_volume_profile":
      // Candles, with the session profiles painted over them.
      return { native: "candles", mainSeries: true };
    case "bars":
    case "volume_candles":
    case "line_with_markers":
    case "step_line":
    case "hlc_area":
    case "baseline":
    case "columns":
    case "high_low":
    case "volume_footprint":
    case "tpo":
    case "kagi":
    case "point_and_figure":
      return MAIN_SERIES;
  }
}

/** The area fields a chart type sets on `candle.area`. */
export type ChartTypeAreaStyle = {
  lineSize: number;
  lineColor: string;
  smooth: boolean;
  /** The bar field the native line or area follows. */
  value: string;
  backgroundColor: GradientColor[];
  /** The pulsing mark on the last bar of the area type. */
  point: { show: boolean; color: string; rippleColor: string };
};

/**
 * Every candle style field a chart type sets. `setStyles` merges, so each type sets all of
 * them: switching types never keeps a value of the previous type.
 */
export type ChartTypeCandleStyle = {
  type: CandleType;
  bar: { compareRule: CandleColorCompareRule };
  area: ChartTypeAreaStyle;
};

/**
 * The bar field no bar has: the native area follows it while the main series paints the type,
 * so the native series draws nothing and leaves the price range to the main series.
 */
export const MAIN_SERIES_AREA_VALUE = "ltxMainSeries";

/** Line width of the line and area types (klinecharts' area default). */
const AREA_LINE_SIZE = 2;

/** Opacity of the area fill at its bottom and top (klinecharts' area default). */
const AREA_FILL_ALPHA = { bottom: 0.01, top: 0.2 } as const;

/** Opacity of the ripple around the last-bar point (klinecharts' area default). */
const POINT_RIPPLE_ALPHA = 0.3;

const TRANSPARENT = "rgba(0, 0, 0, 0)";

function hexChannel(hex: string): number {
  return Number.parseInt(hex.length === 1 ? hex + hex : hex, 16);
}

function parseHex(color: string): Rgb | null {
  const match = /^#([0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})$/i.exec(color);
  const digits = match?.[1];
  if (digits === undefined) {
    return null;
  }
  const size = digits.length <= 4 ? 1 : 2;
  return {
    red: hexChannel(digits.slice(0, size)),
    green: hexChannel(digits.slice(size, 2 * size)),
    blue: hexChannel(digits.slice(2 * size, 3 * size)),
  };
}

function parseRgb(color: string): Rgb | null {
  const match =
    /^rgba?\(\s*(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)[\s,]+(\d+(?:\.\d+)?)\s*(?:[,/]\s*[\d.]+%?\s*)?\)$/i.exec(
      color
    );
  if (match === null) {
    return null;
  }
  const [, red, green, blue] = match;
  if (red === undefined || green === undefined || blue === undefined) {
    return null;
  }
  return { red: Number(red), green: Number(green), blue: Number(blue) };
}

/**
 * `color` at `alpha` as `rgba()`. Theme tokens are hex or `rgb()`; a computed background can
 * also be `oklch()`, `oklab()`, `lab()`, `lch()` or `color(srgb …)` (Tailwind v4 colours and
 * `color-mix()`). Any other colour uses the default theme primary, so the canvas gradient
 * always gets a colour it can parse.
 */
export function colorWithAlpha(color: string, alpha: number): string {
  const value = color.trim();
  const rgb = parseHex(value) ??
    parseRgb(value) ??
    colorFunctionToRgb(value) ??
    parseHex(DEFAULT_CHART_THEME.primary) ?? { red: 0, green: 0, blue: 0 };
  return `rgba(${rgb.red}, ${rgb.green}, ${rgb.blue}, ${alpha})`;
}

function areaStyle(
  theme: Pick<ChartTheme, "primary">,
  filled: boolean
): ChartTypeAreaStyle {
  return {
    lineSize: AREA_LINE_SIZE,
    lineColor: theme.primary,
    smooth: false,
    value: "close",
    backgroundColor: filled
      ? [
          {
            offset: 0,
            color: colorWithAlpha(theme.primary, AREA_FILL_ALPHA.bottom),
          },
          {
            offset: 1,
            color: colorWithAlpha(theme.primary, AREA_FILL_ALPHA.top),
          },
        ]
      : [
          { offset: 0, color: TRANSPARENT },
          { offset: 1, color: TRANSPARENT },
        ],
    point: {
      show: filled,
      color: theme.primary,
      rippleColor: colorWithAlpha(theme.primary, POINT_RIPPLE_ALPHA),
    },
  };
}

/** The area style of a type the main series paints: nothing drawn, no price range. */
function hiddenArea(): ChartTypeAreaStyle {
  return {
    lineSize: AREA_LINE_SIZE,
    lineColor: TRANSPARENT,
    smooth: false,
    value: MAIN_SERIES_AREA_VALUE,
    backgroundColor: [
      { offset: 0, color: TRANSPARENT },
      { offset: 1, color: TRANSPARENT },
    ],
    point: { show: false, color: TRANSPARENT, rippleColor: TRANSPARENT },
  };
}

/**
 * The candle style of a chart type in the theme's own candle colours, for
 * `chart.setStyles({ candle })` (`display/useChartDisplay.ts` until it applies
 * `chartTypeStyles` and mounts the main series). Heikin Ashi, Renko and Line break draw solid
 * candles: their bars are transformed by the data loader. A type the main series paints falls
 * back to the nearest native style here, so the chart never goes blank before the switch.
 */
export function chartTypeCandleStyle(
  chartType: ChartType,
  theme: Pick<ChartTheme, "primary">
): ChartTypeCandleStyle {
  // Candle types keep the area fields of the area type, so every type sets every field.
  const area = areaStyle(theme, true);
  switch (chartType) {
    case "candles":
    case "heikin_ashi":
    case "renko":
    case "line_break":
    case "session_volume_profile":
    case "volume_candles":
    case "high_low":
    case "volume_footprint":
    case "tpo":
      return {
        type: "candle_solid",
        bar: { compareRule: "current_open" },
        area,
      };
    case "hollow_candles":
      return {
        type: "candle_up_stroke",
        bar: { compareRule: "previous_close" },
        area,
      };
    case "bars":
      return { type: "ohlc", bar: { compareRule: "current_open" }, area };
    case "area":
    case "hlc_area":
    case "baseline":
      return { type: "area", bar: { compareRule: "current_open" }, area };
    case "line":
    case "line_with_markers":
    case "step_line":
    case "columns":
    case "kagi":
    case "point_and_figure":
      return {
        type: "area",
        bar: { compareRule: "current_open" },
        area: areaStyle(theme, false),
      };
  }
}

/** The candle style fragment of the chart type, for the style composer. */
export type ChartTypeStyleFragment = {
  candle: {
    type: CandleType;
    /**
     * Every colour field, so a merge never keeps one of the previous type; hollow candles
     * colour each bar with a callback.
     */
    bar: CandleBarColor | CandleBarColorCallback;
    area: ChartTypeAreaStyle;
  };
};

/** The candle colours a native candle type draws with (its Settings → Symbol fields). */
function nativeCandleStyle(
  chartType: ChartType,
  styles: ChartTypeStyles
): ChartCandleTypeStyle {
  switch (chartType) {
    case "hollow_candles":
      return styles.hollow_candles;
    case "heikin_ashi":
      return styles.heikin_ashi;
    case "volume_candles":
      return styles.volume_candles;
    case "renko": {
      const renko = styles.renko;
      return {
        colorByPreviousClose: false,
        body: { visible: true, up: renko.up, down: renko.down },
        borders: { visible: true, up: renko.borderUp, down: renko.borderDown },
        wick: { visible: renko.wicks, up: renko.wickUp, down: renko.wickDown },
      };
    }
    case "line_break": {
      const { up, down } = styles.line_break;
      return {
        colorByPreviousClose: false,
        body: { visible: true, up, down },
        borders: { visible: true, up, down },
        wick: { visible: false, up, down },
      };
    }
    case "candles":
    case "bars":
    case "line":
    case "line_with_markers":
    case "step_line":
    case "area":
    case "hlc_area":
    case "baseline":
    case "columns":
    case "high_low":
    case "volume_footprint":
    case "tpo":
    case "session_volume_profile":
    case "kagi":
    case "point_and_figure":
      return styles.candles;
  }
}

/** Resolved colours of one candle part, or transparent when the part is off. */
function partColors(
  visible: boolean,
  up: ChartColor,
  down: ChartColor,
  theme: ChartTheme
): { up: string; down: string } {
  return visible
    ? { up: resolveChartColor(up, theme), down: resolveChartColor(down, theme) }
    : { up: TRANSPARENT, down: TRANSPARENT };
}

/** The resolved up and down colours of a candle's body, border and wick. */
type CandleColors = {
  body: { up: string; down: string };
  border: { up: string; down: string };
  wick: { up: string; down: string };
};

/**
 * The native candle colours. Body off leaves the body empty; Borders off draws the border in
 * the body colour (so no border shows); Wick off hides the wick.
 */
function candleColors(
  style: ChartCandleTypeStyle,
  theme: ChartTheme
): CandleColors {
  const body = partColors(
    style.body.visible,
    style.body.up,
    style.body.down,
    theme
  );
  const border = style.borders.visible
    ? partColors(true, style.borders.up, style.borders.down, theme)
    : body;
  const wick = partColors(
    style.wick.visible,
    style.wick.up,
    style.wick.down,
    theme
  );
  return { body, border, wick };
}

/**
 * Candle colours by the bar's own open, or by the previous close with Color bars based on
 * previous close. A close equal to its reference is up, as TradingView draws it (unverified).
 */
function candleBarColor(
  style: ChartCandleTypeStyle,
  theme: ChartTheme
): CandleBarColor {
  const { body, border, wick } = candleColors(style, theme);
  return {
    compareRule: style.colorByPreviousClose ? "previous_close" : "current_open",
    upColor: body.up,
    downColor: body.down,
    noChangeColor: body.up,
    upBorderColor: border.up,
    downBorderColor: border.down,
    noChangeBorderColor: border.up,
    upWickColor: wick.up,
    downWickColor: wick.down,
    noChangeWickColor: wick.up,
  };
}

/**
 * TradingView's documented hollow candles: a bar is up (long colour) when its close is above the
 * previous close, otherwise down; the first bar compares with its own open. The candle type
 * draws the body hollow when close > open and filled otherwise.
 */
function hollowBarColor(
  style: ChartCandleTypeStyle,
  theme: ChartTheme
): CandleBarColorCallback {
  const { body, border, wick } = candleColors(style, theme);
  return ({ current, prev }) => {
    const up =
      current !== null && current.close > (prev?.close ?? current.open);
    return up
      ? { color: body.up, borderColor: border.up, wickColor: wick.up }
      : { color: body.down, borderColor: border.down, wickColor: wick.down };
  };
}

const HIDDEN_BAR_COLOR: CandleBarColor = {
  compareRule: "current_open",
  upColor: TRANSPARENT,
  downColor: TRANSPARENT,
  noChangeColor: TRANSPARENT,
  upBorderColor: TRANSPARENT,
  downBorderColor: TRANSPARENT,
  noChangeBorderColor: TRANSPARENT,
  upWickColor: TRANSPARENT,
  downWickColor: TRANSPARENT,
  noChangeWickColor: TRANSPARENT,
};

/**
 * The klinecharts candle type of a native candle type. Without a body the empty-body type is
 * used, so the wick never shows through the body; hollow candles are hollow when close > open.
 */
function nativeCandleType(
  native: "candles" | "hollow_candles",
  style: ChartCandleTypeStyle
): CandleType {
  if (!style.body.visible) {
    return "candle_stroke";
  }
  return native === "hollow_candles" ? "candle_up_stroke" : "candle_solid";
}

/**
 * The candle style fragment of `chartType` with its Settings → Symbol values in `theme`
 * colours. Native candles get their body, border and wick colours and TradingView's colour
 * rule; the native line and area follow their price source with their line and fill; a type
 * the main series paints gets an empty area. With `visible` off (the legend's eye) nothing of
 * the main series is drawn.
 */
export function chartTypeStyles(
  chartType: ChartType,
  styles: ChartTypeStyles,
  theme: ChartTheme,
  visible: boolean = true
): ChartTypeStyleFragment {
  const drawing = chartTypeDrawing(chartType, styles);
  const candleStyle = nativeCandleStyle(chartType, styles);
  const bar =
    !visible || drawing.native === "none"
      ? HIDDEN_BAR_COLOR
      : drawing.native === "hollow_candles"
        ? hollowBarColor(candleStyle, theme)
        : candleBarColor(candleStyle, theme);

  if (!visible) {
    return { candle: { type: "area", bar, area: hiddenArea() } };
  }

  switch (drawing.native) {
    case "candles":
    case "hollow_candles":
      return {
        candle: {
          type: nativeCandleType(drawing.native, candleStyle),
          bar,
          area: hiddenArea(),
        },
      };
    case "line": {
      const { line, priceSource } = styles.line;
      const color = resolveChartColor(line.color, theme);
      return {
        candle: {
          type: "area",
          bar,
          area: {
            ...hiddenArea(),
            lineSize: line.width,
            lineColor: color,
            value: priceSource,
          },
        },
      };
    }
    case "area": {
      const { line, priceSource, fillTop, fillBottom } = styles.area;
      const color = resolveChartColor(line.color, theme);
      return {
        candle: {
          type: "area",
          bar,
          area: {
            lineSize: line.width,
            lineColor: color,
            smooth: false,
            value: priceSource,
            backgroundColor: [
              { offset: 0, color: resolveChartColor(fillBottom, theme) },
              { offset: 1, color: resolveChartColor(fillTop, theme) },
            ],
            point: {
              show: true,
              color,
              rippleColor: colorWithAlpha(color, POINT_RIPPLE_ALPHA),
            },
          },
        },
      };
    }
    case "none":
      return { candle: { type: "area", bar, area: hiddenArea() } };
  }
}
