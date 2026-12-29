// The Settings dialog's draft: the dialog edits a copy of the stored settings, Ok writes it
// with one partial update and one undo entry, Cancel drops it.

import { useState } from "react";
import type { ColorPickerValue } from "@livtorgex/ui-kit";

import { paletteColor, themeColor } from "../display/chartColor";
import { DEFAULT_CHART_THEME, type ChartTheme } from "../display/chartTheme";
import type { ChartSettings } from "../types/client/chart";
import type { ChartColor, ChartThemeColorToken } from "../types/client/color";
import { useUndo } from "../undo/undoContext";
import type { UndoEntry } from "../undo/undoStack";
import { loadChartSettings, partialUpdateChartSettings } from "../utils/chart";
import { notifyChartSettingsUpdated } from "../utils/chartEvents";
import type { ChartSettingsAppearance } from "./settingsTemplateStorage";

/** The undo entry of Settings → Ok. */
export const SETTINGS_UNDO_LABEL = "Change chart settings";

/** The stored settings the Settings dialog writes. */
export type SettingsDialogPatch = Pick<
  ChartSettings,
  | "chartStyles"
  | "priceScale"
  | "scale"
  | "timeScale"
  | "statusLine"
  | "symbol"
  | "canvas"
  | "alerts"
  | "display"
>;

/**
 * The values of `draft` the dialog edits, over `stored`. The fields of the same objects that
 * other controls own keep their stored value: the Display rows (only "Alert lines",
 * `display.priceAlerts`, is a dialog row), the Display row "Y-axis" (`scale.visible`) and the
 * legend's collapse chevron (`statusLine.collapsed`).
 */
export function settingsDialogPatch(
  draft: ChartSettings,
  stored: ChartSettings
): SettingsDialogPatch {
  return {
    chartStyles: draft.chartStyles,
    priceScale: draft.priceScale,
    scale: { ...draft.scale, visible: stored.scale.visible },
    timeScale: draft.timeScale,
    statusLine: { ...draft.statusLine, collapsed: stored.statusLine.collapsed },
    symbol: draft.symbol,
    canvas: draft.canvas,
    alerts: draft.alerts,
    display: { ...stored.display, priceAlerts: draft.display.priceAlerts },
  };
}

/** Whether Ok would change the stored settings `stored`. */
export function settingsDialogChanged(
  draft: ChartSettings,
  stored: ChartSettings
): boolean {
  return (
    JSON.stringify(settingsDialogPatch(draft, stored)) !==
    JSON.stringify(settingsDialogPatch(stored, stored))
  );
}

/**
 * The settings a chart draws while the dialog is open (live preview): `settings` with the
 * dialog's values of `draft`; `settings` itself without a draft (closed, or Cancel).
 */
export function settingsDialogPreview(
  settings: ChartSettings,
  draft: ChartSettings | null
): ChartSettings {
  return draft === null
    ? settings
    : { ...settings, ...settingsDialogPatch(draft, settings) };
}

/** `draft` with a template's (or the defaults') appearance. */
export function withSettingsAppearance(
  draft: ChartSettings,
  appearance: ChartSettingsAppearance
): ChartSettings {
  return { ...draft, ...appearance };
}

/** Where Ok reads and writes the chart settings, and records itself for Undo. */
export type SettingsDraftStore = {
  /** The stored settings now. */
  read: () => ChartSettings;
  /**
   * One partial update of the stored settings (`partialUpdateChartSettings`), computed from
   * the stored settings at the time of the write.
   */
  write: (update: (stored: ChartSettings) => Partial<ChartSettings>) => void;
  /** Records a change on the chart's undo history. */
  push: (entry: UndoEntry) => void;
};

/**
 * Settings → Ok: writes the dialog's values of `draft` with one partial update and records
 * one undo entry that holds the previous values (Undo writes them back, Redo the draft
 * again). Nothing is written or recorded when the draft changes nothing. Returns whether the
 * settings were written.
 */
export function commitSettingsDraft(
  draft: ChartSettings,
  store: SettingsDraftStore
): boolean {
  const previous = store.read();
  if (!settingsDialogChanged(draft, previous)) {
    return false;
  }
  const apply = (values: ChartSettings) =>
    store.write((stored) => settingsDialogPatch(values, stored));
  apply(draft);
  store.push({
    label: SETTINGS_UNDO_LABEL,
    undo: () => apply(previous),
    redo: () => apply(draft),
  });
  return true;
}

const HEX_COLOR = /^#([0-9a-f]{6})$/i;
const SHORT_HEX_COLOR = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/i;
const RGB_COLOR =
  /^rgba?\(\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*[,\s]\s*(\d{1,3})\s*(?:[,/][^)]*)?\)$/i;

