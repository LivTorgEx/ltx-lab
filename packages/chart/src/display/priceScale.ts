import type {
  AxisRange,
  AxisTick,
  Chart,
  KLineData,
  VisibleRange,
  YAxisTemplate,
} from "klinecharts";

import type { ChartPriceScale } from "../types/client/chart";

/** Name of the true log y-axis template (registered by `./axes`). */
export const LOG_AXIS_NAME = "ltx_log";

/** Name of the Indexed to 100 y-axis template (registered by `./axes`). */
export const INDEXED_AXIS_NAME = "ltx_indexed";

/** The value Indexed to 100 gives the base price (the first visible close). */
export const INDEXED_BASE = 100;

/** Smallest span of the indexed axis, in index points (the built-in percentage's 0.01). */
export const INDEXED_MIN_SPAN = 0.01;

/**
 * Smallest data span of the log axis, in decades (≈ 0.023 %). klinecharts widens a flatter
 * visible range by 4 of these on each side, as the linear axis does with price ticks.
 */
export const LOG_MIN_SPAN = 0.0001;

/** Least distance in pixels between two log ticks. */
export const LOG_TICK_SPACING = 32;

/** Log ticks keep this many pixels from the top and bottom edges, like the built-in ticks. */
export const LOG_TICK_EDGE = 12;

/** Real values (`log10`) stay in this band, so every price is a positive normal number. */
const MIN_REAL_VALUE = -300;
const MAX_REAL_VALUE = 300;

/**
 * Mantissas of decade ticks from the densest to the sparsest set. The smallest gap of each
 * set (9→10, 5→7, 5→10, 1→3, 1→10) grows down the list.
 */
const DECADE_MANTISSAS: readonly (readonly number[])[] = [
  [1, 2, 3, 4, 5, 6, 7, 8, 9],
  [1, 2, 3, 5, 7],
  [1, 2, 5],
  [1, 3],
  [1],
];

/** Decades between ticks when one tick per decade is still too dense. */
const DECADE_STRIDES: readonly number[] = [2, 3, 5, 10, 20, 50, 100];

/** Mantissas of the round steps inside a decade. */
const STEP_MANTISSAS: readonly number[] = [1, 2, 2.5, 5];

/** Name of `regularAxisTemplate(pricePrecision)`. */
export function regularAxisName(pricePrecision: number): string {
  return `ltx_regular_${pricePrecision}`;
}

/**
 * The Regular y-axis template of a symbol whose own price precision is `pricePrecision`
 * (`priceAxisOverride` registers it before the price axis takes it). klinecharts takes the
 * price pane's smallest span from the chart symbol's price precision and widens a flatter
 * visible range by 4 of those spans on each side. Settings → Symbol → Precision sets that
 * precision for the price labels: with the built-in `normal` template a precision coarser than
 * the bars' moves (0.0001 on act/usdt, whose 1m bars spanned 0.00007) made the scale 0.0008
 * tall and the candles flat. Here the smallest span is one price step of the symbol's own
 * precision, whatever the labels show, so the scale fits the bars as with Default.
 */
export function regularAxisTemplate(pricePrecision: number): YAxisTemplate {
  const priceStep = 10 ** -pricePrecision;
  return { name: regularAxisName(pricePrecision), minSpan: () => priceStep };
}

/**
 * The y-axis template of a price scale; the Regular one is of the symbol's own
 * `pricePrecision` (`regularAxisTemplate`).
 */
export function priceScaleAxisName(
  scale: ChartPriceScale,
  pricePrecision: number
): string {
  switch (scale) {
    case "linear":
      return regularAxisName(pricePrecision);
    case "log":
      return LOG_AXIS_NAME;
    case "percent":
      return "percentage";
    case "indexed":
      return INDEXED_AXIS_NAME;
  }
}

/** The scale the chart shows: an active compare forces percent. */
export function effectivePriceScale(
  scale: ChartPriceScale,
  compareActive: boolean
): ChartPriceScale {
  return compareActive ? "percent" : scale;
}

