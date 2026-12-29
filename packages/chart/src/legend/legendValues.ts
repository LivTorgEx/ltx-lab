import type {
  CandleColorCompareRule,
  Indicator,
  KLineData,
  PaneState,
} from "klinecharts";

import {
  CANDLE_PANE_ID,
  type PaneStateView,
} from "../indicators/indicatorOperations";
import {
  BACKTEST_PNL_INDICATOR,
  BOT_PNL_INDICATOR,
} from "../indicators/pnlSeries";
import type {
  ChartButtonsVisibility,
  ChartSettingsStatusLine,
} from "../types/client/chart";
import type { SymbolType } from "../types/client/symbol";
import {
  indicatorFigureValues,
  indicatorInputsText,
  indicatorLegendTitle,
  type FigureWalkContext,
  type IndicatorFigureValue,
} from "../utils/indicatorTooltip";

function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}

/** The colour a legend value takes: up, down, or unchanged. */
export type BarDirection = "up" | "down" | "flat";

function directionOf(value: number, reference: number): BarDirection {
  if (value > reference) {
    return "up";
  }
  return value < reference ? "down" : "flat";
}

/** The bar the legend shows: the crosshair bar inside `count` bars, else the last one. */
export function legendBarIndex(
  count: number,
  index: number | null
): number | null {
  if (count === 0) {
    return null;
  }
  if (index === null) {
    return count - 1;
  }
  return Math.min(Math.max(Math.round(index), 0), count - 1);
}

/** The symbol row values of one bar. */
export type BarLegendValues = {
  index: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number | null;
  /** Close minus the previous bar's close; `null` on the first bar. */
  change: number | null;
  /** `change` in percent of the previous close; `null` without one. */
  changePercent: number | null;
  /** The bar's colour by the candle compare rule. */
  direction: BarDirection;
};

/**
 * The values of the crosshair bar `index` (the last bar when `null`): O H L C, the volume and
 * the change against the previous bar's close, coloured as the candle is (`compareRule`).
 */
export function barLegendValues(
  bars: readonly KLineData[],
  index: number | null,
  compareRule: CandleColorCompareRule
): BarLegendValues | null {
  const at = legendBarIndex(bars.length, index);
  const bar = at === null ? undefined : bars[at];
  if (at === null || bar === undefined) {
    return null;
  }
  const previous = at > 0 ? bars[at - 1] : undefined;
  const change = previous === undefined ? null : bar.close - previous.close;
  const changePercent =
    previous === undefined || change === null || previous.close === 0
      ? null
      : (change / previous.close) * 100;
  const reference =
    compareRule === "previous_close" && previous !== undefined
      ? previous.close
      : bar.open;
  return {
    index: at,
    open: bar.open,
    high: bar.high,
    low: bar.low,
    close: bar.close,
    volume:
      typeof bar.volume === "number" && Number.isFinite(bar.volume)
        ? bar.volume
        : null,
    change,
    changePercent,
    direction: directionOf(bar.close, reference),
  };
}

/** The last price against the previous day's close. */
export type DayChange = {
  change: number;
  changePercent: number | null;
  direction: BarDirection;
};

function dayFormat(timeZone: string): Intl.DateTimeFormat {
  const parts = {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  } as const;
  if (timeZone === "") {
    return new Intl.DateTimeFormat("en-CA", parts);
  }
  try {
    return new Intl.DateTimeFormat("en-CA", { ...parts, timeZone });
  } catch {
    // An unknown zone name: the runtime zone, as the time axis falls back to it.
    return new Intl.DateTimeFormat("en-CA", parts);
  }
}

/** The day of a time (ms) in the time axis zone, as "YYYY-MM-DD". */
export type BarDayOf = (timestamp: number) => string;

/** The day of a time in `timeZone` (`""` = the runtime zone). */
export function barDayOf(timeZone: string): BarDayOf {
  const format = dayFormat(timeZone);
  return (timestamp) => format.format(timestamp);
}

/**
 * The last bar of `bars` on a day before `day`; `null` when every bar is on `day`. `bars` are
 * ascending and none is on a day after `day`.
 */
