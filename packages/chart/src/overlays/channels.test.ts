import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedOverlays,
  type Coordinate,
  type KLineData,
  type OverlayFigure,
  type Point,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  regressionChannel,
  type ChannelSectionTool,
} from "../drawings/geometry/channels";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import { CHANNEL_FIELD_TABLES } from "../drawings/settings/channelsFields";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import type { Drawing, DrawingTool } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  alignPointTime,
  CHANNEL_OVERLAY_NAMES,
  channelFigures,
  parallelChannelFigures,
  regressionTrendFigures,
  THIRD_POINT_TIME_SOURCE,
} from "./channels";
import {
  ROTATED_TEXT_FIGURE,
  type DrawingFigureChart,
  type DrawingFigureOverlay,
  type DrawingFigureParams,
} from "./lines";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";
const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 400, height: 300 };
const FINISHED = -1;

function fakeChart(data: KLineData[] = []): DrawingFigureChart {
  return {
    getDom: () => null,
    getSymbol: () => ({
      ticker: SYMBOL,
      pricePrecision: 2,
      volumePrecision: 0,
    }),
    getThousandsSeparator: () => ({
      sign: ",",
      format: (value) => String(value),
    }),
    getDecimalFold: () => ({ threshold: 3, format: (value) => String(value) }),
    getFormatter: () => ({
      formatDate: ({ timestamp }) => String(timestamp),
      formatBigNumber: (value) => String(value),
      formatExtendText: () => "",
    }),
    getTimezone: () => "UTC",
    getPeriod: () => ({ type: "minute", span: 1 }),
    getDataList: () => data,
  };
}

function figureParams(
  chart: DrawingFigureChart,
  overlay: DrawingFigureOverlay,
  coordinates: Coordinate[],
  axes = true
): DrawingFigureParams {
  return {
    chart,
    overlay,
    coordinates,
    bounding: BOX,
    xAxis: axes
      ? {
          convertFromPixel: (pixel) => Math.round(pixel / 10),
          convertTimestampToPixel: (timestamp) =>
            ((timestamp - T0) / MINUTE) * 10,
        }
      : null,
    yAxis: axes
      ? { isFromZero: () => true, convertToPixel: (value) => 250 - value }
      : null,
    theme: DEFAULT_CHART_THEME,
    measure: (text, style) => text.length * style.size * 0.6,
  };
}

const POINTS = [
  { timestamp: T0 + MINUTE, value: 3 },
  { timestamp: T0 + 4 * MINUTE, value: 4 },
  { timestamp: T0 + 2 * MINUTE, value: 1 },
];
const PIXELS = [
  { x: 100, y: 200 },
  { x: 300, y: 100 },
  { x: 200, y: 250 },
];

function drawingOf(
  tool: DrawingTool,
  properties: JsonValue | null = null
): Drawing {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  const count = rule.kind === "fixed" ? rule.count : rule.min;
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    POINTS.slice(0, count)
  );
  assert.ok(created, `a ${tool} is created`);
  if (properties === null) {
    return created;
  }
  const edited = drawingWithProperties(created, properties);
  assert.ok(edited, "the properties decode");
  return edited;
}

function savedOverlay(
  drawing: Drawing,
  selected = false
): DrawingFigureOverlay {
  return {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  };
}

function keysOf(figures: readonly OverlayFigure[]): (string | undefined)[] {
  return figures.map(({ key }) => key);
}

// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

test("every CHANNELS template is registered under the name the tool table gives", () => {
  const overlays = getSupportedOverlays();
  const tools: readonly ChannelSectionTool[] = [
    "parallelChannel",
    "regressionTrend",
    "flatTopBottom",
    "disjointChannel",
  ];
  tools.forEach((tool) => {
    assert.equal(
      CHANNEL_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(CHANNEL_OVERLAY_NAMES[tool]));
  });
});

// ---------------------------------------------------------------------------------------------
// Parallel channel
// ---------------------------------------------------------------------------------------------

test("a parallel channel being drawn draws the defaults; selected it shows its width handle", () => {
  const chart = fakeChart();
  const drawing = figureParams(
    chart,
    { points: POINTS, currentStep: 3, extendData: undefined },
    PIXELS
  );
  assert.deepEqual(keysOf(parallelChannelFigures(drawing)), [
    "fill",
    "line:base",
    "line:parallel",
    "line:middle",
  ]);
  const selected = parallelChannelFigures(
    figureParams(
      chart,
      savedOverlay(drawingOf("parallelChannel"), true),
      PIXELS
    )
  );
  assert.deepEqual(keysOf(selected).slice(4), [
    "handle:width",
    "handle:width:dot",
    "selection:0",
    "selection:1",
    "selection:2",
  ]);
  const handle = selected.find(({ key }) => key === "handle:width");
  assert.deepEqual(handle?.attrs, { x: 200, y: 250, r: 8 });
});

