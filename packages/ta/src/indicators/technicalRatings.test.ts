import test from "node:test";
import assert from "node:assert/strict";

import {
  RisingCount,
  TechnicalRatings,
  technicalRatingStatus,
} from "./technicalRatings";
import { waveBars } from "./technicalsFixture.test";

test("ratings on a 240-bar wave follow the TechnicalRating library", () => {
  const ratings = new TechnicalRatings();
  const rows = waveBars(240).map((bar) => ratings.next(bar));
  const at = (index: number) => {
    const row = rows[index];
    return [row?.total, row?.oscillators, row?.movingAverages].map((value) =>
      value === undefined ? undefined : Number(value.toFixed(8))
    );
  };
  // Bar 0: every defined average equals the close and every signal is neutral.
  assert.deepEqual(at(0), [0, 0, 0]);
  assert.deepEqual(at(1), [0.66666667, 0.33333333, 1]);
  assert.deepEqual(at(13), [0.75, 0.5, 1]);
  assert.deepEqual(at(14), [0.7, 0.4, 1]);
  assert.deepEqual(at(33), [-0.50909091, -0.2, -0.81818182]);
  assert.deepEqual(at(47), [0, -0.09090909, 0.09090909]);
  assert.deepEqual(at(60), [0.50699301, 0.09090909, 0.92307692]);
  assert.deepEqual(at(120), [0.54545455, 0.09090909, 1]);
  // From bar 199 every average, the SMA 200 included, is in the rating.
  assert.deepEqual(at(200), [-0.29090909, -0.18181818, -0.4]);
  assert.deepEqual(at(239), [0.08787879, -0.09090909, 0.26666667]);
});

test("the status bands are ±0.1 and ±0.5", () => {
  assert.deepEqual(
    [-0.6, -0.5, -0.2, -0.1, 0, 0.1, 0.2, 0.5, 0.6, undefined].map(
      technicalRatingStatus
    ),
    [
      "strongSell",
      "sell",
      "sell",
      "neutral",
      "neutral",
      "neutral",
      "buy",
      "buy",
      "strongBuy",
      undefined,
    ]
  );
});

test("the rising count climbs to 5, falls to 1 and resets on 0", () => {
  const count = new RisingCount();
  assert.deepEqual(
    [0, 0.2, 0.3, 0.3, 0.4, 0.5, 0.6, 0.7, 0.2, 0.1, 0.05, 0.01, 0, 0.3].map(
      (value) => count.next(value)
    ),
    [0, 1, 2, 3, 4, 5, 5, 5, 4, 3, 2, 1, 0, 1]
  );
  // Without a previous value the count is undefined until the next 0.
  const fresh = new RisingCount();
  assert.deepEqual(
    [0.2, 0.3, 0, 0.1].map((value) => fresh.next(value)),
    [undefined, undefined, 0, 1]
  );
});
