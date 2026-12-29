import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor, themeColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import {
  drawingFillColor,
  drawingLineStyle,
  drawingTextStyle,
  resolveDrawingColor,
  translucentColor,
} from "./drawingStyles";

test("hex and rgb colours get an alpha; other formats are not guessed", () => {
  assert.equal(translucentColor("#14b8a6", 0.25), "rgba(20, 184, 166, 0.25)");
  assert.equal(translucentColor("#fa0", 0.5), "rgba(255, 170, 0, 0.5)");
  assert.equal(translucentColor(" rgb(1, 2, 3) ", 0.35), "rgba(1, 2, 3, 0.35)");
  assert.equal(
    translucentColor("rgb(1 2 3 / 50%)", 0.35),
    "rgba(1, 2, 3, 0.35)"
  );
  assert.equal(translucentColor("oklch(0.7 0.1 180)", 0.25), null);
});

test("theme colours follow the theme; palette colours stay", () => {
  const dark = DEFAULT_CHART_THEME;
  const light = { ...DEFAULT_CHART_THEME, primary: "#0f766e" };

  assert.equal(resolveDrawingColor(themeColor("primary"), dark), "#14b8a6");
  assert.equal(resolveDrawingColor(themeColor("primary"), light), "#0f766e");
  assert.equal(
    resolveDrawingColor(themeColor("primary", 0.2), light),
    "rgba(15, 118, 110, 0.2)"
  );
  assert.equal(
    resolveDrawingColor(paletteColor("#ef4444", 0.5), light),
    "rgba(239, 68, 68, 0.5)"
  );
  assert.equal(resolveDrawingColor(paletteColor("#ef4444"), light), "#ef4444");
  // A translucent colour of a theme without channels is not drawn opaque.
  assert.equal(
    resolveDrawingColor(themeColor("primary", 0.2), {
      ...dark,
      primary: "oklch(0.7 0.1 180)",
    }),
    null
  );
});

test("a stroke becomes the library line style with its dash pattern", () => {
  const theme = DEFAULT_CHART_THEME;

  assert.deepEqual(
    drawingLineStyle(
      { color: themeColor("primary"), width: 1, style: "dashed" },
      theme
    ),
    { style: "dashed", size: 1, color: "#14b8a6", dashedValue: [2, 2] }
  );
  assert.deepEqual(
    drawingLineStyle(
      { color: paletteColor("#3b82f6"), width: 3, style: "dotted" },
      theme
    ),
    { style: "dashed", size: 3, color: "#3b82f6", dashedValue: [3, 3] }
  );
  assert.deepEqual(
    drawingLineStyle(
      { color: themeColor("long"), width: 2, style: "solid" },
      theme
    ),
    { style: "solid", size: 2, color: theme.long, dashedValue: [] }
  );
});

test("an area is filled only while its fill is on; text uses the chart font", () => {
  const theme = DEFAULT_CHART_THEME;

  assert.equal(
    drawingFillColor({ visible: false, color: themeColor("primary") }, theme),
    null
  );
  assert.equal(
    drawingFillColor({ visible: true, color: themeColor("short", 0.4) }, theme),
    translucentColor(theme.short, 0.4)
  );
  assert.deepEqual(
    drawingTextStyle(
      { color: themeColor("foreground"), size: 14, bold: true, italic: true },
      theme
    ),
    {
      color: theme.foreground,
      size: 14,
      family: theme.fontFamily,
      weight: "italic bold",
    }
  );
  assert.equal(
    drawingTextStyle(
      { color: themeColor("foreground"), size: 12, bold: false, italic: false },
      theme
    ).weight,
    "normal"
  );
});
