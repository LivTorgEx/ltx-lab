import {
  registerYAxis,
  type AxisCreateRangeCallback,
  type AxisGap,
  type AxisRange,
  type Chart,
  type KLineData,
  type VisibleRange,
  type YAxis,
  type YAxisFilter,
  type YAxisOverride,
} from "klinecharts";

import { seriesRows } from "../chartTypes/seriesGeometry";
import type {
  ChartPriceScale,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import type { UndoEntry } from "../undo/undoStack";
import {
  firstVisibleClose,
  indexedAxisRange,
  linearAxisRange,
  logAxisRange,
  logAxisTicks,
  minPositivePrice,
  percentAxisRange,
  priceScaleAxisName,
  priceStepTicks,
  rebasedValueToReal,
  regularAxisTemplate,
  valueToLogReal,
  visibleBars,
  type PriceTickLabels,
} from "./priceScale";

/** The gaps klinecharts keeps above and below the data (its y-axis default): 20 % and 10 %. */
export const PRICE_AXIS_GAP: Readonly<Required<AxisGap>> = {
  top: 0.2,
  bottom: 0.1,
};

/** The gaps as fractions of the data span. */
export type GapRates = { top: number; bottom: number };

/** The gaps of an axis `height` pixels high: a gap of 1 or more is pixels (klinecharts' rule). */
export function gapRates(gap: AxisGap, height: number): GapRates {
  const rate = (value: number) =>
    value >= 1 ? (height > 0 ? value / height : 0) : value;
  return {
    top: rate(gap.top ?? PRICE_AXIS_GAP.top),
    bottom: rate(gap.bottom ?? PRICE_AXIS_GAP.bottom),
  };
}

/**
 * Lock price to bar ratio: the price units one bar width spans, as the menu shows it
 * (realRange ÷ height × bar space). `null` without a size or a range.
 */
export function lockRatioOf(
  range: Pick<AxisRange, "realRange">,
  height: number,
  barSpace: number
): number | null {
  return height > 0 && barSpace > 0 && range.realRange > 0
    ? (range.realRange / height) * barSpace
    : null;
}

/**
 * Why Lock price to bar ratio cannot be chosen on Percent, Indexed to 100 and Logarithmic
 * (unverified).
 */
export const LOCK_RATIO_REASON = "Available on the regular scale";

/**
 * Whether the lock applies on `mode`: price units per bar exist on the Regular scale only
 * (unverified).
 */
export function lockRatioApplies(mode: ChartPriceScale): boolean {
  return mode === "linear";
}

/**
 * The data range klinecharts turns into a shown range whose ratio is `ratio`: the shown span is
 * `ratio × height ÷ barSpace`, centred on `center`; klinecharts adds the gaps to the data
 * range, so the data range is the shown span without them.
 */
export function lockedAxisRange(
  center: number,
  ratio: number,
  height: number,
  barSpace: number,
  rates: GapRates
): AxisRange {
  const shown = (ratio * height) / barSpace;
  const data = shown / (1 + rates.top + rates.bottom);
  // klinecharts shows [from − data × bottom, to + data × top]; its middle is `center`.
  const from = center - shown / 2 + data * rates.bottom;
  return linearAxisRange({ from, to: from + data });
}

/**
 * The data range klinecharts shows as `shown`: `shown` without the gaps. A range kept by Auto
 * off is returned by `createRange` this way, so the axis stays where it was.
 */
export function unpaddedAxisRange(
  shown: AxisRange,
  rates: GapRates
): AxisRange {
  const realRange = shown.realRange / (1 + rates.top + rates.bottom);
  const realFrom = shown.realFrom + realRange * rates.bottom;
  const realTo = realFrom + realRange;
  // Values and display values follow the real values linearly inside the shown range.
  const along = (from: number, span: number, real: number) =>
    shown.realRange === 0
      ? from
      : from + ((real - shown.realFrom) / shown.realRange) * span;
  const from = along(shown.from, shown.range, realFrom);
  const to = along(shown.from, shown.range, realTo);
  const displayFrom = along(shown.displayFrom, shown.displayRange, realFrom);
  const displayTo = along(shown.displayFrom, shown.displayRange, realTo);
  return {
    from,
    to,
    range: to - from,
    realFrom,
    realTo,
    realRange,
    displayFrom,
    displayTo,
    displayRange: displayTo - displayFrom,
  };
}

/**
 * The prices the main series spans on `bars` (Scale price chart only): high to low for the
 * bar types, the price source for the line and area types. Indicators and compares are not
 * part of it. `null` without a finite price.
 */
export function seriesPriceRange(
  chartType: ChartType,
  styles: ChartTypeStyles,
  bars: readonly KLineData[]
): Pick<AxisRange, "from" | "to"> | null {
  let from = Number.POSITIVE_INFINITY;
  let to = Number.NEGATIVE_INFINITY;
  for (const row of seriesRows(chartType, styles, bars)) {
    for (const price of [row.low, row.high]) {
      if (Number.isFinite(price)) {
        from = Math.min(from, price);
        to = Math.max(to, price);
      }
    }
  }
  return from <= to ? { from, to } : null;
}

/** Prices of the price pane, `from` not above `to`. */
export type PriceSpan = { from: number; to: number };

/** What the candle pane's price axis shows (the price-axis menu and the Scales settings). */
export type PriceAxisSpec = {
  /** The scale in effect: a same-% compare has already forced Percent. */
  mode: ChartPriceScale;
  /**
   * The symbol's own price precision, not Settings → Symbol → Precision (which only changes the
   * labels): one price step of it is the Regular scale's smallest span (`regularAxisTemplate`).
   */
  pricePrecision: number;
  invert: boolean;
  position: "left" | "right";
  /** Price units per bar; it applies on the Regular scale only (`lockRatioApplies`). */
  lockRatio: number | null;
  /** Scale price chart only: fit the main series, not the indicators and compares. */
  mainSeriesOnly: boolean;
  chartType: ChartType;
  chartStyles: ChartTypeStyles;
  /**
   * The range Auto off keeps (the menu, the corner, Undo), read on every layout; `null` fits
   * the data. A drag on the axis needs none: klinecharts keeps the dragged range itself.
   */
  fixedRange: () => AxisRange | null;
  /**
   * The prices Auto's fit shows besides the bars in view, read on every layout: the point or
   * drawing Bring into view moved the view to (`PriceScaleAutoState.shownPrices`); `null`: the
   * bars only. A range Auto off keeps wins over it.
   */
  shownPrices: () => PriceSpan | null;
  /**
   * The tick labels of the Regular and Logarithmic scales, read on every tick build
   * (`chartPriceTickLabels`).
   */
  tickLabels: () => PriceTickLabels;
};

/** What klinecharts knows when it builds the price range. */
export type PriceAxisRangeInput = {
  /** klinecharts' range of the visible bars and of the indicators on the axis. */
  defaultRange: AxisRange;
  bars: readonly KLineData[];
  visible: Pick<VisibleRange, "from" | "to">;
  /** Height of the pane's drawing area in pixels. */
  height: number;
  /** Bar width in pixels (`getBarSpace().bar`). */
  barSpace: number;
  /**
   * The axis' gaps, which klinecharts adds to the returned range: Settings → Canvas → Margins
   * (`applyCanvasMargins`), else `PRICE_AXIS_GAP`.
   */
  gap: AxisGap;
};

/**
 * Whether the data range `range` of a `mode` axis, once klinecharts adds the gaps (`rates`), shows
 * every price of `prices`. The gaps are added to the real values, so the prices are compared as
 * the axis maps them (log10 on the Logarithmic scale, linear on the others).
 */
function showsPrices(
  range: AxisRange,
  mode: ChartPriceScale,
  rates: GapRates,
  prices: PriceSpan
): boolean {
  const real = (price: number) =>
    mode === "log"
      ? valueToLogReal(price, range)
      : rebasedValueToReal(price, range);
  const bottom = range.realFrom - range.realRange * rates.bottom;
  const top = range.realTo + range.realRange * rates.top;
  const ends = [real(prices.from), real(prices.to)];
  return ends.every((value) => value >= bottom && value <= top);
}

/**
 * The data range of the price axis (klinecharts adds the gaps to it). With Auto on, the prices
 * Bring into view shows (`shownPrices`) that the bars' range does not show, gaps included,
 * widen the data to them; prices it shows leave the range as it is. Locked to a bar ratio, the
 * range centres on the bars and those prices, or on those prices when both do not fit in it.
 */
export function priceAxisRange(
  spec: PriceAxisSpec,
  input: PriceAxisRangeInput
): AxisRange {
  const { defaultRange, bars, visible, height, barSpace, gap } = input;
  const rates = gapRates(gap, height);
  const fixed = spec.fixedRange();
  if (fixed !== null) {
    return unpaddedAxisRange(fixed, rates);
  }
  const shownBars = visibleBars(bars, visible);
  const price =
    (spec.mainSeriesOnly
      ? seriesPriceRange(spec.chartType, spec.chartStyles, shownBars)
      : null) ?? defaultRange;
  const fit = (data: PriceSpan): AxisRange => {
    switch (spec.mode) {
      case "linear": {
        const ratio = spec.lockRatio;
        return ratio !== null && ratio > 0 && height > 0 && barSpace > 0
          ? lockedAxisRange(
              (data.from + data.to) / 2,
              ratio,
              height,
              barSpace,
              rates
            )
          : linearAxisRange(data);
      }
      case "log":
        return logAxisRange(data, () => minPositivePrice(shownBars));
      case "percent":
        return percentAxisRange(data, firstVisibleClose(bars, visible));
      case "indexed":
        return indexedAxisRange(data, firstVisibleClose(bars, visible));
    }
  };
  const range = fit(price);
  const shown = spec.shownPrices();
  if (shown === null || showsPrices(range, spec.mode, rates, shown)) {
    return range;
  }
  const widened = fit({
    from: Math.min(price.from, shown.from),
    to: Math.max(price.to, shown.to),
  });
  return showsPrices(widened, spec.mode, rates, shown) ? widened : fit(shown);
}

/**
 * The `createRange` of the price axis: `priceAxisRange` with the chart's data, sizes and the
 * axis' live gaps (the Canvas margins replace the gaps after an override).
 */
export function priceAxisCreateRange(
  spec: PriceAxisSpec
): AxisCreateRangeCallback {
  return ({ chart, paneId, defaultRange }) =>
    priceAxisRange(spec, {
      defaultRange,
      bars: chart.getDataList(),
      visible: chart.getVisibleRange(),
      height: chart.getSize(paneId, "main")?.height ?? 0,
      barSpace: chart.getBarSpace().bar,
      gap: chart.getYAxes({ paneId })[0]?.gap ?? PRICE_AXIS_GAP,
    });
}

/**
 * The full override of the price axis `id` for `spec`. A template change rebuilds the axis and
 * keeps nothing of an earlier override, so every field is passed each time. The log axis gets
 * its own ticks: the template's are placed for an axis that is not inverted and keep their own
 * decimals, these are whole price steps labelled with the symbol's precision. The Regular
 * scale's ticks are whole price steps (`priceStepTicks`), so no two labels repeat. Its template
 * is the one of the symbol's own price precision, registered here first (y-axis templates are
 * global in klinecharts; registering a name again replaces it with the same template).
 */
export function priceAxisOverride(
  spec: PriceAxisSpec,
  paneId: string,
  id: string
): YAxisOverride {
  const override: YAxisOverride = {
    paneId,
    id,
    name: priceScaleAxisName(spec.mode, spec.pricePrecision),
    reverse: spec.invert,
    position: spec.position,
    gap: { ...PRICE_AXIS_GAP },
    createRange: priceAxisCreateRange(spec),
  };
  switch (spec.mode) {
    case "linear":
      registerYAxis(regularAxisTemplate(spec.pricePrecision));
      return {
        ...override,
        createTicks: ({ range, bounding, defaultTicks }) =>
          priceStepTicks(
            defaultTicks,
            range,
            bounding.height,
            spec.invert,
            spec.tickLabels()
          ),
      };
    case "log":
      return {
        ...override,
        createTicks: ({ range, bounding }) =>
          logAxisTicks(range, bounding.height, spec.invert, spec.tickLabels()),
      };
    case "percent":
    case "indexed":
      return override;
  }
}

/**
 * The `createRange` of a sub-pane axis: the range Auto off keeps for the pane, or klinecharts'
 * own range of its indicators.
 */
export function paneAxisCreateRange(
  fixedRange: () => AxisRange | null
): AxisCreateRangeCallback {
  return ({ chart, paneId, defaultRange }) => {
    const fixed = fixedRange();
    if (fixed === null) {
      return defaultRange;
    }
    const axis = chart.getYAxes({ paneId })[0];
    const height = chart.getSize(paneId, "main")?.height ?? 0;
    return unpaddedAxisRange(fixed, gapRates(axis?.gap ?? {}, height));
  };
}

/**
 * The part of its pane Volume pinned to No scale fills, from the bottom: Volume under the
 * candles, as TradingView shows it (the share is unverified). Other No-scale indicators fill
 * the pane height.
 */
export const NO_SCALE_PANE_SHARE = 0.2;

/** Volume's No-scale axis keeps no gaps, so the bars start at the bottom edge of the pane. */
export const NO_SCALE_AXIS_GAP: Readonly<Required<AxisGap>> = {
  top: 0,
  bottom: 0,
};

/**
 * The data range of Volume's No-scale axis (with `NO_SCALE_AXIS_GAP`): the data from its
 * lowest value up fills the bottom `NO_SCALE_PANE_SHARE` of the pane.
 */
export function noScaleAxisRange(
  data: Pick<AxisRange, "from" | "to">
): AxisRange {
  return linearAxisRange({
    from: data.from,
    to: data.from + (data.to - data.from) / NO_SCALE_PANE_SHARE,
  });
}

/** The `createRange` of Volume's No-scale axis: `noScaleAxisRange` of klinecharts' data range. */
export const noScaleAxisCreateRange: AxisCreateRangeCallback = ({
  defaultRange,
}) => noScaleAxisRange(defaultRange);

/** Label of the undo entry of Auto (fits data to screen; unverified). */
export const AUTO_SCALE_UNDO_LABEL = "Auto scale";

/** Label of the undo entry of a sub-pane's Invert scale (unverified). */
export const INVERT_PANE_UNDO_LABEL = "Invert scale";

/** What the Auto state reads of a y axis. */
export type PriceScaleAutoAxis = Pick<YAxis, "id" | "name" | "getRange">;

/** The chart calls the Auto state needs. */
export type PriceScaleAutoChart = {
  getYAxes: (filter: YAxisFilter) => readonly PriceScaleAutoAxis[];
  overrideYAxis: Chart["overrideYAxis"];
};

/** A range Auto off keeps, with the axis template it was taken on. */
type KeptRange = { range: AxisRange; axisName: string };

/**
 * Auto (fits data to screen) of each pane's price axis, kept here and not in klinecharts.
 * Off: a drag or wheel on the axis (klinecharts keeps the range it set), or the menu
 * (the range in view is kept by `createRange`). On: the menu, the corner, a double click on the
 * axis, Reset chart view, a scale mode change, and a symbol, interval or data loader change.
 * "On" overrides the axis without fields (`overrideYAxis({paneId, id})`): klinecharts fits the
 * data again and keeps every other field.
 */
export type PriceScaleAutoState = {
  isAuto: (paneId: string) => boolean;
  /** The range Auto off keeps for the pane; `null` once its axis has another template. */
  fixedRange: (paneId: string) => AxisRange | null;
  /**
   * Bring into view: Auto's fit of the price pane also shows `prices` (the point or drawing the
   * view was moved to), above or below the bars in view; prices it shows already leave the
   * axis as it is. Auto stays on and keeps fitting: new bars widen the range as before. It
   * lasts until the time scale next scrolls or zooms (`viewMoved`), the price pane's Auto
   * changes or fits again (the menu, the corner, a drag, a wheel or a double click on the axis,
   * Reset chart view, a new symbol, interval or data loader), or the next `showPrices`; `null`
   * ends it. While the price pane's Auto is off nothing is shown: the range the user set stays.
   */
  showPrices: (prices: PriceSpan | null) => void;
  /** The prices Auto's fit of the price pane shows besides its bars; `null`: the bars only. */
  shownPrices: () => PriceSpan | null;
  /**
   * The time scale scrolled or zoomed (a drag, a wheel, a key, a navigation button, Go to, a
   * resize that keeps the view): Auto fits the bars in view alone again.
   */
  viewMoved: () => void;
  /** The menu or the corner: turns Auto on or off. Returns the undo entry of a real change. */
  setAuto: (paneId: string, on: boolean) => UndoEntry | null;
  /** A drag or a wheel on the axis set its range. */
  rangeSet: (paneId: string) => void;
  /** A double click on the axis: klinecharts fits the data again. */
  doubleClicked: (paneId: string) => void;
  /** The symbol, the interval or the data loader changed: klinecharts fits the data again. */
  reset: () => void;
  /** The axis was overridden: klinecharts fits the data again unless a range is kept. */
  axisOverridden: (paneId: string) => void;
  /** Invert scale of a sub-pane (the candle pane's is a stored setting). */
  isInverted: (paneId: string) => boolean;
  setInverted: (paneId: string, on: boolean) => UndoEntry | null;
  /** Replaces the `onRangeSet` of the options (the caller's handler of a new render). */
  setRangeSetHandler: (handler: PriceScaleAutoOptions["onRangeSet"]) => void;
  /** Calls `listener` after every change of the state above. */
  subscribe: (listener: () => void) => () => void;
  /** Counts the changes: a new value after each one. */
  revision: () => number;
};

/** Options of `createPriceScaleAuto`. */
export type PriceScaleAutoOptions = {
  /**
   * The pane whose axis gets its `createRange` from `priceAxisCreateRange` (which reads
   * `fixedRange`); the other panes get `paneAxisCreateRange` when Auto goes off.
   */
  pricePaneId: string;
  /**
   * A drag or wheel set the range of `paneId`'s axis. Return `true` when the caller fits the
   * axis itself (Lock price to bar ratio takes the new ratio); Auto then stays as it is.
   */
  onRangeSet?: (paneId: string, range: AxisRange) => boolean;
};

/** The Auto state of `chart`'s price axes (`usePriceScaleAuto` keeps one per chart). */
export function createPriceScaleAuto(
  chart: PriceScaleAutoChart,
  options: PriceScaleAutoOptions
): PriceScaleAutoState {
  const manual = new Set<string>();
  const kept = new Map<string, KeptRange>();
  const inverted = new Set<string>();
  const withRange = new Set<string>([options.pricePaneId]);
  const listeners = new Set<() => void>();
  let onRangeSet = options.onRangeSet;
  let revision = 0;
  let shown: PriceSpan | null = null;

  const notify = () => {
    revision += 1;
    listeners.forEach((listener) => listener());
  };
  const axisOf = (paneId: string) => chart.getYAxes({ paneId })[0];

  const fixedRange = (paneId: string): AxisRange | null => {
    const entry = kept.get(paneId);
    const axis = axisOf(paneId);
    return entry !== undefined &&
      axis !== undefined &&
      axis.name === entry.axisName
      ? entry.range
      : null;
  };

  /** Re-arms klinecharts' fitting; a pane outside the price pane first gets its `createRange`. */
  const fit = (paneId: string) => {
    const axis = axisOf(paneId);
    if (axis === undefined) {
      return;
    }
    if (!withRange.has(paneId)) {
      withRange.add(paneId);
      chart.overrideYAxis({
        paneId,
        id: axis.id,
        createRange: paneAxisCreateRange(() => fixedRange(paneId)),
      });
      return;
    }
    chart.overrideYAxis({ paneId, id: axis.id });
  };

  /** Ends the prices Bring into view shows on `paneId`; whether it showed some. */
  const endShown = (paneId: string): boolean => {
    if (paneId !== options.pricePaneId || shown === null) {
      return false;
    }
    shown = null;
    return true;
  };

  const turnOn = (paneId: string) => {
    endShown(paneId);
    kept.delete(paneId);
    manual.delete(paneId);
    fit(paneId);
    notify();
  };

  const keep = (paneId: string, range: AxisRange) => {
    const axis = axisOf(paneId);
    if (axis === undefined) {
      return;
    }
    endShown(paneId);
    kept.set(paneId, { range: { ...range }, axisName: axis.name });
    manual.add(paneId);
    fit(paneId);
    notify();
  };

  return {
    isAuto: (paneId) => !manual.has(paneId),
    fixedRange,
    showPrices: (prices) => {
      const paneId = options.pricePaneId;
      if (manual.has(paneId) || (prices === null && shown === null)) {
        return;
      }
      shown = prices === null ? null : { from: prices.from, to: prices.to };
      // A view that did not move lays nothing out: the axis fits again with them now.
      fit(paneId);
    },
    shownPrices: () => shown,
    viewMoved: () => {
      // The move lays the chart out, and its axis reads `shownPrices` then.
      endShown(options.pricePaneId);
    },
    setAuto: (paneId, on) => {
      const axis = axisOf(paneId);
      if (on && !manual.has(paneId) && endShown(paneId)) {
        // Reset chart view with Auto on: the axis fits the bars alone again.
        fit(paneId);
      }
      if (axis === undefined || on === !manual.has(paneId)) {
        return null;
      }
      const range = { ...axis.getRange() };
      if (on) {
        turnOn(paneId);
        return {
          label: AUTO_SCALE_UNDO_LABEL,
          undo: () => keep(paneId, range),
          redo: () => turnOn(paneId),
        };
      }
      keep(paneId, range);
      return {
        label: AUTO_SCALE_UNDO_LABEL,
        undo: () => turnOn(paneId),
        redo: () => keep(paneId, range),
      };
    },
    rangeSet: (paneId) => {
      const axis = axisOf(paneId);
      if (axis === undefined) {
        return;
      }
      // klinecharts keeps the range it set and no longer calls `createRange`.
      endShown(paneId);
      kept.delete(paneId);
      if (onRangeSet?.(paneId, { ...axis.getRange() }) === true) {
        notify();
        return;
      }
      manual.add(paneId);
      notify();
    },
    doubleClicked: (paneId) => {
      if (manual.has(paneId)) {
        turnOn(paneId);
      } else if (endShown(paneId)) {
        fit(paneId);
      }
    },
    reset: () => {
      // Every pane that is off fits again: a chart type change alone does not re-arm the axis.
      const offPanes = new Set([...manual, ...kept.keys()]);
      if (endShown(options.pricePaneId)) {
        offPanes.add(options.pricePaneId);
      }
      kept.clear();
      manual.clear();
      offPanes.forEach(fit);
      notify();
    },
    axisOverridden: (paneId) => {
      if (fixedRange(paneId) === null && manual.delete(paneId)) {
        kept.delete(paneId);
        notify();
      }
    },
    isInverted: (paneId) => inverted.has(paneId),
    setInverted: (paneId, on) => {
      const axis = axisOf(paneId);
      if (axis === undefined || on === inverted.has(paneId)) {
        return null;
      }
      const apply = (value: boolean) => {
        if (value) {
          inverted.add(paneId);
        } else {
          inverted.delete(paneId);
        }
        const current = axisOf(paneId);
        if (current !== undefined) {
          chart.overrideYAxis({ paneId, id: current.id, reverse: value });
        }
        // An override fits the data again unless a range is kept.
        if (fixedRange(paneId) === null) {
          manual.delete(paneId);
        }
        notify();
      };
      apply(on);
      return {
        label: INVERT_PANE_UNDO_LABEL,
        undo: () => apply(!on),
        redo: () => apply(on),
      };
    },
    setRangeSetHandler: (handler) => {
      onRangeSet = handler;
    },
    subscribe: (listener) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },
    revision: () => revision,
  };
}

