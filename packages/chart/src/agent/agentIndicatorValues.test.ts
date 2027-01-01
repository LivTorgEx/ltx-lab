import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AverageTrueRange,
  MeanReversionChannel,
  ZigZag,
  type MeanReversionChannelValue,
} from "@ltx-lab/ta";
import type { KLineData } from "klinecharts";

import {
  agentIndicatorValues,
  type AgentIndicatorRows,
} from "./agentIndicatorValues";
import type {
  ChartAgentIndicator,
  ChartAgentIndicatorValues,
  ChartCommandResult,
} from "./chartCommandTypes";

// klinecharts registers templates without a getter and computes them only on a mounted chart,
// so the rows here come from the `@ltx-lab/ta` class each template's `calc` runs, with that
// template's figures.

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 1);

/** One-minute bars from bar `start` on with these closes, each 1 high to low. */
function bars(closes: readonly number[], start = 0): KLineData[] {
  return closes.map((close, index) => ({
    timestamp: T0 + (start + index) * MINUTE,
    open: close,
    high: close + 0.5,
    low: close - 0.5,
    close,
  }));
}

function time(bar: number): string {
  return new Date(T0 + bar * MINUTE).toISOString();
}

/** Up to 20, down to 10, up to 18, then down to 14 and a little up. */
const REAL = bars([
  10, 12, 14, 16, 18, 20, 18, 16, 14, 12, 10, 12, 14, 16, 18, 17, 16, 15, 14,
  15,
]);
/** The Simulation's forecast candles after the real bars, falling far below them. */
const FORECAST = bars([13, 11, 9, 7, 5, 3], REAL.length).map(
  (bar): KLineData => ({ ...bar, forecast: true })
);
const CHART = [...REAL, ...FORECAST];

function stored(
  id: string,
  name: string,
  calcParams: readonly number[] | null
): ChartAgentIndicator {
  return { id, name, label: name, calcParams, pane: "candle", hidden: false };
}

/** The ATR template's rows (`indicators/averageTrueRange.ts`). */
function atrRows(list: readonly KLineData[], period: number) {
  const atr = new AverageTrueRange(period);
  return list.map((bar) => ({ atr: atr.next(bar) }));
}

type ZigZagRow = { price: number };

/** The ZigZag template's rows (`indicators/zigZag.ts`): a price at its pivots only. */
function zigZagRows(
  list: readonly KLineData[],
  threshold: number,
  depth: number
): (ZigZagRow | undefined)[] {
  const zigZag = new ZigZag(threshold, depth);
  const result: (ZigZagRow | undefined)[] = list.map(() => undefined);
  for (const bar of list) {
    const point = zigZag.next(bar);
    if (point !== undefined) {
      result[point.index] = { price: point.price };
    }
  }
  const { lastPoint, endPoint } = zigZag;
  if (lastPoint !== undefined) {
    result[lastPoint.index] = { price: lastPoint.price };
  }
  if (endPoint !== undefined) {
    result[endPoint.index] = { price: endPoint.price };
  }
  return result;
}

/** The MRC template's rows (`indicators/meanReversionChannel.ts`). */
function mrcRows(
  list: readonly KLineData[],
  period: number
): MeanReversionChannelValue[] {
  const mrc = new MeanReversionChannel(period, 1, 1.77, 2.415, 3.04);
  return list.map((bar) => mrc.next(bar));
}

const ATR: AgentIndicatorRows = {
  calcParams: [14],
  figures: [
    { key: "atr", title: "Atr: ", type: "line" },
    { key: "basis", type: "line" },
  ],
  result: atrRows(CHART, 14),
};

function read(
  result: ChartCommandResult<ChartAgentIndicatorValues>
): ChartAgentIndicatorValues {
  assert.ok(result.ok, "the values are read");
  return result.value;
}

test("every figure of the indicator comes back, titled as the legend titles it or untitled", () => {
  const values = read(
    agentIndicatorValues(stored("atr_1", "ATR", null), ATR, CHART, null, null)
  );

  assert.deepEqual(values.figures, [
    { key: "atr", title: "Atr" },
    { key: "basis", title: null },
  ]);
  assert.deepEqual(values.calcParams, [14]);
  assert.deepEqual(
    values.rows.map((row) => row.time),
    REAL.map((_, index) => time(index))
  );
  // The newest real bar's value is the ATR of the real bars, as the user's inputs compute it.
  const expected = new AverageTrueRange(14);
  let last = 0;
  for (const bar of REAL) {
    last = expected.next(bar);
  }
  assert.deepEqual(values.rows[values.rows.length - 1], {
    time: time(REAL.length - 1),
    values: { atr: last },
  });
});

