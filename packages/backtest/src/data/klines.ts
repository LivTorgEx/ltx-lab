/**
 * Candle download from the market-data API (`GET {base}/api/klines`).
 *
 * Endpoint rules (`api_market_data/src/api/klines.rs`, `services/kline_history.rs`):
 * - `time_start` is inclusive (rounded up to a bar), `time_end` exclusive,
 *   `limit` is clamped to 1..=5000.
 * - When a window holds more than `limit` bars, the response is the latest
 *   `limit` bars of it. Windows of at most 5000 bars therefore always come
 *   back complete, so the range is read window by window, oldest first.
 * - 429 carries `Retry-After: 30`; the client waits and retries at most
 *   3 times. Every other non-OK status fails the fetch.
 *
 * Each window is decoded and checked: rows must lie inside the window and
 * must not go back in time; a repeated bar time keeps the later row. Missing
 * bars of the whole range are reported as gaps, not as errors.
 *
 * A run with a forecast fetches nothing at or after B (the open of the
 * first forecast bar): every range ends at B, and the 1m range (the
 * generator's) reaches back far enough for the generator's window and for
 * the real part of every planned bar still forming at T0
 * (`planKlineFetches`). A worker keeps its last fetch (`KlineFetchCache`),
 * so a re-run of the same plan downloads nothing.
 */
import { assertNever } from "../assertNever";
import { candleBucket } from "../forecast/aggregate";
import {
  FORECAST_HISTORY_BARS,
  FORECAST_STEP_MS,
  FORECAST_TIMEFRAME,
} from "../forecast/generate";
import { qualityTimeframe } from "../protocol";
import {
  decodeKlineRows,
  errorBodyMessage,
  klineCandle,
  retryAfterBodySeconds,
  retryAfterHeaderSeconds,
} from "./decode";
import type { JsonValue, TaRequirement } from "@ltx-lab/engine";
import type { Candle } from "@ltx-lab/ta";
import type {
  BacktestQuality,
  BacktestRange,
  BacktestRunError,
} from "../protocol";
import type { BacktestDiagnosticDraft } from "../result";

/** Bars per request; the endpoint maximum. */
export const KLINE_PAGE_LIMIT = 5000;

/** Retries after a 429 before the fetch fails. */
export const MAX_RATE_LIMIT_RETRIES = 3;

/** Wait after a 429 without a usable `Retry-After`; the API sends 30. */
export const DEFAULT_RETRY_AFTER_SECONDS = 30;

/** The part of a fetch `Response` the client reads. `Response` fits. */
export type KlineHttpResponse = {
  readonly ok: boolean;
  readonly status: number;
  readonly headers: { get(name: string): string | null };
  json(): Promise<JsonValue>;
};

/** A `fetch`-compatible function; the global `fetch` fits. */
export type KlineFetch = (
  url: string,
  init: { signal: AbortSignal }
) => Promise<KlineHttpResponse>;

/**
 * Waits `ms` milliseconds. It may settle early when `signal` aborts; the
 * client checks the signal afterwards.
 */
export type KlineWait = (ms: number, signal: AbortSignal) => Promise<void>;

/** Where and how to fetch. `fetch` and `wait` default to the globals. */
export type KlineClient = {
  readonly baseUrl: string;
  /** The run symbol key; the API resolves a linked market-data symbol. */
  readonly symbolKey: string;
  readonly signal: AbortSignal;
  readonly fetch?: KlineFetch;
  readonly wait?: KlineWait;
  /** Runs before each wait after a 429, with the wait in milliseconds. */
  readonly onRateLimited?: (waitMs: number) => void;
};

/** Milliseconds: `start` inclusive, `end` exclusive. */
export type KlineWindow = {
  readonly start: number;
  readonly end: number;
};

/** One timeframe to fetch, in milliseconds (`end` exclusive). */
export type KlineFetchRange = {
  /** Seconds. */
  readonly timeframe: number;
  readonly start: number;
  readonly end: number;
};

/** Bars missing in a fetched range. */
export type KlineGap = {
  /** Seconds. */
  readonly timeframe: number;
  /** Open time of the first missing bar (ms). */
  readonly from: number;
  /** End of the missing span (ms, exclusive) = `from + missingBars × timeframe`. */
  readonly to: number;
  readonly missingBars: number;
};

