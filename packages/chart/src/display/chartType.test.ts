import assert from "node:assert/strict";
import { test } from "node:test";
import type {
  CandleBarColor,
  CandleBarColorCallback,
  KLineData,
} from "klinecharts";

import {
  CHART_TYPES,
  type ChartType,
  type ChartTypeStyles,
} from "../types/client/chart";
import type { JsonValue } from "../types/client/json";
import {
  EMPTY_UNDO_STACK,
  pushUndo,
  redoStep,
  undoStep,
  type UndoStack,
} from "../undo/undoStack";
import { parseChartSettings } from "../utils/chart";
import { paletteColor, resolveChartColor } from "./chartColor";
import { DEFAULT_CHART_THEME } from "./chartTheme";
import {
  CHART_TYPE_GROUPS,
  CHART_TYPE_LABELS,
  CHART_TYPE_UNDO_LABEL,
  MAIN_SERIES_AREA_VALUE,
  changeChartType,
  chartTypeCandleStyle,
  chartTypeDisabledReason,
  chartTypeDrawing,
  chartTypeMenuRows,
  chartTypeStyles,
  colorWithAlpha,
  isReplayableChartType,
  isTimeBasedChartType,
  toggleFavoriteChartType,
  type ChartTypeAvailability,
  type ChartTypeCandleStyle,
  type ChartTypeStore,
} from "./chartType";
import { DEFAULT_CHART_TYPE_STYLES } from "./chartTypeSettings";

const THEME = { primary: "#14b8a6" };
const FULL_THEME = DEFAULT_CHART_THEME;
const TRANSPARENT = "rgba(0, 0, 0, 0)";

function json(style: ChartTypeCandleStyle): JsonValue {
  return JSON.parse(JSON.stringify(style));
}

/** klinecharts 10.1.0 `merge`, as `setStyles` applies a style onto the current one. */
function merge(target: JsonValue, source: JsonValue): JsonValue {
  if (
    target === null ||
    source === null ||
    typeof target !== "object" ||
    typeof source !== "object"
  ) {
    return source;
  }
  if (Array.isArray(target) || Array.isArray(source)) {
    const base = Array.isArray(target) ? [...target] : [];
    const items = Array.isArray(source) ? source : [];
    items.forEach((item, index) => {
      const current = base[index];
      base[index] = current === undefined ? item : merge(current, item);
    });
    return base;
  }
  const result = { ...target };
  for (const [key, value] of Object.entries(source)) {
    const current = result[key];
    result[key] = current === undefined ? value : merge(current, value);
  }
  return result;
}

const FREE: ChartTypeAvailability = {
  priceTickSize: 0.1,
  replay: false,
};

function bar(open: number, close: number): KLineData {
  return {
    timestamp: 0,
    open,
    high: Math.max(open, close) + 1,
    low: Math.min(open, close) - 1,
    close,
  };
}

function objectBar(
  styles: ChartTypeStyles,
  chartType: ChartType
): CandleBarColor {
  const value = chartTypeStyles(chartType, styles, FULL_THEME).candle.bar;
  assert.notEqual(typeof value, "function", `${chartType} colours by rule`);
  if (typeof value === "function") {
    throw new Error("unreachable");
  }
  return value;
}

function callbackBar(styles: ChartTypeStyles): CandleBarColorCallback {
  const value = chartTypeStyles("hollow_candles", styles, FULL_THEME).candle
    .bar;
  if (typeof value !== "function") {
    throw new Error("hollow candles colour each bar");
  }
  return value;
}

const LONG = FULL_THEME.long;
const SHORT = FULL_THEME.short;

test("each legacy chart type sets its candle type and colour rule", () => {
  const expected: Record<ChartType, [string, string]> = {
    bars: ["ohlc", "current_open"],
    candles: ["candle_solid", "current_open"],
    hollow_candles: ["candle_up_stroke", "previous_close"],
    volume_candles: ["candle_solid", "current_open"],
    line: ["area", "current_open"],
    line_with_markers: ["area", "current_open"],
    step_line: ["area", "current_open"],
    area: ["area", "current_open"],
    hlc_area: ["area", "current_open"],
    baseline: ["area", "current_open"],
    columns: ["area", "current_open"],
    high_low: ["candle_solid", "current_open"],
    volume_footprint: ["candle_solid", "current_open"],
    tpo: ["candle_solid", "current_open"],
    session_volume_profile: ["candle_solid", "current_open"],
    heikin_ashi: ["candle_solid", "current_open"],
    renko: ["candle_solid", "current_open"],
    line_break: ["candle_solid", "current_open"],
    kagi: ["area", "current_open"],
    point_and_figure: ["area", "current_open"],
  };
  for (const chartType of CHART_TYPES) {
    const style = chartTypeCandleStyle(chartType, THEME);
    assert.deepEqual([style.type, style.bar.compareRule], expected[chartType]);
  }
});