export function lastBarBeforeDay(
  bars: readonly KLineData[],
  day: string,
  dayOf: BarDayOf
): KLineData | null {
  // The bars of `day` are a suffix: find where it starts.
  let low = 0;
  let high = bars.length;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    const bar = bars[middle];
    if (bar !== undefined && dayOf(bar.timestamp) === day) {
      high = middle;
    } else {
      low = middle + 1;
    }
  }
  return bars[low - 1] ?? null;
}

/**
 * Last day change: the last close against the close of the last bar of the day before the
 * last bar's day, in `timeZone` (`""` = the runtime zone). When every bar is on the last
 * bar's day, that bar is `previousDayBar` (loaded before the first bar: `usePreviousDayBar`).
 * `null` without such a bar.
 */
export function lastDayChange(
  bars: readonly KLineData[],
  timeZone: string,
  previousDayBar: KLineData | null
): DayChange | null {
  const last = bars[bars.length - 1];
  if (last === undefined) {
    return null;
  }
  const dayOf = barDayOf(timeZone);
  const previous =
    lastBarBeforeDay(bars, dayOf(last.timestamp), dayOf) ?? previousDayBar;
  if (previous === null) {
    return null;
  }
  const change = last.close - previous.close;
  return {
    change,
    changePercent:
      previous.close === 0 ? null : (change / previous.close) * 100,
    direction: directionOf(last.close, previous.close),
  };
}

/** The text, or `undefined` when it is missing or empty. */
function nonEmptyText(text: string | undefined): string | undefined {
  return text === undefined || text === "" ? undefined : text;
}

/**
 * The symbol row title in the Status line's title format. The description is the app's market
 * label (`market_label`, the name its market picker shows), else `name`, else the ticker.
 */
export function symbolLegendTitle(
  symbol: Pick<SymbolType, "symbol" | "name" | "market_label"> | null,
  symbolKey: string,
  format: ChartSettingsStatusLine["titleFormat"]
): string {
  const ticker = symbol?.symbol ?? symbolKey;
  const description =
    nonEmptyText(symbol?.market_label) ?? nonEmptyText(symbol?.name) ?? ticker;
  switch (format) {
    case "description":
      return description;
    case "ticker":
      return ticker;
    case "ticker_description":
      return description === ticker ? ticker : `${ticker} · ${description}`;
    default:
      return assertNever(format);
  }
}

/** A value of the symbol row with its colour. */
export type LegendText = { text: string; direction: BarDirection };

const MINUS = "\u2212";

/** "+1.25 (+0.40%)" / "−0.47 (−0.14%)": a change and its percent, signed. */
export function changeText(
  change: number,
  changePercent: number | null,
  formatPrice: (value: number) => string
): string {
  let sign = "";
  if (change > 0) {
    sign = "+";
  } else if (change < 0) {
    sign = MINUS;
  }
  const value = `${sign}${formatPrice(Math.abs(change))}`;
  return changePercent === null
    ? value
    : `${value} (${sign}${Math.abs(changePercent).toFixed(2)}%)`;
}

/** What the symbol row shows; a part the Status line turns off is `null`. */
export type SymbolRowParts = {
  title: string | null;
  ohlc: {
    open: string;
    high: string;
    low: string;
    close: string;
    direction: BarDirection;
  } | null;
  change: LegendText | null;
  volume: LegendText | null;
  lastDayChange: LegendText | null;
};

export type SymbolRowInput = {
  statusLine: Pick<
    ChartSettingsStatusLine,
    "title" | "titleFormat" | "ohlc" | "change" | "volume" | "lastDayChange"
  >;
  symbol: Pick<SymbolType, "symbol" | "name" | "market_label"> | null;
  symbolKey: string;
  bars: readonly KLineData[];
  /**
   * The bars the last day change reads: the real bars, without the forecast candles of a
   * Simulation (`bars` itself when it has none).
   */
  dayBars: readonly KLineData[];
  /** The crosshair bar; `null`: the last bar. */
  index: number | null;
  compareRule: CandleColorCompareRule;
  /** The time axis zone (`timeScale.timezone`), for the last day change. */
  timeZone: string;
  /**
   * The last bar of the day before the last bar's day when `bars` start on the last bar's day
   * (`usePreviousDayBar`); `null` while unknown or not needed.
   */
  previousDayBar: KLineData | null;
  formatPrice: (value: number) => string;
  formatVolume: (value: number) => string;
};

