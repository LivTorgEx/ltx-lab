import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { IntervalPlan } from "../data/customIntervals";
import {
  KLINE_PAGE_SIZE,
  getIntervalParams,
  type KLineQueryParams,
} from "../data/klineQuery";
import { barDayOf } from "./legendValues";
import { loadPreviousDayBar } from "./previousDayBar";

const MINUTE = 60_000;
const ONE_MINUTE_PLAN: IntervalPlan = { kind: "native", timeframe: 60 };
/** The chart's time axis is UTC+7: 2026-12-24 00:00 there is 2026-12-23 17:00 UTC. */
const DAY_OF = barDayOf("Etc/GMT-7");
const DAY_START = Date.UTC(2026, 11, 23, 17);
/** The last 1m bar opens at 20:16 local; the chart's first page holds 500 bars up to it. */
const LAST_BAR = DAY_START + (20 * 60 + 16) * MINUTE;
const FIRST_BAR = LAST_BAR - (KLINE_PAGE_SIZE - 1) * MINUTE;
const DAY = DAY_OF(LAST_BAR);

function minuteBar(timestamp: number): KLineData {
  const close = timestamp / MINUTE;
  return { timestamp, open: close, high: close, low: close, close };
}

/** 1m bars from `from` up to `to` (exclusive), except those in `missing`. */
function history(
  from: number,
  to: number,
  missing: (timestamp: number) => boolean = () => false
): KLineData[] {
  const bars: KLineData[] = [];
  for (let time = from; time < to; time += MINUTE) {
    if (!missing(time)) {
      bars.push(minuteBar(time));
    }
  }
  return bars;
}

/** A bars source over `bars`, recording each request. */
function source(bars: readonly KLineData[]) {
  const requests: KLineQueryParams[] = [];
  const fetchPage = (params: KLineQueryParams): Promise<KLineData[]> => {
    requests.push(params);
    return Promise.resolve(
      bars.filter(
        (bar) =>
          bar.timestamp >= (params.timeStart ?? 0) &&
          bar.timestamp <= (params.timeEnd ?? Number.POSITIVE_INFINITY)
      )
    );
  };
  return { requests, fetchPage };
}

function olderPage(timestamp: number): KLineQueryParams | undefined {
  return getIntervalParams(
    ONE_MINUTE_PLAN,
    { type: "forward", timestamp },
    undefined,
    LAST_BAR
  );
}

test("a 1m chart at 20:16 gets the previous day's last bar from its own older pages", async () => {
  const { requests, fetchPage } = source(
    history(DAY_START - 6 * 60 * MINUTE, LAST_BAR + MINUTE)
  );

  const bar = await loadPreviousDayBar({
    fetchPage,
    plan: ONE_MINUTE_PLAN,
    before: FIRST_BAR,
    day: DAY,
    dayOf: DAY_OF,
    isCancelled: () => false,
  });

  assert.equal(bar?.timestamp, DAY_START - MINUTE, "the 23:59 bar of 12-23");
  // Page 1 (03:36 to 11:56) is all on 12-24; page 2 (from 19:15 on 12-23) reaches 12-23.
  assert.deepEqual(requests, [
    olderPage(FIRST_BAR),
    olderPage(FIRST_BAR - (KLINE_PAGE_SIZE + 1) * MINUTE),
  ]);
});

test("without bars at the end of the previous day its last traded bar is the previous one", async () => {
  const gapFrom = DAY_START - 90 * MINUTE;
  const { fetchPage } = source(
    history(
      DAY_START - 6 * 60 * MINUTE,
      LAST_BAR + MINUTE,
      (time) => time >= gapFrom && time < DAY_START
    )
  );

  const bar = await loadPreviousDayBar({
    fetchPage,
    plan: ONE_MINUTE_PLAN,
    before: FIRST_BAR,
    day: DAY,
    dayOf: DAY_OF,
    isCancelled: () => false,
  });

  assert.equal(bar?.timestamp, gapFrom - MINUTE, "the 22:29 bar of 12-23");
});

test("a symbol listed on the last day has no previous day bar", async () => {
  const listed = DAY_START + 5 * 60 * MINUTE;
  const { requests, fetchPage } = source(history(listed, LAST_BAR + MINUTE));

  const bar = await loadPreviousDayBar({
    fetchPage,
    plan: ONE_MINUTE_PLAN,
    before: FIRST_BAR,
    day: DAY,
    dayOf: DAY_OF,
    isCancelled: () => false,
  });

  assert.equal(bar, null);
  assert.equal(requests.length, 2, "it stops at the page with no older bar");
});

test("a cancelled walk makes no further request", async () => {
  let cancelled = false;
  const all = source(history(DAY_START - 6 * 60 * MINUTE, LAST_BAR + MINUTE));
  const requests: KLineQueryParams[] = [];
  const fetchPage = (params: KLineQueryParams): Promise<KLineData[]> => {
    requests.push(params);
    cancelled = true;
    return all.fetchPage(params);
  };

  const bar = await loadPreviousDayBar({
    fetchPage,
    plan: ONE_MINUTE_PLAN,
    before: FIRST_BAR,
    day: DAY,
    dayOf: DAY_OF,
    isCancelled: () => cancelled,
  });

  assert.equal(bar, null);
  assert.equal(requests.length, 1);
});
