import { useMemo } from "react";

import { useChartSettings } from "../context/chartSettings";
import { useSymbolKey } from "../context/symbolKey";
import { useSymbolsAll } from "../hooks/api/symbolHooks";
import type { SymbolType } from "../types/client/symbol";
import { CompareIndicator } from "./CompareIndicator";
import {
  comparePickerLabeler,
  type CompareChartContext,
} from "./compareSymbols";
import { useCompareRange } from "./useCompareRange";

type Props = {
  /** Settings name of the chart (`chartSettingName`); the compare list is stored there. */
  name: string;
  /** End of the chart's data (backtest charts): the compare bars end there too. */
  timeEndLoader?: number;
  /** Live compare bars from trades; off while the chart is not live (replay, backtest). */
  realtime: boolean;
};

const NO_SYMBOLS: readonly SymbolType[] = [];

/**
 * The compared symbols of a chart: one line per stored compare, drawn as its mode says (the
 * price pane's main scale in percent, a new price scale, or a new pane), with their price
 * scales and panes. It renders no controls: the compares are added in `CompareDialog` and
 * shown, changed and removed in their legend rows (`CompareLegendRows`). Mount it once inside
 * the chart (it reads the chart, its settings and symbol key from context), outside the
 * legend, so collapsing the legend keeps the lines.
 */
export function KLineChartCompare({ timeEndLoader, realtime }: Props) {
  const { compare, timeframe, chartType, scale } = useChartSettings();
  const chartSymbolKey = useSymbolKey();
  const symbolsQuery = useSymbolsAll();
  const symbols = symbolsQuery.data ?? NO_SYMBOLS;
  const symbolsLoaded = symbolsQuery.isSuccess || symbolsQuery.isError;
  const range = useCompareRange();
  const symbolsByKey = useMemo(
    () => new Map(symbols.map((symbol) => [symbol.symbol_key, symbol])),
    [symbols]
  );
  // A compare's line is named as the compare list names it.
  const symbolLabel = useMemo(() => comparePickerLabeler(symbols), [symbols]);
  const context = useMemo<CompareChartContext>(
    () => ({ chartSymbolKey, timeframe, chartType }),
    [chartSymbolKey, timeframe, chartType]
  );

  return (
    <>
      {compare.map((item, index) => (
        <CompareIndicator
          key={item.symbolKey}
          item={item}
          symbol={symbolsByKey.get(item.symbolKey)}
          label={symbolLabel(symbolsByKey.get(item.symbolKey), item.symbolKey)}
          symbolsLoaded={symbolsLoaded}
          colorIndex={index}
          context={context}
          mainScalePosition={scale.position}
          range={range}
          timeEndLoader={timeEndLoader}
          realtime={realtime}
        />
      ))}
    </>
  );
}