/** The symbol row of the price pane at the crosshair bar, as the Status line settings ask. */
export function symbolRowParts({
  statusLine,
  symbol,
  symbolKey,
  bars,
  dayBars,
  index,
  compareRule,
  timeZone,
  previousDayBar,
  formatPrice,
  formatVolume,
}: SymbolRowInput): SymbolRowParts {
  const values = barLegendValues(bars, index, compareRule);
  const day = statusLine.lastDayChange
    ? lastDayChange(dayBars, timeZone, previousDayBar)
    : null;
  return {
    title: statusLine.title
      ? symbolLegendTitle(symbol, symbolKey, statusLine.titleFormat)
      : null,
    ohlc:
      statusLine.ohlc && values !== null
        ? {
            open: formatPrice(values.open),
            high: formatPrice(values.high),
            low: formatPrice(values.low),
            close: formatPrice(values.close),
            direction: values.direction,
          }
        : null,
    change:
      statusLine.change && values !== null && values.change !== null
        ? {
            text: changeText(values.change, values.changePercent, formatPrice),
            direction: directionOf(values.change, 0),
          }
        : null,
    volume:
      statusLine.volume && values !== null && values.volume !== null
        ? { text: formatVolume(values.volume), direction: values.direction }
        : null,
    lastDayChange:
      day === null
        ? null
        : {
            text: changeText(day.change, day.changePercent, formatPrice),
            direction: day.direction,
          },
  };
}

/**
 * The inputs a legend row shows: nothing for a PnL series ("Backtest PnL" and every "Bot PnL"
 * line: their settings hide lines), else the calc params.
 */
export function indicatorLegendInputs(
  indicator: Pick<Indicator, "name" | "calcParams">
): string {
  switch (indicator.name) {
    case BOT_PNL_INDICATOR:
    case BACKTEST_PNL_INDICATOR:
      return "";
    default:
      return indicatorInputsText(indicator);
  }
}

/**
 * A legend row's name in two parts: `head`, which the row cuts with an ellipsis when it has no
 * room, and `tail`, the last word with the space before it, which stays whole after the
 * ellipsis. Two names that differ only at their end stay apart when cut: "Bot PnL · <bot> #216"
 * and "… #230" read "Bot PnL · Grid… #216" and "Bot PnL · Grid… #230". A name of one word has
 * no tail. `head + tail` is the name.
 */
export type LegendTitleParts = { head: string; tail: string };

export function legendTitleParts(title: string): LegendTitleParts {
  const space = title.lastIndexOf(" ");
  return space <= 0 || space === title.length - 1
    ? { head: title, tail: "" }
    : { head: title.slice(0, space), tail: title.slice(space) };
}

/**
 * A legend row's name in a row that wraps (`IndicatorLegendRow`): as `legendTitleParts`, but a
 * name of one word is all tail. Such a row never cuts the tail: it moves its row buttons and
 * values to the next line first, so "RSI" stays whole as "#216" does.
 */
export function wrappingLegendTitleParts(title: string): LegendTitleParts {
  const parts = legendTitleParts(title);
  return parts.tail === "" ? { head: "", tail: parts.head } : parts;
}

/** What an indicator row shows; a part the Status line turns off is `null` (values: empty). */
export type IndicatorRowParts = {
  title: string | null;
  inputs: string | null;
  values: IndicatorFigureValue[];
};

/**
 * Whether the row of `indicator` has values at result index `at`. A PnL series ("Backtest PnL"
 * and every "Bot PnL" line) has an empty row at each bar outside its series (`pnlSeriesBars`:
 * before the run or the report starts, after it ends, or while no series is fed), where it
 * draws no line, so its row shows no values there. Every other indicator shows a value or the
 * default text.
 */
