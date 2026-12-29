import assert from "node:assert/strict";
import { test } from "node:test";
import type { Point } from "klinecharts";

import { paletteColor, themeColor } from "../display/chartColor";
import {
  jsonObject,
  type JsonObject,
  type JsonValue,
} from "../types/client/json";
import { DEFAULT_INTERVAL_VISIBILITY } from "./drawingSettings";
import { DRAWING_TOOL_LIST } from "./drawingTools";
import {
  decodeDrawingsDocument,
  drawingAtPoints,
  drawingTextContent,
  drawingWithProperties,
  encodeDrawingsDocument,
  newDrawing,
  newDrawingBase,
  newDrawingOverlayCreate,
  normalizeNoteText,
  savedDrawingOverlayCreate,
  type DrawingOverlayOptions,
  type LegacyDrawing,
} from "./serialize";
import type { ChartDrawingPoint, Drawing, DrawingTool } from "./types";

const MINUTE = 60_000;
const start = { timestamp: 1_699_999_940_000, value: 101.5 };
const end = { timestamp: 1_700_000_000_000, value: 104.25 };

const trendLine: LegacyDrawing = {
  id: "drawing_a",
  tool: "trendLine",
  locked: false,
  updatedAt: 1_700_000_000_000,
  points: [start, end],
};

const note: LegacyDrawing = {
  id: "drawing_b",
  tool: "textNote",
  locked: true,
  updatedAt: 1_700_000_100_000,
  points: [{ timestamp: 1_700_000_060_000, value: 99 }],
  text: "Breakout",
};

const options: DrawingOverlayOptions = {
  mode: "weak_magnet",
  visible: true,
  styles: {},
  callbacks: {},
};

function pointsFor(tool: DrawingTool, extra = 0): ChartDrawingPoint[] {
  const definition = DRAWING_TOOL_LIST.find((entry) => entry.tool === tool);
  const rule = definition?.points ?? { kind: "fixed", count: 1 };
  const count = (rule.kind === "fixed" ? rule.count : 3) + extra;
  return Array.from({ length: count }, (_point, index) => ({
    timestamp: (index + 1) * MINUTE,
    value: 100 + index,
  }));
}

/** A new drawing of `tool` with its defaults, given the content its tool needs. */
function drawingOf(tool: DrawingTool, index: number): Drawing {
  const drawing = newDrawing(
    newDrawingBase({ id: `d_${tool}`, zIndex: index, updatedAt: 1_000 }),
    tool,
    pointsFor(tool)
  );
  assert.ok(drawing !== null, tool);
  switch (drawing.tool) {
    case "textNote":
      return {
        ...drawing,
        properties: {
          ...drawing.properties,
          text: { ...drawing.properties.text, content: "First line\nSecond" },
        },
      };
    case "emoji":
      return { ...drawing, properties: { ...drawing.properties, glyph: "🚀" } };
    case "icon":
      return {
        ...drawing,
        properties: { ...drawing.properties, glyph: "flag" },
      };
    default:
      return drawing;
  }
}

const ALL_DRAWINGS = DRAWING_TOOL_LIST.map(({ tool }, index) =>
  drawingOf(tool, index)
);

/** The stored JSON of a drawing, changed by `change`. */
function stored(
  drawing: Drawing,
  change: (item: JsonObject) => JsonObject
): JsonValue {
  const item = jsonObject(JSON.parse(JSON.stringify(drawing)));
  assert.ok(item !== null);
  return change(item);
}

function document(drawings: JsonValue[], schemaVersion = 2): string {
  return JSON.stringify({ schemaVersion, drawings });
}

/** `value` with its first stored colour replaced by one that is not valid; `null` if none. */
function withBadColor(value: JsonValue): JsonValue | null {
  if (Array.isArray(value)) {
    for (let index = 0; index < value.length; index += 1) {
      const item = value[index];
      const broken = item === undefined ? null : withBadColor(item);
      if (broken !== null) {
        return value.map((entry, at) => (at === index ? broken : entry));
      }
    }
    return null;
  }
  const item = jsonObject(value);
  if (item === null) {
    return null;
  }
  if (item["kind"] === "theme" || item["kind"] === "palette") {
    return { kind: "palette", hex: "red", opacity: 1 };
  }
  for (const [key, child] of Object.entries(item)) {
    const broken = withBadColor(child);
    if (broken !== null) {
      return { ...item, [key]: broken };
    }
  }
  return null;
}

test("every tool's drawing round-trips through a stored document", () => {
  const decoded = decodeDrawingsDocument(encodeDrawingsDocument(ALL_DRAWINGS));

  assert.equal(decoded.length, ALL_DRAWINGS.length);
  assert.deepEqual(decoded, ALL_DRAWINGS);
});

