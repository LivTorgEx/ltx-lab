import { useContext, useMemo, useRef, useState } from "react";
import { getSupportedIndicators, type Chart } from "klinecharts";
import { Star } from "lucide-react";
import {
  Button,
  Command,
  CommandEmpty,
  CommandInput,
  CommandItem,
  CommandList,
  Dialog,
  Icon,
  Tab,
  Tabs,
  Text,
} from "@livtorgex/ui-kit";

import { BacktestPnlEntryContext } from "../context/backtestPnlEntry";
import { useChart } from "../context/chart";
import { COMPARE_INDICATOR_NAME } from "../indicators/compare";
import { COMPANION_INDICATOR_NAMES } from "../indicators/indicatorCompanions";
import {
  CANDLE_PANE_ID,
  useIndicatorOperations,
  type IndicatorOperations,
} from "../indicators/indicatorOperations";
import { indicatorStyleOf } from "../indicators/indicatorSettings";
import { MAIN_SERIES_INDICATOR_NAME } from "../indicators/mainSeries";
import {
  BACKTEST_PNL_INDICATOR,
  BOT_PNL_INDICATOR,
} from "../indicators/pnlSeries";
import {
  isFavoriteIndicator,
  toggleFavoriteIndicator,
  useIndicatorLibrary,
  withSavedIndicatorDefaults,
  type IndicatorLibrary,
} from "../settings/indicatorLibraryStorage";
import type { KLineChartNotice } from "../types/client/notice";
import {
  indicatorDialogRows,
  searchIndicatorDialogRows,
} from "./indicatorDialogRows";

/** Where an indicator is added: on the price pane, or in a new pane under it. */
export type IndicatorPane = "candle" | "new";

/** One indicator of the dialog: a registered chart template. */
export type IndicatorCatalogEntry = {
  /** Template name (`IndicatorCreate.name`), kept in the favourites. */
  name: string;
  label: string;
  calcParams?: readonly number[];
  /** The pane it is added to; `null`: the template's series decides (price series: price pane). */
  pane: IndicatorPane | null;
};

/** The chart's own indicators with their names, inputs and panes (the former selector list). */
const CHART_INDICATORS: readonly IndicatorCatalogEntry[] = [
  { name: "pSAR", label: "Parabolic SAR", pane: "candle" },
  {
    name: "ATRTralling",
    calcParams: [1, 10],
    label: "ATR Tralling",
    pane: "candle",
  },
  {
    name: "SuperTrend",
    calcParams: [10, 3],
    label: "SuperTrend",
    pane: "candle",
  },
  {
    name: "LTE_SMA",
    calcParams: [25],
    label: "Simple Moving Average (SMA)",
    pane: "candle",
  },
  { name: "EMA", calcParams: [25], label: "EMA", pane: "candle" },
  { name: "RMA", calcParams: [14], label: "RMA", pane: "candle" },
  {
    name: "BOLL",
    calcParams: [20, 2],
    label: "Bollinger Bands",
    pane: "candle",
  },
  {
    name: "LSMA",
    calcParams: [50],
    label: "Least Squares Moving Average",
    pane: "candle",
  },
  {
    name: "CE",
    calcParams: [22, 3],
    label: "Chandelier Exit",
    pane: "candle",
  },
  { name: "ZigZag", calcParams: [1.5, 9], label: "ZigZag", pane: "candle" },
  {
    name: "ZigZagLine",
    calcParams: [1.5, 9],
    label: "ZigZagLine",
    pane: "candle",
  },
  {
    name: "MRC",
    calcParams: [200, 1, 1.77, 2.415, 3.04],
    label: "Mean Reversion Channel (MRC)",
    pane: "candle",
  },
  {
    name: "DirectionalPivotSignal",
    calcParams: [30, 5, 5],
    label: "Directional Pivot Signal",
    pane: "candle",
  },
  {
    name: "EMACross",
    calcParams: [9, 26],
    label: "EMA Cross",
    pane: "candle",
  },
  { name: "Imbalance", label: "Imbalance", pane: "candle" },
  { name: "movement", label: "Movement", pane: "candle" },
  { name: "movementCascade", label: "Movement (Cascade)", pane: "candle" },
  { name: "VOL", label: "Volume", pane: "new" },
  {
    name: "VOL_GD",
    calcParams: [50],
    label: "Volume (Gain/Drop)",
    pane: "new",
  },
  {
    name: "VOL_BUY_SELL",
    calcParams: [50],
    label: "Volume (Buy/Sell)",
    pane: "new",
  },
  { name: "SMI", label: "SMI", pane: "new" },
  { name: "ATR", label: "ATR", pane: "new" },
  // A price series in price units that has its own pane: the entry sets the pane, because the
  // series would put it on the price pane.
  { name: "TR", label: "TR", pane: "new" },
  { name: "LTE_RSI", calcParams: [14], label: "RSI", pane: "new" },
  { name: "NATR", calcParams: [14], label: "nATR", pane: "new" },
  {
    name: "MFI",
    calcParams: [14],
    label: "Money Flow Index (MFI)",
    pane: "new",
  },
  {
    name: "CCI",
    calcParams: [20],
    label: "Commodity Channel Index (CCI)",
    pane: "new",
  },
  {
    name: "Stochastic",
    calcParams: [14, 1, 3],
    label: "Stochastic",
    pane: "new",
  },
  {
    name: "MACD",
    calcParams: [12, 26, 9],
    label: "Moving Average Convergence Divergence (MACD)",
    pane: "new",
  },
];

