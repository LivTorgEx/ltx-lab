import type {
  Bounding,
  CandleLastPriceMarkExtendTextPosition,
  CandleLastPriceMarkExtendTextStyle,
  CandleLastPriceMarkStyle,
  Chart,
  DeepPartial,
  FormatExtendText,
  Indicator,
  IndicatorFilter,
  KLineData,
  LastValueMarkTextStyle,
  Nullable,
  Overlay,
  OverlayFilter,
  Styles,
  YAxis,
} from "klinecharts";

import type { KLineQueryParams } from "../data/klineQuery";
import type { ChartSettingsScale } from "../types/client/chart";
import type { KLineRawPrices } from "../types/klinecharts-augment";
import { rowNumber } from "../utils/indicatorTooltip";
import type { ChartTheme } from "./chartTheme";
import { COUNTDOWN_UPDATE_MS, countdownText } from "./countdown";
import { DEFAULT_SCALE } from "./scaleSettings";

/** Index of the symbol name in `candle.priceMark.last.extendTexts` (above the last price). */
export const SYMBOL_NAME_TEXT = 0;

/** Index of the countdown in `candle.priceMark.last.extendTexts` (under the last price). */
export const COUNTDOWN_TEXT = 1;

/** Text size of the price-axis labels, px (klinecharts' last price label). */
export const PRICE_LABEL_TEXT_SIZE = 12;

/** Vertical padding of the price-axis labels, px (klinecharts' last price label). */
export const PRICE_LABEL_PADDING = 4;

/** Height of one price-axis label, px. */
export const PRICE_LABEL_HEIGHT =
  PRICE_LABEL_TEXT_SIZE + 2 * PRICE_LABEL_PADDING;

/** The box of a price-axis label: its width and the space on each side of its text, px. */
export type PriceLabelBox = {
  width: number;
  paddingLeft: number;
  paddingRight: number;
};

/**
 * The box of a price-axis label with a text `textWidth` px wide that starts on the `align` side:
 * the text with `PRICE_LABEL_PADDING` on each side, widened to `minWidth` when that is wider.
 * The added width is on the other side, so the text keeps its place.
 */
export function priceLabelBox(
  textWidth: number,
  minWidth: number,
  align: "left" | "right"
): PriceLabelBox {
  const width = Math.max(textWidth + 2 * PRICE_LABEL_PADDING, minWidth);
  const added = width - textWidth - 2 * PRICE_LABEL_PADDING;
  return {
    width,
    paddingLeft: PRICE_LABEL_PADDING + (align === "right" ? added : 0),
    paddingRight: PRICE_LABEL_PADDING + (align === "left" ? added : 0),
  };
}

/** What the price marks show (Settings → Scales and lines, the price-axis Labels and Lines). */
export type PriceMarkSpec = {
  labels: ChartSettingsScale["labels"];
  lines: ChartSettingsScale["lines"];
  /** Display row "Y-axis" (`scale.visible`). */
  axisVisible: boolean;
  /** The countdown can be shown on this chart (a time-based type on a non-month interval). */
  countdownAvailable: boolean;
  /**
   * The Simulation's forecast candles are in the data: klinecharts would draw the last price
   * mark at the forecast end, with a countdown into the future, so it is hidden.
   */
  forecast: boolean;
  theme: Pick<ChartTheme, "fontFamily" | "foreground">;
};

/**
 * One entry of `extendTexts`. `setStyles` merges arrays entry by entry, so both entries are
 * always passed with every field.
 */
function extendText(
  position: CandleLastPriceMarkExtendTextPosition,
  show: boolean,
  updateInterval: number,
  theme: PriceMarkSpec["theme"]
): CandleLastPriceMarkExtendTextStyle {
  return {
    show,
    position,
    updateInterval: show ? updateInterval : 0,
    style: "fill",
    color: theme.foreground,
    size: PRICE_LABEL_TEXT_SIZE - 1,
    family: theme.fontFamily,
    weight: "normal",
    paddingLeft: 4,
    paddingTop: 2,
    paddingRight: 4,
    paddingBottom: 2,
    borderStyle: "solid",
    borderSize: 0,
    borderColor: "transparent",
    borderDashedValue: [2, 2],
    borderRadius: 2,
    // `null`: the last price label's up or down colour.
    backgroundColor: null,
  };
}

/**
 * The price-mark style fragment for the style composer: the last price
 * label and line, the symbol name above it and the countdown under it, the indicator value
 * labels, and the Y-axis row. klinecharts' own in-pane high and low marks are always off: it
 * cuts their price text at the pane's edge, so the main series draws them
 * (`display/highLowMarks.ts`, Display row "High and low marks"). While forecast candles are in
 * the data the last price label, line, symbol name and countdown are off.
 */
export function priceMarkStyles(spec: PriceMarkSpec): DeepPartial<Styles> {
  const { labels, lines, theme } = spec;
  const countdown = labels.countdown && spec.countdownAvailable;
  return {
    candle: {
      priceMark: {
        show: true,
        high: { show: false },
        low: { show: false },
        last: {
          show: !spec.forecast && (labels.lastPrice || lines.price),
          line: { show: lines.price },
          text: { show: labels.lastPrice },
          extendTexts: [
            extendText("above_price", labels.symbolName, 0, theme),
            extendText("below_price", countdown, COUNTDOWN_UPDATE_MS, theme),
          ],
        },
      },
    },
    indicator: {
      lastValueMark: {
        show: labels.indicatorValues,
        text: { show: labels.indicatorValues },
      },
    },
    yAxis: { show: spec.axisVisible },
  };
}