/** The scale modes of the price-axis menu, in TradingView's order. */
export const PRICE_SCALE_MODES: readonly ChartPriceScale[] = [
  "linear",
  "percent",
  "indexed",
  "log",
];

/** Name of each scale mode in the price-axis menu (TradingView's names). */
export const PRICE_SCALE_LABELS: Readonly<Record<ChartPriceScale, string>> = {
  linear: "Regular",
  percent: "Percent",
  indexed: "Indexed to 100",
  log: "Logarithmic",
};

/** Why the other scale modes cannot be chosen while a same-% compare forces Percent. */
export const COMPARE_PERCENT_REASON = "Compare uses the percent scale";

/**
 * The mode after a toggle (Alt+P, Alt+L, the corner's L): the toggled mode, or Regular when
 * it is already on.
 */
export function togglePriceScale(
  current: ChartPriceScale,
  toggled: ChartPriceScale
): ChartPriceScale {
  return current === toggled ? "linear" : toggled;
}

/** The close of the first visible bar: the base of Percent and Indexed to 100. */
export function firstVisibleClose(
  bars: readonly Pick<KLineData, "close">[],
  range: Pick<VisibleRange, "from">
): number | null {
  const bar = bars[Math.max(range.from, 0)];
  return bar === undefined || !Number.isFinite(bar.close) ? null : bar.close;
}

/** A price as Indexed to 100: the base price is 100. A zero base gives 0, as Percent does. */
export function indexedValue(price: number, base: number): number {
  return base === 0 ? 0 : (price / base) * INDEXED_BASE;
}

/** An Indexed to 100 value as a price. */
export function indexedPrice(value: number, base: number): number {
  return (value / INDEXED_BASE) * base;
}

/** The part of an axis range the linear mappings of Percent and Indexed read. */
export type RebasedAxisRange = Pick<
  AxisRange,
  "from" | "range" | "realFrom" | "realRange"
>;

/** Price → real value of a rebased axis (Percent, Indexed): linear between the range ends. */
export function rebasedValueToReal(
  value: number,
  range: RebasedAxisRange
): number {
  return range.range === 0
    ? range.realFrom
    : ((value - range.from) / range.range) * range.realRange + range.realFrom;
}

/** Real value of a rebased axis → price. */
export function rebasedRealToValue(
  real: number,
  range: RebasedAxisRange
): number {
  return range.realRange === 0
    ? range.from
    : ((real - range.realFrom) / range.realRange) * range.range + range.from;
}

/** A price range whose real and display values are `toReal` of its prices. */
function rebasedAxisRange(
  priceRange: Pick<AxisRange, "from" | "to">,
  toReal: (price: number) => number
): AxisRange {
  const { from, to } = priceRange;
  const realFrom = toReal(from);
  const realTo = toReal(to);
  return {
    from,
    to,
    range: to - from,
    realFrom,
    realTo,
    realRange: realTo - realFrom,
    displayFrom: realFrom,
    displayTo: realTo,
    displayRange: realTo - realFrom,
  };
}

/** A price range on a plain axis: real and display values are the prices. */
export function linearAxisRange(
  priceRange: Pick<AxisRange, "from" | "to">
): AxisRange {
  return rebasedAxisRange(priceRange, (price) => price);
}

/**
 * The Percent range of a price range: the built-in `percentage` axis' `createRange`, real
 * values are the change from `base` in %. Without a base the prices stay.
 */
export function percentAxisRange(
  priceRange: Pick<AxisRange, "from" | "to">,
  base: number | null
): AxisRange {
  return base === null
    ? linearAxisRange(priceRange)
    : rebasedAxisRange(priceRange, (price) =>
        base === 0 ? 0 : ((price - base) / base) * 100
      );
}

