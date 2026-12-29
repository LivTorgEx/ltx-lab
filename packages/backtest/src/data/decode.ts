/**
 * Narrows fetched `/api/klines` JSON into typed candles.
 *
 * Response contract (`api_market_data` `KlineResponse`): a JSON array in
 * ascending time order of
 * `{symbol_key, timeframe, time, open, close, low, high, qty_buy, qty_sell,
 * asset_buy, asset_sell}` with plain JSON numbers (`time` = bar open in ms).
 * A non-finite f64 arrives as `null` and is rejected here. Fields the run does
 * not use (`symbol_key`, which can be the linked market-data symbol, and the
 * `asset_*` sums) are not checked.
 *
 * Error bodies are `{"error": message}`; a 429 body also carries
 * `retry_after_seconds`.
 */
import { fail, ok } from "@ltx-lab/engine";
import type { JsonObject, JsonValue, ValueResult } from "@ltx-lab/engine";
import type { Candle } from "@ltx-lab/ta";

/** The candle fields a run uses, as the API sends them. */
export type KlineRow = {
  /** Bar open time in milliseconds. */
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  qty_buy: number;
  qty_sell: number;
};

type KlineNumberField = Exclude<keyof KlineRow, "time">;

const NUMBER_FIELDS: readonly KlineNumberField[] = [
  "open",
  "high",
  "low",
  "close",
  "qty_buy",
  "qty_sell",
];

/** The JSON object of `value`, or `null` when it is not an object. */
export function jsonObject(value: JsonValue | undefined): JsonObject | null {
  if (
    value === undefined ||
    value === null ||
    typeof value !== "object" ||
    Array.isArray(value)
  ) {
    return null;
  }
  return value;
}

function finiteField(
  row: JsonObject,
  field: string,
  index: number
): ValueResult<number> {
  const value = row[field];
  if (typeof value !== "number" || !Number.isFinite(value)) {
    return fail(
      `kline row ${index} field \`${field}\` must be a finite number`
    );
  }
  return ok(value);
}

/** Decodes one response element. `index` is its position, for messages. */
export function decodeKlineRow(
  value: JsonValue,
  index: number,
  timeframe: number
): ValueResult<KlineRow> {
  const row = jsonObject(value);
  if (row === null) {
    return fail(`kline row ${index} must be an object`);
  }

  const reported = row["timeframe"];
  if (reported !== undefined && reported !== timeframe) {
    return fail(
      `kline row ${index} has timeframe ${JSON.stringify(reported)}, expected ${timeframe}`
    );
  }

  const time = row["time"];
  if (typeof time !== "number" || !Number.isSafeInteger(time)) {
    return fail(
      `kline row ${index} field \`time\` must be an integer millisecond timestamp`
    );
  }

  const decoded: KlineRow = {
    time,
    open: 0,
    high: 0,
    low: 0,
    close: 0,
    qty_buy: 0,
    qty_sell: 0,
  };
  for (const field of NUMBER_FIELDS) {
    const number = finiteField(row, field, index);
    if (!number.ok) {
      return number;
    }
    decoded[field] = number.value;
  }
  return ok(decoded);
}

/**
 * Decodes a `/api/klines` response body. Order and range are checked by the
 * caller, which knows the requested window.
 */
export function decodeKlineRows(
  body: JsonValue,
  timeframe: number
): ValueResult<KlineRow[]> {
  if (!Array.isArray(body)) {
    return fail("klines response must be a JSON array");
  }
  const rows: KlineRow[] = [];
  for (let index = 0; index < body.length; index += 1) {
    const item = body[index];
    if (item === undefined) {
      return fail(`kline row ${index} is missing`);
    }
    const row = decodeKlineRow(item, index, timeframe);
    if (!row.ok) {
      return row;
    }
    rows.push(row.value);
  }
  return ok(rows);
}

/**
 * The engine candle of a row. `volume` is the traded base quantity,
 * `qty_buy + qty_sell`, which is what the live TA context reads.
 */
export function klineCandle(row: KlineRow): Candle {
  return {
    timestamp: row.time,
    open: row.open,
    high: row.high,
    low: row.low,
    close: row.close,
    volume: row.qty_buy + row.qty_sell,
    qty_buy: row.qty_buy,
    qty_sell: row.qty_sell,
  };
}

/** The `error` text of an error body, when it has one. */
export function errorBodyMessage(body: JsonValue): string | null {
  const object = jsonObject(body);
  const message = object === null ? undefined : object["error"];
  return typeof message === "string" && message.length > 0 ? message : null;
}

/** `retry_after_seconds` of a 429 body, when it is a non-negative number. */
export function retryAfterBodySeconds(body: JsonValue): number | null {
  const object = jsonObject(body);
  const seconds = object === null ? undefined : object["retry_after_seconds"];
  return typeof seconds === "number" && Number.isFinite(seconds) && seconds >= 0
    ? seconds
    : null;
}

const DELTA_SECONDS = /^\s*(\d+)\s*$/;

/**
 * Seconds of a `Retry-After` header in delta-seconds form (the form the
 * market-data API sends). An HTTP-date or anything else gives `null`.
 */
export function retryAfterHeaderSeconds(header: string | null): number | null {
  if (header === null) {
    return null;
  }
  const match = DELTA_SECONDS.exec(header);
  const digits = match === null ? undefined : match[1];
  if (digits === undefined) {
    return null;
  }
  const seconds = Number(digits);
  return Number.isSafeInteger(seconds) ? seconds : null;
}