/** The candles of one range, ascending by bar open time. */
export type KlineSeries = KlineFetchRange & {
  readonly candles: Candle[];
  readonly gaps: KlineGap[];
};

export type KlineFetchError =
  /** A non-OK response; a 429 once the retries are used up. */
  | {
      readonly kind: "http";
      readonly timeframe: number;
      readonly status: number;
      readonly message: string;
    }
  /** No response (network, CORS or DNS failure). */
  | {
      readonly kind: "network";
      readonly timeframe: number;
      readonly message: string;
    }
  /** The response body is not the candle contract. */
  | {
      readonly kind: "decode";
      readonly timeframe: number;
      readonly status: number;
      readonly message: string;
    }
  | { readonly kind: "cancelled" };

export type KlineFetchResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly error: KlineFetchError };

/** Ranges per timeframe for one run, ascending by timeframe. */
export type KlinePlan = {
  /** The quality timeframe the simulation steps on (seconds). */
  readonly baseTimeframe: number;
  /**
   * The quality range, the range of each required timeframe and, for a
   * forecast on candles longer than 1m, the generator's 1m range.
   */
  readonly ranges: readonly KlinePlanRange[];
};

export type KlinePlanRange = KlineFetchRange & {
  /** Closed bars the program needs before the range start (0 = none). */
  readonly warmupBars: number;
};

export type KlinePlanResult =
  | { readonly ok: true; readonly plan: KlinePlan }
  | { readonly ok: false; readonly error: BacktestRunError };

/** Candles of a whole plan. */
export type KlineSet = {
  /** Candles by timeframe in seconds (fits the engine `TaCandleSource`). */
  readonly candles: Map<number, Candle[]>;
  readonly gaps: KlineGap[];
};

/**
 * Splits `[start, end)` into consecutive windows of at most `limit` bars:
 * `[s, min(s + limit × timeframe, end))`.
 */
export function klineWindows(
  start: number,
  end: number,
  timeframe: number,
  limit: number = KLINE_PAGE_LIMIT
): KlineWindow[] {
  const span = limit * timeframe * 1000;
  const windows: KlineWindow[] = [];
  for (let windowStart = start; windowStart < end; windowStart += span) {
    windows.push({
      start: windowStart,
      end: Math.min(windowStart + span, end),
    });
  }
  return windows;
}

/** The request URL of one window. */
export function klinesUrl(
  baseUrl: string,
  symbolKey: string,
  timeframe: number,
  window: KlineWindow,
  limit: number = KLINE_PAGE_LIMIT
): string {
  const query = new URLSearchParams({
    symbol_key: symbolKey,
    timeframe: String(timeframe),
    time_start: String(window.start),
    time_end: String(window.end),
    limit: String(limit),
  });
  return `${baseUrl.replace(/\/+$/, "")}/api/klines?${query.toString()}`;
}

/**
 * Checks the decoded candles of one window: every bar inside the window,
 * never going back in time. A repeated bar time keeps the later row.
 */
export function windowCandles(
  candles: readonly Candle[],
  window: KlineWindow
): { ok: true; candles: Candle[] } | { ok: false; message: string } {
  const result: Candle[] = [];
  for (let index = 0; index < candles.length; index += 1) {
    const candle = candles[index];
    if (candle === undefined) {
      continue;
    }
    const time = candle.timestamp;
    if (time < window.start || time >= window.end) {
      return {
        ok: false,
        message: `kline row ${index} time ${time} is outside the requested window [${window.start}, ${window.end})`,
      };
    }
    const previous = result[result.length - 1];
    if (previous !== undefined && time < previous.timestamp) {
      return {
        ok: false,
        message: `kline row ${index} time ${time} is before the previous row time ${previous.timestamp}; rows must be in ascending time order`,
      };
    }
    if (previous !== undefined && time === previous.timestamp) {
      result[result.length - 1] = candle;
    } else {
      result.push(candle);
    }
  }
  return { ok: true, candles: result };
}

/**
 * Bars missing from `candles` (ascending, deduplicated) in `[start, end)` of
 * a `timeframe` series: before the first bar, between bars and after the
 * last bar. Spacing is measured from the bars themselves; an empty series
 * counts every epoch-aligned bar of the range as missing.
 */
