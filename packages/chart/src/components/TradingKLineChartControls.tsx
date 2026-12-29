import { useState } from "react";
import { TimeframePicker, type TimeframePickerSize } from "@livtorgex/ui-kit";

import { useChartSettings } from "../context/chartSettings";
import type { ChartSettings } from "../types/client/chart";
import { partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import {
  addInterval,
  intervalControlShown,
  intervalMenu,
  intervalMenuInput,
  intervalOfValue,
  intervalQueryOptions,
  mergeIntervalFavorites,
  pickInterval,
  removeInterval,
  type IntervalLists,
} from "./intervalMenuOptions";

type Props = {
  name: string;
  /** Timeframes (seconds) the API provider supports for the chart's symbol. */
  supportedTimeframes: readonly number[];
  /** The timeframe is locked (a backtest replay runs on the run's timeframe). */
  disabled?: boolean;
  /**
   * Whether an interval the provider lacks can be built from its bars (custom intervals);
   * without it the menu offers the provider's intervals only.
   */
  canAggregate?: (seconds: number) => boolean;
  /**
   * The Simulation's rule while a forecast is shown (`forecast.isTimeframeAllowed`): the
   * entries it rejects are disabled.
   */
  isTimeframeAllowed?: (seconds: number) => boolean;
  /** Controlled menu state (Quick search and a digit typed on the chart open it). */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  /**
   * Controlled search text, with `onQueryChange`: a digit or "," typed on the chart opens the
   * menu with it. Omit both to keep the text inside.
   */
  query?: string;
  onQueryChange?: (query: string) => void;
  /** Only the current interval inline (narrow toolbars). */
  collapsed?: boolean;
  size?: TimeframePickerSize;
};

/**
 * The interval control of the top toolbar: the starred intervals inline and the "Chart
 * interval" menu, as TradingView's: the edit-list pencil (hide a standard interval, delete a
 * custom one), "Search or add: 5m, 2h, 1D" and the Minutes, Hours and Days sections.
 */
export function TradingKLineChartControls({
  name,
  supportedTimeframes,
  disabled = false,
  canAggregate,
  isTimeframeAllowed,
  open,
  onOpenChange,
  query,
  onQueryChange,
  collapsed,
  size,
}: Props) {
  const settings = useChartSettings();
  const [ownQuery, setOwnQuery] = useState("");
  const search = query ?? ownQuery;
  const changeSearch = onQueryChange ?? setOwnQuery;
  const input = intervalMenuInput(settings, supportedTimeframes, {
    canAggregate,
    isTimeframeAllowed,
  });
  const { supported } = input;
  const menu = intervalMenu(input);

  function updateSettings(
    update: Partial<
      Pick<
        ChartSettings,
        | "timeframe"
        | "favoriteTimeframes"
        | "customTimeframes"
        | "hiddenTimeframes"
      >
    >
  ) {
    partialUpdateChartSettings(name, update);
    notifyChartSettingsUpdated(name);
  }

  const lists: IntervalLists = {
    favoriteTimeframes: settings.favoriteTimeframes,
    customTimeframes: settings.customTimeframes,
    hiddenTimeframes: settings.hiddenTimeframes,
  };

  const pick = (value: string) => {
    const seconds = intervalOfValue(value);
    if (seconds !== null) {
      updateSettings(pickInterval(lists, seconds, supported));
    }
  };

  if (!intervalControlShown(input)) {
    return null;
  }

  return (
    <TimeframePicker
      ariaLabel="Chart timeframe"
      disabled={disabled}
      options={menu.options}
      value={String(settings.timeframe)}
      onChange={pick}
      favorites={menu.favorites}
      onFavoritesChange={(values) =>
        updateSettings({
          favoriteTimeframes: mergeIntervalFavorites(
            settings.favoriteTimeframes,
            menu.options,
            values
          ),
        })
      }
      menuTitle="Chart interval"
      searchable
      searchPlaceholder="Search or add: 5m, 2h, 1D"
      query={search}
      onQueryChange={changeSearch}
      queryOptions={intervalQueryOptions(search, input)}
      onAdd={(value) => {
        const seconds = intervalOfValue(value);
        if (seconds !== null) {
          updateSettings({
            ...addInterval(lists, seconds, supported),
            timeframe: seconds,
          });
        }
      }}
      onRemove={(value) => {
        const seconds = intervalOfValue(value);
        if (seconds !== null) {
          updateSettings(removeInterval(lists, seconds, supported));
        }
      }}
      {...(open === undefined ? {} : { open })}
      {...(onOpenChange === undefined ? {} : { onOpenChange })}
      {...(collapsed === undefined ? {} : { collapsed })}
      {...(size === undefined ? {} : { size })}
    />
  );
}