test("a saved parallel channel draws its label along the base line", () => {
  const defaults = DRAWING_DEFAULTS.parallelChannel();
  const drawing = drawingOf("parallelChannel", {
    ...defaults,
    label: { ...defaults.label, visible: true, content: "Range" },
  });
  const figures = parallelChannelFigures(
    figureParams(fakeChart(), savedOverlay(drawing), PIXELS)
  );
  const label = figures.find(({ key }) => key === "label");
  assert.equal(label?.type, ROTATED_TEXT_FIGURE);
  assert.equal(label?.ignoreEvent, true);
});

// ---------------------------------------------------------------------------------------------
// Regression trend
// ---------------------------------------------------------------------------------------------

function bar(index: number, close: number): KLineData {
  return {
    timestamp: T0 + index * MINUTE,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 10,
  };
}

const BARS = [
  bar(0, 50),
  bar(1, 1),
  bar(2, 2),
  bar(3, 4),
  bar(4, 5),
  bar(5, -30),
];

test("the regression trend is computed from the chart's bars between its points", () => {
  const chart = fakeChart(BARS);
  const figures = regressionTrendFigures(
    figureParams(chart, savedOverlay(drawingOf("regressionTrend")), PIXELS)
  );
  assert.deepEqual(keysOf(figures), [
    "fill",
    "line:base",
    "line:upper",
    "line:lower",
    "pearsons_r",
  ]);
  // From the first to the last bar between the points (bars 1 to 4); the values are checked
  // against the hand-computed fixture in `drawings/geometry/channels.test.ts`.
  const base = JSON.stringify(
    figures.find(({ key }) => key === "line:base")?.attrs
  );
  assert.ok(base.includes('"x":10,') && base.includes('"x":40,'));
  const label = figures.find(({ key }) => key === "pearsons_r");
  const attrs = label?.attrs;
  assert.ok(attrs !== undefined && JSON.stringify(attrs).includes('"0.9899"'));
});

test("the regression trend's handles sit on the ends of its base line, not at its points' prices", () => {
  const chart = fakeChart(BARS);
  const drawing = drawingOf("regressionTrend");
  const channel = regressionChannel(
    BARS,
    T0 + MINUTE,
    T0 + 4 * MINUTE,
    DRAWING_DEFAULTS.regressionTrend().inputs
  );
  assert.ok(channel !== null);
  // Bars 1 and 4 on the test axes (10 px a minute, y = 250 - price); the points' own
  // prices (pixels (100, 200) and (300, 100)) are not used.
  const left = { x: 10, y: 250 - channel.base.start };
  const right = { x: 40, y: 250 - channel.base.end };

  const selected = regressionTrendFigures(
    figureParams(chart, savedOverlay(drawing, true), PIXELS)
  );
  assert.deepEqual(keysOf(selected), [
    "fill",
    "line:base",
    "line:upper",
    "line:lower",
    "pearsons_r",
    "handle:left",
    "handle:left:dot",
    "handle:right",
    "handle:right:dot",
  ]);
  assert.deepEqual(selected.find(({ key }) => key === "line:base")?.attrs, {
    coordinates: [left, right],
  });
  assert.deepEqual(selected.find(({ key }) => key === "handle:left")?.attrs, {
    ...left,
    r: 8,
  });
  assert.deepEqual(selected.find(({ key }) => key === "handle:right")?.attrs, {
    ...right,
    r: 8,
  });

  // Hovered and while it is drawn the handles show too; otherwise none.
  const hovered = regressionTrendFigures(
    figureParams(
      chart,
      {
        points: drawing.points,
        currentStep: FINISHED,
        extendData: {
          ...drawingOverlayData(drawing),
          selected: false,
          hovered: true,
        },
      },
      PIXELS
    )
  );
  assert.deepEqual(keysOf(hovered).slice(5), [
    "handle:left",
    "handle:left:dot",
    "handle:right",
    "handle:right:dot",
  ]);
  const drawn = regressionTrendFigures(
    figureParams(
      chart,
      { points: drawing.points, currentStep: 2, extendData: undefined },
      PIXELS
    )
  );
  assert.deepEqual(keysOf(drawn).slice(5), [
    "handle:left",
    "handle:left:dot",
    "handle:right",
    "handle:right:dot",
  ]);
  const idle = regressionTrendFigures(
    figureParams(chart, savedOverlay(drawing), PIXELS)
  );
  assert.equal(
    keysOf(idle).some((key) => key?.startsWith("handle:") === true),
    false
  );
});

test("the regression trend draws nothing without bars or axes, but keeps its selection marks", () => {
  const drawing = drawingOf("regressionTrend");
  assert.deepEqual(
    regressionTrendFigures(
      figureParams(fakeChart([bar(1, 1)]), savedOverlay(drawing), PIXELS)
    ),
    []
  );
  assert.deepEqual(
    keysOf(
      regressionTrendFigures(
        figureParams(
          fakeChart(BARS),
          savedOverlay(drawing, true),
          PIXELS,
          false
        )
      )
    ),
    ["selection:0", "selection:1", "selection:2"]
  );
});

