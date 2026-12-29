import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedOverlays,
  utils,
  type Coordinate,
  type OverlayFigure,
} from "klinecharts";

import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import {
  DRAWING_TOOL_DEFINITIONS,
  TEXT_NOTE_OVERLAY_NAME,
} from "../drawings/drawingTools";
import type { AnnotationTool } from "../drawings/geometry/annotations";
import {
  decodeDrawingsDocument,
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import { ANNOTATION_FIELD_TABLES } from "../drawings/settings/annotationsFields";
import {
  drawingContentField,
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldNumber,
  fieldValue,
  storeDrawingImage,
  type DrawingFieldTable,
} from "../drawings/settings/fieldTypes";
import {
  IMAGE_FIGURE_TYPE,
  type SavedDrawingOverlayData,
} from "../drawings/figures";
import type {
  ChartDrawingPoint,
  Drawing,
  DrawingTool,
  TextBlockTool,
} from "../drawings/types";
import type { JsonValue } from "../types/client/json";
import {
  annotationTotalStep,
  ANNOTATION_OVERLAY_NAMES,
  imageFigures,
  tableFigures,
  TEXT_PLACEHOLDER,
  textBlockFigures,
} from "./annotations";
import type {
  DrawingFigureChart,
  DrawingFigureOverlay,
  DrawingFigureParams,
} from "./lines";
import { overrideOverlayData } from "./overrideOverlayData";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);
const BOX = { width: 400, height: 300 };
const FINISHED = -1;