test("a drawing whose points do not fit its tool is dropped, for every tool", () => {
  ALL_DRAWINGS.forEach((drawing) => {
    const rule = DRAWING_TOOL_LIST.find(
      ({ tool }) => tool === drawing.tool
    )?.points;
    const wrong =
      rule?.kind === "open"
        ? pointsFor(drawing.tool, -2)
        : pointsFor(drawing.tool, 1);
    const text = document([
      stored(drawing, (item) => ({ ...item, points: wrong })),
    ]);
    assert.deepEqual(decodeDrawingsDocument(text), [], drawing.tool);
  });
});

test("a drawing without properties or with a bad colour is dropped, for every tool", () => {
  ALL_DRAWINGS.forEach((drawing) => {
    const withoutProperties = stored(drawing, (item) =>
      Object.fromEntries(
        Object.entries(item).filter(([key]) => key !== "properties")
      )
    );
    assert.deepEqual(
      decodeDrawingsDocument(document([withoutProperties])),
      [],
      drawing.tool
    );

    const properties = jsonObject(
      JSON.parse(JSON.stringify(drawing.properties))
    );
    const broken = properties === null ? null : withBadColor(properties);
    if (broken !== null) {
      assert.deepEqual(
        decodeDrawingsDocument(
          document([
            stored(drawing, (item) => ({ ...item, properties: broken })),
          ])
        ),
        [],
        drawing.tool
      );
    }
  });
});

test("missing optional properties take the tool's defaults, for every tool", () => {
  ALL_DRAWINGS.forEach((drawing) => {
    const fresh = newDrawing(
      newDrawingBase({ id: drawing.id, zIndex: 0, updatedAt: 1_000 }),
      drawing.tool,
      drawing.points
    );
    const decoded = decodeDrawingsDocument(
      document([stored(drawing, (item) => ({ ...item, properties: {} }))])
    );
    const needsContent = ["textNote", "emoji", "icon"].includes(drawing.tool);
    assert.deepEqual(
      decoded.map(({ properties }) => properties),
      needsContent ? [] : [fresh?.properties],
      drawing.tool
    );
  });
});

test("an invalid field takes its default and missing base fields their defaults", () => {
  const [line] = ALL_DRAWINGS;
  assert.ok(line !== undefined && line.tool === "trendLine");
  const text = document([
    {
      id: "line",
      tool: "trendLine",
      locked: false,
      updatedAt: 5,
      points: line.points,
      properties: {
        stroke: { color: themeColor("short"), width: "3", style: "wavy" },
        extendLeft: 1,
      },
    },
  ]);

  const [decoded] = decodeDrawingsDocument(text);
  assert.ok(decoded !== undefined && decoded.tool === "trendLine");
  assert.deepEqual(decoded.properties.stroke, {
    color: themeColor("short"),
    width: 2,
    style: "solid",
  });
  assert.equal(decoded.properties.extendLeft, false);
  assert.deepEqual(decoded.pane, { kind: "candle" });
  assert.deepEqual(decoded.sync, { kind: "global" });
  assert.equal(decoded.hidden, false);
  assert.equal(decoded.group, null);
  assert.equal(decoded.zIndex, 0);
  assert.equal(decoded.visibility.minutes.to, 59);
});

test("a bad pane, sync or group, a text without text and an unknown tool are dropped", () => {
  const [line] = ALL_DRAWINGS;
  assert.ok(line !== undefined);
  const textNote = ALL_DRAWINGS.find(({ tool }) => tool === "textNote");
  assert.ok(textNote !== undefined && textNote.tool === "textNote");
  const text = document([
    stored(line, (item) => ({
      ...item,
      id: "pane",
      pane: { kind: "indicator" },
    })),
    stored(line, (item) => ({ ...item, id: "sync", sync: { kind: "layout" } })),
    stored(line, (item) => ({ ...item, id: "group", group: { id: 3 } })),
    stored(line, (item) => ({ ...item, id: "tool", tool: "longCall" })),
    stored(textNote, (item) => ({
      ...item,
      properties: {
        ...jsonObject(JSON.parse(JSON.stringify(textNote.properties))),
        text: { content: "   " },
      },
    })),
    stored(line, (item) => ({
      ...item,
      id: "kept",
      pane: { kind: "indicator", indicatorId: "rsi_1" },
      sync: { kind: "chart", chartId: "trade-1" },
      group: { id: "g1", name: "Levels" },
    })),
  ]);

  const decoded = decodeDrawingsDocument(text);
  assert.deepEqual(
    decoded.map(({ id }) => id),
    ["kept"]
  );
  assert.deepEqual(decoded[0]?.pane, {
    kind: "indicator",
    indicatorId: "rsi_1",
  });
  assert.deepEqual(decoded[0]?.sync, { kind: "chart", chartId: "trade-1" });
  assert.deepEqual(decoded[0]?.group, { id: "g1", name: "Levels" });
});

