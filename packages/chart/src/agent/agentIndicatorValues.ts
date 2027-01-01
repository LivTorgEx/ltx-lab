import type { Indicator, KLineData } from "klinecharts";

import { numericParams } from "../indicators/indicatorSettings";
import { rowNumber } from "../utils/indicatorTooltip";
import { barRangeTest } from "./agentChartState";
import { agentTime, commandFailed, commandOk } from "./chartCommandResult";
import type {
  ChartAgentIndicator,
  ChartAgentIndicatorFigure,
  ChartAgentIndicatorRow,
  ChartAgentIndicatorValues,
  ChartBarRange,
  ChartCommandResult,
} from "./chartCommandTypes";

/** What the values are read from on a live indicator of the chart. */
export type AgentIndicatorRows = Pick<
  Indicator,
  "calcParams" | "figures" | "result"
>;

/** A bar the values are read at: its open time; a forecast candle is marked. */
type AgentIndicatorBar = Pick<KLineData, "timestamp" | "forecast">;

/** A real bar with its computed row. */
type RealRow = { timestamp: number; row: object | null };

/** A legend title without its spaces and one trailing ":"; `null` when none is left. */
function figureTitle(title: string | undefined): string | null {
  if (title === undefined) {
    return null;
  }
  const trimmed = title.trim();
  const bare = (
    trimmed.endsWith(":") ? trimmed.slice(0, -1) : trimmed
  ).trimEnd();
  return bare === "" ? null : bare;
}

/** The row fields that hold finite numbers, in the order the rows first have them. */
function numberFields(rows: readonly RealRow[]): string[] {
  const keys = new Set<string>();
  for (const { row } of rows) {
    if (row === null) {
      continue;
    }
    for (const [key, value] of Object.entries(row)) {
      if (typeof value === "number" && Number.isFinite(value)) {
        keys.add(key);
      }
    }
  }
  return [...keys];
}

/** The numbers of `row` for the figure keys `keys`; `null` when it has none. */
function rowValues(
  row: object,
  keys: readonly string[]
): ChartAgentIndicatorRow["values"] | null {
  const entries = keys.flatMap((key): [string, number][] => {
    const value = rowNumber(row, key);
    return value === null ? [] : [[key, value]];
  });
  return entries.length === 0 ? null : Object.fromEntries(entries);
}

/**
 * The values `live` (the chart's indicator of the stored `indicator`) computed on `bars` (the
 * chart's bars, its rows indexed alike), oldest first:
 * - the figures are the template's, untitled ones too; a template without figures (one that
 *   marks points) gets a figure for each row field holding numbers at a real bar, so every
 *   window has the same figures;
 * - a row per real bar of `range` (inclusive; a bound that is not a date matches no bar) that
 *   has a number of the figures read; the Simulation's forecast candles are left out;
 * - `figures` picks keys in the indicator's order (`null` or none: every figure); a key the
 *   indicator does not have is `unknown_field`.
 *
 * `not_readable` while the rows are not one per bar (a calc still running, a result of point
 * lists), or when no figure has a number at any real bar.
 */
export function agentIndicatorValues(
  indicator: ChartAgentIndicator,
  live: AgentIndicatorRows,
  bars: readonly AgentIndicatorBar[],
  range: ChartBarRange | null,
  figures: readonly string[] | null
): ChartCommandResult<ChartAgentIndicatorValues> {
  const { result } = live;
  if (result.length !== bars.length) {
    return commandFailed("not_readable");
  }
  const real = bars.flatMap(({ timestamp, forecast }, index): RealRow[] => {
    if (forecast === true) {
      return [];
    }
    const row = result[index];
    return [
      { timestamp, row: typeof row === "object" && row !== null ? row : null },
    ];
  });
  const all: ChartAgentIndicatorFigure[] =
    live.figures.length > 0
      ? live.figures.map(({ key, title }) => ({
          key,
          title: figureTitle(title),
        }))
      : numberFields(real).map((key) => ({ key, title: null }));
  const allKeys = all.map(({ key }) => key);
  const readable = real.some(
    ({ row }) => row !== null && rowValues(row, allKeys) !== null
  );
  if (!readable) {
    return commandFailed("not_readable");
  }
  const asked = figures === null || figures.length === 0 ? null : figures;
  if (asked !== null && asked.some((key) => !allKeys.includes(key))) {
    return commandFailed("unknown_field");
  }
  const picked =
    asked === null ? all : all.filter(({ key }) => asked.includes(key));
  const keys = picked.map(({ key }) => key);

  const inRange = barRangeTest(range);
  const rows = real.flatMap(({ timestamp, row }): ChartAgentIndicatorRow[] => {
    if (row === null || !inRange(timestamp)) {
      return [];
    }
    const values = rowValues(row, keys);
    return values === null ? [] : [{ time: agentTime(timestamp), values }];
  });

  return commandOk({
    indicator,
    calcParams: numericParams(live.calcParams),
    figures: picked,
    rows,
  });
}
