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
import { handleFigureKey } from "../drawings/handles";
import {
  decodeDrawingsDocument,
  drawingOverlayData,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import { POSITION_TOOL_FIELD_TABLES } from "../drawings/settings/positionToolsFields";
import {
  drawingFieldValues,
  drawingPointNames,
  drawingWithPointPrice,
  drawingWithValue,
  fieldColor,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import type { Drawing, PositionTool } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  setDrawingTickSize,
  type DrawingFigureChart,
  type DrawingFigureOverlay,
  type DrawingFigureParams,
} from "./lines";
import {
  placementScale,
  placePosition,
  POSITION_OVERLAY_NAMES,
  positionFigures,
  positionYAxisFigures,
  recordPlacementScale,
} from "./positionTools";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const FINISHED = -1;
const TOOLS: readonly PositionTool[] = ["longPosition", "shortPosition"];

/** Ten one-minute bars around 100; the bar at minute 4 reaches 111. */
const BARS: KLineData[] = Array.from({ length: 10 }, (_, index) => ({
  timestamp: T0 + index * MINUTE,
  open: 100,
  high: index === 4 ? 111 : 101,
  low: 99,
  close: 100,
  volume: 100,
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

/** Entry 100 at minute 2, profit 110 and stop 95 at minute 6. */
const LONG_POINTS = [
  { timestamp: T0 + 2 * MINUTE, value: 100 },
  { timestamp: T0 + 6 * MINUTE, value: 110 },
  { timestamp: T0 + 6 * MINUTE, value: 95 },
];
/** Entry 100 at minute 2, profit 92 and stop 104 at minute 6. */
const SHORT_POINTS = [
  { timestamp: T0 + 2 * MINUTE, value: 100 },
  { timestamp: T0 + 6 * MINUTE, value: 92 },
  { timestamp: T0 + 6 * MINUTE, value: 104 },
];

function positionDrawing(
  tool: PositionTool,
  properties: JsonValue | null = null
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    tool === "longPosition" ? LONG_POINTS : SHORT_POINTS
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

test("both position templates are registered under their tools' names", () => {
  const overlays = getSupportedOverlays();
  TOOLS.forEach((tool) => {
    assert.equal(
      POSITION_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(POSITION_OVERLAY_NAMES[tool]), tool);
  });
});

test("a position is stored and read back with its inputs; a bad one is dropped", () => {
  const drawings = TOOLS.map((tool) =>
    positionDrawing(tool, {
      ...DRAWING_DEFAULTS.riskReward(tool),
      inputs: {
        accountSize: 5000,
        lotSize: 2,
        risk: 40,
        riskDisplayMode: "money",
        leverage: 3,
        qtyPrecision: 1,
      },
      compact: true,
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
      { ...first, id: "two-points", points: first.points.slice(0, 2) },
      {
        ...first,
        id: "bad-colour",
        properties: {
          ...DRAWING_DEFAULTS.riskReward("longPosition"),
          profitFill: {
            visible: true,
            color: { kind: "palette", hex: "green", opacity: 1 },
          },
        },
      },
      {
        ...first,
        id: "partial",
        properties: { inputs: { lotSize: -1, leverage: null, risk: 10 } },
      },
    ],
  });
  const decoded = decodeDrawingsDocument(document);
  assert.deepEqual(
    decoded.map(({ id }) => id),
    ["partial"]
  );
  const partial = decoded[0];
  assert.ok(partial?.tool === "longPosition");
  // A negative lot size falls back to the default; the valid inputs are kept.
  assert.deepEqual(partial.properties.inputs, {
    ...DRAWING_DEFAULTS.riskReward("longPosition").inputs,
    risk: 10,
  });
});

test("a long position closes at the first touched level and labels its result when selected", () => {
  const chart = fakeChart();
  setDrawingTickSize(chart, 0.5);
  const drawing = positionDrawing("longPosition");
  const figures = positionFigures(
    "longPosition",
    params(chart, saved(drawing, true))
  );
  // The bar at minute 4 reaches the target: 10 × Qty 50 = 500 on an account of 1000.
  assert.deepEqual(textsOf(figures), [
    "Target: 10.00 (10.00%) 20, Amount: 500.00",
    "Stop: 5.00 (5.00%) 10, Amount: 250.00",
    "Closed P&L: 500.00, Qty: 50",
    "Risk/Reward Ratio: 2.00",
    "Balance: 1500.00",
  ]);
  assert.deepEqual(figures.find(({ key }) => key === "trade")?.attrs, {
    coordinates: [pixel(T0 + 2 * MINUTE, 100), pixel(T0 + 4 * MINUTE, 110)],
  });
  const keys = figures.map(({ key }) => key);
  (["profit", "stop", "end"] as const).forEach((name) => {
    assert.ok(keys.includes(handleFigureKey(name)), name);
  });
  setDrawingTickSize(chart, null);
});

test("a short position touched at its stop closes there with a loss (compact stats)", () => {
  const chart = fakeChart();
  const drawing = positionDrawing("shortPosition", {
    ...DRAWING_DEFAULTS.riskReward("shortPosition"),
    compact: true,
  });
  const figures = positionFigures(
    "shortPosition",
    params(chart, saved(drawing, true))
  );
  // Entry 100, profit 92, stop 104: Qty 250 / 4 = 62.5; the bar at minute 4 reaches 104.
  assert.deepEqual(textsOf(figures).slice(-2), ["-250.00, 62.5", "2.00"]);
  assert.deepEqual(figures.find(({ key }) => key === "trade")?.attrs, {
    coordinates: [pixel(T0 + 2 * MINUTE, 100), pixel(T0 + 4 * MINUTE, 104)],
  });
});

test("a position whose bars touch neither level stays open at the last close", () => {
  const chart = fakeChart();
  const created = newDrawing(
    newDrawingBase({ id: "open_1", zIndex: 0, updatedAt: 1 }),
    "longPosition",
    [
      { timestamp: T0 + 5 * MINUTE, value: 100 },
      { timestamp: T0 + 9 * MINUTE, value: 110 },
      { timestamp: T0 + 9 * MINUTE, value: 95 },
    ]
  );
  assert.ok(created);
  const figures = positionFigures(
    "longPosition",
    params(chart, saved(created, true))
  );
  assert.deepEqual(textsOf(figures).slice(-2), [
    "Open P&L: 0.00, Qty: 50",
    "Risk/Reward Ratio: 2.00",
  ]);
  assert.deepEqual(figures.find(({ key }) => key === "trade")?.attrs, {
    coordinates: [pixel(T0 + 5 * MINUTE, 100), pixel(T0 + 9 * MINUTE, 100)],
  });
});

test("the stats show while selected, while placed or always; the handles only when selected", () => {
  const chart = fakeChart();
  const drawing = positionDrawing("longPosition");
  const idle = positionFigures("longPosition", params(chart, saved(drawing)));
  assert.deepEqual(textsOf(idle), []);
  assert.ok(!idle.some(({ key }) => key === handleFigureKey("profit")));
  assert.ok(idle.some(({ key }) => key === "profit"));
  assert.ok(idle.some(({ key }) => key === "stop"));
  assert.ok(idle.some(({ key }) => key === "entry"));
  const placing = positionFigures(
    "longPosition",
    params(chart, {
      points: drawing.points,
      currentStep: 1,
      extendData: undefined,
    })
  );
  assert.ok(textsOf(placing).length > 0);
  const always = positionFigures(
    "longPosition",
    params(
      chart,
      saved(
        positionDrawing("longPosition", {
          ...DRAWING_DEFAULTS.riskReward("longPosition"),
          alwaysShowStats: true,
        })
      )
    )
  );
  assert.ok(textsOf(always).length > 0);
  assert.deepEqual(
    positionFigures(
      "longPosition",
      params(chart, {
        points: drawing.points.slice(0, 1),
        currentStep: 1,
        extendData: undefined,
      })
    ),
    []
  );
});

test("the price axis shows the entry, profit and stop prices unless the labels are off", () => {
  const chart = fakeChart();
  const drawing = positionDrawing("longPosition");
  assert.deepEqual(
    textsOf(
      positionYAxisFigures("longPosition", params(chart, saved(drawing)))
    ),
    ["100.00", "110.00", "95.00"]
  );
  const hidden = positionDrawing("longPosition", {
    ...DRAWING_DEFAULTS.riskReward("longPosition"),
    showPriceLabels: false,
  });
  assert.deepEqual(
    positionYAxisFigures("longPosition", params(chart, saved(hidden))),
    []
  );
});

test("one click places the profit and stop a tenth of the visible prices away, 20 bars on", () => {
  const chart = fakeChart();
  // The pane shows 600 px of 2 px per price unit: a span of 300.
  const scale = placementScale(
    chart,
    { convertFromPixel: (y) => (1000 - y) / 2 },
    600
  );
  const placed = (tool: PositionTool): Array<Partial<Point>> => {
    const points: Array<Partial<Point>> = [
      { dataIndex: 3, timestamp: T0 + 3 * MINUTE, value: 100 },
    ];
    recordPlacementScale(points, scale);
    placePosition(tool, {
      currentStep: 1,
      mode: "normal",
      points,
      performPointIndex: 0,
      performPoint: { dataIndex: 3, value: 100 },
    });
    return points;
  };
  // Bar 23 lies 14 bars past the last bar (minute 9).
  const end = T0 + 23 * MINUTE;
  assert.deepEqual(placed("longPosition"), [
    { dataIndex: 3, timestamp: T0 + 3 * MINUTE, value: 100 },
    { dataIndex: 23, timestamp: end, value: 130 },
    { dataIndex: 23, timestamp: end, value: 70 },
  ]);
  assert.deepEqual(
    placed("shortPosition").map(({ value }) => value),
    [100, 70, 130]
  );
  // A position whose scale was never recorded, or a moved later point, is left as it is.
  const unrecorded: Array<Partial<Point>> = [{ dataIndex: 3, value: 100 }];
  placePosition("longPosition", {
    currentStep: 1,
    mode: "normal",
    points: unrecorded,
    performPointIndex: 0,
    performPoint: { dataIndex: 3, value: 100 },
  });
  assert.equal(unrecorded.length, 1);
  const later: Array<Partial<Point>> = [
    { dataIndex: 3, value: 100 },
    { dataIndex: 5, value: 90 },
  ];
  recordPlacementScale(later, scale);
  placePosition("longPosition", {
    currentStep: 2,
    mode: "normal",
    points: later,
    performPointIndex: 1,
    performPoint: { dataIndex: 5, value: 90 },
  });
  assert.deepEqual(later, [
    { dataIndex: 3, value: 100 },
    { dataIndex: 5, value: 90 },
  ]);
});

/**
 * Every property field and toolbar control of `table` reads a value of the tool's drawing,
 * and the toggles, choices and numbers it writes (inside the field's limits) are kept by the
 * decoder. A point price is a point of the drawing, not a property.
 */
function checkFieldTable(drawing: Drawing, table: DrawingFieldTable): void {
  const values = drawingFieldValues(drawing);
  [...table.inputs, ...table.style, ...table.text].forEach((field) => {
    if (field.kind === "point_price") {
      return;
    }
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

test("the position settings fields edit the tools' inputs and style", () => {
  TOOLS.forEach((tool) =>
    checkFieldTable(positionDrawing(tool), POSITION_TOOL_FIELD_TABLES[tool])
  );
  // A leverage set in the Inputs tab limits the quantity of the drawn position.
  const levered = drawingWithValue(
    positionDrawing("longPosition"),
    ["inputs", "leverage"],
    2
  );
  assert.ok(levered);
  const chart = fakeChart();
  const figures = positionFigures(
    "longPosition",
    params(chart, saved(levered, true))
  );
  assert.ok(textsOf(figures).includes("Closed P&L: 200.00, Qty: 20"));
});

test("the position Inputs have the entry, profit and stop prices, which move the points and name the Coordinates rows", () => {
  TOOLS.forEach((tool) => {
    const table = POSITION_TOOL_FIELD_TABLES[tool];
    assert.deepEqual(
      table.inputs.map(({ label }) => label),
      [
        "Account size",
        "Lot size",
        "Risk",
        "Risk mode",
        "Leverage",
        "Entry price",
        "Profit level",
        "Stop level",
        "Qty precision",
      ],
      tool
    );
    assert.deepEqual(
      table.inputs.flatMap((field) =>
        field.kind === "point_price" ? [field.point] : []
      ),
      [0, 1, 2],
      tool
    );
    assert.deepEqual(drawingPointNames(table, 3), [
      "Entry price",
      "Profit level",
      "Stop level",
    ]);
  });
  // A tool without point fields keeps the numbered rows.
  assert.deepEqual(drawingPointNames(null, 2), ["#1", "#2"]);
  assert.deepEqual(
    drawingPointNames({ inputs: [], style: [], text: [], toolbar: [] }, 1),
    ["#1"]
  );

  // A Stop level of 98 moves the stop point only; the position is sized for it.
  const drawing = positionDrawing("longPosition");
  const moved = drawingWithPointPrice(drawing, 2, 98);
  assert.ok(moved);
  assert.deepEqual(moved.points, [
    LONG_POINTS[0],
    LONG_POINTS[1],
    { timestamp: T0 + 6 * MINUTE, value: 98 },
  ]);
  assert.deepEqual(moved.properties, drawing.properties);
  // Risk 250 over a stop distance of 2: Qty 125; the bar at minute 4 reaches the target.
  assert.deepEqual(
    textsOf(
      positionFigures("longPosition", params(fakeChart(), saved(moved, true)))
    ),
    [
      "Target: 10.00 (10.00%), Amount: 1250.00",
      "Stop: 2.00 (2.00%), Amount: 250.00",
      "Closed P&L: 1250.00, Qty: 125",
      "Risk/Reward Ratio: 5.00",
      "Balance: 2250.00",
    ]
  );
  // No such point, or a price that is not a number: no drawing.
  assert.equal(drawingWithPointPrice(drawing, 3, 98), null);
  assert.equal(drawingWithPointPrice(drawing, -1, 98), null);
  assert.equal(drawingWithPointPrice(drawing, 0, Number.NaN), null);
});
