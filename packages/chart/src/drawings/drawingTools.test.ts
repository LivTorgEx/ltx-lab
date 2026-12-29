import assert from "node:assert/strict";
import { test } from "node:test";
import { getOverlayClass } from "klinecharts";

import { LINE_OVERLAY_NAMES } from "../overlays/lines";
import { DRAWING_TOOL_DEFINITIONS, drawingPointsFit } from "./drawingTools";
import { decodeDrawingsDocument, encodeDrawingsDocument } from "./serialize";
import type { DrawingTool } from "./types";

const MINUTE = 60_000;

/** The LINES tools drawn before by the library's templates, with TradingView's clicks. */
const SWITCHED_TOOLS: ReadonlyArray<{
  tool: Extract<
    DrawingTool,
    "trendLine" | "ray" | "horizontalLine" | "horizontalRay" | "verticalLine"
  >;
  clicks: number;
}> = [
  { tool: "trendLine", clicks: 2 },
  { tool: "ray", clicks: 2 },
  { tool: "horizontalLine", clicks: 1 },
  { tool: "horizontalRay", clicks: 1 },
  { tool: "verticalLine", clicks: 1 },
];

/** Clicks a klinecharts template takes to draw (its steps after the first). */
function templateClicks(name: string): number {
  const Template = getOverlayClass(name);
  assert.ok(Template !== null, `${name} is registered`);
  return new Template().totalStep - 1;
}

test("Trendline, Ray, Horizontal line, Horizontal ray and Vertical line draw with the trend templates, in TradingView's clicks", () => {
  SWITCHED_TOOLS.forEach(({ tool, clicks }) => {
    const template = DRAWING_TOOL_DEFINITIONS[tool].overlay;
    assert.equal(template, LINE_OVERLAY_NAMES[tool], tool);
    assert.equal(templateClicks(template), clicks, tool);
    // The clicks are the points the drawing is saved with.
    assert.equal(drawingPointsFit(tool, clicks), true, tool);
  });
});

test("drawings of these tools saved before keep their tool and fit the trend templates", () => {
  const at = (bar: number, value: number) => ({
    timestamp: bar * MINUTE,
    value,
  });
  // Version 1 stored a horizontal ray with a direction point for the library's template.
  const version1 = JSON.stringify({
    schemaVersion: 1,
    drawings: [
      { tool: "trendLine", points: [at(1, 100), at(4, 104)] },
      { tool: "ray", points: [at(2, 101), at(5, 103)] },
      { tool: "horizontalLine", points: [at(3, 102)] },
      { tool: "horizontalRay", points: [at(4, 99), at(9, 99)] },
      { tool: "verticalLine", points: [at(5, 100)] },
    ].map((drawing, index) => ({
      ...drawing,
      id: `v1_${index}`,
      locked: false,
      updatedAt: 1,
    })),
  });

  const decoded = decodeDrawingsDocument(version1);
  assert.deepEqual(
    decoded.map(({ tool }) => tool),
    SWITCHED_TOOLS.map(({ tool }) => tool)
  );
  decoded.forEach((drawing) =>
    assert.equal(
      drawing.points.length,
      templateClicks(DRAWING_TOOL_DEFINITIONS[drawing.tool].overlay),
      drawing.tool
    )
  );
  const ray = decoded.find(({ tool }) => tool === "horizontalRay");
  assert.deepEqual(ray?.points, [at(4, 99)]);

  // Saved again (version 2), they keep the same tools: no template name is stored.
  const saved = encodeDrawingsDocument(decoded);
  assert.deepEqual(
    decodeDrawingsDocument(saved).map(({ id, tool }) => [id, tool]),
    decoded.map(({ id, tool }) => [id, tool])
  );
  SWITCHED_TOOLS.forEach(({ tool }) =>
    assert.equal(saved.includes(LINE_OVERLAY_NAMES[tool]), false, tool)
  );
});
