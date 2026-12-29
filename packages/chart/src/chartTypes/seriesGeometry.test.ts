import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { paletteColor } from "../display/chartColor";
import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import { mainSeriesCalc, mainSeriesFrameBars } from "../indicators/mainSeries";
import type { ChartTypeStyles } from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import {
  areaGeometry,
  barsGeometry,
  baselineGeometry,
  baselineRuns,
  columnsGeometry,
  highLowGeometry,
  hlcAreaGeometry,
  lineGeometry,
  lineWithMarkersGeometry,
  seriesGeometry,
  stepLineGeometry,
  stepLinePoints,
  volumeCandlesGeometry,
  type SeriesBar,
  type SeriesFrame,
  type SeriesPrimitive,
} from "./seriesGeometry";

const UP = paletteColor("#00ff00");
const DOWN = paletteColor("#ff0000");
const LINE = paletteColor("#0000ff");

/**
 * A pane 100 px high where price p is at y = 100 - p; bars 10 px apart from x = 10; a text is
 * 2 px wide per character.
 */
function frame(
  bars: readonly SeriesBar[],
  gapBar: number = 8,
  formatPrice: (price: number) => string = (price) => price.toFixed(1)
): SeriesFrame {
  return {
    bars: bars.map((bar, index) => ({
      x: 10 + 10 * index,
      bar,
      prev: bars[index - 1] ?? null,
    })),
    barSpace: 10,
    gapBar,
    halfGapBar: gapBar / 2,
    toY: (price) => 100 - price,
    height: 100,
    formatPrice,
    textWidth: (text) => text.length * 2,
  };
}

function ohlc(
  open: number,
  high: number,
  low: number,
  close: number,
  volume?: number
): SeriesBar {
  return volume === undefined
    ? { open, high, low, close }
    : { open, high, low, close, volume };
}

type Rect = Extract<SeriesPrimitive, { kind: "rect" }>;

function rects(shapes: readonly SeriesPrimitive[]): Rect[] {
  return shapes.flatMap((shape) => (shape.kind === "rect" ? [shape] : []));
}

function kinds(shapes: readonly SeriesPrimitive[]): string[] {
  return shapes.map((shape) => shape.kind);
}

function fills(shapes: readonly SeriesPrimitive[]): (ChartColor | null)[] {
  return rects(shapes).map((shape) => shape.fill);
}

const RISING = ohlc(40, 60, 30, 50);
const FALLING = ohlc(50, 55, 35, 45);

test("thin bars: a 1 px high-low line, the open tick left and the close tick right", () => {
  const shapes = barsGeometry(frame([RISING, FALLING]), {
    colorByPreviousClose: false,
    hlcBars: false,
    thinBars: true,
    up: UP,
    down: DOWN,
  });
  const [line, open, close, ...rest] = rects(shapes);
  assert.deepEqual(line, {
    kind: "rect",
    x: 10,
    y: 40,
    width: 1,
    height: 30,
    fill: UP,
    stroke: null,
  });
  assert.deepEqual(
    [open?.x, open?.width, open?.y, open?.height],
    [6, 4, 60, 1]
  );
  assert.deepEqual(
    [close?.x, close?.width, close?.y, close?.height],
    [11, 3, 50, 1]
  );
  // The second bar closes below its open.
  assert.deepEqual(
    rest.map((shape) => shape.fill),
    [DOWN, DOWN, DOWN]
  );
});

test("HLC bars have no open tick; normal bars are as thick as klinecharts' OHLC bars", () => {
  const style = {
    colorByPreviousClose: false,
    hlcBars: true,
    thinBars: true,
    up: UP,
    down: DOWN,
  };
  const hlc = rects(barsGeometry(frame([RISING]), style));
  assert.equal(hlc.length, 2);
  assert.ok((hlc[1]?.x ?? 0) > 10, "the remaining tick is the close tick");

  const thick = rects(
    barsGeometry(frame([RISING], 20), {
      ...style,
      hlcBars: false,
      thinBars: false,
    })
  );
  // round(20 × 0.2) = 4 px, centred on the bar.
  assert.deepEqual([thick[0]?.x, thick[0]?.width], [8, 4]);
  assert.deepEqual([thick[1]?.height, thick[2]?.height], [4, 4]);
});

