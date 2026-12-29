import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getOverlayClass,
  getSupportedOverlays,
  type Coordinate,
  type OverlayFigure,
} from "klinecharts";

import { paletteColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import { drawingFigures, selectionPointFigures } from "../drawings/figures";
import {
  CHART_PATTERN_FEATURES,
  chartPatternPrimitives,
} from "../drawings/geometry/chartPatterns";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import { CHART_PATTERN_FIELD_TABLES } from "../drawings/settings/chartPatternsFields";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldValue,
  type DrawingFieldPath,
} from "../drawings/settings/fieldTypes";
import type {
  Drawing,
  PatternProperties,
  PatternTool,
} from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  chartPatternFigures,
  chartPatternPropertiesOf,
  placedValues,
  toolPointCount,
  type PatternsFigureOverlay,
  type PatternsFigureParams,
} from "./chartPatterns";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 1000, height: 600 };
const FINISHED = -1;
const PATTERN_TOOLS: readonly PatternTool[] = [
  "xabcdPattern",
  "cypherPattern",
  "headAndShoulders",
  "abcdPattern",
  "trianglePattern",
  "threeDrives",
];

/** Prices that alternate up and down, one candle apart; and their pixels (2 px per price). */
function valuesOf(tool: PatternTool): number[] {
  return Array.from({ length: toolPointCount(tool) }, (_, index) =>
    index % 2 === 0 ? 100 + index * 5 : 200 - index * 5
  );
}

function pointsOf(values: readonly number[]) {
  return values.map((value, index) => ({
    timestamp: T0 + index * 10 * MINUTE,
    value,
  }));
}

function pixelsOf(values: readonly number[]): Coordinate[] {
  return values.map((value, index) => ({
    x: 100 + index * 100,
    y: 700 - 2 * value,
  }));
}

function params(
  overlay: PatternsFigureOverlay,
  coordinates: readonly Coordinate[]
): PatternsFigureParams {
  return { overlay, coordinates, bounding: BOX, theme: DEFAULT_CHART_THEME };
}

function drawingOf(
  tool: PatternTool,
  properties: JsonValue | null = null
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    pointsOf(valuesOf(tool))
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
): PatternsFigureOverlay {
  return {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  };
}

function savedFigures(drawing: Drawing, selected = false): OverlayFigure[] {
  assert.ok(isPatternTool(drawing.tool));
  return chartPatternFigures(
    drawing.tool,
    params(savedOverlay(drawing, selected), pixelsOf(valuesOf(drawing.tool)))
  );
}

function isPatternTool(tool: string): tool is PatternTool {
  return PATTERN_TOOLS.some((item) => item === tool);
}

/** The figures the geometry gives for `properties` at the test's pixels. */
function expectedFigures(
  tool: PatternTool,
  properties: PatternProperties,
  count: number = toolPointCount(tool),
  selected = false
): OverlayFigure[] {
  const values = valuesOf(tool).slice(0, count);
  const coordinates = pixelsOf(values);
  return [
    ...drawingFigures(
      chartPatternPrimitives(tool, properties, { coordinates, values }, BOX),
      DEFAULT_CHART_THEME
    ),
    ...(selected
      ? selectionPointFigures(coordinates, DEFAULT_CHART_THEME)
      : []),
  ];
}

function typesOf(figures: readonly OverlayFigure[]): string[] {
  return figures.map(({ type }) => type);
}

test("every chart pattern template is registered under its tool's overlay name, one click per point", () => {
  const overlays = getSupportedOverlays();
  PATTERN_TOOLS.forEach((tool) => {
    const name = DRAWING_TOOL_DEFINITIONS[tool].overlay;
    assert.ok(overlays.includes(name), name);
    const Template = getOverlayClass(name);
    assert.ok(Template !== null, name);
    const overlay = new Template();
    assert.equal(overlay.totalStep, toolPointCount(tool) + 1, name);
    assert.equal(overlay.needDefaultPointFigure, true);
  });
  assert.deepEqual(PATTERN_TOOLS.map(toolPointCount), [5, 5, 7, 4, 4, 7]);
});

test("a chart pattern being drawn draws the tool's defaults for the points placed so far", () => {
  const tool = "xabcdPattern";
  const values = valuesOf(tool);
  const figures = chartPatternFigures(
    tool,
    params(
      {
        points: pointsOf(values).slice(0, 3),
        currentStep: 3,
        extendData: undefined,
      },
      pixelsOf(values).slice(0, 3)
    )
  );
  assert.deepEqual(
    figures,
    expectedFigures(tool, DRAWING_DEFAULTS.pattern(tool), 3)
  );
  assert.deepEqual(typesOf(figures), [
    "polygon",
    "line",
    "line",
    "text",
    "text",
    "text",
    "text",
  ]);
});

test("a point without a price yet is left out of the pattern", () => {
  const tool = "abcdPattern";
  const values = valuesOf(tool);
  const points = [...pointsOf(values).slice(0, 2), { timestamp: T0 }];
  assert.deepEqual(placedValues(points), values.slice(0, 2));
  const figures = chartPatternFigures(
    tool,
    params(
      { points, currentStep: 3, extendData: undefined },
      pixelsOf(values).slice(0, 3)
    )
  );
  assert.deepEqual(
    figures,
    expectedFigures(tool, DRAWING_DEFAULTS.pattern(tool), 2)
  );
});

