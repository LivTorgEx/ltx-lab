import { useEffect, useMemo, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import type { Chart, Nullable } from "klinecharts";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { useKLineChartDataAdapter } from "../context/dataAdapterContext";
import { useMarketDecision } from "../context/marketDecision";
import { useSymbolKey } from "../context/symbolKey";
import { klinesQueryKey } from "../data/klineQuery";
import { realBarCount } from "../forecast/forecastData";
import {
  CANDLE_PANE_ID,
  paneSequence,
} from "../indicators/indicatorOperations";
import {
  MAIN_SERIES_INDICATOR_NAME,
  redrawMainSeries,
} from "../indicators/mainSeries";
import {
  PRICE_LEVEL_OVERLAY,
  type PriceLevelExtendData,
} from "../overlays/priceLevel";
import type { ChartSettingsScale } from "../types/client/chart";
import {
  figureWalkContext,
  indicatorFigureValues,
  indicatorLegendTitle,
} from "../utils/indicatorTooltip";
import { readChartTheme, type ChartTheme } from "./chartTheme";
import { isTimeBasedChartType } from "./chartType";
import { countdownUnavailableReason } from "./countdown";
import { useDisplayItem } from "./displayItemsContext";
import { barsOnScreen } from "./priceScale";
import { PREVIOUS_CLOSE_MAX_TIMEFRAME } from "./priceScaleMenuItems";
import {
  chartLastPriceLabel,
  formatAxisPrice,
  indicatorNameLevels,
  nextUtcDayStart,
  noOverlappingLabels,
  PRICE_LABEL_HEIGHT,
  previousCloseBarsParams,
  previousDayClose,
  priceLevelColor,
  priceLevels,
  separateLabels,
  setNoOverlappingLabels,
  utcDayStart,
  type FixedLabel,
  type IndicatorLastValue,
  type LabelSlot,
  type PriceLevel,
} from "./priceScaleLabels";
import { useChartViewRevision } from "./usePriceScaleAuto";

/** How long the previous day close is kept before it is asked again, ms. */
const DAILY_STALE_MS = 60_000;

/**
 * Overlay ids of the price levels: one per pane and level id, so an indicator moved to another
 * pane gets a new overlay there.
 */
const OVERLAY_PREFIX = "priceLevel_";

type Props = {
  /** Interval of the chart, seconds. */
  timeframe: number;
  /** Key the bars are loaded with (the market-data symbol); the chart's symbol key when missing. */
  dataSymbolKey?: string;
};

/** Whether any level of the Labels and Lines settings is on. */
function anyLevelOn(scale: ChartSettingsScale): boolean {
  const { labels, lines } = scale;
  return (
    labels.prevDayClose ||
    labels.highLow ||
    labels.bidAsk ||
    labels.indicatorNames ||
    lines.prevDayClose ||
    lines.highLow ||
    lines.bidAsk
  );
}

/**
 * Each indicator of the pane `paneId` on the pane's price axis (its first, default axis) at its
 * last value, for its name label: the price pane's indicators and those in a pane of their own.
 */
function indicatorLastValues(
  chart: Chart,
  paneId: string
): IndicatorLastValue[] {
  const paneAxis = chart.getYAxes({ paneId })[0];
  const context = figureWalkContext(chart);
  return chart
    .getIndicators({ paneId })
    .flatMap((indicator): IndicatorLastValue[] => {
      // Indicators on another axis (No scale, a scale of their own) are not on this axis, and
      // overlays draw axis labels only on a pane's default axis.
      if (
        !indicator.visible ||
        indicator.name === MAIN_SERIES_INDICATOR_NAME ||
        (indicator.yAxisId !== "" && indicator.yAxisId !== paneAxis?.id)
      ) {
        return [];
      }
      const last = indicator.result.length - 1;
      const value = indicatorFigureValues(indicator, last, context).find(
        (figure) => figure.value !== null
      );
      return value === undefined || value.value === null
        ? []
        : [
            {
              id: indicator.id,
              name: indicatorLegendTitle(indicator),
              value: value.value,
              color: value.color,
            },
          ];
    });
}

/** The pixel of `price` on the price axis of `paneId`; `null` when the chart has no such pane. */
function priceY(chart: Chart, paneId: string, price: number): number | null {
  const point = chart.convertToPixel({ value: price }, { paneId });
  return (Array.isArray(point) ? undefined : point.y) ?? null;
}

/**
 * klinecharts' last price label (with the symbol name and the countdown), which No overlapping
 * labels cannot move; `null` when it is not drawn.
 */
function lastPriceFixedLabel(chart: Chart, height: number): FixedLabel | null {
  return chartLastPriceLabel(
    chart,
    (price) => priceY(chart, CANDLE_PANE_ID, price),
    height
  );
}

/** One `priceLevel` overlay: the pane it is drawn in, its price and what it draws. */
type LevelOverlay = {
  paneId: string;
  price: number;
  data: PriceLevelExtendData;
};

/**
 * The overlay data of each level of the pane `paneId`, with the label offsets of No overlapping
 * labels (around klinecharts' last price label in the price pane). A label beside the axis
 * stays next to klinecharts' value label, which cannot move, and takes its text style, so the
 * two read as one label.
 */
function levelData(
  chart: Chart,
  paneId: string,
  levels: readonly PriceLevel[],
  noOverlap: boolean,
  theme: ChartTheme
): Map<string, LevelOverlay> {
  const height = chart.getSize(paneId, "main")?.height ?? 0;
  const valueText = chart.getStyles().indicator.lastValueMark.text;
  const labelled = levels.flatMap(
    (level, index): { index: number; slot: LabelSlot }[] =>
      level.label && level.place === "axis"
        ? [
            {
              index,
              slot: {
                y: priceY(chart, paneId, level.price) ?? 0,
                height: PRICE_LABEL_HEIGHT,
                // The high on the last price (a new high) stays above it.
                onFixed: level.kind === "high" ? "above" : "below",
              },
            },
          ]
        : []
  );
  const slots = labelled.map(({ slot }) => slot);
  const fixed =
    paneId === CANDLE_PANE_ID ? lastPriceFixedLabel(chart, height) : null;
  const centres = noOverlap
    ? separateLabels(slots, height, fixed)
    : slots.map(({ y }) => y);
  const offsets = new Map<number, number>();
  labelled.forEach(({ index, slot }, at) => {
    offsets.set(index, (centres[at] ?? slot.y) - slot.y);
  });
  return new Map(
    levels.map((level, index) => {
      const color = level.color ?? priceLevelColor(level.kind, theme);
      const beside = level.place === "beside_axis";
      return [
        `${OVERLAY_PREFIX}${paneId}_${level.id}`,
        {
          paneId,
          price: level.price,
          data: {
            text:
              level.text === ""
                ? formatAxisPrice(chart, level.price)
                : level.text,
            color,
            textColor: beside ? valueText.color : theme.background,
            fontFamily: beside ? valueText.family : theme.fontFamily,
            label: level.label,
            labelPlace: level.place,
            // Each label spans the axis. A name is narrower than the tick label on its row, and a
            // price, in the chart's font, is narrower than the tick label in klinecharts' axis
            // font, which also starts further from the pane.
            labelAcrossAxis: true,
            line: level.line,
            labelOffset: offsets.get(index) ?? 0,
            name: null,
          },
        },
      ];
    })
  );
}

/** Draws `next` with `priceLevel` overlays and removes the ones of `shown` it no longer has. */
function syncOverlays(
  chart: Chart,
  shown: Set<string>,
  next: ReadonlyMap<string, LevelOverlay>
) {
  shown.forEach((id) => {
    if (!next.has(id)) {
      chart.removeOverlay({ id });
      shown.delete(id);
    }
  });
  next.forEach(({ paneId, price, data }, id) => {
    const points = [{ value: price }];
    if (shown.has(id)) {
      chart.overrideOverlay({ id, points, extendData: data });
      return;
    }
    chart.createOverlay({
      name: PRICE_LEVEL_OVERLAY,
      id,
      paneId,
      lock: true,
      points,
      extendData: data,
    });
    shown.add(id);
  });
}

/** The real bars on screen (`barsOnScreen`): forecast candles are left out. */
function realBarsOnScreen(chart: Chart) {
  const list = chart.getDataList();
  const range = chart.getVisibleRange();
  return barsOnScreen(list, {
    realFrom: range.realFrom,
    realTo: Math.min(range.realTo, realBarCount(list)),
  });
}

/** The theme of `chart`'s element; the defaults before the chart exists. */
function useChartThemeOf(chart: Nullable<Chart>): ChartTheme {
  return useMemo(() => readChartTheme(chart?.getDom() ?? null), [chart]);
}

/** The open time (ms) of the current UTC day; it moves to the next day at 00:00 UTC. */
function useUtcDayStart(): number {
  const [day, setDay] = useState(() => utcDayStart(Date.now()));

  useEffect(() => {
    const next = nextUtcDayStart(day);
    const timer = window.setTimeout(
      () => setDay(next),
      Math.max(0, next - Date.now())
    );
    return () => window.clearTimeout(timer);
  }, [day]);

  return day;
}

/**
 * The price levels of the price-axis Labels and Lines menus: previous day close,
 * the visible range's high and low, bid and ask (the market-decision feed) in the price pane, and
 * each indicator's name at its last value in the pane it is drawn in, as `priceLevel` axis labels
 * and lines. No overlapping labels moves the labels it draws apart. It also registers the Display
 * rows Countdown and Y-axis, whose styles are part of the price-mark
 * fragment (`priceMarkStyles`), and gives No overlapping labels to the price-axis labels of the
 * chart's overlays (`setNoOverlappingLabels`).
 */
export function KLineChartPriceLevels({ timeframe, dataSymbolKey }: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const adapter = useKLineChartDataAdapter();
  const decision = useMarketDecision();
  const theme = useChartThemeOf(chart);
  const { scale, chartType } = settings;

  useDisplayItem(
    "countdown",
    countdownUnavailableReason(timeframe, isTimeBasedChartType(chartType))
  );
  useDisplayItem("y_axis");

  const loadKey = dataSymbolKey ?? symbolKey;
  const previousCloseOffered = timeframe < PREVIOUS_CLOSE_MAX_TIMEFRAME;
  const wantsPreviousClose =
    previousCloseOffered &&
    loadKey !== "" &&
    (scale.labels.prevDayClose || scale.lines.prevDayClose);
  const today = useUtcDayStart();
  const dailyParams = previousCloseBarsParams(today);
  const daily = useQuery({
    queryKey: klinesQueryKey(loadKey, dailyParams),
    queryFn: () => adapter.loadBars({ symbolKey: loadKey, ...dailyParams }),
    enabled: wantsPreviousClose,
    staleTime: DAILY_STALE_MS,
  });

  const active = chart !== null && anyLevelOn(scale);
  const revision = useChartViewRevision(chart, active);
  const shownRef = useRef(new Set<string>());

  const dailyBars = daily.data;
  const bid = decision?.order_book?.bid_price ?? null;
  const ask = decision?.order_book?.ask_price ?? null;
  const { labels, lines, noOverlap } = scale;

  // The price-axis labels overlays draw (`overlayAxisFixedLabel`) read No overlapping labels at
  // paint time; a change paints them again.
  useEffect(() => {
    if (chart === null || noOverlappingLabels(chart) === noOverlap) {
      return;
    }
    setNoOverlappingLabels(chart, noOverlap);
    redrawMainSeries(chart);
  }, [chart, noOverlap]);

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const shown = shownRef.current;
    const next = new Map<string, LevelOverlay>();
    if (active) {
      paneSequence(chart).forEach((paneId) => {
        const indicators = labels.indicatorNames
          ? indicatorLastValues(chart, paneId)
          : [];
        // The symbol's levels are in the price pane; another pane has its indicators' names.
        const levels =
          paneId === CANDLE_PANE_ID
            ? priceLevels({
                labels,
                lines,
                // The real bars on screen: forecast candles never set the High and Low
                // labels.
                visibleBars: realBarsOnScreen(chart),
                previousClose:
                  wantsPreviousClose && dailyBars !== undefined
                    ? previousDayClose(dailyBars, Date.now())
                    : null,
                bid,
                ask,
                indicators,
              })
            : indicatorNameLevels(labels, indicators);
        levelData(chart, paneId, levels, noOverlap, theme).forEach(
          (overlay, id) => next.set(id, overlay)
        );
      });
    }
    syncOverlays(chart, shown, next);
  }, [
    chart,
    active,
    revision,
    labels,
    lines,
    noOverlap,
    wantsPreviousClose,
    dailyBars,
    bid,
    ask,
    theme,
  ]);

  useEffect(() => {
    if (chart === null) {
      return;
    }
    const shown = shownRef.current;
    return () => {
      shown.forEach((id) => chart.removeOverlay({ id }));
      shown.clear();
    };
  }, [chart]);

  return null;
}