/** What the texts around the last price read. */
export type ExtendTextSpec = {
  /** The Symbol name label at draw time; `null` = off. */
  symbolName: () => string | null;
  /** The chart interval for the countdown, seconds; `null` = no countdown. */
  countdownTimeframe: number | null;
  /**
   * The chart's bars are live (realtime feed on, no bar replay): the countdown goes on to the
   * bar now forming once the last bar has closed (`countdownText`).
   */
  live: boolean;
  now: () => number;
};

/**
 * `formatter.formatExtendText` of the chart: the symbol name above the last price and the
 * countdown to the bar's close under it (`data` is the last bar). An empty text is not drawn.
 */
export function priceMarkExtendText(spec: ExtendTextSpec): FormatExtendText {
  return ({ data, index }) => {
    switch (index) {
      case SYMBOL_NAME_TEXT:
        return spec.symbolName() ?? "";
      case COUNTDOWN_TEXT:
        return spec.countdownTimeframe === null
          ? ""
          : countdownText(
              data.timestamp,
              spec.countdownTimeframe,
              spec.now(),
              spec.live
            );
      default:
        return "";
    }
  };
}

/** Decimals of a price when the chart has no symbol yet. */
export const DEFAULT_PRICE_PRECISION = 2;

/** `price` as the price axis writes it: the symbol's precision, thousands separator, decimal fold. */
export function formatAxisPrice(
  chart: Pick<Chart, "getSymbol" | "getThousandsSeparator" | "getDecimalFold">,
  price: number
): string {
  const precision =
    chart.getSymbol()?.pricePrecision ?? DEFAULT_PRICE_PRECISION;
  return chart
    .getDecimalFold()
    .format(chart.getThousandsSeparator().format(price.toFixed(precision)));
}

/** What a price level marks; its colour comes from the kind (`priceLevelColor`). */
export type PriceLevelKind =
  | "previous_close"
  | "high"
  | "low"
  | "bid"
  | "ask"
  | "indicator";

/**
 * Where a level's label is drawn. `axis`: on the price axis at the level's pixel (No
 * overlapping labels moves it). `beside_axis`: in the pane against the axis, at the pixel of
 * klinecharts' indicator value label (`lastValueMark`), so the two read as one label
 * ("SMA 0.007214"); it is not moved, as klinecharts' value label cannot move.
 */
export type PriceLabelPlace = "axis" | "beside_axis";

/** One label and line on the price axis (`overlays/priceLevel.ts`). */
export type PriceLevel = {
  id: string;
  kind: PriceLevelKind;
  price: number;
  /** Text of the axis label; the price when empty. */
  text: string;
  label: boolean;
  line: boolean;
  /** The colour of an indicator's level (its line colour); the kind's colour otherwise. */
  color: string | null;
  place: PriceLabelPlace;
};

/** The real high and low a Heikin Ashi bar keeps next to its drawn ones. */
type RawHighLow = Partial<Pick<KLineRawPrices, "rawHigh" | "rawLow">>;

/** A bar's real prices: Heikin Ashi bars keep the raw ones (`rawHigh`, …). */
function rawHigh(bar: KLineData & RawHighLow): number {
  return bar.rawHigh ?? bar.high;
}

function rawLow(bar: KLineData & RawHighLow): number {
  return bar.rawLow ?? bar.low;
}

/** The highest high and the lowest low of `bars`, or `null` without bars. */
export function highLowOf(
  bars: readonly KLineData[]
): { high: number; low: number } | null {
  let high = Number.NEGATIVE_INFINITY;
  let low = Number.POSITIVE_INFINITY;
  for (const bar of bars) {
    const barHigh = rawHigh(bar);
    const barLow = rawLow(bar);
    if (Number.isFinite(barHigh)) {
      high = Math.max(high, barHigh);
    }
    if (Number.isFinite(barLow)) {
      low = Math.min(low, barLow);
    }
  }
  return high >= low ? { high, low } : null;
}

/** One daily bar: its open time (ms) and close. */
export type DailyClose = { time: number; close: number };

const DAY_MS = 86_400_000;

/**
 * The close of the last completed day at `now`: the newest daily bar that closed by then. The
 * provider's day boundaries are kept (the bar's own open time).
 */
export function previousDayClose(
  dailyBars: readonly DailyClose[],
  now: number
): number | null {
  let best: DailyClose | null = null;
  for (const bar of dailyBars) {
    if (
      bar.time + DAY_MS <= now &&
      Number.isFinite(bar.close) &&
      (best === null || bar.time > best.time)
    ) {
      best = bar;
    }
  }
  return best === null ? null : best.close;
}

/** Daily bars the previous day close is read from: the current UTC day and the two before it. */
const PREVIOUS_CLOSE_DAYS = 3;

/** The open time (ms) of the UTC day that holds `time`. */
export function utcDayStart(time: number): number {
  return Math.floor(time / DAY_MS) * DAY_MS;
}

/** The open time (ms) of the UTC day after the one that holds `time`. */
export function nextUtcDayStart(time: number): number {
  return utcDayStart(time) + DAY_MS;
}

/**
 * The daily bars request of the previous day close on the UTC day that holds `now`: that day
 * and the two days before it. The range lets the data source check that it has these days and
 * load them when it has not; without a range it answers with the newest days it has stored,
 * which can be days old. With three days the last closed day is in the range also when the
 * provider's day does not start at 00:00 UTC. The request is the same all day.
 */
