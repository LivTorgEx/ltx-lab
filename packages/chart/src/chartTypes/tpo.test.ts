import assert from "node:assert/strict";
import { test } from "node:test";

import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import type { ChartTpoTypeStyle } from "../types/client/chart";
import type { IntrabarFrame } from "./lowerTimeframes";
import type { SeriesFrame } from "./seriesGeometry";
import {
  tpoBlocks,
  tpoGeometry,
  tpoIntrabarRequest,
  tpoLetter,
  tpoPeriodEnd,
  tpoPeriodStart,
  tpoPriceLineGeometry,
  tpoProfiles,
  tpoRowHeight,
  type TpoProfile,
  type TpoSourceBar,
} from "./tpo";

const DAY = Date.UTC(2026, 11, 21);
const BLOCK_MS = 1_800_000;
const STYLE: ChartTpoTypeStyle = DEFAULT_CHART_TYPE_STYLES.tpo;

function block(
  index: number,
  [open, high, low, close, volume]: [number, number, number, number, number]
): TpoSourceBar {
  return { timestamp: DAY + index * BLOCK_MS, open, high, low, close, volume };
}

// Five 30 min blocks A–E of one day, rows of 1 from 100.
const BARS = [
  block(0, [101, 103, 100, 102, 30]),
  block(1, [102, 104, 101, 103, 30]),
  block(2, [103, 103, 102, 102, 10]),
  block(3, [102, 102, 102, 102, 10]),
  block(4, [105, 106, 105, 106, 10]),
];

function profile(bars: readonly TpoSourceBar[] = BARS): TpoProfile {
  const [first] = tpoProfiles(bars, STYLE, 1);
  return first ?? assert.fail("no profile");
}

test("letters run A–Z, then a–z, then repeat", () => {
  assert.equal(tpoLetter(0), "A");
  assert.equal(tpoLetter(25), "Z");
  assert.equal(tpoLetter(26), "a");
  assert.equal(tpoLetter(51), "z");
  assert.equal(tpoLetter(52), "A");
});

test("each row lists the blocks that traded in it", () => {
  const { rows, blockCount, start, end } = profile();
  assert.equal(start, DAY);
  assert.equal(end, DAY + 86_400_000);
  assert.equal(blockCount, 5);
  assert.deepEqual(
    rows.map((row) => [row.low, row.blocks.map(tpoLetter).join("")]),
    [
      [100, "A"],
      [101, "AB"],
      [102, "ABCD"],
      [103, "ABC"],
      [104, "B"],
      [105, "E"],
      [106, "E"],
    ]
  );
});

test("the POC is the row with the most blocks; the value area holds 70 % of them", () => {
  const { poc, valueArea } = profile();
  assert.equal(poc, 2);
  // 13 blocks, 9.1 allowed: 4 + 3 + 2 = 9; the next row (1 block) does not fit.
  assert.deepEqual(valueArea, { low: 1, high: 3 });
});

test("the initial balance is the range of the first blocks", () => {
  assert.deepEqual(profile().initialBalance, { low: 100, high: 104 });
  const [three] = tpoProfiles(
    BARS,
    { ...STYLE, initialBalance: { visible: true, blocks: 3 } },
    1
  );
  assert.deepEqual(three?.initialBalance, { low: 100, high: 104 });
  const [one] = tpoProfiles(
    BARS,
    { ...STYLE, initialBalance: { visible: true, blocks: 1 } },
    1
  );
  assert.deepEqual(one?.initialBalance, { low: 100, high: 103 });
});

test("single prints are inner rows with one block; poor extremes hold several", () => {
  const result = profile();
  assert.deepEqual(result.singlePrints, [4, 5]);
  assert.equal(result.poorHigh, false);
  assert.equal(result.poorLow, false);
  const flat = profile([
    block(0, [100, 101, 100, 101, 5]),
    block(1, [101, 101, 100, 100, 5]),
  ]);
  assert.equal(flat.poorHigh, true);
  assert.equal(flat.poorLow, true);
  assert.deepEqual(flat.singlePrints, []);
});

