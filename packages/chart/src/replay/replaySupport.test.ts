import assert from "node:assert/strict";
import { test } from "node:test";

import { CHART_TYPES, type ChartType } from "../types/client/chart";
import {
  chartTypeReplayReason,
  replayAvailability,
  type ReplayAvailabilityInput,
} from "./replaySupport";

const NOT_REPLAYABLE: readonly ChartType[] = [
  "renko",
  "kagi",
  "point_and_figure",
  "line_break",
  "volume_footprint",
  "tpo",
];

function input(
  overrides: Partial<ReplayAvailabilityInput> = {}
): ReplayAvailabilityInput {
  return {
    enabled: true,
    forecast: false,
    chartType: "candles",
    ...overrides,
  };
}

test("Replay is disabled with the reason on the types TradingView cannot replay", () => {
  for (const chartType of CHART_TYPES) {
    const availability = replayAvailability(input({ chartType }));
    if (NOT_REPLAYABLE.includes(chartType)) {
      assert.deepEqual(availability, {
        kind: "disabled",
        reason: chartTypeReplayReason(chartType),
      });
    } else {
      assert.deepEqual(availability, { kind: "available" }, chartType);
    }
  }
  assert.equal(
    chartTypeReplayReason("renko"),
    "Bar replay is not available for Renko"
  );
  assert.equal(
    chartTypeReplayReason("point_and_figure"),
    "Bar replay is not available for Point & figure"
  );
});

test("Replay is hidden while the Simulation's forecast is passed and without the feature", () => {
  assert.deepEqual(replayAvailability(input({ forecast: true })), {
    kind: "hidden",
  });
  assert.deepEqual(
    replayAvailability(input({ forecast: true, chartType: "renko" })),
    { kind: "hidden" }
  );
  assert.deepEqual(replayAvailability(input({ enabled: false })), {
    kind: "hidden",
  });
});
