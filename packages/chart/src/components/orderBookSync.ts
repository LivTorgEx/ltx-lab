import type { Chart, OverlayCreate } from "klinecharts";

import type { ChartTheme } from "../display/chartTheme";
import { lastRealBar } from "../forecast/forecastData";
import {
  ORDER_BOOK_LINE_OVERLAY,
  orderBookLabelText,
  type OrderBookLineData,
} from "../overlays/orderBookLine";
import {
  ORDER_BOOK_SPREAD_OVERLAY,
  orderBookSpread,
  orderBookSpreadParts,
  type OrderBookSpreadData,
} from "../overlays/orderBookSpread";
import type {
  MarketDecision,
  MarketDecisionOrderBookLevel,
} from "../types/client/marketDecision";

/** The order book of a market decision. */
export type OrderBook = NonNullable<MarketDecision["order_book"]>;

/**
 * The chart calls of the order book layer; a klinecharts `Chart` fits them. Each overlay
 * create, update or removal repaints the overlay's pane and the time axis.
 */
export type OrderBookChart = Pick<
  Chart,
  "createOverlay" | "overrideOverlay" | "removeOverlay"
>;

/** What the spread block reads of the chart: its bars, and how its price axis writes a price. */
export type OrderBookSpreadChart = Pick<
  Chart,
  "getDataList" | "getSymbol" | "getThousandsSeparator" | "getDecimalFold"
>;

/** The group of every order book line overlay: one update of it relabels all of them. */
export const ORDER_BOOK_LINES_GROUP = "order_book_lines";

/** Overlay id of the spread block (Display row "Spread"). */
export const ORDER_BOOK_SPREAD_ID = "order_book_spread";

/** An order book line as it is drawn: its overlay, its level's price and start time, its label. */
export type OrderBookLine = {
  readonly id: string;
  readonly side: OrderBookLineData["side"];
  readonly price: number;
  /** The level's start time (ms, when the level appeared in the book). */
  readonly timeStart: number;
  readonly label: string;
};

/** The order book lines drawn on a chart, by overlay id. */
export type DrawnOrderBookLines = ReadonlyMap<string, OrderBookLine>;

/** The lines of `book`: one per ask level, then one per bid level, in the book's order. */
export function orderBookLines(book: OrderBook | null): OrderBookLine[] {
  if (book === null) {
    return [];
  }
  const sideLines = (
    side: OrderBookLine["side"],
    levels: readonly MarketDecisionOrderBookLevel[]
  ) =>
    levels.map(
      (level, index): OrderBookLine => ({
        id: `order_book_${side}_${index}`,
        side,
        price: level.price,
        timeStart: level.time_start,
        label: orderBookLabelText(level),
      })
    );
  return [...sideLines("ask", book.asks), ...sideLines("bid", book.bids)];
}

/**
 * A line's points: it starts at the bar of its level's start time; before the first loaded bar
 * it starts left of the pane.
 */
function linePoints(line: OrderBookLine): NonNullable<OverlayCreate["points"]> {
  return [
    { timestamp: line.timeStart, value: line.price },
    { timestamp: line.timeStart + 1, value: line.price },
  ];
}

/**
 * Draws `lines` where `drawn` is drawn, and returns what is drawn then. Only what changed is
 * sent, because every chart call repaints the pane: the new lines in one create, a line whose
 * level moved with its own points, every changed label in one update of the lines' group, and
 * a removal per line the book no longer has. A book that draws the same lines makes no call.
 * New lines are created before any removal, so their z-levels are those of drawing each line in
 * the book's order.
 */
export function syncOrderBookLines(
  chart: OrderBookChart,
  drawn: DrawnOrderBookLines,
  lines: readonly OrderBookLine[]
): DrawnOrderBookLines {
  const next = new Map(lines.map((line) => [line.id, line]));
  const labels: OrderBookLineData["labels"] = Object.fromEntries(
    lines.map((line) => [line.id, line.label])
  );

  const created = lines.filter((line) => !drawn.has(line.id));
  if (created.length > 0) {
    chart.createOverlay(
      created.map((line) => {
        const extendData: OrderBookLineData = { side: line.side, labels };
        return {
          name: ORDER_BOOK_LINE_OVERLAY,
          id: line.id,
          groupId: ORDER_BOOK_LINES_GROUP,
          points: linePoints(line),
          extendData,
        };
      })
    );
  }

  let relabelled = false;
  lines.forEach((line) => {
    const before = drawn.get(line.id);
    if (before === undefined) {
      return;
    }
    if (before.price !== line.price || before.timeStart !== line.timeStart) {
      chart.overrideOverlay({ id: line.id, points: linePoints(line) });
    }
    relabelled ||= before.label !== line.label;
  });
  if (relabelled) {
    const extendData: Pick<OrderBookLineData, "labels"> = { labels };
    chart.overrideOverlay({ groupId: ORDER_BOOK_LINES_GROUP, extendData });
  }

  drawn.forEach((_line, id) => {
    if (!next.has(id)) {
      chart.removeOverlay({ id });
    }
  });
  return next;
}

/** The spread block of a decision as it is drawn. */
export type OrderBookSpreadBlock = {
  /** What the block shows; two blocks with the same key draw the same. */
  readonly key: string;
  readonly points: NonNullable<OverlayCreate["points"]>;
  readonly extendData: OrderBookSpreadData;
};

/**
 * The spread block of `decision` on `chart`; `null` without a decision or while its book has no
 * spread (`orderBookSpread`). The block sits at the current price row: the last real bar's close
 * (the overlay reads it when it paints), and before a bar loads the decision's price, its point.
 * So its key holds the drawn text, the theme and, only before a bar loads, that price.
 */
export function orderBookSpreadBlock(
  chart: OrderBookSpreadChart,
  decision: MarketDecision | null,
  theme: Pick<ChartTheme, "background" | "border" | "foreground" | "fontFamily">
): OrderBookSpreadBlock | null {
  const book = decision?.order_book ?? null;
  const spread = book === null ? null : orderBookSpread(book);
  if (decision === null || spread === null) {
    return null;
  }
  const { background, border, foreground, fontFamily } = theme;
  const priceRow =
    lastRealBar(chart.getDataList()) === undefined ? decision.price : null;
  return {
    key: JSON.stringify([
      orderBookSpreadParts(chart, spread),
      background,
      border,
      foreground,
      fontFamily,
      priceRow,
    ]),
    points: [{ value: decision.price }],
    extendData: { ...spread, background, border, foreground, fontFamily },
  };
}

/**
 * Draws `block` where the block of key `drawn` is drawn (`null`: none), and returns the drawn
 * key then. The same key makes no chart call.
 */
export function syncOrderBookSpread(
  chart: OrderBookChart,
  drawn: string | null,
  block: OrderBookSpreadBlock | null
): string | null {
  if (block === null) {
    if (drawn !== null) {
      chart.removeOverlay({ id: ORDER_BOOK_SPREAD_ID });
    }
    return null;
  }
  if (block.key === drawn) {
    return drawn;
  }
  const update = {
    id: ORDER_BOOK_SPREAD_ID,
    points: block.points,
    extendData: block.extendData,
  };
  if (drawn === null) {
    chart.createOverlay({ name: ORDER_BOOK_SPREAD_OVERLAY, ...update });
  } else {
    chart.overrideOverlay(update);
  }
  return block.key;
}