export function previousCloseBarsParams(
  now: number
): Required<KLineQueryParams> {
  const today = utcDayStart(now);
  return {
    timeStart: today - (PREVIOUS_CLOSE_DAYS - 1) * DAY_MS,
    timeEnd: today + DAY_MS,
    timeframe: DAY_MS / 1_000,
    limit: PREVIOUS_CLOSE_DAYS,
  };
}

/** The value of an indicator's first figure at the last bar, for its name label. */
export type IndicatorLastValue = {
  id: string;
  name: string;
  value: number;
  color: string;
};

/** What the price levels are built from. */
export type PriceLevelInput = {
  labels: ChartSettingsScale["labels"];
  lines: ChartSettingsScale["lines"];
  /** The visible bars (high and low levels). */
  visibleBars: readonly KLineData[];
  /** The previous day close; `null` when not known or not offered (1D and longer). */
  previousClose: number | null;
  bid: number | null;
  ask: number | null;
  indicators: readonly IndicatorLastValue[];
};

function level(
  id: string,
  kind: PriceLevelKind,
  price: number | null,
  label: boolean,
  line: boolean,
  text: string = "",
  color: string | null = null,
  place: PriceLabelPlace = "axis"
): PriceLevel[] {
  return price !== null && Number.isFinite(price) && (label || line)
    ? [{ id, kind, price, text, label, line, color, place }]
    : [];
}

/**
 * The name labels of `indicators` (Labels › Indicators and financials name), each at its last
 * value on the price axis of the pane it is drawn in: the price pane or a pane of its own. With
 * Indicators and financials value labels on, klinecharts draws the value on that axis at the
 * same pixel, so the name goes beside it instead of over it.
 */
export function indicatorNameLevels(
  labels: ChartSettingsScale["labels"],
  indicators: readonly IndicatorLastValue[]
): PriceLevel[] {
  return indicators.flatMap((indicator) =>
    level(
      `indicator_${indicator.id}`,
      "indicator",
      indicator.value,
      labels.indicatorNames,
      false,
      indicator.name,
      indicator.color,
      labels.indicatorValues ? "beside_axis" : "axis"
    )
  );
}

/**
 * The levels the Labels and Lines settings turn on in the price pane: previous day
 * close, the visible range's high and low, bid and ask, and the name of each indicator on the
 * price axis (`indicatorNameLevels`).
 */
export function priceLevels(input: PriceLevelInput): PriceLevel[] {
  const { labels, lines } = input;
  const highLow = highLowOf(input.visibleBars);
  return [
    ...level(
      "previous_close",
      "previous_close",
      input.previousClose,
      labels.prevDayClose,
      lines.prevDayClose
    ),
    ...level(
      "high",
      "high",
      highLow?.high ?? null,
      labels.highLow,
      lines.highLow
    ),
    ...level("low", "low", highLow?.low ?? null, labels.highLow, lines.highLow),
    ...level("ask", "ask", input.ask, labels.bidAsk, lines.bidAsk),
    ...level("bid", "bid", input.bid, labels.bidAsk, lines.bidAsk),
    ...indicatorNameLevels(labels, input.indicators),
  ];
}

/** The colour of a level of `kind` in the chart theme (unverified). */
export function priceLevelColor(
  kind: PriceLevelKind,
  theme: Pick<ChartTheme, "foreground" | "long" | "short" | "primary">
): string {
  switch (kind) {
    case "previous_close":
      return theme.primary;
    case "high":
    case "low":
      return theme.foreground;
    case "bid":
      return theme.long;
    case "ask":
      return theme.short;
    case "indicator":
      return theme.foreground;
  }
}

/** A side of the label No overlapping labels cannot move. */
export type LabelSide = "above" | "below";

/** A label's place on the axis: the level's pixel and the label's height. */
export type LabelSlot = {
  y: number;
  height: number;
  /** The side of the fixed label it takes when it is on the same pixel; below when missing. */
  onFixed?: LabelSide;
  /**
   * The side of the fixed labels it took in the last draw (`labelSides`): it stays on that side
   * while it would cover them on its row; by its price when missing.
   */
  keepSide?: LabelSide;
};

/**
 * A label No overlapping labels cannot move (klinecharts' last price label, an indicator's value
 * label): the pixel of its price, and the top and bottom of all it draws on the axis.
 */
export type FixedLabel = { y: number; top: number; bottom: number };

/** What `lastPriceLabel` reads of `candle.priceMark`. */
export type LastPriceMarkSize = {
  show: boolean;
  last: Pick<CandleLastPriceMarkStyle, "show"> & {
    text: Pick<
      CandleLastPriceMarkStyle["text"],
      "show" | "size" | "paddingTop" | "paddingBottom"
    >;
    extendTexts: readonly Pick<
      CandleLastPriceMarkExtendTextStyle,
      "show" | "position" | "size" | "paddingTop" | "paddingBottom"
    >[];
  };
};

/** Where klinecharts keeps its last price label: 5% under the top, 2% over the bottom. */
const LAST_PRICE_MIN_Y = 0.05;
const LAST_PRICE_MAX_Y = 0.98;

/**
 * klinecharts' last price label on an axis `height` high, with the texts above and under it
 * (`CandleLastPriceLabelView`): `closeY` is the last close's pixel and `extendText` the
 * formatter's text of each `extendTexts` entry. `null` when the label is not drawn.
 */
