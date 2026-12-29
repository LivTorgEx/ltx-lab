import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { lineBreakDrafts } from "./lineBreak";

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

const CLOSES = [10, 11, 12, 13, 12.5, 11.5, 9.5, 9, 11, 13.5];

test("three-line break: a reversal must break the last three lines", () => {
  const drafts = lineBreakDrafts(closes(CLOSES), { lines: 3 });

  assert.deepEqual(
    drafts.map(({ source, open, close }) => [source, open, close]),
    [
      [1, 10, 11],
      [2, 11, 12],
      [3, 12, 13],
      // 12.5 and 11.5 stay inside the last three lines (10 to 13); 9.5 breaks their low,
      // and the down line opens at the bottom of the line before.
      [6, 12, 9.5],
      [7, 9.5, 9],
      // 11 stays inside; 13.5 breaks the high of the last three lines.
      [9, 9.5, 13.5],
    ]
  );
  // Each line holds the volume of the closes since the line before.
  assert.deepEqual(
    drafts.map((draft) => draft.volume),
    [2, 1, 1, 3, 1, 2]
  );
  assert.ok(
    drafts.every((draft) => draft.high === Math.max(draft.open, draft.close))
  );
  assert.ok(
    drafts.every((draft) => draft.low === Math.min(draft.open, draft.close))
  );
});

test("with one line a reversal only breaks the line before", () => {
  const drafts = lineBreakDrafts(closes(CLOSES), { lines: 1 });

  assert.deepEqual(
    drafts.slice(0, 4).map(({ source, open, close }) => [source, open, close]),
    [
      [1, 10, 11],
      [2, 11, 12],
      [3, 12, 13],
      // 11.5 breaks the low of the line before (12); with three lines it did not.
      [5, 12, 11.5],
    ]
  );
});

test("no line until a close differs from the first", () => {
  assert.deepEqual(lineBreakDrafts(closes([5, 5, 5]), { lines: 3 }), []);
  assert.deepEqual(lineBreakDrafts([], { lines: 3 }), []);
});
