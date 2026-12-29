import {
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from "react";
import type {
  Chart,
  Indicator,
  KLineData,
  Nullable,
  PaneState,
} from "klinecharts";

import { intervalLabel } from "../components/intervalMenuOptions";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { PnlSeriesSettingsContext } from "../context/pnlSeriesSettings";
import { useSymbolKey } from "../context/symbolKey";
import { resolveChartColor, themeColor } from "../display/chartColor";
import { readChartTheme } from "../display/chartTheme";
import { realBarCount, restIndex } from "../forecast/forecastData";
import { COMPARE_INDICATOR_NAME } from "../indicators/compare";
import { COMPANION_INDICATOR_NAMES } from "../indicators/indicatorCompanions";
import {
  CANDLE_PANE_ID,
  checkedIndicatorPin,
  paneStates,
  useIndicatorOperations,
  type CopiedIndicator,
} from "../indicators/indicatorOperations";
import { indicatorStyleOf } from "../indicators/indicatorSettings";
import { MAIN_SERIES_INDICATOR_NAME } from "../indicators/mainSeries";
import { useReplaySession } from "../replay/replayContext";
import type { SymbolType } from "../types/client/symbol";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import {
  figureWalkContext,
  indicatorLegendTitle,
} from "../utils/indicatorTooltip";
import { IndicatorLegendRow } from "./IndicatorLegendRow";
import { LegendRowActions, indicatorMenuEntries } from "./LegendRowActions";
import { PaneButtons } from "./PaneButtons";
import { PaneLegend } from "./PaneLegend";
import { PaneTopRow } from "./PaneTopRow";
import { SymbolLegendRow } from "./SymbolLegendRow";
import {
  indicatorMoreParts,
  indicatorRowParts,
  legendRowActions,
  legendRowKind,
  paneButtonSet,
  symbolRowParts,
  type LegendRowKind,
} from "./legendValues";
import { useCrosshairBar } from "./useCrosshairBar";
import { useLegendArea } from "./useLegendArea";
import { usePaneBounds } from "./usePaneBounds";
import { usePreviousDayBar } from "./usePreviousDayBar";

/** What the legend shows of an indicator; a change re-renders it. */
function indicatorKey(indicator: Indicator): string {
  return [
    indicator.id,
    indicator.paneId,
    indicator.yAxisId,
    String(indicator.visible),
    String(indicator.zLevel),
    indicator.shortName,
    indicator.calcParams.join(","),
    String(indicator.result.length),
  ].join("|");
}

type IndicatorList = { key: string; indicators: Indicator[] };

const NO_INDICATORS: IndicatorList = { key: "", indicators: [] };

const NO_BARS: readonly KLineData[] = [];

/**
 * The indicators of `chart`. klinecharts reports no indicator changes, so the list is read
 * again after every render of the legend, once the frame's indicator changes are done.
 */
function useChartIndicators(chart: Nullable<Chart>): Indicator[] {
  const [list, setList] = useState<IndicatorList>(NO_INDICATORS);
  useEffect(() => {
    if (chart === null) {
      return;
    }
    const frame = requestAnimationFrame(() => {
      const indicators = chart.getIndicators();
      const key = indicators.map(indicatorKey).join(";");
      setList((previous) =>
        previous.key === key ? previous : { key, indicators }
      );
    });
    return () => cancelAnimationFrame(frame);
  });
  return chart === null ? NO_INDICATORS.indicators : list.indicators;
}

function noAction() {}

/**
 * Rows drawn elsewhere: compare rows are `CompareLegendItem`'s (passed in `paneRows`); the
 * main series of the painted chart types is the symbol row; a companion (Seasonality's
 * projection) is its indicator's row.
 */
const DELEGATED_ROWS: ReadonlySet<string> = new Set([
  COMPARE_INDICATOR_NAME,
  MAIN_SERIES_INDICATOR_NAME,
  ...COMPANION_INDICATOR_NAMES,
]);

type Props = {
  /** The chart settings key; the legend's indicator actions and the chevron write it. */
  settingsName: string;
  /** The chart's symbol; `null` while unknown (the title shows the symbol key). */
  symbol: SymbolType | null;
  /**
   * The key the chart's bars load for (the market-data key), its timeframe in seconds and the
   * timeframes the symbol has bars for: the last day change loads the previous day's last bar
   * with them when the chart's bars do not reach back to it (`usePreviousDayBar`).
   */
  dataSymbolKey: string | null;
  timeframe: number;
  supportedTimeframes: readonly number[];
  /** The main series is drawn (the symbol row's eye). */
  mainSeriesVisible: boolean;
  onMainSeriesVisibleChange: (visible: boolean) => void;
  /**
   * Status rows under the symbol row (the consumer's `chartInfo`); each of their lines is a
   * `LegendStatusLine`, which paints its own box with Status line Background.
   */
  statusRows?: ReactNode;
  /**
   * More rows of the pane `paneId` after its indicator rows (compare rows: each one in the
   * pane its line is drawn in). Collapsed, the price pane shows none of them.
   */
  paneRows?: (paneId: string) => ReactNode;
  /** Opens the symbol search (symbol row name). */
  onSymbolSearch?: () => void;
  /** Opens the interval menu (symbol row interval). */
  onIntervalMenu?: () => void;
  /** Opens Settings on the Symbol tab (symbol row "…"). */
  onOpenSettings?: () => void;
  /** Opens the settings dialog of an indicator (row gear, More → Settings…). */
  onIndicatorSettings?: (indicatorId: string) => void;
  /** Removes a PnL series the app added (it is not stored with the chart settings). */
  onRemoveSeries?: (indicatorId: string) => void;
  /** Puts a copied indicator on the chart clipboard (More → Copy). */
  onCopyIndicator?: (copied: CopiedIndicator) => void;
};

/**
 * The legend of every pane over the chart (one `PaneLegend` per pane at its top left, and its
 * pane buttons at the top right, or under the legend when the pane is too narrow for both and
 * tall enough for them there: `PaneTopRow`).
 * It replaces the klinecharts canvas tooltips (`LEGEND_STYLES` turns them off). The layer
 * takes no pointer events itself; its rows and buttons do.
 */
export function ChartLegend({
  settingsName,
  symbol,
  dataSymbolKey,
  timeframe,
  supportedTimeframes,
  mainSeriesVisible,
  onMainSeriesVisibleChange,
  statusRows,
  paneRows,
  onSymbolSearch,
  onIntervalMenu,
  onOpenSettings,
  onIndicatorSettings,
  onRemoveSeries,
  onCopyIndicator,
}: Props) {
  const chart = useChart();
  const settings = useChartSettings();
  const symbolKey = useSymbolKey();
  const replay = useReplaySession();
  const seriesSettings = useContext(PnlSeriesSettingsContext);
  // A stored indicator is drawn with its Style tab values (`IndicatorSettingsDialog`).
  const styleOf = useMemo(
    () => (chart === null ? undefined : indicatorStyleOf(chart)),
    [chart]
  );
  const ops = useIndicatorOperations(
    settingsName,
    styleOf === undefined ? {} : { styleOf }
  );
  const [root, setRoot] = useState<HTMLDivElement | null>(null);
  // The chart's labels at the top of the price pane keep clear of this legend and of the pane
  // buttons beside it (`useLegendArea`).
  const [priceLegend, setPriceLegend] = useState<HTMLDivElement | null>(null);
  useLegendArea(chart, priceLegend);
  const bounds = usePaneBounds(chart, root);
  const crosshair = useCrosshairBar(chart, root);
  const indicators = useChartIndicators(chart);
  const { statusLine } = settings;
  const background = useMemo(
    () =>
      statusLine.background && root !== null
        ? resolveChartColor(
            themeColor("background", statusLine.backgroundOpacity / 100),
            readChartTheme(root)
          )
        : null,
    [statusLine.background, statusLine.backgroundOpacity, root]
  );
  const bars = chart === null ? NO_BARS : chart.getDataList();
  // Without a crosshair the rows show the last real bar, and the last day change reads only the
  // real bars: forecast candles show their values under the crosshair only.
  const realCount = realBarCount(bars);
  const realBars = realCount === bars.length ? bars : bars.slice(0, realCount);
  const index = crosshair.index ?? restIndex(bars);
  const previousDayBar = usePreviousDayBar({
    enabled: statusLine.lastDayChange,
    dataKey: dataSymbolKey,
    timeframe,
    supportedTimeframes,
    timeZone: settings.timeScale.timezone,
    bars: realBars,
  });

  if (chart === null) {
    return (
      <div ref={setRoot} className="pointer-events-none absolute inset-0" />
    );
  }

  const walk = figureWalkContext(chart);
  const chartSymbol = chart.getSymbol();
  const pricePrecision = chartSymbol?.pricePrecision ?? 2;
  const volumePrecision = chartSymbol?.volumePrecision ?? 0;
  const candleBar = chart.getStyles().candle.bar;
  const symbolParts = symbolRowParts({
    statusLine,
    symbol,
    symbolKey,
    bars,
    dayBars: realBars,
    index,
    compareRule:
      typeof candleBar === "function" ? "current_open" : candleBar.compareRule,
    timeZone: settings.timeScale.timezone,
    previousDayBar,
    formatPrice: (value) =>
      walk.formatValue(value, {
        precision: pricePrecision,
        shouldFormatBigNumber: false,
      }),
    formatVolume: (value) =>
      walk.formatValue(value, {
        precision: volumePrecision,
        shouldFormatBigNumber: true,
      }),
  });
  const saved = new Map(settings.indicators.map((item) => [item.id, item]));
  const savedIds = new Set(saved.keys());
  const panes = paneStates(chart);
  const locked = settings.drawings.lockIndicators;

  const paneState = (paneId: string): PaneState => {
    const options = chart.getPaneOptions(paneId);
    return options === null || Array.isArray(options)
      ? "normal"
      : options.state;
  };

  const kindOf = (indicator: Indicator): LegendRowKind =>
    legendRowKind(indicator, { saved: savedIds, delegated: DELEGATED_ROWS });

  const row = (indicator: Indicator) => {
    const kind = kindOf(indicator);
    if (kind === "delegated") {
      return null;
    }
    const { id, paneId } = indicator;
    const hidden = !indicator.visible;
    const parts = indicatorRowParts(indicator, index, walk, statusLine);
    const entry = seriesSettings.get(id);
    const allowed = legendRowActions(kind, {
      locked,
      seriesSettings: entry !== undefined,
      seriesRemovable: onRemoveSeries !== undefined,
    });
    const actions = {
      ...allowed,
      settings: allowed.settings && onIndicatorSettings !== undefined,
    };
    const onSettings = actions.settings
      ? () => onIndicatorSettings?.(id)
      : null;
    const onRemove = (() => {
      if (!actions.remove) {
        return null;
      }
      return kind === "saved"
        ? () => {
            ops?.remove([id]);
          }
        : () => onRemoveSeries?.(id);
    })();
    const onToggleHidden = () => {
      ops?.setHidden(id, !hidden);
    };
    const state = paneState(paneId);
    const moreItems = indicatorMenuEntries(
      indicatorMoreParts(kind, indicator, panes),
      {
        onMoveTo: (move) => {
          ops?.moveToPane(id, move);
        },
        botPnlPane:
          entry?.kind === "report"
            ? { pane: entry.pane, onChange: entry.onPaneChange }
            : null,
        pin: checkedIndicatorPin(chart, paneId, saved.get(id)?.pin),
        onPin: (pin) => {
          ops?.pinToScale(id, pin);
        },
        onVisualOrder: (order) => {
          ops?.setVisualOrder(id, order);
        },
        onCopy:
          onCopyIndicator === undefined
            ? null
            : () => {
                const copied = ops?.copy(id) ?? null;
                if (copied !== null) {
                  onCopyIndicator(copied);
                }
              },
        paneState: state,
        onPaneState: (next) => ops?.setPaneState(paneId, next),
        onSettings,
        hidden,
        onToggleHidden,
        onRemove,
      }
    );
    return (
      <IndicatorLegendRow
        key={id}
        title={parts.title}
        inputs={parts.inputs}
        values={parts.values}
        hidden={hidden}
        actions={
          kind === "read_only" ? null : (
            <LegendRowActions
              name={indicatorLegendTitle(indicator)}
              hidden={hidden}
              actions={actions}
              onToggleHidden={onToggleHidden}
              onSettings={onSettings ?? noAction}
              onRemove={onRemove ?? noAction}
              moreItems={moreItems}
            />
          )
        }
      />
    );
  };

  const toggleCollapsed = () => {
    partialUpdateChartSettings(settingsName, (previous) => ({
      statusLine: {
        ...previous.statusLine,
        collapsed: !previous.statusLine.collapsed,
      },
    }));
    notifyChartSettingsUpdated(settingsName);
  };

  return (
    // `z-10` as the pane buttons: the library's canvas layers carry `z-index` 1 and 2, so
    // without it the rows and buttons paint under the canvas and never get the pointer.
    <div
      ref={setRoot}
      className="pointer-events-none absolute inset-0 z-10 overflow-hidden"
    >
      {bounds.map((pane) => {
        const paneIndicators = indicators.filter(
          (indicator) =>
            indicator.paneId === pane.paneId &&
            kindOf(indicator) !== "delegated"
        );
        const removable =
          !locked &&
          paneIndicators.length > 0 &&
          paneIndicators.every((indicator) => {
            const kind = kindOf(indicator);
            return (
              kind === "saved" ||
              (kind === "series" && onRemoveSeries !== undefined)
            );
          });
        const isPrice = pane.paneId === CANDLE_PANE_ID;
        const rows = paneIndicators.map(row);
        return (
          <div
            key={pane.paneId}
            className="pointer-events-none absolute overflow-hidden"
            style={{
              top: pane.top,
              left: pane.left,
              width: pane.width,
              height: pane.height,
            }}
          >
            <PaneTopRow
              paneHeight={pane.height}
              legend={
                <PaneLegend
                  {...(isPrice ? { ref: setPriceLegend } : {})}
                  collapse={
                    isPrice
                      ? {
                          collapsed: statusLine.collapsed,
                          onToggle: toggleCollapsed,
                        }
                      : null
                  }
                  background={background}
                >
                  {isPrice ? (
                    <>
                      <SymbolLegendRow
                        parts={symbolParts}
                        interval={intervalLabel(settings.timeframe)}
                        source={symbol?.provider?.label ?? null}
                        replay={replay?.state.status === "active"}
                        mainSeriesVisible={mainSeriesVisible}
                        onMainSeriesVisibleChange={onMainSeriesVisibleChange}
                        {...(onSymbolSearch === undefined
                          ? {}
                          : { onSymbolSearch })}
                        {...(onIntervalMenu === undefined
                          ? {}
                          : { onIntervalMenu })}
                        {...(onOpenSettings === undefined
                          ? {}
                          : { onOpenSettings })}
                      />
                      {statusLine.collapsed ||
                      statusRows === undefined ? null : (
                        // The consumer's status rows are one row of the legend. Each of
                        // their lines paints its own box (`LegendStatusLine`); this row
                        // paints none.
                        <div className="pointer-events-auto">{statusRows}</div>
                      )}
                      {statusLine.collapsed ? null : rows}
                      {statusLine.collapsed ? null : paneRows?.(pane.paneId)}
                    </>
                  ) : (
                    <>
                      {rows}
                      {paneRows?.(pane.paneId)}
                    </>
                  )}
                </PaneLegend>
              }
              buttons={(keepPlace) => (
                <PaneButtons
                  buttons={paneButtonSet(pane.paneId, panes, removable)}
                  state={paneState(pane.paneId)}
                  visibility={settings.canvas.paneButtons}
                  paneHovered={crosshair.paneId === pane.paneId}
                  keepPlace={keepPlace}
                  onMove={(move) => {
                    ops?.movePane(pane.paneId, move);
                  }}
                  onStateChange={(state) =>
                    ops?.setPaneState(pane.paneId, state)
                  }
                  onRemove={() => {
                    ops?.removePane(pane.paneId);
                    paneIndicators
                      .filter((indicator) => kindOf(indicator) === "series")
                      .forEach((indicator) => onRemoveSeries?.(indicator.id));
                  }}
                />
              )}
            />
          </div>
        );
      })}
    </div>
  );
}
