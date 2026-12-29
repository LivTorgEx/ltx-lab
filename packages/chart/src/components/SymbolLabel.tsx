import type { ReactNode } from "react";
import { Text } from "@livtorgex/ui-kit";

import { useSymbolKeyFromAll } from "../hooks/api/symbolHooks";
import { symbolLegendTitle } from "../legend/legendValues";
import type { KLineChartSymbolSearchState } from "../types/client/symbol";

type Props = {
  /** Exact key of the chart's symbol. */
  symbolKey: string;
  /** The app's symbol search (`renderSymbolSearch`); without it the name is plain text. */
  renderSymbolSearch?: (state: KLineChartSymbolSearchState) => ReactNode;
  /** Whether the search is open, the text typed on the chart and the chart size. */
  searchState: KLineChartSymbolSearchState;
};

/**
 * Item 2 of the top toolbar: the symbol name. With `renderSymbolSearch` the app renders its
 * symbol search there (the name button that opens it, as TradingView's); the chart opens it on
 * click, on a typed letter and from Quick search. Without it the symbol's display name shows as
 * text (screener and backtest charts): the app's market label, the same name as its market
 * picker, else the symbol's name, else its ticker.
 */
export function SymbolLabel({
  symbolKey,
  renderSymbolSearch,
  searchState,
}: Props) {
  const symbol = useSymbolKeyFromAll(symbolKey);
  if (renderSymbolSearch !== undefined) {
    return <>{renderSymbolSearch(searchState)}</>;
  }
  return (
    <Text as="span" variant="body-sm" weight="semibold" truncate>
      {symbolLegendTitle(symbol ?? null, symbolKey, "description")}
    </Text>
  );
}