export function lastPriceLabel(
  priceMark: LastPriceMarkSize,
  closeY: number,
  height: number,
  extendText: (index: number) => string
): FixedLabel | null {
  const { last } = priceMark;
  const { text } = last;
  if (!priceMark.show || !last.show || !text.show) {
    return null;
  }
  // Where it is drawn (`convertToNicePixel`); the sides are told apart at the price's pixel.
  const y = Math.round(
    Math.max(
      height * LAST_PRICE_MIN_Y,
      Math.min(closeY, height * LAST_PRICE_MAX_Y)
    )
  );
  const textHeight = text.paddingTop + text.size + text.paddingBottom;
  let top = y - textHeight / 2;
  let bottom = y + textHeight / 2;
  let aboveY = y - text.size / 2 - text.paddingTop;
  let belowY = y + text.size / 2 + text.paddingBottom;
  last.extendTexts.forEach((item, index) => {
    if (!item.show || extendText(index).length === 0) {
      return;
    }
    const itemHeight = item.paddingTop + item.size + item.paddingBottom;
    if (item.position === "above_price") {
      aboveY -= item.paddingBottom + item.size / 2;
      top = Math.min(top, aboveY - itemHeight / 2);
      aboveY -= item.size / 2 + item.paddingTop;
    } else {
      belowY += item.paddingTop + item.size / 2;
      bottom = Math.max(bottom, belowY + itemHeight / 2);
      belowY += item.size / 2 + item.paddingBottom;
    }
  });
  return { y: closeY, top, bottom };
}

/** What `chartLastPriceLabel` reads of the chart; a klinecharts `Chart` fits it. */
export type LastPriceLabelChart = Pick<Chart, "getDataList"> & {
  getStyles: () => { candle: { priceMark: LastPriceMarkSize } };
  getFormatter: () => { formatExtendText: FormatExtendText };
};

/**
 * klinecharts' last price label of `chart` (`lastPriceLabel`) on the price pane's axis,
 * `height` high, where `priceY` gives the pixel of a price; `null` without bars or when it is
 * not drawn.
 */
export function chartLastPriceLabel(
  chart: LastPriceLabelChart,
  priceY: (price: number) => number | null,
  height: number
): FixedLabel | null {
  const bars = chart.getDataList();
  const last = bars[bars.length - 1];
  const closeY = last === undefined ? null : priceY(last.close);
  if (last === undefined || closeY === null) {
    return null;
  }
  const { formatExtendText } = chart.getFormatter();
  return lastPriceLabel(
    chart.getStyles().candle.priceMark,
    closeY,
    height,
    (index) => formatExtendText({ type: "last_price", data: last, index })
  );
}

/** What `indicatorValueLabels` reads of `indicator.lastValueMark` (the indicator value labels). */
export type IndicatorValueMarkSize = {
  show: boolean;
  text: Pick<LastValueMarkTextStyle, "size" | "paddingTop" | "paddingBottom">;
};

/** The fields of an indicator `indicatorValueLabels` reads. */
type ValueLabelKeys = "yAxisId" | "visible" | "figures" | "result";

/** What `indicatorValueLabels` reads of an indicator; a klinecharts `Indicator` fits it. */
export type ValueLabelIndicator<D> = Pick<Indicator<D>, ValueLabelKeys>;

/**
 * klinecharts' indicator value labels on the axis `yAxis` (`IndicatorLastValueView`): for each
 * visible indicator of `indicators` on that axis, one label per figure with a type whose value
 * at bar `dataIndex` is a number, drawn at the value's `convertToNicePixel`. None while `mark`
 * is off.
 */
export function indicatorValueLabels<D>(
  mark: IndicatorValueMarkSize,
  indicators: readonly ValueLabelIndicator<D>[],
  yAxis: Pick<YAxis, "id" | "convertToPixel" | "convertToNicePixel">,
  dataIndex: number
): FixedLabel[] {
  if (!mark.show) {
    return [];
  }
  const { text } = mark;
  const half = (text.paddingTop + text.size + text.paddingBottom) / 2;
  return indicators.flatMap((indicator): FixedLabel[] => {
    const row = indicator.result[dataIndex];
    if (
      !indicator.visible ||
      indicator.yAxisId !== yAxis.id ||
      typeof row !== "object" ||
      row === null
    ) {
      return [];
    }
    return indicator.figures.flatMap((figure): FixedLabel[] => {
      const value =
        figure.type === undefined ? null : rowNumber(row, figure.key);
      if (value === null) {
        return [];
      }
      const drawnAt = yAxis.convertToNicePixel(value);
      return [
        {
          y: yAxis.convertToPixel(value),
          top: drawnAt - half,
          bottom: drawnAt + half,
        },
      ];
    });
  });
}

/** No overlapping labels per chart, for the axis labels overlays draw at paint time. */
const NO_OVERLAP = new WeakMap<object, boolean>();

/** Sets the No overlapping labels choice of `chart` that `noOverlappingLabels` reads. */
export function setNoOverlappingLabels(chart: object, on: boolean): void {
  NO_OVERLAP.set(chart, on);
}

/** The No overlapping labels choice of `chart`; the setting's default until it is set. */
export function noOverlappingLabels(chart: object): boolean {
  return NO_OVERLAP.get(chart) ?? DEFAULT_SCALE.noOverlap;
}

/** What `overlayAxisFixedLabel` reads of an overlay's price-axis figure callback. */
export type OverlayAxisLabelParams = {
  chart: LastPriceLabelChart;
  yAxis: Nullable<Pick<YAxis, "isInCandle" | "convertToPixel">>;
  bounding: Pick<Bounding, "height">;
};

