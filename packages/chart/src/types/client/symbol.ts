/** A facet of a symbol (its API provider or instrument type): an opaque value and its label. */
export type SymbolFacet = {
  /** Opaque value; compared exactly, never parsed. */
  value: string;
  /** Display label, shown as given. */
  label: string;
};

export type SymbolType = {
  id: number;
  symbol: string;
  symbol_key: string;
  market_data_symbol_key?: string;
  price_precision?: number;
  /** Smallest price step of the symbol; the trading labels count ticks with it. */
  price_tick_size?: number;
  name?: string;
  /**
   * The market's label in the app's own market picker (for example "BTC/USDT"); the compare
   * picker lists the symbol under it. Without it, or when other symbols of the same provider and
   * instrument type share it, the picker shows `name`, then `symbol`. It is
   * also the symbol's description in the Status line title (Description, Ticker and
   * description) and the symbol watermark; without it the description is `name`, then `symbol`.
   */
  market_label?: string;
  /**
   * API provider of the symbol. The compare picker groups symbols by it; without it the
   * symbol is listed under "Other".
   */
  provider?: SymbolFacet;
  /**
   * Instrument type of the symbol. The compare picker's type tabs use it; without it the
   * symbol is listed under "Other".
   */
  inst_type?: SymbolFacet;
  /**
   * Kline timeframes (seconds) the provider supports for the symbol. A compare on a
   * timeframe missing from the list is not loaded and its legend entry says so. Omitted when
   * unknown: every timeframe is requested.
   */
  supported_timeframes?: readonly number[];
};

/**
 * The app's favourite markets, the same list its own market picker stars: exact symbol keys in
 * display order, and the star toggle. The compare picker shows the stars and a Favorites tab.
 */
export type KLineChartSymbolFavorites = {
  values: readonly string[];
  onToggle: (symbolKey: string) => void;
};

/**
 * What `renderSymbolSearch` gets: whether the app's symbol search is open, the text typed
 * on the chart that opened it, and whether the chart is compact (narrow).
 */
export type KLineChartSymbolSearchState = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Text typed on the chart before the search opened; `""` when opened by the symbol button. */
  query: string;
  compact: boolean;
};
