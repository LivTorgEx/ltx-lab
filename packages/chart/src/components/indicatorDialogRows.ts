// The rows of the Indicators dialog ("Indicators, metrics, and strategies"): every indicator
// template, the volume profiles too, in one list. The dialog has no script type tabs, and the
// drawing tools (Fixed range volume profile among them) are only in the drawing toolbar.
import {
  BACKTEST_PNL_INDICATOR,
  type BacktestPnlEntry,
} from "../indicators/pnlSeries";
import { indicatorSearchNames } from "../indicators/indicatorSearchNames";
import { fuzzyMatchRank, searchTerms } from "../utils/textSearch";
import type { IndicatorCatalogEntry } from "./IndicatorsDialog";

/** A row of the dialog's list. */
export type IndicatorDialogRow =
  | { kind: "indicator"; entry: IndicatorCatalogEntry }
  | { kind: "run_pnl"; entry: BacktestPnlEntry };

export function indicatorDialogRowLabel(row: IndicatorDialogRow): string {
  switch (row.kind) {
    case "indicator":
      return row.entry.label;
    case "run_pnl":
      return BACKTEST_PNL_INDICATOR;
  }
}

/**
 * The names the search finds `row` by: its shown name first, then an indicator's full name and
 * short name (`indicatorSearchNames`).
 */
export function indicatorDialogRowSearchNames(
  row: IndicatorDialogRow
): readonly string[] {
  switch (row.kind) {
    case "indicator":
      return [row.entry.label, ...indicatorSearchNames(row.entry.name)];
    case "run_pnl":
      return [indicatorDialogRowLabel(row)];
  }
}

/**
 * The rows of the dialog's list from `catalog` (`indicatorCatalog`): every template, with
 * "Backtest PnL" on a chart that shows a run (`runPnl`), alphabetical.
 */
export function indicatorDialogRows(
  catalog: readonly IndicatorCatalogEntry[],
  runPnl?: BacktestPnlEntry
): IndicatorDialogRow[] {
  const indicators = catalog.map((entry): IndicatorDialogRow => ({
    kind: "indicator",
    entry,
  }));
  const all: IndicatorDialogRow[] =
    runPnl === undefined
      ? indicators
      : [...indicators, { kind: "run_pnl", entry: runPnl }];
  return all.sort((left, right) =>
    indicatorDialogRowLabel(left).localeCompare(
      indicatorDialogRowLabel(right),
      undefined,
      { sensitivity: "base" }
    )
  );
}

/**
 * The rows of `rows` the dialog's search `query` finds: every row while nothing is typed;
 * otherwise the rows that one of their names (`indicatorDialogRowSearchNames`) matches by the
 * fuzzy rule of `fuzzyMatchRank` (partial words, any word order, small typos, any case). The
 * best matches come first, so the first (selected) row is the best one; rows that match equally
 * well keep the order of `rows`.
 */
export function searchIndicatorDialogRows(
  rows: readonly IndicatorDialogRow[],
  query: string
): readonly IndicatorDialogRow[] {
  if (searchTerms(query).length === 0) {
    return rows;
  }
  return rows
    .flatMap((row) => {
      const rank = fuzzyMatchRank(indicatorDialogRowSearchNames(row), query);
      return rank === null ? [] : [{ row, rank }];
    })
    .sort((left, right) => left.rank - right.rank)
    .map(({ row }) => row);
}