/** The Indexed to 100 range of a price range: real values are `indexedValue` of the prices. */
export function indexedAxisRange(
  priceRange: Pick<AxisRange, "from" | "to">,
  base: number | null
): AxisRange {
  return base === null
    ? linearAxisRange(priceRange)
    : rebasedAxisRange(priceRange, (price) => indexedValue(price, base));
}

/** Tick text of the indexed axis: two decimals with a `,` thousands separator. */
export function formatIndexedTick(value: number): string {
  return formatLogTick(value, 2);
}

/**
 * Indexed to 100 (TradingView's "Indexed to 100"): the close of the first visible bar is 100
 * and every price is shown relative to it, `100 × price ÷ base`. Values are prices, real and
 * display values are index points, mapped linearly like the built-in `percentage` axis.
 */
export const INDEXED_AXIS = {
  name: INDEXED_AXIS_NAME,
  minSpan: () => INDEXED_MIN_SPAN,
  displayValueToText: (value) => formatIndexedTick(value),
  valueToRealValue: (value, { range }) => rebasedValueToReal(value, range),
  realValueToValue: (real, { range }) => rebasedRealToValue(real, range),
  createRange: ({ chart, defaultRange }) =>
    indexedAxisRange(
      defaultRange,
      firstVisibleClose(chart.getDataList(), chart.getVisibleRange())
    ),
} satisfies YAxisTemplate;

/** The part of an axis range the log mapping reads. */
export type LogAxisRange = Pick<AxisRange, "realFrom" | "realRange">;

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/**
 * The real value (`log10`) where the axis draws a price that has no logarithm (zero,
 * negative or NaN). The template is global and keeps no per-chart state, so the floor
 * comes from the range itself: one range height below its bottom (one decade for an empty
 * range).
 */
export function logAxisFloor(range: LogAxisRange): number {
  const bottom = Number.isFinite(range.realFrom) ? range.realFrom : 0;
  const span =
    Number.isFinite(range.realRange) && range.realRange > 0
      ? range.realRange
      : 1;
  return clamp(bottom - span, MIN_REAL_VALUE, MAX_REAL_VALUE);
}

/**
 * A real value kept in `[MIN_REAL_VALUE, MAX_REAL_VALUE]`, so its price is a positive
 * normal number; NaN goes to the floor of the range.
 */
function clampReal(real: number, range: LogAxisRange): number {
  return Number.isNaN(real)
    ? logAxisFloor(range)
    : clamp(real, MIN_REAL_VALUE, MAX_REAL_VALUE);
}

/**
 * Price → real value (`log10`). A positive price keeps its exact logarithm, also far
 * outside the range, so a figure from an on-screen point to a distant one keeps its
 * slope; zero, negative and NaN prices go to the floor of the range.
 */
export function valueToLogReal(value: number, range: LogAxisRange): number {
  return value > 0 ? clampReal(Math.log10(value), range) : logAxisFloor(range);
}

/** Real value (`log10`) → price; always positive and finite. */
export function logRealToValue(real: number, range: LogAxisRange): number {
  return 10 ** clampReal(real, range);
}

/** A full axis range between two real values (`log10`) of the log axis. */
export function logAxisRangeFromReal(
  realFrom: number,
  realTo: number
): AxisRange {
  const from = 10 ** realFrom;
  const to = 10 ** realTo;
  return {
    from,
    to,
    range: to - from,
    realFrom,
    realTo,
    realRange: realTo - realFrom,
    displayFrom: from,
    displayTo: to,
    displayRange: to - from,
  };
}

/** The smallest positive low (or close) of the bars, or `null` when none is positive. */
export function minPositivePrice(
  bars: readonly Pick<KLineData, "low" | "close">[]
): number | null {
  let min: number | null = null;
  for (const bar of bars) {
    for (const price of [bar.low, bar.close]) {
      if (
        price > 0 &&
        Number.isFinite(price) &&
        (min === null || price < min)
      ) {
        min = price;
      }
    }
  }
  return min;
}