export function findKlineGaps(
  candles: readonly Candle[],
  timeframe: number,
  start: number,
  end: number
): KlineGap[] {
  const step = timeframe * 1000;
  const gaps: KlineGap[] = [];
  const gap = (from: number, missingBars: number): void => {
    gaps.push({ timeframe, from, to: from + missingBars * step, missingBars });
  };

  const first = candles[0];
  const last = candles[candles.length - 1];
  if (first === undefined || last === undefined) {
    const from = Math.ceil(start / step) * step;
    if (from < end) {
      gap(from, Math.floor((end - 1 - from) / step) + 1);
    }
    return gaps;
  }

  const leading = Math.floor((first.timestamp - start) / step);
  if (leading >= 1) {
    gap(first.timestamp - leading * step, leading);
  }
  let previous = first;
  for (const candle of candles) {
    const missing =
      Math.floor((candle.timestamp - previous.timestamp) / step) - 1;
    if (missing >= 1) {
      gap(previous.timestamp + step, missing);
    }
    previous = candle;
  }
  const trailing = Math.ceil((end - last.timestamp) / step) - 1;
  if (trailing >= 1) {
    gap(last.timestamp + step, trailing);
  }
  return gaps;
}

/** The result diagnostic of a gap. */
export function gapDiagnostic(gap: KlineGap): BacktestDiagnosticDraft {
  const bars = gap.missingBars === 1 ? "candle" : "candles";
  return {
    time: gap.from,
    kind: "data_gap",
    message: `${gap.missingBars} ${gap.timeframe}s ${bars} missing from ${new Date(gap.from).toISOString()} to ${new Date(gap.to).toISOString()}`,
  };
}

/** The run error of a failed fetch. */
export function klineFetchRunError(error: KlineFetchError): BacktestRunError {
  switch (error.kind) {
    case "http":
      return { kind: "fetch", status: error.status, message: error.message };
    case "network":
      return { kind: "fetch", status: null, message: error.message };
    case "decode":
      return { kind: "fetch", status: error.status, message: error.message };
    case "cancelled":
      return { kind: "cancelled" };
    default:
      return assertNever(error);
  }
}

/**
 * What a run fetches: the quality timeframe over `[start, end)`, and every
 * required timeframe from `start − (bars + 1) × timeframe` so that `bars`
 * closed bars exist at the start. A required timeframe equal to the quality
 * timeframe shares its fetch. A timeframe below the quality is refused, and
 * so is one that is not a whole number of quality bars (its bars would
 * close between two quality bar closes).
 *
 * With `forecastStart` (B: the forecast start of a run with a forecast, or
 * the range end of a trade-page simulation without one) every range ends at
 * B instead, and the 1m range (the generator's: the quality range on 1m
 * candles, its own range otherwise) starts at the earliest of its own start,
 * B − 100 1m bars (the generator's window) and the open of each planned bar
 * still forming at T0 (its real part, which the forecast completes).
 */
