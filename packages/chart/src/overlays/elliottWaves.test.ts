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
  ELLIOTT_DEGREES,
  elliottWavePrimitives,
  type ElliottTextMeasure,
} from "../drawings/geometry/elliottWaves";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import { ELLIOTT_WAVE_FIELD_TABLES } from "../drawings/settings/elliottWavesFields";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldValue,
  type DrawingField,
} from "../drawings/settings/fieldTypes";
import type {
  Drawing,
  ElliottProperties,
  ElliottTool,
} from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import { toolPointCount, type PatternsFigureOverlay } from "./chartPatterns";
import { elliottPropertiesOf, elliottWaveFigures } from "./elliottWaves";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 1000, height: 600 };
const FINISHED = -1;
const ELLIOTT_TOOLS: readonly ElliottTool[] = [
  "elliottImpulse",
  "elliottCorrection",
  "elliottTriangle",
  "elliottDoubleCombo",
  "elliottTripleCombo",
];

/** Seven pixels per character. */
const MEASURE: ElliottTextMeasure = (text) => text.length * 7;

function valuesOf(tool: ElliottTool): number[] {
  return Array.from({ length: toolPointCount(tool) }, (_, index) =>
    index % 2 === 0 ? 100 + index * 10 : 150 + index * 10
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
    x: 100 + index * 80,
    y: 600 - 2 * value,
  }));
}