/** Bars in the visible range (`to` exclusive). */
export function visibleBars(
  bars: readonly KLineData[],
  range: Pick<VisibleRange, "from" | "to">
): readonly KLineData[] {
  return bars.slice(Math.max(range.from, 0), Math.max(range.to, 0));
}

/**
 * The bars on screen (`realTo` exclusive), the ones klinecharts fits the price axis to and
 * marks the high and low of: with the bar at each edge that is only partly in view. With empty
 * space right of the last bar, `from` starts that many bars further left than `realFrom`, on
 * bars that are off screen.
 */
export function barsOnScreen(
  bars: readonly KLineData[],
  range: Pick<VisibleRange, "realFrom" | "realTo">
): readonly KLineData[] {
  return bars.slice(Math.max(range.realFrom, 0), Math.max(range.realTo, 0));
}

/**
 * The log range of the visible data; this is where the positive floor of the axis is
 * computed. `defaultRange` is klinecharts' linear range of the visible bars and candle-pane
 * indicators. When its bottom is not positive (an indicator at zero), the bottom is the
 * lowest positive visible price, else one decade below the top; without a positive top
 * the axis shows 1 to 10.
 */
export function logAxisRange(
  defaultRange: Pick<AxisRange, "from" | "to">,
  lowestPositivePrice: () => number | null
): AxisRange {
  const { from, to } = defaultRange;
  if (!(to > 0) || !Number.isFinite(to)) {
    return logAxisRangeFromReal(0, 1);
  }
  const realTo = clamp(Math.log10(to), MIN_REAL_VALUE + 1, MAX_REAL_VALUE);
  if (from > 0) {
    return logAxisRangeFromReal(
      clamp(Math.log10(from), MIN_REAL_VALUE, realTo),
      realTo
    );
  }
  const lowest = lowestPositivePrice();
  return logAxisRangeFromReal(
    lowest !== null && lowest <= to
      ? clamp(Math.log10(lowest), MIN_REAL_VALUE, realTo)
      : realTo - 1,
    realTo
  );
}

/** A tick value and the decimals of its text. */
type TickValue = { value: number; decimals: number };

function fractionDigits(value: number): number {
  const [, fraction = ""] = String(value).split(".");
  return fraction.length;
}

/** `mantissa × 10^exponent`, parsed from decimal text so it carries no binary noise. */
function scaled(mantissa: number, exponent: number): TickValue {
  return {
    value: Number(`${mantissa}e${exponent}`),
    decimals: Math.max(0, fractionDigits(mantissa) - exponent),
  };
}

/**
 * `mantissa × 10^exponent` for every `exponent` on the stride, inside `[low, high]` and with
 * at most `maxDecimals` decimals; `null` past `maxTicks` (that many cannot keep the spacing).
 */
function decadeTickValues(
  low: number,
  high: number,
  mantissas: readonly number[],
  stride: number,
  maxTicks: number,
  maxDecimals: number
): TickValue[] | null {
  const values: TickValue[] = [];
  const last = Math.floor(Math.log10(high));
  const first = Math.floor(Math.floor(Math.log10(low)) / stride) * stride;
  for (let exponent = first; exponent <= last; exponent += stride) {
    for (const mantissa of mantissas) {
      const tick = scaled(mantissa, exponent);
      if (
        tick.value >= low &&
        tick.value <= high &&
        tick.decimals <= maxDecimals
      ) {
        values.push(tick);
      }
    }
    if (values.length > maxTicks) {
      return null;
    }
  }
  return values;
}

/** Whether each value is at least `minRatio` times the one before it. */
function spacedApart(values: readonly TickValue[], minRatio: number): boolean {
  let previous: number | null = null;
  for (const { value } of values) {
    if (previous !== null && value < previous * minRatio * (1 - 1e-9)) {
      return false;
    }
    previous = value;
  }
  return true;
}

