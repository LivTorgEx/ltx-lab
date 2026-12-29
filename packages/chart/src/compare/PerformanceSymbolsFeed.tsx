import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { Indicator } from "klinecharts";

import { useChart } from "../context/chart";
import { useSymbolsAll } from "../hooks/api/symbolHooks";
import type { PerformanceData } from "../indicators/performance";
import type { SymbolType } from "../types/client/symbol";
import { PerformanceSymbolBars } from "./PerformanceSymbolBars";
import {
  feedPerformance,
  performanceData,
  uniquePerformanceSymbolKeys,
  type PerformanceSymbol,
} from "./performanceFeed";
import { useCompareRange } from "./useCompareRange";

type Props = {
  /** Indicator id of the Performance indicator on the chart (its settings entry id). */
  indicatorId: string;
  /** Exact symbol keys of the indicator's symbol list, in list order. */
  symbolKeys: readonly string[];
  /** End of the chart's data (backtest charts): the daily bars end there too. */
  timeEndLoader?: number;
  /** Live daily bars from trades; off while the chart is not live (replay, backtest). */
  realtime: boolean;
};

const NO_SYMBOLS: readonly SymbolType[] = [];
const NO_LOADED: ReadonlyMap<string, PerformanceSymbol> = new Map();

/**
 * The listed symbols' rows of one Performance indicator: each symbol's daily bars over the
 * chart's loaded span, given to the indicator as `extendData {symbols}` (`feedPerformance`)
 * once every listed symbol has loaded. Mount one per Performance indicator inside the chart
 * (it reads the chart from context); unmounting restores the indicator's own calc. It
 * renders nothing.
 */
export function PerformanceSymbolsFeed({
  indicatorId,
  symbolKeys,
  timeEndLoader,
  realtime,
}: Props) {
  const chart = useChart();
  const symbolsQuery = useSymbolsAll();
  const symbols = symbolsQuery.data ?? NO_SYMBOLS;
  const symbolsLoaded = symbolsQuery.isSuccess || symbolsQuery.isError;
  const range = useCompareRange();
  const symbolsByKey = useMemo(
    () => new Map(symbols.map((symbol) => [symbol.symbol_key, symbol])),
    [symbols]
  );
  const keys = useMemo(
    () => uniquePerformanceSymbolKeys(symbolKeys),
    [symbolKeys]
  );
  const [loaded, setLoaded] = useState(NO_LOADED);
  const fedRef = useRef<{
    calc: Indicator["calc"];
    data: PerformanceData | undefined;
  } | null>(null);

  const changeSymbol = useCallback(
    (symbolKey: string, entry: PerformanceSymbol | null) => {
      setLoaded((previous) => {
        if (previous.get(symbolKey) === (entry ?? undefined)) {
          return previous;
        }
        const next = new Map(previous);
        if (entry === null) {
          next.delete(symbolKey);
        } else {
          next.set(symbolKey, entry);
        }
        return next;
      });
    },
    []
  );

  const data = useMemo(() => performanceData(keys, loaded), [keys, loaded]);

  // Feeds the indicator when its data changes, and again when the indicator was created or
  // re-created after the last feed (its calc is no longer ours); `range` re-checks once the
  // chart's bars change.
  useEffect(() => {
    if (!chart) {
      return;
    }
    const current = chart.getIndicators({ id: indicatorId })[0];
    if (current === undefined) {
      return;
    }
    const previous = fedRef.current;
    if (
      previous !== null &&
      previous.data === data &&
      previous.calc === current.calc
    ) {
      return;
    }
    const calc = feedPerformance(chart, indicatorId, data);
    fedRef.current = calc === null ? null : { calc, data };
  }, [chart, data, indicatorId, range]);

  useEffect(() => {
    if (!chart) {
      return;
    }
    return () => {
      fedRef.current = null;
      feedPerformance(chart, indicatorId, undefined);
    };
  }, [chart, indicatorId]);

  if (!symbolsLoaded) {
    return null;
  }
  return (
    <>
      {keys.map((symbolKey) => (
        <PerformanceSymbolBars
          key={symbolKey}
          symbolKey={symbolKey}
          symbol={symbolsByKey.get(symbolKey)}
          span={range}
          timeEndLoader={timeEndLoader}
          realtime={realtime}
          onChange={changeSymbol}
        />
      ))}
    </>
  );
}
