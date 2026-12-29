import { createElement, type ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { AlarmClockPlus, RotateCcw, Settings, Trash2 } from "lucide-react";
import type { PaneState } from "klinecharts";
import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { ChartShortcutId } from "../constants/shortcuts";
import type { PnlSeriesSettingsEntry } from "../context/pnlSeriesSettings";
import {
  removeObjectsLabel,
  type DrawingSelection,
} from "../drawings/drawingController";
import {
  transientMenuItems,
  type TransientDrawingAction,
  type TransientDrawingRegistration,
} from "../drawings/transientDrawings";
import type {
  CopiedIndicator,
  IndicatorOperations,
} from "../indicators/indicatorOperations";
import type { IndicatorMenuHandlers } from "../legend/LegendRowActions";
import { legendRowActions } from "../legend/legendValues";
import type { ChartIndicatorPin } from "../types/client/chart";
import type { KLineChartNotice } from "../types/client/notice";

/** Notice of Copy price that worked. */
export const PRICE_COPIED = "Price copied";
/** Notice of Copy price that failed. */
export const PRICE_NOT_COPIED = "Could not copy the price";

function icon(Icon: LucideIcon): ReactNode {
  return createElement(Icon, { className: "h-4 w-4", "aria-hidden": true });
}

/** `groups` joined by separators; empty groups are left out. */
function withSeparators(
  groups: readonly (readonly ActionMenuEntry[])[]
): ActionMenuEntry[] {
  const entries: ActionMenuEntry[] = [];
  groups
    .filter((group) => group.length > 0)
    .forEach((group, index) => {
      if (index > 0) {
        entries.push({ kind: "separator", id: `separator_${index}` });
      }
      entries.push(...group);
    });
  return entries;
}

// ---------------------------------------------------------------------------------------------
// Chart menu
// ---------------------------------------------------------------------------------------------

/** What the chart menu (right-click on a pane's drawing area) shows. */
export type ChartMenuState = {
  /**
   * The price at the pointer as the price axis writes it; `null` off the price pane, where
   * there is no Copy price and no alert row.
   */
  priceText: string | null;
  /** The chart clipboard holds drawings or an indicator: Paste can run. */
  pasteAvailable: boolean;
  /** Lock vertical cursor line by time is on. */
  cursorLocked: boolean;
  /** The pointer is at a bar time (bars are loaded): the line can be locked there. */
  cursorLockAvailable: boolean;
  /** Stored indicators of the chart ("Remove N indicators"). */
  indicatorCount: number;
  /** The drawings Remove drawings removes now ("Remove N drawings"). */
  drawingCount: number;
  /** The keys of a shortcut as the rows show them ("Alt+R"). */
  shortcut: (id: ChartShortcutId) => string | undefined;
};

/** What the chart menu's rows do. */
export type ChartMenuActions = {
  resetView: () => void;
  copyPrice: () => void;
  paste: () => void;
  /** Add alert at {price}… (the app's `onCreateAlert`); without it there is no row. */
  createAlert?: () => void;
  /** Locks the vertical cursor line at the pointer's time (`true`) or unlocks it. */
  setCursorLocked: (locked: boolean) => void;
  tableView: () => void;
  removeIndicators: () => void;
  removeDrawings: () => void;
  /** Settings… (the Settings dialog); without it there is no row. */
  settings?: () => void;
};

/**
 * The chart menu, in TradingView's order: Reset chart view; Copy price, Paste; Add
 * alert; Lock vertical cursor line by time; Table view; Remove N indicators,
 * Remove N drawings; Settings…. The alert row needs `createAlert`; the remove rows show while
 * their count is above 0; Paste is disabled while the chart clipboard is empty. Buy, Sell and
 * Add order are the broker panel's and are not built.
 */
export function chartContextMenuItems(
  state: ChartMenuState,
  actions: ChartMenuActions
): ActionMenuEntry[] {
  const { priceText, shortcut } = state;
  const reset: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "reset_view",
      label: "Reset chart view",
      icon: icon(RotateCcw),
      shortcut: shortcut("reset_view"),
      onSelect: actions.resetView,
    },
  ];
  const clipboard: ActionMenuEntry[] = [];
  if (priceText !== null) {
    clipboard.push({
      kind: "action",
      id: "copy_price",
      label: `Copy price ${priceText}`,
      onSelect: actions.copyPrice,
    });
  }
  clipboard.push({
    kind: "action",
    id: "paste",
    label: "Paste",
    shortcut: shortcut("paste_object"),
    disabled: !state.pasteAvailable,
    onSelect: actions.paste,
  });
  const alert: ActionMenuEntry[] = [];
  const { createAlert } = actions;
  if (createAlert !== undefined && priceText !== null) {
    alert.push({
      kind: "action",
      id: "add_alert",
      label: `Add alert at ${priceText}…`,
      icon: icon(AlarmClockPlus),
      shortcut: shortcut("create_alert"),
      onSelect: createAlert,
    });
  }
  const cursor: ActionMenuEntry[] = [
    {
      kind: "checkbox",
      id: "lock_cursor_line",
      label: "Lock vertical cursor line by time",
      checked: state.cursorLocked,
      disabled: !state.cursorLocked && !state.cursorLockAvailable,
      onCheckedChange: actions.setCursorLocked,
    },
  ];
  const views: ActionMenuEntry[] = [
    {
      kind: "action",
      id: "table_view",
      label: "Table view",
      onSelect: actions.tableView,
    },
  ];
  const remove: ActionMenuEntry[] = [];
  if (state.indicatorCount > 0) {
    remove.push({
      kind: "action",
      id: "remove_indicators",
      label: removeObjectsLabel(
        "indicators",
        state.drawingCount,
        state.indicatorCount
      ),
      icon: icon(Trash2),
      onSelect: actions.removeIndicators,
    });
  }
  if (state.drawingCount > 0) {
    remove.push({
      kind: "action",
      id: "remove_drawings",
      label: removeObjectsLabel(
        "drawings",
        state.drawingCount,
        state.indicatorCount
      ),
      icon: icon(Trash2),
      onSelect: actions.removeDrawings,
    });
  }
  const settings: ActionMenuEntry[] = [];
  if (actions.settings !== undefined) {
    settings.push({
      kind: "action",
      id: "settings",
      label: "Settings…",
      icon: icon(Settings),
      onSelect: actions.settings,
    });
  }
  return withSeparators([
    reset,
    clipboard,
    alert,
    cursor,
    views,
    remove,
    settings,
  ]);
}