test("an indicator that marks points has rows at its pivots only, none at forecast candles", () => {
  const result = zigZagRows(CHART, 5, 4);
  // The forecast's falling candles hold a pivot of the template's rows, which is not read.
  assert.ok(
    result.slice(REAL.length).some((row) => row !== undefined),
    "the forecast candles have a pivot"
  );
  const values = read(
    agentIndicatorValues(
      stored("zz_1", "ZigZag", [5, 4]),
      { calcParams: [5, 4], figures: [], result },
      CHART,
      null,
      null
    )
  );

  assert.deepEqual(values.figures, [{ key: "price", title: null }]);
  // The newest two pivots are real bars the forecast's fall turned into pivots.
  assert.deepEqual(values.rows, [
    { time: time(5), values: { price: 20.5 } },
    { time: time(10), values: { price: 9.5 } },
    { time: time(14), values: { price: 18.5 } },
    { time: time(18), values: { price: 13.5 } },
    { time: time(19), values: { price: 15.5 } },
  ]);
});

test("rows of point lists, or a calc that has not given a row per bar, are not readable", () => {
  const indicator = stored("zzl_1", "ZigZagLine", null);
  const lists = REAL.map(() => ({
    direction: "long",
    points: [{ index: 3, price: 16 }],
  }));

  assert.deepEqual(
    agentIndicatorValues(
      indicator,
      { calcParams: [1.5, 10], figures: [], result: lists },
      REAL,
      null,
      null
    ),
    { ok: false, code: "not_readable" }
  );
  assert.deepEqual(
    agentIndicatorValues(
      indicator,
      { calcParams: [1.5, 10], figures: [], result: lists.slice(0, 2) },
      REAL,
      null,
      null
    ),
    { ok: false, code: "not_readable" }
  );
  assert.deepEqual(
    agentIndicatorValues(
      stored("atr_1", "ATR", null),
      { ...ATR, result: [] },
      CHART,
      null,
      null
    ),
    { ok: false, code: "not_readable" }
  );
});

test("the asked figures come in the indicator's order; a key it does not have is refused", () => {
  const mrc: AgentIndicatorRows = {
    calcParams: [5, 1, 1.77, 2.415, 3.04],
    figures: [
      { key: "meanLine", title: "Line:", type: "line" },
      { key: "upBig", type: "line" },
      { key: "downBig", type: "line" },
    ],
    result: mrcRows(CHART, 5),
  };
  const indicator = stored("mrc_1", "MRC", [5, 1, 1.77, 2.415, 3.04]);
  const values = read(
    agentIndicatorValues(
      indicator,
      mrc,
      CHART,
      { from: time(REAL.length - 1), to: null },
      ["downBig", "meanLine"]
    )
  );
  const expected = mrcRows(REAL, 5)[REAL.length - 1];
  assert.ok(expected !== undefined);

  assert.deepEqual(values.figures, [
    { key: "meanLine", title: "Line" },
    { key: "downBig", title: null },
  ]);
  assert.deepEqual(values.rows, [
    {
      time: time(REAL.length - 1),
      values: { meanLine: expected.meanLine, downBig: expected.downBig },
    },
  ]);
  assert.deepEqual(
    agentIndicatorValues(indicator, mrc, CHART, null, ["upBig", "signal"]),
    { ok: false, code: "unknown_field" }
  );
});

test("the range is inclusive, and a bound that is not a date reads no row", () => {
  const indicator = stored("atr_1", "ATR", null);
  const timesOf = (range: { from: string | null; to: string | null }) =>
    read(agentIndicatorValues(indicator, ATR, CHART, range, null)).rows.map(
      (row) => row.time
    );

  assert.deepEqual(timesOf({ from: time(2), to: time(4) }), [
    time(2),
    time(3),
    time(4),
  ]);
  assert.deepEqual(timesOf({ from: "yesterday", to: null }), []);
  assert.deepEqual(timesOf({ from: null, to: "2026-13-01" }), []);
});
