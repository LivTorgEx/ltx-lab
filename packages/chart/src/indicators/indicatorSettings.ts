// The model of the indicator settings dialog (`components/IndicatorSettingsDialog.tsx`): the
// Style tab's figures and fields, the chart styles of a stored indicator's Style values (the
// `styleOf` of `indicatorOperations`), and the dialog's live preview, Cancel and Ok.
import type {
  DeepPartial,
  Indicator,
  IndicatorCreate,
  IndicatorFigure,
  IndicatorFilter,
  IndicatorPolygonStyle,
  IndicatorStyle,
  Nullable,
  SmoothLineStyle,
} from "klinecharts";

import {
  paletteColor,
  resolveChartColor,
  themeColor,
} from "../display/chartColor";
import { readChartTheme, type ChartTheme } from "../display/chartTheme";
import { DEFAULT_INTERVAL_VISIBILITY } from "../drawings/drawingSettings";
import { drawingLineDash } from "../drawings/drawingStyles";
import { visibleOnAllIntervals } from "../drawings/intervalVisibility";
import {
  fieldColor,
  fieldFlag,
  fieldLineStyle,
  fieldNumber,
  type DrawingField,
} from "../drawings/settings/fieldTypes";
import type { IndicatorDefaults } from "../settings/indicatorLibraryStorage";
import {
  CHART_LINE_WIDTHS,
  type ChartLineStyle,
  type ChartLineWidth,
  type ChartSettingsIndicator,
  type IndicatorFigureStyle,
  type IndicatorFigureStyles,
  type IntervalVisibility,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import type { JsonObject } from "../types/client/json";
import {
  CANDLE_PANE_ID,
  syncIndicatorCompanion,
  type IndicatorOperations,
  type IndicatorStyleOf,
} from "./indicatorOperations";
import {
  indicatorIntervalVisibility,
  withIndicatorVisibility,
} from "./indicatorVisibility";

/** What the indicator settings read and change on the chart (a klinecharts `Chart` is one). */
export type IndicatorSettingsChart = {
  getIndicators: (
    filter?: IndicatorFilter
  ) => Pick<
    Indicator,
    "id" | "name" | "calcParams" | "visible" | "figures" | "styles"
  >[];
  createIndicator: (
    value: IndicatorCreate,
    isStack?: boolean
  ) => Nullable<string>;
  removeIndicator: (filter?: IndicatorFilter) => boolean;
  overrideIndicator: (override: IndicatorCreate) => boolean;
  getStyles: () => {
    indicator: Pick<IndicatorStyle, "lines" | "bars" | "circles">;
  };
  getDom: () => Nullable<HTMLElement>;
  /** Lays the chart out and draws it again (a change of styles alone draws nothing). */
  resize: () => void;
};

// ---------------------------------------------------------------------------------------------
// Figures
// ---------------------------------------------------------------------------------------------

/**
 * A figure of an indicator that the Style tab styles, with the klinecharts style it is drawn
 * with by default (the template's own styles, else the chart's indicator styles, taken in turn
 * by the figures of one type as klinecharts takes them).
 */
export type IndicatorStyleFigure =
  | { type: "line"; key: string; label: string; base: SmoothLineStyle }
  | {
      type: "bar" | "circle";
      key: string;
      label: string;
      base: IndicatorPolygonStyle;
    };

/** What a figure of a template looks like (its functions are not kept). */
type FigureLook = Pick<IndicatorFigure, "key" | "title" | "type">;

/** A template as a fresh indicator of it is: its calc params, figures and own styles. */
type TemplateLook = {
  calcParams: number[];
  figures: readonly FigureLook[];
  styles: Nullable<DeepPartial<IndicatorStyle>>;
};

/** The templates read so far, by name and number of calc params (`name|default` without). */
const templateLooks = new Map<string, TemplateLook>();

/** Id of the hidden indicator a template is read from. */
const PROBE_ID = "ltx_indicator_style_probe";

function lookKey(name: string, calcParams: readonly number[] | undefined) {
  return `${name}|${calcParams === undefined ? "default" : calcParams.length}`;
}

/** The finite numbers of `values` when every value is one, else `null`. */
export function numericParams(
  values: Indicator["calcParams"]
): number[] | null {
  const numbers = values.filter(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value)
  );
  return numbers.length === values.length ? numbers : null;
}

