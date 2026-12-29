import {
  CHART_LINE_STYLES,
  CHART_LINE_WIDTHS,
  CHART_PRICE_SOURCES,
  type ChartAreaTypeStyle,
  type ChartBarsTypeStyle,
  type ChartBaselineTypeStyle,
  type ChartBoxSize,
  type ChartCandlePart,
  type ChartCandleTypeStyle,
  type ChartColoredPart,
  type ChartColumnsTypeStyle,
  type ChartFootprintTypeStyle,
  type ChartHighLowTypeStyle,
  type ChartHlcAreaTypeStyle,
  type ChartKagiTypeStyle,
  type ChartLineBreakTypeStyle,
  type ChartLineTypeStyle,
  type ChartPercentLevel,
  type ChartPointAndFigureTypeStyle,
  type ChartProjectionColors,
  type ChartRenkoTypeStyle,
  type ChartRowSize,
  type ChartSeriesLine,
  type ChartSessionProfileTypeStyle,
  type ChartTpoTypeStyle,
  type ChartTypeStyles,
} from "../types/client/chart";
import type { ChartColor } from "../types/client/color";
import { jsonObject, type JsonValue } from "../types/client/json";
import {
  jsonAmount,
  jsonChild,
  jsonChoice,
  jsonFlag,
  jsonNumber,
  type JsonFields,
} from "../utils/jsonFields";
import { decodeChartColor, themeColor } from "./chartColor";

function color(
  item: JsonFields,
  key: string,
  fallback: ChartColor
): ChartColor {
  return decodeChartColor(item?.[key], fallback);
}

const COUNT = { min: 1, max: 10_000, integer: true } as const;
const PERCENT = { min: 0, max: 100, integer: false } as const;
const POSITIVE = {
  min: Number.MIN_VALUE,
  max: Number.MAX_VALUE,
  integer: false,
} as const;
const NON_NEGATIVE = { min: 0, max: Number.MAX_VALUE, integer: false } as const;

const UP = themeColor("long");
const DOWN = themeColor("short");
const PRIMARY = themeColor("primary");

function candleStyle(): ChartCandleTypeStyle {
  return {
    colorByPreviousClose: false,
    body: { visible: true, up: UP, down: DOWN },
    borders: { visible: true, up: UP, down: DOWN },
    wick: { visible: true, up: UP, down: DOWN },
  };
}

function lineStyle(): ChartLineTypeStyle {
  return {
    priceSource: "close",
    line: { color: PRIMARY, width: 2 },
    lineStyle: "solid",
  };
}

const PROJECTION: ChartProjectionColors = {
  up: themeColor("long", 0.5),
  down: themeColor("short", 0.5),
};

const ATR_BOX: ChartBoxSize = { kind: "atr", length: 14 };