/**
 * The engine's built-in templates the list leaves out: the chart's own rows above and the
 * TradingView Technicals replace them.
 */
const ENGINE_TEMPLATES: ReadonlySet<string> = new Set([
  "AO",
  "AVP",
  "BBI",
  "BIAS",
  "BOLL",
  "BRAR",
  "CCI",
  "CR",
  "DMA",
  "DMI",
  "EMA",
  "EMV",
  "KDJ",
  "MA",
  "MACD",
  "MTM",
  "OBV",
  "PSY",
  "PVT",
  "ROC",
  "RSI",
  "SAR",
  "SMA",
  "TRIX",
  "VOL",
  "VR",
  "WR",
]);

/** Templates the chart draws itself (series, compares, run and bot PnL, projections). */
const INTERNAL_TEMPLATES: ReadonlySet<string> = new Set([
  MAIN_SERIES_INDICATOR_NAME,
  COMPARE_INDICATOR_NAME,
  BACKTEST_PNL_INDICATOR,
  BOT_PNL_INDICATOR,
  ...COMPANION_INDICATOR_NAMES,
]);

/** Whether an indicator of the chart settings is one the user added (and templates keep). */
export function isUserIndicator(name: string): boolean {
  return !INTERNAL_TEMPLATES.has(name);
}

/**
 * Every indicator the dialog offers, alphabetical: the chart's own rows and every other
 * registered template (the TradingView Technicals), without the engine's built-ins and the
 * chart's internal templates.
 */
export function indicatorCatalog(
  registered: readonly string[]
): IndicatorCatalogEntry[] {
  const own = new Set(CHART_INDICATORS.map((entry) => entry.name));
  const listed = CHART_INDICATORS.filter((entry) =>
    registered.includes(entry.name)
  );
  const technicals = registered
    .filter(
      (name) =>
        !own.has(name) && !ENGINE_TEMPLATES.has(name) && isUserIndicator(name)
    )
    .map((name): IndicatorCatalogEntry => ({ name, label: name, pane: null }));
  return [...listed, ...technicals].sort((left, right) =>
    left.label.localeCompare(right.label, undefined, { sensitivity: "base" })
  );
}

/** The pane of a template whose series decides it, read once from a hidden probe. */
const templatePanes = new Map<string, IndicatorPane>();

const PROBE_ID = "ltx_indicator_pane_probe";

function templatePane(chart: Chart, name: string): IndicatorPane {
  const known = templatePanes.get(name);
  if (known !== undefined) {
    return known;
  }
  const created = chart.createIndicator(
    { name, id: PROBE_ID, paneId: CANDLE_PANE_ID, visible: false },
    true
  );
  const series = chart.getIndicators({ id: PROBE_ID })[0]?.series;
  if (created !== null) {
    chart.removeIndicator({ id: PROBE_ID });
  }
  const pane: IndicatorPane = series === "price" ? "candle" : "new";
  templatePanes.set(name, pane);
  return pane;
}

/**
 * Adds `entry` to the chart (one undo entry), with the defaults its template's settings saved
 * in `library` (Save as default); its id, or `null` when it was not added.
 */
export function addCatalogIndicator(
  chart: Chart,
  operations: IndicatorOperations,
  library: IndicatorLibrary,
  entry: IndicatorCatalogEntry
): string | null {
  const pane = entry.pane ?? templatePane(chart, entry.name);
  return operations.create(
    withSavedIndicatorDefaults(library, {
      indicator: {
        name: entry.name,
        ...(entry.calcParams === undefined
          ? {}
          : { calcParams: [...entry.calcParams] }),
      },
      placement: pane === "candle" ? { kind: "candle" } : { kind: "new" },
    })
  );
}

/** The registered templates as the dialog lists them, read when the dialog opens. */
export function useIndicatorCatalog(open: boolean): IndicatorCatalogEntry[] {
  return useMemo(
    () => (open ? indicatorCatalog(getSupportedIndicators()) : []),
    [open]
  );
}

type View = "favorites" | "technicals";

type Props = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Failed reads and writes of the favourites. */
  onNotice?: (notice: KLineChartNotice) => void;
};

/**
 * "Indicators, metrics, and strategies" (Indicators button, "/"), as TradingView's: a search,
 * the Favorites and Built-in Technicals sources and one list of every indicator
 * (`indicatorDialogRows`, the volume profiles too; no script type tabs) with a favourite star
 * per indicator row. Choosing an indicator row adds the indicator (one undo entry) and the
 * dialog stays open, as TradingView's does. "Backtest PnL" is listed only on a chart that shows
 * a run (`BacktestPnlEntryContext`), and not while it is shown.
 */