/**
 * The template `name` as a fresh indicator of it is (with `calcParams` when given), read once
 * from a hidden indicator on the price pane; `null` when the chart has no such template.
 */
function templateLook(
  chart: Pick<
    IndicatorSettingsChart,
    "createIndicator" | "getIndicators" | "removeIndicator"
  >,
  name: string,
  calcParams?: readonly number[]
): TemplateLook | null {
  const key = lookKey(name, calcParams);
  const known = templateLooks.get(key);
  if (known !== undefined) {
    return known;
  }
  const created = chart.createIndicator(
    {
      name,
      id: PROBE_ID,
      paneId: CANDLE_PANE_ID,
      visible: false,
      ...(calcParams === undefined ? {} : { calcParams: [...calcParams] }),
    },
    true
  );
  if (created === null) {
    return null;
  }
  const probe = chart.getIndicators({ id: PROBE_ID })[0];
  chart.removeIndicator({ id: PROBE_ID });
  if (probe === undefined) {
    return null;
  }
  const look: TemplateLook = {
    calcParams: numericParams(probe.calcParams) ?? [],
    figures: probe.figures.map(({ key, title, type }) => ({
      key,
      title,
      type,
    })),
    styles: probe.styles,
  };
  templateLooks.set(key, look);
  return look;
}

/** The stored calc params of `item` when they are numbers, else `undefined` (the template's). */
function storedParams(item: ChartSettingsIndicator): number[] | undefined {
  const { calcParams } = item.indicator;
  return calcParams === undefined
    ? undefined
    : (numericParams(calcParams) ?? undefined);
}

/**
 * The calc params of a new indicator of the template `name` (its template's defaults), or
 * `null` when the chart has no such template.
 */
export function templateCalcParams(
  chart: Pick<
    IndicatorSettingsChart,
    "createIndicator" | "getIndicators" | "removeIndicator"
  >,
  name: string
): number[] | null {
  const look = templateLook(chart, name);
  return look === null ? null : [...look.calcParams];
}

/** The element `index` of a list that klinecharts takes in turn, or `undefined` when empty. */
function inTurn<Item>(
  list: readonly Item[] | undefined,
  index: number
): Item | undefined {
  return list === undefined || list.length === 0
    ? undefined
    : list[index % list.length];
}

/** The template's own line `own` over the chart's line `base`. */
function lineOver(
  base: SmoothLineStyle,
  own: DeepPartial<SmoothLineStyle> | undefined
): SmoothLineStyle {
  return {
    style: own?.style ?? base.style,
    size: own?.size ?? base.size,
    color: own?.color ?? base.color,
    dashedValue: [...(own?.dashedValue ?? base.dashedValue)],
    smooth: own?.smooth ?? base.smooth,
  };
}

/** The template's own bar or circle `own` over the chart's `base`. */
function polygonOver(
  base: IndicatorPolygonStyle,
  own: DeepPartial<IndicatorPolygonStyle> | undefined
): IndicatorPolygonStyle {
  return {
    style: own?.style ?? base.style,
    borderStyle: own?.borderStyle ?? base.borderStyle,
    borderSize: own?.borderSize ?? base.borderSize,
    borderDashedValue: [...(own?.borderDashedValue ?? base.borderDashedValue)],
    upColor: own?.upColor ?? base.upColor,
    downColor: own?.downColor ?? base.downColor,
    noChangeColor: own?.noChangeColor ?? base.noChangeColor,
  };
}

/** The legend title of a figure without its ": " ("MA5: " → "MA5"), else its key. */
function figureLabel(figure: FigureLook): string {
  const title = (figure.title ?? "").replace(/:\s*$/, "").trim();
  return title === "" ? figure.key : title;
}