/**
 * The label an overlay's price-axis label keeps clear of (`clearOfFixedLabel`): klinecharts'
 * last price label, when the overlay is in the price pane and No overlapping labels is on
 * (`noOverlappingLabels`). `null` in other panes, with the setting off or when it is not drawn.
 * klinecharts hands the overlay its pane's default axis, where it also draws the last price.
 */
export function overlayAxisFixedLabel({
  chart,
  yAxis,
  bounding,
}: OverlayAxisLabelParams): FixedLabel | null {
  if (yAxis === null || !yAxis.isInCandle() || !noOverlappingLabels(chart)) {
    return null;
  }
  return chartLastPriceLabel(
    chart,
    (price) => yAxis.convertToPixel(price),
    bounding.height
  );
}

/** What `overlayAxisFixedLabels` reads of the chart; a klinecharts `Chart` fits it. */
export type OverlayAxisLabelChart = Pick<Chart, "getDataList"> & {
  getStyles: () => {
    candle: { priceMark: LastPriceMarkSize };
    indicator: { lastValueMark: IndicatorValueMarkSize };
  };
  getFormatter: () => { formatExtendText: FormatExtendText };
  getIndicators: (
    filter: Pick<IndicatorFilter, "paneId">
  ) => readonly Pick<Indicator, ValueLabelKeys>[];
};

/** What `overlayAxisFixedLabels` reads of an overlay's price-axis figure callback. */
export type OverlayAxisLabelsParams = {
  chart: OverlayAxisLabelChart;
  overlay: Pick<Overlay, "paneId">;
  yAxis: Nullable<
    Pick<YAxis, "id" | "isInCandle" | "convertToPixel" | "convertToNicePixel">
  >;
  bounding: Pick<Bounding, "height">;
};

/**
 * The labels an overlay's axis label keeps clear of (`separateLabelsAround`) while No overlapping
 * labels is on (`noOverlappingLabels`), in any pane: klinecharts' last price label in the price
 * pane (`overlayAxisFixedLabel`) and the value labels of the indicators on the overlay's axis
 * (`indicatorValueLabels`). None with the setting off or without an axis.
 */
export function overlayAxisFixedLabels(
  params: OverlayAxisLabelsParams
): FixedLabel[] {
  const { chart, overlay, yAxis } = params;
  if (yAxis === null || !noOverlappingLabels(chart)) {
    return [];
  }
  const lastPrice = overlayAxisFixedLabel(params);
  const values = indicatorValueLabels(
    chart.getStyles().indicator.lastValueMark,
    chart.getIndicators({ paneId: overlay.paneId }),
    yAxis,
    chart.getDataList().length - 1
  );
  return lastPrice === null ? values : [lastPrice, ...values];
}

/** What `paneAxisLabels` reads of a pane's overlays; a klinecharts `Overlay` fits it. */
export type PaneAxisLabelOverlay = Pick<
  Overlay,
  "id" | "name" | "paneId" | "visible" | "points" | "extendData"
>;

/**
 * The row the price-axis label of `overlay` is drawn on before No overlapping labels moves it,
 * from the pixel `y` of its first point's price in a pane `height` px tall; `null` when the
 * overlay draws no price-axis label. klinecharts gives the data of other overlays untyped.
 */
export type PaneAxisLabelRow = (
  overlay: PaneAxisLabelOverlay,
  y: number,
  height: number
) => number | null;

/**
 * An overlay template whose price-axis labels are placed together (`registerPaneAxisLabel`): its
 * label rows, and whether its labels keep their side of the fixed labels (`LabelSlot.keepSide`).
 */
type PaneAxisLabelTemplate = { row: PaneAxisLabelRow; keepsSide: boolean };

/** The overlay templates whose price-axis labels are placed together. */
const PANE_AXIS_LABEL_ROWS = new Map<string, PaneAxisLabelTemplate>();

/**
 * Places the price-axis labels of the overlays of the template `name` together with the other
 * overlay labels of their pane (`paneAxisLabels`); `row` gives where an overlay's label is drawn.
 * `keepsSide`: a label of it that would cover a fixed label on its row (klinecharts' last price
 * label, an indicator's value label) stays on the side it took in the last draw until it is
 * clear of them on its row, so a last price that moves back and forth over its price does not
 * flip it from one side to the other; else it goes to the side of its price.
 */
export function registerPaneAxisLabel(
  name: string,
  row: PaneAxisLabelRow,
  keepsSide = false
): void {
  PANE_AXIS_LABEL_ROWS.set(name, { row, keepsSide });
}

/**
 * The side of the fixed labels each label that keeps its side took in the last draw
 * (`registerPaneAxisLabel`), by chart, pane and overlay id.
 */
const KEPT_SIDES = new WeakMap<object, Map<string, Map<string, LabelSide>>>();

/**
 * The price-axis labels of a pane's overlays that No overlapping labels places together
 * (`paneAxisLabels`), in the chart's overlay order, and the index of the overlay's own label.
 * `keepSides`: keeps the side each of them takes (`labelSides`, in the order of `slots`) for the
 * next draw; only when one of them keeps its side.
 */
export type PaneAxisLabels = {
  slots: readonly LabelSlot[];
  own: number;
  keepSides?: (sides: readonly (LabelSide | null)[]) => void;
};

/** What `paneAxisLabels` reads of the chart; a klinecharts `Chart` fits it. */
export type PaneAxisLabelsChart = {
  getOverlays: (
    filter: Pick<OverlayFilter, "paneId">
  ) => readonly PaneAxisLabelOverlay[];
};

