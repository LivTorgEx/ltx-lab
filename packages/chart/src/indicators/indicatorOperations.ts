import { useMemo } from "react";
import type {
  AxisPosition,
  DomPosition,
  Indicator,
  IndicatorCreate,
  IndicatorFilter,
  Nullable,
  PaneOptions,
  PaneState,
  YAxis,
  YAxisFilter,
  YAxisOverride,
} from "klinecharts";

import { useChart } from "../context/chart";
import {
  NO_SCALE_AXIS_GAP,
  noScaleAxisCreateRange,
} from "../display/priceScaleRange";
import type {
  ChartIndicatorPin,
  ChartSettingsIndicator,
  IndicatorFigureStyles,
  IntervalVisibility,
} from "../types/client/chart";
import { useUndo } from "../undo/undoContext";
import type { UndoEntry } from "../undo/undoStack";
import {
  loadChartSettings,
  partialUpdateChartSettings,
  VOLUME_OVERLAY,
} from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import { indicatorLegendTitle } from "../utils/indicatorTooltip";
import {
  companionIndicatorId,
  indicatorCompanion,
} from "./indicatorCompanions";

/** The price pane; klinecharts creates it with the chart and never removes it. */
export const CANDLE_PANE_ID = "candle_pane";

/** The time axis pane; it has no indicators and always stays at the bottom. */
const X_AXIS_PANE_ID = "x_axis_pane";

/** What the operations read of an indicator on the chart. */
export type IndicatorView = Pick<
  Indicator,
  | "id"
  | "name"
  | "shortName"
  | "paneId"
  | "yAxisId"
  | "visible"
  | "zLevel"
  | "calcParams"
>;

/** What the operations read of a price scale. */
export type YAxisView = Pick<YAxis, "id" | "paneId" | "position">;

/** What the operations change of a pane's element (`getDom(paneId)`): whether it is shown. */
export type PaneElement = { style: Pick<CSSStyleDeclaration, "visibility"> };

/** The klinecharts calls the indicator operations use (a `Chart` is one). */
export type IndicatorChart = {
  createIndicator: (
    value: IndicatorCreate,
    isStack?: boolean
  ) => Nullable<string>;
  getIndicators: (filter?: IndicatorFilter) => IndicatorView[];
  overrideIndicator: (override: IndicatorCreate) => boolean;
  removeIndicator: (filter?: IndicatorFilter) => boolean;
  getPaneOptions: (id?: string) => Nullable<PaneOptions> | PaneOptions[];
  setPaneOptions: (options: Partial<PaneOptions>) => void;
  /**
   * The element of a pane (its canvases and price axes), or with `"yAxis"` the element of its
   * first axis' scale (`null` while that axis has no widget); `null` without such a pane.
   */
  getDom: (paneId: string, position?: DomPosition) => Nullable<PaneElement>;
  createYAxis: (yAxis: YAxisOverride) => Nullable<string>;
  overrideYAxis: (yAxis: YAxisOverride) => void;
  getYAxes: (filter: YAxisFilter) => YAxisView[];
};

/** Where the stored indicators of a chart live (the chart settings' `indicators`). */
export type IndicatorStore = {
  read: () => readonly ChartSettingsIndicator[];
  write: (indicators: readonly ChartSettingsIndicator[]) => void;
};

/** How a stored indicator's Style tab values reach the chart (`indicatorSettings.ts` supplies it). */
export type IndicatorStyleOf = (
  item: ChartSettingsIndicator
) => Pick<IndicatorCreate, "styles">;

export type IndicatorOperationsOptions = {
  chart: IndicatorChart;
  store: IndicatorStore;
  /** Records a change on the chart's undo history (`useUndo().push`). */
  push: (entry: UndoEntry) => void;
  /** The chart styles of a stored indicator's Style tab values; omitted: the template's. */
  styleOf?: IndicatorStyleOf;
};

/** Where a new indicator goes: the price pane, a new pane at the bottom, or a given pane. */
export type IndicatorPlacement =
  | { kind: "candle" }
  | { kind: "new" }
  | { kind: "pane"; paneId: string };

export type IndicatorCreateInput = {
  indicator: IndicatorCreate;
  placement: IndicatorPlacement;
  pin?: ChartIndicatorPin;
  style?: IndicatorFigureStyles;
  visibility?: IntervalVisibility;
};

/** Legend More → Move to. */
export type IndicatorPaneMove =
  | "pane_above"
  | "pane_below"
  | "new_pane_above"
  | "new_pane_below";

/** Legend More → Visual order. */
export type IndicatorVisualOrder = "front" | "back";

/** Pane buttons Move pane up / Move pane down. */
export type PaneMove = "up" | "down";

/**
 * A copied indicator (legend More → Copy): its stored settings without id and pane, and
 * whether it was on the price pane. Paste adds an equal indicator (the chart clipboard holds it).
 */
export type CopiedIndicator = {
  item: Omit<ChartSettingsIndicator, "id" | "paneOptions">;
  pane: "candle" | "own";
};

