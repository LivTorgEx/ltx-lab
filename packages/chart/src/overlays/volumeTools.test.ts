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
  VOLUME_TOOL_FIELD_TABLES,
  type VolumeTool,
} from "../drawings/settings/volumeToolsFields";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldFlag,
  fieldLineStyle,
  fieldNumber,
  fieldValue,
  type DrawingField,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import type {
  ChartDrawingPoint,
  Drawing,
  VolumeProfileTool,
} from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import type {
  DrawingFigureChart,
  DrawingFigureOverlay,
  DrawingFigureParams,
} from "./lines";
import {
  anchoredVwapFigures,
  setVolumeProfileBars,
  VOLUME_TOOL_OVERLAY_NAMES,
  volumeProfileBars,
  volumeProfileFigures,
} from "./volumeTools";

const SECOND = 1_000;
const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const FINISHED = -1;
const TOOLS: readonly VolumeTool[] = [
  "anchoredVwap",
  "fixedRangeVolumeProfile",
  "anchoredVolumeProfile",
];

function fakeChart(bars: KLineData[]): DrawingFigureChart {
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
    getDataList: () => bars,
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

/** A bar whose open, high, low and close are all `price`. */
function flatBar(minute: number, price: number, volume: number): KLineData {
  return {
    timestamp: T0 + minute * MINUTE,
    open: price,
    high: price,
    low: price,
    close: price,
    volume,
  };
}

/** Up bar 10 → 12 (100) and down bar 12 → 11 (50), then a later bar. */
const PROFILE_CHART_BARS: KLineData[] = [
  { timestamp: T0, open: 10, high: 12, low: 10, close: 12, volume: 100 },
  {
    timestamp: T0 + MINUTE,
    open: 12,
    high: 12,
    low: 11,
    close: 11,
    volume: 50,
  },
  {
    timestamp: T0 + 2 * MINUTE,
    open: 11,
    high: 12,
    low: 11,
    close: 12,
    volume: 10,
  },
];

function drawingOf(
  tool: VolumeTool,
  points: readonly ChartDrawingPoint[],
  properties: JsonValue | null = null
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

/** A profile of two rows (the price range split in halves). */
function twoRowProfile(
  tool: VolumeProfileTool,
  points: readonly ChartDrawingPoint[]
): Drawing {
  const defaults = DRAWING_DEFAULTS.volumeProfile(tool);
  return drawingOf(tool, points, {
    ...defaults,
    inputs: { ...defaults.inputs, rowSize: 2 },
  });
}

function saved(drawing: Drawing, selected = false): DrawingFigureOverlay {
  return {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected },
  };
}

function attrsOf(
  figures: readonly OverlayFigure[],
  key: string
): OverlayFigure["attrs"] {
  return figures.find((figure) => figure.key === key)?.attrs;
}

function keysOf(figures: readonly OverlayFigure[]): string[] {
  return figures.flatMap(({ key }) => (key === undefined ? [] : [key]));
}

test("every VOLUME-BASED template is registered under its tool's name", () => {
  const overlays = getSupportedOverlays();
  TOOLS.forEach((tool) => {
    assert.equal(
      VOLUME_TOOL_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(VOLUME_TOOL_OVERLAY_NAMES[tool]), tool);
  });
});

test("the volume tools are stored and read back; bad ones are dropped", () => {
  const vwapDefaults = DRAWING_DEFAULTS.anchoredVwap();
  const drawings = [
    drawingOf("anchoredVwap", [at(2, 10)], {
      ...vwapDefaults,
      inputs: {
        source: "close",
        bandsMode: "percentage",
        bands: [
          { enabled: true, multiplier: 0.5 },
          { enabled: true, multiplier: 1.5 },
        ],
      },
    }),
    twoRowProfile("fixedRangeVolumeProfile", [at(0, 11), at(1, 11)]),
    drawingOf("anchoredVolumeProfile", [at(1, 11)], {
      ...DRAWING_DEFAULTS.volumeProfile("anchoredVolumeProfile"),
      inputs: {
        ...DRAWING_DEFAULTS.volumeProfile("anchoredVolumeProfile").inputs,
        volume: "delta",
        valueAreaVolume: 60,
      },
    }),
  ];
  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument(drawings)),
    drawings
  );
  const [vwap, fixed] = drawings;
  assert.ok(vwap && fixed);
  const document = JSON.stringify({
    schemaVersion: 2,
    drawings: [
      { ...fixed, id: "one-border", points: fixed.points.slice(1) },
      {
        ...vwap,
        id: "bad-colour",
        properties: {
          ...vwapDefaults,
          areaFill: {
            visible: true,
            color: { kind: "palette", hex: "red", opacity: 1 },
          },
        },
      },
      {
        ...vwap,
        id: "bad-band",
        properties: {
          inputs: {
            bands: [
              { enabled: true, multiplier: -1 },
              { enabled: true, multiplier: 2 },
            ],
          },
        },
      },
    ],
  });
  const decoded = decodeDrawingsDocument(document);
  assert.deepEqual(
    decoded.map(({ id }) => id),
    ["bad-band"]
  );
  // Each band keeps its place: band #1 with a negative multiplier takes the default band #1,
  // band #2 is kept, and the missing band #3 is the default one.
  const [badBand] = decoded;
  assert.ok(badBand?.tool === "anchoredVwap");
  assert.deepEqual(badBand.properties.inputs.bands, [
    { enabled: true, multiplier: 1 },
    { enabled: true, multiplier: 2 },
    { enabled: false, multiplier: 3 },
  ]);
});

