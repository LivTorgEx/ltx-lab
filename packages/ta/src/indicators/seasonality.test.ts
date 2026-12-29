import test from "node:test";
import assert from "node:assert/strict";

import { seasonality, seasonalityMonthStats } from "./seasonality";

const U = undefined;

// One bar per month from November 2021 to March 2024.
const CLOSES = [
  100,
  110, // Nov, Dec 2021
  121,
  108.9,
  130.68,
  130.68,
  117.612,
  129.3732,
  142.31052,
  128.079468,
  140.8874148,
  154.97615628,
  139.478540652,
  153.4263947172, // 2022
  168.76903418892,
  151.892130770028,
  182.2705569240336,
  200.49761261643696,
  180.44785135479326,
  198.4926364902726,
  218.34190013929986,
  196.50771012536988,
  216.15848113790686,
  237.77432925169755,
  213.9968963265278,
  235.39658595918058, // 2023
  258.93624455509864,
  233.04262009958878,
  256.3468821095477, // 2024
];
const BARS = CLOSES.map((close, index) => ({
  timestamp: Date.UTC(2021, 10 + index, 1),
  close,
}));

const percent = (values: readonly (number | undefined)[]) =>
  values.map((value) =>
    value === undefined ? undefined : Number(value.toFixed(6))
  );

test("a row per year holds each completed month's change from the start year", () => {
  const { years } = seasonality(BARS, 2022);
  assert.deepEqual(
    years.map((row) => [row.year, ...percent(row.months)]),
    [
      [2022, 10, -10, 20, 0, -10, 10, 10, -10, 10, 10, -10, 10],
      [2023, 10, -10, 20, 10, -10, 10, 10, -10, 10, 10, -10, 10],
      // February 2024 is the last completed month; March is still open.
      [2024, 10, -10, U, U, U, U, U, U, U, U, U, U],
    ]
  );
  // Starting earlier adds the 2021 row; its November has no previous month.
  const earlier = seasonality(BARS, 2021).years[0];
  assert.deepEqual(
    [earlier?.year, ...percent(earlier?.months ?? [])],
    [2021, U, U, U, U, U, U, U, U, U, U, U, 10]
  );
});

test("month statistics skip empty cells and use the sample deviation", () => {
  const { years } = seasonality(BARS, 2022);
  const january = seasonalityMonthStats(years, 0);
  assert.equal(january.count, 3);
  assert.equal(Number(january.average?.toFixed(6)), 10);
  assert.equal(Number(january.stdev?.toFixed(6)), 0);
  assert.equal(january.positive, 100);
  const april = seasonalityMonthStats(years, 3);
  assert.equal(april.count, 2);
  assert.equal(Number(april.average?.toFixed(6)), 5);
  assert.equal(Number(april.stdev?.toFixed(6)), 7.071068);
  assert.equal(april.positive, 100);
  assert.equal(seasonalityMonthStats(years, 2).count, 2);
  assert.equal(seasonalityMonthStats([], 0).average, U);
});

test("each month projects the previous close by the earlier years' average", () => {
  const { projections } = seasonality(BARS, 2022);
  const march2024 = projections.at(-1);
  assert.equal(march2024?.index, BARS.length - 1);
  assert.equal(march2024?.end, Date.UTC(2024, 3, 1));
  // March averaged +20 % in 2022 and 2023.
  assert.equal(march2024?.base, CLOSES[CLOSES.length - 2]);
  assert.equal(
    Number(march2024?.expected?.toFixed(6)),
    Number(((CLOSES[CLOSES.length - 2] ?? 0) * 1.2).toFixed(6))
  );
  // January 2022 has no earlier January in the table.
  const january2022 = projections.find((row) => row.index === 2);
  assert.equal(january2022?.expected, U);
  assert.equal(january2022?.stats.count, 0);
});
