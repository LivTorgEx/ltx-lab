import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedOverlays,
  type Coordinate,
  type KLineData,
  type OverlayFigure,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import {
  DRAWING_TOOL_DEFINITIONS,
  MEASURE_OVERLAY_NAME,
} from "../drawings/drawingTools";
import {
  decodeDrawingsDocument,
  drawingOverlayData,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import { MEASURER_FIELD_TABLES } from "../drawings/settings/measurersFields";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import type { Drawing, RangeTool } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  setDrawingTickSize,
  type DrawingFigureChart,
  type DrawingFigureOverlay,
  type DrawingFigureParams,
} from "./lines";
import {
  measureFigures,
  RANGE_OVERLAY_NAMES,
  rangeFigures,
  rangeRowsOf,
} from "./measurers";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const FINISHED = -1;
const RANGE_TOOLS: readonly RangeTool[] = [
  "priceRange",
  "dateRange",
  "dateAndPriceRange",
];

const BARS: KLineData[] = Array.from({ length: 10 }, (_, index) => ({
  timestamp: T0 + index * MINUTE,
  open: 100,
  high: 101,
  low: 99,
  close: 100,
  volume: 100 * (index + 1),
}));

function fakeChart(): DrawingFigureChart {
  return {
    getDom: () => null,
    getSymbol: () => ({
      ticker: "BASE-QUOTE",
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
    getDataList: () => BARS,
  };
}

/** Pixels: 10 px per minute from T0; 2 px per price unit, 1000 at the top. */
function pixel(timestamp: number, value: number): Coordinate {
  return { x: ((timestamp - T0) / MINUTE) * 10, y: 1000 - 2 * value };
}

function params(
  chart: DrawingFigureChart,
  overlay: DrawingFigureOverlay
): DrawingFigureParams {
  return {
    chart,
    overlay,
    coordinates: overlay.points.flatMap((point) =>
      point.timestamp === undefined || point.value === undefined
        ? []
        : [pixel(point.timestamp, point.value)]
    ),
    bounding: { width: 800, height: 600 },
    xAxis: {
      convertFromPixel: (x) => Math.round(x / 10),
      convertTimestampToPixel: (timestamp) => ((timestamp - T0) / MINUTE) * 10,
    },
    yAxis: {
      isFromZero: () => true,
      convertToPixel: (value) => 1000 - 2 * value,
    },
    theme: DEFAULT_CHART_THEME,
    measure: (text) => text.length * 7,
  };
}

const POINTS = [
  { timestamp: T0 + 2 * MINUTE, value: 200 },
  { timestamp: T0 + 6 * MINUTE, value: 210 },
];

function rangeDrawing(
  tool: RangeTool,
  properties: JsonValue | null = null
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    POINTS
  );
  assert.ok(created, tool);
  if (properties === null) {
    return created;
  }
  const edited = drawingWithProperties(created, properties);
  assert.ok(edited, `${tool} properties decode`);
  return edited;
}

function saved(drawing: Drawing, selected = false): DrawingFigureOverlay {
  return {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  };
}

function textsOf(figures: readonly OverlayFigure[]): string[] {
  return figures.flatMap((figure) =>
    figure.type === "text" &&
    typeof figure.attrs === "object" &&
    figure.attrs !== null &&
    "text" in figure.attrs &&
    typeof figure.attrs.text === "string"
      ? [figure.attrs.text]
      : []
  );
}

test("every MEASURERS template and the measure are registered under their names", () => {
  const overlays = getSupportedOverlays();
  RANGE_TOOLS.forEach((tool) => {
    assert.equal(
      RANGE_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(RANGE_OVERLAY_NAMES[tool]), tool);
  });
  assert.ok(overlays.includes(MEASURE_OVERLAY_NAME));
});

test("a range is stored and read back with its properties; a bad one is dropped", () => {
  const drawings = RANGE_TOOLS.map((tool) =>
    rangeDrawing(tool, {
      ...DRAWING_DEFAULTS.range(tool),
      extend: true,
      border: { visible: true, width: 2 },
    })
  );
  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument(drawings)),
    drawings
  );
  const [first] = drawings;
  assert.ok(first);
  const document = JSON.stringify({
    schemaVersion: 2,
    drawings: [
      { ...first, id: "one-point", points: first.points.slice(1) },
      {
        ...first,
        id: "bad-colour",
        properties: {
          ...DRAWING_DEFAULTS.range("priceRange"),
          fill: {
            visible: true,
            color: { kind: "palette", hex: "blue", opacity: 1 },
          },
        },
      },
      {
        ...first,
        id: "partial",
        properties: { extend: true, border: { width: -3 } },
      },
    ],
  });
  const decoded = decodeDrawingsDocument(document);
  assert.deepEqual(
    decoded.map(({ id }) => id),
    ["partial"]
  );
  const partial = decoded[0];
  assert.ok(partial?.tool === "priceRange");
  assert.equal(partial.properties.extend, true);
  assert.deepEqual(
    partial.properties.border,
    DRAWING_DEFAULTS.range("priceRange").border
  );
});