/**
 * The densest decade ticks (1-2-5 style, or every n-th decade) `minRatio` apart, each with
 * at most `maxDecimals` decimals.
 */
function decadeTicks(
  low: number,
  high: number,
  minRatio: number,
  maxTicks: number,
  maxDecimals: number
): TickValue[] {
  const sets = [
    ...DECADE_MANTISSAS.map((mantissas) => ({ mantissas, stride: 1 })),
    ...DECADE_STRIDES.map((stride) => ({ mantissas: [1], stride })),
  ];
  for (const { mantissas, stride } of sets) {
    const values = decadeTickValues(
      low,
      high,
      mantissas,
      stride,
      maxTicks,
      maxDecimals
    );
    if (values !== null && spacedApart(values, minRatio)) {
      return values;
    }
  }
  return [];
}

/** Decimals of `mantissa × 10^exponent`. */
function stepDecimals(mantissa: number, exponent: number): number {
  return Math.max(0, fractionDigits(mantissa) - exponent);
}

/**
 * The smallest round step (1, 2, 2.5 or 5 × 10^n) of at least `gap` with at most
 * `maxDecimals` decimals: never finer than `10^-maxDecimals`, and 2.5 only where its
 * extra decimal fits.
 */
function roundStep(
  gap: number,
  maxDecimals: number
): { mantissa: number; exponent: number } {
  const exponent = Math.max(Math.floor(Math.log10(gap)), -maxDecimals);
  const mantissa = STEP_MANTISSAS.find(
    (item) =>
      item * 10 ** exponent >= gap * (1 - 1e-9) &&
      stepDecimals(item, exponent) <= maxDecimals
  );
  return mantissa === undefined
    ? { mantissa: 1, exponent: exponent + 1 }
    : { mantissa, exponent };
}

/**
 * Multiples of one round step inside `[low, high]`, all with the step's decimals (at most
 * `maxDecimals`). The step is wide enough where the axis is most compressed (at `high`), so
 * every neighbour is `minRatio` apart.
 */
function stepTicks(
  low: number,
  high: number,
  minRatio: number,
  maxTicks: number,
  maxDecimals: number
): TickValue[] {
  const { mantissa, exponent } = roundStep(high * (minRatio - 1), maxDecimals);
  const step = mantissa * 10 ** exponent;
  const first = Math.ceil(low / step - 1e-9);
  const last = Math.floor(high / step + 1e-9);
  if (!Number.isFinite(first) || last - first + 1 > maxTicks) {
    return [];
  }
  const decimals = stepDecimals(mantissa, exponent);
  const values: TickValue[] = [];
  for (let multiple = Math.max(first, 1); multiple <= last; multiple += 1) {
    values.push({
      value: Number(`${multiple * mantissa}e${exponent}`),
      decimals,
    });
  }
  return values;
}

/**
 * One round step per decade, sized at the decade's visible top. Decade bounds are
 * multiples of every step below them, so the spacing holds across decades too.
 */
function decadeStepTicks(
  low: number,
  high: number,
  minRatio: number,
  maxTicks: number,
  maxDecimals: number
): TickValue[] {
  const values: TickValue[] = [];
  const last = Math.floor(Math.log10(high));
  for (
    let exponent = Math.floor(Math.log10(low));
    exponent <= last;
    exponent += 1
  ) {
    const segmentLow = Math.max(low, scaled(1, exponent).value);
    const segmentHigh = Math.min(high, scaled(1, exponent + 1).value);
    if (segmentHigh > segmentLow) {
      for (const tick of stepTicks(
        segmentLow,
        segmentHigh,
        minRatio,
        maxTicks,
        maxDecimals
      )) {
        const previous = values[values.length - 1];
        if (previous === undefined || tick.value > previous.value) {
          values.push(tick);
        }
      }
    }
    if (values.length > maxTicks) {
      return [];
    }
  }
  return values;
}