export function IndicatorsDialog({
  name,
  open,
  onOpenChange,
  onNotice,
}: Props) {
  const chart = useChart();
  const runPnl = useContext(BacktestPnlEntryContext);
  // A stored indicator is drawn with its Style tab values (`IndicatorSettingsDialog`).
  const styleOf = useMemo(
    () => (chart === null ? undefined : indicatorStyleOf(chart)),
    [chart]
  );
  const operations = useIndicatorOperations(
    name,
    styleOf === undefined ? {} : { styleOf }
  );
  const { library, update } = useIndicatorLibrary(onNotice);
  const catalog = useIndicatorCatalog(open);
  const [view, setView] = useState<View>("technicals");
  const [query, setQuery] = useState("");
  // The dialog opens with the focus in Search, so typed letters filter the list (without it
  // the kit dialog focuses its first control, the close button).
  const searchRef = useRef<HTMLInputElement>(null);

  const changeOpen = (next: boolean) => {
    if (!next) {
      setQuery("");
    }
    onOpenChange(next);
  };

  const allRows = indicatorDialogRows(catalog, runPnl);
  // Favorites lists the favourite indicators, without "Backtest PnL".
  const sourceRows =
    view === "favorites"
      ? allRows.filter(
          (row) =>
            row.kind === "indicator" &&
            isFavoriteIndicator(library, row.entry.name)
        )
      : allRows;
  // The search is the chart's own fuzzy search over each row's names (`shouldFilter={false}`
  // below): the kit list's default filter also matched letters scattered over a name.
  const rows = searchIndicatorDialogRows(sourceRows, query);

  const add = (entry: IndicatorCatalogEntry) => {
    if (chart !== null && operations !== null) {
      addCatalogIndicator(chart, operations, library, entry);
    }
  };

  return (
    <Dialog
      open={open}
      onOpenChange={changeOpen}
      title="Indicators, metrics, and strategies"
      size="lg"
      // One height while the search filters the list, so the search field stays under the pointer.
      height="fixed"
      fullScreen="auto"
      initialFocusRef={searchRef}
      restoreFocus
    >
      <Command label="Indicators, metrics, and strategies" shouldFilter={false}>
        <CommandInput
          ref={searchRef}
          value={query}
          onValueChange={setQuery}
          placeholder="Search"
          aria-label="Search indicators"
        />
        {/* While the dialog is full screen (under `sm`), the Favorites / Built-in Technicals nav
            is one line above the list, as the kit symbol picker's provider pane, so the rows
            get the screen's width; from `sm` it is the column at the list's left. */}
        <div className="flex min-h-0 flex-1 gap-3 pt-2 max-sm:flex-col">
          <div className="flex shrink-0 flex-col gap-2 max-sm:flex-row max-sm:items-center">
            <Tabs ariaLabel="Favorites" orientation="vertical">
              <Tab
                selected={view === "favorites"}
                onClick={() => setView("favorites")}
              >
                Favorites
              </Tab>
            </Tabs>
            <Text as="span" variant="label" tone="muted">
              Built-in
            </Text>
            <Tabs ariaLabel="Built-in" orientation="vertical">
              <Tab
                selected={view === "technicals"}
                onClick={() => setView("technicals")}
              >
                Technicals
              </Tab>
            </Tabs>
          </div>
          <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-2">
            {/* The list fills the dialog down to its bottom (no kit 256 px cap) and scrolls; a
                filtered list leaves empty space under its rows. */}
            <CommandList className="max-h-none min-h-0 flex-1">
              <CommandEmpty>
                {view === "favorites" && query === ""
                  ? "No favorite indicators added yet"
                  : "No matching indicators"}
              </CommandEmpty>
              {rows.map((row) => {
                switch (row.kind) {
                  case "run_pnl":
                    return (
                      <CommandItem
                        key={BACKTEST_PNL_INDICATOR}
                        value={BACKTEST_PNL_INDICATOR}
                        disabled={row.entry.shown || chart === null}
                        onSelect={row.entry.onAdd}
                      >
                        {BACKTEST_PNL_INDICATOR}
                      </CommandItem>
                    );
                  case "indicator": {
                    const { entry } = row;
                    const favorite = isFavoriteIndicator(library, entry.name);
                    return (
                      <CommandItem
                        key={entry.name}
                        value={`${entry.label} ${entry.name}`}
                        disabled={chart === null || operations === null}
                        onSelect={() => add(entry)}
                      >
                        <span className="min-w-0 flex-1 truncate">
                          {entry.label}
                        </span>
                        <Button
                          type="button"
                          variant="icon-ghost"
                          size="xs"
                          pressed={favorite}
                          aria-label={
                            favorite
                              ? `Remove ${entry.label} from favorites`
                              : `Add ${entry.label} to favorites`
                          }
                          onPointerDown={(event) => event.stopPropagation()}
                          onClick={(event) => {
                            event.stopPropagation();
                            update((current) =>
                              toggleFavoriteIndicator(current, entry.name)
                            );
                          }}
                        >
                          <Icon icon={Star} size="xs" tone="current" />
                        </Button>
                      </CommandItem>
                    );
                  }
                }
              })}
            </CommandList>
          </div>
        </div>
      </Command>
    </Dialog>
  );
}
