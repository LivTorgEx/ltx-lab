import {
  registerYAxis,
  type AxisCreateTicksCallback,
  type DomPosition,
  type Indicator,
  type IndicatorFilter,
  type Nullable,
  type PaneOptions,
  type YAxis,
  type YAxisFilter,
  type YAxisOverride,
} from "klinecharts";

import {
  CANDLE_PANE_ID,
  paneSequence,
} from "../indicators/indicatorOperations";
import {
  priceStepTicks,
  regularAxisName,
  regularAxisTemplate,
  type PriceTickLabels,
} from "./priceScale";

/** klinecharts' own y-axis template: every axis that names no other one has it. */
export const DEFAULT_AXIS_NAME = "normal";

/** What the sync reads of an indicator on the chart. */
export type PriceSeriesIndicator = Pick<
  Indicator,
  "yAxisId" | "series" | "precision"
>;

/** What the sync reads of a y axis, and carries over when its template changes. */
export type PriceSeriesAxis = Pick<
  YAxis,
  | "id"
  | "name"
  | "reverse"
  | "inside"
  | "position"
  | "scrollZoomEnabled"
  | "gap"
  | "createRange"
>;

/** The klinecharts calls the sync uses (a `Chart` is one). */
export type PriceSeriesAxesChart = {
  getPaneOptions: (id?: string) => Nullable<PaneOptions> | PaneOptions[];
  getIndicators: (filter?: IndicatorFilter) => readonly PriceSeriesIndicator[];
  getYAxes: (filter: YAxisFilter) => readonly PriceSeriesAxis[];
  /** With `"yAxis"`: the element of the pane's first axis' scale, `null` while it has none. */
  getDom: (paneId: string, position?: DomPosition) => Nullable<object>;
  overrideYAxis: (axis: YAxisOverride) => void;
};

/** Options of `syncPriceSeriesAxes`. */
export type PriceSeriesAxesOptions = {
  /**
   * The symbol's own price precision, not Settings → Symbol → Precision: one price step of it is
   * the smallest span of an axis that shows a price series (`regularAxisTemplate`).
   */
  pricePrecision: number;
  /** The chart's price labels (`chartPriceTickLabels`), read on every tick build. */
  tickLabels: () => PriceTickLabels;
  /** Whether `axisId` is a No-scale axis, which has no widget (`isNoScaleAxis`). */
  isNoScaleAxis: (axisId: string) => boolean;
};

/**
 * The template an axis takes, or `null` when it keeps its own. An axis that shows a price series
 * takes the Regular template of the symbol's own precision, and an axis of that template without
 * one goes back to klinecharts' own. Other templates (a compare's scale) are their owners'.
 */
export function priceSeriesAxisName(
  axisName: string,
  showsPriceSeries: boolean,
  pricePrecision: number
): string | null {
  const regular = regularAxisName(pricePrecision);
  if (axisName !== DEFAULT_AXIS_NAME && axisName !== regular) {
    return null;
  }
  const wanted = showsPriceSeries ? regular : DEFAULT_AXIS_NAME;
  return wanted === axisName ? null : wanted;
}

/**
 * Decimals of an axis' tick labels, as klinecharts writes them on an axis outside the main price
 * scale: the most of its indicators (a price series has Settings → Symbol → Precision).
 */
function axisTickPrecision(indicators: readonly PriceSeriesIndicator[]) {
  return indicators.reduce(
    (precision, indicator) => Math.max(precision, indicator.precision),
    0
  );
}

/**
 * Ticks of an axis that shows a price series: whole steps of its labels' decimals
 * (`priceStepTicks`), so no two labels repeat when the range is under 8 of those steps.
 */
function priceSeriesAxisTicks(
  chart: PriceSeriesAxesChart,
  paneId: string,
  axisId: string,
  tickLabels: () => PriceTickLabels
): AxisCreateTicksCallback {
  return ({ range, bounding, defaultTicks }) => {
    const reverse = chart.getYAxes({ paneId, id: axisId })[0]?.reverse ?? false;
    const precision = axisTickPrecision(
      chart
        .getIndicators({ paneId })
        .filter((indicator) => indicator.yAxisId === axisId)
    );
    return priceStepTicks(defaultTicks, range, bounding.height, reverse, {
      ...tickLabels(),
      precision,
    });
  };
}

/**
 * Gives every axis but the price axis the template its series need. klinecharts takes an axis'
 * smallest span from its indicators' precision and widens a flatter range by 4 of those spans on
 * each side. A price series (MACD, or an average moved to a pane or pinned to another scale) has
 * Settings → Symbol → Precision: with 0.0001 on a symbol of 6 decimals, the MACD pane, whose
 * values spanned 0.00002, became 0.0008 tall and its lines flat. Such an axis takes the Regular
 * template of the symbol's own precision, as the price axis does (`priceAxisOverride`), so it
 * fits its series whatever the labels show; its ticks are whole steps of the labels. A template
 * change rebuilds the axis and keeps none of its fields, so every field is passed again: Invert,
 * placement, gaps, the range Auto off keeps, and the scale's widget (none on a No-scale axis or
 * on a pane's own scale that no indicator uses). Returns the panes whose first axis changed:
 * klinecharts fits that axis again.
 */
export function syncPriceSeriesAxes(
  chart: PriceSeriesAxesChart,
  { pricePrecision, tickLabels, isNoScaleAxis }: PriceSeriesAxesOptions
): string[] {
  const changed: string[] = [];
  paneSequence(chart).forEach((paneId) => {
    const indicators = chart.getIndicators({ paneId });
    chart.getYAxes({ paneId }).forEach((axis, index) => {
      // The price axis has its scale mode's template (`priceAxisOverride`).
      if (paneId === CANDLE_PANE_ID && index === 0) {
        return;
      }
      const showsPriceSeries = indicators.some(
        (indicator) =>
          indicator.yAxisId === axis.id && indicator.series === "price"
      );
      const name = priceSeriesAxisName(
        axis.name,
        showsPriceSeries,
        pricePrecision
      );
      if (name === null) {
        return;
      }
      const needWidget =
        index === 0
          ? chart.getDom(paneId, "yAxis") !== null
          : !isNoScaleAxis(axis.id);
      if (showsPriceSeries) {
        registerYAxis(regularAxisTemplate(pricePrecision));
      }
      chart.overrideYAxis({
        paneId,
        id: axis.id,
        name,
        reverse: axis.reverse,
        inside: axis.inside,
        position: axis.position,
        scrollZoomEnabled: axis.scrollZoomEnabled,
        gap: { ...axis.gap },
        createRange: axis.createRange,
        needWidget,
        ...(showsPriceSeries
          ? {
              createTicks: priceSeriesAxisTicks(
                chart,
                paneId,
                axis.id,
                tickLabels
              ),
            }
          : {}),
      });
      if (index === 0) {
        changed.push(paneId);
      }
    });
  });
  return changed;
}
