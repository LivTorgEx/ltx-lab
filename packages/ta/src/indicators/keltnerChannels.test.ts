import test from "node:test";
import assert from "node:assert/strict";

import { KeltnerChannels } from "./keltnerChannels";
import { BARS, round, U } from "./technicalsFixture.test";

test("Keltner bands are the EMA ± multiplier × ATR", () => {
  const indicator = new KeltnerChannels({
    length: 4,
    multiplier: 2,
    exponential: true,
    bandsStyle: "Average True Range",
    atrLength: 3,
  });
  const rows = BARS.map((bar) => indicator.next(bar.close, bar));
  assert.deepEqual(
    round(rows.map((row) => row.basis)),
    [
      10, 10.4, 11.44, 11.664, 12.9984, 13.39904, 14.439424, 15.8636544,
      16.31819264, 17.39091558, 17.63454935, 16.98072961, 16.18843777,
      16.51306266, 17.9078376, 19.14470256, 19.08682153, 18.65209292,
      19.99125575, 21.19475345,
    ]
  );
  assert.deepEqual(round(rows.map((row) => row.upper)), [
    U,
    U,
    16.44,
    16.49733333,
    19.05395556,
    19.26941037,
    20.35300425,
    22.13937456,
    22.16867275,
    23.45790232,
    23.17920718,
    23.17716816,
    21.65273013,
    22.48925757,
    24.89196754,
    25.30078918,
    25.35754595,
    24.6659092,
    27.33379994,
    27.75644958,
  ]);
  assert.deepEqual(round(rows.map((row) => row.lower)), [
    U,
    U,
    6.44,
    6.83066667,
    6.94284444,
    7.52866963,
    8.52584375,
    9.58793424,
    10.46771253,
    11.32392884,
    12.08989152,
    10.78429106,
    10.7241454,
    10.53686775,
    10.92370765,
    12.98861593,
    12.81609712,
    12.63827664,
    12.64871157,
    14.63305733,
  ]);
});

test("the SMA basis with true-range bands", () => {
  const indicator = new KeltnerChannels({
    length: 4,
    multiplier: 1.5,
    exponential: false,
    bandsStyle: "True Range",
    atrLength: 3,
  });
  const rows = BARS.map((bar) => indicator.next(bar.close, bar));
  assert.deepEqual(round(rows.map((row) => row.upper)), [
    U,
    U,
    U,
    14.875,
    19.125,
    17.625,
    18.75,
    21,
    20,
    22.375,
    21.375,
    23.125,
    20,
    21.75,
    23.75,
    21.625,
    24.125,
    23.625,
    27.5,
    24.25,
  ]);
});

test("the range style uses the RMA of high − low", () => {
  const indicator = new KeltnerChannels({
    length: 4,
    multiplier: 2,
    exponential: true,
    bandsStyle: "Range",
    atrLength: 3,
  });
  const rows = BARS.map((bar) => indicator.next(bar.close, bar));
  assert.deepEqual(round(rows.map((row) => row.lower)), [
    U,
    U,
    U,
    6.789,
    7.21715,
    7.6881025,
    8.65622087,
    9.77625206,
    10.50264088,
    11.40425177,
    12.01955149,
    10.89448121,
    10.62375147,
    10.58954794,
    11.21520155,
    13.00022553,
    12.85346376,
    12.60207459,
    12.953742,
    14.66661814,
  ]);
});
