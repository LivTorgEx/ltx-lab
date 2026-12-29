import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import type { ChartBoxSize, ChartTypeStyles } from "../types/client/chart";
import {
  buildDerivedSeries,
  derivedApplyPlan,
  derivedElements,
  derivedPrependPlan,
  derivedSeriesKey,
  derivedSeriesSpec,
  derivedSize,
  type DerivedSeriesSpec,
} from "./derivedSeries";

const MINUTE = 60_000;
const START = Date.UTC(2026, 11, 22, 10);

function closes(values: readonly number[], volume?: number): KLineData[] {
  return values.map((close, index) => ({
    timestamp: START + index * MINUTE,
    open: close,
    high: close,
    low: close,
    close,
    ...(volume === undefined ? {} : { volume }),
  }));
}

const RENKO: DerivedSeriesSpec = {
  kind: "renko",
  source: "close",
  boxSize: { kind: "traditional", size: 1 },
  wicks: false,
  tickSize: null,
};

function renko(bars: readonly KLineData[], closedCount = bars.length) {
  return buildDerivedSeries(RENKO, 1, bars, closedCount);
}

function withStyles(change: Partial<ChartTypeStyles>): ChartTypeStyles {
  return { ...DEFAULT_CHART_TYPE_STYLES, ...change };
}

test("price-based types build a derived list; time-based types none", () => {
  const styles = DEFAULT_CHART_TYPE_STYLES;
  assert.deepEqual(derivedSeriesSpec("renko", styles, 0.5), {
    kind: "renko",
    source: "close",
    boxSize: { kind: "atr", length: 14 },
    wicks: true,
    tickSize: 0.5,
  });
  assert.deepEqual(derivedSeriesSpec("line_break", styles, null), {
    kind: "line_break",
    lines: 3,
  });
  assert.equal(derivedSeriesSpec("kagi", styles, null)?.kind, "kagi");
  assert.equal(
    derivedSeriesSpec("point_and_figure", styles, null)?.kind,
    "point_and_figure"
  );
  assert.equal(derivedSeriesSpec("candles", styles, 0.1), null);
  assert.equal(derivedSeriesSpec("heikin_ashi", styles, 0.1), null);
});

test("the build key changes with what the list is built from, not with colours", () => {
  const base = derivedSeriesSpec("renko", DEFAULT_CHART_TYPE_STYLES, 0.5);
  const recoloured = derivedSeriesSpec(
    "renko",
    withStyles({
      renko: {
        ...DEFAULT_CHART_TYPE_STYLES.renko,
        up: { kind: "palette", hex: "#123456", opacity: 1 },
      },
    }),
    0.5
  );
  const resized = derivedSeriesSpec(
    "renko",
    withStyles({
      renko: {
        ...DEFAULT_CHART_TYPE_STYLES.renko,
        boxSize: { kind: "traditional", size: 2 },
      },
    }),
    0.5
  );
  assert.equal(derivedSeriesKey(base), derivedSeriesKey(recoloured));
  assert.notEqual(derivedSeriesKey(base), derivedSeriesKey(resized));
  assert.equal(derivedSeriesKey(null), "");
});

test("Renko box size from ATR, Traditional and Percentage", () => {
  // Closes 100 then 110: the true ranges are 0 and 10.
  const bars = closes([100, 110, 110, 110]);
  const spec = (boxSize: ChartBoxSize): DerivedSeriesSpec => ({
    kind: "renko",
    source: "close",
    boxSize,
    wicks: false,
    tickSize: null,
  });
  // ATR(2) seeded with the first true range (0): 0, 5, 2.5, 1.25 over the closed bars.
  assert.equal(derivedSize(spec({ kind: "atr", length: 2 }), bars, 4), 1.25);
  assert.equal(derivedSize(spec({ kind: "atr", length: 2 }), bars, 3), 2.5);
  assert.equal(derivedSize(spec({ kind: "traditional", size: 4 }), bars, 4), 4);
  assert.equal(
    derivedSize(spec({ kind: "percentage", percent: 10 }), bars, 4),
    11
  );
  assert.equal(derivedSize({ kind: "line_break", lines: 3 }, bars, 4), 0);
});

test("element times are the source time plus k ms, unique and increasing", () => {
  // One bar jumps three boxes: three bricks at the same source time.
  const bars = closes([10.5, 13.4, 13.6, 14.2]);
  const elements = renko(bars);

  assert.deepEqual(
    elements.map((element) => element.timestamp),
    [START + MINUTE, START + MINUTE + 1, START + MINUTE + 2, START + 3 * MINUTE]
  );
  for (let index = 1; index < elements.length; index += 1) {
    assert.ok(
      (elements[index]?.timestamp ?? 0) > (elements[index - 1]?.timestamp ?? 0)
    );
  }
  // Raw fields keep the source prices; the last element the newest source bar's.
  assert.equal(elements[0]?.rawClose, 13.4);
  assert.equal(elements[3]?.rawClose, 14.2);
});

test("times stay increasing when a bar forms more elements than the ms to the next bar", () => {
  const bars: KLineData[] = [
    { timestamp: 0, open: 1, high: 1, low: 1, close: 1 },
    { timestamp: 1, open: 1, high: 1, low: 1, close: 1 },
  ];
  const elements = derivedElements(bars, 2, [
    {
      source: 0,
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 0,
      buy: 0,
      sell: 0,
    },
    {
      source: 0,
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 0,
      buy: 0,
      sell: 0,
    },
    {
      source: 1,
      open: 1,
      high: 1,
      low: 1,
      close: 1,
      volume: 0,
      buy: 0,
      sell: 0,
    },
  ]);
  assert.deepEqual(
    elements.map((element) => element.timestamp),
    [0, 1, 2]
  );
});

