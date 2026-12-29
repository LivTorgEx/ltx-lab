import assert from "node:assert/strict";
import { test } from "node:test";

import {
  decodeKlineRows,
  errorBodyMessage,
  klineCandle,
  retryAfterBodySeconds,
  retryAfterHeaderSeconds,
} from "./decode";
import type { JsonObject, JsonValue, ValueResult } from "@ltx-lab/engine";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 8, 30);

function apiRow(time: number, overrides: JsonObject = {}): JsonObject {
  return {
    symbol_key: "exchange#base-quote#swap",
    timeframe: 60,
    time,
    open: 100,
    close: 101.5,
    low: 99.25,
    high: 102,
    qty_buy: 1.5,
    qty_sell: 2.25,
    asset_buy: 150,
    asset_sell: 225,
    ...overrides,
  };
}

function valueOf<T>(result: ValueResult<T>): T {
  if (!result.ok) {
    throw new Error(`unexpected failure: ${result.message}`);
  }
  return result.value;
}

function messageOf<T>(result: ValueResult<T>): string {
  if (result.ok) {
    throw new Error("unexpected success");
  }
  return result.message;
}

test("decodes the klines contract into candles whose volume is buy plus sell quantity", () => {
  const rows = valueOf(
    decodeKlineRows([apiRow(T0), apiRow(T0 + MINUTE, { close: 99 })], 60)
  );
  assert.deepEqual(rows.map(klineCandle), [
    {
      timestamp: T0,
      open: 100,
      high: 102,
      low: 99.25,
      close: 101.5,
      volume: 3.75,
      qty_buy: 1.5,
      qty_sell: 2.25,
    },
    {
      timestamp: T0 + MINUTE,
      open: 100,
      high: 102,
      low: 99.25,
      close: 99,
      volume: 3.75,
      qty_buy: 1.5,
      qty_sell: 2.25,
    },
  ]);
});

test("accepts rows of a linked market-data symbol and ignores unused fields", () => {
  const rows = valueOf(
    decodeKlineRows(
      [
        apiRow(T0, {
          symbol_key: "other#base-quote#spot",
          asset_buy: null,
          extra: "x",
        }),
      ],
      60
    )
  );
  assert.equal(rows.length, 1);
  assert.equal(rows[0]?.time, T0);
});

test("accepts rows without a timeframe field", () => {
  const row = apiRow(T0);
  const { timeframe: _timeframe, ...withoutTimeframe } = row;
  assert.equal(valueOf(decodeKlineRows([withoutTimeframe], 60)).length, 1);
});

test("an empty array is a valid empty response", () => {
  assert.deepEqual(valueOf(decodeKlineRows([], 300)), []);
});

test("rejects a body that is not an array", () => {
  assert.equal(
    messageOf(decodeKlineRows({ error: "Symbol was not found" }, 60)),
    "klines response must be a JSON array"
  );
  assert.equal(
    messageOf(decodeKlineRows(null, 60)),
    "klines response must be a JSON array"
  );
});

test("rejects a row that is not an object", () => {
  assert.equal(
    messageOf(decodeKlineRows([apiRow(T0), [T0, 1, 2, 3, 4]], 60)),
    "kline row 1 must be an object"
  );
});

test("rejects missing, null (non-finite f64) and text numbers", () => {
  const { open: _open, ...withoutOpen } = apiRow(T0);
  assert.equal(
    messageOf(decodeKlineRows([withoutOpen], 60)),
    "kline row 0 field `open` must be a finite number"
  );
  assert.equal(
    messageOf(decodeKlineRows([apiRow(T0, { high: null })], 60)),
    "kline row 0 field `high` must be a finite number"
  );
  assert.equal(
    messageOf(decodeKlineRows([apiRow(T0), apiRow(T0, { qty_sell: "2" })], 60)),
    "kline row 1 field `qty_sell` must be a finite number"
  );
});

test("rejects a time that is not a whole millisecond timestamp", () => {
  const expected =
    "kline row 0 field `time` must be an integer millisecond timestamp";
  assert.equal(messageOf(decodeKlineRows([apiRow(T0 + 0.5)], 60)), expected);
  assert.equal(
    messageOf(decodeKlineRows([apiRow(T0, { time: String(T0) })], 60)),
    expected
  );
});

test("rejects rows of another timeframe", () => {
  assert.equal(
    messageOf(decodeKlineRows([apiRow(T0, { timeframe: 300 })], 60)),
    "kline row 0 has timeframe 300, expected 60"
  );
  assert.equal(
    messageOf(decodeKlineRows([apiRow(T0, { timeframe: "60" })], 60)),
    'kline row 0 has timeframe "60", expected 60'
  );
});

test("reads the error text of error bodies", () => {
  const body: JsonValue = { error: "Symbol was not found" };
  assert.equal(errorBodyMessage(body), "Symbol was not found");
  assert.equal(errorBodyMessage({ error: "" }), null);
  assert.equal(errorBodyMessage({ message: "other" }), null);
  assert.equal(errorBodyMessage([]), null);
  assert.equal(errorBodyMessage("plain text"), null);
});

test("reads retry_after_seconds of a 429 body", () => {
  assert.equal(
    retryAfterBodySeconds({
      code: "rate_limited",
      error: "Provider rate limit exceeded; retry in 30 seconds",
      retry_after_seconds: 30,
    }),
    30
  );
  assert.equal(retryAfterBodySeconds({ retry_after_seconds: -1 }), null);
  assert.equal(retryAfterBodySeconds({ retry_after_seconds: "30" }), null);
  assert.equal(retryAfterBodySeconds(null), null);
});

test("reads Retry-After in delta-seconds form only", () => {
  assert.equal(retryAfterHeaderSeconds("30"), 30);
  assert.equal(retryAfterHeaderSeconds(" 5 "), 5);
  assert.equal(retryAfterHeaderSeconds("0"), 0);
  assert.equal(retryAfterHeaderSeconds("Wed, 21 Oct 2026 07:28:00 GMT"), null);
  assert.equal(retryAfterHeaderSeconds("-1"), null);
  assert.equal(retryAfterHeaderSeconds("1.5"), null);
  assert.equal(retryAfterHeaderSeconds(""), null);
  assert.equal(retryAfterHeaderSeconds(null), null);
});