/**
 * Copy price: writes `text` with `write` (the system clipboard) and tells the app how it went
 * ("Price copied" / "Could not copy the price"); the chart shows no message itself.
 */
export function copyPrice(
  text: string,
  write: (text: string) => Promise<void>,
  onNotice?: (notice: KLineChartNotice) => void
): Promise<void> {
  return Promise.resolve()
    .then(() => write(text))
    .then(
      () => onNotice?.({ kind: "done", message: PRICE_COPIED }),
      (reason: Error | string | null | undefined) =>
        onNotice?.({
          kind: "failed",
          message: PRICE_NOT_COPIED,
          error:
            reason instanceof Error
              ? reason.message
              : typeof reason === "string"
                ? reason
                : null,
        })
    );
}

/** The price Copy price writes: plain digits at the symbol's precision, as the axis shows it. */
export function copiedPriceText(price: number, precision: number): string {
  return price.toFixed(Math.max(0, Math.round(precision)));
}

// ---------------------------------------------------------------------------------------------
// Drawings
// ---------------------------------------------------------------------------------------------

/**
 * The stored drawings a right-click on drawing `id` is for: the selection when it holds the
 * drawing (several selected drawings share one menu), else that drawing alone.
 */
export function storedDrawingMenuIds(
  id: string,
  selection: DrawingSelection | null
): readonly string[] {
  return selection?.kind === "stored" && selection.ids.includes(id)
    ? selection.ids
    : [id];
}

/** What a transient drawing's rows do. */
export type TransientDrawingMenuActions = {
  settings: () => void;
  remove: () => void;
};

/** A row of a transient drawing's owner, disabled with its reason while it cannot run. */
function transientActionEntry(action: TransientDrawingAction): ActionMenuEntry {
  return {
    kind: "action",
    id: action.id,
    label: action.label,
    icon: icon(action.icon),
    disabled: action.disabledReason !== null,
    description: action.disabledReason ?? undefined,
    onSelect: action.onSelect,
  };
}

/**
 * The menu of a transient drawing (the Simulation forecast path): only the rows its
 * registration offers, Settings… and Remove, with its owner's rows between them (the path's
 * Continue drawing, Add point or Remove point, read now). Clone, Copy, Template, Sync, Lock,
 * Hide and Visual order never apply to it.
 */