function rowHasValues<D>(
  indicator: Pick<Indicator<D>, "name" | "result">,
  at: number
): boolean {
  const row = indicator.result[at];
  switch (indicator.name) {
    case BOT_PNL_INDICATOR:
    case BACKTEST_PNL_INDICATOR:
      return row !== undefined && row !== null && Object.keys(row).length > 0;
    default:
      return true;
  }
}

/**
 * The row of `indicator` at the crosshair bar `index` (the last value when `null`; past the
 * last bar, the last value too).
 */
export function indicatorRowParts<D>(
  indicator: Indicator<D>,
  index: number | null,
  context: FigureWalkContext,
  statusLine: Pick<
    ChartSettingsStatusLine,
    "indicatorTitles" | "indicatorInputs" | "indicatorValues"
  >
): IndicatorRowParts {
  const inputs = indicatorLegendInputs(indicator);
  const at = legendBarIndex(indicator.result.length, index);
  return {
    title: statusLine.indicatorTitles ? indicatorLegendTitle(indicator) : null,
    inputs: statusLine.indicatorInputs && inputs !== "" ? inputs : null,
    values:
      statusLine.indicatorValues && at !== null && rowHasValues(indicator, at)
        ? indicatorFigureValues(indicator, at, context)
        : [],
  };
}

/**
 * Whose row it is: a stored indicator (`saved`), a PnL series the app adds (`series`), an
 * indicator whose row another part renders (`delegated`: a compared symbol's row is
 * `CompareLegendItem`'s) or an indicator nobody can change (`read_only`: backtest program
 * indicators).
 */
export type LegendRowKind = "saved" | "series" | "delegated" | "read_only";

/** What decides a row's kind. */
export type LegendRowOwners = {
  /** The ids of the stored indicators (the chart settings' `indicators`). */
  saved: ReadonlySet<string>;
  /** The indicator names whose rows another part renders (the compare indicator). */
  delegated: ReadonlySet<string>;
};

const SERIES_INDICATORS: ReadonlySet<string> = new Set([
  BACKTEST_PNL_INDICATOR,
  BOT_PNL_INDICATOR,
]);

export function legendRowKind(
  indicator: Pick<Indicator, "id" | "name">,
  { saved, delegated }: LegendRowOwners
): LegendRowKind {
  if (delegated.has(indicator.name)) {
    return "delegated";
  }
  if (saved.has(indicator.id)) {
    return "saved";
  }
  return SERIES_INDICATORS.has(indicator.name) ? "series" : "read_only";
}

/** The buttons of a row after its name: Hide, Settings, Remove and More. */
export type LegendRowActionSet = {
  hide: boolean;
  settings: boolean;
  remove: boolean;
  more: boolean;
};

const NO_ROW_ACTIONS: LegendRowActionSet = {
  hide: false,
  settings: false,
  remove: false,
  more: false,
};

export type LegendRowActionOptions = {
  /** Lock indicators is on: Settings and Remove are off. */
  locked: boolean;
  /** A series row has a settings dialog. */
  seriesSettings: boolean;
  /** The app can remove a series row. */
  seriesRemovable: boolean;
};

/** The actions a row offers; read-only and delegated rows offer none here. */
export function legendRowActions(
  kind: LegendRowKind,
  { locked, seriesSettings, seriesRemovable }: LegendRowActionOptions
): LegendRowActionSet {
  switch (kind) {
    case "saved":
      return { hide: true, settings: !locked, remove: !locked, more: true };
    case "series":
      return {
        hide: true,
        settings: !locked && seriesSettings,
        remove: !locked && seriesRemovable,
        more: true,
      };
    case "delegated":
    case "read_only":
      return NO_ROW_ACTIONS;
    default:
      return assertNever(kind);
  }
}

/** Which of Maximize / Restore and Collapse / Expand a pane offers (`paneStateChoices`). */
export type PaneStateChoices = {
  maximize: boolean;
  collapse: boolean;
};