/** What `paneAxisLabels` reads of an overlay's price-axis figure callback. */
export type PaneAxisLabelsParams = {
  chart: PaneAxisLabelsChart;
  overlay: Pick<Overlay, "id" | "paneId">;
  yAxis: Nullable<Pick<YAxis, "convertToPixel">>;
  bounding: Pick<Bounding, "height">;
};

/**
 * The price-axis labels No overlapping labels places together with the label of `overlay`:
 * one per shown overlay of its pane whose template is registered (`registerPaneAxisLabel`:
 * horizontal lines and rays, crosslines, alerts, open orders; also one being drawn) and that
 * draws a label, at its row, in the chart's overlay order. Every overlay of the pane reads the
 * same list, so each places the labels the same way and draws its own. `null` with No
 * overlapping labels off (`noOverlappingLabels`), without an axis, or when the overlay is not
 * in the list.
 */
export function paneAxisLabels({
  chart,
  overlay,
  yAxis,
  bounding,
}: PaneAxisLabelsParams): PaneAxisLabels | null {
  if (yAxis === null || !noOverlappingLabels(chart)) {
    return null;
  }
  const panes =
    KEPT_SIDES.get(chart) ?? new Map<string, Map<string, LabelSide>>();
  KEPT_SIDES.set(chart, panes);
  const kept = panes.get(overlay.paneId);
  const labels = chart
    .getOverlays({ paneId: overlay.paneId })
    .flatMap((other): { id: string; keepsSide: boolean; slot: LabelSlot }[] => {
      const template = PANE_AXIS_LABEL_ROWS.get(other.name);
      const value = other.points[0]?.value;
      // klinecharts adds the overlay being drawn whatever its pane.
      if (
        template === undefined ||
        value === undefined ||
        other.paneId !== overlay.paneId ||
        !other.visible
      ) {
        return [];
      }
      const y = template.row(
        other,
        yAxis.convertToPixel(value),
        bounding.height
      );
      if (y === null) {
        return [];
      }
      const keepSide = template.keepsSide ? kept?.get(other.id) : undefined;
      return [
        {
          id: other.id,
          keepsSide: template.keepsSide,
          slot: {
            y,
            height: PRICE_LABEL_HEIGHT,
            ...(keepSide === undefined ? {} : { keepSide }),
          },
        },
      ];
    });
  const own = labels.findIndex(({ id }) => id === overlay.id);
  if (own < 0) {
    return null;
  }
  const slots = labels.map(({ slot }) => slot);
  if (!labels.some(({ keepsSide }) => keepsSide)) {
    return { slots, own };
  }
  return {
    slots,
    own,
    keepSides: (sides) => {
      const next = new Map<string, LabelSide>();
      labels.forEach(({ id, keepsSide }, index) => {
        const side = sides[index];
        if (keepsSide && side !== null && side !== undefined) {
          next.set(id, side);
        }
      });
      panes.set(overlay.paneId, next);
    },
  };
}

/**
 * The centre of an overlay's price-axis label drawn on row `y` of an axis `height` px tall. No
 * overlapping labels places it with the labels of the pane's other overlays (`labels`,
 * `paneAxisLabels`; its own label alone without them), apart from each other and off `fixed`
 * (`overlayAxisFixedLabels`: klinecharts' last price label and indicator value labels, which
 * cannot move), with `separateLabelsAround`. Nothing to keep apart from keeps it on `y`. The
 * sides the labels take are kept for the next draw (`PaneAxisLabels.keepSides`); every overlay of
 * the pane keeps the same ones in a draw, so each places the labels the same way.
 */
export function paneAxisLabelY(
  y: number,
  height: number,
  fixed: readonly FixedLabel[],
  labels: PaneAxisLabels | null
): number {
  const { slots, own } = labels ?? {
    slots: [{ y, height: PRICE_LABEL_HEIGHT }],
    own: 0,
  };
  labels?.keepSides?.(labelSides(slots, fixed));
  return separateLabelsAround(slots, height, fixed)[own] ?? y;
}

/**
 * No overlapping labels for one label that is placed on its own (a drawing's price label): its
 * centre, so that it does not cover `fixed` (`clearOfFixedLabels` with one fixed label).
 */
export function clearOfFixedLabel(
  slot: LabelSlot,
  height: number,
  fixed: FixedLabel | null
): number {
  return clearOfFixedLabels(slot, height, fixed === null ? [] : [fixed]);
}

/**
 * No overlapping labels for one label that is placed on its own (a drawing's price label): its
 * centre, so that it covers none of `fixed` (klinecharts' last price and indicator value labels,
 * which can cover each other). A label that covers one goes next to the one whose price is
 * nearest, on the side of its price (under it on the same pixel, or above it with `onFixed:
 * "above"`), and past every fixed label it meets on that side; or the same way to the other side
 * when that side has no room inside `[0, height]`. It stays when it fits on neither. A label
 * that covers none stays where it is, also outside the axis.
 */
