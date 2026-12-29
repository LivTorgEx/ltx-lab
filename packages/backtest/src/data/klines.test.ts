import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_RETRY_AFTER_SECONDS,
  KLINE_PAGE_LIMIT,
  KlineFetchCache,
  fetchKlineWindow,
  fetchKlines,
  fetchPlannedKlines,
  findKlineGaps,
  gapDiagnostic,
  klineFetchKey,
  klineFetchRunError,
  klineWindows,
  klinesUrl,
  planKlineFetches,
  windowCandles,
} from "./klines";
import type {
  KlineClient,
  KlineFetch,
  KlineFetchError,
  KlineFetchResult,
  KlineHttpResponse,
  KlinePlan,
  KlinePlanResult,
} from "./klines";
import type { JsonObject, JsonValue } from "@ltx-lab/engine";
import type { Candle } from "@ltx-lab/ta";
import type { BacktestRunError } from "../protocol";

const MINUTE = 60_000;
const FIVE_MINUTES = 300_000;
const HOUR = 3_600_000;
/** 30 Sep 2026 00:00 UTC. */
const T0 = Date.UTC(2026, 8, 30);
const SYMBOL = "exchange#base-quote#swap";
const BASE_URL = "https://market-data.example.test/";

// ---------------------------------------------------------------- helpers

function apiRow(time: number, timeframe: number, close = 100): JsonObject {
  return {
    symbol_key: SYMBOL,
    timeframe,
    time,
    open: close - 1,
    close,
    low: close - 2,
    high: close + 1,
    qty_buy: 2,
    qty_sell: 3,
    asset_buy: 2 * close,
    asset_sell: 3 * close,
  };
}

function reply(
  status: number,
  body: JsonValue,
  headers: { [name: string]: string } = {}
): KlineHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: (name) => headers[name.toLowerCase()] ?? null },
    json: () => Promise.resolve(body),
  };
}

function notJsonReply(status: number): KlineHttpResponse {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: { get: () => null },
    json: () => Promise.reject(new SyntaxError("Unexpected token <")),
  };
}

type Query = {
  symbolKey: string | null;
  timeframe: number;
  start: number;
  end: number;
  limit: number;
};

function parseQuery(url: string): Query {
  const params = new URL(url).searchParams;
  return {
    symbolKey: params.get("symbol_key"),
    timeframe: Number(params.get("timeframe")),
    start: Number(params.get("time_start")),
    end: Number(params.get("time_end")),
    limit: Number(params.get("limit")),
  };
}

/**
 * A fake market-data API: every epoch-aligned bar of the window except
 * `missing`, ascending, and only the latest `limit` bars of the window (the
 * endpoint's paging rule).
 */
function market(
  urls: string[],
  missing: ReadonlySet<number> = new Set()
): KlineFetch {
  return (url) => {
    urls.push(url);
    const query = parseQuery(url);
    const step = query.timeframe * 1000;
    const rows: JsonValue[] = [];
    for (
      let time = Math.ceil(query.start / step) * step;
      time < query.end;
      time += step
    ) {
      if (!missing.has(time)) {
        rows.push(apiRow(time, query.timeframe));
      }
    }
    return Promise.resolve(reply(200, rows.slice(-query.limit)));
  };
}

/** Replies in order; the last reply repeats. */
function scripted(
  urls: string[],
  replies: readonly (KlineHttpResponse | Error)[]
): KlineFetch {
  return (url) => {
    const next = replies[Math.min(urls.length, replies.length - 1)];
    urls.push(url);
    if (next === undefined || next instanceof Error) {
      return Promise.reject(next ?? new Error("no reply"));
    }
    return Promise.resolve(next);
  };
}

function client(
  fetch: KlineFetch,
  waits: number[] = [],
  signal: AbortSignal = new AbortController().signal
): KlineClient {
  return {
    baseUrl: BASE_URL,
    symbolKey: SYMBOL,
    signal,
    fetch,
    wait: (ms) => {
      waits.push(ms);
      return Promise.resolve();
    },
  };
}

function valueOf<T>(result: KlineFetchResult<T>): T {
  if (!result.ok) {
    throw new Error(`unexpected failure: ${JSON.stringify(result.error)}`);
  }
  return result.value;
}

