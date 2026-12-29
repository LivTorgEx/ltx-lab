import type { OverlayCreate } from "klinecharts";

import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import type { TradePositionHistory } from "../types/client/trade";
import type { OrderHistoryWindow } from "./orderHistoryWindow";
import {
  arrivalZLevels,
  type EveryField,
  type OverlayPoolLayer,
} from "./overlayPool";

/** What a closed position's span draws (`overlay.extendData` of `tradePositionHistory`). */
export type TradePositionHistoryOverlayData = Pick<
  TradePositionHistory,
  "position_side" | "quantity" | "realized_profit"
> & {
  showInfo?: boolean;
};

/** A closed position's span on the chart: its id, points and what it draws. */
export type PositionHistoryOverlay = OverlayCreate & {
  id: string;
  points: NonNullable<OverlayCreate["points"]>;
  extendData: EveryField<TradePositionHistoryOverlayData>;
};

function toTimestamp(value: number | string) {
  return typeof value === "number" ? value : Date.parse(value);
}

/**
 * The `tradePositionHistory` span of a closed position from its entry to its exit, in the
 * position history group (the screenshot leaves it out with "Orders and positions on
 * screenshots" off); `null` without valid times and prices.
 */
export function positionHistoryOverlay(
  position: TradePositionHistory
): PositionHistoryOverlay | null {
  const startTimestamp = toTimestamp(position.open_at);
  const endTimestamp = toTimestamp(position.closed_at);
  if (
    !Number.isFinite(startTimestamp) ||
    !Number.isFinite(endTimestamp) ||
    position.entry_price <= 0 ||
    position.exit_price <= 0
  ) {
    return null;
  }
  return {
    name: "tradePositionHistory",
    id: `trade_position_history_${position.position_id}_${startTimestamp}_${endTimestamp}`,
    groupId: TRADING_OVERLAY_GROUPS.positionHistory,
    points: [
      { timestamp: startTimestamp, value: position.entry_price },
      { timestamp: endTimestamp, value: position.exit_price },
    ],
    lock: true,
    extendData: {
      position_side: position.position_side,
      quantity: Math.abs(position.quantity),
      realized_profit: position.realized_profit,
      showInfo: false,
    },
  };
}

/** A closed position's span and where it lies in time. */
export type PositionHistorySpan = {
  /** The span's id (`positionHistoryOverlay`): one span per key. */
  readonly key: string;
  /** Its place among the positions it came from. */
  readonly index: number;
  /** Entry and exit times, ms. */
  readonly from: number;
  readonly to: number;
  readonly overlay: PositionHistoryOverlay;
};

/** The spans of the closed positions of `symbolKey` with valid times and prices, in list order. */
export function positionHistorySpans(
  positions: readonly TradePositionHistory[],
  symbolKey: string
): PositionHistorySpan[] {
  const spans: PositionHistorySpan[] = [];
  positions.forEach((position) => {
    if (position.symbol_key !== symbolKey) return;
    const overlay = positionHistoryOverlay(position);
    const [entry, exit] = overlay?.points ?? [];
    if (
      overlay === null ||
      entry?.timestamp === undefined ||
      exit?.timestamp === undefined
    ) {
      return;
    }
    spans.push({
      key: overlay.id,
      index: spans.length,
      from: Math.min(entry.timestamp, exit.timestamp),
      to: Math.max(entry.timestamp, exit.timestamp),
      overlay,
    });
  });
  return spans;
}

/** The spans that reach into `span` (from entry to exit, both ends included), in list order. */
export function spansInWindow(
  spans: readonly PositionHistorySpan[],
  span: OrderHistoryWindow
): PositionHistorySpan[] {
  return spans.filter(({ from, to }) => to >= span.from && from <= span.to);
}

/**
 * The z-levels of `spans` (key → z-level; `arrivalZLevels`, lower band): a span keeps the
 * z-level it got when its position reached the chart, whenever a scroll draws it, and stacks
 * below the fills that reached the chart with the same overlay count.
 */
export function positionHistoryZLevels(
  spans: readonly PositionHistorySpan[],
  previous: ReadonlyMap<string, number>,
  overlayCount: number
): Map<string, number> {
  return arrivalZLevels(spans, previous, overlayCount, "lower");
}

/** How the spans are drawn with an overlay pool, at their z-levels (`zLevels`). */
export function positionHistoryLayer(
  zLevels: ReadonlyMap<string, number>
): OverlayPoolLayer<PositionHistorySpan, TradePositionHistoryOverlayData> {
  return {
    name: "tradePositionHistory",
    groupId: TRADING_OVERLAY_GROUPS.positionHistory,
    key: (span) => span.key,
    zLevel: (key) => zLevels.get(key),
    points: (span) => span.overlay.points,
    extendData: (span) => span.overlay.extendData,
  };
}
