import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { KLineQueryParams } from "../data/klineQuery";
import { firstAvailableDay } from "./firstAvailableDay";

const DAY_S = 86_400;
const DAY_MS = 86_400_000;
const FIRST = Date.UTC(2020, 0, 6);
const NOW = Date.UTC(2026, 11, 23, 10);

function days(first: number, count: number): KLineData[] {
  return Array.from({ length: count }, (_, index) => ({
    timestamp: first + index * DAY_MS,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  }));
}

/** A source of `bars` that returns the newest `limit` bars of a window and logs each request. */
function source(bars: readonly KLineData[]) {
  const requests: KLineQueryParams[] = [];
  const load = (params: KLineQueryParams) => {
    requests.push(params);
    const {
      timeStart = Number.NEGATIVE_INFINITY,
      timeEnd = Number.POSITIVE_INFINITY,
      limit,
    } = params;
    const inWindow = bars.filter(
      ({ timestamp }) => timestamp >= timeStart && timestamp < timeEnd
    );
    return Promise.resolve(
      inWindow.slice(Math.max(0, inWindow.length - (limit ?? inWindow.length)))
    );
  };
  return { load, requests };
}

test("the first available day is found across pages, back to the oldest bar", async () => {
  const history = days(FIRST, Math.floor((NOW - FIRST) / DAY_MS) + 1);
  const { load, requests } = source(history);

  const first = await firstAvailableDay({
    load,
    timeframe: DAY_S,
    now: NOW,
    pageSize: 1_000,
    maxPages: 5,
  });

  assert.equal(first, FIRST);
  assert.equal(requests.length, 3, "two full pages, then the short one");
  assert.deepEqual(requests[0], {
    timeStart: NOW + 1 - 1_000 * DAY_MS,
    timeEnd: NOW + 1,
    timeframe: DAY_S,
    limit: 1_000,
  });
  // Each page ends at the oldest bar of the one before.
  assert.equal(
    requests[1]?.timeEnd,
    history[history.length - 1_000]?.timestamp
  );
});

test("a history shorter than a page needs one request", async () => {
  const { load, requests } = source(days(Date.UTC(2026, 10, 1), 40));
  assert.equal(
    await firstAvailableDay({ load, timeframe: DAY_S, now: NOW }),
    Date.UTC(2026, 10, 1)
  );
  assert.equal(requests.length, 1);
});

test("the search stops after the page limit at the oldest bar found", async () => {
  const history = days(FIRST, Math.floor((NOW - FIRST) / DAY_MS) + 1);
  const { load, requests } = source(history);
  const first = await firstAvailableDay({
    load,
    timeframe: DAY_S,
    now: NOW,
    pageSize: 100,
    maxPages: 2,
  });
  assert.equal(requests.length, 2);
  assert.equal(first, history[history.length - 200]?.timestamp);
});

test("no bars, or a failed request, give what was found before", async () => {
  assert.equal(
    await firstAvailableDay({
      load: () => Promise.resolve([]),
      timeframe: DAY_S,
      now: NOW,
    }),
    null
  );
  let calls = 0;
  const first = await firstAvailableDay({
    load: (params) => {
      calls += 1;
      if (calls > 1) {
        return Promise.reject(new Error("unavailable"));
      }
      return Promise.resolve(days((params.timeEnd ?? NOW) - 10 * DAY_MS, 10));
    },
    timeframe: DAY_S,
    now: NOW,
    pageSize: 10,
  });
  assert.equal(first, NOW + 1 - 10 * DAY_MS);
});