const ANNOTATION_TOOLS: readonly AnnotationTool[] = [
  "textNote",
  "note",
  "priceNote",
  "pin",
  "table",
  "callout",
  "comment",
  "priceLabel",
  "signpost",
  "flagMark",
  "image",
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

function figureParams(
  overlay: DrawingFigureOverlay,
  coordinates: Coordinate[]
): DrawingFigureParams {
  return {
    chart: fakeChart(),
    overlay,
    coordinates,
    bounding: BOX,
    xAxis: null,
    yAxis: null,
    theme: DEFAULT_CHART_THEME,
    measure: (text, style) => text.length * style.size * 0.6,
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

function pointCount(tool: DrawingTool): number {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  return rule.kind === "fixed" ? rule.count : rule.min;
}

function drawingOf(
  tool: DrawingTool,
  properties: JsonValue | null = null
): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    POINTS.slice(0, pointCount(tool))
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
  selected = false,
  hovered = false
): DrawingFigureOverlay {
  return {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: { ...drawingOverlayData(drawing), selected, hovered },
  };
}

function pixelsOf(tool: DrawingTool): Coordinate[] {
  return PIXELS.slice(0, pointCount(tool));
}

function textsOf(figures: readonly OverlayFigure[]): string[] {
  return figures.flatMap((figure) => {
    const text = JSON.stringify(figure.attrs).match(/"text":"([^"]*)"/);
    return figure.type === "text" && text?.[1] !== undefined ? [text[1]] : [];
  });
}

function keysOf(figures: readonly OverlayFigure[]): (string | undefined)[] {
  return figures.map(({ key }) => key);
}

// ---------------------------------------------------------------------------------------------
// Registration
// ---------------------------------------------------------------------------------------------

test("every Annotation tool's template is registered under the name the tool table gives", () => {
  const overlays = getSupportedOverlays();
  ANNOTATION_TOOLS.forEach((tool) => {
    assert.equal(
      ANNOTATION_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(ANNOTATION_OVERLAY_NAMES[tool]), tool);
  });
  // The Text keeps the stored name of the text note.
  assert.equal(ANNOTATION_OVERLAY_NAMES.textNote, TEXT_NOTE_OVERLAY_NAME);
  // One click per point, then the overlay is finished.
  assert.equal(annotationTotalStep("textNote"), 2);
  assert.equal(annotationTotalStep("table"), 2);
  assert.equal(annotationTotalStep("priceNote"), 3);
  assert.equal(annotationTotalStep("callout"), 3);
  assert.equal(annotationTotalStep("image"), 3);
});

// ---------------------------------------------------------------------------------------------
// Text blocks
// ---------------------------------------------------------------------------------------------

test("a new Text shows the placeholder in the defaults until its text is saved", () => {
  const figures = textBlockFigures(
    "textNote",
    figureParams(
      {
        points: POINTS.slice(0, 1),
        currentStep: FINISHED,
        extendData: undefined,
      },
      PIXELS.slice(0, 1)
    )
  );
  assert.deepEqual(textsOf(figures), [TEXT_PLACEHOLDER]);
  const box = figures.find(({ key }) => key === "box");
  assert.equal(box?.type, "polygon");
  assert.equal(box?.ignoreEvent, false);
});

test("a version 1 text note keeps its look: size 12, the chart background and a primary border", () => {
  const [legacy] = decodeDrawingsDocument(
    JSON.stringify({
      schemaVersion: 1,
      drawings: [
        {
          id: "note_1",
          tool: "textNote",
          locked: false,
          updatedAt: 1,
          points: POINTS.slice(0, 1),
          text: "Support",
        },
      ],
    })
  );
  assert.ok(legacy);
  const figures = textBlockFigures(
    "textNote",
    figureParams(savedOverlay(legacy), PIXELS.slice(0, 1))
  );
  assert.deepEqual(textsOf(figures), ["Support"]);
  const box = figures.find(({ key }) => key === "box");
  const styles = JSON.stringify(box?.styles);
  assert.ok(styles.includes('"style":"stroke_fill"'), styles);
  assert.ok(
    styles.includes(`"borderColor":"${DEFAULT_CHART_THEME.primary}"`),
    styles
  );
  const text = figures.find(({ key }) => key === "box:text:0");
  assert.ok(JSON.stringify(text?.styles).includes('"size":12'));
  // Above its point, from its left edge (today's note).
  const attrs = JSON.stringify(box?.attrs);
  assert.ok(attrs.includes('{"x":100,"y":200}'), attrs);
});

/** An overlay update as the drawing controller sends it (`overrideOverlayData`). */
type EngineUpdate = {
  id?: string;
  extendData?: SavedDrawingOverlayData | null;
};

/**
 * A saved drawing's overlay, updated as klinecharts does it: the overlay keeps a copy of the
 * data it was created with, and an update's `extendData` is merged into that object in place
 * (klinecharts `OverlayImp.override`).
 */
function engineOverlay(drawing: Drawing) {
  const overlay: DrawingFigureOverlay = {
    points: drawing.points,
    currentStep: FINISHED,
    extendData: undefined,
  };
  utils.merge(overlay, {
    extendData: { ...drawingOverlayData(drawing), selected: false },
  });
  const chart = {
    overrideOverlay(update: EngineUpdate): boolean {
      if (update.id !== drawing.id) {
        return false;
      }
      if (update.extendData === null) {
        overlay.extendData = undefined;
      } else if (update.extendData !== undefined) {
        utils.merge(overlay, { extendData: update.extendData });
      }
      return true;
    },
  };
  /** Sends `next` as the drawing controller does: its data replaces the overlay's own. */
  const edit = (next: Drawing) =>
    overrideOverlayData(chart, {
      id: drawing.id,
      extendData: { ...drawingOverlayData(next), selected: false },
    });
  return { overlay, edit };
}

test("an edit the drawing controller sends is drawn at once, without the old text or cells", () => {
  const before = drawingOf("callout", {
    ...DRAWING_DEFAULTS.textBlock("callout"),
    text: { ...DRAWING_DEFAULTS.textBlock("callout").text, content: "Old" },
  });
  const callout = engineOverlay(before);
  const params = figureParams(callout.overlay, PIXELS);
  assert.deepEqual(textsOf(textBlockFigures("callout", params)), ["Old"]);
  const after = drawingWithValue(before, ["text", "content"], "New");
  assert.ok(after);
  callout.edit(after);
  assert.deepEqual(textsOf(textBlockFigures("callout", params)), ["New"]);

  // A table that loses a row and gets it back shows the new empty row, not the old texts.
  const table = drawingOf("table", {
    ...DRAWING_DEFAULTS.table(),
    rows: 3,
    cells: [
      ["a", "b"],
      ["c", "d"],
      ["e", "f"],
    ],
  });
  const grid = engineOverlay(table);
  const at = figureParams(grid.overlay, PIXELS.slice(0, 1));
  const shrunk = drawingWithValue(table, ["rows"], 2);
  assert.ok(shrunk);
  grid.edit(shrunk);
  assert.deepEqual(textsOf(tableFigures(at)), ["a", "b", "c", "d"]);
  const grown = drawingWithValue(shrunk, ["rows"], 3);
  assert.ok(grown);
  grid.edit(grown);
  assert.deepEqual(textsOf(tableFigures(at)), ["a", "b", "c", "d"]);
});

test("the Price note and the Price label write their anchor's price as the price scale does", () => {
  const priced: readonly TextBlockTool[] = ["priceNote", "priceLabel"];
  priced.forEach((tool) => {
    const figures = textBlockFigures(
      tool,
      figureParams(savedOverlay(drawingOf(tool)), pixelsOf(tool))
    );
    assert.deepEqual(textsOf(figures), ["3.00"], tool);
  });
});

test("a Note and a Pin show their text only while hovered or selected", () => {
  const marked: readonly TextBlockTool[] = ["note", "pin"];
  marked.forEach((tool) => {
    const drawing = drawingOf(tool, {
      ...DRAWING_DEFAULTS.textBlock(tool),
      text: { ...DRAWING_DEFAULTS.textBlock(tool).text, content: "Earnings" },
    });
    const closed = textBlockFigures(
      tool,
      figureParams(savedOverlay(drawing), pixelsOf(tool))
    );
    assert.deepEqual(textsOf(closed), [], tool);
    const open = textBlockFigures(
      tool,
      figureParams(savedOverlay(drawing, true), pixelsOf(tool))
    );
    assert.deepEqual(textsOf(open), ["Earnings"], tool);
    // Selected: its point mark too.
    assert.equal(keysOf(open).includes("selection:0"), true, tool);
    // Under the pointer: the text without the point mark.
    const hovered = textBlockFigures(
      tool,
      figureParams(savedOverlay(drawing, false, true), pixelsOf(tool))
    );
    assert.deepEqual(textsOf(hovered), ["Earnings"], tool);
    assert.equal(keysOf(hovered).includes("selection:0"), false, tool);
  });
});

// ---------------------------------------------------------------------------------------------
// Table and Image
// ---------------------------------------------------------------------------------------------

test("a table draws its cells' texts from its top left point", () => {
  const drawing = drawingOf("table", {
    ...DRAWING_DEFAULTS.table(),
    rows: 1,
    columns: 2,
    cells: [["Entry", "Exit"]],
  });
  const figures = tableFigures(
    figureParams(savedOverlay(drawing), PIXELS.slice(0, 1))
  );
  assert.deepEqual(textsOf(figures), ["Entry", "Exit"]);
  const body = figures.find(({ key }) => key === "body");
  assert.ok(
    JSON.stringify(body?.attrs).startsWith('{"coordinates":[{"x":100,"y":200}')
  );
});

test("an image draws its picture once its size is known, the dashed box before", () => {
  const empty = imageFigures(
    figureParams(savedOverlay(drawingOf("image")), PIXELS),
    () => {
      throw new Error("an image without a picture loads nothing");
    }
  );
  assert.deepEqual(keysOf(empty), ["frame"]);
  const drawing = drawingOf("image", {
    source: { kind: "dataUrl", value: "data:image/png;base64,AAAA" },
    opacity: 0.6,
  });
  const asked: string[] = [];
  const loading = imageFigures(
    figureParams(savedOverlay(drawing), PIXELS),
    (source) => {
      asked.push(source);
      return null;
    }
  );
  assert.deepEqual(keysOf(loading), ["frame"]);
  assert.deepEqual(asked, ["data:image/png;base64,AAAA"]);
  const loaded = imageFigures(
    figureParams(savedOverlay(drawing), PIXELS),
    () => ({ width: 100, height: 100 })
  );
  const image = loaded.find(({ key }) => key === "image");
  assert.equal(image?.type, IMAGE_FIGURE_TYPE);
  assert.deepEqual(image?.attrs, {
    x: 150,
    y: 100,
    width: 100,
    height: 100,
    source: "data:image/png;base64,AAAA",
    opacity: 0.6,
  });
  assert.equal(image?.ignoreEvent, true);
});

test("the Image's Image field keeps a picked file, and the image draws its picture", async () => {
  const field = ANNOTATION_FIELD_TABLES.image.style.find(
    ({ kind }) => kind === "image"
  );
  assert.ok(field, "the Image has a file field");
  const file = new Blob(["picture"], { type: "image/png" });
  const errors: string[] = [];
  const report = (error: { operation: string }) => {
    errors.push(error.operation);
  };
  const askedFor = async (storage: {
    storeImage?: (image: Blob) => Promise<string>;
  }) => {
    const source = await storeDrawingImage(
      file,
      storage,
      async () => "data:image/png;base64,AAAA",
      report,
      "exchange#base-quote#swap"
    );
    assert.ok(source, "the file is kept");
    const picked = drawingWithValue(drawingOf("image"), field.path, source);
    assert.ok(picked, "the picked file decodes");
    const asked: string[] = [];
    imageFigures(figureParams(savedOverlay(picked), PIXELS), (value) => {
      asked.push(value);
      return null;
    });
    return { source, asked };
  };

  // Without an image store the file is kept in the drawing as a data URL.
  assert.deepEqual(await askedFor({}), {
    source: { kind: "dataUrl", value: "data:image/png;base64,AAAA" },
    asked: ["data:image/png;base64,AAAA"],
  });
  // The drawing storage's image store gives an address.
  assert.deepEqual(
    await askedFor({ storeImage: async () => "https://images.example/1.png" }),
    {
      source: { kind: "url", value: "https://images.example/1.png" },
      asked: ["https://images.example/1.png"],
    }
  );
  assert.deepEqual(errors, []);
});

// ---------------------------------------------------------------------------------------------
// Settings fields
// ---------------------------------------------------------------------------------------------

/**
 * Every field and toolbar control of `table` reads a value of the tool's drawing, and the
 * toggles, numbers (within their limits) and texts it writes are kept by the decoder.
 */
function checkFieldTable(drawing: Drawing, table: DrawingFieldTable): void {
  const values = drawingFieldValues(drawing);
  [...table.inputs, ...table.style, ...table.text].forEach((field) => {
    const value = fieldValue(values, field.path);
    const where = `${drawing.tool}: ${field.path.join(".")}`;
    assert.notEqual(value, undefined, where);
    let next: JsonValue | null = null;
    switch (field.kind) {
      case "toggle":
        next = value !== true;
        break;
      case "number": {
        const current = fieldNumber(values, field.path) ?? 0;
        const step = field.step ?? 1;
        next =
          current + step <= (field.max ?? Number.POSITIVE_INFINITY)
            ? current + step
            : current - step;
        break;
      }
      case "multiline_text":
      case "text":
        next = "Edited";
        break;
      case "cells":
        next = [
          ["a", "b"],
          ["c", "d"],
        ];
        break;
      case "image":
        next = { kind: "dataUrl", value: "data:image/png;base64,AAAA" };
        break;
      default:
        break;
    }
    if (next !== null) {
      const edited = drawingWithValue(drawing, field.path, next);
      assert.ok(edited, `${where} decodes`);
      assert.deepEqual(
        fieldValue(drawingFieldValues(edited), field.path),
        next,
        `${where} is kept`
      );
    }
  });
  table.toolbar.forEach((item) => {
    switch (item.kind) {
      case "line_color":
      case "text_color":
      case "color":
        assert.ok(fieldColor(values, item.path), `${drawing.tool}: colour`);
        break;
      case "font_size":
      case "line_width":
        assert.ok(fieldNumber(values, item.path), `${drawing.tool}: number`);
        break;
      case "fill":
        assert.ok(fieldColor(values, [...item.path, "color"]));
        break;
      case "line_style":
      case "template":
      case "field":
        break;
    }
  });
}

test("the Annotation tools' settings fields edit their properties", () => {
  ANNOTATION_TOOLS.forEach((tool) =>
    checkFieldTable(drawingOf(tool), ANNOTATION_FIELD_TABLES[tool])
  );
});

test("a text tool's Text tab holds its text; the price, flag, table and image tools have no text field", () => {
  const asks = ANNOTATION_TOOLS.filter(
    (tool) => drawingContentField(ANNOTATION_FIELD_TABLES[tool]) !== null
  );
  assert.deepEqual(asks, [
    "textNote",
    "note",
    "pin",
    "callout",
    "comment",
    "signpost",
  ]);
  ANNOTATION_TOOLS.forEach((tool) => {
    const content = drawingContentField(ANNOTATION_FIELD_TABLES[tool]);
    if (content !== null) {
      assert.deepEqual(content.path, ["text", "content"], tool);
    }
  });
});

test("a table's Rows field resizes its cells, keeping the texts that stay", () => {
  const drawing = drawingOf("table", {
    ...DRAWING_DEFAULTS.table(),
    cells: [
      ["a", "b"],
      ["c", "d"],
    ],
  });
  const grown = drawingWithValue(drawing, ["rows"], 3);
  assert.ok(grown);
  assert.deepEqual(fieldValue(drawingFieldValues(grown), ["cells"]), [
    ["a", "b"],
    ["c", "d"],
    ["", ""],
  ]);
  const figures = tableFigures(
    figureParams(savedOverlay(grown), PIXELS.slice(0, 1))
  );
  assert.deepEqual(textsOf(figures), ["a", "b", "c", "d"]);
});
