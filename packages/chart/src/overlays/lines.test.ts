import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedFigures,
  getSupportedOverlays,
  utils,
  type Coordinate,
  type KLineData,
  type OverlayFigure,
  type Period,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import {
  paneAxisLabels,
  PRICE_LABEL_HEIGHT,
  setNoOverlappingLabels,
  type FixedLabel,
  type PaneAxisLabelOverlay,
} from "../display/priceScaleLabels";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { drawingLineStyle } from "../drawings/drawingStyles";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import type { LineTool } from "../drawings/geometry/lines";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import { LINE_FIELD_TABLES } from "../drawings/settings/linesFields";
import type { Drawing, DrawingTool, LevelLineTool } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  axisTimeText,
  levelLineFigures,
  levelLineXAxisFigures,
  levelLineYAxisFigures,
  LINE_OVERLAY_NAMES,
  pointTimeLabelFigures,
  pointTimeText,
  ROTATED_TEXT_FIGURE,
  segmentFigures,
  segmentPropertiesOf,
  segmentStatsRowsOf,
  segmentYAxisFigures,
  setDrawingTickSize,
  type DrawingFigureChart,
  type DrawingFigureOverlay,
  type DrawingFigureParams,
  type DrawingOverlayExtend,
  type PointTimeLabelParams,
} from "./lines";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 400, height: 300 };
const FINISHED = -1;

function fakeChart(
  period: Period | null = { type: "minute", span: 1 },
  data: KLineData[] = []
): DrawingFigureChart {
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
      formatDate: ({ type, template, dateTimeFormat, timestamp }) =>
        `${type} ${template} ${dateTimeFormat.resolvedOptions().timeZone} ${timestamp}`,
      formatBigNumber: (value) => String(value),
      formatExtendText: () => "",
    }),
    getTimezone: () => "UTC",
    getPeriod: () => period,
    getDataList: () => data,
  };
}

function figureParams(
  chart: DrawingFigureChart,
  overlay: DrawingFigureOverlay,
  coordinates: Coordinate[]
): DrawingFigureParams {
  return {
    chart,
    overlay,
    coordinates,
    bounding: BOX,
    xAxis: {
      convertFromPixel: (pixel) => Math.round(pixel / 10),
      convertTimestampToPixel: (timestamp) => ((timestamp - T0) / MINUTE) * 10,
    },
    yAxis: { isFromZero: () => true, convertToPixel: (value) => 300 - value },
    theme: DEFAULT_CHART_THEME,
    measure: (text, style) => text.length * style.size * 0.6,
  };
}

const POINTS = [
  { timestamp: T0, value: 100 },
  { timestamp: T0 + 26 * HOUR, value: 112.5 },
];
const PIXELS = [
  { x: 100, y: 200 },
  { x: 200, y: 100 },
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
    [...POINTS, { timestamp: T0 + HOUR, value: 90 }].slice(0, count)
  );
  assert.ok(created, `a ${tool} is created`);
  if (properties === null) {
    return created;
  }
  const edited = drawingWithProperties(created, properties);
  assert.ok(edited, "the properties decode");
  return edited;
}

/** A saved drawing's overlay, as the drawing controller creates it. */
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

function figure(figures: readonly OverlayFigure[], key: string): OverlayFigure {
  const found = figures.find((item) => item.key === key);
  assert.ok(found, `a figure "${key}"`);
  return found;
}

// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

test("every LINES template and the text-along-a-line figure are registered", () => {
  const overlays = getSupportedOverlays();
  Object.values(LINE_OVERLAY_NAMES).forEach((name) =>
    assert.ok(overlays.includes(name), `${name} is registered`)
  );
  assert.ok(getSupportedFigures().includes(ROTATED_TEXT_FIGURE));
  // The library's line templates stay for their other users (replay start picking).
  ["segment", "rayLine", "horizontalRayLine", "verticalStraightLine"].forEach(
    (name) => assert.ok(overlays.includes(name), `${name} stays registered`)
  );
});

test("the templates of the new LINES tools are the ones the tool table names", () => {
  const tools: readonly LineTool[] = [
    "infoLine",
    "extendedLine",
    "trendAngle",
    "crossLine",
  ];
  tools.forEach((tool) =>
    assert.equal(
      LINE_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    )
  );
});

