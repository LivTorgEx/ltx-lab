import {
  CHART_INDICATOR_PINS,
  CHART_LINE_STYLES,
  CHART_LINE_WIDTHS,
  CHART_PRICE_SCALES,
  CHART_TYPES,
  type ChartSettings,
  type ChartSettingsIndicator,
  type ChartSettingsKLine,
  type ChartType,
  type IndicatorFigureStyles,
} from "../types/client/chart";
import {
  jsonObject,
  type JsonObject,
  type JsonValue,
} from "../types/client/json";
import { TF_15M, TF_1H, TF_1M, TF_30M, TF_4H, TF_5M } from "../constants/app";
import { decodeCompare } from "../compare/compareSettings";
import {
  DEFAULT_CHART_TYPE_STYLES,
  decodeChartTypeStyles,
} from "../display/chartTypeSettings";
import { DEFAULT_DISPLAY, decodeDisplay } from "../display/displaySettings";
import {
  DEFAULT_SCALE,
  DEFAULT_TIME_SCALE,
  decodeScale,
  decodeTimeScale,
} from "../display/scaleSettings";
import {
  DEFAULT_DRAWINGS,
  decodeDrawings,
  decodeIntervalVisibility,
} from "../drawings/drawingSettings";
import {
  DEFAULT_ALERTS,
  DEFAULT_CANVAS,
  DEFAULT_REPLAY,
  DEFAULT_STATUS_LINE,
  DEFAULT_SYMBOL_SETTINGS,
  decodeAlerts,
  decodeCanvas,
  decodeReplay,
  decodeStatusLine,
  decodeSymbolSettings,
} from "../settings/appearanceSettings";
import { storedChartColor } from "../display/chartColor";
import {
  jsonChild,
  jsonChoice,
  jsonFlag,
  jsonNumber,
  jsonNumbers,
} from "./jsonFields";
import { isChartInterval } from "../components/intervalMenuOptions";
import { chartTimeframes } from "../data/customIntervals";

export { MAX_CHART_COMPARES } from "../compare/compareSettings";

const KLINE_MODES: readonly ChartSettingsKLine["mode"][] = [
  "normal",
  "weak_magnet",
  "strong_magnet",
];

/**
 * The Volume overlay: the `VOL` template without its MA lines, in the candle
 * pane, pinned to No scale (the restore puts its bars in the bottom fifth of the pane). It is
 * the indicator list of settings without a stored list; a stored empty list stays empty.
 */
export const VOLUME_OVERLAY: ChartSettingsIndicator = {
  id: "VOL",
  indicator: { name: "VOL", calcParams: [] },
  isStack: true,
  paneOptions: { id: "candle_pane" },
  pin: "none",
};

const DEFAULT_VALUES: ChartSettings = {
  schemaVersion: 1,
  timeframe: TF_1M,
  favoriteTimeframes: [TF_1M, TF_5M, TF_15M, TF_30M, TF_1H, TF_4H],
  customTimeframes: [],
  hiddenTimeframes: [],
  indicators: [VOLUME_OVERLAY],
  orderBook: {
    show: true,
  },
  orderHistory: {
    show: true,
  },
  position: {
    showFinished: false,
  },
  klinechart: { mode: "normal" },
  chartType: "candles",
  chartStyles: DEFAULT_CHART_TYPE_STYLES,
  favoriteChartTypes: [],
  priceScale: "linear",
  scale: DEFAULT_SCALE,
  timeScale: DEFAULT_TIME_SCALE,
  statusLine: DEFAULT_STATUS_LINE,
  symbol: DEFAULT_SYMBOL_SETTINGS,
  canvas: DEFAULT_CANVAS,
  display: DEFAULT_DISPLAY,
  alerts: DEFAULT_ALERTS,
  replay: DEFAULT_REPLAY,
  compare: [],
  drawings: DEFAULT_DRAWINGS,
};
export const CHART_SETTINGS_DF = DEFAULT_VALUES;

const Z_LEVEL = {
  min: -Number.MAX_SAFE_INTEGER,
  max: Number.MAX_SAFE_INTEGER,
  integer: true,
} as const;