function errorOf<T>(result: KlineFetchResult<T>): KlineFetchError {
  if (result.ok) {
    throw new Error("unexpected success");
  }
  return result.error;
}

function planOf(result: KlinePlanResult): KlinePlan {
  if (!result.ok) {
    throw new Error(`unexpected failure: ${JSON.stringify(result.error)}`);
  }
  return result.plan;
}

function planErrorOf(result: KlinePlanResult): BacktestRunError {
  if (result.ok) {
    throw new Error("unexpected success");
  }
  return result.error;
}

function candle(timestamp: number, close = 100): Candle {
  return {
    timestamp,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  };
}

function times(candles: readonly Candle[]): number[] {
  return candles.map((item) => item.timestamp);
}

// ---------------------------------------------------------------- windows

test("splits a range into windows of at most 5000 bars", () => {
  const end = T0 + 12_000 * MINUTE;
  assert.deepEqual(klineWindows(T0, end, 60), [
    { start: T0, end: T0 + 5000 * MINUTE },
    { start: T0 + 5000 * MINUTE, end: T0 + 10_000 * MINUTE },
    { start: T0 + 10_000 * MINUTE, end },
  ]);
  assert.deepEqual(klineWindows(T0, T0 + 10 * FIVE_MINUTES, 300), [
    { start: T0, end: T0 + 10 * FIVE_MINUTES },
  ]);
  assert.deepEqual(klineWindows(T0, T0, 60), []);
});

test("a window never holds more than 5000 bar opens, also from an unaligned start", () => {
  const start = T0 - 21 * MINUTE - 30_000;
  const windows = klineWindows(start, start + 11_000 * MINUTE, 60);
  for (const window of windows) {
    const first = Math.ceil(window.start / MINUTE) * MINUTE;
    const bars = Math.floor((window.end - 1 - first) / MINUTE) + 1;
    assert.ok(bars <= KLINE_PAGE_LIMIT, `window holds ${bars} bars`);
  }
  assert.equal(windows[0]?.start, start);
  assert.equal(windows[windows.length - 1]?.end, start + 11_000 * MINUTE);
});

test("builds the request URL with an encoded symbol key and the page limit", () => {
  const url = klinesUrl(BASE_URL, SYMBOL, 300, {
    start: T0,
    end: T0 + HOUR,
  });
  assert.equal(
    url,
    `https://market-data.example.test/api/klines?symbol_key=exchange%23base-quote%23swap&timeframe=300&time_start=${T0}&time_end=${T0 + HOUR}&limit=5000`
  );
});

// ---------------------------------------------------------------- fetch

test("fetches a range window by window and keeps every bar", async () => {
  const urls: string[] = [];
  const end = T0 + 12_000 * MINUTE;
  const series = valueOf(
    await fetchKlines({ timeframe: 60, start: T0, end }, client(market(urls)))
  );

  assert.deepEqual(
    urls.map(parseQuery),
    [
      { start: T0, end: T0 + 5000 * MINUTE },
      { start: T0 + 5000 * MINUTE, end: T0 + 10_000 * MINUTE },
      { start: T0 + 10_000 * MINUTE, end },
    ].map((window) => ({
      symbolKey: SYMBOL,
      timeframe: 60,
      start: window.start,
      end: window.end,
      limit: 5000,
    }))
  );
  assert.equal(series.candles.length, 12_000);
  assert.equal(series.candles[0]?.timestamp, T0);
  assert.equal(series.candles[11_999]?.timestamp, end - MINUTE);
  for (let index = 1; index < series.candles.length; index += 1) {
    assert.equal(
      series.candles[index]?.timestamp,
      T0 + index * MINUTE,
      `bar ${index}`
    );
  }
  assert.deepEqual(series.candles[0], {
    timestamp: T0,
    open: 99,
    high: 101,
    low: 98,
    close: 100,
    volume: 5,
    qty_buy: 2,
    qty_sell: 3,
  });
  assert.deepEqual(series.gaps, []);
});

