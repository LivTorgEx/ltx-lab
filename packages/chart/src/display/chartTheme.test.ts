import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_CHART_THEME,
  chartThemeFromStyles,
  isTransparentColor,
  type ChartThemeStyle,
} from "./chartTheme";

function style(properties: Record<string, string>): ChartThemeStyle {
  return { getPropertyValue: (name) => properties[name] ?? "" };
}

const TOKENS = {
  "--background": " #030712",
  "--foreground": "#f9fafb ",
  "--border": "#1f2937",
  "--brand-primary": "#14b8a6",
  "--trading-long-color": "#22c55e",
  "--trading-short-color": "#ef4444",
  "font-family": "Inter, sans-serif",
};

test("the background is the nearest non-transparent one around the chart", () => {
  const theme = chartThemeFromStyles([
    style({ ...TOKENS, "background-color": "rgba(0, 0, 0, 0)" }),
    style({ "background-color": "transparent" }),
    style({ "background-color": "rgb(0, 0, 0)" }),
    style({ "background-color": "rgb(3, 7, 18)" }),
  ]);

  assert.deepEqual(theme, {
    background: "rgb(0, 0, 0)",
    foreground: "#f9fafb",
    border: "#1f2937",
    primary: "#14b8a6",
    long: "#22c55e",
    short: "#ef4444",
    fontFamily: "Inter, sans-serif",
  });
});

test("without a visible background the page token is used, and missing tokens default", () => {
  const theme = chartThemeFromStyles([
    style({
      "--background": "#f9fafb",
      "background-color": "rgba(0, 0, 0, 0)",
    }),
    style({ "background-color": "oklch(0.13 0.028 261.692 / 0)" }),
  ]);

  assert.deepEqual(theme, {
    ...DEFAULT_CHART_THEME,
    background: "#f9fafb",
  });
  assert.deepEqual(chartThemeFromStyles([]), DEFAULT_CHART_THEME);
});

test("only fully transparent colours are transparent", () => {
  for (const color of [
    "",
    "transparent",
    "rgba(0, 0, 0, 0)",
    "rgba(255, 255, 255, 0.0)",
    "rgb(0 0 0 / 0)",
    "oklch(0.13 0.028 261.692 / 0%)",
  ]) {
    assert.equal(isTransparentColor(color), true, color);
  }
  for (const color of [
    "rgb(0, 0, 0)",
    "rgba(0, 0, 0, 0.5)",
    "rgba(0, 0, 0, 1)",
    "oklch(0.13 0.028 261.692)",
    "oklch(0.13 0.028 261.692 / 0.4)",
    "#000000",
  ]) {
    assert.equal(isTransparentColor(color), false, color);
  }
});
