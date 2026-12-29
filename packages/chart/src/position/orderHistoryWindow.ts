import type { OverlayCreate, VisibleRange } from "klinecharts";

import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import type { TradeOrderOverlayData } from "../overlays/tradeOrder";
import type { KLineChartNotice } from "../types/client/notice";
import type { PositionOrderStatus } from "../types/client/order";
import type { TradeOrderFill } from "../utils/tradeOrderFill";
import {
  arrivalZLevels,
  type EveryField,
  type OverlayPoolLayer,
} from "./overlayPool";

/** A filled order's history marker: its order and where it sits. */
export type OrderHistoryMarker = {
  /** The order id: one marker per order. */
  readonly key: string;
  /** Its place among the orders it came from; markers created together keep that order. */
  readonly index: number;
  /** Its time on the chart (ms): the fill's update time, else its creation time. */
  readonly time: number;
  readonly price: number;
  readonly order: TradeOrderFill;
  /** The marker shows its info label on hover (Display "Execution labels"). */
  readonly executionLabel: boolean;
};

/** The times (ms, both included) whose markers are klinecharts overlays. */
export type OrderHistoryWindow = { readonly from: number; readonly to: number };

/**
 * Bars a marker may lie beyond the visible range and still be mounted: klinecharts puts a fill
 * on the bar nearest its time, and a marker on a bar at the pane's edge is drawn partly.
 */
export const ORDER_HISTORY_WINDOW_MARGIN_BARS = 2;

/**
 * The most filled orders the chart draws in view. With more on the visible bars it draws none
 * and tells the app (`ORDER_HISTORY_LIMIT_NOTICE`); zooming in or a lower timeframe brings
 * them back. The lists keep every fill.
 */
export const ORDER_HISTORY_DRAWN_LIMIT = 1000;

/** The app's message when more filled orders are in view than the chart draws. */
export const ORDER_HISTORY_LIMIT_NOTICE: KLineChartNotice = {
  kind: "limit",
  message: `Only ${ORDER_HISTORY_DRAWN_LIMIT} orders can be drawn. Zoom in or use a lower timeframe to see more.`,
};

const ACTIVE_ORDER_STATUSES: readonly PositionOrderStatus[] = [
  "new",
  "partially_filled",
  "pending_trigger",
];

/**
 * The history markers of `orders` on the chart of `symbolKey`, oldest first: one per filled
 * order with a quantity and a price (its average price, else its price, else its stop price).
 * Working and cancelled orders get none. An order id listed twice keeps its last listing.
 */
export function orderHistoryMarkers(
  orders: readonly TradeOrderFill[],
  symbolKey: string,
  executionLabels: boolean
): OrderHistoryMarker[] {
  // One marker per order id, at the place its id was first listed (its `index`): a long run
  // has tens of thousands of fills, so the markers are built in one pass into one list.
  const markers: OrderHistoryMarker[] = [];
  const places = new Map<string, number>();
  for (const order of orders) {
    const price = order.average_price ?? order.price ?? order.stop_price;
    if (
      order.symbol_key !== symbolKey ||
      ACTIVE_ORDER_STATUSES.includes(order.status) ||
      order.status === "canceled" ||
      order.quantity <= 0 ||
      price == null ||
      price <= 0
    ) {
      continue;
    }
    const key = order.external_order_id;
    const place = places.get(key);
    const marker: OrderHistoryMarker = {
      key,
      index: place ?? markers.length,
      time: order.updated_at || order.created_at,
      price,
      order,
      executionLabel: executionLabels,
    };
    if (place === undefined) {
      places.set(key, markers.length);
      markers.push(marker);
    } else {
      markers[place] = marker;
    }
  }
  return markers.sort((a, b) => a.time - b.time);
}

/**
 * What a marker's `tradeOrder` overlay draws: its order as a filled history order at the
 * marker's price, with no open-order controls. Built only for the markers that get an overlay.
 * Every field is set, so an overlay that drew another fill keeps nothing of it.
 */
