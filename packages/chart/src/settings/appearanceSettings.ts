import {
  CHART_LINE_STYLES,
  type ChartButtonsVisibility,
  type ChartSettingsAlerts,
  type ChartSettingsCanvas,
  type ChartSettingsReplay,
  type ChartSettingsStatusLine,
  type ChartSettingsSymbol,
} from "../types/client/chart";
import { jsonObject, type JsonValue } from "../types/client/json";
import { decodeChartColor, themeColor } from "../display/chartColor";
import { isChartInterval } from "../components/intervalMenuOptions";
import {
  jsonAmount,
  jsonChoice,
  jsonFlag,
  jsonNumber,
} from "../utils/jsonFields";

/** Legend defaults: the symbol row with OHLC and change, indicators with inputs and values. */
export const DEFAULT_STATUS_LINE: ChartSettingsStatusLine = {
  title: true,
  titleFormat: "description",
  ohlc: true,
  change: true,
  volume: false,
  lastDayChange: false,
  background: true,
  backgroundOpacity: 50,
  indicatorTitles: true,
  indicatorInputs: true,
  indicatorValues: true,
  collapsed: false,
};

export const DEFAULT_SYMBOL_SETTINGS: ChartSettingsSymbol = {
  precision: "default",
};

/**
 * Canvas defaults: today's chart, i.e. both grid directions, a dashed crosshair, the price
 * pane margins of 20 % above and 10 % below, and 8 bars of space right of the last bar. The
 * pane buttons show on mouse over; the navigation buttons are "Always invisible" until the
 * user picks another choice (a stored choice is kept by `decodeCanvas`).
 */
export const DEFAULT_CANVAS: ChartSettingsCanvas = {
  gridVertical: true,
  gridHorizontal: true,
  crosshairStyle: "dashed",
  watermark: false,
  marginTop: 20,
  marginBottom: 10,
  marginRightBars: 8,
  paneButtons: "hover",
  navigationButtons: "hidden",
  paneSeparatorColor: themeColor("border"),
};

export const DEFAULT_ALERTS: ChartSettingsAlerts = { activeOnly: false };

export const DEFAULT_REPLAY: ChartSettingsReplay = { lastSession: null };

/** Most decimals a chosen price precision has. */
export const MAX_PRICE_PRECISION = 10;

const PERCENT = { min: 0, max: 100, integer: false } as const;

const BUTTONS_VISIBILITY: readonly ChartButtonsVisibility[] = [
  "hover",
  "always",
  "hidden",
];

export function decodeStatusLine(
  value: JsonValue | undefined
): ChartSettingsStatusLine {
  const item = jsonObject(value);
  const d = DEFAULT_STATUS_LINE;
  return {
    title: jsonFlag(item, "title", d.title),
    titleFormat: jsonChoice(
      ["description", "ticker", "ticker_description"],
      item,
      "titleFormat",
      d.titleFormat
    ),
    ohlc: jsonFlag(item, "ohlc", d.ohlc),
    change: jsonFlag(item, "change", d.change),
    volume: jsonFlag(item, "volume", d.volume),
    lastDayChange: jsonFlag(item, "lastDayChange", d.lastDayChange),
    background: jsonFlag(item, "background", d.background),
    backgroundOpacity: jsonAmount(
      item,
      "backgroundOpacity",
      PERCENT,
      d.backgroundOpacity
    ),
    indicatorTitles: jsonFlag(item, "indicatorTitles", d.indicatorTitles),
    indicatorInputs: jsonFlag(item, "indicatorInputs", d.indicatorInputs),
    indicatorValues: jsonFlag(item, "indicatorValues", d.indicatorValues),
    collapsed: jsonFlag(item, "collapsed", d.collapsed),
  };
}

export function decodeSymbolSettings(
  value: JsonValue | undefined
): ChartSettingsSymbol {
  const item = jsonObject(value);
  const precision = jsonNumber(item, "precision", {
    min: 0,
    max: MAX_PRICE_PRECISION,
    integer: true,
  });
  return { precision: precision ?? DEFAULT_SYMBOL_SETTINGS.precision };
}

export function decodeCanvas(
  value: JsonValue | undefined
): ChartSettingsCanvas {
  const item = jsonObject(value);
  const d = DEFAULT_CANVAS;
  return {
    gridVertical: jsonFlag(item, "gridVertical", d.gridVertical),
    gridHorizontal: jsonFlag(item, "gridHorizontal", d.gridHorizontal),
    crosshairStyle: jsonChoice(
      CHART_LINE_STYLES,
      item,
      "crosshairStyle",
      d.crosshairStyle
    ),
    watermark: jsonFlag(item, "watermark", d.watermark),
    marginTop: jsonAmount(item, "marginTop", PERCENT, d.marginTop),
    marginBottom: jsonAmount(item, "marginBottom", PERCENT, d.marginBottom),
    marginRightBars: jsonAmount(
      item,
      "marginRightBars",
      { min: 0, max: 500, integer: false },
      d.marginRightBars
    ),
    paneButtons: jsonChoice(
      BUTTONS_VISIBILITY,
      item,
      "paneButtons",
      d.paneButtons
    ),
    navigationButtons: jsonChoice(
      BUTTONS_VISIBILITY,
      item,
      "navigationButtons",
      d.navigationButtons
    ),
    paneSeparatorColor: decodeChartColor(
      item?.["paneSeparatorColor"],
      d.paneSeparatorColor
    ),
  };
}

export function decodeAlerts(
  value: JsonValue | undefined
): ChartSettingsAlerts {
  return {
    activeOnly: jsonFlag(
      jsonObject(value),
      "activeOnly",
      DEFAULT_ALERTS.activeOnly
    ),
  };
}

const POSITIVE_INTEGER = {
  min: 1,
  max: Number.MAX_SAFE_INTEGER,
  integer: true,
} as const;

export function decodeReplay(
  value: JsonValue | undefined
): ChartSettingsReplay {
  const session = jsonObject(jsonObject(value)?.["lastSession"]);
  const symbolKey = session?.["symbolKey"];
  const timeframe = jsonNumber(session, "timeframe", POSITIVE_INTEGER);
  const cursorTime = jsonNumber(session, "cursorTime", {
    min: 0,
    max: Number.MAX_SAFE_INTEGER,
    integer: true,
  });
  return {
    lastSession:
      typeof symbolKey === "string" &&
      symbolKey !== "" &&
      timeframe !== null &&
      isChartInterval(timeframe) &&
      cursorTime !== null
        ? { symbolKey, timeframe, cursorTime }
        : DEFAULT_REPLAY.lastSession,
  };
}
