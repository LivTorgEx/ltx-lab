// The account at each bar close with a running bot's position restored.
import assert from "node:assert/strict";
import { test } from "node:test";

import { SimAccount } from "./fills";

function near(actual: number, expected: number): void {
  assert.ok(
    Math.abs(actual - expected) <= 1e-9 * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

test("a restored bot position's series counts its PnL from the bot's entry price", () => {
  const account = new SimAccount({
    fees: { market: 0.001, limit: 0.0005 },
    leverage: 1,
  });
  const restored = account.positions.restore(
    { side: "short", qty: 3, entryPrice: 102, openedAt: 0 },
    60_000
  );
  assert.ok(restored.ok);
  account.completeBar(120_000, 100);
  account.completeBar(180_000, 104);

  const equity = account.result().equity;
  // Unrealized only: (102 − close) × 3, no fee and nothing realized.
  assert.deepEqual(Array.from(equity.pnl), [6, -6]);
  assert.deepEqual(Array.from(equity.short_pnl), [6, -6]);
  assert.deepEqual(Array.from(equity.long_pnl), [0, 0]);
  assert.deepEqual(Array.from(equity.profit), [0, 0]);
  assert.deepEqual(Array.from(equity.fee), [0, 0]);

  const short = account.result().openPositions.short;
  assert.deepEqual(Array.from(short.total_profit), [0, 0]);
  assert.deepEqual(Array.from(short.fee), [0, 0]);
  // Extremes follow the net PnL at the bar closes; notionals start at the
  // first close.
  assert.deepEqual(Array.from(short.max_profit), [6, 6]);
  assert.deepEqual(Array.from(short.max_loss), [0, -6]);
  assert.deepEqual(Array.from(short.open_notional), [300, 300]);
  assert.deepEqual(Array.from(short.max_notional), [300, 312]);
  assert.ok(
    Array.from(account.result().openPositions.long.fee).every(Number.isNaN)
  );

  // The end close realizes against the bot's entry price.
  const [exit] = account.finish(180_000, 104);
  assert.ok(exit !== undefined);
  near(exit.realizedPnl ?? Number.NaN, -6);
  near(account.positions.runTotals().fee, 3 * 104 * 0.001);
});
