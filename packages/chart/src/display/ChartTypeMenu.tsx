import {
  ActionMenu,
  Button,
  Icon,
  type ActionMenuEntry,
  type ButtonSize,
} from "@livtorgex/ui-kit";

import { useChartSettings } from "../context/chartSettings";
import { useReplaySession } from "../replay/replayContext";
import type { ChartType } from "../types/client/chart";
import { useUndo } from "../undo/undoContext";
import { loadChartSettings, partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import {
  CHART_TYPE_LABELS,
  changeChartType,
  chartTypeDisabledReason,
  chartTypeMenuRows,
  toggleFavoriteChartType,
  type ChartTypeAvailability,
  type ChartTypeStore,
} from "./chartType";
import { CHART_TYPE_ICONS, FavoriteChartTypes } from "./FavoriteChartTypes";

type Props = {
  /** Settings name of the chart (`chartSettingName`). */
  name: string;
  /**
   * The symbol's price tick size; without one, Volume footprint and Time price opportunity
   * show disabled with the reason.
   */
  priceTickSize?: number | null;
  size?: ButtonSize;
};

/** The chart type stored under the settings name `name`. */
function chartTypeStore(name: string): ChartTypeStore {
  return {
    read: () => loadChartSettings(name).chartType,
    write: (chartType) => {
      partialUpdateChartSettings(name, { chartType });
      notifyChartSettingsUpdated(name);
    },
  };
}

/**
 * Chart type button and the favourite types beside it. The button shows the current type's
 * icon and opens TradingView's chart type menu: six groups of types with their icons, a star
 * on each row for the favourites, and the reason under a type that cannot be chosen now.
 * A type change is one undo entry.
 */
export function ChartTypeMenu({
  name,
  priceTickSize = null,
  size = "sm",
}: Props) {
  const { chartType, favoriteChartTypes } = useChartSettings();
  const replay = useReplaySession();
  const { push } = useUndo();
  const label = CHART_TYPE_LABELS[chartType];
  const CurrentIcon = CHART_TYPE_ICONS[chartType];
  const availability: ChartTypeAvailability = {
    priceTickSize,
    replay: replay !== null && replay.state.status !== "off",
  };

  function selectChartType(next: ChartType) {
    changeChartType(chartTypeStore(name), next, push);
  }

  function setFavorite(type: ChartType, favorite: boolean) {
    partialUpdateChartSettings(name, (stored) => ({
      favoriteChartTypes: toggleFavoriteChartType(
        stored.favoriteChartTypes,
        type,
        favorite
      ),
    }));
    notifyChartSettingsUpdated(name);
  }

  const items: ActionMenuEntry[] = chartTypeMenuRows(
    chartType,
    favoriteChartTypes,
    availability
  ).flatMap((row, index, rows): ActionMenuEntry[] => {
    const ItemIcon = CHART_TYPE_ICONS[row.chartType];
    const item: ActionMenuEntry = {
      kind: "radio",
      id: row.chartType,
      label: row.label,
      icon: <Icon icon={ItemIcon} size="sm" tone="current" />,
      checked: row.checked,
      disabled: row.disabledReason !== null,
      description: row.disabledReason ?? undefined,
      favorite: {
        active: row.favorite,
        onToggle: (active) => setFavorite(row.chartType, active),
        label: `Favorite ${row.label}`,
      },
      onSelect: () => selectChartType(row.chartType),
    };
    const previous = rows[index - 1];
    return previous !== undefined && previous.group !== row.group
      ? [{ kind: "separator", id: `group-${row.group}` }, item]
      : [item];
  });

  return (
    <div className="flex items-center gap-0.5">
      <ActionMenu
        items={items}
        label="Chart type"
        align="start"
        size="compact"
        renderTrigger={({ open }) => (
          <Button
            type="button"
            variant="icon-ghost"
            size={size}
            aria-label={`Chart type: ${label}`}
            title={label}
            aria-expanded={open}
          >
            <Icon icon={CurrentIcon} size="sm" tone="current" />
          </Button>
        )}
      />
      <FavoriteChartTypes
        favorites={favoriteChartTypes}
        current={chartType}
        disabledReason={(type) => chartTypeDisabledReason(type, availability)}
        onSelect={selectChartType}
        size={size}
      />
    </div>
  );
}