/**
 * The figures `figures` of an indicator with the template's own `styles`, each with the style
 * klinecharts draws it with by default: the figures of one type take that type's styles in
 * turn (`prepareIndicatorFigures`).
 */
function styleFigures(
  figures: readonly FigureLook[],
  own: Nullable<DeepPartial<IndicatorStyle>>,
  chart: Pick<IndicatorStyle, "lines" | "bars" | "circles">
): IndicatorStyleFigure[] {
  const counts = { line: 0, bar: 0, circle: 0 };
  return figures.flatMap((figure): IndicatorStyleFigure[] => {
    const label = figureLabel(figure);
    switch (figure.type) {
      case "line": {
        const index = counts.line++;
        const base = inTurn(chart.lines, index);
        return base === undefined
          ? []
          : [
              {
                type: "line",
                key: figure.key,
                label,
                base: lineOver(base, inTurn(own?.lines, index)),
              },
            ];
      }
      case "bar":
      case "circle": {
        const type = figure.type;
        const index = counts[type]++;
        const base = inTurn(type === "bar" ? chart.bars : chart.circles, index);
        return base === undefined
          ? []
          : [
              {
                type,
                key: figure.key,
                label,
                base: polygonOver(
                  base,
                  inTurn(type === "bar" ? own?.bars : own?.circles, index)
                ),
              },
            ];
      }
      default:
        return [];
    }
  });
}

/**
 * The Style tab figures of the stored indicator `item`: the figures of its indicator on the
 * chart (else of a hidden one with its calc params), styled as its template draws them.
 * `probe: false` reads only what the chart has or was read before (`null` when that is not
 * enough).
 */
export function indicatorStyleFigures(
  chart: IndicatorSettingsChart,
  item: ChartSettingsIndicator,
  probe: boolean = true
): IndicatorStyleFigure[] | null {
  const { name } = item.indicator;
  const calcParams = storedParams(item);
  const live = chart.getIndicators({ id: item.id })[0];
  const look = probe
    ? templateLook(chart, name, calcParams)
    : (templateLooks.get(lookKey(name, calcParams)) ?? null);
  if (look === null) {
    return null;
  }
  return styleFigures(
    live?.figures ?? look.figures,
    look.styles,
    chart.getStyles().indicator
  );
}

// ---------------------------------------------------------------------------------------------
// Style values
// ---------------------------------------------------------------------------------------------

/** Fully transparent: a hidden figure draws nothing in it. */
const TRANSPARENT = "rgba(0, 0, 0, 0)";

/** Dashes of a hidden line: none, then a gap longer than any pane. */
const HIDDEN_DASH = [0, 1_000_000];

const HEX6 = /^#([0-9a-f]{6})$/i;
const HEX3 = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const HEX8 = /^#([0-9a-f]{6})([0-9a-f]{2})$/i;
const RGB =
  /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/]\s*([\d.]+)(%?)\s*)?\)$/i;

function channel(value: string | undefined): string | null {
  const number = Number(value);
  return value === undefined || !(number >= 0 && number <= 255)
    ? null
    : Math.round(number).toString(16).padStart(2, "0");
}

/** A klinecharts CSS colour as a chart colour (hex or `rgb()` / `rgba()`), else `null`. */
export function cssChartColor(css: string): ChartColor | null {
  const value = css.trim();
  const hex = HEX6.exec(value);
  if (hex !== null) {
    return paletteColor(value.toLowerCase());
  }
  const short = HEX3.exec(value);
  if (short !== null) {
    const [, red = "", green = "", blue = ""] = short;
    return paletteColor(
      `#${red}${red}${green}${green}${blue}${blue}`.toLowerCase()
    );
  }
  const long = HEX8.exec(value);
  if (long !== null) {
    const [, rgb = "", alpha = "ff"] = long;
    return paletteColor(
      `#${rgb}`.toLowerCase(),
      Math.round((parseInt(alpha, 16) / 255) * 100) / 100
    );
  }
  const rgb = RGB.exec(value);
  if (rgb === null) {
    return null;
  }
  const [, red, green, blue, alpha, percent] = rgb;
  const channels = [channel(red), channel(green), channel(blue)];
  if (channels.some((part) => part === null)) {
    return null;
  }
  const opacity =
    alpha === undefined
      ? 1
      : Math.min(1, Math.max(0, Number(alpha) / (percent === "%" ? 100 : 1)));
  return paletteColor(`#${channels.join("")}`, opacity);
}

