import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { DerivedDraft } from "./derivedSeries";
import { pointAndFigureBoxes, pointAndFigureDrafts } from "./pointAndFigure";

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

/** A column as its kind, top and bottom box prices and figure count. */
function column(draft: DerivedDraft) {
  const up = draft.close > draft.open;
  return {
    source: draft.source,
    kind: up ? "X" : "O",
    top: draft.high - 0.5,
    bottom: draft.low + 0.5,
    boxes: pointAndFigureBoxes(draft),
    stepBack: draft.pnfStepBack === true,
  };
}

test("3-box reversal: a new column needs three boxes against the column", () => {
  const drafts = pointAndFigureDrafts(
    closes([10.5, 13.2, 14.6, 12.1, 11.9, 10.4, 13.3, 14.1, 15.2]),
    { source: "close", boxSize: 1, reversal: 3, oneStepBack: false }
  );

  assert.deepEqual(drafts.map(column), [
    // X from the first close's box (10) up to 14; 12.1 and 11.9 are one and two boxes under.
    { source: 1, kind: "X", top: 14, bottom: 10, boxes: 5, stepBack: false },
    // 10.4 reaches the box of 11, three under 14: an O column from 13 down to 11.
    { source: 5, kind: "O", top: 13, bottom: 11, boxes: 3, stepBack: false },
    // 13.3 is two boxes over 11; 14.1 three: an X column from 12, extended to 15.
    { source: 7, kind: "X", top: 15, bottom: 12, boxes: 4, stepBack: false },
  ]);
  assert.ok(drafts.every((draft) => draft.pnfBoxSize === 1));
  assert.deepEqual(
    drafts.map((draft) => draft.volume),
    [5, 2, 2]
  );
});

test("High/Low source: an X column looks at the high first, then at the low", () => {
  const bars: KLineData[] = [
    { timestamp: 0, open: 10.5, high: 10.5, low: 10.5, close: 10.5 },
    { timestamp: 60_000, open: 10.5, high: 14.2, low: 10.4, close: 14 },
    // Extends to 15 although its low (10.2) would reverse three boxes.
    { timestamp: 120_000, open: 14, high: 15.3, low: 10.2, close: 11 },
    // No new high: the low of 11.8 is three boxes under 15.
    { timestamp: 180_000, open: 11, high: 12, low: 11.8, close: 11.9 },
  ];

  assert.deepEqual(
    pointAndFigureDrafts(bars, {
      source: "high_low",
      boxSize: 1,
      reversal: 3,
      oneStepBack: false,
    }).map(column),
    [
      { source: 1, kind: "X", top: 15, bottom: 10, boxes: 6, stepBack: false },
      { source: 3, kind: "O", top: 14, bottom: 12, boxes: 3, stepBack: false },
    ]
  );
});

test("one-step-back: a single figure column takes the opposite figure (reversal 1)", () => {
  const values = [10.5, 11.2, 10.9, 9.8, 11.3, 12.3];
  const options = { source: "close" as const, boxSize: 1, reversal: 1 };

  assert.deepEqual(
    pointAndFigureDrafts(closes(values), { ...options, oneStepBack: true }).map(
      column
    ),
    [
      { source: 1, kind: "X", top: 11, bottom: 10, boxes: 2, stepBack: false },
      // The single O at 10 gets the X figures 11 and 12: one column of three figures.
      { source: 3, kind: "X", top: 12, bottom: 10, boxes: 3, stepBack: true },
    ]
  );
  assert.deepEqual(
    pointAndFigureDrafts(closes(values), {
      ...options,
      oneStepBack: false,
    }).map(column),
    [
      { source: 1, kind: "X", top: 11, bottom: 10, boxes: 2, stepBack: false },
      { source: 3, kind: "O", top: 10, bottom: 10, boxes: 1, stepBack: false },
      { source: 4, kind: "X", top: 12, bottom: 11, boxes: 2, stepBack: false },
    ]
  );
  // It applies to a reversal of one box only.
  assert.ok(
    pointAndFigureDrafts(closes(values), {
      ...options,
      reversal: 3,
      oneStepBack: true,
    }).every((draft) => draft.pnfStepBack !== true)
  );
});
