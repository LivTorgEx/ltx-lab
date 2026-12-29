import {
  registerIndicator,
  type Indicator,
  type IndicatorCreateTooltipDataSourceParams,
  type IndicatorTemplate,
  type IndicatorTooltipData,
  type KLineData,
} from "klinecharts";

import {
  compareBaseFromParams,
  compareSeries,
  type CompareBar,
  type CompareSeriesOptions,
  type CompareValue,
} from "../compare/compareSeries";

/** Name of the compare indicator template. */
export const COMPARE_INDICATOR_NAME = "ltxCompare";

/** Indicator id of a compare symbol (exact key). */
export function compareIndicatorId(symbolKey: string): string {
  return `compare_${symbolKey}`;
}

/**
 * The calc of one compare symbol over the chart's bars. The compare bars are held by the
 * closure, not in `extendData` (klinecharts clones that on every override); the base comes
 * from `calcParams` `[from, to]` (bar times). A rebased series without a base draws nothing;
 * a series on its own scale or pane draws the compare's prices.
 */
export function compareCalc(
  bars: readonly CompareBar[],
  options: CompareSeriesOptions
): (dataList: KLineData[], indicator: Indicator) => CompareValue[] {
  return (dataList, indicator) =>
    compareSeries(
      dataList,
      bars,
      compareBaseFromParams(indicator.calcParams),
      options
    );
}

/** What a compare row reads at one bar: the compare's price and its change since the base bar. */
export type CompareResultValue = {
  price: number | null;
  percent: number | null;
};

const NO_RESULT: CompareResultValue = { price: null, percent: null };

function finiteOrNull(value: number): number | null {
  return Number.isFinite(value) ? value : null;
}

/** The compare's price and change at result `index` of a compare indicator. */
export function compareResultAt<D>(
  indicator: Pick<Indicator<D>, "result">,
  index: number
): CompareResultValue {
  const row = indicator.result[index];
  if (typeof row !== "object" || row === null) {
    return NO_RESULT;
  }
  return {
    price:
      "price" in row && typeof row.price === "number"
        ? finiteOrNull(row.price)
        : null,
    percent:
      "percent" in row && typeof row.percent === "number"
        ? finiteOrNull(row.percent)
        : null,
  };
}

/**
 * Tooltip of a compare: the symbol name and its price at the crosshair, in the line colour,
 * with no features, so it cannot be hidden, edited or closed outside the compare legend.
 * `pricePrecision` is the compare symbol's own (else the indicator's precision).
 */
export function compareTooltip(pricePrecision: number | undefined) {
  return function compareTooltipDataSource<D>({
    chart,
    indicator,
    crosshair,
  }: IndicatorCreateTooltipDataSourceParams<D>): IndicatorTooltipData {
    const styles = chart.getStyles().indicator;
    const color =
      indicator.styles?.lines?.[0]?.color ??
      styles.lines[0]?.color ??
      styles.tooltip.legend.color;
    const { price } = compareResultAt(
      indicator,
      crosshair.dataIndex ?? indicator.result.length - 1
    );
    return {
      name: indicator.shortName,
      calcParamsText: "",
      features: [],
      legends: [
        {
          title: { text: "", color },
          value: {
            text:
              price === null
                ? styles.tooltip.legend.defaultValue
                : price.toFixed(pricePrecision ?? indicator.precision),
            color,
          },
        },
      ],
    };
  };
}

/**
 * The template. Each compare symbol overrides `calc`, `calcParams`, `shortName`, the line
 * style, the precision and the tooltip; its pane and price scale come from its mode
 * (`compare/compareModes.ts`).
 */
const COMPARE_INDICATOR: IndicatorTemplate = {
  name: COMPARE_INDICATOR_NAME,
  shortName: "Compare",
  series: "price",
  figures: [{ key: "value", type: "line" }],
  calc: compareCalc([], { source: "close", rebase: true }),
  createTooltipDataSource: compareTooltip(undefined),
};

registerIndicator(COMPARE_INDICATOR);