/**
 * Which of Maximize / Restore and Collapse / Expand `paneId` offers, among the chart's `panes`
 * (`paneStates`). Restore and Expand always show, so a pane never stays maximized or collapsed.
 * Maximize needs another pane to take the room from. Collapse needs another pane that stays
 * expanded: klinecharts gives the height a collapsed pane leaves only to an expanded pane, so
 * collapsing the only pane, or the last expanded one, would leave the chart empty under a strip.
 */
export function paneStateChoices(
  paneId: string,
  panes: readonly PaneStateView[]
): PaneStateChoices {
  const state = panes.find(({ id }) => id === paneId)?.state ?? "normal";
  const others = panes.filter(({ id }) => id !== paneId);
  return {
    maximize: state === "maximize" || others.length > 0,
    collapse:
      state === "minimize" || others.some((pane) => pane.state !== "minimize"),
  };
}

/** Which More menu parts a row has. */
export type IndicatorMoreParts = {
  /** Move to ▸: the pane moves of a stored indicator, the pane switch of a "Bot PnL" line. */
  moveTo: "panes" | "bot_pnl" | null;
  /** Existing pane above / below exist. */
  paneAbove: boolean;
  paneBelow: boolean;
  /** Pin to scale, Visual order and Copy (stored indicators). */
  stored: boolean;
} & PaneStateChoices;

/** `panes`: the chart's panes with their states, top to bottom (`paneStates`). */
export function indicatorMoreParts(
  kind: LegendRowKind,
  indicator: Pick<Indicator, "name" | "paneId">,
  panes: readonly PaneStateView[]
): IndicatorMoreParts {
  const index = panes.findIndex(({ id }) => id === indicator.paneId);
  const neighbours = {
    paneAbove: index > 0,
    paneBelow: index >= 0 && index < panes.length - 1,
  };
  const states = paneStateChoices(indicator.paneId, panes);
  switch (kind) {
    case "saved":
      return { moveTo: "panes", ...neighbours, stored: true, ...states };
    case "series":
      return {
        moveTo: indicator.name === BOT_PNL_INDICATOR ? "bot_pnl" : null,
        paneAbove: false,
        paneBelow: false,
        stored: false,
        ...states,
      };
    case "delegated":
    case "read_only":
      return {
        moveTo: null,
        paneAbove: false,
        paneBelow: false,
        stored: false,
        ...states,
      };
    default:
      return assertNever(kind);
  }
}

/** Shows the pane buttons: on mouse over the pane, always, or never (`canvas.paneButtons`). */
export function paneButtonsShown(
  visibility: ChartButtonsVisibility,
  hovered: boolean
): boolean {
  switch (visibility) {
    case "always":
      return true;
    case "hover":
      return hovered;
    case "hidden":
      return false;
    default:
      return assertNever(visibility);
  }
}

/** A pane button at the top right of a pane. */
export type PaneButton =
  | "move_up"
  | "move_down"
  | "maximize"
  | "collapse"
  | "remove";

/**
 * The buttons of `paneId` among the chart's `panes` (`paneStates`, top to bottom): every pane,
 * the price pane too, moves up or down when it has a neighbour there, as TradingView's panes do;
 * Maximize and Collapse show as `paneStateChoices` says (a chart with one pane has neither); a
 * pane other than the price pane is removed when its indicators can be (the price pane holds the
 * symbol).
 */
export function paneButtonSet(
  paneId: string,
  panes: readonly PaneStateView[],
  removable: boolean
): PaneButton[] {
  const index = panes.findIndex(({ id }) => id === paneId);
  const buttons: PaneButton[] = [];
  if (index > 0) {
    buttons.push("move_up");
  }
  if (index >= 0 && index < panes.length - 1) {
    buttons.push("move_down");
  }
  const states = paneStateChoices(paneId, panes);
  if (states.maximize) {
    buttons.push("maximize");
  }
  if (states.collapse) {
    buttons.push("collapse");
  }
  if (removable && paneId !== CANDLE_PANE_ID) {
    buttons.push("remove");
  }
  return buttons;
}

/** The pane state a Maximize or Collapse click sets: the state, or back to normal. */
export function paneStateToggle(
  current: PaneState,
  wanted: Exclude<PaneState, "normal">
): PaneState {
  return current === wanted ? "normal" : wanted;
}