test("keeps the oldest bar of a range one bar longer than a page", async () => {
  // The endpoint returns the latest `limit` bars of an oversized window, so a
  // single 5001-bar request would lose the first bar.
  const urls: string[] = [];
  const series = valueOf(
    await fetchKlines(
      { timeframe: 60, start: T0, end: T0 + 5001 * MINUTE },
      client(market(urls))
    )
  );
  assert.equal(urls.length, 2);
  assert.equal(series.candles.length, 5001);
  assert.equal(series.candles[0]?.timestamp, T0);
  assert.deepEqual(series.gaps, []);
});

test("waits Retry-After seconds on 429 and retries", async () => {
  const urls: string[] = [];
  const waits: number[] = [];
  const rateLimited = reply(
    429,
    { code: "rate_limited", retry_after_seconds: 30 },
    { "retry-after": "7" }
  );
  const ok = reply(200, [apiRow(T0, 60), apiRow(T0 + MINUTE, 60)]);
  const result = await fetchKlineWindow(
    client(scripted(urls, [rateLimited, rateLimited, ok]), waits),
    60,
    { start: T0, end: T0 + 2 * MINUTE }
  );

  assert.deepEqual(times(valueOf(result)), [T0, T0 + MINUTE]);
  assert.equal(urls.length, 3);
  assert.deepEqual(waits, [7000, 7000]);
  assert.equal(new Set(urls).size, 1);
});

test("falls back to retry_after_seconds of the body, then to 30 seconds", async () => {
  const waits: number[] = [];
  const ok = reply(200, []);
  await fetchKlineWindow(
    client(
      scripted(
        [],
        [
          reply(429, { retry_after_seconds: 12 }),
          reply(
            429,
            { error: "busy" },
            { "retry-after": "Wed, 21 Oct 2026 07:28:00 GMT" }
          ),
          notJsonReply(429),
          ok,
        ]
      ),
      waits
    ),
    60,
    { start: T0, end: T0 + MINUTE }
  );
  assert.deepEqual(waits, [
    12_000,
    DEFAULT_RETRY_AFTER_SECONDS * 1000,
    DEFAULT_RETRY_AFTER_SECONDS * 1000,
  ]);
});

test("gives up after 3 retries of a 429", async () => {
  const urls: string[] = [];
  const waits: number[] = [];
  const error = errorOf(
    await fetchKlineWindow(
      client(scripted(urls, [reply(429, {}, { "retry-after": "30" })]), waits),
      60,
      { start: T0, end: T0 + MINUTE }
    )
  );

  assert.equal(urls.length, 4);
  assert.deepEqual(waits, [30_000, 30_000, 30_000]);
  assert.deepEqual(error, {
    kind: "http",
    timeframe: 60,
    status: 429,
    message: "60s candles are rate limited; gave up after 3 retries",
  });
  assert.deepEqual(klineFetchRunError(error), {
    kind: "fetch",
    status: 429,
    message: "60s candles are rate limited; gave up after 3 retries",
  });
});

test("fails on other HTTP errors without retrying and keeps the API message", async () => {
  const urls: string[] = [];
  const error = errorOf(
    await fetchKlineWindow(
      client(
        scripted(urls, [
          reply(422, {
            error: "Provider does not support timeframe 60 seconds",
          }),
        ])
      ),
      60,
      { start: T0, end: T0 + MINUTE }
    )
  );
  assert.equal(urls.length, 1);
  assert.deepEqual(error, {
    kind: "http",
    timeframe: 60,
    status: 422,
    message:
      "60s candles request failed with HTTP 422: Provider does not support timeframe 60 seconds",
  });

  const plain = errorOf(
    await fetchKlineWindow(client(scripted([], [notJsonReply(502)])), 300, {
      start: T0,
      end: T0 + FIVE_MINUTES,
    })
  );
  assert.deepEqual(klineFetchRunError(plain), {
    kind: "fetch",
    status: 502,
    message: "300s candles request failed with HTTP 502",
  });
});

test("reports a failed request without a response as a network error", async () => {
  const error = errorOf(
    await fetchKlineWindow(
      client(scripted([], [new TypeError("Failed to fetch")])),
      60,
      { start: T0, end: T0 + MINUTE }
    )
  );
  assert.equal(error.kind, "network");
  assert.deepEqual(klineFetchRunError(error), {
    kind: "fetch",
    status: null,
    message: "60s candles could not be fetched (network or CORS failure)",
  });
});