test("a date and price range labels the change, percent, ticks, bars, time and the bars' volume", () => {
  const chart = fakeChart();
  setDrawingTickSize(chart, 0.5);
  const drawing = rangeDrawing("dateAndPriceRange");
  assert.deepEqual(
    rangeRowsOf(
      params(chart, saved(drawing)),
      DRAWING_DEFAULTS.range("dateAndPriceRange").stats
    ),
    ["10.00 (5.00%) 20", "4 bars, 4m", "Vol 2.5 K"]
  );
  setDrawingTickSize(chart, null);
  assert.deepEqual(
    textsOf(
      rangeFigures(
        "priceRange",
        params(chart, saved(rangeDrawing("priceRange")))
      )
    ),
    ["10.00 (5.00%)"]
  );
});

test("a range draws nothing until its second point and its point marks only when selected", () => {
  const chart = fakeChart();
  const drawing = rangeDrawing("dateRange");
  assert.deepEqual(
    rangeFigures(
      "dateRange",
      params(chart, {
        points: drawing.points.slice(0, 1),
        currentStep: 2,
        extendData: undefined,
      })
    ),
    []
  );
  const keys = (selected: boolean) =>
    rangeFigures("dateRange", params(chart, saved(drawing, selected))).map(
      ({ key }) => key
    );
  assert.ok(keys(true).includes("selection:0"));
  assert.ok(!keys(false).includes("selection:0"));
  assert.ok(keys(false).includes("arrow:time"));
});

function areaStyles(figures: readonly OverlayFigure[]): string {
  return JSON.stringify(figures.find(({ key }) => key === "area")?.styles);
}

test("the measure renders with the long colour rising and the short colour falling", () => {
  const chart = fakeChart();
  const rising = measureFigures(
    params(chart, {
      points: POINTS,
      currentStep: FINISHED,
      extendData: undefined,
    })
  );
  const falling = measureFigures(
    params(chart, {
      points: [
        { timestamp: T0 + 6 * MINUTE, value: 210 },
        { timestamp: T0 + 8 * MINUTE, value: 190 },
      ],
      currentStep: FINISHED,
      extendData: undefined,
    })
  );
  // The theme's long and short tokens at the measure's area opacity.
  assert.ok(areaStyles(rising).includes("rgba(52, 211, 153, 0.2)"));
  assert.ok(areaStyles(falling).includes("rgba(248, 113, 113, 0.2)"));
  assert.deepEqual(textsOf(rising), [
    "10.00 (5.00%)",
    "4 bars, 4m",
    "Vol 2.5 K",
  ]);
  assert.deepEqual(
    measureFigures(
      params(chart, {
        points: POINTS.slice(0, 1),
        currentStep: 2,
        extendData: undefined,
      })
    ),
    []
  );
});

/**
 * Every field and toolbar control of `table` reads a value of the tool's drawing, and the
 * toggles, choices and numbers it writes (inside the field's limits) are kept by the decoder.
 */
function checkFieldTable(drawing: Drawing, table: DrawingFieldTable): void {
  const values = drawingFieldValues(drawing);
  [...table.inputs, ...table.style, ...table.text].forEach((field) => {
    const name = `${drawing.tool}: ${field.path.join(".")}`;
    const value = fieldValue(values, field.path);
    assert.notEqual(value, undefined, name);
    let next: JsonValue | null = null;
    switch (field.kind) {
      case "toggle":
        next = value !== true;
        break;
      case "number": {
        const current = fieldNumber(values, field.path) ?? 0;
        const step = field.step ?? 1;
        next =
          field.max !== undefined && current + step > field.max
            ? current - step
            : current + step;
        break;
      }
      case "choice":
      case "group_choice":
        next =
          field.options.find((option) => option.value !== value)?.value ?? null;
        break;
      default:
        break;
    }
    if (next !== null) {
      const edited = drawingWithValue(drawing, field.path, next);
      assert.ok(edited, `${name} decodes`);
      assert.deepEqual(
        fieldValue(drawingFieldValues(edited), field.path),
        next,
        name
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

test("the MEASURERS settings fields edit the tools' properties", () => {
  RANGE_TOOLS.forEach((tool) =>
    checkFieldTable(rangeDrawing(tool), MEASURER_FIELD_TABLES[tool])
  );
});
