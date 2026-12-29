import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import type { DerivedDraft } from "./derivedSeries";
import { renkoDrafts } from "./renko";

const MINUTE = 60_000;

function closes(values: readonly number[]): KLineData[] {
  return values.map((close, index) => ({
    timestamp: index * MINUTE,
    open: close,
    high: close,
    low: close,
    close,
    volume: 1,
  }));
}

function bricks(drafts: readonly DerivedDraft[]) {
  return drafts.map(({ source, open, close, high, low }) => ({
    source,
    open,
    close,
    high,
    low,
  }));
}

test("Close source: one brick per box; a reversal needs two boxes", () => {
  const drafts = renkoDrafts(closes([10.2, 11.1, 12.5, 11.0, 10.0, 8.9]), {
    source: "close",
    boxSize: 1,
    wicks: true,
  });

  assert.deepEqual(bricks(drafts), [
    { source: 1, open: 10, close: 11, high: 11, low: 10 },
    { source: 2, open: 11, close: 12, high: 12, low: 11 },
    // 11.0 is one box under the top: no brick. 10.0 is two boxes under it: a down brick,
    // with the 12.5 the price passed as its high wick.
    { source: 4, open: 11, close: 10, high: 12.5, low: 10 },
    { source: 5, open: 10, close: 9, high: 10, low: 9 },
  ]);
  // The volume since the brick before: bars 0 and 1, bar 2, bars 3 and 4, bar 5.
  assert.deepEqual(
    drafts.map((draft) => draft.volume),
    [2, 1, 2, 1]
  );
});

test("wick sides: an up brick carries a low wick, a down brick a high wick", () => {
  const up = renkoDrafts(closes([10.5, 9.6, 11.2]), {
    source: "close",
    boxSize: 1,
    wicks: true,
  });
  assert.deepEqual(bricks(up), [
    { source: 2, open: 10, close: 11, high: 11, low: 9.6 },
  ]);

  const down = renkoDrafts(closes([10.5, 10.9, 8.9]), {
    source: "close",
    boxSize: 1,
    wicks: true,
  });
  assert.deepEqual(bricks(down), [
    { source: 2, open: 10, close: 9, high: 10.9, low: 9 },
  ]);

  const plain = renkoDrafts(closes([10.5, 9.6, 11.2]), {
    source: "close",
    boxSize: 1,
    wicks: false,
  });
  assert.deepEqual(bricks(plain), [
    { source: 2, open: 10, close: 11, high: 11, low: 10 },
  ]);
});

test("OHLC source: the bar's path forms the bricks and shows the low it passed", () => {
  const bars: KLineData[] = [
    { timestamp: 0, open: 10.2, high: 10.4, low: 10.1, close: 10.2, volume: 1 },
    {
      timestamp: MINUTE,
      open: 10.2,
      high: 12.4,
      low: 9.7,
      close: 12.1,
      volume: 1,
    },
  ];

  const ohlc = renkoDrafts(bars, { source: "ohlc", boxSize: 1, wicks: true });
  assert.deepEqual(bricks(ohlc), [
    { source: 1, open: 10, close: 11, high: 11, low: 9.7 },
    { source: 1, open: 11, close: 12, high: 12, low: 11 },
  ]);
  // Two bricks of one bar share its volume (and the bar before's).
  assert.deepEqual(
    ohlc.map((draft) => draft.volume),
    [1, 1]
  );

  const close = renkoDrafts(bars, { source: "close", boxSize: 1, wicks: true });
  assert.deepEqual(bricks(close), [
    { source: 1, open: 10, close: 11, high: 11, low: 10 },
    { source: 1, open: 11, close: 12, high: 12, low: 11 },
  ]);
});

test("OHLC source: a down bar passes its high first", () => {
  const bars: KLineData[] = [
    { timestamp: 0, open: 10.5, high: 10.5, low: 10.5, close: 10.5 },
    // Down bar: open 10.5 → high 11.6 → low 8.7 → close 9.2.
    { timestamp: MINUTE, open: 10.5, high: 11.6, low: 8.7, close: 9.2 },
  ];

  assert.deepEqual(
    bricks(renkoDrafts(bars, { source: "ohlc", boxSize: 1, wicks: true })),
    [
      { source: 1, open: 10, close: 11, high: 11, low: 10 },
      // Down from 11.6: two boxes under the up brick's top.
      { source: 1, open: 10, close: 9, high: 11.6, low: 9 },
    ]
  );
});

test("no bricks without bars or a box size", () => {
  assert.deepEqual(
    renkoDrafts([], { source: "close", boxSize: 1, wicks: true }),
    []
  );
  assert.deepEqual(
    renkoDrafts(closes([1, 5]), { source: "close", boxSize: 0, wicks: true }),
    []
  );
});