export function transientDrawingMenuItems(
  registration: Pick<TransientDrawingRegistration, "menuItems" | "menuActions">,
  actions: TransientDrawingMenuActions,
  removeShortcut?: string
): ActionMenuEntry[] {
  const rows = transientMenuItems(registration);
  const entries: ActionMenuEntry[] = [];
  if (rows.includes("settings")) {
    entries.push({
      kind: "action",
      id: "settings",
      label: "Settings…",
      icon: icon(Settings),
      onSelect: actions.settings,
    });
  }
  (registration.menuActions?.() ?? []).forEach((action) =>
    entries.push(transientActionEntry(action))
  );
  if (rows.includes("remove")) {
    entries.push({
      kind: "action",
      id: "remove",
      label: "Remove",
      icon: icon(Trash2),
      tone: "danger",
      shortcut: removeShortcut,
      onSelect: actions.remove,
    });
  }
  return entries;
}

// ---------------------------------------------------------------------------------------------
// Indicator series
// ---------------------------------------------------------------------------------------------

/** The indicator a right-click on its line, bar or dot is on. */
export type SeriesMenuInput = {
  indicatorId: string;
  /** A stored indicator, or a PnL series the app adds. */
  kind: "saved" | "series";
  paneId: string;
  hidden: boolean;
  /** The Pin to scale choice that is checked (`checkedIndicatorPin` of the stored pin). */
  pin: ChartIndicatorPin;
  paneState: PaneState;
  /** Lock indicators is on: no Settings and no Remove. */
  locked: boolean;
  /** The PnL series entry (its settings dialog, a "Bot PnL" line's pane); `undefined` for others. */
  seriesEntry: PnlSeriesSettingsEntry | undefined;
};

/** What the series menu runs: the chart's indicator operations and the app's callbacks. */
export type SeriesMenuActions = {
  operations: Pick<
    IndicatorOperations,
    | "moveToPane"
    | "pinToScale"
    | "setVisualOrder"
    | "copy"
    | "setPaneState"
    | "setHidden"
    | "remove"
  >;
  onIndicatorSettings?: (indicatorId: string) => void;
  onRemoveSeries?: (indicatorId: string) => void;
  onCopyIndicator?: (copied: CopiedIndicator) => void;
};

/**
 * The handlers of the legend row's More items for a right-click on the series:
 * the same rows the legend offers, with the same rules (`legendRowActions`): Lock indicators
 * removes Settings and Remove, a series without a settings dialog has no Settings, Remove of a
 * PnL series goes to the app.
 */
export function seriesMenuHandlers(
  input: SeriesMenuInput,
  actions: SeriesMenuActions
): IndicatorMenuHandlers {
  const { indicatorId: id, kind, seriesEntry } = input;
  const { operations, onIndicatorSettings, onRemoveSeries, onCopyIndicator } =
    actions;
  const allowed = legendRowActions(kind, {
    locked: input.locked,
    seriesSettings: seriesEntry !== undefined,
    seriesRemovable: onRemoveSeries !== undefined,
  });
  const onRemove = (() => {
    if (!allowed.remove) {
      return null;
    }
    if (kind === "saved") {
      return () => {
        operations.remove([id]);
      };
    }
    return onRemoveSeries === undefined ? null : () => onRemoveSeries(id);
  })();
  return {
    onMoveTo: (move) => {
      operations.moveToPane(id, move);
    },
    botPnlPane:
      seriesEntry?.kind === "report"
        ? { pane: seriesEntry.pane, onChange: seriesEntry.onPaneChange }
        : null,
    pin: input.pin,
    onPin: (pin) => {
      operations.pinToScale(id, pin);
    },
    onVisualOrder: (order) => {
      operations.setVisualOrder(id, order);
    },
    onCopy:
      onCopyIndicator === undefined
        ? null
        : () => {
            const copied = operations.copy(id);
            if (copied !== null) {
              onCopyIndicator(copied);
            }
          },
    paneState: input.paneState,
    onPaneState: (state) => operations.setPaneState(input.paneId, state),
    onSettings:
      allowed.settings && onIndicatorSettings !== undefined
        ? () => onIndicatorSettings(id)
        : null,
    hidden: input.hidden,
    onToggleHidden: () => {
      operations.setHidden(id, !input.hidden);
    },
    onRemove,
  };
}