/** Tick text: fixed decimals with a `,` thousands separator, like the built-in ticks. */
export function formatLogTick(value: number, decimals: number): string {
  const [integer = "0", fraction] = value
    .toFixed(Math.min(decimals, 100))
    .split(".");
  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return fraction === undefined ? grouped : `${grouped}.${fraction}`;
}

/**
 * Pixel of a price on a log axis of `height` pixels, as `convertToPixel`: the top is the
 * highest price, or the lowest on a `reverse` (inverted) axis.
 */
export function logValueToPixel(
  value: number,
  range: LogAxisRange,
  height: number,
  reverse: boolean = false
): number {
  const rate =
    (valueToLogReal(value, range) - range.realFrom) / range.realRange;
  return Math.round((reverse ? rate : 1 - rate) * height);
}

/**
 * Log-spaced ticks at least `LOG_TICK_SPACING` pixels apart and `LOG_TICK_EDGE` pixels
 * from the edges: decade ticks (1-2-5 style, or every n-th decade) on wide ranges, round
 * steps per decade where they give more ticks (narrow ranges, where log is almost linear).
 * A `reverse` (inverted) axis puts each tick where its price is drawn there. With the chart's
 * `labels` (the price axis, `priceAxisOverride`) every tick is a whole number of price steps
 * and its label is the chart's text of the price with the symbol's precision, as on the
 * Regular scale; without them (the template, which knows no symbol) each tick keeps its own
 * decimals.
 */
export function logAxisTicks(
  range: Pick<AxisRange, "realFrom" | "realTo" | "realRange">,
  height: number,
  reverse: boolean = false,
  labels: PriceTickLabels | null = null
): AxisTick[] {
  const { realFrom, realTo, realRange } = range;
  if (
    !(height > 2 * LOG_TICK_EDGE) ||
    !(realRange > 0) ||
    !Number.isFinite(realFrom) ||
    !Number.isFinite(realTo)
  ) {
    return [];
  }
  const decadesPerPixel = realRange / height;
  const minRatio = 10 ** (LOG_TICK_SPACING * decadesPerPixel);
  const edge = 10 ** (LOG_TICK_EDGE * decadesPerPixel);
  const low = 10 ** realFrom * edge;
  const high = 10 ** realTo / edge;
  if (!(minRatio > 1) || !(high > low)) {
    return [];
  }
  const maxTicks = Math.floor(height / LOG_TICK_SPACING) + 1;
  const maxDecimals =
    labels === null ? Number.POSITIVE_INFINITY : labels.precision;
  const decade = decadeTicks(low, high, minRatio, maxTicks, maxDecimals);
  const stepped = decadeStepTicks(low, high, minRatio, maxTicks, maxDecimals);
  return (stepped.length > decade.length ? stepped : decade).map(
    ({ value, decimals }) => ({
      coord: logValueToPixel(value, range, height, reverse),
      value,
      text:
        labels === null
          ? formatLogTick(value, decimals)
          : labels.format(value.toFixed(labels.precision)),
    })
  );
}

/**
 * True log axis. The built-in `logarithm` axis plots `log10(1 + v)`, which is almost
 * linear below price 1. Here real values are `log10(price)` and display values are
 * prices; every callback sends non-positive values to the floor of its range. The template's
 * ticks are for an axis that is not inverted and know no symbol: `priceAxisOverride`
 * (`./priceScaleRange`) gives the price axis its own `createTicks`, placed for an inverted axis
 * too and labelled with the symbol's price precision.
 */
export const LOG_AXIS = {
  name: LOG_AXIS_NAME,
  minSpan: () => LOG_MIN_SPAN,
  valueToRealValue: (value, { range }) => valueToLogReal(value, range),
  realValueToValue: (real, { range }) => logRealToValue(real, range),
  realValueToDisplayValue: (real, { range }) => logRealToValue(real, range),
  displayValueToRealValue: (value, { range }) => valueToLogReal(value, range),
  createRange: ({ chart, defaultRange }) =>
    logAxisRange(defaultRange, () =>
      minPositivePrice(
        visibleBars(chart.getDataList(), chart.getVisibleRange())
      )
    ),
  createTicks: ({ range, bounding }) => logAxisTicks(range, bounding.height),
} satisfies YAxisTemplate;