test("bars coloured by the previous close", () => {
  const shapes = barsGeometry(
    frame([ohlc(10, 12, 9, 11), ohlc(12, 13, 10, 11), ohlc(12, 13, 9, 10)]),
    {
      colorByPreviousClose: true,
      hlcBars: true,
      thinBars: true,
      up: UP,
      down: DOWN,
    }
  );
  // Close 11 = previous close 11 is up although it is below its open; 10 < 11 is down.
  assert.deepEqual(fills(shapes), [UP, UP, UP, UP, DOWN, DOWN]);
});

test("volume candles: body width is the share of the largest visible volume, at least 1 px", () => {
  const shapes = volumeCandlesGeometry(
    frame([
      ohlc(40, 60, 30, 50, 200),
      ohlc(50, 55, 35, 45, 100),
      ohlc(45, 50, 40, 48, 0),
    ]),
    DEFAULT_CHART_TYPE_STYLES.volume_candles
  );
  // Bodies have a border; wicks do not.
  const bodies = rects(shapes).filter((shape) => shape.stroke !== null);
  assert.deepEqual(
    bodies.map((shape) => [shape.x, shape.width]),
    [
      [6, 8],
      [18, 4],
      [29.5, 1],
    ]
  );
  // The wick is drawn above and below the body, never through it.
  const wicks = rects(shapes).filter((shape) => shape.stroke === null);
  assert.deepEqual(
    wicks.slice(0, 2).map((shape) => [shape.y, shape.height]),
    [
      [40, 10],
      [60, 10],
    ]
  );
});

test("step line: horizontal to the next bar, then vertical to its value", () => {
  assert.deepEqual(
    stepLinePoints([
      { x: 0, y: 10 },
      { x: 10, y: 20 },
      { x: 20, y: 15 },
    ]),
    [
      { x: 0, y: 10 },
      { x: 10, y: 10 },
      { x: 10, y: 20 },
      { x: 20, y: 20 },
      { x: 20, y: 15 },
    ]
  );
  const [line] = stepLineGeometry(frame([RISING, FALLING]), {
    priceSource: "close",
    line: { color: LINE, width: 2 },
    lineStyle: "dashed",
  });
  assert.ok(line?.kind === "polyline");
  assert.deepEqual(line.points, [
    { x: 10, y: 50 },
    { x: 20, y: 50 },
    { x: 20, y: 55 },
  ]);
  assert.deepEqual(line.dash, [4, 4]);
});

test("line with markers: the line and one dot per bar at its price source value", () => {
  const style = {
    priceSource: "hl2",
    line: { color: LINE, width: 2 },
    lineStyle: "solid",
  } as const;
  const shapes = lineWithMarkersGeometry(frame([RISING, FALLING]), style);
  assert.deepEqual(kinds(shapes), ["polyline", "circle", "circle"]);
  assert.deepEqual(
    shapes.flatMap((shape) =>
      shape.kind === "circle" ? [[shape.x, shape.y, shape.fill]] : []
    ),
    [
      [10, 55, LINE],
      [20, 55, LINE],
    ]
  );
  const [plain] = lineGeometry(frame([RISING, FALLING]), style);
  assert.ok(plain?.kind === "polyline");
  assert.deepEqual(plain.dash, []);
});

test("HLC area: two filled bands (high to close, close to low) under three lines", () => {
  const style = DEFAULT_CHART_TYPE_STYLES.hlc_area;
  const shapes = hlcAreaGeometry(frame([RISING, FALLING]), style);
  assert.deepEqual(kinds(shapes), [
    "polygon",
    "polygon",
    "polyline",
    "polyline",
    "polyline",
  ]);
  const [upper, lower] = shapes;
  assert.ok(upper?.kind === "polygon" && lower?.kind === "polygon");
  // High 60, 55 forward, then close 45, 50 back.
  assert.deepEqual(upper.points, [
    { x: 10, y: 40 },
    { x: 20, y: 45 },
    { x: 20, y: 55 },
    { x: 10, y: 50 },
  ]);
  assert.deepEqual(upper.fill, { kind: "solid", color: style.fillHighClose });
  // Close forward, then low 35, 30 back.
  assert.deepEqual(lower.points, [
    { x: 10, y: 50 },
    { x: 20, y: 55 },
    { x: 20, y: 65 },
    { x: 10, y: 70 },
  ]);
  assert.deepEqual(lower.fill, { kind: "solid", color: style.fillCloseLow });
});

