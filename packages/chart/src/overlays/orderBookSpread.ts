import {
  registerOverlay,
  utils,
  type OverlayFigure,
  type TextStyle,
} from "klinecharts";

import type { ChartTheme } from "../display/chartTheme";
import { formatAxisPrice } from "../display/priceScaleLabels";
import { lastRealBar } from "../forecast/forecastData";
import type { MarketDecision } from "../types/client/marketDecision";
import { formatBigNumber } from "../utils/number";

/** Name of the order book's spread block overlay (`components/KLineChartOrderBook.tsx`). */
export const ORDER_BOOK_SPREAD_OVERLAY = "orderBookSpread";

/** What the spread block reads of a market decision's order book. */
export type OrderBookSpreadBook = Pick<
  NonNullable<MarketDecision["order_book"]>,
  "ask_price" | "bid_price" | "ask_amount" | "bid_amount"
>;

/** The order book's spread and the whole book's amounts, as the spread block shows them. */
export type OrderBookSpread = {
  /** Best ask price − best bid price. */
  spread: number;
  /** The spread over the mid price (the average of the best ask and best bid), in percent. */
  percent: number;
  /** The summed amount of every bid level (`bid_amount`). */
  bidAmount: number;
  /** The summed amount of every ask level (`ask_amount`). */
  askAmount: number;
};

/**
 * The spread of `book` and its summed bid and ask amounts; `null` while its best ask or best bid
 * price is unknown, or when their mid price is not above zero.
 */
export function orderBookSpread(
  book: OrderBookSpreadBook
): OrderBookSpread | null {
  const { ask_price: ask, bid_price: bid } = book;
  if (ask === null || bid === null) {
    return null;
  }
  const mid = (ask + bid) / 2;
  if (!(mid > 0)) {
    return null;
  }
  const spread = ask - bid;
  return {
    spread,
    percent: (spread / mid) * 100,
    bidAmount: book.bid_amount,
    askAmount: book.ask_amount,
  };
}

/** The most decimals a spread percent is written with. */
const MAX_PERCENT_DECIMALS = 8;

/**
 * A spread percent with at least two decimals and at least two significant digits, so that a
 * tight spread does not read "0.00%" ("0.0033%", "0.014%", "0.25%", "1.50%").
 */
export function spreadPercentText(percent: number): string {
  // The decimals come from the percent rounded to two significant digits, so that one just
  // under a power of ten (0.0099995) keeps two digits once rounded ("0.010").
  const decimals =
    percent > 0
      ? Math.min(
          MAX_PERCENT_DECIMALS,
          Math.max(
            2,
            1 - Math.floor(Math.log10(Number(percent.toPrecision(2))))
          )
        )
      : 2;
  return `${percent.toFixed(decimals)}%`;
}

/** The spread block's three parts: the spread with its percent, the bids and the asks. */
export type OrderBookSpreadParts = readonly [
  spread: string,
  bids: string,
  asks: string,
];

/**
 * The spread block's parts: the spread written as the price axis writes a price of `chart`
 * (the symbol's price precision, `formatAxisPrice`) with its percent, then the summed bid and
 * ask amounts written as the order book line labels write amounts (`formatBigNumber`).
 */
export function orderBookSpreadParts(
  chart: Parameters<typeof formatAxisPrice>[0],
  { spread, percent, bidAmount, askAmount }: OrderBookSpread
): OrderBookSpreadParts {
  return [
    `Spread ${formatAxisPrice(chart, spread)} (${spreadPercentText(percent)})`,
    `Bids ${formatBigNumber(bidAmount)}`,
    `Asks ${formatBigNumber(askAmount)}`,
  ];
}

/** What joins the spread block's parts on one line. */
const PART_SEPARATOR = " · ";

/**
 * The spread block's text lines: every part on one line ("Spread … (…%) · Bids … · Asks …")
 * when that line is at most `maxWidth` wide (`measure` gives a line's width), else the spread
 * on one line and the amounts on the next, else each part on its own line. So the block reads
 * in full on a narrow chart instead of being cut at the pane's left edge.
 */
export function orderBookSpreadLines(
  parts: OrderBookSpreadParts,
  measure: (line: string) => number,
  maxWidth: number
): readonly string[] {
  const [spread, bids, asks] = parts;
  const layouts: readonly (readonly string[])[] = [
    [parts.join(PART_SEPARATOR)],
    [spread, `${bids}${PART_SEPARATOR}${asks}`],
  ];
  return (
    layouts.find((lines) => lines.every((line) => measure(line) <= maxWidth)) ??
    parts
  );
}

