// Indicator favourites, indicator templates and the indicators' saved defaults, shared by
// every chart as in TradingView: one `{schemaVersion: 1, favorites, templates, defaults}`
// document in browser storage.

import { useEffect, useId, useState, useSyncExternalStore } from "react";

import {
  isQuotaExceeded,
  sharedDrawingStorageArea,
  type DrawingStorageArea,
} from "../drawings/browserDrawingStorage";
import type { ChartLibraryUpdatedDetail } from "../types/chartEvents";
import type { IndicatorCreateInput } from "../indicators/indicatorOperations";
import type {
  ChartSettingsIndicator,
  IndicatorFigureStyles,
  IntervalVisibility,
} from "../types/client/chart";
import {
  jsonObject,
  type JsonObject,
  type JsonValue,
} from "../types/client/json";
import type { KLineChartNotice } from "../types/client/notice";
import { parseChartSettings } from "../utils/chart";
import { notifyIndicatorLibraryUpdated } from "../utils/chartEvents";

/** Storage key of the indicator library (shared by every chart and symbol). */
export const INDICATOR_LIBRARY_KEY = "ltx-chart:indicators";

/** Version of the stored library document. */
export const INDICATOR_LIBRARY_VERSION = 1;

/** A saved indicator template: the indicators of a chart under a name. */
export type IndicatorLibraryTemplate = {
  name: string;
  indicators: ChartSettingsIndicator[];
};

/**
 * What an indicator's Settings → Defaults → Save as default keeps: its inputs, Style values
 * and Visibility. A new indicator of the template starts with them.
 */
export type IndicatorDefaults = {
  calcParams?: number[];
  style?: IndicatorFigureStyles;
  visibility?: IntervalVisibility;
};

/** Saved defaults by indicator template name. */
export type IndicatorDefaultsByName = { [name: string]: IndicatorDefaults };

/** The starred indicator names, the saved indicator templates and the saved defaults. */
export type IndicatorLibrary = {
  /** Indicator template names, in the order they were starred. */
  favorites: string[];
  /** Saved templates, in the order they were saved; names are unique. */
  templates: IndicatorLibraryTemplate[];
  /** Saved defaults by template name; missing when none is saved. */
  defaults?: IndicatorDefaultsByName;
};

/** Text of a library read that failed. */
export const INDICATOR_LIBRARY_LOAD_FAILED =
  "Favorite indicators and templates could not be loaded";

/** Text of a library write that failed. */
export const INDICATOR_LIBRARY_SAVE_FAILED =
  "Favorite indicators and templates could not be saved";

/** Added to the message when the browser storage is full. */
const QUOTA_MESSAGE = "browser storage is full";

/** No favourites and no templates. */
export function emptyIndicatorLibrary(): IndicatorLibrary {
  return { favorites: [], templates: [] };
}

function decodeFavorites(value: JsonValue | undefined): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const favorites: string[] = [];
  for (const entry of value) {
    if (
      typeof entry === "string" &&
      entry !== "" &&
      !favorites.includes(entry)
    ) {
      favorites.push(entry);
    }
  }
  return favorites;
}

/** The stored indicators of a template, decoded as the chart settings decode them. */
function decodeTemplateIndicators(
  value: JsonValue | undefined
): ChartSettingsIndicator[] | null {
  if (!Array.isArray(value)) {
    return null;
  }
  return parseChartSettings(
    JSON.stringify({ schemaVersion: 1, indicators: value })
  ).indicators;
}

function decodeTemplates(
  value: JsonValue | undefined
): IndicatorLibraryTemplate[] {
  if (!Array.isArray(value)) {
    return [];
  }
  const templates: IndicatorLibraryTemplate[] = [];
  for (const entry of value) {
    const template = jsonObject(entry);
    const name = template?.["name"];
    const indicators = decodeTemplateIndicators(template?.["indicators"]);
    if (
      typeof name === "string" &&
      name.trim() !== "" &&
      indicators !== null &&
      !templates.some((saved) => saved.name === name)
    ) {
      templates.push({ name, indicators });
    }
  }
  return templates;
}

/** The saved defaults of one template, decoded as the chart settings decode an indicator. */
function decodeDefaultsEntry(
  name: string,
  value: JsonValue | undefined
): IndicatorDefaults | null {
  const entry = jsonObject(value);
  if (entry === null) {
    return null;
  }
  const indicator: JsonObject = { name };
  const storedParams = entry["calcParams"];
  if (storedParams !== undefined) {
    indicator["calcParams"] = storedParams;
  }
  const stored: JsonObject = { id: name, isStack: true, indicator };
  const style = entry["style"];
  if (style !== undefined) {
    stored["style"] = style;
  }
  const visibility = entry["visibility"];
  if (visibility !== undefined) {
    stored["visibility"] = visibility;
  }
  const [decoded] = decodeTemplateIndicators([stored]) ?? [];
  if (decoded === undefined) {
    return null;
  }
  const calcParams = decoded.indicator.calcParams?.filter(
    (param): param is number => typeof param === "number"
  );
  const defaults: IndicatorDefaults = {
    ...(calcParams === undefined ? {} : { calcParams }),
    ...(decoded.style === undefined || Object.keys(decoded.style).length === 0
      ? {}
      : { style: decoded.style }),
    ...(decoded.visibility === undefined
      ? {}
      : { visibility: decoded.visibility }),
  };
  return Object.keys(defaults).length === 0 ? null : defaults;
}