/**
 * Ends the prices Bring into view shows (`viewMoved`) at each scroll or zoom of `chart`'s time
 * scale, which klinecharts reports after it moved and before it lays the chart out. Returns the
 * call that stops it.
 */
export function endShownPricesOnViewMove(
  chart: Pick<Chart, "subscribeAction" | "unsubscribeAction">,
  auto: Pick<PriceScaleAutoState, "viewMoved">
): () => void {
  const moved = () => {
    auto.viewMoved();
  };
  chart.subscribeAction("onScroll", moved);
  chart.subscribeAction("onZoom", moved);
  return () => {
    chart.unsubscribeAction("onScroll", moved);
    chart.unsubscribeAction("onZoom", moved);
  };
}

/** Where the chart settings keep Settings → Scales → Auto (`scale.auto`). */
export type StoredPriceScaleAuto = {
  read: () => boolean;
  write: (auto: boolean) => void;
};

/**
 * Stores the Auto of `paneId` now and whenever it changes on the chart (an axis drag or wheel,
 * a double click, the price-axis menu, the corner, Reset chart view, a new symbol or interval),
 * so Settings → Scales shows the chart's Auto. Returns the call that stops it.
 */
export function mirrorPriceScaleAuto(
  auto: Pick<PriceScaleAutoState, "isAuto" | "subscribe">,
  paneId: string,
  stored: StoredPriceScaleAuto
): () => void {
  const mirror = () => {
    const live = auto.isAuto(paneId);
    if (stored.read() !== live) {
      stored.write(live);
    }
  };
  mirror();
  return auto.subscribe(mirror);
}

/**
 * Follows the settings' Auto (Settings → Scales with its live preview, Cancel, and the undo of
 * its Ok): each new value turns the Auto of `paneId` on or off. The first value is only noted:
 * a chart opens with Auto on (klinecharts fits the data), and `mirrorPriceScaleAuto` stores that.
 */
export function priceScaleAutoFollower(
  auto: Pick<PriceScaleAutoState, "setAuto">,
  paneId: string
): (value: boolean) => void {
  let last: boolean | null = null;
  return (value) => {
    if (last !== null && value !== last) {
      auto.setAuto(paneId, value);
    }
    last = value;
  };
}