test("baseline: split at the 50 % level with the crossing point interpolated", () => {
  const style = DEFAULT_CHART_TYPE_STYLES.baseline;
  // Closes 60 then 40: y 40 (above the base at y 50) then y 60 (below it).
  const shapes = baselineGeometry(
    frame([ohlc(55, 62, 50, 60), ohlc(58, 60, 38, 40)]),
    style
  );
  const [topFill, bottomFill, topLine, bottomLine] = shapes;
  assert.ok(topLine?.kind === "polyline" && bottomLine?.kind === "polyline");
  assert.deepEqual(topLine.points, [
    { x: 10, y: 40 },
    { x: 15, y: 50 },
  ]);
  assert.deepEqual(bottomLine.points, [
    { x: 15, y: 50 },
    { x: 20, y: 60 },
  ]);
  assert.equal(topLine.color, style.topLine.color);
  assert.equal(bottomLine.color, style.bottomLine.color);
  assert.ok(topFill?.kind === "polygon" && bottomFill?.kind === "polygon");
  assert.deepEqual(topFill.fill, { kind: "solid", color: style.topFill });
  assert.deepEqual(bottomFill.fill, { kind: "solid", color: style.bottomFill });
  // Each fill is closed along the base.
  assert.deepEqual(topFill.points.slice(-2), [
    { x: 15, y: 50 },
    { x: 10, y: 50 },
  ]);

  // At 25 % the base is lower: both points are above it, one run.
  const lower = baselineRuns(
    [
      { x: 0, y: 40 },
      { x: 10, y: 60 },
    ],
    75
  );
  assert.deepEqual(
    lower.map((run) => run.side),
    ["top"]
  );
});

test("columns from the pane bottom, coloured by the previous value or by close against open", () => {
  const bars = [ohlc(11, 12, 9, 10), ohlc(13, 14, 11, 12), ohlc(10, 12, 9, 11)];
  const byPrevious = rects(
    columnsGeometry(frame(bars), {
      priceSource: "close",
      colorByPreviousClose: true,
      up: UP,
      down: DOWN,
    })
  );
  // First: no previous bar, close 10 < open 11 (down); 12 >= 10 up; 11 < 12 down.
  assert.deepEqual(
    byPrevious.map((shape) => shape.fill),
    [DOWN, UP, DOWN]
  );
  assert.deepEqual(
    [byPrevious[1]?.y, byPrevious[1]?.height, byPrevious[1]?.width],
    [88, 12, 8]
  );
  const byOpen = rects(
    columnsGeometry(frame(bars), {
      priceSource: "close",
      colorByPreviousClose: false,
      up: UP,
      down: DOWN,
    })
  );
  assert.deepEqual(
    byOpen.map((shape) => shape.fill),
    [DOWN, DOWN, UP]
  );
});

test("high-low: a rectangle from low to high with the high above and the low below", () => {
  const style = DEFAULT_CHART_TYPE_STYLES.high_low;
  const shapes = highLowGeometry(frame([RISING]), style);
  assert.deepEqual(shapes, [
    {
      kind: "rect",
      x: 6,
      y: 40,
      width: 8,
      height: 30,
      fill: style.body,
      stroke: style.borders.color,
    },
    {
      kind: "text",
      x: 10,
      y: 38,
      text: "60.0",
      color: style.labels.color,
      baseline: "bottom",
    },
    {
      kind: "text",
      x: 10,
      y: 72,
      text: "30.0",
      color: style.labels.color,
      baseline: "top",
    },
  ]);
  const plain = highLowGeometry(frame([RISING]), {
    ...style,
    borders: { ...style.borders, visible: false },
    labels: { ...style.labels, visible: false },
  });
  assert.deepEqual(kinds(plain), ["rect"]);
  assert.equal(rects(plain)[0]?.stroke, null);
});

test("high-low: a label wider than its bar's room is not drawn, so neighbouring labels never overlap", () => {
  const style = DEFAULT_CHART_TYPE_STYLES.high_low;
  const labels = (shapes: readonly SeriesPrimitive[]) =>
    shapes.flatMap((shape) =>
      shape.kind === "text" ? [[shape.text, shape.baseline]] : []
    );
  // Three decimals: "60.000" is 12 px, more than the 10 px bar space less the 2 px gap.
  const zoomedOut = highLowGeometry(
    frame([RISING, FALLING], 8, (price) => price.toFixed(3)),
    style
  );
  assert.deepEqual(kinds(zoomedOut), ["rect", "rect"]);
  // Each label on its own: the high "100.0" (10 px) does not fit, the low "30.0" (8 px) does.
  const wideHigh = highLowGeometry(frame([ohlc(40, 100, 30, 50)]), style);
  assert.deepEqual(labels(wideHigh), [["30.0", "top"]]);
});

