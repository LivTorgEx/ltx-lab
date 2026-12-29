import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { endsYang, kagiDrafts } from "./kagi";

function closes(values: readonly number[]): KLineData[] {
  return values.map((close, index) => ({
    timestamp: index * 60_000,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  }));
}

test("Kagi lines extend, reverse after the reversal amount and switch yang and yin", () => {
  const drafts = kagiDrafts(
    closes([10, 11.5, 12, 11.2, 10.8, 9.9, 10.5, 12.5, 11, 9.5, 10.8, 13]),
    { reversal: 1 }
  );

  assert.deepEqual(
    drafts.map((line) => ({
      source: line.source,
      open: line.open,
      close: line.close,
      yangStart: line.kagiYangStart,
      switchAt: line.kagiSwitchPrice,
    })),
    [
      // Rising first line: thick. 11.2 is less than the reversal under 12: it stays.
      { source: 1, open: 10, close: 12, yangStart: true, switchAt: undefined },
      { source: 4, open: 12, close: 9.9, yangStart: true, switchAt: undefined },
      // Rising past the shoulder at 12 while thick: no switch.
      {
        source: 7,
        open: 9.9,
        close: 12.5,
        yangStart: true,
        switchAt: undefined,
      },
      // Falling past the waist at 9.9: turns thin there.
      { source: 8, open: 12.5, close: 9.5, yangStart: true, switchAt: 9.9 },
      // Thin, then rising past the shoulder at 12.5: turns thick there.
      { source: 10, open: 9.5, close: 13, yangStart: false, switchAt: 12.5 },
    ]
  );
  assert.deepEqual(drafts.map(endsYang), [true, true, true, false, true]);
  // Each line holds the volume of the bars it spans.
  assert.deepEqual(
    drafts.map((line) => line.volume),
    [4, 3, 1, 2, 2]
  );
});

test("the first line waits for a move of the reversal amount and is thin when it falls", () => {
  const drafts = kagiDrafts(closes([20, 19.5, 18.9, 18]), { reversal: 1 });
  assert.deepEqual(
    drafts.map((line) => [
      line.source,
      line.open,
      line.close,
      line.kagiYangStart,
    ]),
    [[2, 20, 18, false]]
  );
  assert.deepEqual(kagiDrafts(closes([1, 2]), { reversal: 0 }), []);
});
