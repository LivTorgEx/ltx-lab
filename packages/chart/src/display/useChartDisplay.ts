import { useCallback, useEffect, useMemo, useRef } from "react";
import type { AxisRange, Chart } from "klinecharts";

import {
  CANDLE_PANE_ID,
  isNoScaleAxis,
  paneSequence,
} from "../indicators/indicatorOperations";
import type {
  ChartPriceScale,
  ChartSettingsScale,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import {
  mainPaneWidth,
  maxBarSpace,
  setMaxBarSpace,
} from "../navigation/timeScaleActions";
import type { ChartTheme } from "./chartTheme";
import { isTimeBasedChartType, isWideBarChartType } from "./chartType";
import { DEFAULT_CHART_TYPE_STYLES } from "./chartTypeSettings";
import { countdownShown } from "./countdown";
import { chartPriceTickLabels, effectivePriceScale } from "./priceScale";
import {
  applyPriceScaleChange,
  chartPriceScaleStore,
} from "./priceScaleMenuItems";
import { priceMarkExtendText } from "./priceScaleLabels";
import {
  lockRatioApplies,
  lockRatioOf,
  mirrorPriceScaleAuto,
  priceAxisOverride,
  priceScaleAutoFollower,
  type PriceAxisSpec,
} from "./priceScaleRange";
import { syncPriceSeriesAxes } from "./priceSeriesAxes";
import { DEFAULT_SCALE } from "./scaleSettings";
import { useMainSeries } from "./useMainSeries";
import {
  usePriceScaleAuto,
  type PriceScaleAutoView,
} from "./usePriceScaleAuto";
import "./axes";

/** What the chart draws its main series and its price axis with. */
export type ChartDisplay = {
  chartType: ChartType;
  priceScale: ChartPriceScale;
  /**
   * The symbol's own price precision, not Settings → Symbol → Precision: the Regular scale's
   * smallest span is one price step of it, so a coarser label precision does not flatten the bars.
   */
  pricePrecision: number;
  /** A same-% compare is drawn: the price axis shows percent whatever `priceScale` says. */
  compareActive: boolean;
  /** Settings → Symbol per chart type (`chartStyles`); the defaults when missing. */
  chartStyles?: ChartTypeStyles;
  /** The legend's eye of the symbol row; shown when missing. */
  mainSeriesVisible?: boolean;
  /** Display row "High and low marks" (`display.highLowMarks`); shown when missing. */
  highLowMarks?: boolean;
  /** Settings → Scales and lines, the price-axis menu (`scale`); the defaults when missing. */
  scale?: ChartSettingsScale;
  /** The chart interval, seconds: the countdown counts to its bar's close. No countdown without it. */
  timeframe?: number;
  /**
   * The chart's bars are live (realtime feed on, no bar replay running): once the last bar has
   * closed, the countdown goes on to the close of the bar now forming. Off when missing.
   */
  live?: boolean;
  /** The Symbol name label's text; the chart symbol's ticker when missing. */
  symbolName?: string;
  /**
   * Settings name of the chart: a drag on a locked axis stores the new lock ratio there, and the
   * price pane's Auto is stored there (`scale.auto`, Settings → Scales).
   */
  settingsName?: string;
  /**
   * The Settings dialog previews its draft (`scale` is the draft's): Auto follows the draft
   * without storing, so Cancel turns it back.
   */
  settingsPreview?: boolean;
  /** Exact key of the chart's symbol: a new symbol turns Auto on (part of `resetKey`). */
  symbolKey?: string;
  /**
   * Changes with the symbol, the interval and the data loader (klinecharts fits the data again
   * then, so Auto turns on). The symbol key, the chart type and the interval when missing.
   */
  resetKey?: string;
};

/** What the chart shows on its price axis. */
export type ChartDisplayState = {
  /** The scale in effect: a same-% compare forces percent. */
  scale: ChartPriceScale;
  /** Auto of the price axes, for the price-axis menu, the corner and the hotkeys. */
  auto: PriceScaleAutoView | null;
};

/**
 * Applies the chart type's main series with the in-pane high and low marks, its zoom
 * range (`maxBarSpace`), the price marks' texts (symbol name, countdown) and the price scale
 * (mode, Invert, Lock price to bar ratio, Scale price chart only, placement) to the chart, and
 * keeps Auto of its price axes. Heikin Ashi bars come from the data loader. The candle and
 * price-mark styles are the style composer's (`display/composeChartStyles.ts`).
 */
export function useChartDisplay(
  chart: Chart | null,
  display: ChartDisplay,
  theme: ChartTheme
): ChartDisplayState {
  const {
    chartType,
    priceScale,
    pricePrecision,
    compareActive,
    chartStyles = DEFAULT_CHART_TYPE_STYLES,
    mainSeriesVisible = true,
    highLowMarks = true,
    scale: scaleSettings = DEFAULT_SCALE,
    timeframe,
    live = false,
    symbolName,
    settingsName,
    settingsPreview = false,
    symbolKey = "",
  } = display;
  const resetKey =
    display.resetKey ?? `${symbolKey}|${chartType}|${timeframe ?? ""}`;
  const scale = effectivePriceScale(priceScale, compareActive);
  const { invert, position, mainSeriesOnly, labels } = scaleSettings;
  const lockRatio = lockRatioApplies(scale) ? scaleSettings.lockRatio : null;
  const countdownTimeframe =
    timeframe !== undefined &&
    countdownShown(timeframe) &&
    isTimeBasedChartType(chartType)
      ? timeframe
      : null;

  // The latest values the axis callbacks read; set before the effects that use them.
  const stylesRef = useRef(chartStyles);
  useEffect(() => {
    stylesRef.current = chartStyles;
  }, [chartStyles]);
  // The price axis' spec as last applied: a drag on a locked axis re-applies it with the new ratio.
  const specRef = useRef<PriceAxisSpec | null>(null);

  // A drag or wheel on a locked price axis keeps the lock with the ratio it now shows.
  const onRangeSet = useCallback(
    (paneId: string, range: AxisRange): boolean => {
      const spec = specRef.current;
      if (
        chart === null ||
        paneId !== CANDLE_PANE_ID ||
        spec === null ||
        spec.lockRatio === null ||
        settingsName === undefined
      ) {
        return false;
      }
      const height = chart.getSize(CANDLE_PANE_ID, "main")?.height ?? 0;
      const ratio = lockRatioOf(range, height, chart.getBarSpace().bar);
      const axis = chart.getYAxes({ paneId: CANDLE_PANE_ID })[0];
      if (ratio === null || axis === undefined) {
        return false;
      }
      const store = chartPriceScaleStore(settingsName);
      store.write(
        applyPriceScaleChange(store.read(), {
          kind: "lock_ratio",
          lockRatio: ratio,
        })
      );
      // Locked again at the new ratio: klinecharts fits with it from now on.
      const locked: PriceAxisSpec = { ...spec, lockRatio: ratio };
      specRef.current = locked;
      chart.overrideYAxis(priceAxisOverride(locked, CANDLE_PANE_ID, axis.id));
      return true;
    },
    [chart, settingsName]
  );
  const auto = usePriceScaleAuto(chart, { resetKey, onRangeSet });
  const autoState = auto?.auto ?? null;

  // Settings → Scales → Auto: the price pane's Auto follows the settings' value (its preview,
  // Ok, Cancel and undo), and the chart's Auto is stored, so the dialog opens with it.
  const settingsAuto = scaleSettings.auto;
  const followAuto = useMemo(
    () =>
      autoState === null
        ? null
        : priceScaleAutoFollower(autoState, CANDLE_PANE_ID),
    [autoState]
  );
  useEffect(() => {
    followAuto?.(settingsAuto);
  }, [followAuto, settingsAuto]);
  useEffect(() => {
    if (autoState === null || settingsName === undefined || settingsPreview) {
      return;
    }
    const store = chartPriceScaleStore(settingsName);
    return mirrorPriceScaleAuto(autoState, CANDLE_PANE_ID, {
      read: () => store.read().scale.auto,
      write: (value) => {
        const current = store.read();
        store.write({ ...current, scale: { ...current.scale, auto: value } });
      },
    });
  }, [autoState, settingsName, settingsPreview]);

  useMainSeries(chart, {
    chartType,
    styles: chartStyles,
    theme,
    visible: mainSeriesVisible,
    highLowMarks,
  });

  // The zoom range: the Volume footprint zooms in until its cells show ("to see the cells
  // again, zoom in on the chart"), every other type stops at klinecharts' 50 px bars.
  const wideBars = isWideBarChartType(chartType);
  useEffect(() => {
    if (chart === null) {
      return;
    }
    const apply = () => {
      setMaxBarSpace(chart, maxBarSpace(wideBars, mainPaneWidth(chart)));
    };
    apply();
    if (!wideBars) {
      return;
    }
    // A new pane width reaches the visible range during klinecharts' layout, before the pane
    // has it, and a bar space set there needs another layout: the limit follows a frame later.
    let frame: number | null = null;
    const onVisibleRangeChange = () => {
      if (frame === null) {
        frame = requestAnimationFrame(() => {
          frame = null;
          apply();
        });
      }
    };
    chart.subscribeAction("onVisibleRangeChange", onVisibleRangeChange);
    return () => {
      chart.unsubscribeAction("onVisibleRangeChange", onVisibleRangeChange);
      if (frame !== null) {
        cancelAnimationFrame(frame);
      }
    };
  }, [chart, wideBars]);

  const symbolNameShown = labels.symbolName;
  useEffect(() => {
    if (chart === null) {
      return;
    }
    chart.setFormatter({
      formatExtendText: priceMarkExtendText({
        symbolName: () =>
          symbolNameShown
            ? (symbolName ?? chart.getSymbol()?.ticker ?? null)
            : null,
        countdownTimeframe: labels.countdown ? countdownTimeframe : null,
        live,
        now: Date.now,
      }),
    });
  }, [
    chart,
    symbolNameShown,
    symbolName,
    labels.countdown,
    countdownTimeframe,
    live,
  ]);

  // Scale price chart only fits the main series: its price source is part of the range.
  const seriesKey = mainSeriesOnly
    ? JSON.stringify(chartStyles[chartType])
    : "";
  useEffect(() => {
    if (chart === null) {
      return;
    }
    const axis = chart.getYAxes({ paneId: CANDLE_PANE_ID })[0];
    if (axis === undefined) {
      return;
    }
    const spec: PriceAxisSpec = {
      mode: scale,
      pricePrecision,
      invert,
      position,
      lockRatio,
      mainSeriesOnly,
      chartType,
      chartStyles: stylesRef.current,
      fixedRange: () => autoState?.fixedRange(CANDLE_PANE_ID) ?? null,
      shownPrices: () => autoState?.shownPrices() ?? null,
      tickLabels: () => chartPriceTickLabels(chart),
    };
    specRef.current = spec;
    chart.overrideYAxis(priceAxisOverride(spec, CANDLE_PANE_ID, axis.id));
    autoState?.axisOverridden(CANDLE_PANE_ID);
  }, [
    chart,
    autoState,
    scale,
    pricePrecision,
    invert,
    position,
    lockRatio,
    mainSeriesOnly,
    chartType,
    seriesKey,
  ]);

  // The other axes that show a price series (MACD's pane, an indicator moved to a pane or pinned
  // to another scale) fit it with the symbol's own price step too. klinecharts reports no
  // indicator changes, so they are checked after every render; an indicator change (stored, or
  // a backtest's read-only indicators) renders the chart. Only an axis whose series changed is
  // overridden.
  useEffect(() => {
    if (chart === null) {
      return;
    }
    syncPriceSeriesAxes(chart, {
      pricePrecision,
      tickLabels: () => chartPriceTickLabels(chart),
      isNoScaleAxis: (axisId) => isNoScaleAxis(chart, axisId),
    }).forEach((paneId) => autoState?.axisOverridden(paneId));
  });

  // Move scale: the other panes' price axes and the panes added later follow the price axis.
  useEffect(() => {
    if (chart === null) {
      return;
    }
    chart.setLayoutOptions({ yAxis: { position } });
    paneSequence(chart).forEach((paneId) => {
      const axis = chart.getYAxes({ paneId })[0];
      if (
        paneId !== CANDLE_PANE_ID &&
        axis !== undefined &&
        axis.position !== position
      ) {
        chart.overrideYAxis({ paneId, id: axis.id, position });
        autoState?.axisOverridden(paneId);
      }
    });
  }, [chart, autoState, position]);

  return { scale, auto };
}
