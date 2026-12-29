import { createElement, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { RotateCcw, Settings } from "lucide-react";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import { sessionBreaksAvailable } from "../navigation/timeScaleActions";
import type { TimeZoneOption } from "../navigation/timeZones";

/** Why Session breaks cannot be shown: daily and longer bars have no session inside them. */
export const SESSION_BREAKS_REASON = "Not available on 1D and longer intervals";

/** What the time-axis menu shows. */
export type TimeAxisMenuState = {
  /** The chart's interval, seconds. */
  timeframe: number;
  /** `timeScale.sessionBreaks`. */
  sessionBreaks: boolean;
  /** The time zones of the menu (the clock's list, `timeZoneOptions`). */
  zones: readonly TimeZoneOption[];
  /** The zone of `zones` that stands for the chart's time zone; `null` when none does. */
  selectedZone: string | null;
  /** The keys of Reset time scale as the row shows them ("Ctrl+Alt+Q"). */
  resetShortcut?: string;
};

/** What the time-axis menu's rows do. */
export type TimeAxisMenuActions = {
  resetTimeScale: () => void;
  setTimeZone: (zone: string) => void;
  setSessionBreaks: (on: boolean) => void;
  /** More settings…: Settings on Scales and lines; without it there is no row. */
  moreSettings?: () => void;
};

function icon(Icon: LucideIcon): ReactNode {
  return createElement(Icon, { className: "h-4 w-4", "aria-hidden": true });
}

/**
 * The time-axis menu (right-click on the time axis), in TradingView's order: Reset time
 * scale, Time zone ›, Session breaks (off on 1D and above, with the reason), More settings….
 */
export function timeAxisMenuItems(
  state: TimeAxisMenuState,
  actions: TimeAxisMenuActions
): ActionMenuEntry[] {
  const breaksAvailable = sessionBreaksAvailable(state.timeframe);
  const entries: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "reset_time_scale",
      label: "Reset time scale",
      icon: icon(RotateCcw),
      shortcut: state.resetShortcut,
      onSelect: actions.resetTimeScale,
    },
    { kind: "separator", id: "zone_separator" },
    {
      kind: "submenu",
      id: "time_zone",
      label: "Time zone",
      items: state.zones.map(
        ({ zone, label }): ActionMenuEntry => ({
          kind: "radio",
          id: `time_zone_${zone}`,
          label,
          checked: zone === state.selectedZone,
          onSelect: () => actions.setTimeZone(zone),
        })
      ),
    },
    {
      kind: "checkbox",
      id: "session_breaks",
      label: "Session breaks",
      checked: breaksAvailable && state.sessionBreaks,
      disabled: !breaksAvailable,
      description: breaksAvailable ? undefined : SESSION_BREAKS_REASON,
      onCheckedChange: actions.setSessionBreaks,
    },
  ];
  const { moreSettings } = actions;
  if (moreSettings !== undefined) {
    entries.push(
      { kind: "separator", id: "settings_separator" },
      {
        kind: "action",
        id: "more_settings",
        label: "More settings…",
        icon: icon(Settings),
        onSelect: moreSettings,
      }
    );
  }
  return entries;
}