export function planKlineFetches(
  quality: BacktestQuality,
  range: BacktestRange,
  requirements: readonly TaRequirement[],
  forecastStart: number | null = null
): KlinePlanResult {
  if (
    !Number.isSafeInteger(range.start) ||
    !Number.isSafeInteger(range.end) ||
    range.start >= range.end
  ) {
    return {
      ok: false,
      error: {
        kind: "invalid_request",
        message:
          "the backtest range needs whole-millisecond start and end times with start before end",
      },
    };
  }

  const baseTimeframe = qualityTimeframe(quality);
  const warmup = new Map<number, number>([[baseTimeframe, 0]]);
  for (const requirement of requirements) {
    if (requirement.timeframe < baseTimeframe) {
      return {
        ok: false,
        error: {
          kind: "unsupported",
          feature: "timeframe_below_quality",
          message: `the program needs ${requirement.timeframe}s candles, below the ${baseTimeframe}s candles of quality ${quality}`,
        },
      };
    }
    if (requirement.timeframe % baseTimeframe !== 0) {
      return {
        ok: false,
        error: {
          kind: "unsupported",
          feature: "timeframe_not_quality_multiple",
          message: `the program needs ${requirement.timeframe}s candles, which are not a whole number of the ${baseTimeframe}s candles of quality ${quality}`,
        },
      };
    }
    warmup.set(
      requirement.timeframe,
      Math.max(warmup.get(requirement.timeframe) ?? 0, requirement.bars)
    );
  }

  const end = forecastStart ?? range.end;
  const minuteStart =
    forecastStart === null
      ? null
      : forecastMinuteStart(forecastStart, warmup.keys());
  const ranges = Array.from(
    warmup,
    ([timeframe, warmupBars]): KlinePlanRange => {
      const start =
        warmupBars > 0
          ? range.start - (warmupBars + 1) * timeframe * 1000
          : range.start;
      return {
        timeframe,
        start:
          timeframe === FORECAST_TIMEFRAME && minuteStart !== null
            ? Math.min(start, minuteStart)
            : start,
        end,
        warmupBars,
      };
    }
  );
  // On longer candles the generator's 1m bars are their own range.
  if (minuteStart !== null && !warmup.has(FORECAST_TIMEFRAME)) {
    ranges.push({
      timeframe: FORECAST_TIMEFRAME,
      start: minuteStart,
      end,
      warmupBars: 0,
    });
  }
  ranges.sort((left, right) => left.timeframe - right.timeframe);
  return { ok: true, plan: { baseTimeframe, ranges } };
}

/**
 * The earliest 1m bar a forecast needs before B: the generator's last 100
 * bars, and the open of every `timeframe` bar still forming at T0 (the 1m
 * bar before B).
 */
function forecastMinuteStart(
  forecastStart: number,
  timeframes: Iterable<number>
): number {
  const lastBar = forecastStart - FORECAST_STEP_MS;
  let start = forecastStart - FORECAST_HISTORY_BARS * FORECAST_STEP_MS;
  for (const timeframe of timeframes) {
    const open = candleBucket(lastBar, timeframe);
    if (open + timeframe * 1000 > forecastStart) {
      start = Math.min(start, open);
    }
  }
  return start;
}

function defaultFetch(
  url: string,
  init: { signal: AbortSignal }
): Promise<KlineHttpResponse> {
  return fetch(url, init);
}