export function orderHistoryMarkerData(
  marker: OrderHistoryMarker
): EveryField<TradeOrderOverlayData> {
  const { order } = marker;
  return {
    external_order_id: order.external_order_id,
    chart_overlay_key: order.chart_overlay_key,
    client_order_id: order.client_order_id,
    symbol_key: order.symbol_key,
    side: order.side,
    position_side: order.position_side,
    order_type: order.order_type,
    status: order.status,
    quantity: order.quantity,
    filled_quantity: order.filled_quantity,
    price: order.price,
    average_price: order.average_price,
    stop_price: order.stop_price,
    commission: order.commission,
    realized_profit: order.realized_profit,
    created_at: order.created_at,
    updated_at: order.updated_at,
    note: order.note,
    mark: order.mark,
    display_price: marker.price,
    close_pnl: null,
    isActive: false,
    showInfo: false,
    canCancel: false,
    amendable: false,
    amending: false,
    dragging: undefined,
    amend_progress: 0,
    position_id: undefined,
    trigger_price_source: undefined,
    trigger_order_id: undefined,
    trigger_algo_order_id: undefined,
    preview: undefined,
    pnl_label: undefined,
    lines: undefined,
    execution_label: marker.executionLabel,
    move_discarded: undefined,
  };
}

/** The open time of bar `index`, also before the first bar and after the last one. */
function barTime(
  bars: readonly { timestamp: number }[],
  index: number,
  barMs: number | null
): number {
  const bar = bars[index];
  if (bar !== undefined) {
    return bar.timestamp;
  }
  const last = bars[bars.length - 1];
  if (index < 0 || last === undefined) {
    return Number.NEGATIVE_INFINITY;
  }
  return barMs === null
    ? Number.POSITIVE_INFINITY
    : last.timestamp + (index - (bars.length - 1)) * barMs;
}

/**
 * The times whose markers the chart needs: its visible bars (`range`, klinecharts' visible
 * range in bar indexes, the empty space after the last bar included) and `marginBars` on each
 * side. A view that reaches the first bars also takes every earlier marker, because
 * klinecharts keeps the bar index of that edge at 0. Bars after the last one are `barMs` apart
 * (none known: every later marker). `null` without bars.
 */
export function orderHistoryWindow(
  range: Pick<VisibleRange, "realFrom" | "realTo">,
  bars: readonly { timestamp: number }[],
  barMs: number | null,
  marginBars: number = ORDER_HISTORY_WINDOW_MARGIN_BARS
): OrderHistoryWindow | null {
  if (bars.length === 0) {
    return null;
  }
  const fromIndex = range.realFrom - marginBars;
  return {
    from:
      fromIndex <= 0
        ? Number.NEGATIVE_INFINITY
        : barTime(bars, fromIndex, barMs),
    to: barTime(bars, range.realTo + marginBars, barMs),
  };
}

export function sameOrderHistoryWindow(
  a: OrderHistoryWindow | null,
  b: OrderHistoryWindow | null
): boolean {
  return a === null || b === null
    ? a === b
    : a.from === b.from && a.to === b.to;
}

/** The first index of `markers` (oldest first) whose marker is not `before` a time. */
function firstIndexFrom(
  markers: readonly OrderHistoryMarker[],
  before: (marker: OrderHistoryMarker) => boolean
): number {
  let low = 0;
  let high = markers.length;
  while (low < high) {
    const middle = (low + high) >> 1;
    const marker = markers[middle];
    if (marker !== undefined && before(marker)) {
      low = middle + 1;
    } else {
      high = middle;
    }
  }
  return low;
}

/** The markers (oldest first) whose time is in `span`. */
export function markersInWindow(
  markers: readonly OrderHistoryMarker[],
  span: OrderHistoryWindow
): OrderHistoryMarker[] {
  return markers.slice(
    firstIndexFrom(markers, ({ time }) => time < span.from),
    firstIndexFrom(markers, ({ time }) => time <= span.to)
  );
}

function markerPoints(
  marker: OrderHistoryMarker
): NonNullable<OverlayCreate["points"]> {
  return [{ timestamp: marker.time, value: marker.price }];
}

