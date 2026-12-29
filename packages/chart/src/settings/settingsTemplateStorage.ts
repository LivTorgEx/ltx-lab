// Chart settings templates (Settings dialog → Template), shared by every chart as in
// TradingView: one `{schemaVersion: 1, templates}` document in browser storage.

import { useEffect, useId, useState, useSyncExternalStore } from "react";

import {
  isQuotaExceeded,
  sharedDrawingStorageArea,
  type DrawingStorageArea,
} from "../drawings/browserDrawingStorage";
import type { ChartLibraryUpdatedDetail } from "../types/chartEvents";
import type { ChartSettings } from "../types/client/chart";
import { jsonObject, type JsonValue } from "../types/client/json";
import type { KLineChartNotice } from "../types/client/notice";
import { CHART_SETTINGS_DF, parseChartSettings } from "../utils/chart";
import { notifySettingsTemplatesUpdated } from "../utils/chartEvents";

/** Storage key of the settings templates (shared by every chart and symbol). */
export const SETTINGS_TEMPLATES_KEY = "ltx-chart:settings-templates";

/** Version of the stored templates document. */
export const SETTINGS_TEMPLATES_VERSION = 1;

/**
 * What a settings template holds: the look the Settings dialog sets on its Symbol, Status
 * line, Scales and lines and Canvas tabs. The Alerts tab is not part of a template.
 */
export type ChartSettingsAppearance = Pick<
  ChartSettings,
  | "chartStyles"
  | "priceScale"
  | "scale"
  | "timeScale"
  | "statusLine"
  | "symbol"
  | "canvas"
>;

/** A saved settings template: an appearance under a name. */
export type SettingsTemplate = {
  name: string;
  appearance: ChartSettingsAppearance;
};

/** The saved settings templates, in the order they were saved; names are unique. */
export type SettingsTemplates = SettingsTemplate[];

/** Text of a templates read that failed. */
export const SETTINGS_TEMPLATES_LOAD_FAILED =
  "Settings templates could not be loaded";

/** Text of a templates write that failed. */
export const SETTINGS_TEMPLATES_SAVE_FAILED =
  "Settings templates could not be saved";

/** Text of a template that was saved (`onNotice`). */
export const SETTINGS_TEMPLATE_SAVED = "Template saved";

/** Added to the message when the browser storage is full. */
const QUOTA_MESSAGE = "browser storage is full";

/** The appearance part of `settings`. */
export function settingsAppearance(
  settings: ChartSettings
): ChartSettingsAppearance {
  return {
    chartStyles: settings.chartStyles,
    priceScale: settings.priceScale,
    scale: settings.scale,
    timeScale: settings.timeScale,
    statusLine: settings.statusLine,
    symbol: settings.symbol,
    canvas: settings.canvas,
  };
}

/** Template → Apply defaults: the appearance of a chart without stored settings. */
export const DEFAULT_SETTINGS_APPEARANCE: ChartSettingsAppearance =
  settingsAppearance(CHART_SETTINGS_DF);

/**
 * A stored appearance, decoded as the chart settings decode the same keys: a missing or
 * invalid field takes its default. `null` when the value is not an object.
 */
function decodeAppearance(
  value: JsonValue | undefined
): ChartSettingsAppearance | null {
  const item = jsonObject(value);
  if (item === null) {
    return null;
  }
  return settingsAppearance(
    parseChartSettings(JSON.stringify({ ...item, schemaVersion: 1 }))
  );
}

function decodeTemplates(value: JsonValue | undefined): SettingsTemplates {
  if (!Array.isArray(value)) {
    return [];
  }
  const templates: SettingsTemplates = [];
  for (const entry of value) {
    const template = jsonObject(entry);
    const name = template?.["name"];
    const appearance = decodeAppearance(template?.["appearance"]);
    if (
      typeof name === "string" &&
      name.trim() !== "" &&
      appearance !== null &&
      !templates.some((saved) => saved.name === name)
    ) {
      templates.push({ name, appearance });
    }
  }
  return templates;
}

/**
 * The stored templates. Invalid and repeated templates are dropped; invalid JSON or another
 * version gives no templates.
 */
export function decodeSettingsTemplates(
  text: string | null
): SettingsTemplates {
  if (text === null) {
    return [];
  }
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text);
  } catch {
    return [];
  }
  const document = jsonObject(parsed);
  if (document?.["schemaVersion"] !== SETTINGS_TEMPLATES_VERSION) {
    return [];
  }
  return decodeTemplates(document["templates"]);
}

export function encodeSettingsTemplates(templates: SettingsTemplates): string {
  return JSON.stringify({
    schemaVersion: SETTINGS_TEMPLATES_VERSION,
    templates,
  });
}

/** Saves `template`; a template of the same name is replaced in its place. */
export function withSettingsTemplate(
  templates: SettingsTemplates,
  template: SettingsTemplate
): SettingsTemplates {
  return templates.some((saved) => saved.name === template.name)
    ? templates.map((saved) =>
        saved.name === template.name ? template : saved
      )
    : [...templates, template];
}

/** Removes the template `name`. */
export function withoutSettingsTemplate(
  templates: SettingsTemplates,
  name: string
): SettingsTemplates {
  return templates.filter((saved) => saved.name !== name);
}