/** Menu and undo labels of the Pin to scale choices. */
export const INDICATOR_PIN_LABELS: Readonly<Record<ChartIndicatorPin, string>> =
  {
    pane_default: "Pin to default scale",
    right: "Pin to right scale",
    left: "Pin to left scale",
    new_right: "Pin to new right scale",
    new_left: "Pin to new left scale",
    none: "No scale",
  };

/**
 * The Pin to scale choice the menu marks for an indicator of `paneId` stored with `pin`
 * (missing: `pane_default`). `pane_default` keeps the indicator on the pane's own scale, its
 * first axis, the axis Pin to right (or left) scale picks when that scale is on the right (or
 * left): that choice is marked, so a new RSI on its pane's right scale marks Pin to right scale.
 */
export function checkedIndicatorPin(
  chart: Pick<IndicatorChart, "getYAxes">,
  paneId: string,
  pin: ChartIndicatorPin | undefined
): ChartIndicatorPin {
  const stored = pin ?? "pane_default";
  if (stored !== "pane_default") {
    return stored;
  }
  return chart.getYAxes({ paneId })[0]?.position ?? stored;
}

/**
 * The operations on the indicators of one chart, each with its undo entry. Stored indicators
 * (the chart settings' `indicators`) are written back after each change; an indicator that is
 * not stored (a PnL series, a read-only backtest indicator) changes on the chart only.
 */
export type IndicatorOperations = {
  /** Adds an indicator; returns its id, or `null` when the chart has no such template. */
  create: (input: IndicatorCreateInput) => string | null;
  setHidden: (id: string, hidden: boolean) => boolean;
  /**
   * Removes stored indicators in one undo entry, labelled `label` (default "Remove {name}").
   * This, Move to and an Add's undo can take the last expanded pane off: then another pane is
   * expanded (`keepExpandedPane`).
   */
  remove: (ids: readonly string[], label?: string) => boolean;
  moveToPane: (id: string, move: IndicatorPaneMove) => boolean;
  pinToScale: (id: string, pin: ChartIndicatorPin) => boolean;
  setVisualOrder: (id: string, order: IndicatorVisualOrder) => boolean;
  copy: (id: string) => CopiedIndicator | null;
  paste: (copied: CopiedIndicator) => string | null;
  /**
   * Maximize, collapse (minimize) or restore a pane; another maximized pane is restored. The
   * last expanded pane (normal or maximized) does not collapse. A change is one undo entry,
   * named after the pane button that makes it ("Maximize pane", "Restore pane", "Collapse pane",
   * "Expand pane").
   */
  setPaneState: (paneId: string, state: PaneState) => void;
  movePane: (paneId: string, move: PaneMove) => boolean;
  /** Removes the stored indicators of a pane in one undo entry ("Remove pane"). */
  removePane: (paneId: string) => boolean;
  /** Lock indicators: the pane separators stop moving. */
  setLocked: (locked: boolean) => void;
  /** Replaces a stored indicator (settings dialog Ok) in one undo entry labelled `label`. */
  update: (next: ChartSettingsIndicator, label: string) => boolean;
  /** Shows the stored indicators `visible` accepts and hides the others; not stored, no undo. */
  applyVisibility: (visible: (item: ChartSettingsIndicator) => boolean) => void;
  /** Creates every stored indicator on the chart, in its pane, pin and visual order. */
  restore: () => void;
};

function assertNever(value: never): never {
  throw new Error(`Unexpected value: ${String(value)}`);
}

/** The content panes (all but the time axis) of `chart`, top to bottom. */
function panesInOrder(chart: Pick<IndicatorChart, "getPaneOptions">) {
  const options = chart.getPaneOptions();
  const panes = Array.isArray(options) ? options : [];
  return panes
    .filter(({ id }) => id !== X_AXIS_PANE_ID)
    .map((pane, index) => ({ pane, index }))
    .sort((a, b) => a.pane.order - b.pane.order || a.index - b.index)
    .map(({ pane }) => pane);
}

/** The ids of the content panes of `chart`, top to bottom (klinecharts sorts them by `order`). */
export function paneSequence(
  chart: Pick<IndicatorChart, "getPaneOptions">
): string[] {
  return panesInOrder(chart).map(({ id }) => id);
}

/** A content pane of the chart and its state (normal, maximized or collapsed). */
export type PaneStateView = { id: string; state: PaneState };

/** The content panes of `chart` with their states, top to bottom (`paneSequence`). */
export function paneStates(
  chart: Pick<IndicatorChart, "getPaneOptions">
): PaneStateView[] {
  return panesInOrder(chart).map(({ id, state }) => ({ id, state }));
}

/**
 * Gives the panes of `sequence` orders that put them in that order. The orders are negative,
 * so a pane created later (order 0) is still added at the bottom, as klinecharts adds it.
 */
function applyPaneSequence(chart: IndicatorChart, sequence: readonly string[]) {
  const orders = new Map(
    panesInOrder(chart).map(({ id, order }) => [id, order])
  );
  sequence.forEach((id, index) => {
    const order = index - sequence.length;
    const current = orders.get(id);
    if (current !== undefined && current !== order) {
      chart.setPaneOptions({ id, order });
    }
  });
}