// ---------------------------------------------------------------------------------------------
// Segments
// ---------------------------------------------------------------------------------------------

test("a trendline being drawn has no data and draws the tool's defaults", () => {
  const chart = fakeChart();
  const figures = segmentFigures(
    "trendLine",
    figureParams(
      chart,
      { points: POINTS, currentStep: 2, extendData: undefined },
      PIXELS
    )
  );
  assert.deepEqual(keysOf(figures), ["line"]);
  const line = figure(figures, "line");
  assert.deepEqual(line.attrs, { coordinates: PIXELS });
  assert.deepEqual(
    line.styles,
    drawingLineStyle(
      DRAWING_DEFAULTS.segment("trendLine").stroke,
      DEFAULT_CHART_THEME
    )
  );
  assert.equal(line.ignoreEvent, false);
  // One point placed: nothing but the library's point handle.
  assert.deepEqual(
    segmentFigures(
      "trendLine",
      figureParams(
        chart,
        { points: POINTS.slice(0, 1), currentStep: 2, extendData: undefined },
        PIXELS.slice(0, 1)
      )
    ),
    []
  );
});

test("a saved trendline draws its stored properties and, selected, its point marks", () => {
  const defaults = DRAWING_DEFAULTS.segment("trendLine");
  const drawing = drawingOf("trendLine", {
    ...defaults,
    stroke: { ...defaults.stroke, width: 4, style: "dashed" },
    showMiddlePoint: true,
  });
  const chart = fakeChart();
  const idle = segmentFigures(
    "trendLine",
    figureParams(chart, savedOverlay(drawing), PIXELS)
  );
  const line = figure(idle, "line");
  assert.deepEqual(line.attrs, { coordinates: PIXELS });
  assert.deepEqual(line.styles, {
    style: "dashed",
    size: 4,
    color: DEFAULT_CHART_THEME.primary,
    dashedValue: [8, 8],
  });
  assert.deepEqual(keysOf(idle), ["line", "middle"]);
  const selected = segmentFigures(
    "trendLine",
    figureParams(chart, savedOverlay(drawing, true), PIXELS)
  );
  assert.deepEqual(keysOf(selected), [
    "line",
    "middle",
    "selection:0",
    "selection:1",
  ]);
  assert.equal(
    segmentPropertiesOf("trendLine", savedOverlay(drawing).extendData).stroke
      .width,
    4
  );
});

test("an edited line reads its new properties from the overlay data the engine keeps", () => {
  const defaults = DRAWING_DEFAULTS.segment("trendLine");
  const thin = drawingOf("trendLine", {
    ...defaults,
    stroke: { ...defaults.stroke, width: 1 },
  });
  const thick = drawingOf("trendLine", {
    ...defaults,
    stroke: { ...defaults.stroke, width: 4 },
  });
  // The engine's overlay, updated as the drawing controller does it: the old data dropped,
  // then the new data merged in (klinecharts `OverlayImp.override`).
  const engine: { extendData: DrawingOverlayExtend | null } = {
    extendData: savedOverlay(thin).extendData,
  };
  const read = () =>
    segmentPropertiesOf("trendLine", engine.extendData ?? undefined).stroke
      .width;
  assert.equal(read(), 1);
  utils.merge(engine, { extendData: null });
  utils.merge(engine, { extendData: savedOverlay(thick).extendData });
  assert.equal(read(), 4);
});

test("info line stats use the chart's price format; ticks need the symbol's tick size", () => {
  const defaults = DRAWING_DEFAULTS.segment("infoLine");
  const properties = {
    ...defaults,
    stats: { ...defaults.stats, ticksChange: true },
  };
  const chart = fakeChart();
  const params = figureParams(
    chart,
    savedOverlay(drawingOf("infoLine", properties)),
    PIXELS
  );
  assert.deepEqual(segmentStatsRowsOf(params, properties), [
    "12.50 (12.50%)",
    "10 bars, 1d 2h",
    "141 px, 45.00°",
  ]);
  setDrawingTickSize(chart, 0.25);
  assert.deepEqual(
    segmentStatsRowsOf(params, properties)[0],
    "12.50 (12.50%) 50"
  );
  setDrawingTickSize(chart, null);
  assert.deepEqual(segmentStatsRowsOf(params, properties)[0], "12.50 (12.50%)");
  // A tick size of another chart does not count here.
  setDrawingTickSize(fakeChart(), 0.25);
  assert.deepEqual(segmentStatsRowsOf(params, properties)[0], "12.50 (12.50%)");
});

