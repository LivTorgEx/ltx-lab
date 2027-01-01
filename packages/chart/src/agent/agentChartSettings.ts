import { changeCompare } from "../compare/compareModes";
import { MAX_CHART_COMPARES } from "../compare/compareSettings";
import { compareDialogOptions } from "../compare/compareSymbols";
import {
  addInterval,
  intervalLabel,
  intervalMenu,
  intervalMenuInput,
  intervalQueryOptions,
  intervalValue,
  isChartInterval,
  pickInterval,
} from "../components/intervalMenuOptions";
import { changeChartType, chartTypeMenuRows } from "../display/chartType";
import type { DrawingSession } from "../drawings/drawingSessionContext";
import {
  DEFAULT_SETTINGS_APPEARANCE,
  SETTINGS_TEMPLATE_SAVED,
  settingsAppearance,
  withSettingsTemplate,
  type SettingsTemplatesState,
} from "../settings/settingsTemplateStorage";
import {
  commitSettingsDraft,
  settingsDialogPatch,
  withSettingsAppearance,
} from "../settings/useSettingsDraft";
import type { ChartSettings } from "../types/client/chart";
import { jsonObject, type JsonObject } from "../types/client/json";
import type { KLineChartNotice } from "../types/client/notice";
import type { SymbolType } from "../types/client/symbol";
import type { UndoEntry } from "../undo/undoStack";
import { parseChartSettings } from "../utils/chart";
import { jsonHolds, mergedJson, toJson } from "./agentJson";
import { commandDone, commandFailed } from "./chartCommandResult";
import type {
  AgentChartSettingsOp,
  AgentCompareChange,
  ChartAgentFeatures,
  ChartCommandDone,
  ChartCommandResult,
} from "./chartCommandTypes";

/** Where the settings commands read and write the chart settings, and record their undo. */
export type AgentSettingsStore = {
  /** The stored settings now. */
  read: () => ChartSettings;
  /** One partial update of the stored settings, computed from them at the time of the write. */
  write: (update: (stored: ChartSettings) => Partial<ChartSettings>) => void;
  push: (entry: UndoEntry) => void;
};

/** What the settings commands read of the chart now. */
export type AgentSettingsContext = {
  store: AgentSettingsStore;
  features: ChartAgentFeatures;
  /**
   * The interval menu's lists: the source's intervals, whether bars of an interval can be
   * built, and the Simulation's rule. `null` while a backtest replay locks the interval.
   */
  intervals: {
    supported: readonly number[];
    canAggregate: (seconds: number) => boolean;
    isTimeframeAllowed: ((seconds: number) => boolean) | undefined;
  } | null;
  /** The symbol's price tick size (`null`: none) and whether a bar replay is on. */
  chartTypes: { priceTickSize: number | null; replay: boolean };
  /** The Magnets button's calls; `null` while the chart has no saved drawings. */
  drawings: Pick<
    DrawingSession,
    "drawingsEnabled" | "setMagnet" | "setMagnetChoice"
  > | null;
  /** The saved settings templates every chart shares. */
  templates: SettingsTemplatesState;
  /** The Compare dialog's symbols and the chart's own exact key. */
  compare: {
    symbols: readonly SymbolType[];
    chartSymbolKey: string;
    /** Puts an added symbol first in the recent compares (the dialog's Favorites). */
    remember: (symbolKey: string) => void;
  };
  onNotice?: (notice: KLineChartNotice) => void;
};

/** Longest settings template name, as "Save as…" takes it. */
const MAX_TEMPLATE_NAME_LENGTH = 64;

/** The top-level settings the Settings dialog writes (`display` only its Alert lines row). */
const DIALOG_KEYS: ReadonlySet<string> = new Set([
  "chartStyles",
  "priceScale",
  "scale",
  "timeScale",
  "statusLine",
  "symbol",
  "canvas",
  "alerts",
  "display",
]);

/** Whether the patch names only the Settings dialog's own values. */
function dialogPatchKeys(patch: JsonObject): boolean {
  return Object.entries(patch).every(([key, value]) => {
    if (!DIALOG_KEYS.has(key)) {
      return false;
    }
    if (key !== "display") {
      return true;
    }
    const display = jsonObject(value);
    return (
      display !== null &&
      Object.keys(display).every((name) => name === "priceAlerts")
    );
  });
}

/**
 * The dialog's draft with `patch` over the stored settings, decoded as stored settings are;
 * `null` when the patch names a value outside the dialog or one the settings refuse (an
 * unknown key, a value out of range).
 */
export function settingsDialogDraft(
  stored: ChartSettings,
  patch: JsonObject
): ChartSettings | null {
  if (!dialogPatchKeys(patch)) {
    return null;
  }
  const draft = parseChartSettings(
    JSON.stringify(mergedJson(toJson(stored), patch))
  );
  const written = { ...stored, ...settingsDialogPatch(draft, stored) };
  return jsonHolds(toJson(written), patch) ? draft : null;
}