test("a stored band keeps its on/off when only its multiplier is missing or bad", () => {
  const vwap = drawingOf("anchoredVwap", [at(2, 10)]);
  const document = JSON.stringify({
    schemaVersion: 2,
    drawings: [
      {
        ...vwap,
        properties: {
          ...DRAWING_DEFAULTS.anchoredVwap(),
          inputs: {
            source: "close",
            bandsMode: "stdev",
            bands: [
              { enabled: false, multiplier: -1 },
              { enabled: true, multiplier: "wide" },
              { enabled: true },
            ],
          },
        },
      },
    ],
  });
  const [decoded] = decodeDrawingsDocument(document);
  assert.ok(decoded?.tool === "anchoredVwap");
  // Band #1 stays off and bands #2 and #3 stay on; each takes its own default multiplier.
  assert.deepEqual(decoded.properties.inputs.bands, [
    { enabled: false, multiplier: 1 },
    { enabled: true, multiplier: 2 },
    { enabled: true, multiplier: 3 },
  ]);
});

test("the anchored VWAP runs from its anchor bar to the last bar, weighted by volume", () => {
  const chart = fakeChart([
    flatBar(0, 50, 5),
    flatBar(1, 60, 5),
    flatBar(2, 10, 1),
    flatBar(3, 14, 1),
    flatBar(4, 14, 2),
  ]);
  const drawing = drawingOf("anchoredVwap", [at(2, 10)]);
  const figures = anchoredVwapFigures(
    params(chart, saved(drawing)),
    "vwap-runs"
  );
  // Bars before the anchor are left out: 10, then (10 + 14) / 2, then (10 + 14 + 28) / 4.
  assert.deepEqual(attrsOf(figures, "vwap"), {
    coordinates: [
      pixel(T0 + 2 * MINUTE, 10),
      pixel(T0 + 3 * MINUTE, 12),
      pixel(T0 + 4 * MINUTE, 13),
    ],
  });
  // The default bands: the first one on, with its area.
  assert.deepEqual(keysOf(figures), [
    "area",
    "band:0:upper",
    "band:0:lower",
    "vwap",
  ]);
  // An anchor past the last bar draws nothing.
  assert.deepEqual(
    anchoredVwapFigures(
      params(chart, saved(drawingOf("anchoredVwap", [at(9, 10)]))),
      "vwap-late"
    ),
    []
  );
});

test("the anchored VWAP draws the bands that are on and follows a new bar", () => {
  const bars = [flatBar(0, 10, 1), flatBar(1, 14, 1)];
  const chart = fakeChart(bars);
  const vwapDefaults = DRAWING_DEFAULTS.anchoredVwap();
  const drawing = drawingOf("anchoredVwap", [at(0, 10)], {
    ...vwapDefaults,
    inputs: {
      ...vwapDefaults.inputs,
      bandsMode: "percentage",
      bands: [
        { enabled: false, multiplier: 1 },
        { enabled: true, multiplier: 50 },
      ],
    },
    areaFill: { ...vwapDefaults.areaFill, visible: false },
  });
  const figures = anchoredVwapFigures(
    params(chart, saved(drawing)),
    "vwap-bands"
  );
  assert.deepEqual(keysOf(figures), ["band:0:upper", "band:0:lower", "vwap"]);
  // 50 % of the VWAP 12 above and below it.
  assert.deepEqual(attrsOf(figures, "band:0:upper"), {
    coordinates: [pixel(T0, 15), pixel(T0 + MINUTE, 18)],
  });
  assert.deepEqual(attrsOf(figures, "band:0:lower"), {
    coordinates: [pixel(T0, 5), pixel(T0 + MINUTE, 6)],
  });
  // A live bar extends the lines on the next draw.
  bars.push(flatBar(2, 12, 2));
  const extended = anchoredVwapFigures(
    params(chart, saved(drawing)),
    "vwap-bands"
  );
  assert.deepEqual(attrsOf(extended, "vwap"), {
    coordinates: [
      pixel(T0, 10),
      pixel(T0 + MINUTE, 12),
      pixel(T0 + 2 * MINUTE, 12),
    ],
  });
});

