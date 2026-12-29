import type {
  BarSpace,
  Chart,
  Indicator,
  IndicatorCreateTooltipDataSourceParams,
  IndicatorFigure,
  IndicatorStyle,
  IndicatorTooltipData,
  TooltipLegend,
} from "klinecharts";

import {
  indicatorInputText,
  indicatorInputs,
} from "../indicators/indicatorInputs";

/** One titled figure of an indicator at one bar: what the legend and the canvas tooltip show. */
export type IndicatorFigureValue = {
  /** The figure's key in the indicator's result rows. */
  key: string;
  /** The figure's title in the template, for example `"MA5: "`. */
  title: string;
  /** The value at the bar; `null` when the bar has none. */
  value: number | null;
  /** The value as the chart writes it, or the default text without a value. */
  text: string;
  /** The colour the figure is drawn in at the bar. */
  color: string;
};

/**
 * What the figure walk reads from the chart: its indicator styles, its bar space (figure
 * style callbacks get it) and how it writes a value.
 */
export type FigureWalkContext = {
  styles: IndicatorStyle;
  barSpace: BarSpace;
  /** The text of `value` as the chart writes the values of `indicator`. */
  formatValue: (
    value: number,
    indicator: Pick<Indicator, "precision" | "shouldFormatBigNumber">
  ) => string;
};

/**
 * The walk context of `chart`: values are written as klinecharts writes indicator values
 * (precision, big numbers, thousands separator, then the decimal fold).
 */
export function figureWalkContext(
  chart: Pick<
    Chart,
    | "getStyles"
    | "getBarSpace"
    | "getFormatter"
    | "getThousandsSeparator"
    | "getDecimalFold"
  >
): FigureWalkContext {
  const formatter = chart.getFormatter();
  const thousands = chart.getThousandsSeparator();
  const decimalFold = chart.getDecimalFold();
  return {
    styles: chart.getStyles().indicator,
    barSpace: chart.getBarSpace(),
    formatValue: (value, { precision, shouldFormatBigNumber }) => {
      // klinecharts' `utils.formatPrecision` of a number.
      const fixed = value.toFixed(precision);
      const text = shouldFormatBigNumber
        ? formatter.formatBigNumber(fixed)
        : fixed;
      return decimalFold.format(thousands.format(text));
    },
  };
}

/** The value of `key` in an indicator result row when it is a finite number. */
export function rowNumber(row: object, key: string): number | null {
  const entry = Object.entries(row).find(([name]) => name === key);
  const value = entry === undefined ? undefined : entry[1];
  return typeof value === "number" && Number.isFinite(value) ? value : null;
}

/** The colour of `entries[index]` (cycled), if any. */
function cycledColor(
  entries: ReadonlyArray<{ color?: string } | undefined> | undefined,
  index: number
): string | undefined {
  if (entries === undefined || entries.length === 0) {
    return undefined;
  }
  return entries[index % entries.length]?.color;
}

/** The colour of a bar or circle style (cycled): its no-change colour, as klinecharts uses. */
function cycledNoChangeColor(
  entries: ReadonlyArray<{ noChangeColor?: string } | undefined> | undefined,
  index: number
): string | undefined {
  if (entries === undefined || entries.length === 0) {
    return undefined;
  }
  return entries[index % entries.length]?.noChangeColor;
}

/**
 * The default colour of each figure, as klinecharts prepares it (`prepareIndicatorFigures`):
 * the figures of one type take that type's styles in turn, the indicator's own styles first.
 */
function figureDefaultColors<D>(
  indicator: Pick<Indicator<D>, "figures" | "styles">,
  styles: IndicatorStyle
): string[] {
  const own = indicator.styles;
  const counts = { line: 0, bar: 0, circle: 0, text: 0 };
  const fallback = styles.tooltip.legend.color;
  return indicator.figures.map((figure) => {
    switch (figure.type) {
      case "line": {
        const index = counts.line++;
        return (
          cycledColor(own?.lines, index) ??
          cycledColor(styles.lines, index) ??
          fallback
        );
      }
      case "bar": {
        const index = counts.bar++;
        return (
          cycledNoChangeColor(own?.bars, index) ??
          cycledNoChangeColor(styles.bars, index) ??
          fallback
        );
      }
      case "circle": {
        const index = counts.circle++;
        return (
          cycledNoChangeColor(own?.circles, index) ??
          cycledNoChangeColor(styles.circles, index) ??
          fallback
        );
      }
      case "text": {
        const index = counts.text++;
        return (
          cycledColor(own?.texts, index) ??
          cycledColor(styles.texts, index) ??
          fallback
        );
      }
      default:
        return fallback;
    }
  });
}

