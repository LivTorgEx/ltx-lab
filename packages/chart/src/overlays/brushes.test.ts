import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedOverlays,
  type Coordinate,
  type OverlayFigure,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import type { BrushTool, ChartDrawingPoint, Drawing } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import { BRUSH_OVERLAY_NAMES, brushFigures } from "./brushes";
import type {
  DrawingFigureChart,
  DrawingFigureOverlay,
  DrawingFigureParams,
} from "./lines";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const FINISHED = -1;
const BRUSH_TOOLS: readonly BrushTool[] = ["brush", "highlighter"];

function fakeChart(): DrawingFigureChart {
  return {
    getDom: () => null,
    getSymbol: () => ({
      ticker: "EXCHANGE#BASE-QUOTE#SWAP",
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
    getDataList: () => [],
  };
}

/** A freehand stroke: the points between bars the library's continuous mode records. */
const STROKE: ChartDrawingPoint[] = Array.from({ length: 30 }, (_, index) => ({
  timestamp: T0 + index * 0.25 * MINUTE,
  value: 100 + Math.sin(index / 3) * 5,
}));

const PIXELS: Coordinate[] = STROKE.map((_, index) => ({
  x: 50 + index * 6,
  y: 150 + Math.sin(index / 3) * 30,
}));

function drawingOf(
  tool: BrushTool,
  properties: JsonValue | null = null
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    STROKE
  );
  assert.ok(created, `a ${tool} is created`);
  if (properties === null) {
    return created;
  }
  const edited = drawingWithProperties(created, properties);
  assert.ok(edited, "the properties decode");
  return edited;
}

function params(overlay: DrawingFigureOverlay): DrawingFigureParams {
  return {
    chart: fakeChart(),
    overlay,
    coordinates: PIXELS,
    bounding: { width: 400, height: 300 },
    xAxis: null,
    yAxis: null,
    theme: DEFAULT_CHART_THEME,
    measure: (text, style) => text.length * style.size * 0.6,
  };
}

function saved(drawing: Drawing, selected = false): DrawingFigureOverlay {
  return {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  };
}

function keysOf(figures: readonly OverlayFigure[]): (string | undefined)[] {
  return figures.map(({ key }) => key);
}

test("both BRUSHES templates are registered under the names the tool table gives", () => {
  const overlays = getSupportedOverlays();
  BRUSH_TOOLS.forEach((tool) => {
    assert.equal(
      BRUSH_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(BRUSH_OVERLAY_NAMES[tool]), tool);
  });
});

test("a stroke being drawn draws the tool's defaults as a line", () => {
  const figures = brushFigures(
    "brush",
    params({ points: STROKE, currentStep: 2, extendData: undefined })
  );
  assert.deepEqual(keysOf(figures), ["stroke"]);
  assert.equal(figures[0]?.type, "line");
  // The highlighter's default line is its wide stroke.
  const highlighter = brushFigures(
    "highlighter",
    params({ points: STROKE, currentStep: 2, extendData: undefined })
  );
  assert.equal(
    JSON.stringify(highlighter[0]?.styles).includes(
      `"size":${DRAWING_DEFAULTS.brush("highlighter").stroke.width}`
    ),
    true
  );
});

test("a selected stroke marks its two ends only, never every point", () => {
  const figures = brushFigures(
    "brush",
    params(saved(drawingOf("brush"), true))
  );
  assert.deepEqual(keysOf(figures), ["stroke", "selection:0", "selection:1"]);
  const end = figures.find(({ key }) => key === "selection:1");
  assert.deepEqual(end?.attrs, { ...PIXELS[PIXELS.length - 1], r: 5 });
  assert.deepEqual(
    keysOf(brushFigures("brush", params(saved(drawingOf("brush"))))),
    ["stroke"]
  );
});

test("a saved brush draws its stored background and arrow ends", () => {
  const defaults = DRAWING_DEFAULTS.brush("brush");
  const drawing = drawingOf("brush", {
    ...defaults,
    fill: { ...defaults.fill, visible: true },
    rightEnd: "arrow",
  });
  assert.deepEqual(keysOf(brushFigures("brush", params(saved(drawing)))), [
    "fill",
    "stroke",
    "end:right",
  ]);
});