test("repeated ids are dropped; another version, invalid JSON or no document gives none", () => {
  const [first, second] = ALL_DRAWINGS;
  assert.ok(first !== undefined && second !== undefined);
  const repeated = { ...second, id: first.id };

  assert.deepEqual(
    decodeDrawingsDocument(encodeDrawingsDocument([first, repeated])),
    [first]
  );
  assert.deepEqual(decodeDrawingsDocument(document([], 3)), []);
  assert.deepEqual(decodeDrawingsDocument(JSON.stringify([first])), []);
  assert.deepEqual(decodeDrawingsDocument("{not json"), []);
  assert.deepEqual(decodeDrawingsDocument(null), []);
});

const V1_DRAWINGS: LegacyDrawing[] = [
  trendLine,
  { ...trendLine, id: "ray", tool: "ray" },
  {
    id: "h",
    tool: "horizontalLine",
    locked: false,
    updatedAt: 2,
    points: [start],
  },
  { ...trendLine, id: "hray", tool: "horizontalRay" },
  { id: "v", tool: "verticalLine", locked: false, updatedAt: 3, points: [end] },
  { ...trendLine, id: "rect", tool: "rectangle" },
  { ...trendLine, id: "fib", tool: "fibRetracement" },
  note,
];

test("a version 1 document decodes to saved drawings with today's look", () => {
  const decoded = decodeDrawingsDocument(document(V1_DRAWINGS, 1));
  const byId = new Map(decoded.map((drawing) => [drawing.id, drawing]));
  const primaryLine = {
    color: themeColor("primary"),
    width: 1,
    style: "solid",
  };

  assert.deepEqual(
    decoded.map(({ id, zIndex }) => [id, zIndex]),
    V1_DRAWINGS.map(({ id }, index) => [id, index])
  );
  decoded.forEach((drawing) => {
    assert.deepEqual(drawing.pane, { kind: "candle" });
    assert.deepEqual(drawing.sync, { kind: "global" });
    assert.equal(drawing.hidden, false);
    assert.deepEqual(drawing.visibility, DEFAULT_INTERVAL_VISIBILITY);
  });

  const line = byId.get(trendLine.id);
  assert.ok(line?.tool === "trendLine");
  assert.deepEqual(line.properties.stroke, primaryLine);
  assert.equal(Object.values(line.properties.stats).includes(true), false);
  assert.equal(line.properties.extendRight, false);
  const ray = byId.get("ray");
  assert.ok(ray?.tool === "ray");
  assert.equal(ray.properties.extendRight, true);

  const horizontal = byId.get("h");
  assert.ok(horizontal?.tool === "horizontalLine");
  assert.deepEqual(horizontal.properties.stroke, primaryLine);
  assert.equal(horizontal.properties.showAxisLabel, true);
  const horizontalRay = byId.get("hray");
  assert.ok(horizontalRay?.tool === "horizontalRay");
  assert.deepEqual(horizontalRay.points, [start]);

  const rectangle = byId.get("rect");
  assert.ok(rectangle?.tool === "rectangle");
  assert.deepEqual(rectangle.properties.stroke, primaryLine);
  assert.deepEqual(rectangle.properties.fill, {
    visible: true,
    color: themeColor("primary", 0.25),
  });

  const fib = byId.get("fib");
  assert.ok(fib?.tool === "fibRetracement");
  assert.deepEqual(
    fib.properties.levels
      .filter(({ visible }) => visible)
      .map(({ coeff }) => coeff),
    [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1]
  );
  assert.equal(
    fib.properties.levels.every(
      ({ color }) => color.kind === "theme" && color.token === "primary"
    ),
    true
  );
  assert.equal(fib.properties.fill.visible, false);
  assert.equal(fib.properties.trendLine.stroke.style, "dashed");
  assert.equal(fib.properties.showCoeffs && fib.properties.showPrices, true);

  const text = byId.get(note.id);
  assert.ok(text?.tool === "textNote");
  assert.equal(text.locked, true);
  assert.equal(text.properties.text.content, "Breakout");
  assert.equal(text.properties.text.style.size, 12);
  assert.deepEqual(text.properties.background, {
    visible: true,
    color: themeColor("background", 0.85),
  });
  assert.deepEqual(text.properties.border, {
    visible: true,
    color: themeColor("primary"),
  });
});

test("new drawings get TradingView's defaults, unlike version 1 ones", () => {
  const fib = ALL_DRAWINGS.find(({ tool }) => tool === "fibRetracement");
  assert.ok(fib?.tool === "fibRetracement");

  assert.equal(fib.properties.levels.length, 24);
  assert.equal(
    fib.properties.levels.filter(({ visible }) => visible).length,
    11
  );
  assert.equal(fib.properties.levelsStroke.width, 2);
  assert.equal(fib.properties.levels[1]?.color.kind, "palette");
});

