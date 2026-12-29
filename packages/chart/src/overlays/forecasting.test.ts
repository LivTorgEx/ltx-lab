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
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import {
  decodeDrawingsDocument,
  drawingOverlayData,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import {
  FORECASTING_FIELD_TABLES,
  type ForecastingTool,
} from "../drawings/settings/forecastingFields";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import type { ChartDrawingPoint, Drawing } from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  barsPatternFigures,
  FORECASTING_OVERLAY_NAMES,
  ghostFeedFigures,
  positionForecastFigures,
  sectorFigures,
} from "./forecasting";
import {
  setDrawingTickSize,
  type DrawingFigureChart,
  type DrawingFigureOverlay,
  type DrawingFigureParams,
} from "./lines";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const FINISHED = -1;
const TOOLS: readonly ForecastingTool[] = [
  "positionForecast",
  "barsPattern",
  "ghostFeed",
  "sector",
];

/** Ten one-minute bars rising by 8: open 64, high 80, low 48, close 72 at minute 0. */
const BARS: KLineData[] = Array.from({ length: 10 }, (_, index) => ({
  timestamp: T0 + index * MINUTE,
  open: 64 + 8 * index,
  high: 80 + 8 * index,
  low: 48 + 8 * index,
  close: 72 + 8 * index,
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

function at(minute: number, value: number): ChartDrawingPoint {
  return { timestamp: T0 + minute * MINUTE, value };
}

const POINTS: Readonly<Record<ForecastingTool, ChartDrawingPoint[]>> = {
  positionForecast: [at(2, 80), at(5, 100)],
  barsPattern: [at(2, 100), at(4, 120)],
  ghostFeed: [at(2, 100), at(6, 110), at(8, 105)],
  sector: [at(2, 300), at(6, 300), at(2, 320)],
};

function drawingOf(
  tool: ForecastingTool,
  properties: JsonValue | null = null,
  points: readonly ChartDrawingPoint[] = POINTS[tool]
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    points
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

function figure(
  figures: readonly OverlayFigure[],
  key: string
): OverlayFigure | undefined {
  return figures.find((item) => item.key === key);
}

const SNAPSHOT = {
  timeframe: 60,
  bars: [
    { open: 1, high: 1.5, low: 0.5, close: 1.25 },
    { open: 1.25, high: 2, low: 1, close: 1.75 },
  ],
};

test("every FORECASTING template is registered under its tool's name", () => {
  const overlays = getSupportedOverlays();
  TOOLS.forEach((tool) => {
    assert.equal(
      FORECASTING_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(FORECASTING_OVERLAY_NAMES[tool]), tool);
  });
});

test("the forecasting drawings are stored and read back; bad ones are dropped", () => {
  const drawings = [
    drawingOf("positionForecast", {
      ...DRAWING_DEFAULTS.positionForecast(),
      successColor: { kind: "palette", hex: "#00ff00", opacity: 1 },
    }),
    drawingOf("barsPattern", {
      ...DRAWING_DEFAULTS.barsPattern(),
      mode: "lineClose",
      mirrored: true,
      snapshot: SNAPSHOT,
    }),
    drawingOf("ghostFeed", {
      ...DRAWING_DEFAULTS.ghostFeed(),
      seed: 4_294_967_295,
    }),
    drawingOf("sector", {
      ...DRAWING_DEFAULTS.sector(),
      text: { ...DRAWING_DEFAULTS.sector().text, content: "Zone" },
    }),
  ];
  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument(drawings)),
    drawings
  );
  const [forecast, pattern, ghost, sector] = drawings;
  assert.ok(forecast && pattern && ghost && sector);
  const document = JSON.stringify({
    schemaVersion: 2,
    drawings: [
      { ...forecast, id: "one-point", points: forecast.points.slice(1) },
      { ...ghost, id: "one-anchor", points: ghost.points.slice(0, 1) },
      { ...sector, id: "two-points", points: sector.points.slice(0, 2) },
      {
        ...pattern,
        id: "bad-snapshot",
        properties: {
          snapshot: { timeframe: 60, bars: [{ open: 1, high: "2" }] },
        },
      },
      {
        ...ghost,
        id: "seed-overflow",
        properties: { seed: 4_294_967_296, variance: 10 },
      },
    ],
  });
  const decoded = decodeDrawingsDocument(document);
  assert.deepEqual(
    decoded.map(({ id }) => id),
    ["bad-snapshot", "seed-overflow"]
  );
  const [badSnapshot, overflow] = decoded;
  // A broken snapshot is not taken: the pattern copies its bars again.
  assert.ok(badSnapshot?.tool === "barsPattern");
  assert.equal(badSnapshot.properties.snapshot, null);
  // A seed past uint32 falls back to the default; the variance is kept.
  assert.ok(overflow?.tool === "ghostFeed");
  assert.equal(overflow.properties.seed, DRAWING_DEFAULTS.ghostFeed().seed);
  assert.equal(overflow.properties.variance, 10);
});

test("a position forecast shows success, failure or intermediate from the bars after S", () => {
  const chart = fakeChart();
  const statusOf = (target: ChartDrawingPoint): string =>
    JSON.stringify(
      figure(
        positionForecastFigures(
          params(
            chart,
            saved(drawingOf("positionForecast", null, [at(2, 80), target]))
          )
        ),
        "target"
      )?.styles
    );
  // The bar at minute 3 reaches 104: the target 100 is hit before minute 5.
  assert.ok(statusOf(at(5, 100)).includes("rgba(52, 211, 153, 0.9)"));
  // 200 is not reached by minute 5, which has passed.
  assert.ok(statusOf(at(5, 200)).includes("rgba(248, 113, 113, 0.9)"));
  // Minute 20 is still ahead of the last bar.
  assert.ok(statusOf(at(20, 200)).includes("rgba(31, 41, 55, 0.9)"));
  // A falling target is reached by a bar's low: 40 never is, by minute 5.
  assert.ok(statusOf(at(5, 40)).includes("rgba(248, 113, 113, 0.9)"));
  assert.deepEqual(
    textsOf(
      positionForecastFigures(
        params(chart, saved(drawingOf("positionForecast")))
      )
    ),
    ["80.00", "100.00", "20.00 (25.00%)", "3m"]
  );
});

test("a bars pattern copies the chart's bars until its snapshot is taken", () => {
  const chart = fakeChart();
  const drawing = drawingOf("barsPattern", null, [at(0, 100), at(2, 120)]);
  const figures = barsPatternFigures(params(chart, saved(drawing)));
  // Bars 0 to 2 at their own prices (high to low), from x 0 to x 20.
  assert.deepEqual(figure(figures, "bar:0")?.attrs, {
    coordinates: [pixel(T0, 80), pixel(T0, 48)],
  });
  assert.deepEqual(figure(figures, "bar:2")?.attrs, {
    coordinates: [pixel(T0 + 2 * MINUTE, 96), pixel(T0 + 2 * MINUTE, 64)],
  });
});

test("a bars pattern draws its snapshot at its first point, mirrored or flipped", () => {
  const chart = fakeChart();
  const draw = (mirrored: boolean, flipped: boolean): OverlayFigure[] =>
    barsPatternFigures(
      params(
        chart,
        saved(
          drawingOf("barsPattern", {
            ...DRAWING_DEFAULTS.barsPattern(),
            mirrored,
            flipped,
            snapshot: SNAPSHOT,
          })
        )
      )
    );
  const segment = (figures: OverlayFigure[], key: string) =>
    figure(figures, key)?.attrs;
  // The relative 1 is drawn at the first point's 100.
  assert.deepEqual(segment(draw(false, false), "bar:0"), {
    coordinates: [pixel(T0 + 2 * MINUTE, 150), pixel(T0 + 2 * MINUTE, 50)],
  });
  // Mirrored: the second bar comes first.
  assert.deepEqual(segment(draw(true, false), "bar:0"), {
    coordinates: [pixel(T0 + 2 * MINUTE, 200), pixel(T0 + 2 * MINUTE, 100)],
  });
  // Flipped around the first open: high 2 − 0.5, low 2 − 1.5.
  assert.deepEqual(segment(draw(false, true), "bar:0"), {
    coordinates: [pixel(T0 + 2 * MINUTE, 150), pixel(T0 + 2 * MINUTE, 50)],
  });
  assert.deepEqual(segment(draw(false, true), "bar:1"), {
    coordinates: [pixel(T0 + 4 * MINUTE, 100), pixel(T0 + 4 * MINUTE, 0)],
  });
  const closes = barsPatternFigures(
    params(
      chart,
      saved(
        drawingOf("barsPattern", {
          ...DRAWING_DEFAULTS.barsPattern(),
          mode: "lineClose",
          snapshot: SNAPSHOT,
        })
      )
    )
  );
  assert.deepEqual(figure(closes, "line")?.attrs, {
    coordinates: [pixel(T0 + 2 * MINUTE, 125), pixel(T0 + 4 * MINUTE, 175)],
  });
});

test("a ghost feed draws the same bars for the same seed and other bars for another", () => {
  const chart = fakeChart();
  // Average HL 20 ticks of 0.5: ranges of about 10 around bodies of 2.5 leave room for wicks.
  setDrawingTickSize(chart, 0.5);
  const draw = (seed: number, selected = false): OverlayFigure[] =>
    ghostFeedFigures(
      params(
        chart,
        saved(
          drawingOf("ghostFeed", { ...DRAWING_DEFAULTS.ghostFeed(), seed }),
          selected
        )
      )
    );
  assert.deepEqual(draw(7), draw(7));
  assert.notDeepEqual(draw(7), draw(8));
  // Minutes 2 to 8: one synthetic bar per chart bar.
  assert.ok(draw(7).some(({ key }) => key === "body:0"));
  assert.ok(!draw(7).some(({ key }) => key === "path"));
  assert.ok(draw(7, true).some(({ key }) => key === "path"));
  // The seed typed in the settings is the one drawn.
  const typed = drawingWithValue(drawingOf("ghostFeed"), ["seed"], 7);
  assert.ok(typed);
  assert.deepEqual(ghostFeedFigures(params(chart, saved(typed))), draw(7));
  setDrawingTickSize(chart, null);
});

test("a sector shows its radius while placed, then the slice to the end angle", () => {
  const chart = fakeChart();
  const drawing = drawingOf("sector", {
    ...DRAWING_DEFAULTS.sector(),
    text: { ...DRAWING_DEFAULTS.sector().text, content: "Zone" },
  });
  const placing = sectorFigures(
    params(chart, {
      points: drawing.points.slice(0, 2),
      currentStep: 2,
      extendData: undefined,
    })
  );
  assert.deepEqual(figure(placing, "radius")?.attrs, {
    coordinates: [pixel(T0 + 2 * MINUTE, 300), pixel(T0 + 6 * MINUTE, 300)],
  });
  const figures = sectorFigures(params(chart, saved(drawing)));
  const slice = figure(figures, "sector");
  assert.ok(slice);
  // Centre (20, 400), radius 40 to the right, end straight up: the quarter the short way.
  const text = JSON.stringify(slice.attrs);
  assert.ok(
    text.startsWith('{"coordinates":[{"x":20,"y":400},{"x":60,"y":400}')
  );
  assert.ok(text.endsWith('"y":360}]}'));
  assert.deepEqual(textsOf(figures), ["Zone"]);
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

test("the forecasting settings fields edit the tools' properties", () => {
  TOOLS.forEach((tool) =>
    checkFieldTable(drawingOf(tool), FORECASTING_FIELD_TABLES[tool])
  );
});
