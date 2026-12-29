import type { ActionMenuEntry } from "@livtorgex/ui-kit";

import type { ChartShortcutId } from "../constants/shortcuts";
import type {
  ChartPriceScale,
  ChartSettings,
  ChartSettingsScale,
} from "../types/client/chart";
import type { UndoEntry } from "../undo/undoStack";
import { loadChartSettings, partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import {
  COMPARE_PERCENT_REASON,
  PRICE_SCALE_LABELS,
  PRICE_SCALE_MODES,
  effectivePriceScale,
  togglePriceScale,
} from "./priceScale";
import { LOCK_RATIO_REASON, lockRatioApplies } from "./priceScaleRange";

/** The stored settings the price-axis menu, its hotkeys and the corner change. */
export type PriceScaleSettings = Pick<ChartSettings, "priceScale" | "scale">;

export type PriceScaleLabelKey = keyof ChartSettingsScale["labels"];
export type PriceScaleLineKey = keyof ChartSettingsScale["lines"];

/** One change of the price-scale settings. */
export type PriceScaleChange =
  | { kind: "mode"; mode: ChartPriceScale }
  | { kind: "invert"; invert: boolean }
  | { kind: "lock_ratio"; lockRatio: number | null }
  | { kind: "main_series_only"; on: boolean }
  | { kind: "position"; position: ChartSettingsScale["position"] }
  | { kind: "plus_button"; on: boolean }
  | { kind: "no_overlap"; on: boolean }
  | { kind: "label"; label: PriceScaleLabelKey; on: boolean }
  | { kind: "line"; line: PriceScaleLineKey; on: boolean };

/** `settings` after `change`. */
export function applyPriceScaleChange(
  settings: PriceScaleSettings,
  change: PriceScaleChange
): PriceScaleSettings {
  const { scale } = settings;
  switch (change.kind) {
    case "mode":
      return { ...settings, priceScale: change.mode };
    case "invert":
      return { ...settings, scale: { ...scale, invert: change.invert } };
    case "lock_ratio":
      return { ...settings, scale: { ...scale, lockRatio: change.lockRatio } };
    case "main_series_only":
      return { ...settings, scale: { ...scale, mainSeriesOnly: change.on } };
    case "position":
      return { ...settings, scale: { ...scale, position: change.position } };
    case "plus_button":
      return { ...settings, scale: { ...scale, plusButton: change.on } };
    case "no_overlap":
      return { ...settings, scale: { ...scale, noOverlap: change.on } };
    case "label":
      return {
        ...settings,
        scale: {
          ...scale,
          labels: { ...scale.labels, [change.label]: change.on },
        },
      };
    case "line":
      return {
        ...settings,
        scale: {
          ...scale,
          lines: { ...scale.lines, [change.line]: change.on },
        },
      };
  }
}

/** The change that puts back what `change` changed in `before`. */
export function revertPriceScaleChange(
  before: PriceScaleSettings,
  change: PriceScaleChange
): PriceScaleChange {
  const { scale } = before;
  switch (change.kind) {
    case "mode":
      return { kind: "mode", mode: before.priceScale };
    case "invert":
      return { kind: "invert", invert: scale.invert };
    case "lock_ratio":
      return { kind: "lock_ratio", lockRatio: scale.lockRatio };
    case "main_series_only":
      return { kind: "main_series_only", on: scale.mainSeriesOnly };
    case "position":
      return { kind: "position", position: scale.position };
    case "plus_button":
      return { kind: "plus_button", on: scale.plusButton };
    case "no_overlap":
      return { kind: "no_overlap", on: scale.noOverlap };
    case "label":
      return {
        kind: "label",
        label: change.label,
        on: scale.labels[change.label],
      };
    case "line":
      return { kind: "line", line: change.line, on: scale.lines[change.line] };
  }
}

/**
 * Label of the undo entry of the scale mode changes Regular, Percent, Indexed and Log
 * (unverified).
 */
export const SCALE_MODE_UNDO_LABEL = "Change scale mode";

/** Label of the undo entry of Invert scale (unverified). */
export const INVERT_SCALE_UNDO_LABEL = "Invert scale";

/**
 * The undo label of a change, or `null` for the changes that are not undone: TradingView
 * undoes the scale modes and Invert (Auto is undone by `usePriceScaleAuto`).
 */
export function priceScaleUndoLabel(change: PriceScaleChange): string | null {
  switch (change.kind) {
    case "mode":
      return SCALE_MODE_UNDO_LABEL;
    case "invert":
      return INVERT_SCALE_UNDO_LABEL;
    case "lock_ratio":
    case "main_series_only":
    case "position":
    case "plus_button":
    case "no_overlap":
    case "label":
    case "line":
      return null;
  }
}

/** Where a chart's price-scale settings are read and written. */
export type PriceScaleStore = {
  read: () => PriceScaleSettings;
  write: (settings: PriceScaleSettings) => void;
};

/** The price-scale settings stored under the settings name `name`. */
export function chartPriceScaleStore(name: string): PriceScaleStore {
  return {
    read: () => {
      const { priceScale, scale } = loadChartSettings(name);
      return { priceScale, scale };
    },
    write: ({ priceScale, scale }) => {
      partialUpdateChartSettings(name, { priceScale, scale });
      notifyChartSettingsUpdated(name);
    },
  };
}

function sameSettings(a: PriceScaleSettings, b: PriceScaleSettings): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/**
 * Applies `change` to the stored settings. A real change of a scale mode or of Invert is one
 * undo entry; Undo and Redo change only that field, so later changes of other fields stay.
 * Returns whether the settings changed.
 */
export function changePriceScale(
  store: PriceScaleStore,
  change: PriceScaleChange,
  push: (entry: UndoEntry) => void
): boolean {
  const before = store.read();
  const after = applyPriceScaleChange(before, change);
  if (sameSettings(before, after)) {
    return false;
  }
  store.write(after);
  const label = priceScaleUndoLabel(change);
  if (label !== null) {
    const revert = revertPriceScaleChange(before, change);
    push({
      label,
      undo: () => store.write(applyPriceScaleChange(store.read(), revert)),
      redo: () => store.write(applyPriceScaleChange(store.read(), change)),
    });
  }
  return true;
}

/** What a price-scale hotkey does. */
export type PriceScaleHotkey = "invert" | "percent" | "log";

/** The price-scale hotkeys (TradingView: Alt+I, Alt+P, Alt+L). */
export const PRICE_SCALE_HOTKEYS: readonly PriceScaleHotkey[] = [
  "invert",
  "percent",
  "log",
];

/** The price-scale hotkey of a chart shortcut id (`resolveShortcut`), or `null` for another one. */
export function priceScaleHotkeyOf(id: string): PriceScaleHotkey | null {
  return (
    PRICE_SCALE_HOTKEYS.find(
      (hotkey) => priceScaleHotkeyShortcut(hotkey) === id
    ) ?? null
  );
}

/** The chart shortcut of a price-scale hotkey. */
export function priceScaleHotkeyShortcut(
  hotkey: PriceScaleHotkey
): ChartShortcutId {
  switch (hotkey) {
    case "invert":
      return "invert_scale";
    case "percent":
      return "percent_scale";
    case "log":
      return "log_scale";
  }
}

/**
 * The change a price-scale hotkey makes: Alt+I toggles Invert, Alt+P Percent ↔ Regular, Alt+L
 * Logarithmic ↔ Regular. A same-% compare keeps Percent, so Alt+P and Alt+L do nothing then.
 */
export function priceScaleHotkeyChange(
  hotkey: PriceScaleHotkey,
  settings: PriceScaleSettings,
  compareActive: boolean
): PriceScaleChange | null {
  switch (hotkey) {
    case "invert":
      return { kind: "invert", invert: !settings.scale.invert };
    case "percent":
      return compareActive
        ? null
        : {
            kind: "mode",
            mode: togglePriceScale(settings.priceScale, "percent"),
          };
    case "log":
      return compareActive
        ? null
        : { kind: "mode", mode: togglePriceScale(settings.priceScale, "log") };
  }
}

/**
 * Why Symbol previous day close cannot be shown on daily and longer intervals, as TradingView
 * words it.
 */
export const PREVIOUS_CLOSE_REASON = "Not available on 1D and longer intervals";

/** Why the pre/post/night market rows are disabled: no extended-hours data. */
export const EXTENDED_HOURS_REASON = "No extended-hours data";

/** Why Bid and ask cannot be shown: the chart has no order-book feed. */
export const BID_ASK_REASON = "No order book data on this chart";

/** The shortest interval (seconds) on which the previous day close is not offered. */
export const PREVIOUS_CLOSE_MAX_TIMEFRAME = 86_400;

/** The menu's view of the chart. */
export type PriceScaleMenuState = {
  settings: PriceScaleSettings;
  /** A same-% compare forces Percent. */
  compareActive: boolean;
  /** Auto of the price axis (`usePriceScaleAuto`). */
  auto: boolean;
  /** The ratio the Lock row shows: the stored lock, else the axis' current ratio. */
  ratio: number | null;
  /** Y axes with a scale on the candle pane; Merge all scales into one shows from two on. */
  axisCount: number;
  /** Interval of the chart, seconds. */
  timeframe: number;
  /** The chart has an order-book feed (bid and ask prices). */
  bidAskAvailable: boolean;
  /** Why the countdown cannot be shown on this chart (`null` when it can). */
  countdownReason: string | null;
  /** The keys of a shortcut as the rows show them ("Alt+I"). */
  shortcut: (id: ChartShortcutId) => string | undefined;
};

/** What the menu's rows do. */
export type PriceScaleMenuActions = {
  change: (change: PriceScaleChange) => void;
  setAuto: (on: boolean) => void;
  /** Merge all scales into one (compare `new_scale` axes); the row needs it. */
  onMergeScales?: () => void;
  /** More settings… (Settings on Scales and lines); the row needs it. */
  onMoreSettings?: () => void;
};

/** A lock ratio as the menu writes it: four significant digits (TradingView "0.9470"). */
export function formatLockRatio(ratio: number): string {
  if (!(ratio > 0) || !Number.isFinite(ratio)) {
    return "";
  }
  const decimals = Math.min(12, Math.max(4, 3 - Math.floor(Math.log10(ratio))));
  return ratio.toFixed(decimals);
}

function labelRow(
  state: PriceScaleMenuState,
  actions: PriceScaleMenuActions,
  label: PriceScaleLabelKey,
  text: string,
  disabledReason: string | null = null
): ActionMenuEntry {
  return {
    kind: "checkbox",
    id: `label_${label}`,
    label: text,
    keepOpen: true,
    checked: disabledReason === null && state.settings.scale.labels[label],
    disabled: disabledReason !== null,
    description: disabledReason ?? undefined,
    onCheckedChange: (on) => actions.change({ kind: "label", label, on }),
  };
}

function lineRow(
  state: PriceScaleMenuState,
  actions: PriceScaleMenuActions,
  line: PriceScaleLineKey,
  text: string,
  disabledReason: string | null = null
): ActionMenuEntry {
  return {
    kind: "checkbox",
    id: `line_${line}`,
    label: text,
    keepOpen: true,
    checked: disabledReason === null && state.settings.scale.lines[line],
    disabled: disabledReason !== null,
    description: disabledReason ?? undefined,
    onCheckedChange: (on) => actions.change({ kind: "line", line, on }),
  };
}

function extendedHoursRow(id: string, text: string): ActionMenuEntry {
  return {
    kind: "checkbox",
    id,
    label: text,
    checked: false,
    disabled: true,
    description: EXTENDED_HOURS_REASON,
    onCheckedChange: () => {},
  };
}

/** The Labels submenu, in TradingView's order. */
export function priceScaleLabelItems(
  state: PriceScaleMenuState,
  actions: PriceScaleMenuActions
): ActionMenuEntry[] {
  const previousClose =
    state.timeframe >= PREVIOUS_CLOSE_MAX_TIMEFRAME
      ? PREVIOUS_CLOSE_REASON
      : null;
  const bidAsk = state.bidAskAvailable ? null : BID_ASK_REASON;
  return [
    labelRow(state, actions, "symbolName", "Symbol name label"),
    labelRow(state, actions, "lastPrice", "Symbol last price label"),
    labelRow(
      state,
      actions,
      "prevDayClose",
      "Symbol previous day close price label",
      previousClose
    ),
    extendedHoursRow(
      "label_extended_hours",
      "Pre/post/night market price label"
    ),
    labelRow(state, actions, "highLow", "High and low price labels"),
    labelRow(state, actions, "bidAsk", "Bid and ask labels", bidAsk),
    labelRow(
      state,
      actions,
      "indicatorNames",
      "Indicators and financials name labels"
    ),
    labelRow(
      state,
      actions,
      "indicatorValues",
      "Indicators and financials value labels"
    ),
    labelRow(
      state,
      actions,
      "countdown",
      "Countdown to bar close",
      state.countdownReason
    ),
    { kind: "separator", id: "labels_separator" },
    {
      kind: "checkbox",
      id: "no_overlap",
      label: "No overlapping labels",
      keepOpen: true,
      checked: state.settings.scale.noOverlap,
      onCheckedChange: (on) => actions.change({ kind: "no_overlap", on }),
    },
  ];
}

/** The Lines submenu, in TradingView's order. */
export function priceScaleLineItems(
  state: PriceScaleMenuState,
  actions: PriceScaleMenuActions
): ActionMenuEntry[] {
  const previousClose =
    state.timeframe >= PREVIOUS_CLOSE_MAX_TIMEFRAME
      ? PREVIOUS_CLOSE_REASON
      : null;
  return [
    lineRow(state, actions, "price", "Price line"),
    lineRow(
      state,
      actions,
      "prevDayClose",
      "Previous day close price line",
      previousClose
    ),
    extendedHoursRow("line_extended_hours", "Pre/post/night market price line"),
    lineRow(state, actions, "highLow", "High and low price lines"),
    lineRow(
      state,
      actions,
      "bidAsk",
      "Bid and ask lines",
      state.bidAskAvailable ? null : BID_ASK_REASON
    ),
  ];
}

/**
 * The price-axis menu of the candle pane, in TradingView's order: Auto, Lock price to
 * bar ratio, Scale price chart only, Invert scale; the scale modes; Move scale (and Merge all
 * scales into one with two or more axes); Labels, Lines, Plus button; More settings…. A same-%
 * compare forces Percent: the other modes are disabled with the reason.
 */
export function priceScaleMenuItems(
  state: PriceScaleMenuState,
  actions: PriceScaleMenuActions
): ActionMenuEntry[] {
  const { settings, compareActive } = state;
  const { scale } = settings;
  const mode = effectivePriceScale(settings.priceScale, compareActive);
  const lockApplies = lockRatioApplies(mode);
  const locked = lockApplies && scale.lockRatio !== null;
  const shownRatio = scale.lockRatio ?? state.ratio;
  const lockReason = lockApplies ? null : LOCK_RATIO_REASON;

  const entries: ActionMenuEntry[] = [
    {
      kind: "checkbox",
      id: "auto",
      label: "Auto (fits data to screen)",
      checked: state.auto && !locked,
      onCheckedChange: (on) => {
        if (on && scale.lockRatio !== null) {
          actions.change({ kind: "lock_ratio", lockRatio: null });
        }
        actions.setAuto(on);
      },
    },
    {
      kind: "checkbox",
      id: "lock_ratio",
      label: "Lock price to bar ratio",
      checked: locked,
      disabled: lockReason !== null || (!locked && state.ratio === null),
      description:
        lockReason ??
        (shownRatio === null ? undefined : formatLockRatio(shownRatio)),
      onCheckedChange: (on) =>
        actions.change({
          kind: "lock_ratio",
          lockRatio: on ? state.ratio : null,
        }),
    },
    {
      kind: "checkbox",
      id: "main_series_only",
      label: "Scale price chart only",
      checked: scale.mainSeriesOnly,
      onCheckedChange: (on) => actions.change({ kind: "main_series_only", on }),
    },
    {
      kind: "checkbox",
      id: "invert",
      label: "Invert scale",
      shortcut: state.shortcut("invert_scale"),
      checked: scale.invert,
      onCheckedChange: (invert) => actions.change({ kind: "invert", invert }),
    },
    { kind: "separator", id: "modes_separator" },
    ...PRICE_SCALE_MODES.map(
      (item): ActionMenuEntry => ({
        kind: "radio",
        id: `mode_${item}`,
        label: PRICE_SCALE_LABELS[item],
        shortcut:
          item === "percent"
            ? state.shortcut("percent_scale")
            : item === "log"
              ? state.shortcut("log_scale")
              : undefined,
        checked: item === mode,
        disabled: compareActive && item !== "percent",
        description:
          compareActive && item !== "percent"
            ? COMPARE_PERCENT_REASON
            : undefined,
        onSelect: () => actions.change({ kind: "mode", mode: item }),
      })
    ),
    { kind: "separator", id: "position_separator" },
    {
      kind: "action",
      id: "move_scale",
      label:
        scale.position === "right"
          ? "Move scale to left"
          : "Move scale to right",
      onSelect: () =>
        actions.change({
          kind: "position",
          position: scale.position === "right" ? "left" : "right",
        }),
    },
  ];
  const { onMergeScales, onMoreSettings } = actions;
  if (state.axisCount > 1 && onMergeScales !== undefined) {
    entries.push({
      kind: "action",
      id: "merge_scales",
      label: "Merge all scales into one",
      onSelect: onMergeScales,
    });
  }
  entries.push(
    { kind: "separator", id: "labels_lines_separator" },
    {
      kind: "submenu",
      id: "labels",
      label: "Labels",
      items: priceScaleLabelItems(state, actions),
    },
    {
      kind: "submenu",
      id: "lines",
      label: "Lines",
      items: priceScaleLineItems(state, actions),
    },
    {
      kind: "checkbox",
      id: "plus_button",
      label: "Plus button",
      checked: scale.plusButton,
      onCheckedChange: (on) => actions.change({ kind: "plus_button", on }),
    }
  );
  if (onMoreSettings !== undefined) {
    entries.push(
      { kind: "separator", id: "settings_separator" },
      {
        kind: "action",
        id: "more_settings",
        label: "More settings…",
        onSelect: onMoreSettings,
      }
    );
  }
  return entries;
}

/** The menu of a sub-pane's price axis: Auto, Invert scale, Move scale, More settings…. */
export function paneScaleMenuItems(
  state: {
    auto: boolean;
    inverted: boolean;
    position: ChartSettingsScale["position"];
  },
  actions: {
    setAuto: (on: boolean) => void;
    setInverted: (on: boolean) => void;
    change: (change: PriceScaleChange) => void;
    onMoreSettings?: () => void;
  }
): ActionMenuEntry[] {
  const entries: ActionMenuEntry[] = [
    {
      kind: "checkbox",
      id: "auto",
      label: "Auto (fits data to screen)",
      checked: state.auto,
      onCheckedChange: actions.setAuto,
    },
    {
      kind: "checkbox",
      id: "invert",
      label: "Invert scale",
      checked: state.inverted,
      onCheckedChange: actions.setInverted,
    },
    { kind: "separator", id: "position_separator" },
    {
      kind: "action",
      id: "move_scale",
      label:
        state.position === "right"
          ? "Move scale to left"
          : "Move scale to right",
      onSelect: () =>
        actions.change({
          kind: "position",
          position: state.position === "right" ? "left" : "right",
        }),
    },
  ];
  const { onMoreSettings } = actions;
  if (onMoreSettings !== undefined) {
    entries.push(
      { kind: "separator", id: "settings_separator" },
      {
        kind: "action",
        id: "more_settings",
        label: "More settings…",
        onSelect: onMoreSettings,
      }
    );
  }
  return entries;
}
