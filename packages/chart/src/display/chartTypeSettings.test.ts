import assert from "node:assert/strict";
import { test } from "node:test";

import type { JsonValue } from "../types/client/json";
import {
  DEFAULT_CHART_TYPE_STYLES,
  decodeBoxSize,
  decodeChartTypeStyles,
} from "./chartTypeSettings";

test("missing chart-type settings give the defaults of every type", () => {
  assert.deepEqual(decodeChartTypeStyles(undefined), DEFAULT_CHART_TYPE_STYLES);
  assert.deepEqual(decodeChartTypeStyles({}), DEFAULT_CHART_TYPE_STYLES);
});

test("a stored type keeps its valid fields and defaults the rest", () => {
  const styles = decodeChartTypeStyles({
    candles: {
      colorByPreviousClose: true,
      body: {
        visible: false,
        up: { kind: "palette", hex: "#00ff00", opacity: 1 },
      },
      wick: "hidden",
    },
    line: { priceSource: "hlc3", line: { width: 9 }, lineStyle: "dotted" },
  });

  assert.equal(styles.candles.colorByPreviousClose, true);
  assert.deepEqual(styles.candles.body, {
    visible: false,
    up: { kind: "palette", hex: "#00ff00", opacity: 1 },
    down: DEFAULT_CHART_TYPE_STYLES.candles.body.down,
  });
  assert.deepEqual(styles.candles.wick, DEFAULT_CHART_TYPE_STYLES.candles.wick);
  assert.equal(styles.line.priceSource, "hlc3");
  assert.equal(
    styles.line.line.width,
    DEFAULT_CHART_TYPE_STYLES.line.line.width
  );
  assert.equal(styles.line.lineStyle, "dotted");
  assert.deepEqual(
    styles.hollow_candles,
    DEFAULT_CHART_TYPE_STYLES.hollow_candles
  );
});

test("each type keeps its own settings", () => {
  const styles = decodeChartTypeStyles({
    line: { priceSource: "open" },
    step_line: { priceSource: "low" },
  });

  assert.equal(styles.line.priceSource, "open");
  assert.equal(styles.step_line.priceSource, "low");
  assert.equal(styles.line_with_markers.priceSource, "close");
});

test("box sizes decode per kind and keep the fallback when invalid", () => {
  const fallback = DEFAULT_CHART_TYPE_STYLES.renko.boxSize;

  assert.deepEqual(decodeBoxSize({ kind: "atr", length: 20 }, fallback), {
    kind: "atr",
    length: 20,
  });
  assert.deepEqual(
    decodeBoxSize({ kind: "traditional", size: null }, fallback),
    {
      kind: "traditional",
      size: null,
    }
  );
  assert.deepEqual(
    decodeBoxSize({ kind: "traditional", size: 2.5 }, fallback),
    {
      kind: "traditional",
      size: 2.5,
    }
  );
  assert.deepEqual(
    decodeBoxSize({ kind: "percentage", percent: 1 }, fallback),
    {
      kind: "percentage",
      percent: 1,
    }
  );
  const invalid: JsonValue[] = [
    { kind: "atr", length: 0 },
    { kind: "traditional", size: -1 },
    { kind: "percentage", percent: 120 },
    { kind: "fixed", size: 1 },
  ];
  for (const stored of invalid) {
    assert.deepEqual(decodeBoxSize(stored, fallback), fallback);
  }
});

test("volume-based types keep their row size and levels", () => {
  const styles = decodeChartTypeStyles({
    volume_footprint: {
      rowSize: { kind: "ticks", ticksPerRow: 25 },
      type: "delta",
      imbalance: { visible: true, percent: 250 },
    },
    session_volume_profile: { rowsLayout: { kind: "ticks", ticksPerRow: 0 } },
    tpo: {
      rowSize: { kind: "auto" },
      period: "week",
      levels: { midpoint: true },
    },
  });

  assert.deepEqual(styles.volume_footprint.rowSize, {
    kind: "ticks",
    ticksPerRow: 25,
  });
  assert.equal(styles.volume_footprint.type, "delta");
  assert.deepEqual(styles.volume_footprint.imbalance, {
    visible: true,
    percent: 250,
  });
  assert.deepEqual(
    styles.session_volume_profile.rowsLayout,
    DEFAULT_CHART_TYPE_STYLES.session_volume_profile.rowsLayout
  );
  assert.equal(styles.tpo.period, "week");
  assert.equal(styles.tpo.levels.midpoint, true);
  assert.equal(styles.tpo.levels.poc, true);
});

test("a TPO stored without its price line gets the default line; a stored line is kept", () => {
  const before = decodeChartTypeStyles({ tpo: { period: "week" } });
  assert.equal(
    before.tpo.priceSource,
    DEFAULT_CHART_TYPE_STYLES.tpo.priceSource
  );
  assert.deepEqual(before.tpo.line, DEFAULT_CHART_TYPE_STYLES.tpo.line);

  const stored = decodeChartTypeStyles({
    tpo: { priceSource: "hl2", line: { width: 3 } },
  });
  assert.equal(stored.tpo.priceSource, "hl2");
  assert.deepEqual(stored.tpo.line, {
    color: DEFAULT_CHART_TYPE_STYLES.tpo.line.color,
    width: 3,
  });
});

test("decoded settings written back decode equal", () => {
  const styles = decodeChartTypeStyles({
    kagi: { reversal: { kind: "percentage", percent: 3 } },
    baseline: { baseLevelPercent: 25 },
  });

  const stored: JsonValue = JSON.parse(JSON.stringify(styles));

  assert.deepEqual(decodeChartTypeStyles(stored), styles);
});
