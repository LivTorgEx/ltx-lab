import assert from "node:assert/strict";
import { test } from "node:test";

import { BACKTEST_PNL_INDICATOR } from "../indicators/pnlSeries";
import {
  AUTO_ANCHORED_VOLUME_PROFILE,
  PERIODIC_VOLUME_PROFILE,
  SESSION_VOLUME_PROFILE,
  SESSION_VOLUME_PROFILE_HD,
  TIME_PRICE_OPPORTUNITY,
  VISIBLE_RANGE_VOLUME_PROFILE,
  VOLUME_DELTA,
} from "../indicators/volumeProfiles";
import {
  indicatorDialogRowLabel,
  indicatorDialogRows,
  searchIndicatorDialogRows,
  type IndicatorDialogRow,
} from "./indicatorDialogRows";
import type { IndicatorCatalogEntry } from "./IndicatorsDialog";

function entry(name: string, label: string = name): IndicatorCatalogEntry {
  return { name, label, pane: null };
}

/** An alphabetical catalog, as `indicatorCatalog` gives it, without Periodic volume profile. */
const CATALOG: readonly IndicatorCatalogEntry[] = [
  entry("24-hour volume"),
  entry("Aroon"),
  entry(AUTO_ANCHORED_VOLUME_PROFILE),
  {
    name: "MACD",
    label: "Moving Average Convergence Divergence (MACD)",
    pane: "new",
  },
  entry(SESSION_VOLUME_PROFILE),
  entry(SESSION_VOLUME_PROFILE_HD),
  entry(TIME_PRICE_OPPORTUNITY),
  entry(VISIBLE_RANGE_VOLUME_PROFILE),
  entry(VOLUME_DELTA),
];

const RUN_PNL = { shown: false, onAdd: () => {} };

function labels(rows: readonly IndicatorDialogRow[]): string[] {
  return rows.map(indicatorDialogRowLabel);
}

test("the dialog lists every indicator, the volume profiles too, with Backtest PnL, alphabetical", () => {
  const rows = indicatorDialogRows(CATALOG, RUN_PNL);
  assert.deepEqual(labels(rows), [
    "24-hour volume",
    "Aroon",
    AUTO_ANCHORED_VOLUME_PROFILE,
    BACKTEST_PNL_INDICATOR,
    "Moving Average Convergence Divergence (MACD)",
    SESSION_VOLUME_PROFILE,
    SESSION_VOLUME_PROFILE_HD,
    TIME_PRICE_OPPORTUNITY,
    VISIBLE_RANGE_VOLUME_PROFILE,
    VOLUME_DELTA,
  ]);
  // Periodic volume profile is not in the catalog (not registered): no row.
  assert.equal(labels(rows).includes(PERIODIC_VOLUME_PROFILE), false);
});

test("the dialog has no Backtest PnL row without a run", () => {
  const rows = indicatorDialogRows(CATALOG);
  assert.equal(
    rows.some(({ kind }) => kind === "run_pnl"),
    false
  );
  assert.equal(rows.length, CATALOG.length);
});

/** Dialog rows: names with "rsi" and names that hold r, s, i apart. */
const SEARCH_ROWS: readonly IndicatorDialogRow[] = indicatorDialogRows(
  [
    entry("Accumulation/distribution"),
    entry("Chande momentum oscillator"),
    entry("Connors RSI"),
    entry("Directional Pivot Signal"),
    entry("Linear regression channel"),
    entry("MRC", "Mean Reversion Channel (MRC)"),
    entry("LTE_RSI", "RSI"),
    entry("RSI divergence indicator"),
    entry("LTE_SMA", "Simple Moving Average (SMA)"),
    entry("Stochastic RSI"),
    entry("Williams alligator"),
  ],
  RUN_PNL
);

test("the search lists only the names that hold the typed text, best matches first", () => {
  // Name start, then word start, then inside a word ("Reversion" holds "rsi" as typed).
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "rsi")), [
    "RSI",
    "RSI divergence indicator",
    "Connors RSI",
    "Stochastic RSI",
    "Mean Reversion Channel (MRC)",
  ]);
  assert.deepEqual(
    labels(searchIndicatorDialogRows(SEARCH_ROWS, " RSI ")),
    labels(searchIndicatorDialogRows(SEARCH_ROWS, "rsi"))
  );
});

test("the search finds a row by its shown, full and short names, not by an internal template name", () => {
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "div rsi")), [
    "RSI divergence indicator",
  ]);
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "lte")), []);
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "backtest")), [
    BACKTEST_PNL_INDICATOR,
  ]);
  // The full name of the "RSI" row, and the short name of "Connors RSI".
  for (const query of [
    "Relative Strength Index",
    "relative strength",
    "rel str",
    "index strength relative",
  ]) {
    assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, query)), [
      "RSI",
    ]);
  }
  // "crsi" is one edit from "rsi": the rows named RSI come after Connors RSI.
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "crsi")), [
    "Connors RSI",
    "RSI",
    "RSI divergence indicator",
    "Stochastic RSI",
  ]);
  assert.deepEqual(
    labels(searchIndicatorDialogRows(SEARCH_ROWS, "accum/dist")),
    ["Accumulation/distribution"]
  );
});

test("the search forgives small typos in longer words, not in short names", () => {
  assert.deepEqual(
    labels(searchIndicatorDialogRows(SEARCH_ROWS, "Relativ Strenght Indx")),
    ["RSI"]
  );
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "alligatr")), [
    "Williams alligator",
  ]);
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "rsx")), []);
  assert.deepEqual(labels(searchIndicatorDialogRows(SEARCH_ROWS, "sma")), [
    "Simple Moving Average (SMA)",
  ]);
});

test("the search lists names as typed first, then words in any order, then typos", () => {
  const rows = indicatorDialogRows([
    entry("ATR"),
    entry("Average daily range"),
    entry("Chande Kroll stop"),
    entry("NATR", "nATR"),
    entry("Stochastic"),
    entry("Volatility stop"),
  ]);
  // "ATR"'s full name starts with the typed text, nATR's has it at a later word.
  assert.deepEqual(
    labels(searchIndicatorDialogRows(rows, "average true range")),
    ["ATR", "nATR"]
  );
  assert.deepEqual(labels(searchIndicatorDialogRows(rows, "range average")), [
    "ATR",
    "Average daily range",
    "nATR",
  ]);
  // "Stochastic" holds "stop" only with one typo ("stoc"), so it comes last.
  assert.deepEqual(labels(searchIndicatorDialogRows(rows, "stop")), [
    "Chande Kroll stop",
    "Volatility stop",
    "Stochastic",
  ]);
});

test("the search lists every row in order while nothing is typed", () => {
  assert.deepEqual(
    labels(searchIndicatorDialogRows(SEARCH_ROWS, "  ")),
    labels(SEARCH_ROWS)
  );
});

test("the search finds the volume profiles like every other indicator, and no drawing tool", () => {
  const rows = indicatorDialogRows(CATALOG, RUN_PNL);
  assert.deepEqual(labels(searchIndicatorDialogRows(rows, "session")), [
    SESSION_VOLUME_PROFILE,
    SESSION_VOLUME_PROFILE_HD,
  ]);
  // By its short name, as any indicator.
  assert.deepEqual(labels(searchIndicatorDialogRows(rows, "tpo")), [
    TIME_PRICE_OPPORTUNITY,
  ]);
  // Fixed range volume profile is a drawing tool: it is not in the dialog.
  assert.deepEqual(labels(searchIndicatorDialogRows(rows, "fixed range")), []);
});