/** The colour of a CSS colour, else the theme's foreground. */
function figureColor(css: string): ChartColor {
  return cssChartColor(css) ?? themeColor("foreground");
}

/** The Style tab width closest to `size`. */
function lineWidth(size: number): ChartLineWidth {
  const rounded = Math.round(size);
  return (
    CHART_LINE_WIDTHS.find((width) => width === rounded) ??
    (rounded > 4 ? 4 : 1)
  );
}

/** The Style tab line style of a klinecharts line: a dash as long as the width is dotted. */
function lineStyleOf(line: SmoothLineStyle): ChartLineStyle {
  if (line.style !== "dashed") {
    return "solid";
  }
  const [dash] = line.dashedValue;
  return dash !== undefined && dash <= line.size ? "dotted" : "dashed";
}

/** What the Style tab shows for a figure that has no stored style: its template's style. */
export function figureDefaultStyle(
  figure: IndicatorStyleFigure
): IndicatorFigureStyle {
  switch (figure.type) {
    case "line":
      return {
        color: figureColor(figure.base.color),
        width: lineWidth(figure.base.size),
        lineStyle: lineStyleOf(figure.base),
        visible: true,
      };
    case "bar":
    case "circle":
      return {
        color: figureColor(figure.base.noChangeColor),
        width: 1,
        lineStyle: "solid",
        visible: true,
      };
  }
}

function sameColor(left: ChartColor, right: ChartColor): boolean {
  if (left.opacity !== right.opacity) {
    return false;
  }
  switch (left.kind) {
    case "theme":
      return right.kind === "theme" && left.token === right.token;
    case "palette":
      return (
        right.kind === "palette" &&
        left.hex.toLowerCase() === right.hex.toLowerCase()
      );
  }
}

function sameFigureStyle(
  left: IndicatorFigureStyle,
  right: IndicatorFigureStyle
): boolean {
  return (
    sameColor(left.color, right.color) &&
    left.width === right.width &&
    left.lineStyle === right.lineStyle &&
    left.visible === right.visible
  );
}

/** The style of `figure` in `style`, else its template's. */
function figureStyle(
  figure: IndicatorStyleFigure,
  style: IndicatorFigureStyles | undefined
): IndicatorFigureStyle {
  return style?.[figure.key] ?? figureDefaultStyle(figure);
}

/**
 * The Style tab fields: a line's checkbox, colour, width and style; a bar's or a circle's
 * checkbox and colour (TradingView's plot rows).
 */
export function indicatorStyleFields(
  figures: readonly IndicatorStyleFigure[]
): DrawingField[] {
  return figures.map((figure): DrawingField => {
    switch (figure.type) {
      case "line":
        return {
          kind: "stroke",
          shape: "toggled",
          path: [figure.key],
          label: figure.label,
        };
      case "bar":
      case "circle":
        return {
          kind: "fill",
          shape: "color",
          path: [figure.key],
          label: figure.label,
        };
    }
  });
}

/** The Style tab values of `style` (a figure without one shows its template's style). */
export function indicatorStyleValues(
  figures: readonly IndicatorStyleFigure[],
  style: IndicatorFigureStyles | undefined
): JsonObject {
  const values: JsonObject = {};
  figures.forEach((figure) => {
    const current = figureStyle(figure, style);
    switch (figure.type) {
      case "line":
        values[figure.key] = {
          visible: current.visible,
          stroke: {
            color: current.color,
            width: current.width,
            style: current.lineStyle,
          },
        };
        break;
      case "bar":
      case "circle":
        values[figure.key] = { visible: current.visible, color: current.color };
        break;
    }
  });
  return values;
}