test("a moved drawing keeps its properties; properties are decoded with defaults", () => {
  const channel = ALL_DRAWINGS.find(({ tool }) => tool === "parallelChannel");
  assert.ok(channel?.tool === "parallelChannel");
  const styled: Drawing = {
    ...channel,
    properties: {
      ...channel.properties,
      stroke: {
        color: paletteColor("#ef4444", 0.5),
        width: 3,
        style: "dotted",
      },
    },
  };

  const moved = drawingAtPoints(styled, pointsFor("parallelChannel").reverse());
  assert.ok(moved?.tool === "parallelChannel");
  assert.deepEqual(moved.properties, styled.properties);
  assert.equal(moved.points[0].timestamp, 3 * MINUTE);
  assert.equal(drawingAtPoints(styled, pointsFor("parallelChannel", 1)), null);
  assert.equal(
    drawingAtPoints(styled, [{ timestamp: 1 }, { value: 2 }, {}]),
    null
  );

  const restyled = drawingWithProperties(styled, { extendLeft: true });
  assert.ok(restyled?.tool === "parallelChannel");
  assert.equal(restyled.properties.extendLeft, true);
  assert.deepEqual(restyled.properties.stroke.width, 2);
  assert.equal(
    drawingWithProperties(styled, { stroke: { color: { kind: "x" } } }),
    null
  );
});

test("a saved drawing's overlay carries its template, pane, order, text and properties", () => {
  const text = ALL_DRAWINGS.find(({ tool }) => tool === "textNote");
  assert.ok(text !== undefined);
  const hidden: Drawing = { ...text, hidden: true, zIndex: 12, locked: true };

  const created = savedDrawingOverlayCreate(hidden, {
    ...options,
    paneId: "pane_rsi",
  });
  assert.equal(created.name, "ltxTextNote");
  assert.equal(created.paneId, "pane_rsi");
  assert.equal(created.groupId, "ltx-drawings");
  assert.equal(created.zLevel, 12);
  assert.equal(created.lock, true);
  assert.equal(created.visible, false);
  assert.deepEqual(created.extendData, {
    text: "First line\nSecond",
    properties: hidden.properties,
  });
  assert.equal(drawingTextContent(hidden), "First line\nSecond");

  const pitchfork = ALL_DRAWINGS.find(({ tool }) => tool === "pitchfork");
  assert.ok(pitchfork !== undefined);
  assert.equal(
    savedDrawingOverlayCreate(pitchfork, { ...options, paneId: "candle_pane" })
      .name,
    "ltxPitchfork"
  );
  assert.equal(drawingTextContent(pitchfork), "");
});

test("note text is one trimmed line of at most 200 characters", () => {
  assert.equal(normalizeNoteText("  Range \n high\t "), "Range high");
  assert.equal(normalizeNoteText("x".repeat(250)).length, 200);

  // A version 1 note keeps its text that way; one without text is dropped.
  const decoded = decodeDrawingsDocument(
    document(
      [
        { ...note, id: "kept", text: " a\nb " },
        { ...note, id: "blank", text: " \n " },
      ],
      1
    )
  );
  assert.deepEqual(
    decoded.map(({ id }) => id),
    ["kept"]
  );
  const [kept] = decoded;
  assert.ok(kept?.tool === "textNote");
  assert.equal(kept.properties.text.content, "a b");
});

test("points outside the bars (no timestamp) give no drawing", () => {
  const base = newDrawingBase({ id: "r", zIndex: 0, updatedAt: 1 });
  assert.equal(
    newDrawing(base, "rectangle", [{ timestamp: 10, value: 1 }, { value: 2 }]),
    null
  );
  // Chart points also carry the bar index, which is not kept.
  const chartPoints: Array<Partial<Point>> = [
    { timestamp: 10, value: 1, dataIndex: 4 },
    { timestamp: 20, value: 2, dataIndex: 5 },
  ];
  const placed = newDrawing(base, "rectangle", chartPoints);
  assert.deepEqual(placed?.points, [
    { timestamp: 10, value: 1 },
    { timestamp: 20, value: 2 },
  ]);
  assert.ok(placed !== null);
  assert.equal(
    drawingAtPoints(placed, [{ timestamp: 30, value: 3 }, { value: 4 }]),
    null
  );
});

test("a new drawing overlay has no points, so the user draws it", () => {
  const created = newDrawingOverlayCreate(
    "drawing_c",
    "fibRetracement",
    options
  );

  assert.equal(created.name, "ltxFibRetracement");
  assert.equal(created.groupId, "ltx-drawings");
  assert.equal(created.points, undefined);
  assert.equal(created.lock, false);
});
