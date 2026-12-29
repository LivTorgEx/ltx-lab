import { useEffect, useMemo, useRef } from "react";
import type { AxisPosition } from "klinecharts";

import { useChart } from "../context/chart";
import {
  COMPARE_INDICATOR_NAME,
  compareCalc,
  compareIndicatorId,
  compareTooltip,
} from "../indicators/compare";
import { keepExpandedPaneAfterEffects } from "../indicators/indicatorOperations";
import type { ChartSettingsCompare } from "../types/client/chart";
import type { SymbolType } from "../types/client/symbol";
import {
  comparePlacement,
  compareRebased,
  placeCompare,
  unplaceCompare,
} from "./compareModes";
import { compareInRange, type CompareRange } from "./compareSeries";
import { setCompareLineStatus, type CompareLineNote } from "./compareStatus";
import {
  compareDataKey,
  compareTarget,
  type CompareChartContext,
} from "./compareSymbols";
import { useCompareBars } from "./useCompareBars";

type Props = {
  /** The stored compare: symbol, mode, eye and price source. */
  item: ChartSettingsCompare;
  /** The compared symbol from the symbol list; `undefined` when the list does not have it. */
  symbol: SymbolType | undefined;
  /** The name of the line (its legend row's name). */
  label: string;
  /** The symbol list has loaded. */
  symbolsLoaded: boolean;
  /** Position in the compare list: picks the line colour from the library palette. */
  colorIndex: number;
  /** The chart's symbol, timeframe and chart type. */
  context: CompareChartContext;
  /** Side of the main price scale; a New price scale goes to the other side. */
  mainScalePosition: AxisPosition;
  range: CompareRange | null;
  timeEndLoader: number | undefined;
  realtime: boolean;
};

/**
 * The line of one compared symbol: its bars, its compare indicator at the place its mode
 * gives (the price pane's main scale rebased in percent, a new price scale of the price pane,
 * or a new pane), and the status its legend row shows. A hidden compare, the chart's own
 * symbol and a symbol the chart cannot draw (`compareTarget`) get no line. It renders nothing.
 */
export function CompareIndicator({
  item,
  symbol,
  label,
  symbolsLoaded,
  colorIndex,
  context,
  mainScalePosition,
  range,
  timeEndLoader,
  realtime,
}: Props) {
  const chart = useChart();
  const { symbolKey, mode, visible, priceSource } = item;
  const target = compareTarget(symbolKey, symbol, symbolsLoaded, context);
  const lineSymbol = target.kind === "line" && visible ? target.symbol : null;
  const pricePrecision = symbol?.price_precision;
  const { bars, status } = useCompareBars({
    dataKey: lineSymbol === null ? null : compareDataKey(lineSymbol),
    timeframe: context.timeframe,
    supportedTimeframes: lineSymbol?.supported_timeframes,
    span: range,
    timeEndLoader,
    realtime,
  });
  const rebase = compareRebased(mode);
  const calc = useMemo(
    () => compareCalc(bars, { source: priceSource, rebase }),
    [bars, priceSource, rebase]
  );
  const tooltip = useMemo(
    () => compareTooltip(pricePrecision),
    [pricePrecision]
  );
  const id = compareIndicatorId(symbolKey);
  const drawn = lineSymbol !== null;
  const from = range?.from;
  const to = range?.to;
  const revisionRef = useRef(0);

  let note: CompareLineNote | null = null;
  if (status === "failed") {
    note = "failed";
  } else if (
    status === "ready" &&
    range !== null &&
    !compareInRange(bars, range, priceSource)
  ) {
    note = "no_data";
  }

  // The indicator at its mode's place; a mode, scale-side or price-precision change (the
  // smallest span of a New price scale) places it again.
  useEffect(() => {
    if (!chart || !drawn) {
      return;
    }
    placeCompare(
      chart,
      symbolKey,
      comparePlacement(mode, mainScalePosition, pricePrecision ?? null)
    );
    return () => {
      unplaceCompare(chart, symbolKey);
      keepExpandedPaneAfterEffects(chart);
    };
  }, [chart, drawn, mainScalePosition, mode, pricePrecision, symbolKey]);

  // Its data, name, colour and precision (a series on its own scale or pane reads its own
  // prices, so it takes the compare symbol's precision). `mode`, `mainScalePosition` and
  // `pricePrecision` run it again on the indicator a new placement created.
  useEffect(() => {
    if (!chart || !drawn || from === undefined || to === undefined) {
      return;
    }
    const lines = chart.getStyles().indicator.lines;
    const line = lines[colorIndex % Math.max(lines.length, 1)];
    chart.overrideIndicator({
      name: COMPARE_INDICATOR_NAME,
      id,
      shortName: label,
      calc,
      calcParams: [from, to],
      createTooltipDataSource: tooltip,
      ...(rebase || pricePrecision === undefined
        ? {}
        : { precision: pricePrecision }),
      ...(line === undefined ? {} : { styles: { lines: [{ ...line }] } }),
    });
  }, [
    calc,
    chart,
    colorIndex,
    drawn,
    from,
    id,
    label,
    mainScalePosition,
    mode,
    pricePrecision,
    rebase,
    to,
    tooltip,
  ]);

  // The legend row's status, once klinecharts has recalculated the line (its calc runs
  // asynchronously): the row then reads the new values.
  useEffect(() => {
    if (!chart) {
      return;
    }
    if (!drawn) {
      setCompareLineStatus(chart, symbolKey, null);
      return;
    }
    const frame = requestAnimationFrame(() => {
      revisionRef.current += 1;
      setCompareLineStatus(chart, symbolKey, {
        note,
        revision: revisionRef.current,
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [
    calc,
    chart,
    drawn,
    from,
    mainScalePosition,
    mode,
    note,
    pricePrecision,
    symbolKey,
    to,
  ]);

  useEffect(() => {
    if (!chart) {
      return;
    }
    return () => setCompareLineStatus(chart, symbolKey, null);
  }, [chart, symbolKey]);

  return null;
}
