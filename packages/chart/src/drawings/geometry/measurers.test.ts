import assert from "node:assert/strict";
import { test } from "node:test";

import { themeColor } from "../../display/chartColor";
import { DRAWING_DEFAULTS } from "../drawingDefaults";
import type { DrawingPrimitive } from "../figures";
import type { RangeProperties, RangeTool } from "../types";
import {
  MEASURE_STATS,
  measureColors,
  rangeColors,
  rangeLabelRows,
  rangeMeasures,
  rangePrimitives,
  rangeVolume,
  textBoxPrimitives,
} from "./measurers";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const PANE = { width: 800, height: 400 };
const MEASURE = (text: string) => text.length * 7;

function bars(volumes: readonly number[]) {
  return volumes.map((volume, index) => ({
    timestamp: T0 + index * MINUTE,
    volume,
  }));
}

function texts(primitives: readonly DrawingPrimitive[]): string[] {
  return primitives.flatMap((item) =>
    item.kind === "text" ? [item.text] : []
  );
}

function find(primitives: readonly DrawingPrimitive[], key: string) {
  return primitives.find((item) => item.key === key);
}

function rangeOf(
  tool: RangeTool,
  change: Partial<RangeProperties> = {}
): RangeProperties {
  return { ...DRAWING_DEFAULTS.range(tool), ...change };
}

test("the date and price range label shows the change, percent, ticks, bars, time and volume", () => {
  const measures = rangeMeasures({
    from: { timestamp: T0, value: 200 },
    to: { timestamp: T0 + 90 * MINUTE, value: 212.5 },
    bars: 90,
    volume: 1_250,
    tickSize: 0.01,
  });
  assert.equal(measures.ticks, 1_250);
  assert.equal(measures.duration, 90 * MINUTE);
  assert.deepEqual(
    rangeLabelRows(
      DRAWING_DEFAULTS.range("dateAndPriceRange").stats,
      measures,
      (price) => price.toFixed(2)
    ),
    ["12.50 (6.25%) 1250", "90 bars, 1h 30m", "Vol 1.25 K"]
  );
});

test("without a tick size the tick stat is left out; a falling range is negative", () => {
  const measures = rangeMeasures({
    from: { timestamp: T0, value: 100 },
    to: { timestamp: T0 + 5 * MINUTE, value: 95 },
    bars: 5,
    volume: null,
    tickSize: null,
  });
  assert.deepEqual(
    rangeLabelRows(MEASURE_STATS, measures, (price) => price.toFixed(1)),
    ["-5.0 (-5.00%)", "5 bars, 5m"]
  );
  // Only the price stats of a price range, each one alone too.
  assert.deepEqual(
    rangeLabelRows(
      { ...DRAWING_DEFAULTS.range("priceRange").stats, priceRange: false },
      measures,
      String
    ),
    ["-5.00%"]
  );
});

test("the range volume sums the bars opening between the two times, in either order", () => {
  const list = bars([10, 20, 30, 40]);
  assert.equal(rangeVolume(list, T0 + MINUTE, T0 + 2 * MINUTE), 50);
  assert.equal(rangeVolume(list, T0 + 3 * MINUTE, T0), 100);
  assert.equal(rangeVolume(list, T0 + 10 * MINUTE, T0 + 12 * MINUTE), null);
});