/** What the tick labels of the Regular and Logarithmic scales read from the chart. */
export type PriceTickLabels = {
  /** Decimals of every price label: the symbol's price precision. */
  precision: number;
  /**
   * Size of the tick texts in pixels: klinecharts keeps its ticks more than one of it from the
   * top and bottom edges and more than two of it apart.
   */
  textSize: number;
  /** The chart's text of a price written with `precision` decimals. */
  format: (fixed: string) => string;
};

/**
 * The tick labels of `chart`'s price axis as klinecharts writes its own: the symbol's price
 * precision (2 without a symbol, klinecharts' default), the y-axis tick text size, and the
 * thousands separator, then the decimal fold.
 */
export function chartPriceTickLabels(
  chart: Pick<
    Chart,
    "getSymbol" | "getStyles" | "getThousandsSeparator" | "getDecimalFold"
  >
): PriceTickLabels {
  const thousands = chart.getThousandsSeparator();
  const decimalFold = chart.getDecimalFold();
  return {
    precision: chart.getSymbol()?.pricePrecision ?? 2,
    textSize: chart.getStyles().yAxis.tickText.size,
    format: (fixed) => decimalFold.format(thousands.format(fixed)),
  };
}

/** Whether `value` is a whole number of price steps: with `precision` decimals it is itself. */
function onPriceStep(value: number, precision: number): boolean {
  return Number(value.toFixed(precision)) === value;
}

/**
 * Ticks of the Regular scale whose labels are the prices they stand at. klinecharts steps its
 * ticks by a round part of an eighth of the range (`nice(range ÷ 8)`) whatever the labels'
 * decimals, so on a range of fewer than 8 price steps its step is finer than one price step:
 * the labels, rounded to the symbol's precision, repeat ("0.0694" twice) and stand off their
 * prices. klinecharts' ticks stay when each is a whole number of price steps, as on every wider
 * range. Otherwise every price step in the range is a tick (at most 8), placed and thinned as
 * klinecharts does with its own: at the pixel of its price (the lowest at the top on a
 * `reverse` axis), more than one text size from the edges and more than two from the tick
 * kept before it.
 */
export function priceStepTicks(
  defaultTicks: AxisTick[],
  range: Pick<
    AxisRange,
    "displayFrom" | "displayTo" | "realFrom" | "realRange"
  >,
  height: number,
  reverse: boolean,
  labels: PriceTickLabels
): AxisTick[] {
  const { precision, textSize, format } = labels;
  if (
    defaultTicks.every((tick) => onPriceStep(Number(tick.value), precision))
  ) {
    return defaultTicks;
  }
  const { displayFrom, displayTo, realFrom, realRange } = range;
  if (
    !(height > 0) ||
    !(realRange > 0) ||
    !Number.isFinite(displayFrom) ||
    !Number.isFinite(displayTo)
  ) {
    return [];
  }
  // A price is `steps ÷ scale`: the nearest number to it, so its text is exact.
  const scale = 10 ** precision;
  const last = Math.floor(displayTo * scale);
  const ticks: AxisTick[] = [];
  let kept: number | null = null;
  for (let steps = Math.ceil(displayFrom * scale); steps <= last; steps += 1) {
    const value = steps / scale;
    const rate = (value - realFrom) / realRange;
    const coord = Math.round((reverse ? rate : 1 - rate) * height);
    if (
      coord > textSize &&
      coord < height - textSize &&
      (kept === null || Math.abs(kept - coord) > textSize * 2)
    ) {
      const fixed = value.toFixed(precision);
      ticks.push({ coord, value: fixed, text: format(fixed) });
      kept = coord;
    }
  }
  return ticks;
}
