import assert from "node:assert/strict";
import { test } from "node:test";
import type { Formatter } from "klinecharts";

import { chartDateFormatter } from "../navigation/dateFormats";
import {
  forecastBarBoxes,
  forecastBoundaryLabel,
  forecastIndicatorBarBoxes,
  forecastLabelPlace,
  forecastLabelShown,
  forecastStartFigures,
} from "./forecastStartOverlay";

function at(hours: number, minutes: number): number {
  return Date.UTC(2026, 11, 23, hours, minutes);
}

test("the boundary label is T0 as a time of the time axis", () => {
  const chart = (hours: "12" | "24") => ({
    getFormatter: (): Formatter => ({
      formatDate: chartDateFormatter({
        dateFormat: "yyyy-MM-dd",
        hours,
        dayOfWeek: false,
      }),
      formatBigNumber: (value) => String(value),
      formatExtendText: () => "",
    }),
    getTimezone: () => "UTC",
  });
  const origin = { time: at(14, 5) };
  assert.equal(forecastBoundaryLabel(chart("24"), origin), "Forecast · 14:05");
  assert.equal(
    forecastBoundaryLabel(chart("12"), origin),
    "Forecast · 2:05 PM"
  );
});

const LABEL = { width: 80, height: 11 };
const PANE = { width: 1000, height: 400 };

test("the boundary label moves under the legend text it would sit under", () => {
  // The symbol row's OHLC runs over the boundary at 600 px; the indicator rows end before it.
  const legend = [
    { left: 8, top: 4, right: 700, bottom: 20 },
    { left: 8, top: 22, right: 200, bottom: 38 },
  ];
  // Under the symbol row only, at the boundary's inset.
  assert.deepEqual(forecastLabelPlace(599.5, LABEL, legend, [], PANE), {
    x: 603.5,
    y: 22,
    box: { left: 603.5, top: 22, right: 683.5, bottom: 33 },
  });
  // Under both rows where the second reaches the boundary.
  assert.equal(forecastLabelPlace(150.5, LABEL, legend, [], PANE).y, 40);
  // Right of the legend, or without one, at the pane's top.
  assert.equal(forecastLabelPlace(720.5, LABEL, legend, [], PANE).y, 4);
  assert.equal(forecastLabelPlace(150.5, LABEL, [], [], PANE).y, 4);
  // A pane too low to hold it under the legend keeps it at the top.
  const low = { width: 1000, height: 50 };
  assert.equal(forecastLabelPlace(150.5, LABEL, legend, [], low).y, 4);
});

test("the boundary label stays whole inside the pane", () => {
  // The boundary scrolled out on the left: the label at the pane's left edge.
  assert.deepEqual(forecastLabelPlace(-6.5, LABEL, [], [], PANE), {
    x: 4,
    y: 4,
    box: { left: 4, top: 4, right: 84, bottom: 15 },
  });
  assert.equal(forecastLabelPlace(-900.5, LABEL, [], [], PANE).x, 4);
  // Close to the boundary at the left edge, right of it.
  assert.equal(forecastLabelPlace(0.5, LABEL, [], [], PANE).x, 4.5);
  // Too close to the right edge to fit right of the boundary: left of it.
  assert.equal(forecastLabelPlace(950.5, LABEL, [], [], PANE).x, 866.5);
  assert.equal(forecastLabelPlace(911.5, LABEL, [], [], PANE).x, 915.5);
  assert.equal(forecastLabelPlace(912.5, LABEL, [], [], PANE).x, 828.5);
  // A pane too narrow for either side: inside it, from its left edge.
  const narrow = { width: 120, height: 400 };
  assert.equal(forecastLabelPlace(60.5, LABEL, [], [], narrow).x, 36);
});

