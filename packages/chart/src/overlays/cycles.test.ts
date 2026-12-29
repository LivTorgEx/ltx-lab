import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getOverlayClass,
  getSupportedOverlays,
  type Coordinate,
  type OverlayFigure,
  type OverlayPerformEventParams,
  type Point,
} from "klinecharts";

import { paletteColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import { drawingFigures, selectionPointFigures } from "../drawings/figures";
import { cyclePrimitives } from "../drawings/geometry/cycles";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import { CYCLE_FIELD_TABLES } from "../drawings/settings/cyclesFields";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldValue,
} from "../drawings/settings/fieldTypes";
import type { CycleProperties, CycleTool, Drawing } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import { toolPointCount, type PatternsFigureOverlay } from "./chartPatterns";
import {
  cycleFigures,
  cyclePropertiesOf,
  levelAnchorsAtDragged,
  levelSecondAnchor,
} from "./cycles";
import { pointTimeLabelFigures } from "./lines";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 1000, height: 600 };
const FINISHED = -1;
const CYCLE_TOOLS: readonly CycleTool[] = [
  "cyclicLines",
  "timeCycles",
  "sineLine",
];
const POINTS = [
  { timestamp: T0, value: 100 },
  { timestamp: T0 + 20 * MINUTE, value: 140 },
];
const PIXELS: Coordinate[] = [
  { x: 200, y: 400 },
  { x: 400, y: 320 },
];