function defaultWait(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = (): void => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

const CANCELLED: KlineFetchResult<never> = {
  ok: false,
  error: { kind: "cancelled" },
};

/** The parsed body, or `null` when it is not JSON. */
async function readBody(
  response: KlineHttpResponse
): Promise<{ body: JsonValue } | null> {
  try {
    const body = await response.json();
    return { body };
  } catch {
    return null;
  }
}

/** Fetches and checks one window, retrying on 429. */
export async function fetchKlineWindow(
  client: KlineClient,
  timeframe: number,
  window: KlineWindow
): Promise<KlineFetchResult<Candle[]>> {
  const fetchWindow = client.fetch ?? defaultFetch;
  const wait = client.wait ?? defaultWait;
  const { signal } = client;
  const url = klinesUrl(client.baseUrl, client.symbolKey, timeframe, window);

  for (let retries = 0; ; retries += 1) {
    if (signal.aborted) {
      return CANCELLED;
    }
    let response: KlineHttpResponse;
    try {
      response = await fetchWindow(url, { signal });
    } catch {
      return signal.aborted
        ? CANCELLED
        : {
            ok: false,
            error: {
              kind: "network",
              timeframe,
              message: `${timeframe}s candles could not be fetched (network or CORS failure)`,
            },
          };
    }

    const read = await readBody(response);
    if (signal.aborted) {
      return CANCELLED;
    }

    if (response.status === 429) {
      if (retries >= MAX_RATE_LIMIT_RETRIES) {
        return {
          ok: false,
          error: {
            kind: "http",
            timeframe,
            status: 429,
            message: `${timeframe}s candles are rate limited; gave up after ${MAX_RATE_LIMIT_RETRIES} retries`,
          },
        };
      }
      const seconds =
        retryAfterHeaderSeconds(response.headers.get("Retry-After")) ??
        (read === null ? null : retryAfterBodySeconds(read.body)) ??
        DEFAULT_RETRY_AFTER_SECONDS;
      client.onRateLimited?.(seconds * 1000);
      await wait(seconds * 1000, signal);
      continue;
    }

    if (!response.ok) {
      const detail = read === null ? null : errorBodyMessage(read.body);
      return {
        ok: false,
        error: {
          kind: "http",
          timeframe,
          status: response.status,
          message:
            detail === null
              ? `${timeframe}s candles request failed with HTTP ${response.status}`
              : `${timeframe}s candles request failed with HTTP ${response.status}: ${detail}`,
        },
      };
    }

    if (read === null) {
      return decodeFailure(
        timeframe,
        response.status,
        "klines response is not JSON"
      );
    }
    const rows = decodeKlineRows(read.body, timeframe);
    if (!rows.ok) {
      return decodeFailure(timeframe, response.status, rows.message);
    }
    const checked = windowCandles(rows.value.map(klineCandle), window);
    if (!checked.ok) {
      return decodeFailure(timeframe, response.status, checked.message);
    }
    return { ok: true, value: checked.candles };
  }
}

function decodeFailure(
  timeframe: number,
  status: number,
  message: string
): KlineFetchResult<never> {
  return {
    ok: false,
    error: {
      kind: "decode",
      timeframe,
      status,
      message: `${timeframe}s candles: ${message}`,
    },
  };
}

/**
 * Fetches one timeframe over `range`, window by window, oldest first.
 * `onWindow` runs after each finished window.
 */
export async function fetchKlines(
  range: KlineFetchRange,
  client: KlineClient,
  onWindow?: () => void
): Promise<KlineFetchResult<KlineSeries>> {
  const candles: Candle[] = [];
  for (const window of klineWindows(range.start, range.end, range.timeframe)) {
    const result = await fetchKlineWindow(client, range.timeframe, window);
    if (!result.ok) {
      return result;
    }
    candles.push(...result.value);
    if (onWindow !== undefined) {
      onWindow();
    }
  }
  return {
    ok: true,
    value: {
      timeframe: range.timeframe,
      start: range.start,
      end: range.end,
      candles,
      gaps: findKlineGaps(candles, range.timeframe, range.start, range.end),
    },
  };
}

/**
 * Fetches every range of `plan`, one after another. `onProgress` gets the
 * finished and total window counts after each window.
 */
export async function fetchPlannedKlines(
  plan: KlinePlan,
  client: KlineClient,
  onProgress?: (done: number, total: number) => void
): Promise<KlineFetchResult<KlineSet>> {
  const total = plan.ranges.reduce(
    (count, range) =>
      count + klineWindows(range.start, range.end, range.timeframe).length,
    0
  );
  let done = 0;
  const onWindow = (): void => {
    done += 1;
    if (onProgress !== undefined) {
      onProgress(done, total);
    }
  };

  const candles = new Map<number, Candle[]>();
  const gaps: KlineGap[] = [];
  for (const range of plan.ranges) {
    const series = await fetchKlines(range, client, onWindow);
    if (!series.ok) {
      return series;
    }
    candles.set(range.timeframe, series.value.candles);
    gaps.push(...series.value.gaps);
  }
  return { ok: true, value: { candles, gaps } };
}

/** The identity of a fetch: market-data URL, symbol key and plan. */
export function klineFetchKey(
  baseUrl: string,
  symbolKey: string,
  plan: KlinePlan
): string {
  return JSON.stringify([
    baseUrl,
    symbolKey,
    plan.baseTimeframe,
    plan.ranges.map((range) => [range.timeframe, range.start, range.end]),
  ]);
}

/**
 * The candles of the last completed fetch. The plan holds the start, the
 * history end and the requirements, so a run with the same symbol, start,
 * end and requirements reuses them (a forecast field, path or form
 * change); any other fetch replaces them. Runs never change the candles
 * they are given.
 */
export class KlineFetchCache {
  private last: { readonly key: string; readonly candles: KlineSet } | null =
    null;

  /** The candles fetched under `key`; null when the last fetch was another. */
  get(key: string): KlineSet | null {
    return this.last !== null && this.last.key === key
      ? this.last.candles
      : null;
  }

  /** Keeps `candles` as the last fetch. */
  set(key: string, candles: KlineSet): void {
    this.last = { key, candles };
  }
}
