import { useContext, useMemo, useState } from "react";

import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { LegendBackgroundContext } from "../context/legendBackground";
import { useSymbolKey } from "../context/symbolKey";
import { restIndex } from "../forecast/forecastData";
import { useSymbolsAll } from "../hooks/api/symbolHooks";
import { compareIndicatorId, compareResultAt } from "../indicators/compare";
import { CANDLE_PANE_ID } from "../indicators/indicatorOperations";
import { legendBarIndex } from "../legend/legendValues";
import { useCrosshairBar } from "../legend/useCrosshairBar";
import { CHART_LEGEND_ATTRIBUTE } from "../screenshot/captureChart";
import type { SymbolType } from "../types/client/symbol";
import { figureWalkContext } from "../utils/indicatorTooltip";
import { CompareLegendItem } from "./CompareLegendItem";
import { CompareSettingsDialog } from "./CompareSettingsDialog";
import { compareValueText } from "./compareModes";
import { useCompareLineStatuses } from "./compareStatus";
import {
  compareNoteText,
  comparePickerLabeler,
  compareTarget,
  type CompareNote,
} from "./compareSymbols";
import { useCompareChange } from "./useCompareChange";

type Props = {
  /** Settings name of the chart (`chartSettingName`); the compare list is stored there. */
  name: string;
  /**
   * The pane whose legend shows these rows. A compare's row sits in the pane its line is drawn
   * in (a New pane compare's own pane); a compare without a line (hidden, or one the chart
   * cannot draw) keeps its row in the price pane, so it can be shown again there.
   */
  paneId: string;
};

const NO_SYMBOLS: readonly SymbolType[] = [];

/**
 * The legend rows of a chart's compared symbols on one pane, in the stored order, with their
 * compare settings dialog. Pass it to the legend as every pane's extra rows (`ChartLegend`
 * `paneRows`); the lines themselves are `KLineChartCompare`'s. Every change is one undo entry.
 * With Status line Background the rows get the legend's gap between rows (`PaneLegend`), so
 * each row's box stands apart from the next one; without it they have no gap.
 */
export function CompareLegendRows({ name, paneId }: Props) {
  const chart = useChart();
  const { compare, timeframe, chartType } = useChartSettings();
  const chartSymbolKey = useSymbolKey();
  const symbolsQuery = useSymbolsAll();
  const symbols = symbolsQuery.data ?? NO_SYMBOLS;
  const symbolsLoaded = symbolsQuery.isSuccess || symbolsQuery.isError;
  const symbolsByKey = useMemo(
    () => new Map(symbols.map((symbol) => [symbol.symbol_key, symbol])),
    [symbols]
  );
  // A compare reads as the compare list names it.
  const symbolLabel = useMemo(() => comparePickerLabeler(symbols), [symbols]);
  const statuses = useCompareLineStatuses(chart);
  const change = useCompareChange(name);
  const boxed = useContext(LegendBackgroundContext) !== null;
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  const legendRoot =
    root?.closest<HTMLElement>(`[${CHART_LEGEND_ATTRIBUTE}]`) ?? root;
  const crosshair = useCrosshairBar(chart, legendRoot);
  const [settingsKey, setSettingsKey] = useState<string | null>(null);

  const walk = chart === null ? null : figureWalkContext(chart);
  const lines = chart?.getStyles().indicator.lines ?? [];
  const context = { chartSymbolKey, timeframe, chartType };
  const settingsItem =
    compare.find((item) => item.symbolKey === settingsKey) ?? null;

  const rows = compare.flatMap((item, index) => {
    const { symbolKey, visible, mode } = item;
    const symbol = symbolsByKey.get(symbolKey);
    const target = compareTarget(symbolKey, symbol, symbolsLoaded, context);
    const indicator =
      chart === null || target.kind !== "line" || !visible
        ? undefined
        : chart.getIndicators({ id: compareIndicatorId(symbolKey) })[0];
    if ((indicator?.paneId ?? CANDLE_PANE_ID) !== paneId) {
      return [];
    }
    const label = symbolLabel(symbol, symbolKey);
    let note: CompareNote | null = null;
    if (target.kind === "skipped") {
      note = target.reason;
    } else if (target.kind === "line" && visible) {
      note = statuses.get(symbolKey)?.note ?? null;
    }
    const at =
      indicator === undefined
        ? null
        : legendBarIndex(
            indicator.result.length,
            crosshair.index ?? restIndex(chart?.getDataList() ?? [])
          );
    const value =
      indicator === undefined || at === null || walk === null
        ? null
        : compareValueText(compareResultAt(indicator, at), mode, (price) =>
            walk.formatValue(price, {
              precision: symbol?.price_precision ?? indicator.precision,
              shouldFormatBigNumber: false,
            })
          );
    const line = lines[index % Math.max(lines.length, 1)];
    return [
      <CompareLegendItem
        key={symbolKey}
        item={item}
        label={label}
        note={note === null ? null : compareNoteText(note, chartType)}
        value={value}
        color={line?.color ?? ""}
        onChange={change}
        onSettings={() => setSettingsKey(symbolKey)}
      />,
    ];
  });

  // The settings dialog stays with the rows that opened it while it is open.
  if (rows.length === 0 && settingsItem === null) {
    return null;
  }

  return (
    <div
      ref={setRoot}
      data-boxed={boxed}
      className="flex min-w-0 flex-col data-[boxed=true]:gap-0.5"
    >
      {rows}
      <CompareSettingsDialog
        key={settingsItem?.symbolKey ?? "closed"}
        item={settingsItem}
        title={
          settingsItem === null
            ? ""
            : symbolLabel(
                symbolsByKey.get(settingsItem.symbolKey),
                settingsItem.symbolKey
              )
        }
        onClose={() => setSettingsKey(null)}
        onSubmit={(next) => {
          if (settingsItem !== null) {
            change({
              kind: "settings",
              symbolKey: settingsItem.symbolKey,
              ...next,
            });
          }
          setSettingsKey(null);
        }}
      />
    </div>
  );
}