test("an info line always shows its stats; a trendline's show while selected or drawn", () => {
  const chart = fakeChart();
  const info = segmentFigures(
    "infoLine",
    figureParams(chart, savedOverlay(drawingOf("infoLine")), PIXELS)
  );
  assert.ok(keysOf(info).includes("stats:box"));
  const defaults = DRAWING_DEFAULTS.segment("trendLine");
  const trend = drawingOf("trendLine", {
    ...defaults,
    stats: { ...defaults.stats, angle: true },
  });
  const statsOf = (overlay: DrawingFigureOverlay) =>
    keysOf(
      segmentFigures("trendLine", figureParams(chart, overlay, PIXELS))
    ).filter((key) => key?.startsWith("stats:"));
  assert.deepEqual(statsOf(savedOverlay(trend)), []);
  assert.deepEqual(statsOf(savedOverlay(trend, true)), [
    "stats:box",
    "stats:0",
  ]);
  assert.deepEqual(statsOf({ ...savedOverlay(trend), currentStep: 2 }), [
    "stats:box",
    "stats:0",
  ]);
});

test("price labels put both points' prices on the price axis", () => {
  const defaults = DRAWING_DEFAULTS.segment("trendLine");
  const chart = fakeChart();
  const params = figureParams(
    chart,
    savedOverlay(
      drawingOf("trendLine", { ...defaults, showPriceLabels: true })
    ),
    PIXELS
  );
  const labels = segmentYAxisFigures("trendLine", params);
  assert.deepEqual(
    labels.map(({ attrs }) => attrs),
    [
      { x: 0, y: 200, text: "100.00", align: "left", baseline: "middle" },
      { x: 0, y: 100, text: "112.50", align: "left", baseline: "middle" },
    ]
  );
  assert.deepEqual(
    segmentYAxisFigures(
      "trendLine",
      figureParams(chart, savedOverlay(drawingOf("trendLine")), PIXELS)
    ),
    []
  );
});

// ---------------------------------------------------------------------------------------------
// Lines through one point
// ---------------------------------------------------------------------------------------------

test("a horizontal line spans the pane with its price on the axis; no time label", () => {
  const chart = fakeChart();
  const params = figureParams(
    chart,
    savedOverlay(drawingOf("horizontalLine")),
    [{ x: 120, y: 200 }]
  );
  const figures = levelLineFigures("horizontalLine", params);
  assert.deepEqual(figure(figures, "line:horizontal").attrs, {
    coordinates: [
      { x: 0, y: 200 },
      { x: 400, y: 200 },
    ],
  });
  assert.deepEqual(
    levelLineYAxisFigures("horizontalLine", params).map(({ attrs }) => attrs),
    [{ x: 0, y: 200, text: "100.00", align: "left", baseline: "middle" }]
  );
  assert.deepEqual(levelLineXAxisFigures("horizontalLine", params), []);
});

test("No overlapping labels moves a horizontal line's price label off the last price label", () => {
  const chart = fakeChart();
  const labelY = (y: number, fixed: readonly FixedLabel[]) =>
    levelLineYAxisFigures(
      "horizontalLine",
      figureParams(chart, savedOverlay(drawingOf("horizontalLine")), [
        { x: 120, y },
      ]),
      fixed
    ).map(({ attrs }) => attrs);
  const h = PRICE_LABEL_HEIGHT;
  // The last price label at 203 with the countdown under it, 2 px under the line.
  const last = { y: 203, top: 193, bottom: 228 };
  const label = (y: number) => [
    { x: 0, y, text: "100.00", align: "left", baseline: "middle" },
  ];
  // The line above the last price: its label goes right above the last price label.
  assert.deepEqual(labelY(201, [last]), label(193 - h / 2));
  // Under it: right under the countdown.
  assert.deepEqual(labelY(205, [last]), label(228 + h / 2));
  // Away from it, or nothing to keep clear of: at the line.
  assert.deepEqual(labelY(100, [last]), label(100));
  assert.deepEqual(labelY(201, []), label(201));
});

