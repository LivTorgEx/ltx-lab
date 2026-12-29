import { useCallback, useContext, useMemo, useState } from "react";
import type { Indicator, PaneState } from "klinecharts";
import { ContextMenu, type ActionMenuEntry } from "@livtorgex/ui-kit";

import { TableViewDialog } from "../components/TableViewDialog";
import { useApplePlatform } from "../components/useChartHotkeys";
import { shortcutText } from "../constants/shortcuts";
import { useChart } from "../context/chart";
import { useChartSettings } from "../context/chartSettings";
import { PnlSeriesSettingsContext } from "../context/pnlSeriesSettings";
import {
  readPriceScaleMenuView,
  usePaneScaleMenuItems,
  usePriceScaleMenuItems,
  type PriceScaleMenuOptions,
  type PriceScaleMenuView,
} from "../display/PriceScaleCorner";
import {
  useDrawingSession,
  type DrawingSession,
} from "../drawings/drawingSessionContext";
import type { Drawing } from "../drawings/types";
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
import { indicatorMenuEntries } from "../legend/LegendRowActions";
import { indicatorMoreParts, legendRowKind } from "../legend/legendValues";
import { timeZoneOptions, type TimeZoneOption } from "../navigation/timeZones";
import type { ChartSettingsTab } from "../settings/ChartSettingsDialog";
import type { KLineChartAlertRequest } from "../types/client/dataAdapter";
import type { KLineChartNotice } from "../types/client/notice";
import { indicatorLegendTitle } from "../utils/indicatorTooltip";
import {
  seriesMenuHandlers,
  storedDrawingMenuIds,
  transientDrawingMenuItems,
} from "./chartContextMenuItems";
import {
  useChartContextMenu,
  type ChartContextMenuOpen,
  type ChartContextMenuTarget,
} from "./useChartContextMenu";
import { useChartMenuItems, useTimeAxisMenuItems } from "./useChartMenus";

/** The stored drawings a right-click is on, with the chart's drawing session. */
export type ChartDrawingMenuRequest = {
  drawings: readonly Drawing[];
  session: DrawingSession;
};

/**
 * Rows of indicators whose menu is another part's (compare rows; the main series is the chart;
 * a companion, Seasonality's projection, is its indicator's).
 */
const DELEGATED_ROWS: ReadonlySet<string> = new Set([
  COMPARE_INDICATOR_NAME,
  MAIN_SERIES_INDICATOR_NAME,
  ...COMPANION_INDICATOR_NAMES,
]);

const HOUR_MS = 3_600_000;

/** What the menus show of the chart's view, read when a menu opens. */
type OpenedView = {
  priceAxis: PriceScaleMenuView;
  zones: readonly TimeZoneOption[];
};

const NO_ZONES: readonly TimeZoneOption[] = [];

type Props = {
  /** The chart settings key: the menus' settings rows and indicator rows write it. */
  settingsName: string;
  /** The chart's interval (seconds): Session breaks is off on 1D and above. */
  timeframe: number;
  /** Lock vertical cursor line by time: the locked time (ms), or `null`. */
  lockedTime: number | null;
  /** The lock row was chosen: the bar time to lock the line at, or `null` to unlock it. */
  onLockedTimeChange: (time: number | null) => void;
  /** Reset chart view turns the price axis' Auto on again (`usePriceScaleAuto`). */
  onResetPriceScale?: () => void;
  /** "Add alert at {price}…": the app's alert form. Without it there is no row. */
  onCreateAlert?: (request: KLineChartAlertRequest) => void;
  /** Copy price reports here ("Price copied"); the chart shows no message itself. */
  onNotice?: (notice: KLineChartNotice) => void;
  /** Settings… (Symbol tab) and the time axis' More settings… (Scales and lines tab). */
  onOpenSettings?: (tab: ChartSettingsTab) => void;
  /**
   * The price-axis menu (the price-scale menu's rows, the price-scale corner's options); without it a
   * right-click on a price axis opens the chart menu.
   */
  priceAxis?: PriceScaleMenuOptions;
  /**
   * The drawing menu of stored drawings (passed in by the chart). Without it a
   * right-click on a stored drawing opens the menu under it. A transient drawing's menu is
   * its registration's (Settings…, Remove).
   */
  drawingMenuItems?: (
    request: ChartDrawingMenuRequest
  ) => readonly ActionMenuEntry[];
  /** Opens the settings dialog of an indicator (series menu Settings…). */
  onIndicatorSettings?: (indicatorId: string) => void;
  /** Removes a PnL series the app added (series menu Remove). */
  onRemoveSeries?: (indicatorId: string) => void;
  /** Puts a copied indicator on the chart clipboard (series menu Copy). */
  onCopyIndicator?: (copied: CopiedIndicator) => void;
};

