import test from "node:test";
import assert from "node:assert/strict";

import { AnchoredVwap } from "./anchoredVwap";

function near(actual: number, expected: number, tolerance = 1e-9): void {
  assert.ok(
    Math.abs(actual - expected) <= tolerance * Math.max(1, Math.abs(expected)),
    `expected ${expected}, got ${actual}`
  );
}

test("VWAP and standard-deviation bands from the anchor bar on", () => {
  const vwap = new AnchoredVwap({
    bandsMode: "standardDeviation",
    multipliers: [1, 2, 3],
  });

  // Bar 1: source 10, volume 1 → VWAP 10, no deviation.
  assert.deepEqual(vwap.next(10, 1), {
    vwap: 10,
    deviation: 0,
    bands: [
      { upper: 10, lower: 10 },
      { upper: 10, lower: 10 },
      { upper: 10, lower: 10 },
    ],
  });

  // Bar 2: source 13, volume 2 → Σv 3, Σpv 36, VWAP 12;
  // Σv·p² 438 → 438 / 3 − 144 = 2 → deviation √2.
  const second = vwap.next(13, 2);
  near(second?.vwap ?? Number.NaN, 12);
  near(second?.deviation ?? Number.NaN, Math.SQRT2);
  near(second?.bands[0]?.upper ?? Number.NaN, 12 + Math.SQRT2);
  near(second?.bands[1]?.lower ?? Number.NaN, 12 - 2 * Math.SQRT2);

  // Bar 3: source 16, volume 1 → Σv 4, Σpv 52, VWAP 13;
  // Σv·p² 694 → 694 / 4 − 169 = 4.5 → deviation √4.5.
  const third = vwap.next(16, 1);
  near(third?.vwap ?? Number.NaN, 13);
  near(third?.deviation ?? Number.NaN, Math.sqrt(4.5));
  near(third?.bands[0]?.upper ?? Number.NaN, 13 + Math.sqrt(4.5));
  near(third?.bands[1]?.upper ?? Number.NaN, 13 + 2 * Math.sqrt(4.5));
  near(third?.bands[2]?.lower ?? Number.NaN, 13 - 3 * Math.sqrt(4.5));
});

test("percentage bands: a multiplier of 1 is 1 % of the VWAP", () => {
  const vwap = new AnchoredVwap({
    bandsMode: "percentage",
    multipliers: [1, 2.5],
  });
  vwap.next(10, 1);
  vwap.next(13, 2);
  const output = vwap.next(16, 1);
  near(output?.vwap ?? Number.NaN, 13);
  near(output?.bands[0]?.upper ?? Number.NaN, 13.13);
  near(output?.bands[0]?.lower ?? Number.NaN, 12.87);
  near(output?.bands[1]?.upper ?? Number.NaN, 13 + 13 * 0.025);
  near(output?.bands[1]?.lower ?? Number.NaN, 13 - 13 * 0.025);
  // The deviation is still reported.
  near(output?.deviation ?? Number.NaN, Math.sqrt(4.5));
});

test("bars without volume carry no weight; no VWAP before the first volume", () => {
  const vwap = new AnchoredVwap({
    bandsMode: "standardDeviation",
    multipliers: [],
  });
  assert.equal(vwap.next(50, 0), undefined);
  assert.deepEqual(vwap.next(10, 2), { vwap: 10, deviation: 0, bands: [] });
  const output = vwap.next(99, 0);
  assert.equal(output?.vwap, 10);
  assert.equal(output?.deviation, 0);
});

test("large prices with a small spread match a direct two-pass computation", () => {
  const vwap = new AnchoredVwap({
    bandsMode: "standardDeviation",
    multipliers: [1],
  });
  const sources: number[] = [];
  const volumes: number[] = [];
  for (let index = 0; index < 2_000; index += 1) {
    sources.push(65_000 + Math.sin(index / 5) * 0.03 + (index % 7) * 0.001);
    volumes.push(1 + (index % 11) * 0.37);
  }

  let sumVolume = 0;
  let sumSourceVolume = 0;
  sources.forEach((source, index) => {
    const volume = volumes[index] ?? 0;
    const output = vwap.next(source, volume);
    sumVolume += volume;
    sumSourceVolume += source * volume;
    const mean = sumSourceVolume / sumVolume;
    let squares = 0;
    for (let past = 0; past <= index; past += 1) {
      const pastSource = sources[past] ?? 0;
      squares += (volumes[past] ?? 0) * (pastSource - mean) ** 2;
    }
    const deviation = Math.sqrt(squares / sumVolume);
    near(output?.vwap ?? Number.NaN, mean, 1e-15);
    assert.ok(
      Math.abs((output?.deviation ?? Number.NaN) - deviation) < 1e-9,
      `bar ${index}: ${output?.deviation} vs ${deviation}`
    );
  });
});
