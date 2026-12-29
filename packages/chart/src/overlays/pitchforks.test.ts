import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedOverlays,
  type Coordinate,
  type OverlayFigure,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { drawingLineStyle } from "../drawings/drawingStyles";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import {
  drawingFieldValues,
  drawingWithTool,
  drawingWithValue,
  fieldColor,
  fieldNumber,
  fieldValue,
} from "../drawings/settings/fieldTypes";
import { PITCHFORK_FIELD_TABLES } from "../drawings/settings/pitchforksFields";
import type { Drawing, PitchforkTool } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import type {
  DrawingFigureChart,
  DrawingFigureOverlay,
  DrawingFigureParams,
} from "./lines";
import {
  PITCHFORK_OVERLAY_NAMES,
  pitchforkFigures,
  pitchforkPropertiesOf,
} from "./pitchforks";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";
const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 1000, height: 600 };
const FINISHED = -1;
const TOOLS: readonly PitchforkTool[] = [
  "pitchfork",
  "schiffPitchfork",
  "modifiedSchiffPitchfork",
  "insidePitchfork",
];

const CHART: DrawingFigureChart = {
  getDom: () => null,
  getSymbol: () => ({ ticker: SYMBOL, pricePrecision: 2, volumePrecision: 0 }),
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

const POINTS = [
  { timestamp: T0, value: 100 },
  { timestamp: T0 + 10 * MINUTE, value: 120 },
  { timestamp: T0 + 20 * MINUTE, value: 110 },
];
const PIXELS = [
  { x: 100, y: 300 },
  { x: 200, y: 100 },
  { x: 300, y: 200 },
];

function figureParams(
  overlay: DrawingFigureOverlay,
  coordinates: Coordinate[] = PIXELS
): DrawingFigureParams {
  return {
    chart: CHART,
    overlay,
    coordinates,
    bounding: BOX,
    xAxis: null,
    yAxis: null,
    theme: DEFAULT_CHART_THEME,
    measure: (text, style) => text.length * style.size * 0.6,
  };
}

function drawingOf(
  tool: PitchforkTool,
  properties: JsonValue | null = null
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    POINTS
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

test("every PITCHFORKS template is registered under the name the tool table gives", () => {
  const overlays = getSupportedOverlays();
  TOOLS.forEach((tool) => {
    assert.equal(
      PITCHFORK_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(PITCHFORK_OVERLAY_NAMES[tool]));
  });
});

test("a pitchfork being drawn draws the defaults: its handle, then the whole fork", () => {
  const twoPoints = pitchforkFigures(
    "pitchfork",
    figureParams(
      { points: POINTS.slice(0, 2), currentStep: 3, extendData: undefined },
      PIXELS.slice(0, 2)
    )
  );
  assert.deepEqual(keysOf(twoPoints), ["handle"]);
  assert.deepEqual(
    twoPoints[0]?.styles,
    drawingLineStyle(
      DRAWING_DEFAULTS.pitchfork("pitchfork").median.stroke,
      DEFAULT_CHART_THEME
    )
  );
  const whole = pitchforkFigures(
    "pitchfork",
    figureParams({ points: POINTS, currentStep: 4, extendData: undefined })
  );
  assert.deepEqual(keysOf(whole).slice(-2), ["median", "base"]);
  assert.equal(
    keysOf(whole).filter((key) => key?.startsWith("level:")).length,
    4
  );
});

test("a saved pitchfork draws its stored levels and median, and its marks when selected", () => {
  const defaults = DRAWING_DEFAULTS.pitchfork("schiffPitchfork");
  const drawing = drawingOf("schiffPitchfork", {
    ...defaults,
    levels: defaults.levels.map((level) =>
      level.coeff === 0.5 ? { ...level, visible: false } : level
    ),
    fill: { ...defaults.fill, visible: false },
  });
  const properties = pitchforkPropertiesOf(
    "schiffPitchfork",
    savedOverlay(drawing).extendData
  );
  assert.equal(properties.levels[2]?.visible, false);
  assert.deepEqual(
    keysOf(
      pitchforkFigures("schiffPitchfork", figureParams(savedOverlay(drawing)))
    ),
    ["level:5:upper", "level:5:lower", "median", "base", "origin"]
  );
  assert.deepEqual(
    keysOf(
      pitchforkFigures(
        "schiffPitchfork",
        figureParams(savedOverlay(drawing, true))
      )
    ).slice(-3),
    ["selection:0", "selection:1", "selection:2"]
  );
});

test("the PITCHFORKS settings fields edit the tools' properties", () => {
  TOOLS.forEach((tool) => {
    const drawing = drawingOf(tool);
    const table = PITCHFORK_FIELD_TABLES[tool];
    const values = drawingFieldValues(drawing);
    // The Style select's value is the drawing's tool, not a property (the next test).
    table.style
      .filter((field) => field.kind !== "tool")
      .forEach((field) =>
        assert.notEqual(fieldValue(values, field.path), undefined)
      );
    const extended = drawingWithValue(drawing, ["extendLines"], true);
    assert.ok(extended);
    assert.equal(
      fieldValue(drawingFieldValues(extended), ["extendLines"]),
      true
    );
    assert.deepEqual(
      table.toolbar.map(({ kind }) => kind),
      ["template", "line_color", "line_width"]
    );
    assert.ok(fieldColor(values, ["median", "stroke", "color"]));
    assert.equal(fieldNumber(values, ["levelsStroke", "width"]), 2);
  });
});

test("the PITCHFORKS Style select switches a pitchfork to every pitchfork in place", () => {
  const edited = {
    ...DRAWING_DEFAULTS.pitchfork("pitchfork"),
    extendLines: true,
  };
  TOOLS.forEach((tool) => {
    const drawing = drawingOf(tool, edited);
    const style = PITCHFORK_FIELD_TABLES[tool].style.find(
      (field) => field.kind === "tool"
    );
    assert.ok(style?.kind === "tool", `the ${tool} has the Style select`);
    assert.deepEqual(
      new Set(style.options.map(({ value }) => value)),
      new Set(TOOLS)
    );
    style.options.forEach(({ value }) => {
      const chosen = TOOLS.find((candidate) => candidate === value);
      assert.ok(chosen, `${value} is a pitchfork`);
      const switched = drawingWithTool(drawing, chosen);
      assert.ok(switched, `a ${tool} switches to a ${chosen}`);
      assert.equal(switched.tool, chosen);
      assert.equal(switched.id, drawing.id);
      assert.deepEqual(switched.points, drawing.points);
      assert.deepEqual(
        drawingFieldValues(switched),
        drawingFieldValues(drawing)
      );
      // It draws as the chosen pitchfork, with the properties edited before.
      assert.deepEqual(
        pitchforkFigures(chosen, figureParams(savedOverlay(switched))),
        pitchforkFigures(
          chosen,
          figureParams(savedOverlay(drawingOf(chosen, edited)))
        )
      );
    });
  });
  // Each style starts the median at another origin, so the choice changes the drawing.
  const medians = TOOLS.map((tool) => {
    const median = pitchforkFigures(
      tool,
      figureParams(savedOverlay(drawingOf(tool)))
    ).find(({ key }) => key === "median");
    assert.ok(median, `the ${tool} draws its median`);
    return JSON.stringify(median.attrs);
  });
  assert.equal(new Set(medians).size, TOOLS.length);
});