/** Settings → Symbol defaults of every chart type, in theme colours. */
export const DEFAULT_CHART_TYPE_STYLES: ChartTypeStyles = {
  bars: {
    colorByPreviousClose: false,
    hlcBars: false,
    thinBars: true,
    up: UP,
    down: DOWN,
  },
  candles: candleStyle(),
  hollow_candles: candleStyle(),
  volume_candles: candleStyle(),
  line: lineStyle(),
  line_with_markers: lineStyle(),
  step_line: lineStyle(),
  area: {
    priceSource: "close",
    line: { color: PRIMARY, width: 2 },
    fillTop: themeColor("primary", 0.2),
    fillBottom: themeColor("primary", 0.01),
  },
  hlc_area: {
    high: { color: UP, width: 2 },
    low: { color: DOWN, width: 2 },
    close: { color: PRIMARY, width: 2 },
    fillHighClose: themeColor("long", 0.2),
    fillCloseLow: themeColor("short", 0.2),
  },
  baseline: {
    priceSource: "close",
    baseLevelPercent: 50,
    topLine: { color: UP, width: 2 },
    bottomLine: { color: DOWN, width: 2 },
    topFill: themeColor("long", 0.5),
    bottomFill: themeColor("short", 0.5),
  },
  columns: {
    priceSource: "close",
    colorByPreviousClose: true,
    up: themeColor("long", 0.5),
    down: themeColor("short", 0.5),
  },
  high_low: {
    body: PRIMARY,
    borders: { visible: true, color: PRIMARY },
    labels: { visible: true, color: PRIMARY },
  },
  volume_footprint: {
    rowSize: { kind: "auto", atrLength: 14 },
    display: "cluster",
    type: "buy_and_sell",
    gradient: true,
    unfinishedAuction: false,
    valueArea: { visible: true, percent: 70 },
    poc: true,
    summaryInfo: false,
    imbalance: { visible: false, percent: 300 },
    stackedLevels: { visible: false, count: 3 },
    minimalVolume: 0,
    ignoreZeros: false,
    source: "intrabar",
    buy: UP,
    sell: DOWN,
    pocColor: PRIMARY,
  },
  tpo: {
    // The reference states no default of the TPO line: the Line type's source and line.
    priceSource: lineStyle().priceSource,
    line: lineStyle().line,
    blockSize: 1_800,
    period: "day",
    periods: 1,
    rowSize: { kind: "auto" },
    valueAreaPercent: 70,
    initialBalance: { visible: true, blocks: 2 },
    levels: {
      poc: true,
      vah: true,
      val: true,
      poorHighLow: false,
      singlePrints: false,
      open: false,
      close: false,
      midpoint: false,
    },
    blocks: true,
    letters: true,
    nonValueAreaOpacity: 30,
    volumeProfile: { visible: true, values: true },
    letterColor: themeColor("foreground"),
    valueAreaColor: PRIMARY,
    pocColor: themeColor("short"),
  },
  session_volume_profile: {
    rowsLayout: { kind: "rows", rows: 24 },
    volume: "up_down",
    valueAreaPercent: 70,
    extendPocVaRight: false,
    poc: { visible: true, width: 2 },
    vahVal: false,
    developingPoc: false,
    developingVa: false,
    widthPercent: 100,
    placement: "left",
    values: false,
    up: themeColor("long", 0.3),
    down: themeColor("short", 0.3),
    valueAreaUp: themeColor("long", 0.7),
    valueAreaDown: themeColor("short", 0.7),
    pocColor: PRIMARY,
  },
  heikin_ashi: candleStyle(),
  renko: {
    source: "close",
    boxSize: ATR_BOX,
    wicks: true,
    up: UP,
    down: DOWN,
    borderUp: UP,
    borderDown: DOWN,
    wickUp: UP,
    wickDown: DOWN,
    projection: PROJECTION,
  },
  line_break: { lines: 3, up: UP, down: DOWN, projection: PROJECTION },
  kagi: { reversal: ATR_BOX, up: UP, down: DOWN, projection: PROJECTION },
  point_and_figure: {
    source: "high_low",
    boxSize: ATR_BOX,
    reversal: 3,
    oneStepBack: false,
    up: UP,
    down: DOWN,
    projection: PROJECTION,
  },
};

function candlePart(
  item: JsonFields,
  fallback: ChartCandlePart
): ChartCandlePart {
  return {
    visible: jsonFlag(item, "visible", fallback.visible),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
  };
}

function coloredPart(
  item: JsonFields,
  fallback: ChartColoredPart
): ChartColoredPart {
  return {
    visible: jsonFlag(item, "visible", fallback.visible),
    color: color(item, "color", fallback.color),
  };
}

function seriesLine(
  item: JsonFields,
  fallback: ChartSeriesLine
): ChartSeriesLine {
  return {
    color: color(item, "color", fallback.color),
    width: jsonChoice(CHART_LINE_WIDTHS, item, "width", fallback.width),
  };
}

function projection(
  item: JsonFields,
  fallback: ChartProjectionColors
): ChartProjectionColors {
  return {
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
  };
}

function percentLevel(
  item: JsonFields,
  fallback: ChartPercentLevel
): ChartPercentLevel {
  return {
    visible: jsonFlag(item, "visible", fallback.visible),
    percent: jsonAmount(
      item,
      "percent",
      { min: 1, max: 10_000, integer: false },
      fallback.percent
    ),
  };
}