/**
 * The stored Style of the Style tab `values`: the figures whose style differs from their
 * template's. Stored styles of figures the indicator does not draw now are kept.
 */
export function indicatorStyleOfValues(
  figures: readonly IndicatorStyleFigure[],
  values: JsonObject,
  previous: IndicatorFigureStyles | undefined
): IndicatorFigureStyles {
  const keys = new Set(figures.map(({ key }) => key));
  const style: IndicatorFigureStyles = {};
  Object.entries(previous ?? {}).forEach(([key, stored]) => {
    if (!keys.has(key)) {
      style[key] = stored;
    }
  });
  figures.forEach((figure) => {
    const fallback = figureStyle(figure, previous);
    const stroke =
      figure.type === "line" ? [figure.key, "stroke"] : [figure.key];
    const width = fieldNumber(values, [figure.key, "stroke", "width"]);
    const next: IndicatorFigureStyle = {
      color: fieldColor(values, [...stroke, "color"]) ?? fallback.color,
      width:
        figure.type === "line"
          ? (CHART_LINE_WIDTHS.find((entry) => entry === width) ??
            fallback.width)
          : fallback.width,
      lineStyle:
        figure.type === "line"
          ? (fieldLineStyle(values, [figure.key, "stroke", "style"]) ??
            fallback.lineStyle)
          : fallback.lineStyle,
      visible: fieldFlag(values, [figure.key, "visible"]) ?? fallback.visible,
    };
    if (!sameFigureStyle(next, figureDefaultStyle(figure))) {
      style[figure.key] = next;
    }
  });
  return style;
}

function chartLine(
  base: SmoothLineStyle,
  style: IndicatorFigureStyle | undefined,
  theme: ChartTheme
): SmoothLineStyle {
  if (style === undefined) {
    return { ...base, dashedValue: [...base.dashedValue] };
  }
  if (!style.visible) {
    return {
      ...base,
      color: TRANSPARENT,
      style: "dashed",
      dashedValue: [...HIDDEN_DASH],
    };
  }
  return {
    ...base,
    color: resolveChartColor(style.color, theme),
    size: style.width,
    style: style.lineStyle === "solid" ? "solid" : "dashed",
    dashedValue:
      style.lineStyle === "solid"
        ? [...base.dashedValue]
        : drawingLineDash(style.lineStyle, style.width),
  };
}

function chartPolygon(
  base: IndicatorPolygonStyle,
  style: IndicatorFigureStyle | undefined,
  theme: ChartTheme
): IndicatorPolygonStyle {
  if (style === undefined) {
    return { ...base, borderDashedValue: [...base.borderDashedValue] };
  }
  if (!style.visible) {
    return {
      ...base,
      style: "stroke",
      borderSize: 0,
      borderDashedValue: [...base.borderDashedValue],
      upColor: TRANSPARENT,
      downColor: TRANSPARENT,
      noChangeColor: TRANSPARENT,
    };
  }
  const color = resolveChartColor(style.color, theme);
  return {
    ...base,
    borderDashedValue: [...base.borderDashedValue],
    upColor: color,
    downColor: color,
    noChangeColor: color,
  };
}

/**
 * The klinecharts styles of the Style values `style` on `figures`: one full style for every
 * line, bar and circle in their order, so the styles of a figure whose stored style was
 * removed go back to its template's.
 */
export function indicatorChartStyles(
  figures: readonly IndicatorStyleFigure[],
  style: IndicatorFigureStyles | undefined,
  theme: ChartTheme
): Pick<IndicatorCreate, "styles"> {
  const lines: SmoothLineStyle[] = [];
  const bars: IndicatorPolygonStyle[] = [];
  const circles: IndicatorPolygonStyle[] = [];
  figures.forEach((figure) => {
    const stored = style?.[figure.key];
    switch (figure.type) {
      case "line":
        lines.push(chartLine(figure.base, stored, theme));
        break;
      case "bar":
        bars.push(chartPolygon(figure.base, stored, theme));
        break;
      case "circle":
        circles.push(chartPolygon(figure.base, stored, theme));
        break;
    }
  });
  if (lines.length === 0 && bars.length === 0 && circles.length === 0) {
    return {};
  }
  return {
    styles: {
      ...(lines.length === 0 ? {} : { lines }),
      ...(bars.length === 0 ? {} : { bars }),
      ...(circles.length === 0 ? {} : { circles }),
    },
  };
}