export function clearOfFixedLabels(
  slot: LabelSlot,
  height: number,
  fixed: readonly FixedLabel[]
): number {
  const half = slot.height / 2;
  const covered = (centre: number) =>
    fixed.filter(
      (label) => centre + half > label.top && centre - half < label.bottom
    );
  const hit = covered(slot.y);
  const [first] = hit;
  if (first === undefined) {
    return slot.y;
  }
  // Moves the label past the fixed labels it covers, then past the ones it covers there.
  const past = (side: LabelSide): number => {
    let centre = slot.y;
    for (let on = hit; on.length > 0; on = covered(centre)) {
      centre =
        side === "above"
          ? Math.min(...on.map((label) => label.top)) - half
          : Math.max(...on.map((label) => label.bottom)) + half;
    }
    return centre;
  };
  const above = past("above");
  const below = past("below");
  const fitsAbove = above - half >= 0;
  const fitsBelow = below + half <= height;
  const nearest = hit.reduce(
    (best, label) =>
      Math.abs(label.y - slot.y) < Math.abs(best.y - slot.y) ? label : best,
    first
  );
  const onAbove =
    slot.y < nearest.y || (slot.y === nearest.y && slot.onFixed === "above");
  if (onAbove) {
    return fitsAbove ? above : fitsBelow ? below : slot.y;
  }
  return fitsBelow ? below : fitsAbove ? above : slot.y;
}

type OrderedSlot = LabelSlot & { index: number };

/** Labels (top to bottom) and the edges they are kept in. */
type LabelGroup = { slots: OrderedSlot[]; top: number; bottom: number };

function totalHeight(slots: readonly LabelSlot[]): number {
  return slots.reduce((sum, slot) => sum + slot.height, 0);
}

/**
 * The labels above and under `fixed`, each side with its edges. A side without room for its
 * labels gives the ones next to the fixed label to the other side. `null` when the labels do
 * not fit around it.
 */
function groupsAround(
  order: readonly OrderedSlot[],
  height: number,
  fixed: FixedLabel
): LabelGroup[] | null {
  const aboveEnd = Math.max(0, Math.min(height, fixed.top));
  const belowStart = Math.min(height, Math.max(0, fixed.bottom));
  const above = order.filter(
    (slot) =>
      slot.y < fixed.y || (slot.y === fixed.y && slot.onFixed === "above")
  );
  const below = order.filter((slot) => !above.includes(slot));
  while (totalHeight(above) > aboveEnd) {
    const moved = above.pop();
    if (moved === undefined) {
      break;
    }
    below.unshift(moved);
  }
  while (totalHeight(below) > height - belowStart) {
    const moved = below.shift();
    if (moved === undefined) {
      break;
    }
    above.push(moved);
  }
  if (totalHeight(above) > aboveEnd) {
    return null;
  }
  return [
    { slots: above, top: 0, bottom: aboveEnd },
    { slots: below, top: belowStart, bottom: height },
  ];
}

/**
 * The centres of `slots` (top to bottom) so that none overlaps another, each moved as little
 * as possible, all inside `[top, bottom]` when they fit.
 */
function packLabels(
  slots: readonly LabelSlot[],
  top: number,
  bottom: number
): number[] {
  const centres = slots.map((slot) => slot.y);
  // Downwards from the top edge: each label starts at least where the one above ends.
  for (let i = 0; i < slots.length; i += 1) {
    const current = slots[i];
    const centre = centres[i];
    if (current === undefined || centre === undefined) {
      continue;
    }
    const above = slots[i - 1];
    const aboveCentre = centres[i - 1];
    const min =
      above === undefined || aboveCentre === undefined
        ? top + current.height / 2
        : aboveCentre + (above.height + current.height) / 2;
    centres[i] = Math.max(centre, min);
  }
  // Upwards from the bottom edge: a label past it pushes the ones above it up.
  for (let i = slots.length - 1; i >= 0; i -= 1) {
    const current = slots[i];
    const centre = centres[i];
    if (current === undefined || centre === undefined) {
      continue;
    }
    const below = slots[i + 1];
    const belowCentre = centres[i + 1];
    const max =
      below === undefined || belowCentre === undefined
        ? bottom - current.height / 2
        : belowCentre - (below.height + current.height) / 2;
    centres[i] = Math.max(Math.min(centre, max), top + current.height / 2);
  }
  return centres;
}

/**
 * No overlapping labels: the centres of the labels so that none overlaps another or `fixed`,
 * each moved as little as possible from its level, all inside `[0, height]` when they fit.
 * A label above `fixed`'s price stays above it and one under it stays under it while that side
 * has room. Labels keep their order. Returns the centres in the input order.
 */
export function separateLabels(
  slots: readonly LabelSlot[],
  height: number,
  fixed: FixedLabel | null = null
): number[] {
  const order = slots
    .map((slot, index) => ({ ...slot, index }))
    .sort((a, b) => a.y - b.y || a.index - b.index);
  const around = fixed === null ? null : groupsAround(order, height, fixed);
  const groups = around ?? [{ slots: order, top: 0, bottom: height }];
  return packedCentres(slots, groups);
}

/** The centres of `slots` (input order) with each group packed inside its edges (`packLabels`). */
function packedCentres(
  slots: readonly LabelSlot[],
  groups: readonly LabelGroup[]
): number[] {
  const result: number[] = slots.map((slot) => slot.y);
  groups.forEach((group) => {
    const centres = packLabels(group.slots, group.top, group.bottom);
    group.slots.forEach((slot, i) => {
      const centre = centres[i];
      if (centre !== undefined) {
        result[slot.index] = centre;
      }
    });
  });
  return result;
}

/** Fixed labels that cover each other, as one: the part of the axis they take. */
type FixedBlock = { top: number; bottom: number; labels: FixedLabel[] };