test("No overlapping labels moves a horizontal line's label in an indicator pane off the indicator's value label", () => {
  const chart = fakeChart();
  const labelY = (y: number, fixed: readonly FixedLabel[]) =>
    levelLineYAxisFigures(
      "horizontalLine",
      figureParams(chart, savedOverlay(drawingOf("horizontalLine")), [
        { x: 120, y },
      ]),
      fixed
    ).map(({ attrs }) => attrs);
  const h = PRICE_LABEL_HEIGHT;
  const label = (y: number) => [
    { x: 0, y, text: "100.00", align: "left", baseline: "middle" },
  ];
  // The indicator's value label at 80 (no countdown in an indicator pane).
  const value = { y: 80, top: 70, bottom: 90 };
  // A line at a lower value (5 px under it): right under the value label.
  assert.deepEqual(labelY(85, [value]), label(90 + h / 2));
  // At a higher value: right above it.
  assert.deepEqual(labelY(76, [value]), label(70 - h / 2));
  // A second value label right under the first one: the line's label goes past both.
  assert.deepEqual(
    labelY(85, [value, { y: 98, top: 88, bottom: 108 }]),
    label(108 + h / 2)
  );
  // Far from it: at the line.
  assert.deepEqual(labelY(150, [value]), label(150));
});

test("No overlapping labels keeps the price labels of a pane's lines apart, also next to the last price", () => {
  const h = PRICE_LABEL_HEIGHT;
  const pane = "candle_pane";
  const yAxis = { convertToPixel: (value: number) => 300 - value };
  const saved = (tool: DrawingTool) => savedOverlay(drawingOf(tool)).extendData;
  const labelOff = savedOverlay(
    drawingOf("horizontalLine", {
      ...DRAWING_DEFAULTS.levelLine("horizontalLine"),
      showAxisLabel: false,
    })
  ).extendData;
  const overlay = (
    id: string,
    name: string,
    value: number,
    extendData: DrawingOverlayExtend,
    fields: Partial<Pick<PaneAxisLabelOverlay, "paneId" | "visible">> = {}
  ): PaneAxisLabelOverlay => ({
    id,
    name,
    paneId: pane,
    visible: true,
    points: [{ timestamp: T0, value }],
    extendData,
    ...fields,
  });
  const { crossLine, horizontalLine, horizontalRay, verticalLine } =
    LINE_OVERLAY_NAMES;
  const overlays = [
    overlay("cross", crossLine, 88, saved("crossLine")),
    overlay("vertical", verticalLine, 50, saved("verticalLine")),
    overlay("level", "priceLevel", 87, undefined),
    overlay("off", horizontalLine, 86, labelOff),
    overlay("hidden", horizontalRay, 86, saved("horizontalRay"), {
      visible: false,
    }),
    overlay("other", horizontalLine, 86, saved("horizontalLine"), {
      paneId: "pane_2",
    }),
    overlay("horizontal", horizontalLine, 85, saved("horizontalLine")),
    // Being drawn: no data, the tool's default (label on).
    overlay("drawn", horizontalRay, 20, undefined),
  ];
  const chart = { getOverlays: () => overlays };
  const bounding = { height: 400 };
  const labelsOf = (id: string) =>
    paneAxisLabels({ chart, overlay: { id, paneId: pane }, yAxis, bounding });
  // The shown lines of the pane with a price label, in the chart's order, at their prices.
  const slots = [212, 215, 280].map((y) => ({ y, height: h }));
  assert.deepEqual(labelsOf("cross"), { slots, own: 0 });
  assert.deepEqual(labelsOf("horizontal"), { slots, own: 1 });
  assert.deepEqual(labelsOf("drawn"), { slots, own: 2 });
  // A line without a price label is not among them.
  assert.equal(labelsOf("vertical"), null);
  assert.equal(labelsOf("off"), null);

  // The crossline 3 px above the horizontal line, both under the last price (at 200, with
  // the countdown under it): the crossline's label right under the countdown, the
  // horizontal line's right under that one; the far line's at its line.
  const last = { y: 200, top: 190, bottom: 225 };
  const label = (
    tool: LevelLineTool,
    data: DrawingOverlayExtend,
    value: number,
    own: number,
    fixed: readonly FixedLabel[]
  ) =>
    levelLineYAxisFigures(
      tool,
      figureParams(
        fakeChart(),
        {
          points: [{ timestamp: T0, value }],
          currentStep: FINISHED,
          extendData: data,
        },
        [{ x: 120, y: 300 - value }]
      ),
      fixed,
      { slots, own }
    ).map(({ attrs }) => attrs);
  const at = (y: number, text: string) => [
    { x: 0, y, text, align: "left", baseline: "middle" },
  ];
  const cross = saved("crossLine");
  const horizontal = saved("horizontalLine");
  assert.deepEqual(
    label("crossLine", cross, 88, 0, [last]),
    at(225 + h / 2, "88.00")
  );
  assert.deepEqual(
    label("horizontalLine", horizontal, 85, 1, [last]),
    at(225 + h / 2 + h, "85.00")
  );
  assert.deepEqual(
    label("horizontalRay", undefined, 20, 2, [last]),
    at(280, "20.00")
  );
  // Without a last price label they still keep apart: the lower one under the upper one.
  assert.deepEqual(
    label("horizontalLine", horizontal, 85, 1, []),
    at(212 + h, "85.00")
  );

  // No axis, or No overlapping labels off: none, so each label stays at its line.
  assert.equal(
    paneAxisLabels({
      chart,
      overlay: { id: "cross", paneId: pane },
      yAxis: null,
      bounding,
    }),
    null
  );
  setNoOverlappingLabels(chart, false);
  assert.equal(labelsOf("cross"), null);
});

