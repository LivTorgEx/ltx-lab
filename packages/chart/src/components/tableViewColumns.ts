import type { Indicator } from "klinecharts";

import { indicatorLegendTitle } from "../utils/indicatorTooltip";

/** A value column of the table: a bar field or a titled figure of an indicator. */
export type TableViewColumn = { key: string; label: string };

/** A figure title as a column name: "MA5: " is "MA5". */
function figureLabel(title: string): string {
  return title.replace(/[\s:]+$/, "");
}

/**
 * The column name of one of several titled figures: a figure title that starts with the
 * indicator's name already names it ("MA5" of MA, "MACD" of MACD, "VOLUME" of VOL); any other
 * follows the legend name ("BOLL UP", "MACD DIF").
 */
function figureColumnLabel(
  figure: string,
  legendTitle: string,
  shortName: string
): string {
  return figure.startsWith(legendTitle) || figure.startsWith(shortName)
    ? figure
    : `${legendTitle} ${figure}`;
}

/**
 * The columns of the titled figures of `indicator`, in figure order, keyed
 * `<indicator id>:<figure key>` as the row cells are. Each column names the indicator once: the
 * only titled figure is the column under the name the legend gives the indicator ("Vol",
 * "RSI"); with several, each is named by `figureColumnLabel`.
 */
export function indicatorTableColumns(
  indicator: Pick<Indicator, "id" | "name" | "shortName" | "figures">
): TableViewColumn[] {
  const legendTitle = indicatorLegendTitle(indicator);
  const titled = indicator.figures.flatMap(({ key, title }) =>
    typeof title === "string" ? [{ key, figure: figureLabel(title) }] : []
  );
  return titled.map(({ key, figure }) => ({
    key: `${indicator.id}:${key}`,
    label:
      titled.length === 1
        ? legendTitle
        : figureColumnLabel(figure, legendTitle, indicator.shortName),
  }));
}