test("switching chart types never keeps a value of the previous type", () => {
  const start = json(chartTypeCandleStyle("candles", THEME));
  for (const from of CHART_TYPES) {
    for (const to of CHART_TYPES) {
      const target = json(chartTypeCandleStyle(to, THEME));
      const switched = merge(
        merge(start, json(chartTypeCandleStyle(from, THEME))),
        target
      );
      assert.deepEqual(switched, target, `${from} → ${to}`);
    }
  }
});

test("line draws only the theme line; area fills under it and marks the last bar", () => {
  const line = chartTypeCandleStyle("line", THEME);
  assert.equal(line.area.lineColor, THEME.primary);
  assert.equal(line.area.point.show, false);
  assert.deepEqual(line.area.backgroundColor, [
    { offset: 0, color: TRANSPARENT },
    { offset: 1, color: TRANSPARENT },
  ]);
  assert.equal(line.area.value, "close");

  const area = chartTypeCandleStyle("area", THEME);
  assert.equal(area.area.lineColor, THEME.primary);
  assert.deepEqual(area.area.point, {
    show: true,
    color: THEME.primary,
    rippleColor: "rgba(20, 184, 166, 0.3)",
  });
  assert.deepEqual(area.area.backgroundColor, [
    { offset: 0, color: "rgba(20, 184, 166, 0.01)" },
    { offset: 1, color: "rgba(20, 184, 166, 0.2)" },
  ]);
  assert.equal(line.area.lineSize, area.area.lineSize);
});

test("theme colours and computed oklch()/lab() colours become rgba; another syntax falls back to the default primary", () => {
  assert.equal(colorWithAlpha("#14b8a6", 0.2), "rgba(20, 184, 166, 0.2)");
  assert.equal(colorWithAlpha(" #FFF ", 0.5), "rgba(255, 255, 255, 0.5)");
  assert.equal(colorWithAlpha("#11223380", 1), "rgba(17, 34, 51, 1)");
  assert.equal(colorWithAlpha("rgb(1, 2, 3)", 0.1), "rgba(1, 2, 3, 0.1)");
  assert.equal(
    colorWithAlpha("rgba(10, 20, 30, 0.4)", 0.2),
    "rgba(10, 20, 30, 0.2)"
  );
  assert.equal(
    colorWithAlpha("rgb(10 20 30 / 50%)", 0.2),
    "rgba(10, 20, 30, 0.2)"
  );
  // Tailwind v4 gray-950 (#030712) as Chrome computes it, and its lab() fallback.
  assert.equal(
    colorWithAlpha("oklch(0.13 0.028 261.692)", 0.5),
    "rgba(3, 7, 18, 0.5)"
  );
  assert.equal(
    colorWithAlpha("lab(1.90334 0.278696 -5.48866)", 0.5),
    "rgba(3, 7, 18, 0.5)"
  );
  assert.equal(
    colorWithAlpha("color(display-p3 1 0 0)", 0.2),
    colorWithAlpha(DEFAULT_CHART_THEME.primary, 0.2)
  );
  assert.equal(
    chartTypeCandleStyle("area", { primary: "var(--x)" }).area
      .backgroundColor[1]?.color,
    "rgba(20, 184, 166, 0.2)"
  );
});

test("each of the 21 stored chart types loads back; an unknown one becomes candles", () => {
  for (const chartType of CHART_TYPES) {
    assert.equal(
      parseChartSettings(JSON.stringify({ chartType })).chartType,
      chartType
    );
  }
  assert.equal(
    parseChartSettings(JSON.stringify({ chartType: "sparkline" })).chartType,
    "candles"
  );
  assert.equal(
    parseChartSettings(JSON.stringify({ chartType: 3 })).chartType,
    "candles"
  );
});