/**
 * The chart's right-click menus, in one kit `ContextMenu` at the pointer: a drawing's menu, an
 * indicator series' More items, a price axis' menu, the time axis' menu or the chart menu, by
 * the hit test of `useChartContextMenu`. It also holds the Table view dialog. Mount it in the
 * chart's floating layer, inside the chart's providers.
 */
export function ChartContextMenu({
  settingsName,
  timeframe,
  lockedTime,
  onLockedTimeChange,
  onResetPriceScale,
  onCreateAlert,
  onNotice,
  onOpenSettings,
  priceAxis,
  drawingMenuItems,
  onIndicatorSettings,
  onRemoveSeries,
  onCopyIndicator,
}: Props) {
  const chart = useChart();
  const session = useDrawingSession();
  const settings = useChartSettings();
  const seriesSettings = useContext(PnlSeriesSettingsContext);
  const apple = useApplePlatform();
  // A stored indicator is drawn with its Style tab values (`IndicatorSettingsDialog`).
  const styleOf = useMemo(
    () => (chart === null ? undefined : indicatorStyleOf(chart)),
    [chart]
  );
  const operations = useIndicatorOperations(
    settingsName,
    styleOf === undefined ? {} : { styleOf }
  );
  const [tableOpen, setTableOpen] = useState(false);
  const [view, setView] = useState<OpenedView>(() => ({
    priceAxis: { ratio: null, axisCount: 0 },
    zones: NO_ZONES,
  }));

  const savedIds = useMemo(
    () => new Set(settings.indicators.map(({ id }) => id)),
    [settings.indicators]
  );
  const kindOf = useCallback(
    (indicator: Pick<Indicator, "id" | "name">) =>
      legendRowKind(indicator, { saved: savedIds, delegated: DELEGATED_ROWS }),
    [savedIds]
  );
  const seriesMenu = useCallback(
    (indicator: Pick<Indicator, "id" | "name">) => {
      const kind = kindOf(indicator);
      return kind === "saved" || kind === "series";
    },
    [kindOf]
  );
  // What the menu shows of the chart's view changes with every scroll and tick: it is read
  // when the menu opens.
  const onOpen = useCallback(
    ({ target }: ChartContextMenuOpen) =>
      setView({
        priceAxis: readPriceScaleMenuView(chart),
        zones:
          target.kind === "time_axis"
            ? timeZoneOptions(Math.floor(Date.now() / HOUR_MS) * HOUR_MS)
            : NO_ZONES,
      }),
    [chart]
  );
  const { opened, close } = useChartContextMenu({
    chart,
    session,
    seriesMenu,
    onOpen,
  });
  const target = opened?.target ?? null;

  // The price-axis rows are hooks: called on every render, used for a price-axis target.
  const axisOptions: PriceScaleMenuOptions = priceAxis ?? {
    name: settingsName,
    compareActive: false,
    timeframe,
  };
  const candleAxisItems = usePriceScaleMenuItems(axisOptions, view.priceAxis);
  const paneAxisItems = usePaneScaleMenuItems(
    target?.kind === "price_axis" ? target.paneId : CANDLE_PANE_ID,
    { name: axisOptions.name, onMoreSettings: axisOptions.onMoreSettings }
  );

  const openSettings =
    onOpenSettings === undefined
      ? undefined
      : (tab: ChartSettingsTab) => () => onOpenSettings(tab);
  // The chart menu and the time-axis menu are the rows Quick search shows too.
  const chartMenuAt = useChartMenuItems({
    lockedTime,
    onLockedTimeChange,
    onTableView: () => setTableOpen(true),
    ...(onResetPriceScale === undefined ? {} : { onResetPriceScale }),
    ...(onCreateAlert === undefined ? {} : { onCreateAlert }),
    ...(onNotice === undefined ? {} : { onNotice }),
    ...(openSettings === undefined
      ? {}
      : { onOpenSettings: openSettings("symbol") }),
  });
  const timeAxisMenuFor = useTimeAxisMenuItems({
    settingsName,
    timeframe,
    ...(openSettings === undefined
      ? {}
      : { onMoreSettings: openSettings("scales") }),
  });

  const drawingMenu = (
    drawingTarget: Extract<ChartContextMenuTarget, { kind: "drawing" }>
  ): ActionMenuEntry[] | null => {
    if (session === null) {
      return null;
    }
    const { drawing } = drawingTarget;
    if (drawing.kind === "transient") {
      const registration = session.transients.get(drawing.id);
      return registration === null
        ? null
        : transientDrawingMenuItems(
            registration,
            {
              settings: () => session.requestSettings(),
              remove: () => {
                if (!session.removeSelection()) {
                  registration.onRemove();
                }
              },
            },
            shortcutText("remove_object", apple)
          );
    }
    if (drawingMenuItems === undefined) {
      return null;
    }
    const drawings = storedDrawingMenuIds(
      drawing.id,
      session.selection
    ).flatMap((id) => {
      const stored = session.drawing(id);
      return stored === null ? [] : [stored];
    });
    return drawings.length === 0
      ? null
      : [...drawingMenuItems({ drawings, session })];
  };

  const seriesMenuItems = (
    indicatorId: string,
    paneId: string
  ): ActionMenuEntry[] | null => {
    if (chart === null || operations === null) {
      return null;
    }
    const indicator = chart.getIndicators({ id: indicatorId })[0];
    const kind = indicator === undefined ? null : kindOf(indicator);
    if (indicator === undefined || (kind !== "saved" && kind !== "series")) {
      return null;
    }
    const options = chart.getPaneOptions(paneId);
    const paneState: PaneState =
      options === null || Array.isArray(options) ? "normal" : options.state;
    return indicatorMenuEntries(
      indicatorMoreParts(kind, indicator, paneStates(chart)),
      seriesMenuHandlers(
        {
          indicatorId,
          kind,
          paneId,
          hidden: !indicator.visible,
          pin: checkedIndicatorPin(
            chart,
            indicator.paneId,
            settings.indicators.find(({ id }) => id === indicatorId)?.pin
          ),
          paneState,
          locked: settings.drawings.lockIndicators,
          seriesEntry: seriesSettings.get(indicatorId),
        },
        {
          operations,
          ...(onIndicatorSettings === undefined ? {} : { onIndicatorSettings }),
          ...(onRemoveSeries === undefined ? {} : { onRemoveSeries }),
          ...(onCopyIndicator === undefined ? {} : { onCopyIndicator }),
        }
      )
    );
  };

  /** The rows of the menu, and its accessible name; the chart menu when a layer has none. */
  const menu = ((): { label: string; items: readonly ActionMenuEntry[] } => {
    if (opened === null) {
      return { label: "Chart menu", items: [] };
    }
    const fallback = () => {
      const { at } = opened;
      return {
        label: "Chart menu",
        items: chartMenuAt({
          paneId: at?.paneId ?? CANDLE_PANE_ID,
          price: at?.price ?? null,
          time: at?.time ?? null,
        }),
      };
    };
    switch (opened.target.kind) {
      case "drawing": {
        const items = drawingMenu(opened.target);
        return items === null ? fallback() : { label: "Drawing menu", items };
      }
      case "series": {
        const { indicatorId, paneId } = opened.target;
        const items = seriesMenuItems(indicatorId, paneId);
        const indicator = chart?.getIndicators({ id: indicatorId })[0];
        return items === null
          ? fallback()
          : {
              label:
                indicator === undefined
                  ? "Indicator menu"
                  : `${indicatorLegendTitle(indicator)} menu`,
              items,
            };
      }
      case "price_axis":
        return priceAxis === undefined
          ? fallback()
          : {
              label: "Price scale menu",
              items:
                opened.target.paneId === CANDLE_PANE_ID
                  ? candleAxisItems
                  : paneAxisItems,
            };
      case "time_axis":
        return {
          label: "Time scale menu",
          items: timeAxisMenuFor(view.zones),
        };
      case "chart":
        return fallback();
    }
  })();

  return (
    <>
      <ContextMenu
        open={opened !== null && menu.items.length > 0}
        onOpenChange={(open) => {
          if (!open) {
            close();
          }
        }}
        point={opened?.point ?? null}
        items={menu.items}
        label={menu.label}
      />
      <TableViewDialog open={tableOpen} onOpenChange={setTableOpen} />
    </>
  );
}