test("reports bodies outside the contract as decode errors", async () => {
  const window = { start: T0, end: T0 + 3 * MINUTE };
  const decodeError = async (
    response: KlineHttpResponse
  ): Promise<KlineFetchError> =>
    errorOf(
      await fetchKlineWindow(client(scripted([], [response])), 60, window)
    );

  assert.deepEqual(await decodeError(notJsonReply(200)), {
    kind: "decode",
    timeframe: 60,
    status: 200,
    message: "60s candles: klines response is not JSON",
  });
  assert.deepEqual(await decodeError(reply(200, { rows: [] })), {
    kind: "decode",
    timeframe: 60,
    status: 200,
    message: "60s candles: klines response must be a JSON array",
  });
  const nullClose = { ...apiRow(T0 + MINUTE, 60), close: null };
  const error = await decodeError(reply(200, [apiRow(T0, 60), nullClose]));
  assert.deepEqual(klineFetchRunError(error), {
    kind: "fetch",
    status: 200,
    message: "60s candles: kline row 1 field `close` must be a finite number",
  });
});

test("keeps the later row of a repeated bar time", async () => {
  const series = valueOf(
    await fetchKlineWindow(
      client(
        scripted(
          [],
          [
            reply(200, [
              apiRow(T0, 60, 100),
              apiRow(T0 + MINUTE, 60, 101),
              apiRow(T0 + MINUTE, 60, 105),
              apiRow(T0 + 2 * MINUTE, 60, 102),
            ]),
          ]
        )
      ),
      60,
      { start: T0, end: T0 + 3 * MINUTE }
    )
  );
  assert.deepEqual(
    series.map((item) => [item.timestamp, item.close]),
    [
      [T0, 100],
      [T0 + MINUTE, 105],
      [T0 + 2 * MINUTE, 102],
    ]
  );
});

test("rejects rows that go back in time or leave the requested window", () => {
  const window = { start: T0, end: T0 + 3 * MINUTE };
  assert.deepEqual(windowCandles([candle(T0 + MINUTE), candle(T0)], window), {
    ok: false,
    message: `kline row 1 time ${T0} is before the previous row time ${T0 + MINUTE}; rows must be in ascending time order`,
  });
  assert.deepEqual(windowCandles([candle(T0 - MINUTE)], window), {
    ok: false,
    message: `kline row 0 time ${T0 - MINUTE} is outside the requested window [${T0}, ${T0 + 3 * MINUTE})`,
  });
  assert.deepEqual(windowCandles([candle(T0 + 3 * MINUTE)], window), {
    ok: false,
    message: `kline row 0 time ${T0 + 3 * MINUTE} is outside the requested window [${T0}, ${T0 + 3 * MINUTE})`,
  });
});

// ---------------------------------------------------------------- cancel

test("does not fetch once the signal is aborted", async () => {
  const urls: string[] = [];
  const controller = new AbortController();
  controller.abort();
  const result = await fetchKlines(
    { timeframe: 60, start: T0, end: T0 + MINUTE },
    client(market(urls), [], controller.signal)
  );
  assert.deepEqual(errorOf(result), { kind: "cancelled" });
  assert.deepEqual(urls, []);
});

test("an abort during the Retry-After wait cancels the fetch", async () => {
  const urls: string[] = [];
  const controller = new AbortController();
  const fetch = scripted(urls, [reply(429, {}, { "retry-after": "30" })]);
  const result = await fetchKlineWindow(
    {
      baseUrl: BASE_URL,
      symbolKey: SYMBOL,
      signal: controller.signal,
      fetch,
      wait: () => {
        controller.abort();
        return Promise.resolve();
      },
    },
    60,
    { start: T0, end: T0 + MINUTE }
  );
  assert.deepEqual(errorOf(result), { kind: "cancelled" });
  assert.equal(urls.length, 1);
  assert.deepEqual(klineFetchRunError(errorOf(result)), { kind: "cancelled" });
});

