/**
 * klinecharts overlay group ids of the trading layers. Each trading layer creates its overlays
 * in its group; the screenshot leaves these groups out when "Orders and positions on
 * screenshots" is off.
 */
export const TRADING_OVERLAY_GROUPS = {
  /** Open order lines and the preview orders. */
  openOrders: "ltx-open-orders",
  /** Position lines, their fills and the preview positions. */
  positions: "ltx-positions",
  liquidationPrice: "ltx-liquidation-price",
  breakevenPrice: "ltx-breakeven-price",
  /** Filled-order markers and their execution labels. */
  orderHistory: "ltx-order-history",
  /** Finished positions. */
  positionHistory: "ltx-position-history",
} as const;

export type TradingOverlayGroup =
  (typeof TRADING_OVERLAY_GROUPS)[keyof typeof TRADING_OVERLAY_GROUPS];

/** Every trading overlay group. */
export const TRADING_OVERLAY_GROUP_IDS: readonly TradingOverlayGroup[] =
  Object.values(TRADING_OVERLAY_GROUPS);