/** `fixed` top to bottom, the labels that cover each other in one block. */
function fixedBlocks(fixed: readonly FixedLabel[]): FixedBlock[] {
  const blocks: FixedBlock[] = [];
  [...fixed]
    .sort((a, b) => a.top - b.top)
    .forEach((label) => {
      const last = blocks[blocks.length - 1];
      if (last !== undefined && label.top < last.bottom) {
        last.bottom = Math.max(last.bottom, label.bottom);
        last.labels.push(label);
        return;
      }
      blocks.push({ top: label.top, bottom: label.bottom, labels: [label] });
    });
  return blocks;
}

/**
 * The first and last of `blocks` the label at `slot` covers on its row; `null` when it is clear
 * of them all there.
 */
function coveredBlocks(
  slot: LabelSlot,
  blocks: readonly FixedBlock[]
): { first: number; last: number } | null {
  const half = slot.height / 2;
  let first = -1;
  let last = -1;
  blocks.forEach((block, index) => {
    if (slot.y + half > block.top && slot.y - half < block.bottom) {
      first = first < 0 ? index : first;
      last = index;
    }
  });
  return first < 0 ? null : { first, last };
}

/**
 * The gap of `blocks` a label at `slot` starts in: 0 above the first block, `i` under block
 * `i - 1`. A label that keeps its side (`LabelSlot.keepSide`) and covers blocks on its row goes
 * above the first of them or under the last. Else a label on a block goes to the side of the
 * price of the block's label nearest to it: above it when its price is higher, under it when
 * lower, under it on the same pixel (above it with `onFixed: "above"`).
 */
function startGap(slot: LabelSlot, blocks: readonly FixedBlock[]): number {
  const covered =
    slot.keepSide === undefined ? null : coveredBlocks(slot, blocks);
  if (covered !== null) {
    return slot.keepSide === "above" ? covered.first : covered.last + 1;
  }
  const index = blocks.findIndex((block) => slot.y < block.bottom);
  const block = blocks[index];
  if (block === undefined) {
    return blocks.length;
  }
  if (slot.y <= block.top) {
    return index;
  }
  const nearest = block.labels.reduce((best, label) =>
    Math.abs(label.y - slot.y) < Math.abs(best.y - slot.y) ? label : best
  );
  const above =
    slot.y < nearest.y || (slot.y === nearest.y && slot.onFixed === "above");
  return above ? index : index + 1;
}

/**
 * The side of `fixed` each label of `slots` takes (`startGap`), in their order: above or under
 * the fixed labels it covers on its row; `null` when it covers none there, or goes between them.
 */
export function labelSides(
  slots: readonly LabelSlot[],
  fixed: readonly FixedLabel[]
): (LabelSide | null)[] {
  const blocks = fixedBlocks(fixed);
  return slots.map((slot) => {
    const covered = coveredBlocks(slot, blocks);
    if (covered === null) {
      return null;
    }
    const gap = startGap(slot, blocks);
    return gap <= covered.first ? "above" : gap > covered.last ? "below" : null;
  });
}

/**
 * No overlapping labels for labels placed together (the price labels of the lines in a pane):
 * their centres, so that none covers another or any of `fixed` (klinecharts' last price and
 * indicator value labels, which cannot move and can cover each other). Each label moves as
 * little as possible and the labels keep their order. A label stays in the gap between the
 * fixed labels it is in; one on a fixed label goes to the side of that label's price
 * (`startGap`). A gap without room for its labels gives the ones next to the gap under it to
 * that gap, then the ones next to the gap above it to that one; when they still do not fit,
 * the labels are only kept apart from each other. Moved labels stay inside `[0, height]`; a
 * label already over an edge (a line out of view) is not pulled in. Returns the centres in the
 * input order.
 */
export function separateLabelsAround(
  slots: readonly LabelSlot[],
  height: number,
  fixed: readonly FixedLabel[]
): number[] {
  const order = slots
    .map((slot, index) => ({ ...slot, index }))
    .sort((a, b) => a.y - b.y || a.index - b.index);
  // The axis, widened to the labels already over its edges.
  const top = Math.min(0, ...order.map((slot) => slot.y - slot.height / 2));
  const bottom = Math.max(
    height,
    ...order.map((slot) => slot.y + slot.height / 2)
  );
  const inside = (y: number) => Math.max(top, Math.min(bottom, y));
  const blocks = fixedBlocks(fixed);
  const gaps: LabelGroup[] = [...blocks.map((block) => block.top), bottom].map(
    (end, i) => ({
      slots: [],
      top: inside(blocks[i - 1]?.bottom ?? top),
      bottom: inside(end),
    })
  );
  order.forEach((slot) => {
    gaps[startGap(slot, blocks)]?.slots.push(slot);
  });
  const overflows = (gap: LabelGroup) =>
    totalHeight(gap.slots) > gap.bottom - gap.top;
  for (let i = 0; i + 1 < gaps.length; i += 1) {
    const gap = gaps[i];
    const next = gaps[i + 1];
    while (gap !== undefined && next !== undefined && overflows(gap)) {
      const moved = gap.slots.pop();
      if (moved === undefined) {
        break;
      }
      next.slots.unshift(moved);
    }
  }
  for (let i = gaps.length - 1; i > 0; i -= 1) {
    const gap = gaps[i];
    const previous = gaps[i - 1];
    while (gap !== undefined && previous !== undefined && overflows(gap)) {
      const moved = gap.slots.shift();
      if (moved === undefined) {
        break;
      }
      previous.slots.push(moved);
    }
  }
  const [first] = gaps;
  const fit = first === undefined || !overflows(first);
  return packedCentres(slots, fit ? gaps : [{ slots: order, top, bottom }]);
}
