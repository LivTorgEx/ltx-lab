import { OrderSide } from "../types/client/direction";
import type { PositionOrder } from "../types/client/order";
import type { TradeOrder } from "../types/client/trade";

/**
 * A trade order with the strategy's note and mark of its fill: a live history order (no
 * note or mark) or a backtest run's fill (`backtestRunTrading`).
 */
export type TradeOrderFill = TradeOrder & {
  note?: string | null;
  mark?: string | null;
};

/** The order info popover's rows of a history order marker. */
export function positionOrderFromTradeOrder(
  order: TradeOrderFill
): PositionOrder {
  return {
    id: order.external_order_id,
    original_id: order.external_order_id,
    price: order.average_price ?? order.price ?? 0,
    qty: order.side === OrderSide.BUY ? order.quantity : -order.quantity,
    side: order.side,
    created_at: order.created_at,
    order_type: order.order_type,
    stop_price: order.stop_price ?? undefined,
    update_at: order.updated_at || order.created_at,
    client_id: order.client_order_id ?? undefined,
    note: order.note ?? null,
    mark: order.mark ?? null,
    status: order.status,
    qty_filled: order.filled_quantity,
    position_side: order.position_side ?? undefined,
    realized_pnl: order.realized_profit,
    fee: order.commission,
  };
}
