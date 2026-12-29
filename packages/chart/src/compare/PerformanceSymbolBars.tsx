import { useEffect, useMemo } from "react";

import type { SymbolType } from "../types/client/symbol";
import type { CompareSpan } from "./compareBars";
import {
  compareDataKey,
  compareSymbolLabel,
  compareTimeframeSupported,
} from "./compareSymbols";
import {
  PERFORMANCE_BARS_TIMEFRAME,
  type PerformanceSymbol,
} from "./performanceFeed";
import { useCompareBars } from "./useCompareBars";

type Props = {
  /** Exact symbol key of the listed symbol. */
  symbolKey: string;
  /** The listed symbol from the symbol list; `undefined` when the list does not have it. */
  symbol: SymbolType | undefined;
  /** Loaded main bars; the daily bars cover them. `null` until the chart has bars. */
  span: CompareSpan | null;
  timeEndLoader: number | undefined;
  realtime: boolean;
  /** The symbol's row once its bars have loaded or cannot load; `null` while loading and on unmount. */
  onChange: (symbolKey: string, entry: PerformanceSymbol | null) => void;
};

/**
 * The daily bars of one symbol of the Performance indicator's symbol list, through the
 * compare bars loader (same query keys, older pages with the chart, live trades). A symbol
 * the list does not have, or whose provider cannot build daily bars, reports no bars (its
 * row reads "No data"). It renders nothing.
 */
export function PerformanceSymbolBars({
  symbolKey,
  symbol,
  span,
  timeEndLoader,
  realtime,
  onChange,
}: Props) {
  const loadable =
    symbol !== undefined &&
    compareTimeframeSupported(symbol, PERFORMANCE_BARS_TIMEFRAME);
  const { bars, status } = useCompareBars({
    dataKey: loadable ? compareDataKey(symbol) : null,
    timeframe: PERFORMANCE_BARS_TIMEFRAME,
    supportedTimeframes: symbol?.supported_timeframes,
    span,
    timeEndLoader,
    realtime,
  });
  const label = compareSymbolLabel(symbol, symbolKey);
  const done = !loadable || status !== "loading";
  const entry = useMemo<PerformanceSymbol | null>(
    () => (done ? { symbol: label, bars: loadable ? bars : [] } : null),
    [bars, done, label, loadable]
  );

  useEffect(() => {
    onChange(symbolKey, entry);
  }, [entry, onChange, symbolKey]);

  useEffect(() => () => onChange(symbolKey, null), [onChange, symbolKey]);

  return null;
}
