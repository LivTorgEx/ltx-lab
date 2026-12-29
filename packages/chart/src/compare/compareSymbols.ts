import { intervalPlan } from "../data/customIntervals";
import { CHART_TYPE_LABELS, isTimeBasedChartType } from "../display/chartType";
import type {
  ChartCompareMode,
  ChartSettingsCompare,
  ChartType,
} from "../types/client/chart";
import type { SymbolFacet, SymbolType } from "../types/client/symbol";

/** Facet of a symbol without a provider or instrument type. */
const OTHER_FACET: SymbolFacet = { value: "", label: "Other" };

/** A compare picker option (the fields of a ui-kit `SymbolPickerOption`). */
export type CompareSymbolOption = {
  /** Exact symbol key. */
  value: string;
  label: string;
  provider: SymbolFacet;
  instType: SymbolFacet;
  disabled?: boolean;
};

/** Why a stored compare symbol has no line. */
export type CompareSkip =
  /** The symbol is the chart's own symbol. */
  | "chart_symbol"
  /** The symbol list does not have it. */
  | "unavailable"
  /** Its provider has no bars that build the chart timeframe. */
  | "unsupported_timeframe"
  /** The chart type is price-based (Renko, Line break, Kagi, Point & figure): its bars fill time slots. */
  | "chart_type";

/** What to do with a stored compare symbol. */
export type CompareTarget =
  | { kind: "line"; symbol: SymbolType }
  /** The symbol list is still loading. */
  | { kind: "pending" }
  | { kind: "skipped"; reason: CompareSkip };

/** A legend note: why there is no line, or why the line shows nothing. */
export type CompareNote =
  | CompareSkip
  /** Its bars could not be loaded. */
  | "failed"
  /** No compare bar at or before the last visible bar. */
  | "no_data";

/** What a compare's line needs from the chart it is drawn on. */
export type CompareChartContext = {
  /** Exact symbol key of the chart's own symbol. */
  chartSymbolKey: string;
  /** Chart timeframe in seconds. */
  timeframe: number;
  chartType: ChartType;
};

/**
 * A symbol's own name (`name`, else the ticker); the exact key when the symbol list does not
 * have it. The compare list names symbols whose rows would read the same by it.
 */
export function compareSymbolLabel(
  symbol: SymbolType | undefined,
  symbolKey: string
): string {
  return symbol?.name ?? symbol?.symbol ?? symbolKey;
}

/**
 * The name the compare picker lists a symbol under: the app's market label, else
 * `compareSymbolLabel`.
 */
export function comparePickerLabel(
  symbol: SymbolType | undefined,
  symbolKey: string
): string {
  return symbol?.market_label ?? compareSymbolLabel(symbol, symbolKey);
}

/** What a compare picker row reads: its `comparePickerLabel` and line 2 (provider · type). */
function pickerRowText(symbol: SymbolType): string {
  return JSON.stringify([
    comparePickerLabel(symbol, symbol.symbol_key),
    (symbol.provider ?? OTHER_FACET).label,
    (symbol.inst_type ?? OTHER_FACET).label,
  ]);
}

/**
 * The compare picker's labels for `symbols` (the whole symbol list, the chart's own symbol
 * included): a symbol gets its `comparePickerLabel`. Symbols whose rows would read the same
 * (one market label, provider and type, for example a perpetual and the dated contracts of
 * one pair) get their own names (`compareSymbolLabel`) instead, so no two rows look alike.
 * A symbol the list does not have gets its exact key.
 */
export function comparePickerLabeler(
  symbols: readonly SymbolType[]
): (symbol: SymbolType | undefined, symbolKey: string) => string {
  const rows = new Map<string, number>();
  symbols.forEach((symbol) => {
    const text = pickerRowText(symbol);
    rows.set(text, (rows.get(text) ?? 0) + 1);
  });
  return (symbol, symbolKey) =>
    symbol !== undefined && (rows.get(pickerRowText(symbol)) ?? 0) > 1
      ? compareSymbolLabel(symbol, symbolKey)
      : comparePickerLabel(symbol, symbolKey);
}

/** The key the bars of a compare symbol are requested with, as for the chart's own symbol. */
export function compareDataKey(symbol: SymbolType): string {
  return symbol.market_data_symbol_key ?? symbol.symbol_key;
}

/**
 * Whether the symbol's bars give the timeframe: its provider has it, or has a lower timeframe
 * the chart builds it from (`intervalPlan`); an unknown list supports every timeframe.
 */
export function compareTimeframeSupported(
  symbol: SymbolType,
  timeframe: number
): boolean {
  return intervalPlan(timeframe, symbol.supported_timeframes ?? []) !== null;
}

/**
 * Picker options: every symbol except the chart's own (exact keys), labelled by
 * `comparePickerLabeler`. With `max` symbols selected, the others are disabled.
 */