// ---------------------------------------------------------------------------------------------
// Flat top/bottom and disjoint channel
// ---------------------------------------------------------------------------------------------

test("the third point keeps the flat line's or the second line's time", () => {
  const points = (): Array<Partial<Point>> => [
    { timestamp: T0, dataIndex: 0, value: 1 },
    { timestamp: T0 + 9 * MINUTE, dataIndex: 9, value: 2 },
    { timestamp: T0 + 4 * MINUTE, dataIndex: 4, value: 3 },
  ];
  const flat = points();
  alignPointTime(flat, 2, THIRD_POINT_TIME_SOURCE.flatTopBottom);
  assert.deepEqual(flat[2], {
    timestamp: T0 + 9 * MINUTE,
    dataIndex: 9,
    value: 3,
  });
  const disjoint = points();
  alignPointTime(disjoint, 2, THIRD_POINT_TIME_SOURCE.disjointChannel);
  assert.deepEqual(disjoint[2], { timestamp: T0, dataIndex: 0, value: 3 });
  // Before the third point there is nothing to align.
  const two = points().slice(0, 2);
  alignPointTime(two, 2, 0);
  assert.equal(two.length, 2);
});

test("flat top/bottom and disjoint channels draw their stored fill and lines", () => {
  const defaults = DRAWING_DEFAULTS.channel("flatTopBottom");
  const flat = drawingOf("flatTopBottom", {
    ...defaults,
    fill: { ...defaults.fill, visible: false },
  });
  assert.deepEqual(
    keysOf(
      channelFigures(
        "flatTopBottom",
        figureParams(fakeChart(), savedOverlay(flat), PIXELS)
      )
    ),
    ["line:first", "line:second"]
  );
  assert.deepEqual(
    keysOf(
      channelFigures(
        "disjointChannel",
        figureParams(
          fakeChart(),
          { points: POINTS, currentStep: 3, extendData: undefined },
          PIXELS
        )
      )
    ),
    ["fill", "line:first", "line:second"]
  );
});

// ---------------------------------------------------------------------------------------------
// Settings fields
// ---------------------------------------------------------------------------------------------

/**
 * Every field and toolbar control of `table` reads a value of the tool's drawing, and the
 * toggles, choices and numbers it writes are kept by the decoder.
 */
function checkFieldTable(drawing: Drawing, table: DrawingFieldTable): void {
  const values = drawingFieldValues(drawing);
  [...table.inputs, ...table.style, ...table.text].forEach((field) => {
    const value = fieldValue(values, field.path);
    assert.notEqual(
      value,
      undefined,
      `${drawing.tool}: ${field.path.join(".")}`
    );
    let next: JsonValue | null = null;
    switch (field.kind) {
      case "toggle":
        next = value !== true;
        break;
      case "number":
        next = (fieldNumber(values, field.path) ?? 0) + 1;
        break;
      case "choice":
        next =
          field.options.find((option) => option.value !== value)?.value ?? null;
        break;
      default:
        break;
    }
    if (next !== null) {
      const edited = drawingWithValue(drawing, field.path, next);
      assert.ok(edited, `${drawing.tool}: ${field.path.join(".")} decodes`);
      assert.deepEqual(
        fieldValue(drawingFieldValues(edited), field.path),
        next,
        `${drawing.tool}: ${field.path.join(".")} is kept`
      );
    }
  });
  table.toolbar.forEach((item) => {
    switch (item.kind) {
      case "line_color":
      case "text_color":
        assert.ok(fieldColor(values, item.path), `${drawing.tool}: colour`);
        break;
      case "line_width":
      case "font_size":
        assert.ok(fieldNumber(values, item.path), `${drawing.tool}: number`);
        break;
      case "line_style":
        assert.ok(fieldLineStyle(values, item.path), `${drawing.tool}: style`);
        break;
      case "fill":
      case "color":
        assert.notEqual(fieldValue(values, item.path), undefined);
        break;
      case "template":
      case "field":
        break;
    }
  });
}

test("the CHANNELS settings fields edit the tools' properties", () => {
  const tools: readonly ChannelSectionTool[] = [
    "parallelChannel",
    "regressionTrend",
    "flatTopBottom",
    "disjointChannel",
  ];
  tools.forEach((tool) =>
    checkFieldTable(drawingOf(tool), CHANNEL_FIELD_TABLES[tool])
  );
  // The regression trend is a data tool: Template only on its floating toolbar.
  assert.deepEqual(CHANNEL_FIELD_TABLES.regressionTrend.toolbar, [
    { kind: "template" },
  ]);
  assert.deepEqual(
    CHANNEL_FIELD_TABLES.parallelChannel.toolbar.map(({ kind }) => kind),
    ["template", "line_color", "fill", "line_width", "line_style"]
  );
});