/** Style tab values by figure key; invalid figures are dropped. */
function decodeFigureStyles(
  value: JsonValue | undefined
): IndicatorFigureStyles | undefined {
  const styles = jsonObject(value);
  if (styles === null) {
    return undefined;
  }
  const result: IndicatorFigureStyles = {};
  for (const [key, stored] of Object.entries(styles)) {
    const figure = jsonObject(stored);
    const color = storedChartColor(figure?.["color"]);
    const width = CHART_LINE_WIDTHS.find(
      (entry) => entry === figure?.["width"]
    );
    const lineStyle = CHART_LINE_STYLES.find(
      (entry) => entry === figure?.["lineStyle"]
    );
    const visible = figure?.["visible"];
    if (
      color !== null &&
      width !== undefined &&
      lineStyle !== undefined &&
      typeof visible === "boolean"
    ) {
      result[key] = { color, width, lineStyle, visible };
    }
  }
  return result;
}

/** A stored indicator, or `null` when it is not valid and is dropped. */
function decodeIndicator(value: JsonValue): ChartSettingsIndicator | null {
  const item = jsonObject(value);
  const indicator = jsonObject(item?.["indicator"]);
  if (item === null || indicator === null) {
    return null;
  }

  const id = item["id"];
  const name = indicator["name"];
  const isStack = item["isStack"];
  if (
    typeof id !== "string" ||
    typeof name !== "string" ||
    typeof isStack !== "boolean"
  ) {
    return null;
  }

  const storedParams = indicator["calcParams"];
  let calcParams: number[] | undefined;
  if (storedParams !== undefined) {
    const numbers = jsonNumbers(storedParams);
    if (numbers === null) {
      return null;
    }
    calcParams = numbers;
  }

  const visible = indicator["visible"];
  const paneId = jsonObject(item["paneOptions"])?.["id"];
  const pin = CHART_INDICATOR_PINS.find((entry) => entry === item["pin"]);
  const zLevel = jsonNumber(item, "zLevel", Z_LEVEL);
  const style = decodeFigureStyles(item["style"]);
  const visibility = jsonObject(item["visibility"]);

  return {
    id,
    indicator: {
      name,
      ...(calcParams ? { calcParams } : {}),
      ...(typeof visible === "boolean" ? { visible } : {}),
    },
    isStack,
    ...(typeof paneId === "string" ? { paneOptions: { id: paneId } } : {}),
    ...(pin === undefined ? {} : { pin }),
    ...(zLevel === null ? {} : { zLevel }),
    ...(style === undefined ? {} : { style }),
    ...(visibility === null
      ? {}
      : { visibility: decodeIntervalVisibility(visibility) }),
  };
}

/** Stored indicators; settings without a stored list get the default list. */
function decodeIndicators(
  value: JsonValue | undefined
): ChartSettingsIndicator[] {
  if (!Array.isArray(value)) {
    return DEFAULT_VALUES.indicators;
  }
  return value.flatMap((item) => {
    const indicator = decodeIndicator(item);
    return indicator ? [indicator] : [];
  });
}

/**
 * Stored intervals the chart shows, ascending and distinct; seconds intervals are dropped.
 * `fallback` when not a list.
 */
function decodeTimeframes(
  value: JsonValue | undefined,
  fallback: number[]
): number[] {
  return Array.isArray(value)
    ? chartTimeframes(
        value.filter((item): item is number => typeof item === "number")
      )
    : fallback;
}

/** Stored chart types in stored order, known and distinct. */
function decodeChartTypes(value: JsonValue | undefined): ChartType[] {
  if (!Array.isArray(value)) {
    return DEFAULT_VALUES.favoriteChartTypes;
  }
  const types: ChartType[] = [];
  for (const item of value) {
    const type = CHART_TYPES.find((entry) => entry === item);
    if (type !== undefined && !types.includes(type)) {
      types.push(type);
    }
  }
  return types;
}

