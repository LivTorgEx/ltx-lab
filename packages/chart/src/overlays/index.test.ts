import assert from "node:assert/strict";
import { test } from "node:test";
import { getSupportedOverlays } from "klinecharts";

import { DRAWING_TOOL_DEFINITIONS } from "../drawings/drawingTools";
import "./index";

test("loading the chart's overlays registers the template of every drawing tool of the left toolbar", () => {
  const registered = getSupportedOverlays();
  const missing = Object.values(DRAWING_TOOL_DEFINITIONS).flatMap(
    (definition) =>
      registered.includes(definition.overlay) ? [] : [definition.tool]
  );
  assert.deepEqual(missing, []);
});