test("hollow candles: up when the close is above the previous close, otherwise down", () => {
  const colour = callbackBar(DEFAULT_CHART_TYPE_STYLES);
  const at = (prev: KLineData | null, current: KLineData) =>
    colour({ prev, current, next: null });
  // Close above the previous close: up, whether the bar fell or rose.
  assert.deepEqual(at(bar(10, 10), bar(12, 11)), {
    color: LONG,
    borderColor: LONG,
    wickColor: LONG,
  });
  assert.equal(at(bar(10, 10), bar(9, 11)).color, LONG);
  // Equal to or below the previous close: down.
  assert.equal(at(bar(10, 10), bar(9, 10)).color, SHORT);
  assert.equal(at(bar(10, 10), bar(8, 9)).color, SHORT);
  // The first bar compares with its own open.
  assert.equal(at(null, bar(8, 9)).color, LONG);
  assert.equal(at(null, bar(9, 8)).color, SHORT);
  // Hollow when close > open, filled otherwise (klinecharts' up-stroke candle type).
  assert.equal(
    chartTypeStyles("hollow_candles", DEFAULT_CHART_TYPE_STYLES, FULL_THEME)
      .candle.type,
    "candle_up_stroke"
  );
});

test("candles colour by their open, or by the previous close when switched on; equal is up", () => {
  const byOpen = objectBar(DEFAULT_CHART_TYPE_STYLES, "candles");
  assert.equal(byOpen.compareRule, "current_open");
  assert.equal(byOpen.upColor, LONG);
  assert.equal(byOpen.downColor, SHORT);
  assert.equal(byOpen.noChangeColor, LONG);

  const styles: ChartTypeStyles = {
    ...DEFAULT_CHART_TYPE_STYLES,
    candles: {
      ...DEFAULT_CHART_TYPE_STYLES.candles,
      colorByPreviousClose: true,
    },
  };
  assert.equal(objectBar(styles, "candles").compareRule, "previous_close");
});

test("Body, Borders and Wick off: empty body, border in the body colour, no wick", () => {
  const candles = DEFAULT_CHART_TYPE_STYLES.candles;
  const pick = (part: Partial<typeof candles>) =>
    chartTypeStyles(
      "candles",
      { ...DEFAULT_CHART_TYPE_STYLES, candles: { ...candles, ...part } },
      FULL_THEME
    );

  const noBody = pick({ body: { ...candles.body, visible: false } });
  assert.equal(noBody.candle.type, "candle_stroke");
  const noBodyBar = noBody.candle.bar;
  assert.ok(typeof noBodyBar !== "function");
  assert.equal(noBodyBar.upColor, TRANSPARENT);
  assert.equal(noBodyBar.upBorderColor, LONG);

  const custom = paletteColor("#112233");
  const noBorders = pick({
    body: { visible: true, up: custom, down: custom },
    borders: { ...candles.borders, visible: false },
  });
  const noBordersBar = noBorders.candle.bar;
  assert.ok(typeof noBordersBar !== "function");
  assert.equal(
    noBordersBar.upBorderColor,
    resolveChartColor(custom, FULL_THEME)
  );

  const noWick = pick({ wick: { ...candles.wick, visible: false } });
  const noWickBar = noWick.candle.bar;
  assert.ok(typeof noWickBar !== "function");
  assert.equal(noWickBar.upWickColor, TRANSPARENT);
  assert.equal(noWickBar.downWickColor, TRANSPARENT);
});

test("a hidden main series draws nothing natively", () => {
  for (const chartType of CHART_TYPES) {
    const { candle } = chartTypeStyles(
      chartType,
      DEFAULT_CHART_TYPE_STYLES,
      FULL_THEME,
      false
    );
    assert.equal(candle.type, "area", chartType);
    assert.equal(candle.area.value, MAIN_SERIES_AREA_VALUE);
    assert.equal(candle.area.lineColor, TRANSPARENT);
    assert.equal(candle.area.point.show, false);
  }
});

test("the native line and area follow a bar field; averages and line styles go to the main series", () => {
  const line = (patch: Partial<ChartTypeStyles["line"]>): ChartTypeStyles => ({
    ...DEFAULT_CHART_TYPE_STYLES,
    line: { ...DEFAULT_CHART_TYPE_STYLES.line, ...patch },
  });
  assert.deepEqual(chartTypeDrawing("line", line({ priceSource: "high" })), {
    native: "line",
    mainSeries: false,
  });
  const native = chartTypeStyles(
    "line",
    line({ priceSource: "high" }),
    FULL_THEME
  );
  assert.equal(native.candle.area.value, "high");
  assert.equal(native.candle.area.point.show, false);

  for (const priceSource of ["hl2", "hlc3", "ohlc4", "hlcc4"] as const) {
    assert.equal(
      chartTypeDrawing("line", line({ priceSource })).mainSeries,
      true,
      priceSource
    );
    const area: ChartTypeStyles = {
      ...DEFAULT_CHART_TYPE_STYLES,
      area: { ...DEFAULT_CHART_TYPE_STYLES.area, priceSource },
    };
    assert.equal(chartTypeDrawing("area", area).mainSeries, true, priceSource);
    // The native series then draws nothing and leaves the price range to the main series.
    assert.equal(
      chartTypeStyles("area", area, FULL_THEME).candle.area.value,
      MAIN_SERIES_AREA_VALUE
    );
  }
  assert.equal(
    chartTypeDrawing("line", line({ lineStyle: "dashed" })).mainSeries,
    true
  );
});