test("a fixed range profile spans its border bars and puts the POC in its busiest row", () => {
  const chart = fakeChart(PROFILE_CHART_BARS);
  const drawing = twoRowProfile("fixedRangeVolumeProfile", [
    at(0, 11),
    at(1, 11),
  ]);
  const figures = volumeProfileFigures(
    "fixedRangeVolumeProfile",
    params(chart, saved(drawing)),
    "fixed-chart"
  );
  // Bars 0 and 1, from x 0 to the right border bar at x 10, prices 10 to 12.
  assert.deepEqual(attrsOf(figures, "box"), {
    coordinates: [
      pixel(T0, 12),
      pixel(T0 + MINUTE, 12),
      pixel(T0 + MINUTE, 10),
      pixel(T0, 10),
    ],
  });
  // Rows 10–11 (50 up) and 11–12 (50 up, 50 down): the POC at 11.5.
  assert.deepEqual(attrsOf(figures, "poc"), {
    coordinates: [pixel(T0, 11.5), pixel(T0 + MINUTE, 11.5)],
  });
  assert.ok(keysOf(figures).includes("row:1:down"));
  assert.ok(!keysOf(figures).includes("row:0:down"));
});

test("a profile is built from its lower-timeframe bars once loaded, else from the chart's", () => {
  const chart = fakeChart(PROFILE_CHART_BARS);
  const drawing = twoRowProfile("fixedRangeVolumeProfile", [
    at(0, 11),
    at(1, 11),
  ]);
  const draw = () =>
    volumeProfileFigures(
      "fixedRangeVolumeProfile",
      params(chart, saved(drawing)),
      "fixed-lower"
    );
  const loaded = {
    timeframe: 30,
    from: T0,
    to: T0 + 2 * MINUTE,
    bars: [
      { timestamp: T0, open: 10, high: 20, low: 10, close: 20, volume: 10 },
      {
        timestamp: T0 + 30 * SECOND,
        open: 20,
        high: 20,
        low: 15,
        close: 15,
        volume: 10,
      },
    ],
  };
  setVolumeProfileBars(chart, "fixed-lower", loaded);
  assert.equal(volumeProfileBars(chart, "fixed-lower"), loaded);
  // The 30 s bars reach 20: rows 10–15 and 15–20, the POC (15 of 20) in the upper one.
  assert.deepEqual(attrsOf(draw(), "poc"), {
    coordinates: [pixel(T0, 17.5), pixel(T0 + MINUTE, 17.5)],
  });
  // Bars of another chart or drawing are not read.
  assert.equal(
    volumeProfileBars(fakeChart(PROFILE_CHART_BARS), "fixed-lower"),
    null
  );
  assert.equal(volumeProfileBars(chart, "other"), null);
  setVolumeProfileBars(chart, "fixed-lower", null);
  assert.deepEqual(attrsOf(draw(), "poc"), {
    coordinates: [pixel(T0, 11.5), pixel(T0 + MINUTE, 11.5)],
  });
});

