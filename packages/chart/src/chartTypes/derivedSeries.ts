// Derived lists of the price-based chart types: the data loader turns the
// source bars into the type's elements (Renko bricks, Line break lines, Kagi lines, Point &
// figure columns). Elements are klinecharts bars at the time of the source bar they came
// from, so klinecharts draws, scrolls and computes indicators on them.

import type { KLineData } from "klinecharts";

import type { KLineRawPrices } from "../types/klinecharts-augment";
import type {
  ChartBoxSize,
  ChartType,
  ChartTypeStyles,
} from "../types/client/chart";
import { boxSizeValue } from "./boxSize";
import { kagiDrafts } from "./kagi";
import { lineBreakDrafts } from "./lineBreak";
import { pointAndFigureDrafts } from "./pointAndFigure";
import { renkoDrafts } from "./renko";

declare module "klinecharts" {
  interface KLineData {
    /** A price-based element built from the source bar that is still forming (projection). */
    derivedProjection?: boolean;
    /** Kagi line: thick (yang) where it starts. */
    kagiYangStart?: boolean;
    /** Kagi line: the price where it changes thickness; absent when it keeps it. */
    kagiSwitchPrice?: number;
    /** Point & figure column: the box size; the column spans whole boxes from low to high. */
    pnfBoxSize?: number;
    /** Point & figure column whose first figure is the opposite mark (one-step-back). */
    pnfStepBack?: boolean;
  }
}

/** An element as a builder makes it, before it gets its time and raw prices. */
export type DerivedDraft = {
  /** Index of the source bar the element was made in. */
  source: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  buy: number;
  sell: number;
  kagiYangStart?: boolean;
  kagiSwitchPrice?: number;
  pnfBoxSize?: number;
  pnfStepBack?: boolean;
};

/**
 * Elements of drafts made from `bars`. An element's time is its source bar's open time plus
 * k ms (the k-th element of that bar) and always after the element before, so times are
 * unique and increasing; the time axis shows the source time (unverified). Elements made
 * from a bar at or after `closedCount` (the forming bar) are projection elements
 * (TradingView docs). Each element keeps its source bar's real prices in the raw fields; the
 * last one the newest source bar's, so the last price, QuickAdd and trading overlays stay on
 * the real price.
 */
export function derivedElements(
  bars: readonly KLineData[],
  closedCount: number,
  drafts: readonly DerivedDraft[]
): KLineData[] {
  const elements: KLineData[] = [];
  let previousTime = Number.NEGATIVE_INFINITY;
  let previousSource = -1;
  let k = 0;
  for (const draft of drafts) {
    const bar = bars[draft.source];
    if (bar === undefined) {
      continue;
    }
    k = draft.source === previousSource ? k + 1 : 0;
    previousSource = draft.source;
    const timestamp = Math.max(bar.timestamp + k, previousTime + 1);
    previousTime = timestamp;
    const { source, ...fields } = draft;
    elements.push({
      ...fields,
      timestamp,
      ...rawPrices(bar),
      ...(source >= closedCount ? { derivedProjection: true } : {}),
    });
  }
  const last = elements[elements.length - 1];
  const newest = bars[bars.length - 1];
  if (last !== undefined && newest !== undefined) {
    Object.assign(last, rawPrices(newest));
  }
  return elements;
}

function rawPrices(bar: KLineData): KLineRawPrices {
  return {
    rawOpen: bar.open,
    rawHigh: bar.high,
    rawLow: bar.low,
    rawClose: bar.close,
  };
}

/** What a price-based chart type builds its elements with. */
export type DerivedSeriesSpec =
  | {
      kind: "renko";
      source: "close" | "ohlc";
      boxSize: ChartBoxSize;
      wicks: boolean;
      tickSize: number | null;
    }
  | { kind: "line_break"; lines: number }
  | { kind: "kagi"; reversal: ChartBoxSize; tickSize: number | null }
  | {
      kind: "point_and_figure";
      source: "high_low" | "close";
      boxSize: ChartBoxSize;
      reversal: number;
      oneStepBack: boolean;
      tickSize: number | null;
    };

/** The derived list a chart type draws; `null` for the time-based types. */
export function derivedSeriesSpec(
  chartType: ChartType,
  styles: ChartTypeStyles,
  tickSize: number | null
): DerivedSeriesSpec | null {
  switch (chartType) {
    case "renko": {
      const { source, boxSize, wicks } = styles.renko;
      return { kind: "renko", source, boxSize, wicks, tickSize };
    }
    case "line_break":
      return { kind: "line_break", lines: styles.line_break.lines };
    case "kagi":
      return { kind: "kagi", reversal: styles.kagi.reversal, tickSize };
    case "point_and_figure": {
      const { source, boxSize, reversal, oneStepBack } =
        styles.point_and_figure;
      return {
        kind: "point_and_figure",
        source,
        boxSize,
        reversal,
        oneStepBack,
        tickSize,
      };
    }
    case "bars":
    case "candles":
    case "hollow_candles":
    case "volume_candles":
    case "line":
    case "line_with_markers":
    case "step_line":
    case "area":
    case "hlc_area":
    case "baseline":
    case "columns":
    case "high_low":
    case "volume_footprint":
    case "tpo":
    case "session_volume_profile":
    case "heikin_ashi":
      return null;
  }
}

/**
 * A string that changes exactly when the derived list must be built again: a colour change
 * keeps it, a box size or reversal change does not.
 */
export function derivedSeriesKey(spec: DerivedSeriesSpec | null): string {
  return spec === null ? "" : JSON.stringify(spec);
}