test(
  "the default wait ends early when the signal aborts",
  { timeout: 5000 },
  async () => {
    const controller = new AbortController();
    const started = Date.now();
    const pending = fetchKlineWindow(
      {
        baseUrl: BASE_URL,
        symbolKey: SYMBOL,
        signal: controller.signal,
        fetch: scripted([], [reply(429, {}, { "retry-after": "3600" })]),
      },
      60,
      { start: T0, end: T0 + MINUTE }
    );
    setTimeout(() => controller.abort(), 20);
    assert.deepEqual(errorOf(await pending), { kind: "cancelled" });
    assert.ok(Date.now() - started < 4000);
  }
);

test("a fetch rejected by the abort is a cancellation, not a network error", async () => {
  const controller = new AbortController();
  const result = await fetchKlineWindow(
    {
      baseUrl: BASE_URL,
      symbolKey: SYMBOL,
      signal: controller.signal,
      fetch: () => {
        controller.abort();
        return Promise.reject(new Error("The operation was aborted"));
      },
    },
    60,
    { start: T0, end: T0 + MINUTE }
  );
  assert.deepEqual(errorOf(result), { kind: "cancelled" });
});

// ---------------------------------------------------------------- gaps

test("reports missing bars before, between and after the fetched bars", async () => {
  const end = T0 + 20 * MINUTE;
  const missing = new Set([
    T0,
    T0 + MINUTE,
    T0 + 7 * MINUTE,
    T0 + 8 * MINUTE,
    T0 + 9 * MINUTE,
    T0 + 15 * MINUTE,
    T0 + 19 * MINUTE,
  ]);
  const series = valueOf(
    await fetchKlines(
      { timeframe: 60, start: T0, end },
      client(market([], missing))
    )
  );
  assert.equal(series.candles.length, 13);
  assert.deepEqual(series.gaps, [
    { timeframe: 60, from: T0, to: T0 + 2 * MINUTE, missingBars: 2 },
    {
      timeframe: 60,
      from: T0 + 7 * MINUTE,
      to: T0 + 10 * MINUTE,
      missingBars: 3,
    },
    {
      timeframe: 60,
      from: T0 + 15 * MINUTE,
      to: T0 + 16 * MINUTE,
      missingBars: 1,
    },
    { timeframe: 60, from: T0 + 19 * MINUTE, to: end, missingBars: 1 },
  ]);
  assert.deepEqual(series.gaps.map(gapDiagnostic), [
    {
      time: T0,
      kind: "data_gap",
      message:
        "2 60s candles missing from 2026-09-30T00:00:00.000Z to 2026-09-30T00:02:00.000Z",
    },
    {
      time: T0 + 7 * MINUTE,
      kind: "data_gap",
      message:
        "3 60s candles missing from 2026-09-30T00:07:00.000Z to 2026-09-30T00:10:00.000Z",
    },
    {
      time: T0 + 15 * MINUTE,
      kind: "data_gap",
      message:
        "1 60s candle missing from 2026-09-30T00:15:00.000Z to 2026-09-30T00:16:00.000Z",
    },
    {
      time: T0 + 19 * MINUTE,
      kind: "data_gap",
      message:
        "1 60s candle missing from 2026-09-30T00:19:00.000Z to 2026-09-30T00:20:00.000Z",
    },
  ]);
});

test("a gap spanning a window boundary is one gap", async () => {
  const missing = new Set<number>();
  for (let bar = 4998; bar < 5003; bar += 1) {
    missing.add(T0 + bar * MINUTE);
  }
  const series = valueOf(
    await fetchKlines(
      { timeframe: 60, start: T0, end: T0 + 6000 * MINUTE },
      client(market([], missing))
    )
  );
  assert.deepEqual(series.gaps, [
    {
      timeframe: 60,
      from: T0 + 4998 * MINUTE,
      to: T0 + 5003 * MINUTE,
      missingBars: 5,
    },
  ]);
});

test("an empty range is one gap over its aligned bars", () => {
  const start = T0 + 30_000;
  assert.deepEqual(findKlineGaps([], 60, start, T0 + 5 * MINUTE + 1), [
    { timeframe: 60, from: T0 + MINUTE, to: T0 + 6 * MINUTE, missingBars: 5 },
  ]);
  assert.deepEqual(findKlineGaps([], 60, T0, T0 + 1), [
    { timeframe: 60, from: T0, to: T0 + MINUTE, missingBars: 1 },
  ]);
});

