import assert from "node:assert/strict";
import { test } from "node:test";

import { paletteColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME } from "../display/chartTheme";
import {
  CHART_TYPE_LABELS,
  chartTypeDrawing,
  chartTypeStyles,
} from "../display/chartType";
import { DEFAULT_CHART_TYPE_STYLES } from "../display/chartTypeSettings";
import {
  CHART_TYPES,
  type ChartType,
  type ChartTypeStyles,
} from "../types/client/chart";
import { symbolTabSection, type SymbolTabField } from "./symbolTabFields";

const STYLES = DEFAULT_CHART_TYPE_STYLES;
const RED = paletteColor("#ff0000", 0.5);
const BLUE = paletteColor("#0000ff");

function field(chartType: ChartType, id: string): SymbolTabField {
  const found = symbolTabSection(chartType).fields.find(
    (entry) => entry.id === id
  );
  if (found === undefined) {
    throw new Error(`${chartType} has no field ${id}`);
  }
  return found;
}

/** Writes a value other than the current one and checks it reads back. */
function changeField(
  entry: SymbolTabField,
  styles: ChartTypeStyles
): ChartTypeStyles {
  switch (entry.kind) {
    case "toggle": {
      const value = !entry.get(styles);
      const next = entry.set(styles, value);
      assert.equal(entry.get(next), value, entry.id);
      return next;
    }
    case "color": {
      const next = entry.set(styles, RED);
      assert.deepEqual(entry.get(next), RED, entry.id);
      return next;
    }
    case "candle_part": {
      const value = {
        visible: !entry.get(styles).visible,
        up: RED,
        down: BLUE,
      };
      const next = entry.set(styles, value);
      assert.deepEqual(entry.get(next), value, entry.id);
      return next;
    }
    case "colored_part": {
      const value = { visible: !entry.get(styles).visible, color: RED };
      const next = entry.set(styles, value);
      assert.deepEqual(entry.get(next), value, entry.id);
      return next;
    }
    case "line": {
      const value = {
        color: RED,
        width: entry.get(styles).width === 1 ? 3 : 1,
      } as const;
      const next = entry.set(styles, value);
      assert.deepEqual(entry.get(next), value, entry.id);
      return next;
    }
    case "stroke": {
      const value = {
        line: { color: RED, width: 4 },
        style: entry.get(styles).style === "dotted" ? "dashed" : "dotted",
      } as const;
      const next = entry.set(styles, value);
      assert.deepEqual(entry.get(next), value, entry.id);
      return next;
    }
    case "fill_gradient": {
      const value = { top: RED, bottom: BLUE };
      const next = entry.set(styles, value);
      assert.deepEqual(entry.get(next), value, entry.id);
      return next;
    }
    case "choice": {
      const current = entry.get(styles);
      const other = entry.options.find((option) => option.value !== current);
      assert.ok(other !== undefined, `${entry.id} offers a second value`);
      const next = entry.set(styles, other.value);
      assert.equal(entry.get(next), other.value, entry.id);
      return next;
    }
    case "number": {
      const current = entry.get(styles);
      const value =
        current + entry.step <= entry.max ? current + entry.step : entry.min;
      const next = entry.set(styles, value);
      assert.equal(entry.get(next), value, entry.id);
      return next;
    }
    case "sized_choice": {
      const current = entry.get(styles);
      const other = entry.options.find(
        (option) => option.value !== current.value
      );
      assert.ok(other !== undefined, `${entry.id} offers a second option`);
      const amount =
        other.amount === null
          ? null
          : Math.min(other.amount.max, Math.max(other.amount.min, 2));
      const next = entry.set(styles, { value: other.value, amount });
      assert.deepEqual(
        entry.get(next),
        { value: other.value, amount },
        entry.id
      );
      return next;
    }
    case "toggle_number": {
      const current = entry.get(styles);
      const value = {
        visible: !current.visible,
        value:
          current.value + entry.step <= entry.max
            ? current.value + entry.step
            : entry.min,
      };
      const next = entry.set(styles, value);
      assert.deepEqual(entry.get(next), value, entry.id);
      return next;
    }
  }
}

function changedTypes(
  before: ChartTypeStyles,
  after: ChartTypeStyles
): ChartType[] {
  return CHART_TYPES.filter(
    (chartType) => before[chartType] !== after[chartType]
  );
}

test("every chart type has a section named after it, with fields of unique ids", () => {
  for (const chartType of CHART_TYPES) {
    const section = symbolTabSection(chartType);
    assert.equal(section.chartType, chartType);
    assert.equal(section.title, CHART_TYPE_LABELS[chartType]);
    assert.ok(section.fields.length > 0, chartType);
    const ids = section.fields.map((entry) => entry.id);
    assert.equal(new Set(ids).size, ids.length, `${chartType} ids are unique`);
  }
});

