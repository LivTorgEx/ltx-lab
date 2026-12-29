import assert from "node:assert/strict";
import { test } from "node:test";

import {
  PNL_BUCKET_MS,
  PnlTracker,
  hourlyExtrema,
  pnlBucket,
  runSummary,
} from "./pnl";
import type { AccountTotals } from "./pnl";

const HOUR = PNL_BUCKET_MS;

function totals(
  pnl: number,
  overrides: Partial<AccountTotals> = {}
): AccountTotals {
  return {
    pnl,
    profit: 0,
    fee: 0,
    volume: 0,
    longPnl: pnl,
    shortPnl: 0,
    ...overrides,
  };
}

test("samples share one row per UTC hour (server vectors)", () => {
  assert.equal(pnlBucket(15_000), 0);
  assert.equal(pnlBucket(HOUR - 60_000), 0);
  assert.equal(pnlBucket(HOUR + 60_000), HOUR);
  // A bar that closes exactly on the hour starts the next row.
  assert.equal(pnlBucket(HOUR), HOUR);
  assert.equal(pnlBucket(-1), -HOUR);
});

test("hour extremes reset each hour and track only that hour (server vectors)", () => {
  const first = { time: HOUR, min_pnl: 3, max_pnl: 9 };
  assert.deepEqual(hourlyExtrema(first, HOUR, 2), { min: 2, max: 9 });
  assert.deepEqual(hourlyExtrema(first, 2 * HOUR, 4), { min: 4, max: 4 });
  assert.deepEqual(hourlyExtrema(undefined, HOUR, -1), { min: -1, max: -1 });
});

test("a row keeps the last sample of its hour with that hour's extremes", () => {
  const tracker = new PnlTracker();
  tracker.sample(60_000, totals(5, { fee: 0.1, volume: 100 }));
  tracker.sample(120_000, totals(-2, { fee: 0.2, volume: 200 }));
  tracker.sample(
    HOUR - 60_000,
    totals(1, { fee: 0.3, volume: 300, shortPnl: -4 })
  );
  tracker.sample(HOUR, totals(7));
  tracker.sample(HOUR + 60_000, totals(6));
  assert.deepEqual(tracker.rows(), [
    {
      time: 0,
      pnl: 1,
      min_pnl: -2,
      max_pnl: 5,
      fee: 0.3,
      funding_fee: 0,
      volume: 300,
      long_pnl: 1,
      short_pnl: -4,
    },
    {
      time: HOUR,
      pnl: 6,
      min_pnl: 6,
      max_pnl: 7,
      fee: 0,
      funding_fee: 0,
      volume: 0,
      long_pnl: 6,
      short_pnl: 0,
    },
  ]);
});

test("rows are copies", () => {
  const tracker = new PnlTracker();
  tracker.sample(0, totals(1));
  const [row] = tracker.rows();
  assert.ok(row !== undefined);
  row.pnl = 100;
  assert.equal(tracker.rows()[0]?.pnl, 1);
});

test("the summary carries gross profit; net is profit minus fee", () => {
  assert.deepEqual(runSummary(50, 10, { profit: 12, fee: 2, volume: 900 }), {
    margin: 50,
    margin_leverage: 10,
    profit: 12,
    fee: 2,
    volume: 900,
  });
});
