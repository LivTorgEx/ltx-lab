import test from "node:test";
import assert from "node:assert/strict";

import { VolumeWeightedAveragePrice } from "./volumeWeightedAveragePrice";
import { BARS, round } from "./technicalsFixture.test";

test("the session VWAP restarts every day", () => {
  const interval = 6 * 3_600_000;
  const indicator = new VolumeWeightedAveragePrice({
    anchor: "Session",
    bandsMode: "standardDeviation",
    multipliers: [1],
  });
  const rows = BARS.map((bar, index) =>
    indicator.next(
      bar.timestamp - index * 86_400_000 + index * interval,
      (bar.high + bar.low + bar.close) / 3,
      bar.volume
    )
  );
  assert.deepEqual(
    round(rows.map((row) => row?.vwap)),
    [
      9.83333333, 10.38888889, 11.09259259, 11.55555556, 14.08333333,
      14.17857143, 14.79444444, 15.60227273, 17.5, 17.95, 18.05769231,
      17.69444444, 15.33333333, 15.88333333, 17.525, 18.70128205, 19.75, 19.11,
      19.78219697, 20.71410256,
    ]
  );
  assert.deepEqual(
    round(rows.map((row) => row?.bands[0]?.upper)),
    [
      9.83333333, 10.78172599, 12.13819216, 12.54422594, 14.08333333,
      14.32915608, 15.37965307, 16.87973169, 17.5, 18.31742346, 18.43519056,
      18.36226752, 15.33333333, 16.38082705, 19.20393402, 20.68836063, 19.75,
      19.77613312, 20.70233775, 22.26094725,
    ]
  );
});

test("the week anchor runs over the daily bars of a week", () => {
  const indicator = new VolumeWeightedAveragePrice({
    anchor: "Week",
    bandsMode: "percentage",
    multipliers: [1],
  });
  const rows = BARS.map((bar) =>
    indicator.next(bar.timestamp, bar.close, bar.volume)
  );
  assert.deepEqual(
    round(rows.map((row) => row?.vwap).slice(6, 8)),
    [13.53333333, 18]
  );
});