/**
 * The box size or Kagi reversal amount (price units) the list is built with,
 * from the closed source bars (all bars when none is closed); `null` when it cannot be
 * computed. Line break has none (`0`). The loader fixes it for a build of the list, so live
 * updates add elements instead of repainting the history (unverified).
 */
export function derivedSize(
  spec: DerivedSeriesSpec,
  bars: readonly KLineData[],
  closedCount: number
): number | null {
  const closed = closedCount > 0 ? bars.slice(0, closedCount) : bars;
  switch (spec.kind) {
    case "renko":
    case "point_and_figure":
      return boxSizeValue(spec.boxSize, closed, spec.tickSize);
    case "kagi":
      return boxSizeValue(spec.reversal, closed, spec.tickSize);
    case "line_break":
      return 0;
  }
}

/**
 * The elements of `spec` from `bars` (ascending), with `size` from `derivedSize`. Bars from
 * `closedCount` on are still forming: their elements are projection elements.
 */
export function buildDerivedSeries(
  spec: DerivedSeriesSpec,
  size: number,
  bars: readonly KLineData[],
  closedCount: number
): KLineData[] {
  switch (spec.kind) {
    case "renko":
      return derivedElements(
        bars,
        closedCount,
        renkoDrafts(bars, {
          source: spec.source,
          boxSize: size,
          wicks: spec.wicks,
        })
      );
    case "line_break":
      return derivedElements(
        bars,
        closedCount,
        lineBreakDrafts(bars, { lines: spec.lines })
      );
    case "kagi":
      return derivedElements(
        bars,
        closedCount,
        kagiDrafts(bars, { reversal: size })
      );
    case "point_and_figure":
      return derivedElements(
        bars,
        closedCount,
        pointAndFigureDrafts(bars, {
          source: spec.source,
          boxSize: size,
          reversal: spec.reversal,
          oneStepBack: spec.oneStepBack,
        })
      );
  }
}

/** The element fields klinecharts draws and computes on (the raw fields are not among them). */
const SHAPE_KEYS = [
  "timestamp",
  "open",
  "high",
  "low",
  "close",
  "volume",
  "buy",
  "sell",
  "derivedProjection",
  "kagiYangStart",
  "kagiSwitchPrice",
  "pnfBoxSize",
  "pnfStepBack",
] as const;

const RAW_KEYS = ["rawOpen", "rawHigh", "rawLow", "rawClose"] as const;

function sameShape(left: KLineData, right: KLineData): boolean {
  return SHAPE_KEYS.every((key) => left[key] === right[key]);
}

function sameRaw(left: KLineData, right: KLineData): boolean {
  return RAW_KEYS.every((key) => left[key] === right[key]);
}

/**
 * How the chart gets from the applied list to the next one. klinecharts appends a
 * bar with a later time, replaces the last bar on an equal time and has no remove.
 * - `append`: new elements after the applied ones, pushed one by one.
 * - `replace_last`: the last applied element changed; `elements[0]` replaces it, the rest
 *   are appended.
 * - `reinit`: anything else (the list shrank, an earlier element changed): the chart data is
 *   re-initialised from memory.
 */
export type DerivedApplyPlan =
  | { kind: "unchanged" }
  | { kind: "append"; elements: KLineData[] }
  | { kind: "replace_last"; elements: KLineData[] }
  | { kind: "reinit" };

export function derivedApplyPlan(
  applied: readonly KLineData[],
  next: readonly KLineData[]
): DerivedApplyPlan {
  const count = applied.length;
  if (next.length < count) {
    return { kind: "reinit" };
  }
  if (count === 0) {
    return next.length === 0
      ? { kind: "unchanged" }
      : { kind: "append", elements: [...next] };
  }
  for (let index = 0; index < count - 1; index += 1) {
    const left = applied[index];
    const right = next[index];
    if (left === undefined || right === undefined || !sameShape(left, right)) {
      return { kind: "reinit" };
    }
  }
  const last = applied[count - 1];
  const candidate = next[count - 1];
  if (last === undefined || candidate === undefined) {
    return { kind: "reinit" };
  }
  if (sameShape(last, candidate)) {
    if (next.length > count) {
      return { kind: "append", elements: next.slice(count) };
    }
    return sameRaw(last, candidate)
      ? { kind: "unchanged" }
      : { kind: "replace_last", elements: [candidate] };
  }
  return last.timestamp === candidate.timestamp
    ? { kind: "replace_last", elements: next.slice(count - 1) }
    : { kind: "reinit" };
}

/**
 * How older source bars reach the chart: the list rebuilt from the new first bar (box sizes
 * and reversals depend on the start). When the applied elements stay as they are, the new
 * older ones are prepended (`elements`); otherwise the chart is re-initialised from memory.
 */
export type DerivedPrependPlan =
  | { kind: "prepend"; elements: KLineData[] }
  | { kind: "reinit" };

export function derivedPrependPlan(
  applied: readonly KLineData[],
  next: readonly KLineData[]
): DerivedPrependPlan {
  const offset = next.length - applied.length;
  if (offset < 0) {
    return { kind: "reinit" };
  }
  const kept = applied.every((element, index) => {
    const rebuilt = next[offset + index];
    return rebuilt !== undefined && sameShape(element, rebuilt);
  });
  return kept
    ? { kind: "prepend", elements: next.slice(0, offset) }
    : { kind: "reinit" };
}

/** Older source pages a derived list loads at most per build [ours]: it never fills by itself. */
export const DERIVED_OLDER_PAGES = 20;