/** The number of `markers` (oldest first) whose time is in `span`. */
function markerCountInWindow(
  markers: readonly OrderHistoryMarker[],
  span: OrderHistoryWindow
): number {
  return (
    firstIndexFrom(markers, ({ time }) => time <= span.to) -
    firstIndexFrom(markers, ({ time }) => time < span.from)
  );
}

/** The markers the chart draws for one view (`orderHistoryView`). */
export type OrderHistoryView = {
  /** The times whose markers are drawn (`orderHistoryWindow`); `null` without bars. */
  readonly window: OrderHistoryWindow | null;
  /** More markers are on the visible bars than the chart draws (`ORDER_HISTORY_DRAWN_LIMIT`). */
  readonly overLimit: boolean;
  /** The drawn markers, oldest first: none over the limit. */
  readonly drawn: readonly OrderHistoryMarker[];
};

/**
 * The markers drawn for the view `range`: those of its window (`orderHistoryWindow`), or none
 * when more than `ORDER_HISTORY_DRAWN_LIMIT` are on its visible bars. Counted with binary
 * searches, so a view of a long run costs no more than its drawn markers.
 */
export function orderHistoryView(
  range: Pick<VisibleRange, "realFrom" | "realTo">,
  bars: readonly { timestamp: number }[],
  barMs: number | null,
  markers: readonly OrderHistoryMarker[]
): OrderHistoryView {
  const drawnWindow = orderHistoryWindow(range, bars, barMs);
  const visible = orderHistoryWindow(range, bars, barMs, 0);
  const overLimit =
    visible !== null &&
    markerCountInWindow(markers, visible) > ORDER_HISTORY_DRAWN_LIMIT;
  return {
    window: drawnWindow,
    overLimit,
    drawn:
      drawnWindow === null || overLimit
        ? []
        : markersInWindow(markers, drawnWindow),
  };
}

/**
 * The notice of a view after one that was (`wasOverLimit`) or was not over the limit:
 * `ORDER_HISTORY_LIMIT_NOTICE` when this view goes over it, so the app shows it once each time
 * the view comes to hold too many fills, not on every frame; else none.
 */
export function orderHistoryLimitNotice(
  wasOverLimit: boolean,
  view: Pick<OrderHistoryView, "overLimit">
): KLineChartNotice | null {
  return view.overLimit && !wasOverLimit ? ORDER_HISTORY_LIMIT_NOTICE : null;
}

/**
 * Whether two views of the same markers draw the same and give the same notice: their windows
 * and their over-limit states are the same. The window's margin bars are not counted for the
 * limit, so two views can share a window and still hold a different count on their visible
 * bars (at the first bars, every earlier marker is in both windows).
 */
export function sameOrderHistoryView(
  a: OrderHistoryView | null,
  b: OrderHistoryView
): boolean {
  return (
    a !== null &&
    a.overLimit === b.overLimit &&
    sameOrderHistoryWindow(a.window, b.window)
  );
}

/**
 * The z-levels of `markers` (order id → z-level; `arrivalZLevels`, upper band). A fill keeps
 * the z-level its order got when it first reached the chart, so it stacks above every overlay
 * created before its order reached the chart and below every overlay created after, whenever
 * a scroll draws it; markers created together keep their orders' order. In the upper band, a
 * fill stacks above a closed position's span that reached the chart with the same overlay
 * count.
 */
export function orderHistoryZLevels(
  markers: readonly OrderHistoryMarker[],
  previous: ReadonlyMap<string, number>,
  overlayCount: number
): Map<string, number> {
  return arrivalZLevels(markers, previous, overlayCount, "upper");
}

/** How the history markers are drawn with an overlay pool, at their z-levels (`zLevels`). */
export function orderHistoryLayer(
  zLevels: ReadonlyMap<string, number>
): OverlayPoolLayer<OrderHistoryMarker, TradeOrderOverlayData> {
  return {
    name: "tradeOrder",
    groupId: TRADING_OVERLAY_GROUPS.orderHistory,
    key: (marker) => marker.key,
    zLevel: (key) => zLevels.get(key),
    points: markerPoints,
    extendData: orderHistoryMarkerData,
  };
}
