import test from "node:test";
import assert from "node:assert/strict";

import {
  AutoPitchfork,
  PITCHFORK_TYPES,
  pitchforkLevelLines,
  pitchforkMedian,
  type PitchforkLine,
  type PitchforkPoints,
  type PitchforkType,
} from "./autoPitchfork";
import { WAVE_BARS } from "./technicalsFixture.test";

const rounded = (line: PitchforkLine) => [
  line.start.index,
  Number(line.start.price.toFixed(8)),
  line.end.index,
  Number(line.end.price.toFixed(8)),
];

function points(): (PitchforkPoints | undefined)[] {
  const pitchfork = new AutoPitchfork(4);
  return WAVE_BARS.map((bar) => pitchfork.next(bar));
}

test("the pitchfork waits for three swings and skips the moving last leg", () => {
  const rows = points();
  assert.equal(
    rows.findIndex((row) => row !== undefined),
    18
  );
  assert.deepEqual(rows.at(-1), {
    first: { index: 28, price: 119.25 },
    second: { index: 33, price: 98.75 },
    third: { index: 40, price: 122.75 },
  });
});

const EXPECTED: Record<
  PitchforkType,
  { median: number[]; half: number[][]; handles: number[][] }
> = {
  original: {
    median: [28, 119.25, 36, 111.25],
    half: [
      [39, 116, 40, 115],
      [35, 104.5, 36, 103.5],
    ],
    handles: [
      [40, 122.75, 41, 121.75],
      [33, 98.75, 34, 97.75],
    ],
  },
  schiff: {
    median: [28, 109, 36, 110.64705882],
    half: [
      [39, 116.90441176, 40, 117.11029412],
      [35, 104.80147059, 36, 105.00735294],
    ],
    handles: [
      [40, 122.75, 41, 122.95588235],
      [33, 98.75, 34, 98.95588235],
    ],
  },
  modifiedSchiff: {
    median: [30, 108.86538462, 36, 110.61538462],
    half: [
      [39, 116.96875, 40, 117.26041667],
      [35, 104.82291667, 36, 105.11458333],
    ],
    handles: [
      [40, 122.75, 41, 123.04166667],
      [33, 98.75, 34, 99.04166667],
    ],
  },
  inside: {
    median: [40, 115.81578947, 36, 110.02631579],
    half: [
      [39, 117.83552632, 40, 119.28289474],
      [35, 105.11184211, 36, 106.55921053],
    ],
    handles: [
      [40, 122.75, 41, 124.19736842],
      [33, 98.75, 34, 100.19736842],
    ],
  },
};

test("median and level lines of every type follow TradingView's rules", () => {
  const last = points().at(-1);
  if (last === undefined) {
    assert.fail("no pitchfork");
  }
  for (const type of PITCHFORK_TYPES) {
    const expected = EXPECTED[type];
    const median = pitchforkMedian(type, last);
    assert.deepEqual(rounded(median), expected.median, type);
    assert.deepEqual(
      pitchforkLevelLines(last, median, 0.5).map(rounded),
      expected.half,
      type
    );
    assert.deepEqual(
      pitchforkLevelLines(last, median, 1).map(rounded),
      expected.handles,
      type
    );
  }
});