/** A stored box size; a value of another kind or out of range keeps `fallback`. */
export function decodeBoxSize(
  value: JsonValue | undefined,
  fallback: ChartBoxSize
): ChartBoxSize {
  const item = jsonObject(value);
  switch (item?.["kind"]) {
    case "atr": {
      const length = jsonNumber(item, "length", COUNT);
      return length === null ? fallback : { kind: "atr", length };
    }
    case "traditional": {
      if (item["size"] === null) {
        return { kind: "traditional", size: null };
      }
      const size = jsonNumber(item, "size", POSITIVE);
      return size === null ? fallback : { kind: "traditional", size };
    }
    case "percentage": {
      const percent = jsonNumber(item, "percent", {
        min: Number.MIN_VALUE,
        max: 100,
        integer: false,
      });
      return percent === null ? fallback : { kind: "percentage", percent };
    }
    default:
      return fallback;
  }
}

function rowSize(
  value: JsonValue | undefined,
  fallback: ChartRowSize
): ChartRowSize {
  const item = jsonObject(value);
  switch (item?.["kind"]) {
    case "auto": {
      const atrLength = jsonNumber(item, "atrLength", COUNT);
      return atrLength === null ? fallback : { kind: "auto", atrLength };
    }
    case "ticks": {
      const ticksPerRow = jsonNumber(item, "ticksPerRow", COUNT);
      return ticksPerRow === null ? fallback : { kind: "ticks", ticksPerRow };
    }
    default:
      return fallback;
  }
}

function candle(
  item: JsonFields,
  fallback: ChartCandleTypeStyle
): ChartCandleTypeStyle {
  return {
    colorByPreviousClose: jsonFlag(
      item,
      "colorByPreviousClose",
      fallback.colorByPreviousClose
    ),
    body: candlePart(jsonChild(item, "body"), fallback.body),
    borders: candlePart(jsonChild(item, "borders"), fallback.borders),
    wick: candlePart(jsonChild(item, "wick"), fallback.wick),
  };
}

function bars(
  item: JsonFields,
  fallback: ChartBarsTypeStyle
): ChartBarsTypeStyle {
  return {
    colorByPreviousClose: jsonFlag(
      item,
      "colorByPreviousClose",
      fallback.colorByPreviousClose
    ),
    hlcBars: jsonFlag(item, "hlcBars", fallback.hlcBars),
    thinBars: jsonFlag(item, "thinBars", fallback.thinBars),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
  };
}

function line(
  item: JsonFields,
  fallback: ChartLineTypeStyle
): ChartLineTypeStyle {
  return {
    priceSource: jsonChoice(
      CHART_PRICE_SOURCES,
      item,
      "priceSource",
      fallback.priceSource
    ),
    line: seriesLine(jsonChild(item, "line"), fallback.line),
    lineStyle: jsonChoice(
      CHART_LINE_STYLES,
      item,
      "lineStyle",
      fallback.lineStyle
    ),
  };
}

function area(
  item: JsonFields,
  fallback: ChartAreaTypeStyle
): ChartAreaTypeStyle {
  return {
    priceSource: jsonChoice(
      CHART_PRICE_SOURCES,
      item,
      "priceSource",
      fallback.priceSource
    ),
    line: seriesLine(jsonChild(item, "line"), fallback.line),
    fillTop: color(item, "fillTop", fallback.fillTop),
    fillBottom: color(item, "fillBottom", fallback.fillBottom),
  };
}

function hlcArea(
  item: JsonFields,
  fallback: ChartHlcAreaTypeStyle
): ChartHlcAreaTypeStyle {
  return {
    high: seriesLine(jsonChild(item, "high"), fallback.high),
    low: seriesLine(jsonChild(item, "low"), fallback.low),
    close: seriesLine(jsonChild(item, "close"), fallback.close),
    fillHighClose: color(item, "fillHighClose", fallback.fillHighClose),
    fillCloseLow: color(item, "fillCloseLow", fallback.fillCloseLow),
  };
}

function baseline(
  item: JsonFields,
  fallback: ChartBaselineTypeStyle
): ChartBaselineTypeStyle {
  return {
    priceSource: jsonChoice(
      CHART_PRICE_SOURCES,
      item,
      "priceSource",
      fallback.priceSource
    ),
    baseLevelPercent: jsonAmount(
      item,
      "baseLevelPercent",
      PERCENT,
      fallback.baseLevelPercent
    ),
    topLine: seriesLine(jsonChild(item, "topLine"), fallback.topLine),
    bottomLine: seriesLine(jsonChild(item, "bottomLine"), fallback.bottomLine),
    topFill: color(item, "topFill", fallback.topFill),
    bottomFill: color(item, "bottomFill", fallback.bottomFill),
  };
}