/** The interval menu: pick a listed interval, or add one its bars can build. */
function changeTimeframe(
  context: AgentSettingsContext,
  seconds: number
): ChartCommandResult<ChartCommandDone> {
  const { intervals, store } = context;
  if (intervals === null || !isChartInterval(seconds)) {
    return commandFailed("not_available");
  }
  const settings = store.read();
  const input = intervalMenuInput(settings, intervals.supported, {
    canAggregate: intervals.canAggregate,
    isTimeframeAllowed: intervals.isTimeframeAllowed,
  });
  const { options } = intervalMenu(input);
  // Before a market is picked the chart shows no interval menu.
  if (options.length === 0) {
    return commandFailed("not_available");
  }
  const listed = options.find(
    (option) => option.value === intervalValue(seconds)
  );
  if (listed !== undefined) {
    if (listed.disabled === true) {
      return commandFailed("not_available");
    }
    store.write((stored) => pickInterval(stored, seconds, input.supported));
    return commandDone();
  }
  // "Search or add": the typed interval, opened again (hidden) or added.
  const [typed] = intervalQueryOptions(intervalLabel(seconds), input);
  if (typed === undefined || typed.disabled === true) {
    return commandFailed("not_available");
  }
  store.write((stored) =>
    typed.action === "pick"
      ? pickInterval(stored, seconds, input.supported)
      : { ...addInterval(stored, seconds, input.supported), timeframe: seconds }
  );
  return commandDone();
}

/** A change of the compare list, as the Compare dialog and the compare legend rows make it. */
function changeCompareList(
  context: AgentSettingsContext,
  change: AgentCompareChange
): ChartCommandResult<ChartCommandDone> {
  const { store, compare } = context;
  if (!context.features.compare) {
    return commandFailed("not_available");
  }
  const compareStore = {
    read: () => store.read().compare,
    write: (next: ChartSettings["compare"]) =>
      store.write(() => ({ compare: next })),
  };
  const listed = compareStore.read();
  if (change.kind === "add") {
    const option = compareDialogOptions(
      compare.symbols,
      compare.chartSymbolKey,
      listed.map(({ symbolKey }) => symbolKey),
      MAX_CHART_COMPARES
    ).find(({ value }) => value === change.symbolKey);
    if (option === undefined || option.disabled === true) {
      return commandFailed("not_available");
    }
    if (!changeCompare(compareStore, change, store.push)) {
      return commandFailed("not_available");
    }
    compare.remember(change.symbolKey);
    return commandDone();
  }
  if (
    change.kind !== "merge_scales" &&
    !listed.some(({ symbolKey }) => symbolKey === change.symbolKey)
  ) {
    return commandFailed("not_available");
  }
  // A change to the state the list has already changes nothing.
  changeCompare(compareStore, change, store.push);
  return commandDone();
}

/** A chart settings command (`AgentChartSettingsOp`). */
export function agentSettings(
  context: AgentSettingsContext,
  op: AgentChartSettingsOp
): ChartCommandResult<ChartCommandDone> {
  const { store } = context;
  switch (op.kind) {
    case "timeframe":
      return changeTimeframe(context, op.seconds);
    case "chart_type": {
      if (!context.features.chartType) {
        return commandFailed("not_available");
      }
      const current = store.read().chartType;
      const row = chartTypeMenuRows(current, [], context.chartTypes).find(
        ({ chartType }) => chartType === op.chartType
      );
      if (row === undefined || row.disabledReason !== null) {
        return commandFailed("not_available");
      }
      changeChartType(
        {
          read: () => store.read().chartType,
          write: (chartType) => store.write(() => ({ chartType })),
        },
        op.chartType,
        store.push
      );
      return commandDone();
    }
    case "magnet": {
      const { drawings } = context;
      if (drawings === null || !drawings.drawingsEnabled) {
        return commandFailed("drawings_off");
      }
      if (op.magnet === "normal") {
        drawings.setMagnet("normal");
      } else {
        drawings.setMagnetChoice(op.magnet);
      }
      return commandDone();
    }
    case "dialog": {
      const draft = settingsDialogDraft(store.read(), op.patch);
      if (draft === null) {
        return commandFailed("unknown_field");
      }
      commitSettingsDraft(draft, store);
      return commandDone();
    }
    case "template": {
      const appearance =
        op.name === null
          ? DEFAULT_SETTINGS_APPEARANCE
          : context.templates.templates.find(({ name }) => name === op.name)
              ?.appearance;
      if (appearance === undefined) {
        return commandFailed("not_available");
      }
      commitSettingsDraft(
        withSettingsAppearance(store.read(), appearance),
        store
      );
      return commandDone();
    }
    case "save_template": {
      const name = op.name.trim();
      if (name === "" || name.length > MAX_TEMPLATE_NAME_LENGTH) {
        return commandFailed("unknown_field");
      }
      const template = { name, appearance: settingsAppearance(store.read()) };
      if (
        !context.templates.update((saved) =>
          withSettingsTemplate(saved, template)
        )
      ) {
        // The write failed; `onNotice` heard why.
        return commandFailed("not_available");
      }
      context.onNotice?.({ kind: "done", message: SETTINGS_TEMPLATE_SAVED });
      return commandDone();
    }
    case "compare":
      return changeCompareList(context, op.change);
  }
}
