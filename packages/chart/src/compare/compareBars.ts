import type { KLineData } from "klinecharts";

import { bucketStart } from "../data/aggregateBars";
import type { IntervalPlan } from "../data/customIntervals";
import { getIntervalParams, type KLineQueryParams } from "../data/klineQuery";

/** Times (ms) of the first and last loaded main bars: what the compare bars must cover. */
export type CompareSpan = {
  first: number;
  last: number;
};

/**
 * The first bars request of a compare symbol: the page a chart loads first (`init`), up to
 * `timeEndLoader` (else `now`), for the compare symbol's plan of the chart interval (its own
 * bars, or lower bars built into the interval).
 */
export function compareAnchor(
  plan: IntervalPlan,
  timeEndLoader: number | undefined,
  now: number
): KLineQueryParams | undefined {
  return getIntervalParams(
    plan,
    { type: "init", timestamp: null },
    timeEndLoader,
    now
  );
}

/**
 * The bars requests that cover `span`, oldest first: the anchor page, then the older pages
 * (`forward`, each before the start of the previous one) back to `span.first`, and the newer
 * pages (`backward`, each after the end of the previous one) up to `span.last`. They are the
 * main loader's page requests, so they share its query keys and page size; a built interval
 * pages by whole buckets, so its bars fall on the main series' buckets.
 */
export function compareWindows(
  plan: IntervalPlan,
  anchor: KLineQueryParams,
  span: CompareSpan
): KLineQueryParams[] {
  const older: KLineQueryParams[] = [];
  let oldest = anchor;
  while (oldest.timeStart !== undefined && oldest.timeStart > span.first) {
    const page = getIntervalParams(
      plan,
      { type: "forward", timestamp: oldest.timeStart },
      undefined,
      0
    );
    if (
      page === undefined ||
      page.timeStart === undefined ||
      page.timeStart >= oldest.timeStart
    ) {
      break;
    }
    older.unshift(page);
    oldest = page;
  }

  const newer: KLineQueryParams[] = [];
  let newest = anchor;
  while (newest.timeEnd !== undefined && newest.timeEnd < span.last) {
    const page = getIntervalParams(
      plan,
      // A built interval continues after the bucket the page ends in.
      {
        type: "backward",
        timestamp:
          plan.kind === "native"
            ? newest.timeEnd
            : bucketStart(newest.timeEnd, plan.timeframe),
      },
      undefined,
      0
    );
    if (
      page === undefined ||
      page.timeEnd === undefined ||
      page.timeEnd <= newest.timeEnd
    ) {
      break;
    }
    newer.push(page);
    newest = page;
  }

  return [...older, anchor, ...newer];
}

/** Identity of a bars request within one symbol and timeframe. */
export function compareWindowKey(params: KLineQueryParams): string {
  return `${params.timeStart ?? ""}:${params.timeEnd ?? ""}`;
}

/**
 * The bars of every source in ascending time, one per time; for the same time a later
 * source wins (realtime bars are passed last).
 */
export function mergeCompareBars(
  sources: Iterable<readonly KLineData[]>
): KLineData[] {
  const byTime = new Map<number, KLineData>();
  for (const bars of sources) {
    for (const bar of bars) {
      byTime.set(bar.timestamp, bar);
    }
  }
  return [...byTime.values()].sort(
    (left, right) => left.timestamp - right.timestamp
  );
}
