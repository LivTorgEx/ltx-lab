import type { KLineData } from "klinecharts";

import type { IntervalPlan } from "../data/customIntervals";
import { getIntervalParams, type KLineQueryParams } from "../data/klineQuery";
import { lastBarBeforeDay, type BarDayOf } from "./legendValues";

/** Loads one page of bars (through the bars query cache: `fetchIntervalKLines`). */
export type PreviousDayPageFetch = (
  params: KLineQueryParams
) => Promise<KLineData[]>;

export type PreviousDayBarInput = {
  fetchPage: PreviousDayPageFetch;
  /** The chart's interval plan: the pages are the chart's own older pages. */
  plan: IntervalPlan;
  /** Open time (ms) of the chart's first bar, which is on `day`. */
  before: number;
  /** The day of the chart's last bar (`barDayOf`). */
  day: string;
  dayOf: BarDayOf;
  /** Stops before the next request (the chart's bars or settings changed). */
  isCancelled: () => boolean;
};

/**
 * The last bar of the day before `day`, for the last day change when every bar of the chart is
 * on its last bar's day (a 1m chart's first page covers about 8 hours). It walks back through
 * the pages older than `before`, the requests the chart makes itself when it scrolls back
 * (`getIntervalParams` "forward", so the same query keys), until a page holds a bar of an
 * earlier day. `null` when the history ends first (a page with no older bar) or when cancelled.
 */
export async function loadPreviousDayBar({
  fetchPage,
  plan,
  before,
  day,
  dayOf,
  isCancelled,
}: PreviousDayBarInput): Promise<KLineData | null> {
  let end = before;
  let params = getIntervalParams(
    plan,
    { type: "forward", timestamp: end },
    undefined,
    Date.now()
  );
  while (params !== undefined && !isCancelled()) {
    const older = (await fetchPage(params)).filter(
      (bar) => bar.timestamp < end
    );
    const oldest = older[0];
    if (oldest === undefined) {
      return null;
    }
    const previous = lastBarBeforeDay(older, day, dayOf);
    if (previous !== null) {
      return previous;
    }
    end = oldest.timestamp;
    params = getIntervalParams(
      plan,
      { type: "forward", timestamp: end },
      undefined,
      Date.now()
    );
  }
  return null;
}