function columns(
  item: JsonFields,
  fallback: ChartColumnsTypeStyle
): ChartColumnsTypeStyle {
  return {
    priceSource: jsonChoice(
      CHART_PRICE_SOURCES,
      item,
      "priceSource",
      fallback.priceSource
    ),
    colorByPreviousClose: jsonFlag(
      item,
      "colorByPreviousClose",
      fallback.colorByPreviousClose
    ),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
  };
}

function highLow(
  item: JsonFields,
  fallback: ChartHighLowTypeStyle
): ChartHighLowTypeStyle {
  return {
    body: color(item, "body", fallback.body),
    borders: coloredPart(jsonChild(item, "borders"), fallback.borders),
    labels: coloredPart(jsonChild(item, "labels"), fallback.labels),
  };
}

function footprint(
  item: JsonFields,
  fallback: ChartFootprintTypeStyle
): ChartFootprintTypeStyle {
  const stacked = jsonChild(item, "stackedLevels");
  return {
    rowSize: rowSize(item?.["rowSize"], fallback.rowSize),
    display: jsonChoice(
      ["cluster", "profile"],
      item,
      "display",
      fallback.display
    ),
    type: jsonChoice(
      ["buy_and_sell", "delta", "total", "ladder"],
      item,
      "type",
      fallback.type
    ),
    gradient: jsonFlag(item, "gradient", fallback.gradient),
    unfinishedAuction: jsonFlag(
      item,
      "unfinishedAuction",
      fallback.unfinishedAuction
    ),
    valueArea: percentLevel(jsonChild(item, "valueArea"), fallback.valueArea),
    poc: jsonFlag(item, "poc", fallback.poc),
    summaryInfo: jsonFlag(item, "summaryInfo", fallback.summaryInfo),
    imbalance: percentLevel(jsonChild(item, "imbalance"), fallback.imbalance),
    stackedLevels: {
      visible: jsonFlag(stacked, "visible", fallback.stackedLevels.visible),
      count: jsonAmount(stacked, "count", COUNT, fallback.stackedLevels.count),
    },
    minimalVolume: jsonAmount(
      item,
      "minimalVolume",
      NON_NEGATIVE,
      fallback.minimalVolume
    ),
    ignoreZeros: jsonFlag(item, "ignoreZeros", fallback.ignoreZeros),
    source: jsonChoice(["intrabar", "ticks"], item, "source", fallback.source),
    buy: color(item, "buy", fallback.buy),
    sell: color(item, "sell", fallback.sell),
    pocColor: color(item, "pocColor", fallback.pocColor),
  };
}

function tpoRowSize(
  value: JsonValue | undefined,
  fallback: ChartTpoTypeStyle["rowSize"]
): ChartTpoTypeStyle["rowSize"] {
  const item = jsonObject(value);
  switch (item?.["kind"]) {
    case "auto":
      return { kind: "auto" };
    case "ticks": {
      const ticksPerRow = jsonNumber(item, "ticksPerRow", COUNT);
      return ticksPerRow === null ? fallback : { kind: "ticks", ticksPerRow };
    }
    default:
      return fallback;
  }
}

