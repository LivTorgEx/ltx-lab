import assert from "node:assert/strict";
import { test } from "node:test";

import type { ChartColor } from "../../types/client/color";
import type { DrawingSettingsTab } from "../drawingController";
import { DRAWING_TOOL_DEFINITIONS } from "../drawingTools";
import { newDrawing, newDrawingBase } from "../serialize";
import type { Drawing, DrawingTool } from "../types";
import { DRAWING_FIELD_TABLES } from "./fieldTables";
import {
  drawingFieldValues,
  drawingsWithToolbarItem,
  drawingsWithValue,
  drawingWithValue,
  fieldColor,
  fieldNumber,
  placedDrawingSettingsTab,
} from "./fieldTypes";

const MINUTE = 60_000;
const T0 = Date.UTC(2026, 0, 5, 9, 0);

/** Every tool of the left toolbar's Trend tools group. */
const TREND_TOOLS: readonly DrawingTool[] = Object.values(
  DRAWING_TOOL_DEFINITIONS
).flatMap((definition) =>
  definition.group === "trend" ? [definition.tool] : []
);

/** A saved `tool` drawing with the defaults, placed with as many clicks as it takes. */
function drawingOf(tool: DrawingTool, index: number): Drawing {
  const rule = DRAWING_TOOL_DEFINITIONS[tool].points;
  const count = rule.kind === "fixed" ? rule.count : rule.min;
  const points = Array.from({ length: count }, (_, step) => ({
    timestamp: T0 + step * 10 * MINUTE,
    value: 100 + (step % 2 === 0 ? step : 20 - step),
  }));
  const drawing = newDrawing(
    newDrawingBase({ id: `${tool}_${index}`, zIndex: index, updatedAt: 1 }),
    tool,
    points
  );
  assert.ok(drawing, `a ${tool} is placed`);
  return drawing;
}

/** The regression trend is a data tool: Template only on its floating toolbar. */
const DATA_TOOL: DrawingTool = "regressionTrend";

test("the floating toolbar's line colour and width edit every Trend tool through the chart's field tables", () => {
  const styled = TREND_TOOLS.filter((tool) => tool !== DATA_TOOL);
  assert.ok(styled.length > 0);
  const drawings = styled.map(drawingOf);

  const colorTargets = drawingsWithToolbarItem(
    drawings,
    DRAWING_FIELD_TABLES,
    "line_color"
  );
  assert.deepEqual(
    colorTargets.map(({ drawing }) => drawing.tool),
    styled
  );
  const color: ChartColor = { kind: "palette", hex: "#123456", opacity: 1 };
  const colored = drawingsWithValue(colorTargets, color);
  assert.equal(colored.length, drawings.length);
  colored.forEach((drawing, index) => {
    const target = colorTargets[index];
    assert.ok(target);
    assert.notDeepEqual(
      fieldColor(drawingFieldValues(target.drawing), target.path),
      color
    );
    assert.deepEqual(
      fieldColor(drawingFieldValues(drawing), target.path),
      color
    );
  });

  const widthTargets = drawingsWithToolbarItem(
    drawings,
    DRAWING_FIELD_TABLES,
    "line_width"
  );
  assert.deepEqual(
    widthTargets.map(({ drawing }) => drawing.tool),
    styled
  );
  const widened = drawingsWithValue(widthTargets, 4);
  assert.equal(widened.length, drawings.length);
  widened.forEach((drawing, index) => {
    const target = widthTargets[index];
    assert.ok(target);
    assert.notEqual(
      fieldNumber(drawingFieldValues(target.drawing), target.path),
      4
    );
    assert.equal(fieldNumber(drawingFieldValues(drawing), target.path), 4);
  });
});

test("the regression trend gets its Settings tabs from the chart's field tables, and no line controls", () => {
  const regression = drawingOf(DATA_TOOL, 0);
  const table = DRAWING_FIELD_TABLES.stored(DATA_TOOL);
  assert.ok(table);
  assert.ok(table.inputs.length > 0 && table.style.length > 0);
  assert.deepEqual(
    drawingsWithToolbarItem([regression], DRAWING_FIELD_TABLES, "line_color"),
    []
  );
});

/** The MEASURERS section of the Forecasting and measurement group. */
const MEASURER_TOOLS: readonly DrawingTool[] = [
  "priceRange",
  "dateRange",
  "dateAndPriceRange",
];

test("the floating toolbar's line colour edits the measurers through the chart's field tables, and passes a long position by", () => {
  const position: DrawingTool = "longPosition";
  const drawings = [...MEASURER_TOOLS, position].map(drawingOf);

  const targets = drawingsWithToolbarItem(
    drawings,
    DRAWING_FIELD_TABLES,
    "line_color"
  );
  assert.deepEqual(
    targets.map(({ drawing }) => drawing.tool),
    MEASURER_TOOLS
  );
  const color: ChartColor = { kind: "palette", hex: "#654321", opacity: 1 };
  const colored = drawingsWithValue(targets, color);
  assert.equal(colored.length, MEASURER_TOOLS.length);
  colored.forEach((drawing, index) => {
    const target = targets[index];
    assert.ok(target);
    assert.notDeepEqual(
      fieldColor(drawingFieldValues(target.drawing), target.path),
      color
    );
    assert.deepEqual(
      fieldColor(drawingFieldValues(drawing), target.path),
      color
    );
  });
});

/**
 * Where a placed Annotation tool's Settings open: the text tools on the Text tab (the Text
 * tool's own text dialog is the controller's), the Image on Style where its file is picked;
 * the price labels and the flag have nothing to enter.
 */
const PLACED_TAB: {
  readonly [Tool in DrawingTool]?: DrawingSettingsTab | null;
} = {
  textNote: "text",
  note: "text",
  pin: "text",
  table: "text",
  callout: "text",
  comment: "text",
  signpost: "text",
  image: "style",
  priceNote: null,
  priceLabel: null,
  flagMark: null,
};

test("the chart's field tables open each placed Annotation tool where its content is entered", () => {
  const annotations = Object.values(DRAWING_TOOL_DEFINITIONS).flatMap(
    (definition) =>
      definition.group === "annotations" ? [definition.tool] : []
  );
  assert.deepEqual([...annotations].sort(), Object.keys(PLACED_TAB).sort());
  annotations.forEach((tool) => {
    const table = DRAWING_FIELD_TABLES.stored(tool);
    assert.ok(table, tool);
    assert.equal(placedDrawingSettingsTab(tool, table), PLACED_TAB[tool], tool);
  });
});

test("the floating toolbar's Color recolours an Icon through the chart's field tables; an Emoji has none", () => {
  const icon = drawingOf("icon", 0);
  const toolbar = DRAWING_FIELD_TABLES.stored("icon")?.toolbar ?? [];
  const items = toolbar.flatMap((item) =>
    item.kind === "color" ? [item] : []
  );
  assert.equal(items.length, 1);
  const color: ChartColor = { kind: "palette", hex: "#0a0b0c", opacity: 1 };
  items.forEach((item) => {
    assert.notDeepEqual(fieldColor(drawingFieldValues(icon), item.path), color);
    const recoloured = drawingWithValue(icon, item.path, color);
    assert.ok(recoloured);
    assert.deepEqual(
      fieldColor(drawingFieldValues(recoloured), item.path),
      color
    );
  });

  const emoji = DRAWING_FIELD_TABLES.stored("emoji");
  assert.ok(emoji && emoji.style.length > 0);
  assert.deepEqual(emoji.toolbar, []);
});