test("the boundary label keeps clear of the candles", () => {
  // Forecast candles right of the boundary up to 10 px under the pane's top.
  const forecast = [
    { left: 604, top: 10, right: 610, bottom: 120 },
    { left: 640, top: 60, right: 646, bottom: 200 },
  ];
  // Right of the boundary, under the candles it would sit on.
  assert.deepEqual(forecastLabelPlace(599.5, LABEL, [], forecast, PANE), {
    x: 603.5,
    y: 202,
    box: { left: 603.5, top: 202, right: 683.5, bottom: 213 },
  });
  // Under the legend too, on the first row clear of both.
  const legend = [{ left: 8, top: 4, right: 700, bottom: 20 }];
  const under = [{ left: 604, top: 30, right: 610, bottom: 120 }];
  assert.equal(forecastLabelPlace(599.5, LABEL, legend, under, PANE).y, 122);
  // Candles down the whole pane right of the boundary: left of it, at the top.
  const full = [{ left: 604, top: 0, right: 610, bottom: 400 }];
  assert.deepEqual(forecastLabelPlace(599.5, LABEL, [], full, PANE), {
    x: 515.5,
    y: 4,
    box: { left: 515.5, top: 4, right: 595.5, bottom: 15 },
  });
  // Candles down the whole pane on both sides: right of it, under the legend only.
  const both = [...full, { left: 560, top: 0, right: 566, bottom: 400 }];
  assert.equal(forecastLabelPlace(599.5, LABEL, legend, both, PANE).x, 603.5);
  assert.equal(forecastLabelPlace(599.5, LABEL, legend, both, PANE).y, 22);
  // A candle that ends before the label's columns leaves it at the top.
  const before = [{ left: 590, top: 0, right: 596, bottom: 400 }];
  assert.equal(forecastLabelPlace(599.5, LABEL, [], before, PANE).y, 4);
});

test("the boundary label keeps clear of the indicator bars under the candles", () => {
  // Boundary left of the pane: forecast candles from the top down to 300 px, Volume bars from
  // 330 px to the pane's bottom.
  const candles = [{ left: 0, top: 0, right: 200, bottom: 300 }];
  const volume = [{ left: 0, top: 330, right: 200, bottom: 400 }];
  // Between the candles and the Volume bars.
  assert.deepEqual(
    forecastLabelPlace(-40.5, LABEL, [], candles, PANE, volume),
    {
      x: 4,
      y: 302,
      box: { left: 4, top: 302, right: 84, bottom: 313 },
    }
  );
  // No row clear of both: clear of the candles, on the Volume bars, as without them.
  const tall = [{ left: 0, top: 0, right: 200, bottom: 320 }];
  assert.equal(forecastLabelPlace(-40.5, LABEL, [], tall, PANE, volume).y, 322);
  assert.equal(forecastLabelPlace(-40.5, LABEL, [], tall, PANE).y, 322);
});

test("the indicator bar boxes are each bar figure from its value to its base in the label's columns", () => {
  const axis = (id: string, from: number) => ({
    id,
    convertToPixel: (value: number) => 400 - value,
    getRange: () => ({
      from,
      to: 100,
      range: 100 - from,
      realFrom: from,
      realTo: 100,
      realRange: 100 - from,
      displayFrom: from,
      displayTo: 100,
      displayRange: 100 - from,
    }),
  });
  const volume = {
    visible: true,
    yAxisId: "volume_axis",
    figures: [
      { key: "ma1", type: "line" },
      { key: "volume", type: "bar", baseValue: 0 },
    ],
    result: [
      { volume: 30 },
      { volume: 50, ma1: 40 },
      {},
      { volume: 0 },
      { volume: 10 },
    ],
  };
  const toX = (index: number) => 100 + index * 10;
  const columns = { left: 112, right: 131 };
  // Bars 1 to 3 come within the clearance of 112 to 131; bar 2 has no value; a zero bar is flat.
  assert.deepEqual(
    forecastIndicatorBarBoxes(
      [volume],
      [axis("volume_axis", 0)],
      0,
      5,
      columns,
      toX,
      3
    ),
    [
      { left: 107, top: 350, right: 113, bottom: 400 },
      { left: 127, top: 400, right: 133, bottom: 400 },
    ]
  );
  // A bar figure without a base starts at the bottom of its axis; a tiny bar is 1 px high.
  const histogram = {
    ...volume,
    figures: [{ key: "volume", type: "rect" }],
    result: [{}, { volume: 20.5 }],
  };
  assert.deepEqual(
    forecastIndicatorBarBoxes(
      [histogram],
      [axis("volume_axis", 20)],
      0,
      5,
      columns,
      toX,
      3
    ),
    [{ left: 107, top: 379.5, right: 113, bottom: 380.5 }]
  );
  // Hidden, on an axis the pane does not have, or with no bar figure: none.
  const none = (indicator: typeof volume) =>
    forecastIndicatorBarBoxes(
      [indicator],
      [axis("volume_axis", 0)],
      0,
      5,
      columns,
      toX,
      3
    );
  assert.deepEqual(none({ ...volume, visible: false }), []);
  assert.deepEqual(none({ ...volume, yAxisId: "other" }), []);
  assert.deepEqual(
    none({ ...volume, figures: [{ key: "ma1", type: "line" }] }),
    []
  );
});