test("a saved chart pattern draws its stored properties, and its point marks when selected", () => {
  PATTERN_TOOLS.forEach((tool) => {
    const stored: PatternProperties = {
      ...DRAWING_DEFAULTS.pattern(tool),
      stroke: { color: paletteColor("#ef4444"), width: 3, style: "solid" },
      fill: { visible: false, color: paletteColor("#ef4444", 0.2) },
      showRatios: false,
    };
    const drawing = drawingOf(tool, stored);
    const data = savedOverlay(drawing).extendData;
    assert.deepEqual(chartPatternPropertiesOf(tool, data), stored);
    assert.deepEqual(savedFigures(drawing), expectedFigures(tool, stored));
    assert.equal(typesOf(savedFigures(drawing)).includes("polygon"), false);
    const selected = savedFigures(drawing, true);
    assert.deepEqual(selected, expectedFigures(tool, stored, undefined, true));
    assert.deepEqual(
      selected.slice(-toolPointCount(tool)).map(({ key }) => key),
      Array.from(
        { length: toolPointCount(tool) },
        (_, index) => `selection:${index}`
      )
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Settings and the floating toolbar
// ---------------------------------------------------------------------------------------------

function tablePaths(tool: PatternTool): DrawingFieldPath[] {
  const table = CHART_PATTERN_FIELD_TABLES[tool];
  return [
    ...table.style.map(({ path }) => path),
    ...table.toolbar.flatMap((item) => {
      switch (item.kind) {
        case "template":
        case "field":
          return [];
        default:
          return [item.path];
      }
    }),
  ];
}

test("every chart pattern Settings field and toolbar control reads a property of the drawing", () => {
  PATTERN_TOOLS.forEach((tool) => {
    const values = drawingFieldValues(drawingOf(tool));
    tablePaths(tool).forEach((path) =>
      assert.notEqual(
        fieldValue(values, path),
        undefined,
        `${tool} ${path.join(".")}`
      )
    );
    const table = CHART_PATTERN_FIELD_TABLES[tool];
    assert.deepEqual(table.inputs, []);
    assert.deepEqual(table.text, []);
    assert.deepEqual(table.style.map(({ label }) => label).slice(0, 2), [
      "Label",
      "Border",
    ]);
  });
});

test("Settings offer a Background exactly for the patterns that draw one", () => {
  PATTERN_TOOLS.forEach((tool) => {
    const drawsFill = typesOf(savedFigures(drawingOf(tool))).includes(
      "polygon"
    );
    const table = CHART_PATTERN_FIELD_TABLES[tool];
    assert.equal(
      table.style.some(({ kind }) => kind === "fill"),
      drawsFill,
      tool
    );
    assert.equal(
      table.toolbar.some(({ kind }) => kind === "fill"),
      drawsFill,
      tool
    );
    assert.equal(CHART_PATTERN_FEATURES[tool].fill, drawsFill, tool);
  });
  assert.deepEqual(
    PATTERN_TOOLS.filter((tool) => !CHART_PATTERN_FEATURES[tool].fill),
    ["abcdPattern", "threeDrives"]
  );
});

test("switching the Background off in Settings removes the pattern's fills", () => {
  const drawing = drawingOf("headAndShoulders");
  const field = CHART_PATTERN_FIELD_TABLES.headAndShoulders.style.find(
    ({ label }) => label === "Background"
  );
  assert.ok(field !== undefined);
  const fill = DRAWING_DEFAULTS.pattern("headAndShoulders").fill;
  const edited = drawingWithValue(drawing, field.path, {
    ...fill,
    visible: false,
  });
  assert.ok(edited !== null);
  assert.deepEqual(
    typesOf(savedFigures(drawing)).filter((type) => type === "polygon").length,
    3
  );
  assert.equal(typesOf(savedFigures(edited)).includes("polygon"), false);
});

test("the toolbar's font size and line width restyle the pattern's labels and lines", () => {
  const tool = "xabcdPattern";
  const table = CHART_PATTERN_FIELD_TABLES[tool];
  const pathOf = (kind: "font_size" | "line_width"): DrawingFieldPath => {
    const item = table.toolbar.find((control) => control.kind === kind);
    assert.ok(item !== undefined && item.kind === kind);
    return item.path;
  };
  const drawing = drawingOf(tool);
  const larger = drawingWithValue(drawing, pathOf("font_size"), 18);
  assert.ok(larger !== null);
  const wider = drawingWithValue(larger, pathOf("line_width"), 4);
  assert.ok(wider !== null);
  const defaults = DRAWING_DEFAULTS.pattern(tool);
  const expected: PatternProperties = {
    ...defaults,
    stroke: { ...defaults.stroke, width: 4 },
    textStyle: { ...defaults.textStyle, size: 18 },
  };
  assert.deepEqual(savedFigures(wider), expectedFigures(tool, expected));
  assert.notDeepEqual(savedFigures(wider), savedFigures(drawing));
});