/** The space between two text lines of the spread block, px. */
const LINE_GAP = 2;

/** The width of the spread block's border, px. */
const BORDER = 1;

/** The text style of the spread block that its layout reads: the chart's overlay text. */
export type SpreadBlockTextStyle = Pick<
  TextStyle,
  "size" | "paddingLeft" | "paddingRight" | "paddingTop" | "paddingBottom"
>;

/** Where the spread block is drawn: its box and the top-left corner of each of its lines. */
export type SpreadBlockLayout = {
  box: { x: number; y: number; width: number; height: number };
  lines: readonly { text: string; x: number; y: number }[];
};

/**
 * The spread block in a pane `paneWidth` px wide: its lines (`orderBookSpreadLines`, as wide as
 * the pane leaves for them) in a box with the text style's padding and a border, at the pane's
 * right edge, its middle on the row `y`. No collision placement: it may cover other labels.
 */
export function spreadBlockLayout(
  parts: OrderBookSpreadParts,
  measure: (line: string) => number,
  style: SpreadBlockTextStyle,
  paneWidth: number,
  y: number
): SpreadBlockLayout {
  const padX = style.paddingLeft + style.paddingRight + 2 * BORDER;
  const lines = orderBookSpreadLines(parts, measure, paneWidth - padX);
  const width =
    Math.max(...lines.map((line) => measure(line))) +
    style.paddingLeft +
    style.paddingRight +
    2 * BORDER;
  const height =
    lines.length * style.size +
    (lines.length - 1) * LINE_GAP +
    style.paddingTop +
    style.paddingBottom +
    2 * BORDER;
  const left = paneWidth - width;
  const top = y - height / 2;
  return {
    box: { x: left, y: top, width, height },
    lines: lines.map((text, index) => ({
      text,
      x: left + BORDER + style.paddingLeft,
      y: top + BORDER + style.paddingTop + index * (style.size + LINE_GAP),
    })),
  };
}

/** What the spread block draws (`overlay.extendData`): the spread and the chart theme. */
export type OrderBookSpreadData = OrderBookSpread &
  Pick<ChartTheme, "background" | "border" | "foreground" | "fontFamily">;

/**
 * The order book's spread block (Display row "Spread"): one square box in the price pane, at
 * its right edge, its middle on the current price row (the last bar's close, where the price
 * axis draws the last price; the point's price, the market decision's price, before a bar
 * loads), between the ask lines above and the bid lines below. It has the kit look: the theme's
 * background, border, text colour and font, with the chart's overlay text size and padding. It
 * gets no collision placement and is drawn over the order book lines (`zLevel`), and the
 * pointer passes through it.
 */
registerOverlay<OrderBookSpreadData>({
  name: ORDER_BOOK_SPREAD_OVERLAY,
  totalStep: 2,
  lock: true,
  zLevel: 1,
  needDefaultPointFigure: false,
  needDefaultXAxisFigure: false,
  needDefaultYAxisFigure: false,

  createPointFigures: ({ chart, coordinates, bounding, overlay, yAxis }) => {
    const [point] = coordinates;
    if (point === undefined) {
      return [];
    }
    const data = overlay.extendData;
    const last = lastRealBar(chart.getDataList());
    const y =
      last === undefined || yAxis === null
        ? point.y
        : yAxis.convertToPixel(last.close);
    const style = chart.getStyles().overlay.text;
    const measure = (line: string) =>
      utils.calcTextWidth(line, style.size, style.weight, data.fontFamily);
    const layout = spreadBlockLayout(
      orderBookSpreadParts(chart, data),
      measure,
      style,
      bounding.width,
      y
    );
    const box: OverlayFigure = {
      type: "rect",
      ignoreEvent: true,
      attrs: layout.box,
      styles: {
        style: "stroke_fill",
        color: data.background,
        borderColor: data.border,
        borderSize: BORDER,
        borderRadius: 0,
      },
    };
    return [
      box,
      ...layout.lines.map(
        ({ text, x, y: lineY }): OverlayFigure => ({
          type: "text",
          ignoreEvent: true,
          attrs: { x, y: lineY, text, align: "left", baseline: "top" },
          styles: {
            style: "fill",
            color: data.foreground,
            size: style.size,
            weight: style.weight,
            family: data.fontFamily,
            backgroundColor: "transparent",
            borderSize: 0,
            paddingLeft: 0,
            paddingRight: 0,
            paddingTop: 0,
            paddingBottom: 0,
          },
        })
      ),
    ];
  },
});