test("a new horizontal line and horizontal ray draw 1 px; a vertical line and crossline 2 px", () => {
  const chart = fakeChart();
  const lineStyles = (
    tool: "horizontalLine" | "horizontalRay" | "verticalLine" | "crossLine",
    key: string
  ) =>
    figure(
      levelLineFigures(
        tool,
        figureParams(chart, savedOverlay(drawingOf(tool)), [{ x: 120, y: 200 }])
      ),
      key
    ).styles;
  const solid = (size: number) => ({
    style: "solid",
    size,
    color: DEFAULT_CHART_THEME.primary,
    dashedValue: [],
  });
  assert.deepEqual(lineStyles("horizontalLine", "line:horizontal"), solid(1));
  assert.deepEqual(lineStyles("horizontalRay", "line:horizontal"), solid(1));
  assert.deepEqual(lineStyles("verticalLine", "line:vertical"), solid(2));
  assert.deepEqual(lineStyles("crossLine", "line:horizontal"), solid(2));
});

test("a vertical line puts its time on the time axis in the chart's formatter and zone", () => {
  const chart = fakeChart();
  // The 325 px label fits centred on 200 in the 400 px axis.
  const params = figureParams(chart, savedOverlay(drawingOf("verticalLine")), [
    { x: 200, y: 200 },
  ]);
  assert.deepEqual(
    levelLineXAxisFigures("verticalLine", params).map(({ attrs }) => attrs),
    [
      {
        x: 200,
        y: 0,
        text: `crosshair YYYY-MM-DD HH:mm UTC ${T0}`,
        align: "center",
        baseline: "top",
      },
    ]
  );
  assert.deepEqual(levelLineYAxisFigures("verticalLine", params), []);
  assert.equal(
    axisTimeText(fakeChart({ type: "day", span: 1 }), T0),
    `crosshair YYYY-MM-DD UTC ${T0}`
  );
  assert.equal(
    axisTimeText(fakeChart(null), T0),
    `crosshair YYYY-MM-DD HH:mm UTC ${T0}`
  );
});

