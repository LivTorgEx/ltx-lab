import assert from "node:assert/strict";
import { test } from "node:test";

import { ResultLog, markerRepeatKey } from "./resultLog";
import type { ScenarioEvent } from "../protocol";

const MINUTE = 60_000;
const T0 = Date.UTC(2025, 8, 30);
const at = (minutes: number): number => T0 + minutes * MINUTE;

const EVENT: ScenarioEvent = {
  id: "e1",
  time_ms: at(1),
  kind: "action",
  code: "set_amount",
  values: { amount: 250 },
};

test("the same diagnostic again is one entry with a count and its first and last time", () => {
  const log = new ResultLog({ repeatWindow: MINUTE });
  for (let minute = 1; minute <= 525; minute += 1) {
    log.diagnostic({
      time: at(minute),
      kind: "skipped_open",
      message: "position.open long skipped: quantity 0 is below 0.001",
    });
  }
  log.diagnostic({ time: at(3), kind: "handler_error", message: "boom" });
  log.diagnostic({ time: null, kind: "not_modelled", message: "note" });
  log.diagnostic({ time: null, kind: "not_modelled", message: "note" });
  assert.deepEqual(log.entries().diagnostics, [
    {
      time: at(1),
      last_time: at(525),
      count: 525,
      kind: "skipped_open",
      message: "position.open long skipped: quantity 0 is below 0.001",
    },
    {
      time: at(3),
      last_time: at(3),
      count: 1,
      kind: "handler_error",
      message: "boom",
    },
    {
      time: null,
      last_time: null,
      count: 2,
      kind: "not_modelled",
      message: "note",
    },
  ]);
});

test("every different diagnostic is listed; notices come last", () => {
  const log = new ResultLog({ repeatWindow: MINUTE });
  const gaps = 1500;
  for (let gap = 1; gap <= gaps; gap += 1) {
    log.diagnostic({ time: at(gap), kind: "data_gap", message: `gap ${gap}` });
  }
  // A repeat of a listed entry is counted on that entry.
  log.diagnostic({ time: at(gaps + 1), kind: "data_gap", message: "gap 1" });
  log.notice({
    time: null,
    kind: "handler_error",
    message: "events not dispatched",
  });
  const { diagnostics } = log.entries();
  assert.equal(diagnostics.length, gaps + 1);
  assert.deepEqual(
    diagnostics.slice(0, gaps).map((diagnostic) => diagnostic.message),
    Array.from({ length: gaps }, (_, index) => `gap ${index + 1}`)
  );
  assert.deepEqual(
    [diagnostics[0]?.count, diagnostics[0]?.last_time],
    [2, at(gaps + 1)]
  );
  assert.deepEqual(
    diagnostics
      .slice(gaps)
      .map((diagnostic) => [diagnostic.kind, diagnostic.message]),
    [["handler_error", "events not dispatched"]]
  );
});

test("a marker repeated within the window extends the latest one", () => {
  const log = new ResultLog({ repeatWindow: MINUTE });
  // An error on three bars in a row, a pause, then again.
  for (const minute of [1, 2, 3, 10]) {
    log.marker({
      kind: "handler_error",
      time: at(minute),
      price: 100 + minute,
      handler: "on_indicator(60)",
      message: "boom",
    });
  }
  // Occasional alerts keep a marker each.
  for (const minute of [1, 5, 9]) {
    log.marker({
      kind: "alert",
      time: at(minute),
      price: 100,
      severity: "info",
      message: "cross up",
    });
  }
  // Another message or severity is another marker.
  log.marker({
    kind: "alert",
    time: at(1),
    price: 100,
    severity: "warning",
    message: "cross up",
  });
  const { markers, diagnostics } = log.entries();
  assert.deepEqual(diagnostics, []);
  assert.deepEqual(
    markers.map((marker) => [
      marker.id,
      marker.kind,
      marker.time,
      marker.last_time,
      marker.count,
      marker.price,
    ]),
    [
      [1, "handler_error", at(1), at(3), 3, 101],
      [2, "handler_error", at(10), at(10), 1, 110],
      [3, "alert", at(1), at(1), 1, 100],
      [4, "alert", at(5), at(5), 1, 100],
      [5, "alert", at(9), at(9), 1, 100],
      [6, "alert", at(1), at(1), 1, 100],
    ]
  );
});

test("reports repeat by payload; scenario markers never repeat", () => {
  const log = new ResultLog({ repeatWindow: MINUTE });
  for (const minute of [1, 2, 3]) {
    log.marker({
      kind: "report",
      time: at(minute),
      price: 100,
      payload: { level: minute < 3 ? 1 : 2 },
    });
  }
  log.marker({ kind: "scenario", time: at(4), price: 100, event: EVENT });
  log.marker({ kind: "scenario", time: at(4), price: 100, event: EVENT });
  const { markers, diagnostics } = log.entries();
  assert.deepEqual(
    markers.map((marker) => [marker.kind, marker.time, marker.count]),
    [
      ["report", at(1), 2],
      ["report", at(3), 1],
      ["scenario", at(4), 1],
      ["scenario", at(4), 1],
    ]
  );
  assert.deepEqual(diagnostics, []);
});

test("repeat keys separate kinds, handlers, severities and payloads", () => {
  const base = { time: at(1), price: 100 };
  assert.equal(
    markerRepeatKey({ ...base, kind: "scenario", event: EVENT }),
    null
  );
  const keys = [
    markerRepeatKey({
      ...base,
      kind: "alert",
      severity: "info",
      message: "x",
    }),
    markerRepeatKey({
      ...base,
      kind: "alert",
      severity: "critical",
      message: "x",
    }),
    markerRepeatKey({
      ...base,
      kind: "handler_error",
      handler: "main",
      message: "x",
    }),
    markerRepeatKey({
      ...base,
      kind: "handler_error",
      handler: "on_order_update",
      message: "x",
    }),
    markerRepeatKey({ ...base, kind: "report", payload: "x" }),
    markerRepeatKey({ ...base, kind: "report", payload: ["x"] }),
  ];
  assert.equal(new Set(keys).size, keys.length);
});