test("projection elements come from the forming bar", () => {
  const bars = closes([10.5, 11.2, 12.4, 14.3]);
  // The last bar is forming: its two bricks are projection elements.
  const elements = renko(bars, 3);

  assert.deepEqual(
    elements.map((element) => [
      element.close,
      element.derivedProjection === true,
    ]),
    [
      [11, false],
      [12, false],
      [13, true],
      [14, true],
    ]
  );
  // Once the bar closes they are committed.
  assert.ok(renko(bars).every((element) => element.derivedProjection !== true));
});

test("apply plan: new elements are appended", () => {
  const applied = renko(closes([10.5, 11.2, 12.4]));
  // A newer bar closes at 13.3: one more brick.
  const next = renko(closes([10.5, 11.2, 12.4, 13.3]));

  const plan = derivedApplyPlan(applied, next);
  assert.equal(plan.kind, "append");
  assert.deepEqual(
    plan.kind === "append" ? plan.elements.map((element) => element.close) : [],
    [13]
  );
  assert.deepEqual(derivedApplyPlan([], applied), {
    kind: "append",
    elements: applied,
  });
});

test("apply plan: a changed last element replaces it", () => {
  // Kagi with a reversal of 3: the last line grows with the forming bar.
  const spec: DerivedSeriesSpec = {
    kind: "kagi",
    reversal: { kind: "traditional", size: 3 },
    tickSize: null,
  };
  const kagi = (values: readonly number[]) =>
    buildDerivedSeries(spec, 3, closes(values), 0);
  const applied = kagi([100, 105]);
  const grown = kagi([100, 107]);

  const plan = derivedApplyPlan(applied, grown);
  assert.equal(plan.kind, "replace_last");
  assert.deepEqual(
    plan.kind === "replace_last"
      ? plan.elements.map((element) => [element.timestamp, element.close])
      : [],
    [[START + MINUTE, 107]]
  );

  // The next bar reverses the line and a new one starts: replace, then append.
  const reversed = kagi([100, 107, 103]);
  const both = derivedApplyPlan(applied, reversed);
  assert.equal(both.kind, "replace_last");
  assert.deepEqual(
    both.kind === "replace_last"
      ? both.elements.map((element) => [element.timestamp, element.close])
      : [],
    [
      [START + MINUTE, 107],
      [START + 2 * MINUTE, 103],
    ]
  );

  // Only the live price of the newest bar moved: the last element gets its raw prices.
  const same = renko(closes([10.5, 11.2, 11.4]));
  const moved = renko(closes([10.5, 11.2, 11.6]));
  assert.deepEqual(derivedApplyPlan(same, moved), {
    kind: "replace_last",
    elements: [moved[moved.length - 1]],
  });
  assert.deepEqual(derivedApplyPlan(same, same), { kind: "unchanged" });
});

test("apply plan: a shrunk projection or an earlier change re-initialises", () => {
  const bars = closes([10.5, 11.2, 12.4, 14.3]);
  const forming = renko(bars, 3);
  // The forming bar falls back: its projection bricks are gone.
  const fellBack = renko(closes([10.5, 11.2, 12.4, 12.6]), 3);
  assert.deepEqual(derivedApplyPlan(forming, fellBack), { kind: "reinit" });

  // The forming bar closes: its earlier projection brick turns committed.
  assert.deepEqual(derivedApplyPlan(forming, renko(bars)), { kind: "reinit" });
});

test("an older page rebuilds the list from the new first bar", () => {
  const spec: DerivedSeriesSpec = { kind: "line_break", lines: 3 };
  const newer = closes([20, 21, 22]).map((bar, index) => ({
    ...bar,
    timestamp: START + (3 + index) * MINUTE,
  }));
  const older = closes([17, 18, 19]);
  const applied = buildDerivedSeries(spec, 0, newer, newer.length);
  const rebuilt = buildDerivedSeries(spec, 0, [...older, ...newer], 6);

  // The rebuilt list starts at the new first bar.
  assert.deepEqual(
    rebuilt.map((line) => [line.open, line.close]),
    [
      [17, 18],
      [18, 19],
      [19, 20],
      [20, 21],
      [21, 22],
    ]
  );
  // The applied lines are unchanged: the older ones are prepended.
  const plan = derivedPrependPlan(applied, rebuilt);
  assert.equal(plan.kind, "prepend");
  assert.deepEqual(
    plan.kind === "prepend" ? plan.elements.map((line) => line.close) : [],
    [18, 19, 20]
  );

  // With volume the first applied line held the volume of bar 20, which now forms its own
  // line: the applied lines changed, so the chart re-initialises from memory.
  const newerWithVolume = newer.map((bar) => ({ ...bar, volume: 1 }));
  const olderWithVolume = older.map((bar) => ({ ...bar, volume: 1 }));
  assert.deepEqual(
    derivedPrependPlan(
      buildDerivedSeries(spec, 0, newerWithVolume, 3),
      buildDerivedSeries(spec, 0, [...olderWithVolume, ...newerWithVolume], 6)
    ),
    { kind: "reinit" }
  );
});