function drawingOf(
  tool: ElliottTool,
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

function isElliottTool(tool: string): tool is ElliottTool {
  return ELLIOTT_TOOLS.some((item) => item === tool);
}

function overlayFigures(
  tool: ElliottTool,
  overlay: PatternsFigureOverlay,
  count: number = toolPointCount(tool)
): OverlayFigure[] {
  return elliottWaveFigures(
    tool,
    {
      overlay,
      coordinates: pixelsOf(valuesOf(tool)).slice(0, count),
      bounding: BOX,
      theme: DEFAULT_CHART_THEME,
    },
    MEASURE
  );
}

function savedFigures(drawing: Drawing, selected = false): OverlayFigure[] {
  assert.ok(isElliottTool(drawing.tool));
  return overlayFigures(drawing.tool, {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  });
}

/** The figures the geometry gives for `properties` at the test's pixels. */
function expectedFigures(
  tool: ElliottTool,
  properties: ElliottProperties,
  showOrigin: boolean,
  options: { count?: number; selected?: boolean } = {}
): OverlayFigure[] {
  const coordinates = pixelsOf(valuesOf(tool)).slice(
    0,
    options.count ?? toolPointCount(tool)
  );
  return [
    ...drawingFigures(
      elliottWavePrimitives(tool, properties, coordinates, {
        showOrigin,
        measure: MEASURE,
      }),
      DEFAULT_CHART_THEME
    ),
    ...(options.selected === true
      ? selectionPointFigures(coordinates, DEFAULT_CHART_THEME)
      : []),
  ];
}

/** The texts of the label figures, read back from the geometry for the same properties. */
function labelTexts(
  tool: ElliottTool,
  properties: ElliottProperties,
  showOrigin: boolean
): string[] {
  return elliottWavePrimitives(tool, properties, pixelsOf(valuesOf(tool)), {
    showOrigin,
    measure: MEASURE,
  }).flatMap((item) => (item.kind === "text" ? [item.text] : []));
}

function keysOf(figures: readonly OverlayFigure[]): (string | undefined)[] {
  return figures.map(({ key }) => key);
}

test("every Elliott wave template is registered under its tool's overlay name, one click per point", () => {
  const overlays = getSupportedOverlays();
  ELLIOTT_TOOLS.forEach((tool) => {
    const name = DRAWING_TOOL_DEFINITIONS[tool].overlay;
    assert.ok(overlays.includes(name), name);
    const Template = getOverlayClass(name);
    assert.ok(Template !== null, name);
    assert.equal(new Template().totalStep, toolPointCount(tool) + 1, name);
  });
  assert.deepEqual(ELLIOTT_TOOLS.map(toolPointCount), [6, 4, 6, 4, 6]);
});

test("a wave being drawn shows the default Intermediate labels from the origin's 0", () => {
  const tool = "elliottImpulse";
  const defaults = DRAWING_DEFAULTS.elliott(tool);
  const figures = overlayFigures(
    tool,
    {
      points: pointsOf(valuesOf(tool)).slice(0, 3),
      currentStep: 3,
      extendData: undefined,
    },
    3
  );
  assert.deepEqual(
    figures,
    expectedFigures(tool, defaults, true, { count: 3 })
  );
  assert.deepEqual(keysOf(figures), ["wave", "label:0", "label:1", "label:2"]);
  assert.deepEqual(labelTexts(tool, defaults, true).slice(0, 3), [
    "(0)",
    "(1)",
    "(2)",
  ]);
});

test("a saved wave hides the origin's 0 until it is selected", () => {
  ELLIOTT_TOOLS.forEach((tool) => {
    const stored: ElliottProperties = {
      degree: 5,
      showWave: true,
      stroke: { color: paletteColor("#0ea5e9"), width: 1, style: "solid" },
    };
    const drawing = drawingOf(tool, stored);
    assert.deepEqual(
      elliottPropertiesOf(tool, {
        ...drawingOverlayData(drawing),
        selected: false,
      }),
      stored
    );
    const resting = savedFigures(drawing);
    assert.deepEqual(resting, expectedFigures(tool, stored, false));
    assert.equal(keysOf(resting).includes("label:0"), false, tool);
    const selected = savedFigures(drawing, true);
    assert.deepEqual(
      selected,
      expectedFigures(tool, stored, true, { selected: true })
    );
    assert.equal(keysOf(selected).includes("label:0"), true, tool);
    assert.equal(
      keysOf(selected).filter((key) => key?.startsWith("selection:")).length,
      toolPointCount(tool)
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Settings and the floating toolbar
// ---------------------------------------------------------------------------------------------

function styleField(label: string): DrawingField {
  const field = ELLIOTT_WAVE_FIELD_TABLES.elliottImpulse.style.find(
    (item) => item.label === label
  );
  assert.ok(field !== undefined, label);
  return field;
}

test("every Elliott wave Settings field and toolbar control reads a property of the drawing", () => {
  ELLIOTT_TOOLS.forEach((tool) => {
    const values = drawingFieldValues(drawingOf(tool));
    const table = ELLIOTT_WAVE_FIELD_TABLES[tool];
    [
      ...table.style.map(({ path }) => path),
      ...table.toolbar.flatMap((item) =>
        item.kind === "template" || item.kind === "field" ? [] : [item.path]
      ),
    ].forEach((path) =>
      assert.notEqual(
        fieldValue(values, path),
        undefined,
        `${tool} ${path.join(".")}`
      )
    );
    assert.deepEqual(
      table.style.map(({ label }) => label),
      ["Line", "Show wave", "Degree"]
    );
  });
});

test("the Degree choice lists TradingView's degrees and changes the labels", () => {
  const field = styleField("Degree");
  assert.ok(field.kind === "choice");
  assert.deepEqual(
    field.options.map(({ label }) => label),
    ELLIOTT_DEGREES.map(({ name }) => name)
  );
  const cycle = field.options.find(({ label }) => label === "Cycle");
  const minute = field.options.find(({ label }) => label === "Minute");
  assert.ok(cycle !== undefined && minute !== undefined);

  const drawing = drawingOf("elliottImpulse");
  const asCycle = drawingWithValue(drawing, field.path, cycle.value);
  const asMinute = drawingWithValue(drawing, field.path, minute.value);
  assert.ok(
    asCycle?.tool === "elliottImpulse" && asMinute?.tool === "elliottImpulse"
  );
  assert.deepEqual(labelTexts("elliottImpulse", asCycle.properties, false), [
    "I",
    "II",
    "III",
    "IV",
    "V",
  ]);
  assert.deepEqual(
    savedFigures(asCycle),
    expectedFigures("elliottImpulse", asCycle.properties, false)
  );
  // Minute is a circled degree: each label gets its circle.
  const minuteFigures = savedFigures(asMinute);
  assert.equal(
    keysOf(minuteFigures).filter((key) => key?.startsWith("ring:")).length,
    5
  );
  assert.deepEqual(labelTexts("elliottImpulse", asMinute.properties, false), [
    "i",
    "ii",
    "iii",
    "iv",
    "v",
  ]);
});

test("Show wave off in Settings leaves the labels without the wave line", () => {
  const field = styleField("Show wave");
  const drawing = drawingOf("elliottCorrection");
  const edited = drawingWithValue(drawing, field.path, false);
  assert.ok(edited !== null);
  assert.equal(keysOf(savedFigures(drawing)).includes("wave"), true);
  assert.deepEqual(keysOf(savedFigures(edited)), [
    "label:1",
    "label:2",
    "label:3",
  ]);
});

test("the toolbar's line colour colours the wave and its labels", () => {
  const table = ELLIOTT_WAVE_FIELD_TABLES.elliottImpulse;
  const control = table.toolbar.find(({ kind }) => kind === "line_color");
  assert.ok(control !== undefined && control.kind === "line_color");
  const drawing = drawingOf("elliottImpulse");
  const color = paletteColor("#f43f5e");
  const edited = drawingWithValue(drawing, control.path, color);
  assert.ok(edited?.tool === "elliottImpulse");
  assert.deepEqual(edited.properties.stroke.color, color);
  const figures = savedFigures(edited);
  assert.deepEqual(
    figures,
    expectedFigures("elliottImpulse", edited.properties, false)
  );
  assert.notDeepEqual(figures, savedFigures(drawing));
});