function decodeDefaults(value: JsonValue | undefined): IndicatorDefaultsByName {
  const stored = jsonObject(value);
  const defaults: IndicatorDefaultsByName = {};
  if (stored === null) {
    return defaults;
  }
  for (const [name, entry] of Object.entries(stored)) {
    const decoded = name === "" ? null : decodeDefaultsEntry(name, entry);
    if (decoded !== null) {
      defaults[name] = decoded;
    }
  }
  return defaults;
}

/**
 * The stored library. Invalid and repeated favourites and templates are dropped, as are the
 * invalid indicators of a template and invalid saved defaults; invalid JSON or another
 * version gives an empty library.
 */
export function decodeIndicatorLibrary(text: string | null): IndicatorLibrary {
  if (text === null) {
    return emptyIndicatorLibrary();
  }
  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text);
  } catch {
    return emptyIndicatorLibrary();
  }
  const document = jsonObject(parsed);
  if (document?.["schemaVersion"] !== INDICATOR_LIBRARY_VERSION) {
    return emptyIndicatorLibrary();
  }
  const defaults = decodeDefaults(document["defaults"]);
  return {
    favorites: decodeFavorites(document["favorites"]),
    templates: decodeTemplates(document["templates"]),
    ...(Object.keys(defaults).length === 0 ? {} : { defaults }),
  };
}

export function encodeIndicatorLibrary(library: IndicatorLibrary): string {
  return JSON.stringify({
    schemaVersion: INDICATOR_LIBRARY_VERSION,
    ...library,
  });
}

/** Whether the indicator template `name` is starred. */
export function isFavoriteIndicator(
  library: IndicatorLibrary,
  name: string
): boolean {
  return library.favorites.includes(name);
}

/** Stars the indicator `name` (added at the end), or removes its star. */
export function toggleFavoriteIndicator(
  library: IndicatorLibrary,
  name: string
): IndicatorLibrary {
  return {
    ...library,
    favorites: isFavoriteIndicator(library, name)
      ? library.favorites.filter((favorite) => favorite !== name)
      : [...library.favorites, name],
  };
}

/** Saves `template`; a template of the same name is replaced in its place. */
export function withIndicatorTemplate(
  library: IndicatorLibrary,
  template: IndicatorLibraryTemplate
): IndicatorLibrary {
  const exists = library.templates.some(
    (saved) => saved.name === template.name
  );
  return {
    ...library,
    templates: exists
      ? library.templates.map((saved) =>
          saved.name === template.name ? template : saved
        )
      : [...library.templates, template],
  };
}

/** Removes the template `name`. */
export function withoutIndicatorTemplate(
  library: IndicatorLibrary,
  name: string
): IndicatorLibrary {
  return {
    ...library,
    templates: library.templates.filter((saved) => saved.name !== name),
  };
}

/** The saved defaults of the indicator template `name`, or `null` when none are saved. */
export function indicatorDefaultsOf(
  library: IndicatorLibrary,
  name: string
): IndicatorDefaults | null {
  return library.defaults?.[name] ?? null;
}

/** Saves `defaults` as the defaults of the indicator template `name` (Save as default). */
export function withIndicatorDefaults(
  library: IndicatorLibrary,
  name: string,
  defaults: IndicatorDefaults
): IndicatorLibrary {
  return {
    ...library,
    defaults: { ...(library.defaults ?? {}), [name]: defaults },
  };
}

/**
 * A new indicator with the saved defaults of its template: their inputs, Style values and
 * Visibility replace the given ones.
 */
export function withSavedIndicatorDefaults(
  library: IndicatorLibrary,
  input: IndicatorCreateInput
): IndicatorCreateInput {
  const saved = indicatorDefaultsOf(library, input.indicator.name);
  if (saved === null) {
    return input;
  }
  return {
    ...input,
    indicator: {
      ...input.indicator,
      ...(saved.calcParams === undefined
        ? {}
        : { calcParams: [...saved.calcParams] }),
    },
    ...(saved.style === undefined ? {} : { style: { ...saved.style } }),
    ...(saved.visibility === undefined ? {} : { visibility: saved.visibility }),
  };
}