test("a price range shades between its prices; Extend stretches it across the pane", () => {
  const a = { x: 100, y: 300 };
  const b = { x: 200, y: 100 };
  const draw = (extend: boolean) =>
    rangePrimitives({
      tool: "priceRange",
      properties: rangeOf("priceRange", { extend }),
      colors: rangeColors(rangeOf("priceRange")),
      a,
      b,
      box: PANE,
      rows: ["10"],
      measure: MEASURE,
    });
  const area = find(draw(false), "area");
  assert.ok(area?.kind === "polygon");
  assert.deepEqual(area.points, [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
    { x: 200, y: 300 },
    { x: 100, y: 300 },
  ]);
  const wide = find(draw(true), "area");
  assert.ok(wide?.kind === "polygon");
  assert.deepEqual(
    wide.points.map(({ x }) => x),
    [0, PANE.width, PANE.width, 0]
  );
  // The vertical arrow goes up the middle, with no horizontal one; the label is above.
  const primitives = draw(false);
  const arrow = find(primitives, "arrow:price");
  assert.ok(arrow?.kind === "segment");
  assert.deepEqual(
    [arrow.from, arrow.to],
    [
      { x: 150, y: 300 },
      { x: 150, y: 100 },
    ]
  );
  assert.equal(find(primitives, "arrow:time"), undefined);
  const label = find(primitives, "label:0");
  assert.ok(label?.kind === "text");
  assert.ok(label.at.y < 100);
});

test("a date range spans the pane's height with Extend and puts its label below", () => {
  const primitives = rangePrimitives({
    tool: "dateRange",
    properties: rangeOf("dateRange", { extend: true }),
    colors: rangeColors(rangeOf("dateRange")),
    a: { x: 300, y: 50 },
    b: { x: 100, y: 120 },
    box: PANE,
    rows: ["3 bars"],
    measure: MEASURE,
  });
  const area = find(primitives, "area");
  assert.ok(area?.kind === "polygon");
  assert.deepEqual(
    area.points.map(({ y }) => y),
    [0, 0, PANE.height, PANE.height]
  );
  assert.equal(find(primitives, "arrow:price"), undefined);
  assert.ok(find(primitives, "arrow:time"));
  const label = find(primitives, "label:0");
  assert.ok(label?.kind === "text" && label.at.y > PANE.height - 40);
});

test("a range draws its custom text only while it is on, and its border only with Border", () => {
  const base = rangeOf("dateAndPriceRange");
  const draw = (properties: RangeProperties) =>
    rangePrimitives({
      tool: "dateAndPriceRange",
      properties,
      colors: rangeColors(properties),
      a: { x: 100, y: 100 },
      b: { x: 200, y: 200 },
      box: PANE,
      rows: [],
      measure: MEASURE,
    });
  const hidden = draw({
    ...base,
    customText: { ...base.customText, content: "note" },
  });
  assert.deepEqual(texts(hidden), []);
  const shown = draw({
    ...base,
    border: { visible: true, width: 3 },
    customText: { ...base.customText, content: "note", visible: true },
  });
  assert.deepEqual(texts(shown), ["note"]);
  const area = find(shown, "area");
  assert.ok(area?.kind === "polygon");
  assert.equal(area.border?.width, 3);
  const plain = find(hidden, "area");
  assert.ok(plain?.kind === "polygon");
  assert.equal(plain.border, null);
});

test("the measure is drawn in the long token rising and the short token falling", () => {
  assert.deepEqual(measureColors(true).stroke.color, themeColor("long"));
  assert.deepEqual(measureColors(false).fill.color, themeColor("short", 0.2));
});

test("a text box stays inside the pane and stacks its rows", () => {
  const primitives = textBoxPrimitives({
    key: "box",
    rows: ["first", "", "second row"],
    at: { x: 5, y: 10 },
    placement: "above",
    style: {
      color: themeColor("foreground"),
      size: 10,
      bold: false,
      italic: false,
    },
    background: { visible: true, color: themeColor("background") },
    border: null,
    box: PANE,
    measure: MEASURE,
  });
  const box = find(primitives, "box:box");
  assert.ok(box?.kind === "polygon");
  assert.deepEqual(box.points[0], { x: 0, y: 0 });
  assert.deepEqual(texts(primitives), ["first", "second row"]);
  const [first, second] = primitives.filter((item) => item.kind === "text");
  assert.ok(first?.kind === "text" && second?.kind === "text");
  assert.equal(second.at.y - first.at.y, 14);
});