/** Who hears that the templates changed or that a read or write failed. */
export type SettingsTemplatesOptions = {
  /** Receives the reads and writes that failed; without it they are not reported. */
  onNotice?: (notice: KLineChartNotice) => void;
  /** Tells the other charts to reload; default: the window event of `utils/chartEvents.ts`. */
  notify?: (sourceId: string | null) => void;
};

function failure(message: string, error: Error | null): KLineChartNotice {
  return {
    kind: "failed",
    message: isQuotaExceeded(error) ? `${message}: ${QUOTA_MESSAGE}` : message,
    error: error === null ? null : error.message,
  };
}

/** The stored templates; none when the storage cannot be read (reported to `onNotice`). */
export function loadSettingsTemplates(
  area: DrawingStorageArea,
  { onNotice }: SettingsTemplatesOptions = {}
): SettingsTemplates {
  try {
    return decodeSettingsTemplates(area.getItem(SETTINGS_TEMPLATES_KEY));
  } catch (error) {
    onNotice?.(
      failure(
        SETTINGS_TEMPLATES_LOAD_FAILED,
        error instanceof Error ? error : null
      )
    );
    return [];
  }
}

/**
 * Saves the templates and tells the other charts (`sourceId` is the saving chart). A failed
 * write (blocked storage, full quota) goes to `onNotice`, keeps the stored templates and
 * tells nobody; the result says whether they were saved.
 */
export function saveSettingsTemplates(
  area: DrawingStorageArea,
  templates: SettingsTemplates,
  sourceId: string | null,
  {
    onNotice,
    notify = notifySettingsTemplatesUpdated,
  }: SettingsTemplatesOptions = {}
): boolean {
  try {
    area.setItem(SETTINGS_TEMPLATES_KEY, encodeSettingsTemplates(templates));
  } catch (error) {
    onNotice?.(
      failure(
        SETTINGS_TEMPLATES_SAVE_FAILED,
        error instanceof Error ? error : null
      )
    );
    return false;
  }
  notify(sourceId);
  return true;
}

/** The templates a chart shows, and how it changes them. */
export type SettingsTemplatesState = {
  templates: SettingsTemplates;
  /**
   * Applies `change` to the stored templates (read again first, so the edits of other charts
   * stay) and saves them; `false` when the write failed (reported to `onNotice`).
   */
  update: (
    change: (templates: SettingsTemplates) => SettingsTemplates
  ) => boolean;
};

type SettingsTemplatesStore = {
  get: () => SettingsTemplates;
  subscribe: (listener: () => void) => () => void;
  update: SettingsTemplatesState["update"];
  /** Where failed reads and writes go from now on. */
  setNotice: (onNotice: SettingsTemplatesOptions["onNotice"]) => void;
};

const NO_TEMPLATES: SettingsTemplates = [];

const noTemplates = () => NO_TEMPLATES;

/**
 * The templates of one reader in the page's browser storage: loaded when the first listener
 * subscribes, reloaded when another reader or tab saves them.
 */
function settingsTemplatesStore(sourceId: string): SettingsTemplatesStore {
  let templates = NO_TEMPLATES;
  let onNotice: SettingsTemplatesOptions["onNotice"];
  const report = (notice: KLineChartNotice) => onNotice?.(notice);
  const listeners = new Set<() => void>();
  const emit = () => {
    listeners.forEach((listener) => listener());
  };
  const reload = () => {
    templates = loadSettingsTemplates(sharedDrawingStorageArea(), {
      onNotice: report,
    });
    emit();
  };
  const onUpdated = (event: CustomEvent<ChartLibraryUpdatedDetail>) => {
    if (event.detail.sourceId !== sourceId) {
      reload();
    }
  };
  const onStorage = (event: StorageEvent) => {
    if (event.key === null || event.key === SETTINGS_TEMPLATES_KEY) {
      reload();
    }
  };
  return {
    get: () => templates,
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        window.addEventListener(
          "ltx-chart:settings-templates-updated",
          onUpdated
        );
        window.addEventListener("storage", onStorage);
        reload();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.removeEventListener(
            "ltx-chart:settings-templates-updated",
            onUpdated
          );
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    update: (change) => {
      const area = sharedDrawingStorageArea();
      const next = change(loadSettingsTemplates(area, { onNotice: report }));
      if (!saveSettingsTemplates(area, next, sourceId, { onNotice: report })) {
        return false;
      }
      templates = next;
      emit();
      return true;
    },
    setNotice: (next) => {
      onNotice = next;
    },
  };
}

/**
 * The settings templates, as every chart shares them: saves of other charts, tabs and readers
 * reload them. Empty on the server and until the first client render subscribes.
 */
export function useSettingsTemplates(
  onNotice?: (notice: KLineChartNotice) => void
): SettingsTemplatesState {
  // Each reader saves under its own id, so the other readers of the same chart reload too.
  const sourceId = useId();
  const [store] = useState(() => settingsTemplatesStore(sourceId));
  useEffect(() => {
    store.setNotice(onNotice);
  }, [store, onNotice]);
  const templates = useSyncExternalStore(
    store.subscribe,
    store.get,
    noTemplates
  );
  return { templates, update: store.update };
}
