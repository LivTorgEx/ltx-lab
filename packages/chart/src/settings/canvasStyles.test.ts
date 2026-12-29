import assert from "node:assert/strict";
import { test } from "node:test";

import type { AxisGap, YAxisOverride } from "klinecharts";

import { paletteColor, themeColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import type { ChartSettingsCanvas } from "../types/client/chart";
import { CHART_SETTINGS_DF } from "../utils/chart";
import {
  applyCanvasMargins,
  applyCanvasRightMargin,
  canvasAxisGap,
  canvasRightOffset,
  canvasStyles,
  type CanvasLayoutChart,
} from "./canvasStyles";

const CANVAS: ChartSettingsCanvas = CHART_SETTINGS_DF.canvas;

const THEME = { ...DEFAULT_CHART_THEME, border: "#1f2937" };

/** A chart with a candle pane of two scales (the series' and a compare's) and a bar space. */
function fakeChart(gap: AxisGap, barSpace: number) {
  const overrides: YAxisOverride[] = [];
  const offsets: number[] = [];
  let seriesGap = gap;
  const chart: CanvasLayoutChart = {
    getYAxes: ({ paneId }) =>
      paneId === CANDLE_PANE_ID
        ? [
            { id: "series", gap: seriesGap },
            { id: "compare", gap: { top: 0.2, bottom: 0.1 } },
          ]
        : [{ id: "volume", gap: { top: 0.2, bottom: 0.1 } }],
    overrideYAxis: (axis) => {
      overrides.push(axis);
      if (axis.id === "series" && axis.gap !== undefined) {
        seriesGap = { ...seriesGap, ...axis.gap };
      }
    },
    getBarSpace: () => ({ bar: barSpace }),
    setOffsetRightDistance: (distance) => {
      offsets.push(distance);
    },
  };
  return { chart, overrides, offsets };
}

test("the default margins are klinecharts' own gap and today's right space", () => {
  assert.deepEqual(canvasAxisGap(CANVAS), { top: 0.2, bottom: 0.1 });
  assert.equal(canvasRightOffset(CANVAS, 10), 80);
});

test("top and bottom margins become gap ratios that stay ratios", () => {
  assert.deepEqual(canvasAxisGap({ marginTop: 35, marginBottom: 0 }), {
    top: 0.35,
    bottom: 0,
  });
  // klinecharts reads 1 and above as pixels: 100 % stays a ratio.
  assert.deepEqual(canvasAxisGap({ marginTop: 100, marginBottom: -5 }), {
    top: 0.99,
    bottom: 0,
  });
});

test("the right margin is its bars at the current bar space", () => {
  assert.equal(canvasRightOffset({ marginRightBars: 12 }, 6), 72);
  assert.equal(canvasRightOffset({ marginRightBars: 0 }, 6), 0);
  assert.equal(canvasRightOffset({ marginRightBars: -3 }, 6), 0);

  const { chart, offsets } = fakeChart({ top: 0.2, bottom: 0.1 }, 7);
  applyCanvasRightMargin(chart, { marginRightBars: 3 });
  assert.deepEqual(offsets, [21]);
});

test("margins override the series' scale once, and only when its gap differs", () => {
  const { chart, overrides } = fakeChart({ top: 0.2, bottom: 0.1 }, 10);

  assert.equal(
    applyCanvasMargins(chart, { marginTop: 30, marginBottom: 5 }),
    true
  );
  assert.deepEqual(overrides, [
    { paneId: CANDLE_PANE_ID, id: "series", gap: { top: 0.3, bottom: 0.05 } },
  ]);

  // The same margins again leave the scale (and a range the user dragged) alone.
  assert.equal(
    applyCanvasMargins(chart, { marginTop: 30, marginBottom: 5 }),
    false
  );
  assert.equal(overrides.length, 1);
});

test("the default margins leave a default scale alone", () => {
  const { chart, overrides } = fakeChart({ top: 0.2, bottom: 0.1 }, 10);
  assert.equal(applyCanvasMargins(chart, CANVAS), false);
  assert.deepEqual(overrides, []);
});

test("grid lines show per direction", () => {
  const none = canvasStyles(
    { ...CANVAS, gridVertical: false, gridHorizontal: false },
    THEME
  );
  assert.deepEqual(none.grid, {
    horizontal: { show: false },
    vertical: { show: false },
  });

  const horizontal = canvasStyles(
    { ...CANVAS, gridVertical: false, gridHorizontal: true },
    THEME
  );
  assert.deepEqual(horizontal.grid, {
    horizontal: { show: true },
    vertical: { show: false },
  });
});

test("the crosshair style sets both crosshair lines", () => {
  const dashed = canvasStyles(CANVAS, THEME).crosshair;
  assert.deepEqual(dashed.horizontal.line, {
    style: "dashed",
    dashedValue: [4, 2],
  });
  assert.deepEqual(dashed.vertical.line, dashed.horizontal.line);

  const solid = canvasStyles(
    { ...CANVAS, crosshairStyle: "solid" },
    THEME
  ).crosshair;
  assert.equal(solid.horizontal.line.style, "solid");
  assert.equal(solid.vertical.line.style, "solid");

  const dotted = canvasStyles(
    { ...CANVAS, crosshairStyle: "dotted" },
    THEME
  ).crosshair;
  assert.deepEqual(dotted.vertical.line, {
    style: "dashed",
    dashedValue: [1, 1],
  });
});

test("the pane separator colour reaches the separator style", () => {
  assert.equal(
    canvasStyles(CANVAS, THEME).separator.color,
    THEME.border,
    "the default follows the theme border"
  );
  assert.equal(
    canvasStyles(
      { ...CANVAS, paneSeparatorColor: themeColor("primary") },
      THEME
    ).separator.color,
    THEME.primary
  );
  assert.equal(
    canvasStyles(
      { ...CANVAS, paneSeparatorColor: paletteColor("#ff0000") },
      THEME
    ).separator.color,
    "#ff0000"
  );
  const translucent = canvasStyles(
    { ...CANVAS, paneSeparatorColor: paletteColor("#ff0000", 0.5) },
    THEME
  ).separator.color;
  assert.equal(translucent, "rgba(255, 0, 0, 0.5)");
});