function drawingOf(
  tool: CycleTool,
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

function isCycleTool(tool: string): tool is CycleTool {
  return CYCLE_TOOLS.some((item) => item === tool);
}

function overlayFigures(
  tool: CycleTool,
  overlay: PatternsFigureOverlay,
  coordinates: readonly Coordinate[] = PIXELS
): OverlayFigure[] {
  return cycleFigures(tool, {
    overlay,
    coordinates,
    bounding: BOX,
    theme: DEFAULT_CHART_THEME,
  });
}

function savedFigures(drawing: Drawing, selected = false): OverlayFigure[] {
  assert.ok(isCycleTool(drawing.tool));
  return overlayFigures(drawing.tool, {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  });
}

function expectedFigures(
  tool: CycleTool,
  properties: CycleProperties,
  selected = false
): OverlayFigure[] {
  return [
    ...drawingFigures(
      cyclePrimitives(tool, properties, PIXELS, BOX),
      DEFAULT_CHART_THEME
    ),
    ...(selected ? selectionPointFigures(PIXELS, DEFAULT_CHART_THEME) : []),
  ];
}

function typesOf(figures: readonly OverlayFigure[]): string[] {
  return figures.map(({ type }) => type);
}

function performParams(
  points: Array<Partial<Point>>,
  performPointIndex: number
): OverlayPerformEventParams {
  const performPoint = points[performPointIndex];
  assert.ok(performPoint !== undefined);
  return {
    currentStep: FINISHED,
    mode: "normal",
    points,
    performPointIndex,
    performPoint,
  };
}

test("every cycle template is registered under its tool's overlay name with two clicks", () => {
  const overlays = getSupportedOverlays();
  CYCLE_TOOLS.forEach((tool) => {
    const name = DRAWING_TOOL_DEFINITIONS[tool].overlay;
    assert.ok(overlays.includes(name), name);
    const Template = getOverlayClass(name);
    assert.ok(Template !== null, name);
    const overlay = new Template();
    assert.equal(overlay.totalStep, 3, name);
    // Cyclic lines and time cycles mark time only: no price band on the y axis. The chart
    // draws the time band and labels (`pointTimeLabelFigures`), kept whole on the time axis.
    assert.equal(overlay.needDefaultYAxisFigure, tool === "sineLine", name);
    assert.equal(overlay.needDefaultXAxisFigure, false, name);
    assert.equal(overlay.createXAxisFigures, pointTimeLabelFigures, name);
  });
  assert.deepEqual(CYCLE_TOOLS.map(toolPointCount), [2, 2, 2]);
});

test("time cycles keep both anchors on one price while drawn and dragged", () => {
  const Template = getOverlayClass(DRAWING_TOOL_DEFINITIONS.timeCycles.overlay);
  assert.ok(Template !== null);
  const timeCycles = new Template();
  assert.equal(timeCycles.performEventMoveForDrawing, levelSecondAnchor);
  assert.equal(timeCycles.performEventPressedMove, levelAnchorsAtDragged);
  ["cyclicLines", "sineLine"].forEach((tool) => {
    assert.ok(isCycleTool(tool));
    const Other = getOverlayClass(DRAWING_TOOL_DEFINITIONS[tool].overlay);
    assert.ok(Other !== null);
    const other = new Other();
    assert.notEqual(other.performEventMoveForDrawing, levelSecondAnchor, tool);
    assert.notEqual(other.performEventPressedMove, levelAnchorsAtDragged, tool);
  });

  // Placing the second anchor: it takes the first one's price.
  const drawn: Array<Partial<Point>> = [
    { timestamp: T0, value: 100 },
    { timestamp: T0 + MINUTE, value: 130 },
  ];
  levelSecondAnchor(performParams(drawn, 1));
  assert.deepEqual(drawn, [
    { timestamp: T0, value: 100 },
    { timestamp: T0 + MINUTE, value: 100 },
  ]);
  // Before the first anchor has a price nothing moves.
  const unplaced: Array<Partial<Point>> = [{ timestamp: T0 }, { value: 130 }];
  levelSecondAnchor(performParams(unplaced, 1));
  assert.deepEqual(unplaced, [{ timestamp: T0 }, { value: 130 }]);

  // Dragging either anchor moves both to the dragged price.
  const dragged: Array<Partial<Point>> = [
    { timestamp: T0, value: 100 },
    { timestamp: T0 + MINUTE, value: 125 },
  ];
  levelAnchorsAtDragged(performParams(dragged, 1));
  assert.deepEqual(
    dragged.map(({ value }) => value),
    [125, 125]
  );
  const first: Array<Partial<Point>> = [
    { timestamp: T0, value: 90 },
    { timestamp: T0 + MINUTE, value: 125 },
  ];
  levelAnchorsAtDragged(performParams(first, 0));
  assert.deepEqual(
    first.map(({ value }) => value),
    [90, 90]
  );
});

test("a cycle being drawn draws the tool's defaults once both anchors are placed", () => {
  CYCLE_TOOLS.forEach((tool) => {
    assert.deepEqual(
      overlayFigures(
        tool,
        { points: POINTS.slice(0, 1), currentStep: 2, extendData: undefined },
        PIXELS.slice(0, 1)
      ),
      [],
      tool
    );
    assert.deepEqual(
      overlayFigures(tool, {
        points: POINTS,
        currentStep: 2,
        extendData: undefined,
      }),
      expectedFigures(tool, DRAWING_DEFAULTS.cycle(tool)),
      tool
    );
  });
  // From anchors 200 px apart at x 200: lines at 200, 400, 600, 800 and 1000.
  assert.equal(
    overlayFigures("cyclicLines", {
      points: POINTS,
      currentStep: 2,
      extendData: undefined,
    }).length,
    5
  );
});

test("a saved cycle draws its stored properties, and its point marks when selected", () => {
  CYCLE_TOOLS.forEach((tool) => {
    const stored: CycleProperties = {
      stroke: { color: paletteColor("#84cc16"), width: 3, style: "dotted" },
      fill: { visible: false, color: paletteColor("#84cc16", 0.1) },
    };
    const drawing = drawingOf(tool, stored);
    assert.deepEqual(
      cyclePropertiesOf(tool, {
        ...drawingOverlayData(drawing),
        selected: false,
      }),
      stored
    );
    assert.deepEqual(
      savedFigures(drawing),
      expectedFigures(tool, stored),
      tool
    );
    assert.equal(typesOf(savedFigures(drawing)).includes("polygon"), false);
    const selected = savedFigures(drawing, true);
    assert.deepEqual(selected, expectedFigures(tool, stored, true), tool);
    assert.deepEqual(
      selected.slice(-2).map(({ key }) => key),
      ["selection:0", "selection:1"]
    );
  });
});

// ---------------------------------------------------------------------------------------------
// Settings and the floating toolbar
// ---------------------------------------------------------------------------------------------

test("every cycle Settings field and toolbar control reads a property of the drawing", () => {
  CYCLE_TOOLS.forEach((tool) => {
    const values = drawingFieldValues(drawingOf(tool));
    const table = CYCLE_FIELD_TABLES[tool];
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
  });
  assert.deepEqual(
    CYCLE_TOOLS.map((tool) =>
      CYCLE_FIELD_TABLES[tool].style.map(({ label }) => label)
    ),
    [["Lines"], ["Line", "Background"], ["Lines"]]
  );
});

test("Settings offer a Background only for time cycles, which fill their arcs", () => {
  CYCLE_TOOLS.forEach((tool) => {
    const drawsFill = typesOf(savedFigures(drawingOf(tool))).includes(
      "polygon"
    );
    const table = CYCLE_FIELD_TABLES[tool];
    assert.equal(drawsFill, tool === "timeCycles", tool);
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
  });

  const drawing = drawingOf("timeCycles");
  const field = CYCLE_FIELD_TABLES.timeCycles.style.find(
    ({ label }) => label === "Background"
  );
  assert.ok(field !== undefined);
  const edited = drawingWithValue(drawing, field.path, {
    ...DRAWING_DEFAULTS.cycle("timeCycles").fill,
    visible: false,
  });
  assert.ok(edited !== null);
  assert.equal(typesOf(savedFigures(edited)).includes("polygon"), false);
  assert.ok(typesOf(savedFigures(edited)).every((type) => type === "line"));
});

test("the toolbar's line style and width restyle every cyclic line", () => {
  const table = CYCLE_FIELD_TABLES.cyclicLines;
  const styleControl = table.toolbar.find(({ kind }) => kind === "line_style");
  const widthControl = table.toolbar.find(({ kind }) => kind === "line_width");
  assert.ok(
    styleControl?.kind === "line_style" && widthControl?.kind === "line_width"
  );
  const drawing = drawingOf("cyclicLines");
  const dashed = drawingWithValue(drawing, styleControl.path, "dashed");
  assert.ok(dashed !== null);
  const wide = drawingWithValue(dashed, widthControl.path, 4);
  assert.ok(wide?.tool === "cyclicLines");
  const defaults = DRAWING_DEFAULTS.cycle("cyclicLines");
  const expected: CycleProperties = {
    ...defaults,
    stroke: { ...defaults.stroke, style: "dashed", width: 4 },
  };
  assert.deepEqual(wide.properties, expected);
  assert.deepEqual(
    savedFigures(wide),
    expectedFigures("cyclicLines", expected)
  );
  assert.notDeepEqual(savedFigures(wide), savedFigures(drawing));
});