/** Text of a Save as default that was saved. */
export const INDICATOR_DEFAULTS_SAVED = "Defaults saved";

/** Where the library is kept, and who hears that it changed or failed. */
export type IndicatorLibraryOptions = {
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

/**
 * The stored library; an empty one when the storage cannot be read (reported to
 * `onNotice`).
 */
export function loadIndicatorLibrary(
  area: DrawingStorageArea,
  { onNotice }: IndicatorLibraryOptions = {}
): IndicatorLibrary {
  try {
    return decodeIndicatorLibrary(area.getItem(INDICATOR_LIBRARY_KEY));
  } catch (error) {
    onNotice?.(
      failure(
        INDICATOR_LIBRARY_LOAD_FAILED,
        error instanceof Error ? error : null
      )
    );
    return emptyIndicatorLibrary();
  }
}

/**
 * Saves the library and tells the other charts (`sourceId` is the saving chart). A failed
 * write (blocked storage, full quota) goes to `onNotice`, keeps the stored library and tells
 * nobody; the result says whether it was saved.
 */
export function saveIndicatorLibrary(
  area: DrawingStorageArea,
  library: IndicatorLibrary,
  sourceId: string | null,
  {
    onNotice,
    notify = notifyIndicatorLibraryUpdated,
  }: IndicatorLibraryOptions = {}
): boolean {
  try {
    area.setItem(INDICATOR_LIBRARY_KEY, encodeIndicatorLibrary(library));
  } catch (error) {
    onNotice?.(
      failure(
        INDICATOR_LIBRARY_SAVE_FAILED,
        error instanceof Error ? error : null
      )
    );
    return false;
  }
  notify(sourceId);
  return true;
}

/** The library a chart shows, and how it changes it. */
export type IndicatorLibraryState = {
  library: IndicatorLibrary;
  /**
   * Applies `change` to the stored library (read again first, so the edits of other charts
   * stay) and saves it; `false` when the write failed (reported to `onNotice`).
   */
  update: (change: (library: IndicatorLibrary) => IndicatorLibrary) => boolean;
};

type IndicatorLibraryStore = {
  get: () => IndicatorLibrary;
  subscribe: (listener: () => void) => () => void;
  update: IndicatorLibraryState["update"];
  /** Where failed reads and writes go from now on. */
  setNotice: (onNotice: IndicatorLibraryOptions["onNotice"]) => void;
};

const EMPTY_LIBRARY: IndicatorLibrary = emptyIndicatorLibrary();

const emptyLibrary = () => EMPTY_LIBRARY;

/**
 * The library of one reader in the page's browser storage: loaded when the first listener
 * subscribes, reloaded when another reader or tab saves it.
 */
function indicatorLibraryStore(sourceId: string): IndicatorLibraryStore {
  let library = EMPTY_LIBRARY;
  let onNotice: IndicatorLibraryOptions["onNotice"];
  const report = (notice: KLineChartNotice) => onNotice?.(notice);
  const listeners = new Set<() => void>();
  const emit = () => {
    listeners.forEach((listener) => listener());
  };
  const reload = () => {
    library = loadIndicatorLibrary(sharedDrawingStorageArea(), {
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
    if (event.key === null || event.key === INDICATOR_LIBRARY_KEY) {
      reload();
    }
  };
  return {
    get: () => library,
    subscribe: (listener) => {
      listeners.add(listener);
      if (listeners.size === 1) {
        window.addEventListener(
          "ltx-chart:indicator-library-updated",
          onUpdated
        );
        window.addEventListener("storage", onStorage);
        reload();
      }
      return () => {
        listeners.delete(listener);
        if (listeners.size === 0) {
          window.removeEventListener(
            "ltx-chart:indicator-library-updated",
            onUpdated
          );
          window.removeEventListener("storage", onStorage);
        }
      };
    },
    update: (change) => {
      const area = sharedDrawingStorageArea();
      const next = change(loadIndicatorLibrary(area, { onNotice: report }));
      if (!saveIndicatorLibrary(area, next, sourceId, { onNotice: report })) {
        return false;
      }
      library = next;
      emit();
      return true;
    },
    setNotice: (next) => {
      onNotice = next;
    },
  };
}

/**
 * The indicator favourites and templates, as every chart shares them: saves of other charts,
 * tabs and readers reload it. Empty on the server and until the first client render subscribes.
 */
export function useIndicatorLibrary(
  onNotice?: (notice: KLineChartNotice) => void
): IndicatorLibraryState {
  // Each reader saves under its own id, so the other readers of the same chart reload too.
  const sourceId = useId();
  const [store] = useState(() => indicatorLibraryStore(sourceId));
  useEffect(() => {
    store.setNotice(onNotice);
  }, [store, onNotice]);
  const library = useSyncExternalStore(
    store.subscribe,
    store.get,
    emptyLibrary
  );
  return { library, update: store.update };
}