function hasStyle(style: IndicatorFigureStyles | undefined): boolean {
  return style !== undefined && Object.keys(style).length > 0;
}

/**
 * The `styleOf` of `indicatorOperations` on `chart`: the chart styles of a stored indicator's
 * Style values. An indicator without them keeps its template's styles; once its figures are
 * known (the settings dialog read them), every figure's style is set, so an undo or Cancel puts
 * the template's style back.
 */
export function indicatorStyleOf(
  chart: IndicatorSettingsChart
): IndicatorStyleOf {
  return (item) => {
    const figures = indicatorStyleFigures(chart, item, hasStyle(item.style));
    return figures === null
      ? {}
      : indicatorChartStyles(
          figures,
          item.style,
          readChartTheme(chart.getDom())
        );
  };
}

// ---------------------------------------------------------------------------------------------
// The dialog
// ---------------------------------------------------------------------------------------------

/** What the dialog edits: the inputs, the Style values and the Visibility. */
export type IndicatorSettingsDraft = {
  calcParams: number[];
  style: IndicatorFigureStyles;
  visibility: IntervalVisibility;
};

/** The dialog's values of the stored `item` (`calcParams`: those on the chart without stored). */
export function indicatorSettingsDraft(
  item: ChartSettingsIndicator,
  calcParams: readonly number[] = []
): IndicatorSettingsDraft {
  return {
    calcParams: [...(storedParams(item) ?? calcParams)],
    style: { ...(item.style ?? {}) },
    visibility: indicatorIntervalVisibility(item),
  };
}

/**
 * `item` with the dialog's values: its calc params, the Style values (none stored when every
 * figure has its template's) and the Visibility (none stored on every interval).
 */
export function withIndicatorSettings(
  item: ChartSettingsIndicator,
  draft: IndicatorSettingsDraft
): ChartSettingsIndicator {
  const { style: _previous, ...rest } = withIndicatorVisibility(
    item,
    draft.visibility
  );
  const keepParams =
    item.indicator.calcParams !== undefined || draft.calcParams.length > 0;
  return {
    ...rest,
    indicator: keepParams
      ? { ...item.indicator, calcParams: [...draft.calcParams] }
      : { ...item.indicator },
    ...(hasStyle(draft.style) ? { style: { ...draft.style } } : {}),
  };
}

/** What Save as default keeps of the dialog's values (no Style or Visibility at defaults). */
export function indicatorDefaultsOfDraft(
  draft: IndicatorSettingsDraft
): IndicatorDefaults {
  return {
    calcParams: [...draft.calcParams],
    ...(hasStyle(draft.style) ? { style: { ...draft.style } } : {}),
    ...(visibleOnAllIntervals(draft.visibility)
      ? {}
      : { visibility: draft.visibility }),
  };
}

/**
 * The dialog's values after Reset settings: the saved defaults of the template, else the
 * template's own (`calcParams`, every figure in its template style, every interval).
 */
export function indicatorSettingsDraftOfDefaults(
  saved: IndicatorDefaults | null,
  calcParams: readonly number[]
): IndicatorSettingsDraft {
  return {
    calcParams: [...(saved?.calcParams ?? calcParams)],
    style: { ...(saved?.style ?? {}) },
    visibility: saved?.visibility ?? DEFAULT_INTERVAL_VISIBILITY,
  };
}

/** A comparable form of a stored indicator's dialog values (style keys sorted). */
function settingsKey(item: ChartSettingsIndicator): string {
  const style = item.style ?? {};
  return JSON.stringify([
    item.indicator.calcParams ?? [],
    Object.keys(style)
      .sort()
      .map((key) => [key, style[key]]),
    item.visibility ?? null,
  ]);
}

