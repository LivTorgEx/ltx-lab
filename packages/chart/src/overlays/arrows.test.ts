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
import type { ArrowSectionTool } from "../drawings/geometry/arrows";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import type {
  ChartDrawingPoint,
  Drawing,
  DrawingTool,
} from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  ARROW_OVERLAY_NAMES,
  arrowMarkerFigures,
  arrowMarkFigures,
} from "./arrows";
import {
  segmentFigures,
  type DrawingFigureChart,
  type DrawingFigureOverlay,
  type DrawingFigureParams,
} from "./lines";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const FINISHED = -1;
const ARROW_SECTION: readonly ArrowSectionTool[] = [
  "arrowMarker",
  "arrow",
  "arrowMarkUp",
  "arrowMarkDown",
];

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

const POINTS: ChartDrawingPoint[] = [
  { timestamp: T0 + MINUTE, value: 3 },
  { timestamp: T0 + 4 * MINUTE, value: 4 },
];
const PIXELS: Coordinate[] = [
  { x: 100, y: 200 },
  { x: 300, y: 100 },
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

function params(
  overlay: DrawingFigureOverlay,
  coordinates: Coordinate[]
): DrawingFigureParams {
  return {
    chart: fakeChart(),
    overlay,
    coordinates,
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

test("every ARROWS template is registered under the name the tool table gives", () => {
  const overlays = getSupportedOverlays();
  ARROW_SECTION.forEach((tool) => {
    assert.equal(
      ARROW_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(ARROW_OVERLAY_NAMES[tool]), tool);
  });
});

test("the Arrow is a trend line with an arrow at its second point", () => {
  const figures = segmentFigures(
    "arrow",
    params(saved(drawingOf("arrow")), PIXELS)
  );
  assert.deepEqual(keysOf(figures), ["line", "end:right"]);
  const head = figures.find(({ key }) => key === "end:right");
  assert.ok(JSON.stringify(head?.attrs).includes('{"x":300,"y":100}'));
  // Its Left end field adds an arrow at the first point.
  const defaults = DRAWING_DEFAULTS.segment("arrow");
  const both = drawingOf("arrow", { ...defaults, leftEnd: "arrow" });
  assert.deepEqual(
    keysOf(segmentFigures("arrow", params(saved(both), PIXELS))),
    ["line", "end:left", "end:right"]
  );
});

test("an arrow marker draws its filled arrow and its text; selected, its point marks", () => {
  const defaults = DRAWING_DEFAULTS.arrowMark("arrowMarker");
  const drawing = drawingOf("arrowMarker", {
    ...defaults,
    text: { ...defaults.text, content: "Entry" },
  });
  const figures = arrowMarkerFigures(params(saved(drawing, true), PIXELS));
  assert.deepEqual(keysOf(figures), [
    "arrow",
    "text",
    "selection:0",
    "selection:1",
  ]);
  assert.equal(figures[0]?.type, "polygon");
  assert.equal(figures[0]?.ignoreEvent, false);
  // While it is drawn: the defaults, no text.
  assert.deepEqual(
    keysOf(
      arrowMarkerFigures(
        params(
          { points: POINTS, currentStep: 2, extendData: undefined },
          PIXELS
        )
      )
    ),
    ["arrow"]
  );
});

test("an arrow mark up and down sit on their point", () => {
  const at: Coordinate = { x: 120, y: 80 };
  (["arrowMarkUp", "arrowMarkDown"] as const).forEach((tool) => {
    const figures = arrowMarkFigures(
      tool,
      params(saved(drawingOf(tool)), [at])
    );
    assert.deepEqual(keysOf(figures), ["arrow"]);
    assert.ok(JSON.stringify(figures[0]?.attrs).includes('{"x":120,"y":80}'));
  });
  assert.deepEqual(
    arrowMarkFigures(
      "arrowMarkUp",
      params(saved(drawingOf("arrowMarkUp")), [])
    ),
    []
  );
});