function channelHex(value: string): string | null {
  const channel = Number(value);
  return channel > 255 ? null : channel.toString(16).padStart(2, "0");
}

/** A CSS colour as `#rrggbb` (hex, short hex or `rgb()`); `null` for any other notation. */
function hexColor(css: string): string | null {
  const value = css.trim();
  const hex = HEX_COLOR.exec(value);
  if (hex !== null) {
    return value.toLowerCase();
  }
  const short = SHORT_HEX_COLOR.exec(value);
  if (short !== null) {
    const [, red = "", green = "", blue = ""] = short;
    return `#${red}${red}${green}${green}${blue}${blue}`.toLowerCase();
  }
  const rgb = RGB_COLOR.exec(value);
  if (rgb === null) {
    return null;
  }
  const channels = [rgb[1], rgb[2], rgb[3]].map((channel) =>
    channel === undefined ? null : channelHex(channel)
  );
  return channels.every((channel) => channel !== null)
    ? `#${channels.join("")}`
    : null;
}

/** The hex colour of a theme token: the theme's, else the kit's dark token value. */
function themeTokenHex(token: ChartThemeColorToken, theme: ChartTheme): string {
  return (
    hexColor(theme[token]) ?? hexColor(DEFAULT_CHART_THEME[token]) ?? "#000000"
  );
}

/** What the kit colour picker shows for `color`: a theme token as its hex colour in `theme`. */
export function chartColorPickerValue(
  color: ChartColor,
  theme: ChartTheme
): ColorPickerValue {
  return {
    color:
      color.kind === "palette" ? color.hex : themeTokenHex(color.token, theme),
    opacity: color.opacity,
  };
}

/**
 * The chart colour after the picker chose `picked` for `previous`. A theme colour keeps its
 * token while only its opacity changes (it still follows the theme); another colour becomes
 * the picked palette colour. A colour the picker cannot give as hex leaves `previous`.
 */
export function pickedChartColor(
  previous: ChartColor,
  picked: ColorPickerValue,
  theme: ChartTheme
): ChartColor {
  const hex = hexColor(picked.color);
  if (hex === null) {
    return previous;
  }
  const opacity = Number.isFinite(picked.opacity)
    ? Math.min(1, Math.max(0, picked.opacity))
    : previous.opacity;
  return previous.kind === "theme" &&
    hex === themeTokenHex(previous.token, theme)
    ? themeColor(previous.token, opacity)
    : paletteColor(hex, opacity);
}

/** The Settings dialog's draft and what the dialog does with it. */
export type SettingsDraft = {
  /** The edited settings; `null` while the dialog is closed. */
  draft: ChartSettings | null;
  /**
   * Counts the times the whole draft was replaced (a template, Apply defaults); fields that
   * keep their own text (number inputs) start again when it changes.
   */
  revision: number;
  /** Edits the draft; the stored settings do not change. */
  change: (update: (draft: ChartSettings) => ChartSettings) => void;
  /** Replaces the dialog's look with a template's or the defaults' appearance. */
  applyAppearance: (appearance: ChartSettingsAppearance) => void;
  /** Ok: writes the draft (one partial update, one undo entry); `false` when nothing changed. */
  commit: () => boolean;
};

type DraftSession = { draft: ChartSettings; revision: number };

/**
 * The draft of the Settings dialog of the settings stored under `name`: a copy of the stored
 * settings taken when `open` turns on, dropped when it turns off (Cancel restores, as
 * nothing was written). Ok records one entry on the chart's undo history (`UndoProvider`).
 */
export function useSettingsDraft(name: string, open: boolean): SettingsDraft {
  const { push } = useUndo();
  const [session, setSession] = useState<DraftSession | null>(null);
  if (open && session === null) {
    setSession({ draft: loadChartSettings(name), revision: 0 });
  } else if (!open && session !== null) {
    setSession(null);
  }

  const change = (update: (draft: ChartSettings) => ChartSettings) => {
    setSession((current) =>
      current === null ? null : { ...current, draft: update(current.draft) }
    );
  };

  const applyAppearance = (appearance: ChartSettingsAppearance) => {
    setSession((current) =>
      current === null
        ? null
        : {
            draft: withSettingsAppearance(current.draft, appearance),
            revision: current.revision + 1,
          }
    );
  };

  const commit = (): boolean =>
    session !== null &&
    commitSettingsDraft(session.draft, {
      read: () => loadChartSettings(name),
      write: (update) => {
        partialUpdateChartSettings(name, update);
        notifyChartSettingsUpdated(name);
      },
      push,
    });

  return {
    draft: open ? (session?.draft ?? null) : null,
    revision: session?.revision ?? 0,
    change,
    applyAppearance,
    commit,
  };
}
