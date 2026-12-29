import assert from "node:assert/strict";
import { test } from "node:test";

import { MONTH_SECONDS } from "../components/intervalMenuOptions";
import {
  FORECAST_NOT_TIME_BASED,
  toolbarItemState,
} from "../drawings/toolbarGroups";
import type { ChartType } from "../types/client/chart";
import {
  forecastAnchorDisplayPoints,
  forecastDataIndex,
  forecastDisplayTimestamp,
  forecastPeriodMs,
  forecastTimeBased,
  forecastToolbarState,
} from "./forecastDisplayBars";
import type { ChartForecastSpec } from "./types";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function at(hours: number, minutes: number): number {
  return Date.UTC(2026, 11, 23, hours, minutes);
}

test("month and year periods cannot place the forecast's 1m bars; minutes to weeks can", () => {
  assert.equal(forecastPeriodMs(MONTH_SECONDS), null);
  assert.equal(forecastPeriodMs(12 * MONTH_SECONDS), null);
  assert.equal(forecastPeriodMs(30), null);
  assert.equal(forecastPeriodMs(60), MINUTE);
  assert.equal(forecastPeriodMs(3_600), HOUR);
  assert.equal(forecastPeriodMs(604_800), 7 * 24 * HOUR);
});

test("a time's slot: the bar that holds it, the future slots after the last bar", () => {
  const bars = [at(8, 0), at(9, 0), at(10, 0)].map((timestamp) => ({
    timestamp,
  }));
  assert.equal(forecastDataIndex(at(9, 59), bars, HOUR), 1);
  assert.equal(forecastDataIndex(at(10, 37), bars, HOUR), 2);
  assert.equal(forecastDataIndex(at(11, 0), bars, HOUR), 3);
  assert.equal(forecastDataIndex(at(12, 59), bars, HOUR), 4);
  assert.equal(forecastDataIndex(at(7, 0), bars, HOUR), -1);
  assert.equal(forecastDataIndex(at(7, 0), [], HOUR), null);

  // Klinecharts draws a time inside the data at the nearest bar, so a time inside a bar is
  // written as that bar's open; future times stay (klinecharts floors them to their slot).
  assert.equal(forecastDisplayTimestamp(at(9, 59), bars), at(9, 0));
  assert.equal(forecastDisplayTimestamp(at(10, 59), bars), at(10, 59));
  assert.deepEqual(
    forecastAnchorDisplayPoints(
      [
        { time: at(8, 59), price: 1 },
        { time: at(13, 59), price: 2 },
      ],
      bars
    ),
    [
      { timestamp: at(8, 0), value: 1 },
      { timestamp: at(13, 59), value: 2 },
    ]
  );
});

const NO_PATH: Pick<ChartForecastSpec, "anchors"> = { anchors: [] };
const A_PATH: Pick<ChartForecastSpec, "anchors"> = {
  anchors: [{ time: at(11, 0), price: 101 }],
};

function forecastRow(
  forecast: { spec: ChartForecastSpec } | null,
  chartType: ChartType
) {
  return toolbarItemState(
    { kind: "forecast" },
    {
      overlayRegistered: () => true,
      forecast: forecastToolbarState(forecast, chartType) ?? null,
    }
  );
}

function spec(path: Pick<ChartForecastSpec, "anchors">): {
  spec: ChartForecastSpec;
} {
  return {
    spec: {
      anchors: path.anchors,
      volatilityScale: 2,
      swings: 0,
      swingSize: 25,
    },
  };
}

test("the Forecast row is listed only with a forecast", () => {
  assert.deepEqual(forecastRow(null, "candles"), { kind: "hidden" });
  assert.deepEqual(forecastRow(spec(NO_PATH), "candles"), {
    kind: "enabled",
  });
});

test("the Forecast row is disabled on price-based chart types", () => {
  const priceBased: ChartType[] = [
    "renko",
    "line_break",
    "kagi",
    "point_and_figure",
  ];
  priceBased.forEach((chartType) => {
    assert.equal(forecastTimeBased(chartType), false);
    assert.deepEqual(forecastRow(spec(NO_PATH), chartType), {
      kind: "disabled",
      reason: FORECAST_NOT_TIME_BASED,
    });
  });
  assert.equal(forecastTimeBased("heikin_ashi"), true);
  assert.equal(forecastTimeBased("line"), true);
});

test("the Forecast row continues a drawn path of any number of points", () => {
  assert.deepEqual(forecastRow(spec(A_PATH), "candles"), { kind: "enabled" });
  const many = Array.from({ length: 300 }, (_, index) => ({
    time: at(11, 0) + (index + 1) * MINUTE,
    price: 101 + (index % 7),
  }));
  assert.deepEqual(forecastRow(spec({ anchors: many }), "candles"), {
    kind: "enabled",
  });
  assert.deepEqual(forecastToolbarState(spec({ anchors: many }), "renko"), {
    timeBased: false,
    pathExists: true,
  });
});