test("an unaligned range start or end is not a gap by itself", () => {
  const candles = [candle(T0 + MINUTE), candle(T0 + 2 * MINUTE)];
  assert.deepEqual(
    findKlineGaps(candles, 60, T0 + 30_000, T0 + 2 * MINUTE + 1),
    []
  );
  assert.deepEqual(
    findKlineGaps(candles, 60, T0 - 30_000, T0 + 3 * MINUTE + 1),
    [
      { timeframe: 60, from: T0, to: T0 + MINUTE, missingBars: 1 },
      {
        timeframe: 60,
        from: T0 + 3 * MINUTE,
        to: T0 + 4 * MINUTE,
        missingBars: 1,
      },
    ]
  );
});

// ---------------------------------------------------------------- plan

const RANGE = { start: T0, end: Date.UTC(2026, 10, 30) };

test("plans the quality timeframe over the range without warm-up", () => {
  assert.deepEqual(planOf(planKlineFetches("candle_5m", RANGE, [])), {
    baseTimeframe: 300,
    ranges: [
      { timeframe: 300, start: RANGE.start, end: RANGE.end, warmupBars: 0 },
    ],
  });
});

test("plans warm-up bars per timeframe and shares the quality timeframe fetch", () => {
  const plan = planOf(
    planKlineFetches("candle_1m", RANGE, [
      { timeframe: 3600, bars: 2 },
      { timeframe: 300, bars: 14 },
      { timeframe: 60, bars: 20 },
      { timeframe: 300, bars: 30 },
    ])
  );
  assert.deepEqual(plan, {
    baseTimeframe: 60,
    ranges: [
      {
        timeframe: 60,
        start: RANGE.start - 21 * MINUTE,
        end: RANGE.end,
        warmupBars: 20,
      },
      {
        timeframe: 300,
        start: RANGE.start - 31 * FIVE_MINUTES,
        end: RANGE.end,
        warmupBars: 30,
      },
      {
        timeframe: 3600,
        start: RANGE.start - 3 * HOUR,
        end: RANGE.end,
        warmupBars: 2,
      },
    ],
  });
});

test("refuses a timeframe below the quality", () => {
  assert.deepEqual(
    planErrorOf(
      planKlineFetches("candle_5m", RANGE, [
        { timeframe: 300, bars: 5 },
        { timeframe: 60, bars: 1 },
      ])
    ),
    {
      kind: "unsupported",
      feature: "timeframe_below_quality",
      message:
        "the program needs 60s candles, below the 300s candles of quality candle_5m",
    }
  );
});

test("refuses a timeframe that is not a whole number of quality bars", () => {
  assert.deepEqual(
    planErrorOf(
      planKlineFetches("candle_3m", RANGE, [
        { timeframe: 900, bars: 2 },
        { timeframe: 300, bars: 1 },
      ])
    ),
    {
      kind: "unsupported",
      feature: "timeframe_not_quality_multiple",
      message:
        "the program needs 300s candles, which are not a whole number of the 180s candles of quality candle_3m",
    }
  );
});

test("refuses an empty or fractional range", () => {
  for (const range of [
    { start: T0, end: T0 },
    { start: T0 + MINUTE, end: T0 },
    { start: T0 + 0.5, end: T0 + MINUTE },
    { start: T0, end: Number.POSITIVE_INFINITY },
  ]) {
    assert.equal(
      planErrorOf(planKlineFetches("candle_1m", range, [])).kind,
      "invalid_request"
    );
  }
});