test("the open, close, extremes and midpoint come from the blocks", () => {
  const { open, close, high, low, midpoint } = profile();
  assert.deepEqual(
    [open, close, high, low, midpoint],
    [101, 106, 106, 100, 103]
  );
});

test("the volume profile spreads each bar's volume as up or down by its direction", () => {
  const result = profile();
  assert.deepEqual(
    result.rows.map(({ up, down }) => [up, down]),
    [
      [10, 0],
      [20, 0],
      [30, 10],
      [10, 0],
      [0, 0],
      [10, 0],
      [0, 0],
    ]
  );
  assert.equal(result.volumePoc, 2);
});

test("each period gets its own profile", () => {
  const nextDay = BARS.map((bar) => ({
    ...bar,
    timestamp: bar.timestamp + 86_400_000,
  }));
  const profiles = tpoProfiles([...BARS, ...nextDay], STYLE, 1);
  assert.deepEqual(
    profiles.map(({ start }) => start),
    [DAY, DAY + 86_400_000]
  );
  const twoDays = tpoProfiles(
    [...BARS, ...nextDay],
    { ...STYLE, periods: 2 },
    1
  );
  // 21 December is day 354 of the year (an even index): both days share one profile.
  assert.equal(twoDays.length, 1);
  assert.equal(twoDays[0]?.blockCount, 10);
});

test("periods of several days, weeks or months count from the start of the year", () => {
  const jan3 = Date.UTC(2026, 0, 3, 10);
  assert.equal(tpoPeriodStart(jan3, "day", 2), Date.UTC(2026, 0, 3));
  assert.equal(
    tpoPeriodStart(Date.UTC(2026, 0, 4, 1), "day", 2),
    Date.UTC(2026, 0, 3)
  );
  assert.equal(
    tpoPeriodStart(Date.UTC(2026, 0, 2), "day", 2),
    Date.UTC(2026, 0, 1)
  );
  assert.equal(
    tpoPeriodEnd(Date.UTC(2026, 0, 3), "day", 2),
    Date.UTC(2026, 0, 5)
  );
  // Weeks start on Monday.
  assert.equal(tpoPeriodStart(Date.UTC(2026, 11, 23), "week", 1), DAY);
  assert.equal(
    tpoPeriodStart(Date.UTC(2026, 7, 15), "month", 3),
    Date.UTC(2026, 6, 1)
  );
  // A multi-day period stops at the end of the year.
  assert.equal(
    tpoPeriodEnd(Date.UTC(2026, 11, 31), "day", 2),
    Date.UTC(2027, 0, 1)
  );
});

test("bars shorter than the block are grouped into blocks", () => {
  const fives = Array.from({ length: 6 }, (_, index) => ({
    timestamp: DAY + index * 300_000,
    open: 100 + index,
    high: 101 + index,
    low: 99 + index,
    close: 100.5 + index,
  }));
  assert.deepEqual(tpoBlocks(fives, 1_800), [
    { start: DAY, open: 100, high: 106, low: 99, close: 105.5 },
  ]);
});

test("auto rows aim at 80 rows over the latest bars in whole ticks", () => {
  const bars = [
    { high: 180, low: 120 },
    { high: 150, low: 100 },
  ];
  assert.equal(tpoRowHeight({ kind: "auto" }, bars, 0.5), 1);
  assert.equal(tpoRowHeight({ kind: "ticks", ticksPerRow: 4 }, bars, 0.25), 1);
  assert.equal(tpoRowHeight({ kind: "auto" }, bars, null), null);
});

function frame(): IntrabarFrame {
  return {
    bars: [],
    gapBar: 20,
    halfGapBar: 10,
    width: 2_000,
    height: 400,
    toY: (price) => (120 - price) * 20,
    // One 20 px column per 30 min block.
    timeToX: (time) => ((time - DAY) / BLOCK_MS) * 20,
    formatPrice: (price) => price.toFixed(2),
  };
}