test("a crossline labels both axes; with the axis label off neither", () => {
  const chart = fakeChart();
  const coordinates = [{ x: 120, y: 200 }];
  const params = figureParams(
    chart,
    savedOverlay(drawingOf("crossLine")),
    coordinates
  );
  assert.deepEqual(keysOf(levelLineFigures("crossLine", params)), [
    "line:horizontal",
    "line:vertical",
  ]);
  assert.equal(levelLineYAxisFigures("crossLine", params).length, 1);
  assert.equal(levelLineXAxisFigures("crossLine", params).length, 1);
  const off = figureParams(
    chart,
    savedOverlay(
      drawingOf("crossLine", {
        ...DRAWING_DEFAULTS.levelLine("crossLine"),
        showAxisLabel: false,
      })
    ),
    coordinates
  );
  assert.deepEqual(levelLineYAxisFigures("crossLine", off), []);
  assert.deepEqual(levelLineXAxisFigures("crossLine", off), []);
});

test("a vertical line's and a crossline's time label stays whole at either end of the time axis", () => {
  const chart = fakeChart();
  const text = `crosshair YYYY-MM-DD HH:mm UTC ${T0}`;
  // A 715 px time axis (the trade page at 1440 px); the label's 12 px text is 120 px wide
  // here, so with its 4 px padding the label is 128 px wide.
  const labelAt = (
    tool: "verticalLine" | "crossLine",
    x: number,
    axisWidth = 715
  ) =>
    levelLineXAxisFigures(tool, {
      ...figureParams(chart, savedOverlay(drawingOf(tool)), [{ x, y: 200 }]),
      bounding: { width: axisWidth, height: 28 },
      measure: (_, style) => style.size * 10,
    }).map(({ attrs }) => attrs);
  const label = (x: number, align: "left" | "center" | "right") => [
    { x, y: 0, text, align, baseline: "top" },
  ];
  // 21 px from the left end, centred, the axis cut its first 43 px: it starts at the end.
  assert.deepEqual(labelAt("verticalLine", 21), label(0, "left"));
  assert.deepEqual(labelAt("crossLine", 21), label(0, "left"));
  // Near the right end it ends at the end.
  assert.deepEqual(labelAt("verticalLine", 700), label(715, "right"));
  assert.deepEqual(labelAt("crossLine", 700), label(715, "right"));
  // Where it just fits, and between, it stays centred on the line.
  assert.deepEqual(labelAt("verticalLine", 64), label(64, "center"));
  assert.deepEqual(labelAt("verticalLine", 651), label(651, "center"));
  assert.deepEqual(labelAt("verticalLine", 390), label(390, "center"));
  // An axis narrower than the label: from its left end.
  assert.deepEqual(labelAt("verticalLine", 50, 100), label(0, "left"));
  // On either end of the axis the line is in view and keeps its label there.
  assert.deepEqual(labelAt("verticalLine", 0), label(0, "left"));
  assert.deepEqual(labelAt("crossLine", 715), label(715, "right"));
  // A line out of view (its time left of or past the visible bars) has no time label: it is
  // not pinned at the axis end, where it would cover the time ticks.
  assert.deepEqual(labelAt("verticalLine", -10), []);
  assert.deepEqual(labelAt("crossLine", -10), []);
  assert.deepEqual(labelAt("verticalLine", 730), []);
  assert.deepEqual(labelAt("crossLine", 730), []);
});

// ---------------------------------------------------------------------------------------------
// Point time labels
// ---------------------------------------------------------------------------------------------

/** The library's overlay text font and padding. */
const LABEL_FONT = {
  size: 12,
  weight: "normal",
  family: "Helvetica Neue",
  paddingLeft: 4,
  paddingRight: 4,
};
/** A time axis 715 px wide and 28 px high, as on the trade page at 1440 px. */
const TIME_AXIS = { width: 715, height: 28 };
/** Every label text is 120 px wide here: with its padding, a label is 128 px wide. */
const LABEL_TEXT_WIDTH = 120;

function timeLabelChart(
  period: Period | null = { type: "minute", span: 1 }
): PointTimeLabelParams["chart"] {
  const chart = fakeChart(period);
  return {
    getFormatter: () => chart.getFormatter(),
    getTimezone: () => chart.getTimezone(),
    getStyles: () => ({ overlay: { text: LABEL_FONT } }),
  };
}

