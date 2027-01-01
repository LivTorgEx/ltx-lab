import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { MONTH_SECONDS } from "../components/intervalMenuOptions";
import { newDrawing, newDrawingBase } from "../drawings/serialize";
import { DRAWING_FIELD_TABLES } from "../drawings/settings/fieldTables";
import { drawingWithValue } from "../drawings/settings/fieldTypes";
import {
  agentBars,
  agentDrawingDetail,
  agentLastClosed,
  agentToolFields,
  agentVisibleRange,
} from "./agentChartState";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 1);

function bar(index: number, forecast = false): KLineData {
  return {
    timestamp: T0 + index * MINUTE,
    open: 10 + index,
    high: 12 + index,
    low: 9 + index,
    close: 11 + index,
    ...(index === 1 ? {} : { volume: 100 }),
    ...(forecast ? { forecast: true } : {}),
  };
}

/** Four real bars, then two forecast bars. */
const LIST: readonly KLineData[] = [
  bar(0),
  bar(1),
  bar(2),
  bar(3),
  bar(4, true),
  bar(5, true),
];

test("bars are the bars in the range, with ISO times and the forecast candles marked", () => {
  assert.deepEqual(
    agentBars(LIST, {
      from: new Date(T0 + MINUTE).toISOString(),
      to: new Date(T0 + 2 * MINUTE).toISOString(),
    }),
    [
      {
        time: "2026-01-01T00:01:00.000Z",
        open: 11,
        high: 13,
        low: 10,
        close: 12,
        volume: null,
        forecast: false,
      },
      {
        time: "2026-01-01T00:02:00.000Z",
        open: 12,
        high: 14,
        low: 11,
        close: 13,
        volume: 100,
        forecast: false,
      },
    ]
  );
  assert.deepEqual(
    agentBars(LIST, null).map(({ time, forecast }) => ({ time, forecast })),
    [
      { time: "2026-01-01T00:00:00.000Z", forecast: false },
      { time: "2026-01-01T00:01:00.000Z", forecast: false },
      { time: "2026-01-01T00:02:00.000Z", forecast: false },
      { time: "2026-01-01T00:03:00.000Z", forecast: false },
      { time: "2026-01-01T00:04:00.000Z", forecast: true },
      { time: "2026-01-01T00:05:00.000Z", forecast: true },
    ]
  );
});

test("the last closed bar is the newest real bar a whole interval old, never a forecast candle", () => {
  // The newest real bar (00:03) closes at 00:04; the forecast candles after it never close.
  assert.deepEqual(agentLastClosed(LIST, 60, T0 + 10 * MINUTE), {
    time: "2026-01-01T00:03:00.000Z",
    open: 13,
    high: 15,
    low: 12,
    close: 14,
  });
  assert.equal(
    agentLastClosed(LIST, 60, T0 + 4 * MINUTE)?.time,
    "2026-01-01T00:03:00.000Z"
  );
  // While 00:03 is still open, 00:02 is the last closed one.
  assert.equal(
    agentLastClosed(LIST, 60, T0 + 4 * MINUTE - 1)?.time,
    "2026-01-01T00:02:00.000Z"
  );
  assert.equal(agentLastClosed(LIST, 60, T0 + MINUTE - 1), null);
  assert.equal(agentLastClosed([], 60, T0), null);
});

test("a month bar closes with its calendar month", () => {
  const months: readonly KLineData[] = [
    { timestamp: Date.UTC(2025, 11, 1), open: 1, high: 2, low: 1, close: 2 },
    { timestamp: T0, open: 2, high: 3, low: 2, close: 3 },
  ];
  // January has 31 days: at noon on the 31st its bar is still open.
  assert.equal(
    agentLastClosed(months, MONTH_SECONDS, Date.UTC(2026, 0, 31, 12))?.time,
    "2025-12-01T00:00:00.000Z"
  );
  assert.equal(
    agentLastClosed(months, MONTH_SECONDS, Date.UTC(2026, 1, 1))?.time,
    "2026-01-01T00:00:00.000Z"
  );
});

test("a range bound that is not a date reads no bars", () => {
  assert.deepEqual(agentBars(LIST, { from: "garbage", to: null }), []);
  assert.deepEqual(
    agentBars(LIST, { from: new Date(T0).toISOString(), to: "not a date" }),
    []
  );
});

test("the visible range ends at the last real bar in view", () => {
  assert.deepEqual(agentVisibleRange(LIST, { from: 2, to: 6 }), {
    from: "2026-01-01T00:02:00.000Z",
    to: "2026-01-01T00:03:00.000Z",
  });
  assert.equal(agentVisibleRange(LIST, { from: 4, to: 6 }), null);
  assert.equal(agentVisibleRange([], { from: 0, to: 0 }), null);
});

test("a tool's fields give the choices a choice takes and the text's path", () => {
  const fields = agentToolFields(DRAWING_FIELD_TABLES.stored("trendLine"));

  assert.deepEqual(fields.find(({ label }) => label === "Right end")?.options, [
    "normal",
    "arrow",
  ]);
  assert.deepEqual(fields.find(({ kind }) => kind === "multiline_text")?.path, [
    "text",
    "content",
  ]);
});

test("a drawing's details give its points as ISO times, its text, its line and its Fib log option", () => {
  const base = (id: string) => newDrawingBase({ id, zIndex: 0, updatedAt: 0 });
  const ray = newDrawing(base("ray"), "horizontalRay", [
    { timestamp: T0 + 90_000, value: 42.5 },
  ]);
  assert.ok(ray !== null && ray.tool === "horizontalRay");
  const target = drawingWithValue(ray, ["text", "content"], "Bull target");
  assert.ok(target !== null);

  assert.deepEqual(agentDrawingDetail(target), {
    id: "ray",
    tool: "horizontalRay",
    points: [{ time: "2026-01-01T00:01:30.000Z", price: 42.5 }],
    text: "Bull target",
    stroke: ray.properties.stroke,
    fibLog: null,
  });

  const fib = newDrawing(base("fib"), "fibRetracement", [
    { timestamp: T0, value: 10 },
    { timestamp: T0 + 3 * MINUTE, value: 20 },
  ]);
  assert.ok(fib !== null);
  const logFib = drawingWithValue(fib, ["fibLevelsBasedOnLogScale"], true);
  assert.ok(logFib !== null);

  assert.deepEqual(agentDrawingDetail(logFib), {
    id: "fib",
    tool: "fibRetracement",
    points: [
      { time: "2026-01-01T00:00:00.000Z", price: 10 },
      { time: "2026-01-01T00:03:00.000Z", price: 20 },
    ],
    text: null,
    stroke: null,
    fibLog: true,
  });
});
