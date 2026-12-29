import assert from "node:assert/strict";
import { test } from "node:test";

import type { JsonValue } from "../types/client/json";
import {
  DEFAULT_CHART_THEME,
  chartThemeFromStyles,
  type ChartTheme,
} from "./chartTheme";
import {
  decodeChartColor,
  paletteColor,
  resolveChartColor,
  themeColor,
} from "./chartColor";

const LIGHT: ChartTheme = {
  ...DEFAULT_CHART_THEME,
  primary: "#2563eb",
  long: "#16a34a",
};

test("a theme colour resolves to the token of the current theme", () => {
  const long = themeColor("long");

  assert.equal(resolveChartColor(long, DEFAULT_CHART_THEME), "#34d399");
  assert.equal(resolveChartColor(long, LIGHT), "#16a34a");
});

test("a theme colour with opacity follows a theme change", () => {
  const fill = themeColor("primary", 0.2);

  assert.equal(
    resolveChartColor(fill, DEFAULT_CHART_THEME),
    "rgba(20, 184, 166, 0.2)"
  );
  assert.equal(resolveChartColor(fill, LIGHT), "rgba(37, 99, 235, 0.2)");
});

test("a palette colour keeps its hex and applies its opacity in every theme", () => {
  assert.equal(
    resolveChartColor(paletteColor("#ff9800"), DEFAULT_CHART_THEME),
    "#ff9800"
  );
  assert.equal(
    resolveChartColor(paletteColor("#ff9800", 0.5), LIGHT),
    "rgba(255, 152, 0, 0.5)"
  );
});

test("stored colours decode; invalid ones give the fallback", () => {
  const fallback = themeColor("border");

  assert.deepEqual(
    decodeChartColor({ kind: "theme", token: "short", opacity: 0.3 }, fallback),
    themeColor("short", 0.3)
  );
  assert.deepEqual(
    decodeChartColor({ kind: "palette", hex: "#ABCDEF", opacity: 1 }, fallback),
    paletteColor("#ABCDEF")
  );
  const invalid: JsonValue[] = [
    "#ffffff",
    { kind: "theme", token: "accent", opacity: 1 },
    { kind: "palette", hex: "#fff", opacity: 1 },
    { kind: "palette", hex: "#ffffff", opacity: 1.5 },
    { kind: "palette", hex: "#ffffff" },
    { kind: "gradient", hex: "#ffffff", opacity: 1 },
  ];
  assert.deepEqual(decodeChartColor(undefined, fallback), fallback);
  for (const stored of invalid) {
    assert.deepEqual(
      decodeChartColor(stored, fallback),
      fallback,
      JSON.stringify(stored)
    );
  }
});

test("a theme colour with opacity over a Tailwind v4 page keeps the page colour", () => {
  // The legend's status-line background: the chart background at 50 %.
  const background = themeColor("background", 0.5);
  for (const computed of [
    "oklch(0.13 0.028 261.692)",
    "lab(1.90334 0.278696 -5.48866)",
    "oklab(0.13 -0.004046 -0.027706 / 0.8)",
  ]) {
    const theme = chartThemeFromStyles([
      {
        getPropertyValue: (name) =>
          name === "background-color" ? computed : "",
      },
    ]);
    assert.equal(
      resolveChartColor(background, theme),
      "rgba(3, 7, 18, 0.5)",
      computed
    );
  }
});