export function compareSymbolOptions(
  symbols: readonly SymbolType[],
  chartSymbolKey: string,
  selected: readonly string[],
  max: number
): CompareSymbolOption[] {
  const full = selected.length >= max;
  const label = comparePickerLabeler(symbols);
  return symbols
    .filter((symbol) => symbol.symbol_key !== chartSymbolKey)
    .map((symbol) => ({
      value: symbol.symbol_key,
      label: label(symbol, symbol.symbol_key),
      provider: symbol.provider ?? OTHER_FACET,
      instType: symbol.inst_type ?? OTHER_FACET,
      ...(full && !selected.includes(symbol.symbol_key)
        ? { disabled: true }
        : {}),
    }));
}

/**
 * The compare picker's rows: every symbol except the chart's own. A symbol already compared
 * cannot be added again (its legend row removes it), and with `max` compared no other can be.
 */
export function compareDialogOptions(
  symbols: readonly SymbolType[],
  chartSymbolKey: string,
  added: readonly string[],
  max: number
): CompareSymbolOption[] {
  const full = added.length >= max;
  return compareSymbolOptions(symbols, chartSymbolKey, added, max).map(
    (option) =>
      full || added.includes(option.value)
        ? { ...option, disabled: true }
        : option
  );
}

/** A new compare item: shown, on the close, drawn in `mode`. */
export function newCompare(
  symbolKey: string,
  mode: ChartCompareMode
): ChartSettingsCompare {
  return { symbolKey, mode, visible: true, priceSource: "close" };
}

/**
 * The compare list after a picker change to `values`: kept symbols stay in their order with
 * their mode, eye and source; new ones follow in picked order as new items in `mode`; empty
 * and repeated keys are dropped, at most `max` are kept.
 */
export function compareFromValues(
  current: readonly ChartSettingsCompare[],
  values: readonly string[],
  max: number,
  mode: ChartCompareMode = "same_percent"
): ChartSettingsCompare[] {
  const items: ChartSettingsCompare[] = [];
  const add = (item: ChartSettingsCompare) => {
    if (
      item.symbolKey !== "" &&
      items.length < max &&
      !items.some((entry) => entry.symbolKey === item.symbolKey)
    ) {
      items.push(item);
    }
  };
  current.filter(({ symbolKey }) => values.includes(symbolKey)).forEach(add);
  values.forEach((symbolKey) => add(newCompare(symbolKey, mode)));
  return items;
}

/** The compare list without `symbolKey`. */
export function removeCompare(
  current: readonly ChartSettingsCompare[],
  symbolKey: string
): ChartSettingsCompare[] {
  return current.filter((entry) => entry.symbolKey !== symbolKey);
}

/**
 * Whether a compare forces the main price axis to Percent: a shown compare on the same %
 * scale, other than the chart's own symbol, on a time-based chart type (`chartType` omitted:
 * any type). While it is, the price axis shows percent (`effectivePriceScale`) and the other
 * scale modes are disabled. New price scale and New pane compares keep the main scale.
 */
export function compareActive(
  compare: readonly ChartSettingsCompare[],
  chartSymbolKey: string,
  chartType?: ChartType
): boolean {
  return (
    (chartType === undefined || isTimeBasedChartType(chartType)) &&
    compare.some(
      (entry) =>
        entry.symbolKey !== chartSymbolKey &&
        entry.mode === "same_percent" &&
        entry.visible
    )
  );
}

/** Whether a stored compare symbol gets a line on this chart. */
export function compareTarget(
  symbolKey: string,
  symbol: SymbolType | undefined,
  symbolsLoaded: boolean,
  { chartSymbolKey, timeframe, chartType }: CompareChartContext
): CompareTarget {
  if (symbolKey === chartSymbolKey) {
    return { kind: "skipped", reason: "chart_symbol" };
  }
  if (!isTimeBasedChartType(chartType)) {
    return { kind: "skipped", reason: "chart_type" };
  }
  if (symbol === undefined) {
    return symbolsLoaded
      ? { kind: "skipped", reason: "unavailable" }
      : { kind: "pending" };
  }
  return compareTimeframeSupported(symbol, timeframe)
    ? { kind: "line", symbol }
    : { kind: "skipped", reason: "unsupported_timeframe" };
}

/** The legend text of a note; `chartType` names the type a `chart_type` note is about. */
export function compareNoteText(
  note: CompareNote,
  chartType: ChartType
): string {
  switch (note) {
    case "chart_symbol":
      return "Chart symbol";
    case "unavailable":
      return "Not available";
    case "unsupported_timeframe":
      return "Not on this timeframe";
    case "chart_type":
      return `Not shown on ${CHART_TYPE_LABELS[chartType]}`;
    case "failed":
      return "Could not load";
    case "no_data":
      return "No data in range";
  }
}