/**
 * A collapsed pane keeps only its legend, as TradingView's does. klinecharts still draws a
 * minimized pane (its series squashed into the pane's `minHeight`, its grid, drawings, price axis
 * labels and crosshair), so the pane's element is hidden while it is collapsed and shown in every
 * other state. The legend layer over the chart (`ChartLegend`) keeps the pane's rows and buttons,
 * and the pane still takes the pointer: klinecharts finds the pane under it by its bounds.
 */
function showPaneDrawing(
  chart: Pick<IndicatorChart, "getDom">,
  paneId: string,
  state: PaneState
) {
  const element = chart.getDom(paneId);
  if (element !== null) {
    element.style.visibility = state === "minimize" ? "hidden" : "";
  }
}

/** What `keepExpandedPane` reads and changes of a chart (a `Chart` is one). */
export type ExpandedPaneChart = Pick<
  IndicatorChart,
  "getPaneOptions" | "setPaneOptions" | "getDom"
>;

/**
 * Keeps a content pane of `chart` expanded (normal or maximized). klinecharts gives the height
 * the panes leave only to an expanded pane, so with every pane collapsed the chart under their
 * legend strips is empty. The pane buttons never collapse the last expanded pane, but taking
 * that pane off with its last indicator can leave only collapsed panes: then the price pane
 * (else the top pane) is expanded again. A chart without panes (disposed) is left as it is.
 */
export function keepExpandedPane(chart: ExpandedPaneChart): void {
  const panes = panesInOrder(chart);
  if (panes.some(({ state }) => state !== "minimize")) {
    return;
  }
  const pane = panes.find(({ id }) => id === CANDLE_PANE_ID) ?? panes[0];
  if (pane === undefined) {
    return;
  }
  chart.setPaneOptions({ id: pane.id, state: "normal" });
  showPaneDrawing(chart, pane.id, "normal");
}

/** The undo label of a pane going from `from` to `to`: the name of the pane button that does it. */
function paneStateLabel(from: PaneState, to: PaneState): string {
  switch (to) {
    case "maximize":
      return "Maximize pane";
    case "minimize":
      return "Collapse pane";
    case "normal":
      return from === "maximize" ? "Restore pane" : "Expand pane";
    default:
      return assertNever(to);
  }
}

/**
 * Gives the panes of `states` that are still on the chart their state, then keeps a pane
 * expanded. The maximized pane goes last, after the pane it took over from is restored, so the
 * chart never has two maximized panes.
 */
function applyPaneStates(
  chart: ExpandedPaneChart,
  states: readonly PaneStateView[]
) {
  const current = new Map(
    panesInOrder(chart).map((pane) => [pane.id, pane.state])
  );
  const apply = ({ id, state }: PaneStateView) => {
    const was = current.get(id);
    if (was === undefined || was === state) {
      return;
    }
    chart.setPaneOptions({ id, state });
    showPaneDrawing(chart, id, state);
  };
  states.filter(({ state }) => state !== "maximize").forEach(apply);
  states.filter(({ state }) => state === "maximize").forEach(apply);
  keepExpandedPane(chart);
}

/**
 * `keepExpandedPane` once the current effects are done. A component that draws an indicator
 * in a pane of its own runs it from the cleanup that takes the indicator off: a placement of
 * the same render (another pane or scale) puts a pane back first, so only a removal expands
 * another pane.
 */
export function keepExpandedPaneAfterEffects(chart: ExpandedPaneChart): void {
  queueMicrotask(() => keepExpandedPane(chart));
}

/** `sequence` with `paneId` swapped with its neighbour above or below; `null` at an end. */
function swappedSequence(
  sequence: readonly string[],
  paneId: string,
  move: PaneMove
): string[] | null {
  const index = sequence.indexOf(paneId);
  const other = move === "up" ? index - 1 : index + 1;
  const neighbour = sequence[other];
  if (index < 0 || neighbour === undefined) {
    return null;
  }
  const next = [...sequence];
  next[index] = neighbour;
  next[other] = paneId;
  return next;
}

/** The calc params klinecharts resolved, when every one is a finite number. */
function numericCalcParams(
  view: Pick<IndicatorView, "calcParams"> | undefined
): number[] | null {
  if (view === undefined || view.calcParams.length === 0) {
    return null;
  }
  const numbers = view.calcParams.filter(
    (value): value is number =>
      typeof value === "number" && Number.isFinite(value)
  );
  return numbers.length === view.calcParams.length ? numbers : null;
}

/** What the companion pairing reads of an indicator. */
type CompanionSource = Pick<
  IndicatorView,
  "id" | "name" | "visible" | "calcParams"
>;

/** The klinecharts calls that keep a companion in step (the settings preview's chart has them). */
export type CompanionChart = {
  getIndicators: (filter?: IndicatorFilter) => CompanionSource[];
  overrideIndicator: (override: IndicatorCreate) => boolean;
};

/**
 * The companion of the indicator `main` as klinecharts creates or overrides it (Seasonality's
 * projection, `indicatorCompanions.ts`): its indicator's visibility and first inputs. `null`
 * for an indicator without a companion.
 */