function tpo(item: JsonFields, fallback: ChartTpoTypeStyle): ChartTpoTypeStyle {
  const balance = jsonChild(item, "initialBalance");
  const levels = jsonChild(item, "levels");
  const profile = jsonChild(item, "volumeProfile");
  return {
    priceSource: jsonChoice(
      CHART_PRICE_SOURCES,
      item,
      "priceSource",
      fallback.priceSource
    ),
    line: seriesLine(jsonChild(item, "line"), fallback.line),
    blockSize: jsonAmount(
      item,
      "blockSize",
      { min: 1, max: 2_678_400, integer: true },
      fallback.blockSize
    ),
    period: jsonChoice(
      ["day", "week", "month"],
      item,
      "period",
      fallback.period
    ),
    periods: jsonAmount(item, "periods", COUNT, fallback.periods),
    rowSize: tpoRowSize(item?.["rowSize"], fallback.rowSize),
    valueAreaPercent: jsonAmount(
      item,
      "valueAreaPercent",
      PERCENT,
      fallback.valueAreaPercent
    ),
    initialBalance: {
      visible: jsonFlag(balance, "visible", fallback.initialBalance.visible),
      blocks: jsonAmount(
        balance,
        "blocks",
        COUNT,
        fallback.initialBalance.blocks
      ),
    },
    levels: {
      poc: jsonFlag(levels, "poc", fallback.levels.poc),
      vah: jsonFlag(levels, "vah", fallback.levels.vah),
      val: jsonFlag(levels, "val", fallback.levels.val),
      poorHighLow: jsonFlag(levels, "poorHighLow", fallback.levels.poorHighLow),
      singlePrints: jsonFlag(
        levels,
        "singlePrints",
        fallback.levels.singlePrints
      ),
      open: jsonFlag(levels, "open", fallback.levels.open),
      close: jsonFlag(levels, "close", fallback.levels.close),
      midpoint: jsonFlag(levels, "midpoint", fallback.levels.midpoint),
    },
    blocks: jsonFlag(item, "blocks", fallback.blocks),
    letters: jsonFlag(item, "letters", fallback.letters),
    nonValueAreaOpacity: jsonAmount(
      item,
      "nonValueAreaOpacity",
      PERCENT,
      fallback.nonValueAreaOpacity
    ),
    volumeProfile: {
      visible: jsonFlag(profile, "visible", fallback.volumeProfile.visible),
      values: jsonFlag(profile, "values", fallback.volumeProfile.values),
    },
    letterColor: color(item, "letterColor", fallback.letterColor),
    valueAreaColor: color(item, "valueAreaColor", fallback.valueAreaColor),
    pocColor: color(item, "pocColor", fallback.pocColor),
  };
}

function rowsLayout(
  value: JsonValue | undefined,
  fallback: ChartSessionProfileTypeStyle["rowsLayout"]
): ChartSessionProfileTypeStyle["rowsLayout"] {
  const item = jsonObject(value);
  switch (item?.["kind"]) {
    case "rows": {
      const rows = jsonNumber(item, "rows", COUNT);
      return rows === null ? fallback : { kind: "rows", rows };
    }
    case "ticks": {
      const ticksPerRow = jsonNumber(item, "ticksPerRow", COUNT);
      return ticksPerRow === null ? fallback : { kind: "ticks", ticksPerRow };
    }
    default:
      return fallback;
  }
}

function sessionProfile(
  item: JsonFields,
  fallback: ChartSessionProfileTypeStyle
): ChartSessionProfileTypeStyle {
  const poc = jsonChild(item, "poc");
  return {
    rowsLayout: rowsLayout(item?.["rowsLayout"], fallback.rowsLayout),
    volume: jsonChoice(
      ["up_down", "total", "delta"],
      item,
      "volume",
      fallback.volume
    ),
    valueAreaPercent: jsonAmount(
      item,
      "valueAreaPercent",
      PERCENT,
      fallback.valueAreaPercent
    ),
    extendPocVaRight: jsonFlag(
      item,
      "extendPocVaRight",
      fallback.extendPocVaRight
    ),
    poc: {
      visible: jsonFlag(poc, "visible", fallback.poc.visible),
      width: jsonChoice(CHART_LINE_WIDTHS, poc, "width", fallback.poc.width),
    },
    vahVal: jsonFlag(item, "vahVal", fallback.vahVal),
    developingPoc: jsonFlag(item, "developingPoc", fallback.developingPoc),
    developingVa: jsonFlag(item, "developingVa", fallback.developingVa),
    widthPercent: jsonAmount(
      item,
      "widthPercent",
      { min: 1, max: 100, integer: false },
      fallback.widthPercent
    ),
    placement: jsonChoice(
      ["left", "right"],
      item,
      "placement",
      fallback.placement
    ),
    values: jsonFlag(item, "values", fallback.values),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
    valueAreaUp: color(item, "valueAreaUp", fallback.valueAreaUp),
    valueAreaDown: color(item, "valueAreaDown", fallback.valueAreaDown),
    pocColor: color(item, "pocColor", fallback.pocColor),
  };
}