test("fetches a whole plan with window progress and candles per timeframe", async () => {
  const urls: string[] = [];
  const progress: [number, number][] = [];
  const start = T0;
  const end = T0 + 6000 * MINUTE;
  const plan = planOf(
    planKlineFetches("candle_1m", { start, end }, [
      { timeframe: 3600, bars: 3 },
    ])
  );
  const missing = new Set([T0 + 10 * MINUTE]);
  const set = valueOf(
    await fetchPlannedKlines(
      plan,
      client(market(urls, missing)),
      (done, total) => progress.push([done, total])
    )
  );

  assert.deepEqual(progress, [
    [1, 3],
    [2, 3],
    [3, 3],
  ]);
  assert.deepEqual(
    urls.map((url) => parseQuery(url).timeframe),
    [60, 60, 3600]
  );
  assert.deepEqual([...set.candles.keys()], [60, 3600]);
  assert.equal(set.candles.get(60)?.length, 5999);
  assert.deepEqual(times(set.candles.get(3600) ?? []), [
    ...[-4, -3, -2, -1].map((hour) => T0 + hour * HOUR),
    ...Array.from({ length: 100 }, (_, hour) => T0 + hour * HOUR),
  ]);
  assert.deepEqual(set.gaps, [
    {
      timeframe: 60,
      from: T0 + 10 * MINUTE,
      to: T0 + 11 * MINUTE,
      missingBars: 1,
    },
  ]);
});

test("a failing timeframe fails the whole plan", async () => {
  const urls: string[] = [];
  const plan = planOf(
    planKlineFetches("candle_1m", { start: T0, end: T0 + HOUR }, [
      { timeframe: 3600, bars: 1 },
    ])
  );
  const fetch: KlineFetch = (url) => {
    urls.push(url);
    return Promise.resolve(
      parseQuery(url).timeframe === 3600
        ? reply(404, { error: "Symbol was not found" })
        : reply(200, [])
    );
  };
  const error = errorOf(await fetchPlannedKlines(plan, client(fetch)));
  assert.deepEqual(error, {
    kind: "http",
    timeframe: 3600,
    status: 404,
    message: "3600s candles request failed with HTTP 404: Symbol was not found",
  });
  assert.equal(urls.length, 2);
});

test("reports each 429 wait before it starts, not the final give-up", async () => {
  const events: string[] = [];
  const rateLimited = reply(429, {}, { "retry-after": "5" });
  const limited: KlineClient = {
    ...client(scripted([], [rateLimited])),
    wait: (ms) => {
      events.push(`wait ${ms}`);
      return Promise.resolve();
    },
    onRateLimited: (ms) => {
      events.push(`rate limited ${ms}`);
    },
  };
  errorOf(await fetchKlineWindow(limited, 60, { start: T0, end: T0 + MINUTE }));
  assert.deepEqual(events, [
    "rate limited 5000",
    "wait 5000",
    "rate limited 5000",
    "wait 5000",
    "rate limited 5000",
    "wait 5000",
  ]);
});

test("with a forecast every range ends at B and the quality range reaches back for the generator and the bars forming at T0", () => {
  // B = 12:43, T0 = 12:42; the range starts at 12:30.
  const boundary = T0 + 12 * HOUR + 43 * MINUTE;
  const start = T0 + 12 * HOUR + 30 * MINUTE;
  const plan = planOf(
    planKlineFetches(
      "candle_1m",
      { start, end: boundary + 60 * MINUTE },
      [
        { timeframe: 60, bars: 5 },
        { timeframe: 300, bars: 3 },
        { timeframe: HOUR / 1000, bars: 2 },
      ],
      boundary
    )
  );
  assert.deepEqual(plan.ranges, [
    // The earliest of: 6 bars before the start, B − 100 bars, the forming
    // 5m bar (12:40) and the forming hour (12:00).
    {
      timeframe: 60,
      start: boundary - 100 * MINUTE,
      end: boundary,
      warmupBars: 5,
    },
    {
      timeframe: 300,
      start: start - 4 * FIVE_MINUTES,
      end: boundary,
      warmupBars: 3,
    },
    { timeframe: 3600, start: start - 3 * HOUR, end: boundary, warmupBars: 2 },
  ]);

  // The 4h bar forming at T0 (12:00) opens before B − 100 bars.
  const late = T0 + 13 * HOUR + 50 * MINUTE;
  const short = planOf(
    planKlineFetches(
      "candle_1m",
      { start: late, end: late + 10 * MINUTE },
      [{ timeframe: (4 * HOUR) / 1000, bars: 2 }],
      late
    )
  );
  assert.deepEqual(short.ranges[0], {
    timeframe: 60,
    start: late - 110 * MINUTE,
    end: late,
    warmupBars: 0,
  });

  // A bar that closes exactly at B is real: it needs no 1m bars.
  const onHour = T0 + 14 * HOUR;
  const aligned = planOf(
    planKlineFetches(
      "candle_1m",
      { start: onHour - 300 * MINUTE, end: onHour + MINUTE },
      [{ timeframe: HOUR / 1000, bars: 2 }],
      onHour
    )
  );
  assert.equal(aligned.ranges[0]?.start, onHour - 300 * MINUTE);

  // Without a forecast nothing changes.
  const plain = planOf(
    planKlineFetches("candle_1m", { start, end: boundary }, [
      { timeframe: 60, bars: 5 },
    ])
  );
  assert.deepEqual(plain.ranges, [
    { timeframe: 60, start: start - 6 * MINUTE, end: boundary, warmupBars: 5 },
  ]);
});

