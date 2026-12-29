// Intervals the symbol's bars source lacks: a custom interval ("Add" in the interval menu) is
// built from the largest supported timeframe that divides it. Months are calendar months: they are built from month bars
// of a dividing count, or from bars that divide a day (so no source bar straddles a month).

import {
  MONTH_SECONDS,
  isChartInterval,
} from "../components/intervalMenuOptions";
import {
  normalizeTimeframes,
  resolveEffectiveTimeframe,
} from "../utils/timeframe";

const DAY = 86_400;

/** Most bars one bars request returns (`/api/klines` takes a limit up to 5 000). */
export const SOURCE_BARS_LIMIT = 5_000;

/** Months of an interval of whole months; `null` for any other interval. */
export function intervalMonths(seconds: number): number | null {
  return seconds > 0 && seconds % MONTH_SECONDS === 0
    ? seconds / MONTH_SECONDS
    : null;
}

/** The source's timeframes the chart shows (`isChartInterval`), ascending and distinct. */
export function chartTimeframes(timeframes: readonly number[]): number[] {
  return normalizeTimeframes(timeframes).filter(isChartInterval);
}

/** How the bars of an interval load: as they are, or built from a lower supported timeframe. */
export type IntervalPlan =
  /** The source has bars of `timeframe`. */
  | { kind: "native"; timeframe: number }
  /** Bars of `timeframe` are built from the source's `source` bars. */
  | { kind: "aggregate"; timeframe: number; source: number };

/**
 * Most source bars one bucket of `target` holds: a month counts 31 days. `source` divides
 * `target` (or a day, for months).
 */
export function sourceBarsPerBucket(target: number, source: number): number {
  const months = intervalMonths(target);
  if (months === null) {
    return Math.ceil(target / source);
  }
  const sourceMonths = intervalMonths(source);
  return sourceMonths === null
    ? Math.ceil((months * 31 * DAY) / source)
    : months / sourceMonths;
}

/** Whether bars of `source` build `target` exactly: their buckets never straddle a target bucket. */
function builds(target: number, source: number): boolean {
  if (source >= target) {
    return false;
  }
  const months = intervalMonths(target);
  if (months === null) {
    return target % source === 0;
  }
  const sourceMonths = intervalMonths(source);
  return sourceMonths === null
    ? DAY % source === 0
    : months % sourceMonths === 0;
}

/**
 * How the chart loads bars of `target` seconds. Without a supported list (not known yet) and
 * when the source has `target`, as they are. Otherwise from the largest supported timeframe
 * that builds it, when one bucket fits one bars request; `null` when nothing builds it.
 */
export function intervalPlan(
  target: number,
  supportedTimeframes: readonly number[]
): IntervalPlan | null {
  const supported = normalizeTimeframes(supportedTimeframes);
  if (supported.length === 0 || supported.includes(target)) {
    return { kind: "native", timeframe: target };
  }
  const source = supported.filter((value) => builds(target, value)).pop();
  if (
    source === undefined ||
    sourceBarsPerBucket(target, source) > SOURCE_BARS_LIMIT
  ) {
    return null;
  }
  return { kind: "aggregate", timeframe: target, source };
}

/**
 * Whether the chart builds bars of an interval the source lacks (`canAggregate` of the
 * interval menu).
 */
export function canAggregateInterval(
  target: number,
  supportedTimeframes: readonly number[]
): boolean {
  return intervalPlan(target, supportedTimeframes)?.kind === "aggregate";
}

/**
 * The interval the chart shows: the stored one when the source has it or builds it;
 * otherwise the fallback of `resolveEffectiveTimeframe` (1 minute, else the smallest).
 */
export function resolveIntervalTimeframe(
  storedTimeframe: number,
  supportedTimeframes: readonly number[]
): number {
  return intervalPlan(storedTimeframe, supportedTimeframes) === null
    ? resolveEffectiveTimeframe(storedTimeframe, supportedTimeframes)
    : storedTimeframe;
}

/**
 * A list of timeframes as a string, ascending and without duplicates: a hook dependency that
 * stays equal while the list's values do.
 */
export function timeframesKey(timeframes: readonly number[]): string {
  return normalizeTimeframes(timeframes).join(",");
}

/** The timeframes of a `timeframesKey`. */
export function timeframesOfKey(key: string): number[] {
  return key === "" ? [] : key.split(",").map(Number);
}

/** The plan of `target` bars loaded from `source` bars: native when they are the same. */
export function intervalPlanFrom(target: number, source: number): IntervalPlan {
  return source === target
    ? { kind: "native", timeframe: target }
    : { kind: "aggregate", timeframe: target, source };
}

/** The timeframe whose bars a plan requests. */
export function planSourceTimeframe(plan: IntervalPlan): number {
  switch (plan.kind) {
    case "native":
      return plan.timeframe;
    case "aggregate":
      return plan.source;
  }
}
