import {
  registerYAxis,
  utils,
  type AxisPosition,
  type IndicatorCreate,
  type IndicatorFilter,
  type Nullable,
  type YAxisFilter,
  type YAxisOverride,
  type YAxisTemplate,
} from "klinecharts";

import {
  COMPARE_INDICATOR_NAME,
  compareIndicatorId,
  type CompareResultValue,
} from "../indicators/compare";
import type {
  ChartCompareMode,
  ChartComparePriceSource,
  ChartSettingsCompare,
} from "../types/client/chart";
import type { UndoEntry } from "../undo/undoStack";
import { loadChartSettings, partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { CHART_COMPARE_MODES, MAX_CHART_COMPARES } from "./compareSettings";
import { compareFromValues, removeCompare } from "./compareSymbols";

/** The price pane; klinecharts creates it with the chart. */
const CANDLE_PANE_ID = "candle_pane";

/**
 * The modes in the order the dialog's row menu and the legend's Pin to scale list them, with
 * their names (TradingView's names, unverified; the compare dialog and legend are gated).
 */
export const COMPARE_MODES: readonly ChartCompareMode[] = CHART_COMPARE_MODES;

export const COMPARE_MODE_LABELS: Readonly<Record<ChartCompareMode, string>> = {
  same_percent: "Same % scale",
  new_scale: "New price scale",
  new_pane: "New pane",
};

/** The price sources of the compare settings, in bar order. */
export const COMPARE_PRICE_SOURCES: readonly ChartComparePriceSource[] = [
  "open",
  "high",
  "low",
  "close",
];

export const COMPARE_PRICE_SOURCE_LABELS: Readonly<
  Record<ChartComparePriceSource, string>
> = {
  open: "Open",
  high: "High",
  low: "Low",
  close: "Close",
};

/** Where a compared symbol is drawn. */
export type ComparePlacement =
  /** On the price pane and its main price scale, rebased (the main scale shows percent). */
  | { kind: "main_scale" }
  /**
   * On the price pane on a price scale of its own (its own prices). `pricePrecision` is the
   * compared symbol's (`null` when the symbol list has none): it sets the scale's smallest span
   * and the decimals of its labels, the crosshair label included.
   */
  | {
      kind: "own_scale";
      position: AxisPosition;
      pricePrecision: number | null;
    }
  /** In a pane of its own with its own price scale (its own prices, Regular). */
  | { kind: "own_pane" };

/**
 * The placement of a mode. A New price scale sits on the side opposite the main price scale
 * (`mainScalePosition`, the Scales placement setting) and is fitted with the compared
 * symbol's `pricePrecision`.
 */
export function comparePlacement(
  mode: ChartCompareMode,
  mainScalePosition: AxisPosition,
  pricePrecision: number | null
): ComparePlacement {
  switch (mode) {
    case "same_percent":
      return { kind: "main_scale" };
    case "new_scale":
      return {
        kind: "own_scale",
        position: mainScalePosition === "right" ? "left" : "right",
        pricePrecision,
      };
    case "new_pane":
      return { kind: "own_pane" };
  }
}

/** Whether a mode draws the series rebased onto the main price (Same % scale). */
export function compareRebased(mode: ChartCompareMode): boolean {
  return mode === "same_percent";
}

const MINUS = "\u2212";

/**
 * The value a compare's legend row shows: on the same % scale its change since the base bar
 * ("+1.25%", "−0.40%"), as the percent axis reads it; on its own scale or pane its price
 * (`formatPrice`). `null` without one.
 */
export function compareValueText(
  value: CompareResultValue,
  mode: ChartCompareMode,
  formatPrice: (price: number) => string
): string | null {
  if (!compareRebased(mode)) {
    return value.price === null ? null : formatPrice(value.price);
  }
  if (value.percent === null) {
    return null;
  }
  const text = Math.abs(value.percent).toFixed(2);
  const rounded = Number(text);
  let sign = "";
  if (rounded > 0) {
    sign = value.percent > 0 ? "+" : MINUS;
  }
  return `${sign}${text}%`;
}

/** Id of the price scale a New price scale compare creates on the price pane. */
export function compareAxisId(symbolKey: string): string {
  return `compare_axis_${symbolKey}`;
}

/** Id of the pane a New pane compare creates. */
export function comparePaneId(symbolKey: string): string {
  return `compare_pane_${symbolKey}`;
}

/**
 * The y-axis template of a New price scale whose compared symbol has `pricePrecision`
 * decimals. On the price pane klinecharts takes every axis' smallest span from the chart
 * symbol's price precision (the smaller of it and the indicators'), and widens a smaller
 * range to 8 of those spans: with the default template a compare priced finer than the chart
 * symbol gets a scale far taller than its moves, and its line is flat. Here the smallest
 * span is one price step of the compared symbol, as the main scale's is of the chart symbol.
 *
 * Its texts have the compared symbol's decimals too: klinecharts writes the crosshair label
 * of every price-pane axis with the chart symbol's precision (only the tick labels take the
 * axis' indicators'), so a 6-decimal compare on a 3-decimal chart read "0.006" there.
 */
export function compareAxisTemplate(pricePrecision: number): YAxisTemplate {
  const priceStep = 10 ** -pricePrecision;
  return {
    name: `ltxCompareScale${pricePrecision}`,
    minSpan: () => priceStep,
    displayValueToText: (value) => utils.formatPrecision(value, pricePrecision),
  };
}

/**
 * The name of `compareAxisTemplate(pricePrecision)`, registered first (y-axis templates are
 * global in klinecharts; registering a name again replaces it with the same template).
 */
function compareAxisName(pricePrecision: number): string {
  const template = compareAxisTemplate(pricePrecision);
  registerYAxis(template);
  return template.name;
}

/** The klinecharts calls that place a compare (a `Chart` is one). */
export type CompareChart = {
  createIndicator: (
    value: IndicatorCreate,
    isStack?: boolean
  ) => Nullable<string>;
  removeIndicator: (filter?: IndicatorFilter) => boolean;
  createYAxis: (yAxis: YAxisOverride) => Nullable<string>;
  removeYAxis: (filter: YAxisFilter) => boolean;
};

/**
 * Draws the compare indicator of `symbolKey` at `placement`: on the price pane's main scale,
 * on a new price scale of the price pane (created first, with the compared symbol's
 * `compareAxisTemplate` when its precision is known), or in a new pane. Returns the
 * indicator id, or `null` when klinecharts refused it (nothing is left behind).
 */
export function placeCompare(
  chart: CompareChart,
  symbolKey: string,
  placement: ComparePlacement
): string | null {
  const id = compareIndicatorId(symbolKey);
  switch (placement.kind) {
    case "main_scale":
      return chart.createIndicator(
        { name: COMPARE_INDICATOR_NAME, id, paneId: CANDLE_PANE_ID },
        true
      );
    case "own_scale": {
      const yAxisId = chart.createYAxis({
        paneId: CANDLE_PANE_ID,
        id: compareAxisId(symbolKey),
        position: placement.position,
        ...(placement.pricePrecision === null
          ? {}
          : { name: compareAxisName(placement.pricePrecision) }),
      });
      if (yAxisId === null) {
        return null;
      }
      const created = chart.createIndicator(
        { name: COMPARE_INDICATOR_NAME, id, paneId: CANDLE_PANE_ID, yAxisId },
        true
      );
      if (created === null) {
        chart.removeYAxis({ id: yAxisId });
      }
      return created;
    }
    case "own_pane":
      return chart.createIndicator({
        name: COMPARE_INDICATOR_NAME,
        id,
        paneId: comparePaneId(symbolKey),
      });
  }
}

/**
 * Removes the compare indicator of `symbolKey` and what its placement created: its price
 * scale (klinecharts removes a pane with its last indicator).
 */
export function unplaceCompare(chart: CompareChart, symbolKey: string): void {
  chart.removeIndicator({ id: compareIndicatorId(symbolKey) });
  chart.removeYAxis({ id: compareAxisId(symbolKey) });
}

/** A change of a chart's compare list. */
export type CompareChange =
  /** Add a symbol in a mode (Compare dialog: a row click, or its menu). */
  | { kind: "add"; symbolKey: string; mode: ChartCompareMode }
  /** Remove a symbol (legend trash, dialog). */
  | { kind: "remove"; symbolKey: string }
  /** Change the mode of a symbol (legend More → Pin to scale). */
  | { kind: "mode"; symbolKey: string; mode: ChartCompareMode }
  /** The legend eye. */
  | { kind: "visible"; symbolKey: string; visible: boolean }
  /** The compare settings dialog's Ok. */
  | {
      kind: "settings";
      symbolKey: string;
      mode: ChartCompareMode;
      priceSource: ChartComparePriceSource;
    }
  /** Merge all scales into one: every New price scale compare moves to the same % scale. */
  | { kind: "merge_scales" }
  /** Puts `item` back: its fields replace the stored ones, or it is inserted at `index` (undo). */
  | { kind: "restore"; item: ChartSettingsCompare; index: number };

function replaceItem(
  current: readonly ChartSettingsCompare[],
  symbolKey: string,
  update: (item: ChartSettingsCompare) => ChartSettingsCompare
): ChartSettingsCompare[] {
  return current.map((item) =>
    item.symbolKey === symbolKey ? update(item) : item
  );
}

/**
 * The compare list after `change`. An add of a listed symbol, or beyond `max` symbols in any
 * mix of modes, changes nothing; so does a change of a symbol that is not listed.
 */
export function applyCompareChange(
  current: readonly ChartSettingsCompare[],
  change: CompareChange,
  max: number = MAX_CHART_COMPARES
): ChartSettingsCompare[] {
  switch (change.kind) {
    case "add":
      return current.some((item) => item.symbolKey === change.symbolKey)
        ? [...current]
        : compareFromValues(
            current,
            [...current.map((item) => item.symbolKey), change.symbolKey],
            max,
            change.mode
          );
    case "remove":
      return removeCompare(current, change.symbolKey);
    case "mode":
      return replaceItem(current, change.symbolKey, (item) => ({
        ...item,
        mode: change.mode,
      }));
    case "visible":
      return replaceItem(current, change.symbolKey, (item) => ({
        ...item,
        visible: change.visible,
      }));
    case "settings":
      return replaceItem(current, change.symbolKey, (item) => ({
        ...item,
        mode: change.mode,
        priceSource: change.priceSource,
      }));
    case "merge_scales":
      return current.map((item) =>
        item.mode === "new_scale" ? { ...item, mode: "same_percent" } : item
      );
    case "restore": {
      const { item } = change;
      if (current.some((entry) => entry.symbolKey === item.symbolKey)) {
        return replaceItem(current, item.symbolKey, () => ({ ...item }));
      }
      if (current.length >= max) {
        return [...current];
      }
      const index = Math.min(Math.max(change.index, 0), current.length);
      return [...current.slice(0, index), { ...item }, ...current.slice(index)];
    }
  }
}

/** The undo label of a change (unverified). */
export function compareUndoLabel(change: CompareChange): string {
  switch (change.kind) {
    case "add":
      return "Add compare symbol";
    case "remove":
      return "Remove compare symbol";
    case "mode":
      return "Change compare scale";
    case "visible":
      return change.visible ? "Show compare symbol" : "Hide compare symbol";
    case "settings":
      return "Change compare settings";
    case "merge_scales":
      return "Merge all scales into one";
    case "restore":
      return "Restore compare symbol";
  }
}

/**
 * The changes that put back what `change` did between `before` and `after`, and the ones
 * that do it again. They touch only the symbols `change` touched, so later changes of other
 * symbols stay.
 */
export function compareUndoChanges(
  before: readonly ChartSettingsCompare[],
  after: readonly ChartSettingsCompare[],
  change: CompareChange
): { undo: CompareChange[]; redo: CompareChange[] } {
  const restore = (
    list: readonly ChartSettingsCompare[],
    symbolKey: string
  ): CompareChange[] => {
    const index = list.findIndex((item) => item.symbolKey === symbolKey);
    const item = list[index];
    return item === undefined ? [] : [{ kind: "restore", item, index }];
  };
  switch (change.kind) {
    case "add":
      return {
        undo: [{ kind: "remove", symbolKey: change.symbolKey }],
        redo: restore(after, change.symbolKey),
      };
    case "remove":
      return {
        undo: restore(before, change.symbolKey),
        redo: [change],
      };
    case "mode":
    case "visible":
    case "settings":
    case "restore": {
      const symbolKey =
        change.kind === "restore" ? change.item.symbolKey : change.symbolKey;
      return {
        undo: restore(before, symbolKey),
        redo: restore(after, symbolKey),
      };
    }
    case "merge_scales":
      return {
        undo: before
          .filter((item) => item.mode === "new_scale")
          .flatMap((item) => restore(before, item.symbolKey)),
        redo: [change],
      };
  }
}

/** Where a chart's compare list is read and written. */
export type CompareStore = {
  read: () => readonly ChartSettingsCompare[];
  write: (compare: ChartSettingsCompare[]) => void;
};

/** The compare list stored under the chart settings name `name`. */
export function chartCompareStore(name: string): CompareStore {
  return {
    read: () => loadChartSettings(name).compare,
    write: (compare) => {
      partialUpdateChartSettings(name, { compare });
      notifyChartSettingsUpdated(name);
    },
  };
}

function sameCompare(
  a: readonly ChartSettingsCompare[],
  b: readonly ChartSettingsCompare[]
): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function applyAll(
  current: readonly ChartSettingsCompare[],
  changes: readonly CompareChange[]
): ChartSettingsCompare[] {
  return changes.reduce<ChartSettingsCompare[]>(
    (list, change) => applyCompareChange(list, change),
    [...current]
  );
}

/**
 * Applies `change` to the stored compare list. A real change is one undo entry (add, remove,
 * mode, eye, settings and merge alike). Returns whether the list changed.
 */
export function changeCompare(
  store: CompareStore,
  change: CompareChange,
  push: (entry: UndoEntry) => void
): boolean {
  const before = store.read();
  const after = applyCompareChange(before, change);
  if (sameCompare(before, after)) {
    return false;
  }
  store.write(after);
  const { undo, redo } = compareUndoChanges(before, after, change);
  push({
    label: compareUndoLabel(change),
    undo: () => store.write(applyAll(store.read(), undo)),
    redo: () => store.write(applyAll(store.read(), redo)),
  });
  return true;
}
