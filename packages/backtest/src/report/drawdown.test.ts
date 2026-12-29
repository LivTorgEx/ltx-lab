// Close-to-close run-up and drawdown of a browser result.
import assert from "node:assert/strict";
import { test } from "node:test";

import { closeToCloseExtremes } from "./drawdown";

function equity(
  pnl: readonly number[],
  final: { profit: number; fee: number },
  margin = 1000
) {
  const column = new Float64Array(pnl);
  return {
    equity: {
      pnl: column,
      profit: column,
      fee: column,
      volume: column,
      long_pnl: column,
      short_pnl: column,
      min_pnl: column,
      max_pnl: column,
    },
    summary: {
      margin,
      margin_leverage: 1,
      profit: final.profit,
      fee: final.fee,
      volume: 0,
    },
  };
}

test("run-up and drawdown span the start, every bar close and the final net", () => {
  // Points: 0 at the start, 5, −3, 4 at the bar closes, 2 after the end closes.
  const { maxRunUp, maxDrawdown } = closeToCloseExtremes(
    equity([5, -3, 4], { profit: 3, fee: 1 })
  );
  assert.equal(maxRunUp.amount, 7);
  assert.equal(maxRunUp.capitalFraction, 0.007);
  assert.equal(maxDrawdown.amount, 8);
  assert.equal(maxDrawdown.capitalFraction, 0.008);
});

test("a drawdown that only the end-close fee completes is found", () => {
  // The last bar closes at 10; the end close pays 0.5 fee, so the run ends at 9.5.
  const { maxRunUp, maxDrawdown } = closeToCloseExtremes(
    equity([0, 10], { profit: 10, fee: 0.5 })
  );
  assert.equal(maxRunUp.amount, 10);
  assert.equal(maxDrawdown.amount, 0.5);
});

test("a run that only rises has no drawdown, and without capital no fraction", () => {
  const { maxRunUp, maxDrawdown } = closeToCloseExtremes(
    equity([1, 2, 3], { profit: 3, fee: 0 }, 0)
  );
  assert.equal(maxRunUp.amount, 3);
  assert.equal(maxRunUp.capitalFraction, null);
  assert.equal(maxDrawdown.amount, 0);
});