test("the boundary is labelled while it is not right of the pane", () => {
  assert.equal(forecastLabelShown(-40.5, 1000), true);
  assert.equal(forecastLabelShown(999.5, 1000), true);
  assert.equal(forecastLabelShown(1000.5, 1000), false);
});

test("the candle boxes are each bar's high to low in the label's columns", () => {
  const bars = [
    { high: 12, low: 10 },
    { high: 14, low: 11 },
    { high: Number.NaN, low: 9 },
    { high: 13, low: 12 },
    { high: 15, low: 13 },
  ];
  const toX = (index: number) => 100 + index * 10;
  const toY = (price: number) => 400 - price * 10;
  // Bars 1 to 3 come within the clearance of 112 to 131; bar 2 has no high.
  assert.deepEqual(
    forecastBarBoxes(bars, 0, 5, { left: 112, right: 131 }, toX, toY, 3),
    [
      { left: 107, top: 260, right: 113, bottom: 290 },
      { left: 127, top: 270, right: 133, bottom: 280 },
    ]
  );
  // An inverted price axis: the same boxes.
  const inverted = (price: number) => price * 10;
  assert.deepEqual(
    forecastBarBoxes(bars, 0, 5, { left: 112, right: 131 }, toX, inverted, 3),
    [
      { left: 107, top: 110, right: 113, bottom: 140 },
      { left: 127, top: 120, right: 133, bottom: 130 },
    ]
  );
  // Only the visible range, clipped to the bars.
  assert.equal(
    forecastBarBoxes(bars, 4, 9, { left: 0, right: 1000 }, toX, toY, 3).length,
    1
  );
});

test("the start mark runs down the whole pane at its column, its label at its place, and takes no event", () => {
  const figures = forecastStartFigures({
    column: 599,
    height: 400,
    text: "Forecast · 14:05",
    place: { x: 603.5, y: 4 },
    boundary: "#2962ff",
    label: "#2962ff",
    fontFamily: "Inter",
  });
  assert.equal(figures.length, 2);
  assert.ok(figures.every((figure) => figure.ignoreEvent === true));
  const [line, label] = figures;
  assert.deepEqual(line?.attrs, {
    coordinates: [
      { x: 599, y: 0 },
      { x: 599, y: 400 },
    ],
  });
  assert.deepEqual(label?.attrs, {
    x: 603.5,
    y: 4,
    text: "Forecast · 14:05",
    align: "left",
    baseline: "top",
  });
});

test("the start mark without a label place is its boundary only", () => {
  const figures = forecastStartFigures({
    column: 1003,
    height: 400,
    text: "Forecast · 14:05",
    place: null,
    boundary: "#2962ff",
    label: "#2962ff",
    fontFamily: "Inter",
  });
  assert.deepEqual(
    figures.map((figure) => figure.type),
    ["line"]
  );
});