/** The colour a figure's own style callback gives at the bar, if any. */
function dynamicColor<D>(
  figure: IndicatorFigure<D>,
  indicator: Indicator<D>,
  dataIndex: number,
  context: FigureWalkContext
): string | undefined {
  const { result } = indicator;
  const styles = figure.styles?.({
    data: {
      prev: result[dataIndex - 1] ?? null,
      current: result[dataIndex] ?? null,
      next: result[dataIndex + 1] ?? null,
    },
    indicator,
    barSpace: context.barSpace,
    defaultStyles: context.styles,
  });
  const color = styles?.color;
  return typeof color === "string" ? color : undefined;
}

/**
 * The titled figures of `indicator` at bar `dataIndex` with their values and colours: one walk
 * for the legend (`legend/legendValues.ts`) and the canvas tooltip. A hidden indicator has
 * none, as klinecharts shows no values for it.
 */
export function indicatorFigureValues<D>(
  indicator: Indicator<D>,
  dataIndex: number,
  context: FigureWalkContext
): IndicatorFigureValue[] {
  if (!indicator.visible) {
    return [];
  }
  const defaults = figureDefaultColors(indicator, context.styles);
  const row = indicator.result[dataIndex];
  const { defaultValue } = context.styles.tooltip.legend;
  const values: IndicatorFigureValue[] = [];
  indicator.figures.forEach((figure, index) => {
    if (typeof figure.title !== "string") {
      return;
    }
    const value =
      typeof row === "object" && row !== null
        ? rowNumber(row, figure.key)
        : null;
    values.push({
      key: figure.key,
      title: figure.title,
      value,
      text:
        value === null ? defaultValue : context.formatValue(value, indicator),
      color:
        dynamicColor(figure, indicator, dataIndex, context) ??
        defaults[index] ??
        context.styles.tooltip.legend.color,
    });
  });
  return values;
}

/** Legend names that differ from the template's short name: TradingView's "Vol" row. */
const LEGEND_TITLES: ReadonlyMap<string, string> = new Map([["VOL", "Vol"]]);

/** The name the legend and the undo labels give an indicator. */
export function indicatorLegendTitle(
  indicator: Pick<Indicator, "name" | "shortName">
): string {
  return LEGEND_TITLES.get(indicator.name) ?? indicator.shortName;
}

/**
 * The inputs of an indicator as the legend writes them: its calc params, comma separated. A
 * choice input of the template (`indicators/indicatorInputs.ts`) reads as the option the
 * Inputs tab shows ("Number of rows", not its stored index 0). An input TradingView shows only
 * in the Data Window (`statusLine: false`, the Auto fib display inputs and levels) is left out.
 */
export function indicatorInputsText(
  indicator: Pick<Indicator, "name" | "calcParams">
): string {
  const inputs = indicatorInputs(indicator.name, indicator.calcParams.length);
  return indicator.calcParams
    .flatMap((param, index) => {
      const input = inputs[index];
      if (input?.statusLine === false) {
        return [];
      }
      return [
        typeof param === "number" && input !== undefined
          ? indicatorInputText(input, param)
          : param,
      ];
    })
    .join(", ");
}

/**
 * Tooltip of an indicator that is not part of the chart settings: name,
 * parameters and values, but no features, so it cannot be hidden, edited or
 * closed like a saved indicator. The values come from the figure walk the
 * legend uses, in the colours the figures are drawn in.
 */
export function readOnlyTooltipDataSource<D>({
  chart,
  indicator,
  crosshair,
}: IndicatorCreateTooltipDataSourceParams<D>): IndicatorTooltipData {
  const index = crosshair.dataIndex ?? indicator.result.length - 1;
  const legends = indicatorFigureValues(
    indicator,
    index,
    figureWalkContext(chart)
  ).map(
    ({ title, text, color }): TooltipLegend => ({
      title: { text: title, color },
      value: { text, color },
    })
  );
  const inputs = indicatorInputsText(indicator);
  return {
    name: indicator.shortName,
    calcParamsText: inputs === "" ? "" : `(${inputs})`,
    features: [],
    legends,
  };
}
