import assert from "node:assert/strict";
import { test } from "node:test";
import {
  getSupportedOverlays,
  type Coordinate,
  type OverlayFigure,
} from "klinecharts";
import { Star } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";

import { paletteColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { DRAWING_DEFAULTS } from "../drawings/drawingDefaults";
import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import { IMAGE_FIGURE_TYPE } from "../drawings/figures";
import {
  drawingOverlayData,
  drawingWithProperties,
  newDrawing,
  newDrawingBase,
} from "../drawings/serialize";
import {
  drawingFieldValues,
  drawingWithValue,
  fieldColor,
  fieldValue,
} from "../drawings/settings/fieldTypes";
import { ICON_FIELD_TABLES } from "../drawings/settings/iconsFields";
import type { Drawing, GlyphProperties, GlyphTool } from "../drawings/types";
import {
  emojiFigures,
  GLYPH_OVERLAY_NAMES,
  iconFigures,
  iconSvgSource,
  type GlyphFigureParams,
  type GlyphOverlayExtend,
} from "./icons";

const AT: Coordinate = { x: 120, y: 90 };
const GLYPH_TOOLS: readonly GlyphTool[] = ["emoji", "icon"];

function drawingOf(tool: GlyphTool, patch: Partial<GlyphProperties>): Drawing {
  const created = newDrawing(
    newDrawingBase({ id: `${tool}_1`, zIndex: 0, updatedAt: 1 }),
    tool,
    [{ timestamp: Date.UTC(2026, 0, 5), value: 10 }]
  );
  assert.ok(created);
  const edited = drawingWithProperties(created, {
    ...DRAWING_DEFAULTS.glyph(tool),
    ...patch,
  });
  assert.ok(edited);
  return edited;
}

function params(extendData: GlyphOverlayExtend): GlyphFigureParams {
  return {
    overlay: { extendData },
    coordinates: [AT],
    theme: DEFAULT_CHART_THEME,
  };
}

function saved(drawing: Drawing, selected = false): GlyphOverlayExtend {
  return { ...drawingOverlayData(drawing), selected };
}

function byKey(
  figures: readonly OverlayFigure[],
  key: string
): OverlayFigure | undefined {
  return figures.find((figure) => figure.key === key);
}

test("the Emoji and Icon templates are registered under the names the tool table gives", () => {
  const overlays = getSupportedOverlays();
  GLYPH_TOOLS.forEach((tool) => {
    assert.equal(
      GLYPH_OVERLAY_NAMES[tool],
      DRAWING_TOOL_DEFINITIONS[tool].overlay
    );
    assert.ok(overlays.includes(GLYPH_OVERLAY_NAMES[tool]), tool);
  });
});

test("an emoji being placed draws the picked glyph at the default size", () => {
  const figures = emojiFigures(params({ glyph: "🚀" }));
  const emoji = byKey(figures, "emoji");
  assert.deepEqual(emoji?.attrs, {
    x: AT.x,
    y: AT.y,
    angle: 0,
    text: "🚀",
    align: "center",
    baseline: "middle",
  });
  assert.ok(JSON.stringify(emoji?.styles).includes('"size":40'));
  // Its square takes the pointer.
  assert.equal(byKey(figures, "glyph")?.ignoreEvent, false);
});

test("a saved emoji is drawn at its size, turned by its angle; selected with its point mark and its handles", () => {
  const drawing = drawingOf("emoji", { glyph: "🔥", size: 64, angle: 90 });
  const figures = emojiFigures(params(saved(drawing, true)));
  const emoji = byKey(figures, "emoji");
  assert.ok(JSON.stringify(emoji?.attrs).includes('"text":"🔥"'));
  assert.ok(JSON.stringify(emoji?.attrs).includes(`"angle":${Math.PI / 2}`));
  assert.ok(JSON.stringify(emoji?.styles).includes('"size":64'));
  assert.ok(byKey(figures, "selection:0"));
  assert.ok(byKey(figures, "handle:size"));
  assert.ok(byKey(figures, "handle:rotation"));
  // Not selected: no mark, no handles.
  const idle = emojiFigures(params(saved(drawing)));
  assert.equal(byKey(idle, "selection:0"), undefined);
  assert.equal(byKey(idle, "handle:size"), undefined);
  assert.equal(byKey(idle, "handle:rotation"), undefined);
  // A selected icon has them too.
  const icon = iconFigures(
    params(saved(drawingOf("icon", { size: 40 }), true)),
    () => null
  );
  assert.ok(byKey(icon, "handle:size"));
  assert.ok(byKey(icon, "handle:rotation"));
});

test("an icon draws its SVG in the drawing's colour as a turned picture at the colour's opacity", () => {
  const drawing = drawingOf("icon", {
    glyph: "star",
    size: 40,
    angle: 45,
    color: paletteColor("#ff0000", 0.5),
  });
  const asked: string[] = [];
  const figures = iconFigures(params(saved(drawing)), (name, color) => {
    asked.push(`${name} ${color}`);
    return "data:image/svg+xml,star";
  });
  assert.deepEqual(asked, ["star #ff0000"]);
  const icon = byKey(figures, "icon");
  assert.equal(icon?.type, IMAGE_FIGURE_TYPE);
  assert.deepEqual(icon?.attrs, {
    x: AT.x - 20,
    y: AT.y - 20,
    width: 40,
    height: 40,
    source: "data:image/svg+xml,star",
    opacity: 0.5,
    angle: Math.PI / 4,
  });
  // Until its SVG is ready: only its square.
  const waiting = iconFigures(params(saved(drawing)), () => null);
  assert.deepEqual(
    waiting.map(({ key }) => key),
    ["glyph"]
  );
});

test("an icon in a theme colour asks for its SVG in the theme's colour", () => {
  const drawing = drawingOf("icon", { glyph: "flag" });
  const asked: string[] = [];
  iconFigures(params(saved(drawing)), (name, color) => {
    asked.push(`${name} ${color}`);
    return null;
  });
  assert.deepEqual(asked, [`flag ${DEFAULT_CHART_THEME.primary}`]);
  // An icon without a name asks for nothing.
  iconFigures(params({ glyph: "" }), () => {
    throw new Error("no icon to render");
  });
});

test("an icon of the app's icon set becomes an SVG data URL with its lines in the colour", () => {
  const source = iconSvgSource(Star, "#ff0000", renderToStaticMarkup);
  const prefix = "data:image/svg+xml;charset=utf-8,";
  assert.ok(source.startsWith(prefix));
  const markup = decodeURIComponent(source.slice(prefix.length));
  assert.ok(markup.startsWith("<svg"), markup);
  assert.ok(markup.includes('xmlns="http://www.w3.org/2000/svg"'), markup);
  assert.ok(markup.includes('stroke="#ff0000"'), markup);
  assert.ok(markup.includes('width="64"'), markup);
  assert.ok(markup.includes("<path"), markup);
});

test("the Emoji and Icon settings fields edit size, angle and the icon's colour", () => {
  GLYPH_TOOLS.forEach((tool) => {
    const drawing = drawingOf(tool, {
      glyph: tool === "emoji" ? "🚀" : "star",
    });
    const table = ICON_FIELD_TABLES[tool];
    const values = drawingFieldValues(drawing);
    table.style.forEach((field) => {
      assert.notEqual(fieldValue(values, field.path), undefined, tool);
    });
    const bigger = drawingWithValue(drawing, ["size"], 72);
    const turned = drawingWithValue(drawing, ["angle"], -30);
    assert.equal(
      bigger !== null && bigger.tool === tool && bigger.properties.size,
      72
    );
    assert.equal(
      turned !== null && turned.tool === tool && turned.properties.angle,
      -30
    );
    table.toolbar.forEach((item) => {
      assert.ok(item.kind === "color" && fieldColor(values, item.path), tool);
    });
  });
  assert.deepEqual(ICON_FIELD_TABLES.emoji.toolbar, []);
  assert.equal(ICON_FIELD_TABLES.icon.toolbar.length, 1);
});