test("an anchored profile runs from its anchor bar to the last bar", () => {
  const chart = fakeChart(PROFILE_CHART_BARS);
  const drawing = twoRowProfile("anchoredVolumeProfile", [at(1, 11)]);
  const figures = volumeProfileFigures(
    "anchoredVolumeProfile",
    params(chart, saved(drawing)),
    "anchored"
  );
  // Bars 1 and 2: prices 11 to 12, from x 10 to the last bar at x 20.
  assert.deepEqual(attrsOf(figures, "box"), {
    coordinates: [
      pixel(T0 + MINUTE, 12),
      pixel(T0 + 2 * MINUTE, 12),
      pixel(T0 + 2 * MINUTE, 11),
      pixel(T0 + MINUTE, 11),
    ],
  });
  // An anchor after the data has no range yet.
  assert.deepEqual(
    volumeProfileFigures(
      "anchoredVolumeProfile",
      params(chart, saved(twoRowProfile("anchoredVolumeProfile", [at(5, 11)]))),
      "anchored-late"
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

test("the volume tools' settings fields edit their properties", () => {
  checkFieldTable(
    drawingOf("anchoredVwap", [at(2, 10)]),
    VOLUME_TOOL_FIELD_TABLES.anchoredVwap
  );
  checkFieldTable(
    drawingOf("fixedRangeVolumeProfile", [at(0, 11), at(1, 11)]),
    VOLUME_TOOL_FIELD_TABLES.fixedRangeVolumeProfile
  );
  checkFieldTable(
    drawingOf("anchoredVolumeProfile", [at(1, 11)]),
    VOLUME_TOOL_FIELD_TABLES.anchoredVolumeProfile
  );
  // "Extend POC right" set in the Inputs tab runs the POC line to the pane's edge.
  const chart = fakeChart(PROFILE_CHART_BARS);
  const extended = drawingWithValue(
    twoRowProfile("fixedRangeVolumeProfile", [at(0, 11), at(1, 11)]),
    ["inputs", "extendRight"],
    true
  );
  assert.ok(extended);
  assert.deepEqual(
    attrsOf(
      volumeProfileFigures(
        "fixedRangeVolumeProfile",
        params(chart, saved(extended)),
        "extended"
      ),
      "poc"
    ),
    { coordinates: [pixel(T0, 11.5), { x: 800, y: 1000 - 2 * 11.5 }] }
  );
});

/** The Anchored VWAP's Inputs field labelled `label`. */
function vwapInput(label: string): DrawingField {
  const field = VOLUME_TOOL_FIELD_TABLES.anchoredVwap.inputs.find(
    (entry) => entry.label === label
  );
  assert.ok(field, label);
  return field;
}

test("Band #2 and its multiplier in the Inputs tab draw the second band; the multiplier is disabled while the band is off", () => {
  const chart = fakeChart([flatBar(0, 10, 1), flatBar(1, 14, 1)]);
  const draw = (drawing: Drawing) =>
    anchoredVwapFigures(params(chart, saved(drawing)), "vwap-fields");
  const band1 = vwapInput("Band #1");
  const band2 = vwapInput("Band #2");
  const multiplier2 = vwapInput("Bands multiplier #2");
  const enabledBy = multiplier2.enabledBy;
  assert.ok(enabledBy !== undefined);

  const percentage = drawingWithValue(
    drawingOf("anchoredVwap", [at(0, 10)]),
    vwapInput("Bands calculation mode").path,
    "percentage"
  );
  assert.ok(percentage);
  // The defaults: band #1 only, and band #2's multiplier is disabled.
  assert.deepEqual(keysOf(draw(percentage)), [
    "area",
    "band:0:upper",
    "band:0:lower",
    "vwap",
  ]);
  assert.equal(fieldFlag(drawingFieldValues(percentage), enabledBy), false);

  const shown = drawingWithValue(percentage, band2.path, true);
  assert.ok(shown);
  assert.equal(fieldFlag(drawingFieldValues(shown), enabledBy), true);
  const wide = drawingWithValue(shown, multiplier2.path, 50);
  assert.ok(wide);
  const figures = draw(wide);
  assert.deepEqual(keysOf(figures), [
    "area",
    "band:0:upper",
    "band:0:lower",
    "band:1:upper",
    "band:1:lower",
    "vwap",
  ]);
  // Band #2 at 50 % of the VWAP (10, then 12) above and below it.
  assert.deepEqual(attrsOf(figures, "band:1:upper"), {
    coordinates: [pixel(T0, 15), pixel(T0 + MINUTE, 18)],
  });
  assert.deepEqual(attrsOf(figures, "band:1:lower"), {
    coordinates: [pixel(T0, 5), pixel(T0 + MINUTE, 6)],
  });

  // With band #1 off, band #2 is the first band drawn, with the area.
  const second = drawingWithValue(wide, band1.path, false);
  assert.ok(second);
  const only = draw(second);
  assert.deepEqual(keysOf(only), [
    "area",
    "band:0:upper",
    "band:0:lower",
    "vwap",
  ]);
  assert.deepEqual(attrsOf(only, "band:0:upper"), {
    coordinates: [pixel(T0, 15), pixel(T0 + MINUTE, 18)],
  });
});