function companionOf(main: CompanionSource): IndicatorCreate | null {
  const companion = indicatorCompanion(main.name);
  if (companion === undefined) {
    return null;
  }
  const params = numericCalcParams(main);
  return {
    name: companion.name,
    id: companionIndicatorId(main.id),
    visible: main.visible,
    ...(params === null
      ? {}
      : { calcParams: params.slice(0, companion.inputCount) }),
  };
}

/**
 * Gives the companion of indicator `id` on the chart its indicator's visibility and inputs
 * (the settings dialog's preview, and every operation below). A missing companion stays
 * missing.
 */
export function syncIndicatorCompanion(
  chart: CompanionChart,
  id: string
): void {
  const main = chart.getIndicators({ id })[0];
  const next = main === undefined ? null : companionOf(main);
  const current =
    next === null
      ? undefined
      : chart.getIndicators({ id: companionIndicatorId(id) })[0];
  if (next === null || current === undefined) {
    return;
  }
  const params = next.calcParams ?? [];
  const sameParams =
    params.length === 0 ||
    (params.length === current.calcParams.length &&
      params.every((value, index) => current.calcParams[index] === value));
  if (current.visible !== next.visible || !sameParams) {
    chart.overrideIndicator(next);
  }
}

/** A new indicator id: name and calc params, then `_2`, `_3`… (the Indicators dialog rule). */
export function nextIndicatorId(
  indicator: IndicatorCreate,
  existing: readonly Pick<ChartSettingsIndicator, "id">[]
): string {
  const params = indicator.calcParams ?? [];
  const base =
    params.length > 0
      ? `${indicator.name}_${params.join("_")}`
      : indicator.name;
  let id = base;
  let instance = 2;
  while (existing.some((item) => item.id === id)) {
    id = `${base}_${instance}`;
    instance += 1;
  }
  return id;
}

function replaceItem(
  list: readonly ChartSettingsIndicator[],
  item: ChartSettingsIndicator
): ChartSettingsIndicator[] {
  return list.map((entry) => (entry.id === item.id ? item : entry));
}

/** `list` with `items` put back at their former indexes. */
function insertItems(
  list: readonly ChartSettingsIndicator[],
  items: readonly { item: ChartSettingsIndicator; index: number }[]
): ChartSettingsIndicator[] {
  const next = list.filter(
    (entry) => !items.some(({ item }) => item.id === entry.id)
  );
  [...items]
    .sort((a, b) => a.index - b.index)
    .forEach(({ item, index }) => {
      next.splice(Math.min(index, next.length), 0, item);
    });
  return next;
}

/** The No-scale axes each chart created (they have no widget, so their position is not a scale). */
const hiddenAxesByChart = new WeakMap<IndicatorChart, Set<string>>();

function hiddenAxesOf(chart: IndicatorChart): Set<string> {
  const known = hiddenAxesByChart.get(chart);
  if (known !== undefined) {
    return known;
  }
  const created = new Set<string>();
  hiddenAxesByChart.set(chart, created);
  return created;
}

/** Whether `axisId` is a No-scale axis the indicator operations created on `chart` (no widget). */
export function isNoScaleAxis(chart: IndicatorChart, axisId: string): boolean {
  return hiddenAxesByChart.get(chart)?.has(axisId) ?? false;
}

/**
 * What a new axis of a pin shows: a price scale (`scale`), No scale with the data over the
 * pane height (`no_scale`), or Volume's No scale with its bars in the bottom fifth of the pane,
 * under the pane's other series (`volume_no_scale`, Volume under the candles).
 */
type NewAxis = "scale" | "no_scale" | "volume_no_scale";

/**
 * Shows the own price scale of a pane under the candles (its first axis, which klinecharts
 * keeps while the pane exists) only while an indicator of the pane is on it. With every
 * indicator of the pane on another axis (a left or new scale, No scale) that axis has no data,
 * and its widget would label klinecharts' empty range (10, 6, 2) and the crosshair on it. The
 * price pane's scale always shows the candles.
 */
function showUsedPaneScale(
  chart: Pick<
    IndicatorChart,
    "getYAxes" | "getIndicators" | "getDom" | "overrideYAxis"
  >,
  paneId: string
) {
  if (paneId === CANDLE_PANE_ID) {
    return;
  }
  const axis = chart.getYAxes({ paneId })[0];
  if (axis === undefined) {
    return;
  }
  const used = chart
    .getIndicators({ paneId })
    .some(({ yAxisId }) => yAxisId === axis.id);
  if (used !== (chart.getDom(paneId, "yAxis") !== null)) {
    chart.overrideYAxis({ paneId, id: axis.id, needWidget: used });
  }
}