/** Whether the dialog's values change the stored `item`. */
export function indicatorSettingsChanged(
  item: ChartSettingsIndicator,
  draft: IndicatorSettingsDraft
): boolean {
  return settingsKey(withIndicatorSettings(item, draft)) !== settingsKey(item);
}

export type IndicatorSettingsSessionOptions = {
  chart: IndicatorSettingsChart;
  /** The stored indicator when the dialog opened. */
  item: ChartSettingsIndicator;
  /** The operations Ok goes through (one undo entry); their `styleOf` is `indicatorStyleOf`. */
  operations: Pick<IndicatorOperations, "update" | "applyVisibility">;
  /** The undo label of Ok. */
  label: string;
  /** Whether the chart draws a stored indicator now (Hide indicators and its Visibility). */
  shown: (item: ChartSettingsIndicator) => boolean;
};

/** The dialog on the chart: live preview of its values, Cancel and Ok. */
export type IndicatorSettingsSession = {
  /** The Style tab figures with the calc params of `draft`. */
  figures: (draft: IndicatorSettingsDraft) => IndicatorStyleFigure[];
  /** Draws the indicator with `draft` (not stored, no undo entry). */
  preview: (draft: IndicatorSettingsDraft) => void;
  /** Draws the indicator as it was when the dialog opened. */
  cancel: () => void;
  /** Stores `draft` in one undo entry; `false` when it changes nothing (nothing is stored). */
  commit: (draft: IndicatorSettingsDraft) => boolean;
};

export function indicatorSettingsSession({
  chart,
  item,
  operations,
  label,
  shown,
}: IndicatorSettingsSessionOptions): IndicatorSettingsSession {
  const live = chart.getIndicators({ id: item.id })[0];
  const opened = {
    calcParams: live === undefined ? null : numericParams(live.calcParams),
    visible: live?.visible ?? item.indicator.visible !== false,
  };
  // An indicator stored without calc params has its template's: Ok compares with those.
  const compared: ChartSettingsIndicator =
    item.indicator.calcParams === undefined && opened.calcParams !== null
      ? {
          ...item,
          indicator: { ...item.indicator, calcParams: opened.calcParams },
        }
      : item;
  let previewed = false;

  const figuresOf = (next: ChartSettingsIndicator) =>
    indicatorStyleFigures(chart, next) ?? [];

  const draw = (
    next: ChartSettingsIndicator,
    calcParams: readonly number[] | null,
    visible: boolean
  ) => {
    if (live === undefined) {
      return;
    }
    const theme = readChartTheme(chart.getDom());
    // Calc params first: a template whose figures follow them builds its new figures.
    chart.overrideIndicator({
      id: item.id,
      name: item.indicator.name,
      ...(calcParams === null || calcParams.length === 0
        ? {}
        : { calcParams: [...calcParams] }),
      visible,
    });
    // A companion (Seasonality's projection) previews the same inputs and visibility.
    syncIndicatorCompanion(chart, item.id);
    chart.overrideIndicator({
      id: item.id,
      name: item.indicator.name,
      ...indicatorChartStyles(figuresOf(next), next.style, theme),
    });
    chart.resize();
  };

  return {
    figures: (draft) => figuresOf(withIndicatorSettings(item, draft)),
    preview: (draft) => {
      const next = withIndicatorSettings(item, draft);
      previewed = true;
      draw(
        next,
        draft.calcParams,
        next.indicator.visible !== false && shown(next)
      );
    },
    cancel: () => {
      if (previewed) {
        previewed = false;
        draw(item, opened.calcParams, opened.visible);
      }
    },
    commit: (draft) => {
      if (!indicatorSettingsChanged(compared, draft)) {
        if (previewed) {
          previewed = false;
          draw(item, opened.calcParams, opened.visible);
        }
        return false;
      }
      previewed = false;
      if (!operations.update(withIndicatorSettings(item, draft), label)) {
        draw(item, opened.calcParams, opened.visible);
        return false;
      }
      // Ok stores the indicator's own Hide; the interval and Hide indicators decide again.
      operations.applyVisibility(shown);
      return true;
    },
  };
}
