import { useMemo } from "react";
import type { Chart, Nullable, Period } from "klinecharts";
import {
  Dialog,
  StickyTableHeaders,
  Table,
  TableBody,
  TableCell,
  TableEmptyRow,
  TableHead,
  TableHeaderCell,
  TableRow,
} from "@livtorgex/ui-kit";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { MAIN_SERIES_INDICATOR_NAME } from "../indicators/mainSeries";
import {
  formatChartDate,
  formatChartTime,
  type ChartLabelFormat,
} from "../navigation/dateFormats";
import { effectiveTimeZone, zonedDateTime } from "../navigation/timeZones";
import type { ChartSettingsTimeScale } from "../types/client/chart";
import {
  figureWalkContext,
  indicatorFigureValues,
} from "../utils/indicatorTooltip";
import {
  indicatorTableColumns,
  type TableViewColumn,
} from "./tableViewColumns";

/** One bar of the table: its time and its values, in column order. */
type TableViewRow = {
  key: string;
  time: string;
  cells: readonly { key: string; text: string }[];
};

type TableViewData = {
  columns: readonly TableViewColumn[];
  rows: readonly TableViewRow[];
};

const NO_DATA: TableViewData = { columns: [], rows: [] };

/** Bar fields of the table, after the time (columns: time, OHLC, volume, indicator values). */
const BAR_COLUMNS: readonly TableViewColumn[] = [
  { key: "open", label: "Open" },
  { key: "high", label: "High" },
  { key: "low", label: "Low" },
  { key: "close", label: "Close" },
  { key: "volume", label: "Volume" },
];

type TimeFormat = Pick<ChartSettingsTimeScale, "timezone"> & ChartLabelFormat;

/** Intraday bars show their time after the date; second bars with seconds. */
function barTimeText(
  time: number,
  period: Nullable<Period>,
  format: TimeFormat
): string {
  const date = zonedDateTime(time, effectiveTimeZone(format.timezone));
  const day = formatChartDate(date, format);
  switch (period?.type) {
    case "second":
    case "minute":
    case "hour":
      return `${day} ${formatChartTime(date, format.hours, period.type === "second")}`;
    default:
      return day;
  }
}

/**
 * The bars in view, newest first, with their O H L C and volume as the legend writes them and
 * the values of every shown indicator's titled figures (the main series of the painted chart
 * types is the bar fields themselves).
 */
function tableViewData(chart: Chart, format: TimeFormat): TableViewData {
  const bars = chart.getDataList();
  const { from, to } = chart.getVisibleRange();
  const first = Math.max(0, Math.floor(from));
  const last = Math.min(bars.length, Math.ceil(to));
  const walk = figureWalkContext(chart);
  const symbol = chart.getSymbol();
  const priceText = (value: number) =>
    walk.formatValue(value, {
      precision: symbol?.pricePrecision ?? 2,
      shouldFormatBigNumber: false,
    });
  const volumeText = (value: number | undefined) =>
    typeof value === "number" && Number.isFinite(value)
      ? walk.formatValue(value, {
          precision: symbol?.volumePrecision ?? 0,
          shouldFormatBigNumber: true,
        })
      : "";
  const indicators = chart
    .getIndicators()
    .filter(
      (indicator) =>
        indicator.visible && indicator.name !== MAIN_SERIES_INDICATOR_NAME
    );
  const indicatorColumns = indicators.flatMap(indicatorTableColumns);
  const period = chart.getPeriod();
  const rows: TableViewRow[] = [];
  for (let index = last - 1; index >= first; index--) {
    const bar = bars[index];
    if (bar === undefined) {
      continue;
    }
    const values = indicators.flatMap((indicator) =>
      indicatorFigureValues(indicator, index, walk).map(({ key, text }) => ({
        key: `${indicator.id}:${key}`,
        text,
      }))
    );
    rows.push({
      key: String(bar.timestamp),
      time: barTimeText(bar.timestamp, period, format),
      cells: [
        { key: "open", text: priceText(bar.open) },
        { key: "high", text: priceText(bar.high) },
        { key: "low", text: priceText(bar.low) },
        { key: "close", text: priceText(bar.close) },
        { key: "volume", text: volumeText(bar.volume) },
        ...values,
      ],
    });
  }
  return { columns: [...BAR_COLUMNS, ...indicatorColumns], rows };
}

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

/**
 * Table view (chart menu): the bars in view as a table, newest first, with their time, O H L
 * C, volume and the values of the shown indicators. The table is read when the dialog opens.
 */
export function TableViewDialog({ open, onOpenChange }: Props) {
  const chart = useChart();
  const { timeScale } = useChartSettings();
  const { timezone, dateFormat, hours, dayOfWeek } = timeScale;
  const data = useMemo(
    () =>
      open && chart !== null
        ? tableViewData(chart, { timezone, dateFormat, hours, dayOfWeek })
        : NO_DATA,
    [open, chart, timezone, dateFormat, hours, dayOfWeek]
  );

  return (
    <Dialog
      open={open}
      onOpenChange={onOpenChange}
      title="Table view"
      size="lg"
      fullScreen="auto"
    >
      <StickyTableHeaders>
        <Table density="compact">
          <TableHead>
            <tr>
              <TableHeaderCell>Time</TableHeaderCell>
              {data.columns.map(({ key, label }) => (
                <TableHeaderCell key={key} align="right">
                  {label}
                </TableHeaderCell>
              ))}
            </tr>
          </TableHead>
          <TableBody>
            {data.rows.length === 0 ? (
              <TableEmptyRow
                colSpan={data.columns.length + 1}
                message="No bars in view"
              />
            ) : (
              data.rows.map((row) => (
                <TableRow key={row.key}>
                  <TableCell nowrap>{row.time}</TableCell>
                  {row.cells.map(({ key, text }) => (
                    <TableCell key={key} align="right" numeric>
                      {text}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </StickyTableHeaders>
    </Dialog>
  );
}