test("a type that needs the tick size or no replay shows why it is disabled", () => {
  const noTick = { ...FREE, priceTickSize: null };
  const disabled = (availability: ChartTypeAvailability) =>
    CHART_TYPES.filter(
      (chartType) => chartTypeDisabledReason(chartType, availability) !== null
    );
  assert.deepEqual(disabled(FREE), []);
  assert.deepEqual(disabled(noTick), ["volume_footprint", "tpo"]);
  assert.equal(
    chartTypeDisabledReason("tpo", noTick),
    "No tick size for this symbol"
  );
  const replay = { ...FREE, replay: true };
  assert.deepEqual(disabled(replay), [
    "volume_footprint",
    "tpo",
    "renko",
    "line_break",
    "kagi",
    "point_and_figure",
  ]);
  assert.equal(
    chartTypeDisabledReason("kagi", replay),
    "Not available during bar replay"
  );
  assert.deepEqual(
    CHART_TYPES.filter((chartType) => !isReplayableChartType(chartType)),
    disabled(replay)
  );
  assert.deepEqual(
    CHART_TYPES.filter((chartType) => !isTimeBasedChartType(chartType)),
    ["renko", "line_break", "kagi", "point_and_figure"]
  );
});

test("the menu lists every type once in its group, checks the current one and stars the favourites", () => {
  const rows = chartTypeMenuRows("hlc_area", ["kagi", "bars"], FREE);
  assert.deepEqual(
    rows.map((row) => row.chartType),
    CHART_TYPE_GROUPS.flat()
  );
  assert.deepEqual(
    [...new Set(rows.map((row) => row.chartType))].sort(),
    [...CHART_TYPES].sort()
  );
  assert.deepEqual(
    rows.filter((row) => row.checked).map((row) => row.chartType),
    ["hlc_area"]
  );
  assert.deepEqual(
    rows.filter((row) => row.favorite).map((row) => row.chartType),
    ["bars", "kagi"]
  );
  // A separator goes where the group changes: five of them between six groups.
  const changes = rows.filter(
    (row, index) => index > 0 && rows[index - 1]?.group !== row.group
  );
  assert.equal(changes.length, CHART_TYPE_GROUPS.length - 1);
  assert.equal(
    rows.find((row) => row.chartType === "hlc_area")?.label,
    CHART_TYPE_LABELS.hlc_area
  );
});

test("starring keeps the starring order; unstarring removes the type", () => {
  let favorites: ChartType[] = [];
  favorites = toggleFavoriteChartType(favorites, "renko", true);
  favorites = toggleFavoriteChartType(favorites, "bars", true);
  favorites = toggleFavoriteChartType(favorites, "line", true);
  assert.deepEqual(favorites, ["renko", "bars", "line"]);
  favorites = toggleFavoriteChartType(favorites, "bars", false);
  assert.deepEqual(favorites, ["renko", "line"]);
  assert.deepEqual(toggleFavoriteChartType(favorites, "kagi", false), [
    "renko",
    "line",
  ]);
});

test("a chart type change is one undo entry: Undo restores the type, Redo applies it again", () => {
  let stored: ChartType = "candles";
  let writes = 0;
  const store: ChartTypeStore = {
    read: () => stored,
    write: (chartType) => {
      stored = chartType;
      writes += 1;
    },
  };
  let stack: UndoStack = EMPTY_UNDO_STACK;
  const push = (entry: Parameters<typeof pushUndo>[1]) => {
    stack = pushUndo(stack, entry);
  };

  assert.equal(changeChartType(store, "baseline", push), true);
  assert.equal(stored, "baseline");
  assert.equal(stack.past.length, 1);
  assert.equal(stack.past[0]?.label, CHART_TYPE_UNDO_LABEL);

  // Choosing the current type again changes nothing and records nothing.
  assert.equal(changeChartType(store, "baseline", push), false);
  assert.equal(stack.past.length, 1);
  assert.equal(writes, 1);

  const undone = undoStep(stack);
  assert.ok(undone !== null);
  undone.entry.undo();
  stack = undone.stack;
  assert.equal(stored, "candles");

  const redone = redoStep(stack);
  assert.ok(redone !== null);
  redone.entry.redo();
  assert.equal(stored, "baseline");
});
