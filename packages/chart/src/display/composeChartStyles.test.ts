import assert from "node:assert/strict";
import { test } from "node:test";
import {
  utils,
  type CandleBarColorCallback,
  type DeepPartial,
  type KLineData,
  type Styles,
} from "klinecharts";

import { canvasStyles } from "../settings/canvasStyles";
import type { ChartSettingsCanvas } from "../types/client/chart";
import { parseChartSettings } from "../utils/chart";
import { resolveChartColor } from "./chartColor";
import { DEFAULT_CHART_THEME, type ChartTheme } from "./chartTheme";
import { DEFAULT_CHART_TYPE_STYLES } from "./chartTypeSettings";
import { composeChartStyles, type ChartStyleInput } from "./composeChartStyles";
import { DEFAULT_SCALE } from "./scaleSettings";

/** The parts of a klinecharts theme preset the composer's fragments write over. */
const PRESET: DeepPartial<Styles> = {
  grid: { horizontal: { show: true }, vertical: { show: true } },
  separator: { color: "#888888" },
  crosshair: {
    horizontal: { line: { show: true, style: "dashed", dashedValue: [4, 2] } },
    vertical: { line: { show: true, style: "dashed", dashedValue: [4, 2] } },
  },
  candle: {
    type: "candle_solid",
    bar: {
      compareRule: "current_open",
      upColor: "#2DC08E",
      downColor: "#F92855",
      noChangeColor: "#888888",
      upBorderColor: "#2DC08E",
      downBorderColor: "#F92855",
      noChangeBorderColor: "#888888",
      upWickColor: "#2DC08E",
      downWickColor: "#F92855",
      noChangeWickColor: "#888888",
    },
    priceMark: {
      show: true,
      high: { show: true },
      low: { show: true },
      last: { show: true },
    },
    tooltip: { showRule: "always" },
  },
  indicator: { tooltip: { showRule: "always" } },
};

/** A chart's styles: `setStyles` merges each value onto them (klinecharts' `merge`). */
type StyleStore = { styles: DeepPartial<Styles> };

/** The chart's one apply effect: the theme preset, then the composed styles. */
function apply(store: StyleStore, input: ChartStyleInput): void {
  utils.merge(store.styles, PRESET);
  utils.merge(store.styles, composeChartStyles(input));
}

const LIGHT: ChartTheme = {
  ...DEFAULT_CHART_THEME,
  background: "#ffffff",
  border: "#e5e7eb",
  long: "#16a34a",
  short: "#dc2626",
};

const NO_GRID: ChartSettingsCanvas = {
  ...parseChartSettings(null).canvas,
  gridHorizontal: false,
  gridVertical: false,
};

function input(
  theme: ChartTheme,
  changes: Partial<ChartStyleInput> = {}
): ChartStyleInput {
  return {
    chartType: "hollow_candles",
    chartStyles: DEFAULT_CHART_TYPE_STYLES,
    mainSeriesVisible: true,
    scale: DEFAULT_SCALE,
    timeframe: 60,
    canvas: canvasStyles(NO_GRID, theme),
    cursor: "cross",
    theme,
    forecastShown: false,
    ...changes,
  };
}

function bar(open: number, close: number): KLineData {
  return {
    timestamp: 0,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
  };
}

function barCallback(store: StyleStore): CandleBarColorCallback {
  const value = store.styles.candle?.bar;
  if (typeof value !== "function") {
    throw new Error("hollow candles colour each bar");
  }
  return value;
}

test("a theme change keeps the hollow candles' rule and the Canvas settings", () => {
  const store: StyleStore = { styles: utils.clone(PRESET) };
  apply(store, input(DEFAULT_CHART_THEME));
  // The theme switch re-applies the preset, then the composed styles in the new colours.
  apply(store, input(LIGHT));

  const colour = barCallback(store);
  const up = resolveChartColor(
    DEFAULT_CHART_TYPE_STYLES.hollow_candles.body.up,
    LIGHT
  );
  // Close above the previous close: up, even on a falling bar.
  assert.equal(
    colour({ prev: bar(10, 10), current: bar(12, 11), next: null }).color,
    up
  );
  assert.equal(up, LIGHT.long);
  assert.equal(store.styles.grid?.horizontal?.show, false);
  assert.equal(store.styles.grid?.vertical?.show, false);
  assert.equal(store.styles.separator?.color, LIGHT.border);
  // The DOM legend replaces the canvas tooltips after every apply.
  assert.equal(store.styles.candle?.tooltip?.showRule, "none");
  assert.equal(store.styles.indicator?.tooltip?.showRule, "none");
});

test("a settings change keeps the other settings' styles", () => {
  const store: StyleStore = { styles: utils.clone(PRESET) };
  apply(store, input(DEFAULT_CHART_THEME));
  // The Dot cursor hides the crosshair lines; the chart type and Canvas stay as they were.
  apply(store, input(DEFAULT_CHART_THEME, { cursor: "dot" }));

  assert.equal(typeof store.styles.candle?.bar, "function");
  assert.equal(store.styles.grid?.horizontal?.show, false);
  assert.equal(store.styles.separator?.color, DEFAULT_CHART_THEME.border);
  assert.equal(store.styles.crosshair?.horizontal?.line?.show, false);
  assert.equal(store.styles.crosshair?.vertical?.line?.show, false);

  // Back to candles: the bar is coloured by its open again, not by the hollow rule.
  apply(store, input(DEFAULT_CHART_THEME, { chartType: "candles" }));
  const candles = store.styles.candle?.bar;
  assert.notEqual(typeof candles, "function");
  if (typeof candles === "function" || candles === undefined) {
    throw new Error("candles colour by rule");
  }
  assert.equal(candles.compareRule, "current_open");
  assert.equal(candles.upColor, DEFAULT_CHART_THEME.long);
  assert.equal(store.styles.crosshair?.horizontal?.line?.show, true);
});

test("the hidden main series draws no bars and no price marks, and shows them again", () => {
  const store: StyleStore = { styles: utils.clone(PRESET) };
  apply(
    store,
    input(DEFAULT_CHART_THEME, {
      chartType: "candles",
      mainSeriesVisible: false,
    })
  );
  assert.equal(store.styles.candle?.priceMark?.show, false);
  const hidden = store.styles.candle?.bar;
  if (typeof hidden === "function" || hidden === undefined) {
    throw new Error("the hidden series is drawn transparent");
  }
  assert.equal(hidden.upColor, "rgba(0, 0, 0, 0)");
  assert.equal(hidden.downWickColor, "rgba(0, 0, 0, 0)");

  apply(store, input(DEFAULT_CHART_THEME, { chartType: "candles" }));
  assert.equal(store.styles.candle?.priceMark?.show, true);
  const shown = store.styles.candle?.bar;
  if (typeof shown === "function" || shown === undefined) {
    throw new Error("candles colour by rule");
  }
  assert.equal(shown.upColor, DEFAULT_CHART_THEME.long);
});

test("klinecharts' own high and low marks stay off over the preset: the main series draws them", () => {
  const store: StyleStore = { styles: {} };
  apply(store, input(DEFAULT_CHART_THEME));
  assert.equal(store.styles.candle?.priceMark?.show, true);
  assert.equal(store.styles.candle?.priceMark?.high?.show, false);
  assert.equal(store.styles.candle?.priceMark?.low?.show, false);
});