function renko(
  item: JsonFields,
  fallback: ChartRenkoTypeStyle
): ChartRenkoTypeStyle {
  return {
    source: jsonChoice(["close", "ohlc"], item, "source", fallback.source),
    boxSize: decodeBoxSize(item?.["boxSize"], fallback.boxSize),
    wicks: jsonFlag(item, "wicks", fallback.wicks),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
    borderUp: color(item, "borderUp", fallback.borderUp),
    borderDown: color(item, "borderDown", fallback.borderDown),
    wickUp: color(item, "wickUp", fallback.wickUp),
    wickDown: color(item, "wickDown", fallback.wickDown),
    projection: projection(jsonChild(item, "projection"), fallback.projection),
  };
}

function lineBreak(
  item: JsonFields,
  fallback: ChartLineBreakTypeStyle
): ChartLineBreakTypeStyle {
  return {
    lines: jsonAmount(
      item,
      "lines",
      { min: 1, max: 100, integer: true },
      fallback.lines
    ),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
    projection: projection(jsonChild(item, "projection"), fallback.projection),
  };
}

function kagi(
  item: JsonFields,
  fallback: ChartKagiTypeStyle
): ChartKagiTypeStyle {
  return {
    reversal: decodeBoxSize(item?.["reversal"], fallback.reversal),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
    projection: projection(jsonChild(item, "projection"), fallback.projection),
  };
}

function pointAndFigure(
  item: JsonFields,
  fallback: ChartPointAndFigureTypeStyle
): ChartPointAndFigureTypeStyle {
  return {
    source: jsonChoice(["high_low", "close"], item, "source", fallback.source),
    boxSize: decodeBoxSize(item?.["boxSize"], fallback.boxSize),
    reversal: jsonAmount(
      item,
      "reversal",
      { min: 1, max: 100, integer: true },
      fallback.reversal
    ),
    oneStepBack: jsonFlag(item, "oneStepBack", fallback.oneStepBack),
    up: color(item, "up", fallback.up),
    down: color(item, "down", fallback.down),
    projection: projection(jsonChild(item, "projection"), fallback.projection),
  };
}

/**
 * Stored chart-type settings: each type, part and field that is missing or invalid takes its
 * default, so a stored value of an older version keeps every field it has.
 */
export function decodeChartTypeStyles(
  value: JsonValue | undefined
): ChartTypeStyles {
  const item = jsonObject(value);
  const d = DEFAULT_CHART_TYPE_STYLES;
  return {
    bars: bars(jsonChild(item, "bars"), d.bars),
    candles: candle(jsonChild(item, "candles"), d.candles),
    hollow_candles: candle(jsonChild(item, "hollow_candles"), d.hollow_candles),
    volume_candles: candle(jsonChild(item, "volume_candles"), d.volume_candles),
    line: line(jsonChild(item, "line"), d.line),
    line_with_markers: line(
      jsonChild(item, "line_with_markers"),
      d.line_with_markers
    ),
    step_line: line(jsonChild(item, "step_line"), d.step_line),
    area: area(jsonChild(item, "area"), d.area),
    hlc_area: hlcArea(jsonChild(item, "hlc_area"), d.hlc_area),
    baseline: baseline(jsonChild(item, "baseline"), d.baseline),
    columns: columns(jsonChild(item, "columns"), d.columns),
    high_low: highLow(jsonChild(item, "high_low"), d.high_low),
    volume_footprint: footprint(
      jsonChild(item, "volume_footprint"),
      d.volume_footprint
    ),
    tpo: tpo(jsonChild(item, "tpo"), d.tpo),
    session_volume_profile: sessionProfile(
      jsonChild(item, "session_volume_profile"),
      d.session_volume_profile
    ),
    heikin_ashi: candle(jsonChild(item, "heikin_ashi"), d.heikin_ashi),
    renko: renko(jsonChild(item, "renko"), d.renko),
    line_break: lineBreak(jsonChild(item, "line_break"), d.line_break),
    kagi: kagi(jsonChild(item, "kagi"), d.kagi),
    point_and_figure: pointAndFigure(
      jsonChild(item, "point_and_figure"),
      d.point_and_figure
    ),
  };
}