function letterX(layout: "stacked" | "expanded", letter: string): number[] {
  return tpoGeometry(
    frame(),
    [profile()],
    STYLE,
    STYLE.letterColor,
    layout
  ).flatMap((shape) =>
    shape.kind === "text" && shape.text === letter ? [shape.x] : []
  );
}

test("letters stack from the period's left edge, or sit at their time when expanded", () => {
  const texts = tpoGeometry(
    frame(),
    [profile()],
    STYLE,
    STYLE.letterColor
  ).flatMap((shape) => (shape.kind === "text" ? [shape.text] : []));
  const count = (letter: string) =>
    texts.filter((text) => text === letter).length;
  assert.deepEqual(["A", "B", "C", "D", "E"].map(count), [4, 4, 2, 1, 2]);
  // The period starts half a bar left of its first bar: x = −10; columns are 20 px.
  assert.deepEqual(letterX("stacked", "E"), [0, 0]);
  assert.deepEqual(letterX("expanded", "E"), [80, 80]);
});

test("the TPO loads block-size bars over whole periods of the window", () => {
  const bars = Array.from({ length: 96 }, (_, index) => ({
    timestamp: DAY + index * BLOCK_MS,
    open: 1,
    high: 1,
    low: 1,
    close: 1,
  }));
  const view = {
    timeframe: 1_800,
    bars,
    from: 60,
    to: 70,
    end: DAY + 96 * BLOCK_MS,
  };
  assert.deepEqual(tpoIntrabarRequest(view, STYLE, []), {
    timeframes: [1_800],
    from: DAY + 86_400_000,
    to: DAY + 2 * 86_400_000,
  });
  assert.deepEqual(tpoIntrabarRequest(view, STYLE, [300, 900]), {
    timeframes: [900],
    from: DAY + 86_400_000,
    to: DAY + 2 * 86_400_000,
  });
  assert.equal(tpoIntrabarRequest(view, STYLE, [7 * 60]), null);
});

test("on a 1m chart the latest hours show the price line where no letter reaches", () => {
  // 1m bars 10 px apart; the pane (800 px) shows the day from 16:00.
  const view: IntrabarFrame = {
    ...frame(),
    gapBar: 8,
    halfGapBar: 4,
    width: 800,
    timeToX: (time) => ((time - DAY) / 60_000 - 960) * 10,
  };
  const letters = tpoGeometry(view, [profile()], STYLE, STYLE.letterColor)
    .flatMap((shape) => (shape.kind === "text" ? [shape.x] : []))
    .filter((x) => x >= 0 && x <= view.width);
  assert.deepEqual(letters, []);

  const bars: SeriesFrame = {
    bars: [
      {
        x: 10,
        bar: { open: 104, high: 106, low: 102, close: 105 },
        prev: null,
      },
      {
        x: 20,
        bar: { open: 105, high: 107, low: 103, close: 103 },
        prev: null,
      },
    ],
    barSpace: 10,
    gapBar: 8,
    halfGapBar: 4,
    toY: (price) => 200 - price,
    height: 400,
    formatPrice: (price) => price.toFixed(2),
    textWidth: (text) => text.length * 2,
  };
  assert.deepEqual(tpoPriceLineGeometry(bars, STYLE), [
    {
      kind: "polyline",
      points: [
        { x: 10, y: 95 },
        { x: 20, y: 97 },
      ],
      color: STYLE.line.color,
      width: STYLE.line.width,
      dash: [],
    },
  ]);
  const [median] = tpoPriceLineGeometry(bars, {
    ...STYLE,
    priceSource: "hl2",
  });
  assert.ok(median?.kind === "polyline");
  assert.deepEqual(
    median.points.map(({ y }) => y),
    [96, 95]
  );
});