test("with a forecast on candles longer than 1m the generator's 1m bars are their own range", () => {
  // B = 12:43, T0 = 12:42; the 1h range starts at 09:00.
  const boundary = T0 + 12 * HOUR + 43 * MINUTE;
  const start = T0 + 9 * HOUR;
  const plan = planOf(
    planKlineFetches(
      "candle_60m",
      { start, end: T0 + 15 * HOUR },
      [{ timeframe: (4 * HOUR) / 1000, bars: 2 }],
      boundary
    )
  );
  assert.equal(plan.baseTimeframe, 3600);
  assert.deepEqual(plan.ranges, [
    // The earliest of B − 100 1m bars (11:03), the forming hour (12:00) and
    // the forming 4h bar (12:00).
    {
      timeframe: 60,
      start: boundary - 100 * MINUTE,
      end: boundary,
      warmupBars: 0,
    },
    { timeframe: 3600, start, end: boundary, warmupBars: 0 },
    {
      timeframe: 14400,
      start: start - 12 * HOUR,
      end: boundary,
      warmupBars: 2,
    },
  ]);

  // The 1D bar forming at T0 opens at midnight, before B − 100 bars.
  const daily = planOf(
    planKlineFetches(
      "candle_60m",
      { start, end: T0 + 15 * HOUR },
      [{ timeframe: (24 * HOUR) / 1000, bars: 1 }],
      boundary
    )
  );
  assert.deepEqual(daily.ranges[0], {
    timeframe: 60,
    start: T0,
    end: boundary,
    warmupBars: 0,
  });

  // Without a forecast there is no 1m range.
  const plain = planOf(
    planKlineFetches("candle_60m", { start, end: T0 + 12 * HOUR }, [])
  );
  assert.deepEqual(plain.ranges, [
    { timeframe: 3600, start, end: T0 + 12 * HOUR, warmupBars: 0 },
  ]);
});

test("the fetch cache returns the last fetch only for its URL, symbol and plan", () => {
  const plan = planOf(
    planKlineFetches("candle_1m", { start: T0, end: T0 + HOUR }, [])
  );
  const later = planOf(
    planKlineFetches("candle_1m", { start: T0 + MINUTE, end: T0 + HOUR }, [])
  );
  const key = klineFetchKey(BASE_URL, SYMBOL, plan);
  const candles = { candles: new Map([[60, [candle(T0)]]]), gaps: [] };
  const cache = new KlineFetchCache();
  assert.equal(cache.get(key), null);
  cache.set(key, candles);
  assert.equal(cache.get(key), candles);
  assert.equal(cache.get(klineFetchKey(BASE_URL, SYMBOL, later)), null);
  assert.equal(cache.get(klineFetchKey(BASE_URL, "other#key", plan)), null);
  assert.equal(
    cache.get(klineFetchKey("https://other.example.test", SYMBOL, plan)),
    null
  );
  assert.equal(klineFetchKey(BASE_URL, SYMBOL, plan), key);
  // A new fetch replaces the last one.
  cache.set(klineFetchKey(BASE_URL, SYMBOL, later), candles);
  assert.equal(cache.get(key), null);
});