test("area by an averaged source fills down to the pane bottom with the top-to-bottom gradient", () => {
  const style = {
    ...DEFAULT_CHART_TYPE_STYLES.area,
    priceSource: "ohlc4",
  } as const;
  const [fill, line] = areaGeometry(frame([RISING, FALLING]), style);
  assert.ok(fill?.kind === "polygon" && line?.kind === "polyline");
  // ohlc4: (40 + 60 + 30 + 50) / 4 = 45 and (50 + 55 + 35 + 45) / 4 = 46.25.
  assert.deepEqual(line.points, [
    { x: 10, y: 55 },
    { x: 20, y: 53.75 },
  ]);
  assert.deepEqual(fill.points.slice(-2), [
    { x: 20, y: 100 },
    { x: 10, y: 100 },
  ]);
  assert.deepEqual(fill.fill, {
    kind: "gradient",
    top: style.fillTop,
    bottom: style.fillBottom,
    fromY: 53.75,
    toY: 100,
  });
});

test("the bars type uses its own colours and thin bars; native and painter types have no shapes", () => {
  const styles: ChartTypeStyles = {
    ...DEFAULT_CHART_TYPE_STYLES,
    bars: {
      colorByPreviousClose: false,
      hlcBars: false,
      thinBars: true,
      up: UP,
      down: DOWN,
    },
  };
  const shapes = seriesGeometry("bars", styles, frame([RISING, FALLING]));
  assert.deepEqual(fills(shapes), [UP, UP, UP, DOWN, DOWN, DOWN]);
  assert.equal(rects(shapes)[0]?.width, 1);
  // Native and painter types have no shapes here.
  assert.deepEqual(seriesGeometry("candles", styles, frame([RISING])), []);
  assert.deepEqual(seriesGeometry("kagi", styles, frame([RISING])), []);
});

function kline(
  open: number,
  high: number,
  low: number,
  close: number
): KLineData {
  return { timestamp: 0, open, high, low, close };
}

test("the main series computes hlc3 from the bar: no loader field is needed", () => {
  const bar = kline(10, 16, 8, 13);
  assert.equal("hlc3" in bar, false);
  const styles: ChartTypeStyles = {
    ...DEFAULT_CHART_TYPE_STYLES,
    line: { ...DEFAULT_CHART_TYPE_STYLES.line, priceSource: "hlc3" },
  };
  const rows = mainSeriesCalc({ chartType: "line", styles })([bar]);
  assert.deepEqual(rows, [{ high: (16 + 8 + 13) / 3, low: (16 + 8 + 13) / 3 }]);
});

test("the main series spans high to low for bar types and sets no range for native types", () => {
  const bars = [kline(10, 16, 8, 13), kline(13, 15, 12, 14)];
  assert.deepEqual(
    mainSeriesCalc({
      chartType: "high_low",
      styles: DEFAULT_CHART_TYPE_STYLES,
    })(bars),
    [
      { high: 16, low: 8 },
      { high: 15, low: 12 },
    ]
  );
  // Close on the native line: the bars set the range, the main series adds nothing.
  assert.deepEqual(
    mainSeriesCalc({ chartType: "line", styles: DEFAULT_CHART_TYPE_STYLES })(
      bars
    ),
    []
  );
  assert.deepEqual(
    mainSeriesCalc({ chartType: "candles", styles: DEFAULT_CHART_TYPE_STYLES })(
      bars
    ),
    []
  );
});

test("the frame takes the visible bars and one more on each side, each with its previous bar", () => {
  const bars = [1, 2, 3, 4, 5, 6].map((close) =>
    kline(close, close, close, close)
  );
  const frameBars = mainSeriesFrameBars(bars, 2, 4, (index) => index * 10);
  assert.deepEqual(
    frameBars.map(({ x, bar, prev }) => [x, bar.close, prev?.close ?? null]),
    [
      [10, 2, 1],
      [20, 3, 2],
      [30, 4, 3],
      [40, 5, 4],
    ]
  );
  assert.deepEqual(
    mainSeriesFrameBars(bars, 0, 1, (index) => index).map(({ prev }) => prev),
    [null, bars[0]]
  );
});