function timeLabels(
  overlay: PointTimeLabelParams["overlay"],
  coordinates: Coordinate[],
  chart = timeLabelChart()
): OverlayFigure[] {
  return pointTimeLabelFigures(
    { chart, overlay, coordinates, bounding: TIME_AXIS },
    () => LABEL_TEXT_WIDTH
  );
}

const CHANNEL_POINTS = [
  { timestamp: T0, value: 100 },
  { timestamp: T0 + 20 * MINUTE, value: 110 },
  { timestamp: T0, value: 95 },
];

test("a selected drawing's point time labels stay whole at the time axis' left end; the band spans its points", () => {
  // A parallel channel with A 21 px from the axis' left end: klinecharts centred A's label
  // there, so the axis cut its first 43 px. The third point shares A's time.
  const figures = timeLabels(
    {
      points: CHANNEL_POINTS,
      currentStep: FINISHED,
      extendData: { timeLabels: true },
      styles: null,
    },
    [
      { x: 21, y: 120 },
      { x: 251, y: 40 },
      { x: 21, y: 180 },
    ]
  );
  const text = (timestamp: number) =>
    `crosshair YYYY-MM-DD HH:mm UTC ${timestamp}`;
  assert.deepEqual(figures, [
    {
      type: "rect",
      attrs: { x: 21, y: 0, width: 230, height: 28 },
      ignoreEvent: true,
    },
    {
      type: "text",
      attrs: { x: 0, y: 0, text: text(T0), align: "left" },
      ignoreEvent: true,
    },
    {
      type: "text",
      attrs: { x: 251, y: 0, text: text(T0 + 20 * MINUTE), align: "center" },
      ignoreEvent: true,
    },
    {
      type: "text",
      attrs: { x: 0, y: 0, text: text(T0), align: "left" },
      ignoreEvent: true,
    },
  ]);
});

test("a point time label at the axis' right end ends there; the drawing's own text padding counts", () => {
  const labelsAt = (
    coordinates: Coordinate[],
    styles: PointTimeLabelParams["overlay"]["styles"] = null
  ) =>
    timeLabels(
      {
        points: POINTS,
        currentStep: FINISHED,
        extendData: { timeLabels: true },
        styles,
      },
      coordinates
    )
      .filter(({ type }) => type === "text")
      .map(({ attrs }) => attrs);
  const [first, second] = POINTS.map(
    ({ timestamp }) => `crosshair YYYY-MM-DD HH:mm UTC ${timestamp}`
  );
  assert.deepEqual(
    labelsAt([
      { x: 300, y: 100 },
      { x: 700, y: 50 },
    ]),
    [
      { x: 300, y: 0, text: first, align: "center" },
      { x: 715, y: 0, text: second, align: "right" },
    ]
  );
  // 64 px from the left end a 128 px label just fits; with the drawing's 20 px padding it
  // starts at the end.
  const nearLeft = [
    { x: 64, y: 100 },
    { x: 300, y: 50 },
  ];
  assert.deepEqual(labelsAt(nearLeft), [
    { x: 64, y: 0, text: first, align: "center" },
    { x: 300, y: 0, text: second, align: "center" },
  ]);
  assert.deepEqual(
    labelsAt(nearLeft, { text: { paddingLeft: 20, paddingRight: 20 } }),
    [
      { x: 0, y: 0, text: first, align: "left" },
      { x: 300, y: 0, text: second, align: "center" },
    ]
  );
});