/** The indicator operations of `chart`, writing stored indicators to `store`. */
export function indicatorOperations({
  chart,
  store,
  push,
  styleOf,
}: IndicatorOperationsOptions): IndicatorOperations {
  const hiddenAxes = hiddenAxesOf(chart);

  const view = (id: string): IndicatorView | undefined =>
    chart.getIndicators({ id })[0];

  const storedItem = (id: string): ChartSettingsIndicator | undefined =>
    store.read().find((item) => item.id === id);

  /** Takes indicator `id` (template `name`) and its companion off the chart. */
  const takeOff = (id: string, name: string) => {
    const paneId = view(id)?.paneId;
    chart.removeIndicator({ id });
    if (indicatorCompanion(name) !== undefined) {
      chart.removeIndicator({ id: companionIndicatorId(id) });
    }
    if (paneId !== undefined) {
      showUsedPaneScale(chart, paneId);
    }
  };

  /** Puts the companion of indicator `id` on the price pane, or brings it up to date. */
  const placeCompanion = (id: string) => {
    const main = view(id);
    const companion = main === undefined ? null : companionOf(main);
    if (companion === null) {
      return;
    }
    if (view(companionIndicatorId(id)) === undefined) {
      chart.createIndicator({ ...companion, paneId: CANDLE_PANE_ID }, true);
      return;
    }
    syncIndicatorCompanion(chart, id);
  };

  const titleOf = (id: string, item?: ChartSettingsIndicator): string => {
    const current = view(id);
    if (current !== undefined) {
      return indicatorLegendTitle(current);
    }
    const name = item?.indicator.name ?? id;
    return indicatorLegendTitle({
      name,
      shortName: item?.indicator.shortName ?? name,
    });
  };

  /**
   * Stores `list` with each indicator's pane as the chart has it, ordered by pane from top to
   * bottom, so a restore creates the panes in the order they are shown.
   */
  const persist = (
    list: readonly ChartSettingsIndicator[],
    sequence: readonly string[] = paneSequence(chart)
  ) => {
    const panes = new Map(
      chart.getIndicators().map(({ id, paneId }) => [id, paneId])
    );
    let previousKey = 0;
    const keyed = list.map((item, index) => {
      const paneId = panes.get(item.id);
      const position = paneId === undefined ? -1 : sequence.indexOf(paneId);
      const key = position < 0 ? previousKey : position;
      previousKey = key;
      return {
        item:
          paneId === undefined || item.paneOptions?.id === paneId
            ? item
            : { ...item, paneOptions: { id: paneId } },
        key,
        index,
      };
    });
    store.write(
      keyed
        .sort((a, b) => a.key - b.key || a.index - b.index)
        .map(({ item }) => item)
    );
  };

  /**
   * A new axis of `paneId`. A No-scale axis has no widget: its data fills the pane height, and
   * Volume's (`NO_SCALE_AXIS_GAP`, `noScaleAxisCreateRange`) the bottom fifth of the pane.
   */
  const createAxis = (
    paneId: string,
    position: AxisPosition,
    axis: NewAxis
  ): string | null => {
    const id = chart.createYAxis({
      paneId,
      position,
      ...(axis === "scale" ? {} : { needWidget: false }),
      ...(axis === "volume_no_scale"
        ? {
            gap: { ...NO_SCALE_AXIS_GAP },
            createRange: noScaleAxisCreateRange,
          }
        : {}),
    });
    if (id !== null && axis !== "scale") {
      hiddenAxes.add(id);
    }
    return id;
  };

  /**
   * The axis `pin` puts the indicator `name` of `paneId` on, created when it does not exist
   * yet.
   */
  const axisFor = (
    paneId: string,
    pin: ChartIndicatorPin,
    name: string
  ): string | null => {
    const axes = chart.getYAxes({ paneId });
    switch (pin) {
      case "pane_default":
        return axes[0]?.id ?? null;
      case "right":
      case "left":
        return (
          axes.find((axis) => axis.position === pin && !hiddenAxes.has(axis.id))
            ?.id ?? createAxis(paneId, pin, "scale")
        );
      case "new_right":
        return createAxis(paneId, "right", "scale");
      case "new_left":
        return createAxis(paneId, "left", "scale");
      case "none":
        return createAxis(
          paneId,
          "right",
          name === VOLUME_OVERLAY.indicator.name
            ? "volume_no_scale"
            : "no_scale"
        );
      default:
        return assertNever(pin);
    }
  };

  const applyPin = (id: string, pin: ChartIndicatorPin): boolean => {
    const current = view(id);
    if (current === undefined) {
      return false;
    }
    const yAxisId = axisFor(current.paneId, pin, current.name);
    if (yAxisId === null) {
      return false;
    }
    if (yAxisId !== current.yAxisId) {
      chart.overrideIndicator({ id, name: current.name, yAxisId });
    }
    showUsedPaneScale(chart, current.paneId);
    return true;
  };

  /** Creates the stored `item` on the chart in `paneId` (a new pane when omitted). */
  const place = (
    item: ChartSettingsIndicator,
    paneId: string | undefined
  ): string | null => {
    const created = chart.createIndicator(
      {
        ...item.indicator,
        ...(styleOf === undefined ? {} : styleOf(item)),
        id: item.id,
        ...(paneId === undefined ? {} : { paneId }),
        ...(item.zLevel === undefined ? {} : { zLevel: item.zLevel }),
      },
      true
    );
    if (created === null) {
      return null;
    }
    const pin = item.pin ?? "pane_default";
    if (pin !== "pane_default") {
      applyPin(item.id, pin);
    }
    placeCompanion(item.id);
    const placed = view(item.id);
    if (placed !== undefined) {
      showUsedPaneScale(chart, placed.paneId);
    }
    return created;
  };

  /** Puts back what a removed indicator showed (runtime visibility and visual order). */
  const restoreView = (before: IndicatorView) => {
    const current = view(before.id);
    if (
      current !== undefined &&
      (current.visible !== before.visible || current.zLevel !== before.zLevel)
    ) {
      chart.overrideIndicator({
        id: before.id,
        name: before.name,
        visible: before.visible,
        zLevel: before.zLevel,
      });
      syncIndicatorCompanion(chart, before.id);
    }
  };

  const createWith = (
    input: IndicatorCreateInput,
    verb: "Add" | "Paste"
  ): string | null => {
    const before = store.read();
    const id = nextIndicatorId(input.indicator, before);
    const draft: ChartSettingsIndicator = {
      id,
      indicator: { ...input.indicator },
      isStack: true,
      ...(input.pin === undefined || input.pin === "pane_default"
        ? {}
        : { pin: input.pin }),
      ...(input.style === undefined ? {} : { style: input.style }),
      ...(input.visibility === undefined
        ? {}
        : { visibility: input.visibility }),
    };
    const target = (() => {
      switch (input.placement.kind) {
        case "candle":
          return CANDLE_PANE_ID;
        case "new":
          return undefined;
        case "pane":
          return input.placement.paneId;
        default:
          return assertNever(input.placement);
      }
    })();
    if (place(draft, target) === null) {
      return null;
    }
    const placed = view(id);
    const calcParams = numericCalcParams(placed);
    const item: ChartSettingsIndicator = {
      ...draft,
      indicator:
        calcParams === null
          ? draft.indicator
          : { ...draft.indicator, calcParams },
      ...(placed === undefined ? {} : { paneOptions: { id: placed.paneId } }),
    };
    persist([...before, item]);
    const index = store.read().findIndex((entry) => entry.id === id);
    push({
      label: `${verb} ${titleOf(id, item)}`,
      undo: () => {
        takeOff(id, item.indicator.name);
        keepExpandedPane(chart);
        persist(store.read().filter((entry) => entry.id !== id));
      },
      redo: () => {
        place(item, item.paneOptions?.id);
        persist(insertItems(store.read(), [{ item, index }]));
      },
    });
    return id;
  };

  const remove = (ids: readonly string[], label?: string): boolean => {
    const before = store.read();
    const removed = before.flatMap((item, index) =>
      ids.includes(item.id) ? [{ item, index, view: view(item.id) }] : []
    );
    const [first] = removed;
    if (first === undefined) {
      return false;
    }
    const title = label ?? `Remove ${titleOf(first.item.id, first.item)}`;
    const sequence = paneSequence(chart);
    const removedIds = removed.map(({ item }) => item.id);
    const apply = () => {
      removed.forEach(({ item }) => takeOff(item.id, item.indicator.name));
      keepExpandedPane(chart);
      persist(store.read().filter((entry) => !removedIds.includes(entry.id)));
    };
    apply();
    push({
      label: title,
      undo: () => {
        removed.forEach(({ item, view: before }) => {
          if (before !== undefined && place(item, before.paneId) !== null) {
            restoreView(before);
          }
        });
        applyPaneSequence(chart, sequence);
        persist(insertItems(store.read(), removed), sequence);
      },
      redo: apply,
    });
    return true;
  };

  const setHidden = (id: string, hidden: boolean): boolean => {
    const current = view(id);
    if (current === undefined || current.visible === !hidden) {
      return false;
    }
    const apply = (visible: boolean) => {
      chart.overrideIndicator({ id, name: current.name, visible });
      syncIndicatorCompanion(chart, id);
      const item = storedItem(id);
      if (item !== undefined) {
        persist(
          replaceItem(store.read(), {
            ...item,
            indicator: { ...item.indicator, visible },
          })
        );
      }
    };
    apply(!hidden);
    push({
      label: `${hidden ? "Hide" : "Show"} ${indicatorLegendTitle(current)}`,
      undo: () => apply(hidden),
      redo: () => apply(!hidden),
    });
    return true;
  };

  const moveToPane = (id: string, move: IndicatorPaneMove): boolean => {
    const item = storedItem(id);
    const current = view(id);
    if (item === undefined || current === undefined) {
      return false;
    }
    const sequence = paneSequence(chart);
    const position = sequence.indexOf(current.paneId);
    const target = (() => {
      switch (move) {
        case "pane_above":
          return { paneId: sequence[position - 1], insertAt: null };
        case "pane_below":
          return { paneId: sequence[position + 1], insertAt: null };
        case "new_pane_above":
          return { paneId: undefined, insertAt: position };
        case "new_pane_below":
          return { paneId: undefined, insertAt: position + 1 };
        default:
          return assertNever(move);
      }
    })();
    if (target.insertAt === null && target.paneId === undefined) {
      return false;
    }
    const before = store.read();
    // No scale draws an indicator over the series of its pane without a scale (Volume in the
    // bottom fifth, under the candles). A new pane holds only the moved indicator, so it takes
    // that pane's own scale and fills the pane.
    const moving: ChartSettingsIndicator =
      target.insertAt !== null && item.pin === "none"
        ? { ...item, pin: "pane_default" }
        : item;
    takeOff(id, item.indicator.name);
    if (place(moving, target.paneId) === null) {
      place(item, current.paneId);
      restoreView(current);
      applyPaneSequence(chart, sequence);
      keepExpandedPane(chart);
      return false;
    }
    restoreView(current);
    // The pane the indicator left is gone with its last indicator.
    keepExpandedPane(chart);
    const moved = view(id);
    if (moved === undefined) {
      return false;
    }
    const existing = new Set(paneSequence(chart));
    const withNew = [...sequence];
    if (target.insertAt !== null) {
      withNew.splice(target.insertAt, 0, moved.paneId);
    }
    const after = withNew.filter((paneId) => existing.has(paneId));
    applyPaneSequence(chart, after);
    const movedItem: ChartSettingsIndicator = {
      ...moving,
      isStack: true,
      paneOptions: { id: moved.paneId },
    };
    persist(replaceItem(before, movedItem), after);
    const stored = store.read();
    push({
      label: `Move ${indicatorLegendTitle(current)}`,
      undo: () => {
        takeOff(id, item.indicator.name);
        if (place(item, current.paneId) !== null) {
          restoreView(current);
        }
        applyPaneSequence(chart, sequence);
        keepExpandedPane(chart);
        store.write(before);
      },
      redo: () => {
        takeOff(id, item.indicator.name);
        if (place(movedItem, moved.paneId) !== null) {
          restoreView(current);
        }
        applyPaneSequence(chart, after);
        keepExpandedPane(chart);
        store.write(stored);
      },
    });
    return true;
  };

  const pinToScale = (id: string, pin: ChartIndicatorPin): boolean => {
    const current = view(id);
    if (current === undefined) {
      return false;
    }
    const item = storedItem(id);
    const previous = item?.pin ?? "pane_default";
    const apply = (next: ChartIndicatorPin) => {
      if (!applyPin(id, next)) {
        return false;
      }
      const stored = storedItem(id);
      if (stored !== undefined) {
        persist(replaceItem(store.read(), { ...stored, pin: next }));
      }
      return true;
    };
    if (!apply(pin)) {
      return false;
    }
    push({
      label: `${INDICATOR_PIN_LABELS[pin]}: ${indicatorLegendTitle(current)}`,
      undo: () => {
        apply(previous);
      },
      redo: () => {
        apply(pin);
      },
    });
    return true;
  };

  const setVisualOrder = (id: string, order: IndicatorVisualOrder): boolean => {
    const current = view(id);
    if (current === undefined) {
      return false;
    }
    const others = chart
      .getIndicators({ paneId: current.paneId })
      .filter((other) => other.id !== id)
      .map(({ zLevel }) => zLevel);
    if (others.length === 0) {
      return false;
    }
    const zLevel =
      order === "front" ? Math.max(...others) + 1 : Math.min(...others) - 1;
    if (
      (order === "front" && current.zLevel >= zLevel) ||
      (order === "back" && current.zLevel <= zLevel)
    ) {
      return false;
    }
    const previous = current.zLevel;
    const apply = (level: number) => {
      chart.overrideIndicator({ id, name: current.name, zLevel: level });
      const item = storedItem(id);
      if (item !== undefined) {
        persist(replaceItem(store.read(), { ...item, zLevel: level }));
      }
    };
    apply(zLevel);
    push({
      label: `${order === "front" ? "Bring to front" : "Send to back"}: ${indicatorLegendTitle(current)}`,
      undo: () => apply(previous),
      redo: () => apply(zLevel),
    });
    return true;
  };

  const copy = (id: string): CopiedIndicator | null => {
    const item = storedItem(id);
    const current = view(id);
    if (item === undefined) {
      return null;
    }
    const paneId = current?.paneId ?? item.paneOptions?.id;
    return {
      item: {
        indicator: { ...item.indicator },
        isStack: item.isStack,
        ...(item.pin === undefined ? {} : { pin: item.pin }),
        ...(item.style === undefined ? {} : { style: item.style }),
        ...(item.visibility === undefined
          ? {}
          : { visibility: item.visibility }),
      },
      pane: paneId === CANDLE_PANE_ID ? "candle" : "own",
    };
  };

  const paste = (copied: CopiedIndicator): string | null =>
    createWith(
      {
        indicator: { ...copied.item.indicator },
        placement:
          copied.pane === "candle" ? { kind: "candle" } : { kind: "new" },
        ...(copied.item.pin === undefined ? {} : { pin: copied.item.pin }),
        ...(copied.item.style === undefined
          ? {}
          : { style: copied.item.style }),
        ...(copied.item.visibility === undefined
          ? {}
          : { visibility: copied.item.visibility }),
      },
      "Paste"
    );

  const setPaneState = (paneId: string, state: PaneState) => {
    const panes = panesInOrder(chart);
    if (
      state === "minimize" &&
      !panes.some((pane) => pane.id !== paneId && pane.state !== "minimize")
    ) {
      // The last expanded pane stays expanded (`keepExpandedPane`).
      return;
    }
    const before = paneStates(chart);
    if (state === "maximize") {
      panes
        .filter((pane) => pane.id !== paneId && pane.state === "maximize")
        .forEach((pane) =>
          chart.setPaneOptions({ id: pane.id, state: "normal" })
        );
    }
    chart.setPaneOptions({ id: paneId, state });
    showPaneDrawing(chart, paneId, state);
    const after = new Map(
      paneStates(chart).map((pane) => [pane.id, pane.state])
    );
    const changed = before.filter(
      (pane) => (after.get(pane.id) ?? pane.state) !== pane.state
    );
    const previous = changed.find((pane) => pane.id === paneId)?.state;
    if (previous === undefined) {
      return;
    }
    push({
      label: paneStateLabel(previous, state),
      undo: () => applyPaneStates(chart, changed),
      redo: () =>
        applyPaneStates(
          chart,
          changed.map((pane) => ({
            id: pane.id,
            state: after.get(pane.id) ?? pane.state,
          }))
        ),
    });
  };

  const movePane = (paneId: string, move: PaneMove): boolean => {
    const sequence = paneSequence(chart);
    const next = swappedSequence(sequence, paneId, move);
    if (next === null) {
      return false;
    }
    const before = store.read();
    applyPaneSequence(chart, next);
    persist(before, next);
    const after = store.read();
    push({
      label: move === "up" ? "Move pane up" : "Move pane down",
      undo: () => {
        applyPaneSequence(chart, sequence);
        store.write(before);
      },
      redo: () => {
        applyPaneSequence(chart, next);
        store.write(after);
      },
    });
    return true;
  };

  const removePane = (paneId: string): boolean => {
    const stored = new Set(store.read().map(({ id }) => id));
    const ids = chart
      .getIndicators({ paneId })
      .map(({ id }) => id)
      .filter((id) => stored.has(id));
    return remove(ids, "Remove pane");
  };

  const setLocked = (locked: boolean) => {
    panesInOrder(chart)
      .filter((pane) => pane.dragEnabled === locked)
      .forEach((pane) =>
        chart.setPaneOptions({ id: pane.id, dragEnabled: !locked })
      );
  };

  const update = (next: ChartSettingsIndicator, label: string): boolean => {
    const previous = storedItem(next.id);
    if (previous === undefined) {
      return false;
    }
    const apply = (
      target: ChartSettingsIndicator,
      from: ChartSettingsIndicator
    ) => {
      const current = view(target.id);
      if (current !== undefined) {
        chart.overrideIndicator({
          ...target.indicator,
          ...(styleOf === undefined ? {} : styleOf(target)),
          id: target.id,
          ...(target.zLevel === undefined ? {} : { zLevel: target.zLevel }),
        });
        const pin = target.pin ?? "pane_default";
        if (pin !== (from.pin ?? "pane_default")) {
          applyPin(target.id, pin);
        }
        syncIndicatorCompanion(chart, target.id);
      }
      persist(replaceItem(store.read(), target));
    };
    apply(next, previous);
    push({
      label,
      undo: () => apply(previous, next),
      redo: () => apply(next, previous),
    });
    return true;
  };

  const applyVisibility = (
    visible: (item: ChartSettingsIndicator) => boolean
  ) => {
    store.read().forEach((item) => {
      const current = view(item.id);
      const shown = item.indicator.visible !== false && visible(item);
      if (current !== undefined && current.visible !== shown) {
        chart.overrideIndicator({
          id: item.id,
          name: current.name,
          visible: shown,
        });
        syncIndicatorCompanion(chart, item.id);
      }
    });
  };

  const restore = () => {
    store.read().forEach((item) => {
      if (view(item.id) === undefined) {
        place(item, item.paneOptions?.id);
      }
    });
  };

  return {
    create: (input) => createWith(input, "Add"),
    setHidden,
    remove,
    moveToPane,
    pinToScale,
    setVisualOrder,
    copy,
    paste,
    setPaneState,
    movePane,
    removePane,
    setLocked,
    update,
    applyVisibility,
    restore,
  };
}

/** The stored indicators of the chart settings `settingsName`; a write tells the chart. */
export function chartSettingsIndicatorStore(
  settingsName: string
): IndicatorStore {
  return {
    read: () => loadChartSettings(settingsName).indicators,
    write: (indicators) => {
      partialUpdateChartSettings(settingsName, {
        indicators: [...indicators],
      });
      notifyChartSettingsUpdated(settingsName);
    },
  };
}

/** What a chart part adds to the indicator operations it uses. */
export type IndicatorOperationsExtras = Pick<
  IndicatorOperationsOptions,
  "styleOf"
>;

/**
 * The indicator operations of the chart in context, storing to `settingsName` and recording
 * undo entries on the chart's undo history; `null` until the chart exists.
 */
export function useIndicatorOperations(
  settingsName: string,
  extras: IndicatorOperationsExtras = {}
): IndicatorOperations | null {
  const chart = useChart();
  const { push } = useUndo();
  const { styleOf } = extras;
  return useMemo(
    () =>
      chart === null
        ? null
        : indicatorOperations({
            chart,
            store: chartSettingsIndicatorStore(settingsName),
            push,
            ...(styleOf === undefined ? {} : { styleOf }),
          }),
    [chart, settingsName, push, styleOf]
  );
}