function normalizeChartSettings(settings: JsonObject): ChartSettings {
  const timeframe = settings["timeframe"];

  return {
    schemaVersion: 1,
    // A stored seconds interval (the chart has none) falls back to the default.
    timeframe:
      typeof timeframe === "number" && isChartInterval(timeframe)
        ? timeframe
        : DEFAULT_VALUES.timeframe,
    favoriteTimeframes: decodeTimeframes(
      settings["favoriteTimeframes"],
      DEFAULT_VALUES.favoriteTimeframes
    ),
    customTimeframes: decodeTimeframes(
      settings["customTimeframes"],
      DEFAULT_VALUES.customTimeframes
    ),
    hiddenTimeframes: decodeTimeframes(
      settings["hiddenTimeframes"],
      DEFAULT_VALUES.hiddenTimeframes
    ),
    indicators: decodeIndicators(settings["indicators"]),
    orderBook: {
      show: jsonFlag(
        jsonChild(settings, "orderBook"),
        "show",
        DEFAULT_VALUES.orderBook.show
      ),
    },
    orderHistory: {
      show: jsonFlag(
        jsonChild(settings, "orderHistory"),
        "show",
        DEFAULT_VALUES.orderHistory.show
      ),
    },
    position: {
      showFinished: jsonFlag(
        jsonChild(settings, "position"),
        "showFinished",
        DEFAULT_VALUES.position.showFinished
      ),
    },
    klinechart: {
      mode: jsonChoice(
        KLINE_MODES,
        jsonChild(settings, "klinechart"),
        "mode",
        DEFAULT_VALUES.klinechart.mode
      ),
    },
    chartType: jsonChoice(
      CHART_TYPES,
      settings,
      "chartType",
      DEFAULT_VALUES.chartType
    ),
    chartStyles: decodeChartTypeStyles(settings["chartStyles"]),
    favoriteChartTypes: decodeChartTypes(settings["favoriteChartTypes"]),
    priceScale: jsonChoice(
      CHART_PRICE_SCALES,
      settings,
      "priceScale",
      DEFAULT_VALUES.priceScale
    ),
    scale: decodeScale(settings["scale"]),
    timeScale: decodeTimeScale(settings["timeScale"]),
    statusLine: decodeStatusLine(settings["statusLine"]),
    symbol: decodeSymbolSettings(settings["symbol"]),
    canvas: decodeCanvas(settings["canvas"]),
    display: decodeDisplay(settings["display"]),
    alerts: decodeAlerts(settings["alerts"]),
    replay: decodeReplay(settings["replay"]),
    compare: decodeCompare(settings["compare"]),
    drawings: decodeDrawings(settings["drawings"]),
  };
}

/**
 * Settings from their stored JSON text. Missing text, invalid JSON, a value that is not an
 * object and another schema version give the defaults; any missing or invalid field takes
 * its default.
 */
export function parseChartSettings(text: string | null): ChartSettings {
  if (text === null) {
    return DEFAULT_VALUES;
  }

  let parsed: JsonValue;
  try {
    parsed = JSON.parse(text);
  } catch {
    return DEFAULT_VALUES;
  }

  const settings = jsonObject(parsed);
  if (settings === null) {
    return DEFAULT_VALUES;
  }

  const version = settings["schemaVersion"];
  if (version !== undefined && version !== 1) {
    return DEFAULT_VALUES;
  }

  // Unversioned settings are the previous format; normalization is its v1 migration.
  return normalizeChartSettings(settings);
}

export function loadChartSettings(name: string): ChartSettings {
  try {
    return parseChartSettings(localStorage.getItem(name));
  } catch {
    // Storage access throws where storage is blocked or missing.
    return DEFAULT_VALUES;
  }
}

type PartialUpdateChartSettingsFn = (
  prevSettins: ChartSettings
) => Partial<ChartSettings> | false;
export function partialUpdateChartSettings(
  name: string,
  settings: Partial<ChartSettings> | PartialUpdateChartSettingsFn
) {
  const oldSettings = loadChartSettings(name);
  const newSettings =
    typeof settings === "function" ? settings(oldSettings) : settings;

  if (newSettings === false) {
    return;
  }
  updateChartSettings(name, { ...oldSettings, ...newSettings });
}

export function updateChartSettings(name: string, settings: ChartSettings) {
  localStorage.setItem(name, JSON.stringify(settings));
}