test("a drawing point out of view has no time label; the band still reaches to it", () => {
  const labelsAt = (coordinates: Coordinate[]) =>
    timeLabels(
      {
        points: POINTS,
        currentStep: FINISHED,
        extendData: { timeLabels: true },
        styles: null,
      },
      coordinates
    );
  const [first, second] = POINTS.map(
    ({ timestamp }) => `crosshair YYYY-MM-DD HH:mm UTC ${timestamp}`
  );
  // The first point left of the visible bars: only the second point has a label, and the
  // band runs from the first point (cut by the axis) to the second.
  assert.deepEqual(
    labelsAt([
      { x: -40, y: 100 },
      { x: 300, y: 50 },
    ]),
    [
      {
        type: "rect",
        attrs: { x: -40, y: 0, width: 340, height: 28 },
        ignoreEvent: true,
      },
      {
        type: "text",
        attrs: { x: 300, y: 0, text: second, align: "center" },
        ignoreEvent: true,
      },
    ]
  );
  // The second point past the axis' right end: only the first point has a label.
  assert.deepEqual(
    labelsAt([
      { x: 300, y: 100 },
      { x: 760, y: 50 },
    ])
      .filter(({ type }) => type === "text")
      .map(({ attrs }) => attrs),
    [{ x: 300, y: 0, text: first, align: "center" }]
  );
  // Both points out of view: no label, only the band.
  assert.deepEqual(
    labelsAt([
      { x: -300, y: 100 },
      { x: -40, y: 50 },
    ]).map(({ type }) => type),
    ["rect"]
  );
  // A point on the axis' left end is in view; its label starts there.
  assert.deepEqual(
    labelsAt([
      { x: 0, y: 100 },
      { x: 300, y: 50 },
    ])
      .filter(({ type }) => type === "text")
      .map(({ attrs }) => attrs),
    [
      { x: 0, y: 0, text: first, align: "left" },
      { x: 300, y: 0, text: second, align: "center" },
    ]
  );
});

test("point time labels show from a drawing's first click and on the saved drawing the controller flags, with the library's date template", () => {
  const coordinates = [
    { x: 300, y: 100 },
    { x: 400, y: 50 },
  ];
  const drawn = (currentStep: number) =>
    timeLabels(
      { points: POINTS, currentStep, extendData: undefined, styles: null },
      coordinates
    );
  // Before the first click the engine does not hold the new drawing as clicked.
  assert.deepEqual(drawn(1), []);
  assert.deepEqual(
    drawn(2).map(({ type }) => type),
    ["rect", "text", "text"]
  );
  const saved = (extendData: PointTimeLabelParams["overlay"]["extendData"]) =>
    timeLabels(
      { points: POINTS, currentStep: FINISHED, extendData, styles: null },
      coordinates
    );
  assert.deepEqual(saved({}), []);
  assert.deepEqual(saved({ timeLabels: false }), []);
  assert.equal(saved({ timeLabels: true }).length, 3);
  // One point: no band. A point without a time has no label but stays in the band.
  assert.deepEqual(
    timeLabels(
      {
        points: [POINTS[0] ?? {}],
        currentStep: FINISHED,
        extendData: { timeLabels: true },
        styles: null,
      },
      [{ x: 300, y: 100 }]
    ).map(({ type }) => type),
    ["text"]
  );
  assert.deepEqual(
    timeLabels(
      {
        points: [{ value: 1 }, POINTS[1] ?? {}],
        currentStep: FINISHED,
        extendData: { timeLabels: true },
        styles: null,
      },
      coordinates
    ).map(({ type }) => type),
    ["rect", "text"]
  );
  // The library writes a point's time with the date and time on every period.
  assert.equal(
    pointTimeText(timeLabelChart({ type: "day", span: 1 }), T0),
    `crosshair YYYY-MM-DD HH:mm UTC ${T0}`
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

test("the LINES settings fields edit the tools' properties", () => {
  const tools = Object.keys(LINE_OVERLAY_NAMES);
  assert.equal(tools.length, Object.keys(LINE_FIELD_TABLES).length);
  const lineTools: readonly LineTool[] = [
    "trendLine",
    "ray",
    "infoLine",
    "extendedLine",
    "trendAngle",
    "horizontalLine",
    "horizontalRay",
    "verticalLine",
    "crossLine",
  ];
  lineTools.forEach((tool) => {
    const table = LINE_FIELD_TABLES[tool];
    checkFieldTable(drawingOf(tool), table);
    assert.deepEqual(
      table.toolbar.map(({ kind }) => kind),
      ["template", "line_color", "line_width", "line_style"]
    );
    assert.ok(table.text.some((field) => field.kind === "multiline_text"));
  });
});