test("every field writes its value, reads it back and changes only its own type's settings", () => {
  const snapshot = JSON.stringify(STYLES);
  for (const chartType of CHART_TYPES) {
    for (const entry of symbolTabSection(chartType).fields) {
      const next = changeField(entry, STYLES);
      // Session volume profile candles are the Candles settings.
      const owner = entry.id.startsWith("candles.") ? "candles" : chartType;
      assert.deepEqual(
        changedTypes(STYLES, next),
        [owner],
        `${chartType}.${entry.id}`
      );
    }
  }
  assert.equal(JSON.stringify(STYLES), snapshot, "the input is never changed");
});

test("candles colour by the previous close only where TradingView offers it", () => {
  const has = (chartType: ChartType) =>
    symbolTabSection(chartType).fields.some(
      (entry) => entry.id === "colorByPreviousClose"
    );
  assert.equal(has("candles"), true);
  assert.equal(has("volume_candles"), true);
  assert.equal(has("heikin_ashi"), true);
  assert.equal(has("hollow_candles"), false);
});

test("Body off in the Symbol tab draws the candles with an empty body", () => {
  const body = field("candles", "body");
  assert.ok(body.kind === "candle_part");
  const next = body.set(STYLES, { ...body.get(STYLES), visible: false });
  const { candle } = chartTypeStyles("candles", next, DEFAULT_CHART_THEME);
  assert.equal(candle.type, "candle_stroke");
  assert.ok(typeof candle.bar !== "function");
  assert.equal(candle.bar.upColor, "rgba(0, 0, 0, 0)");
});

test("a choice outside its options leaves the settings unchanged", () => {
  const source = field("line", "priceSource");
  assert.ok(source.kind === "choice");
  assert.equal(source.set(STYLES, "median"), STYLES);
  const averaged = source.set(STYLES, "hlc3");
  assert.equal(averaged.line.priceSource, "hlc3");
  // The average is drawn by the main series.
  assert.equal(chartTypeDrawing("line", averaged).mainSeries, true);

  const boxSize = field("renko", "boxSize");
  assert.ok(boxSize.kind === "sized_choice");
  assert.equal(boxSize.set(STYLES, { value: "fixed", amount: 5 }), STYLES);
});

test("numbers are kept within their limits", () => {
  const base = field("baseline", "baseLevelPercent");
  assert.ok(base.kind === "number");
  assert.equal(base.set(STYLES, 150).baseline.baseLevelPercent, 100);
  assert.equal(base.set(STYLES, -5).baseline.baseLevelPercent, 0);
  const lines = field("line_break", "lines");
  assert.ok(lines.kind === "number");
  assert.equal(lines.set(STYLES, 2.6).line_break.lines, 3);
  const poc = field("session_volume_profile", "poc");
  assert.ok(poc.kind === "toggle_number");
  assert.equal(
    poc.set(STYLES, { visible: true, value: 9 }).session_volume_profile.poc
      .width,
    4
  );
});

test("the TPO block size is typed in minutes and stored in seconds", () => {
  const block = field("tpo", "blockSize");
  assert.ok(block.kind === "number");
  assert.equal(block.get(STYLES), 30);
  assert.equal(block.set(STYLES, 60).tpo.blockSize, 3_600);
});

test("switching the box size method keeps a typed number or uses the method's default", () => {
  const boxSize = field("renko", "boxSize");
  assert.ok(boxSize.kind === "sized_choice");
  assert.deepEqual(
    boxSize.set(STYLES, { value: "percentage", amount: null }).renko.boxSize,
    { kind: "percentage", percent: 1 }
  );
  // Traditional starts without a size: the dialog prefills the ATR size.
  assert.deepEqual(
    boxSize.set(STYLES, { value: "traditional", amount: null }).renko.boxSize,
    { kind: "traditional", size: null }
  );
  assert.deepEqual(
    boxSize.set(STYLES, { value: "traditional", amount: 2.5 }).renko.boxSize,
    { kind: "traditional", size: 2.5 }
  );
  const rows = field("volume_footprint", "rowSize");
  assert.ok(rows.kind === "sized_choice");
  assert.deepEqual(
    rows.set(STYLES, { value: "ticks", amount: null }).volume_footprint.rowSize,
    { kind: "ticks", ticksPerRow: 100 }
  );
  const layout = field("session_volume_profile", "rowsLayout");
  assert.ok(layout.kind === "sized_choice");
  assert.deepEqual(
    layout.set(STYLES, { value: "ticks", amount: 40 }).session_volume_profile
      .rowsLayout,
    { kind: "ticks", ticksPerRow: 40 }
  );
});

test("the Line row writes colour, width and style of the line types", () => {
  const line = field("step_line", "line");
  assert.ok(line.kind === "stroke");
  const next = line.set(STYLES, {
    line: { color: BLUE, width: 3 },
    style: "dotted",
  });
  assert.deepEqual(next.step_line.line, { color: BLUE, width: 3 });
  assert.equal(next.step_line.lineStyle, "dotted");
  assert.equal(next.line, STYLES.line);
});
