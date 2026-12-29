import assert from "node:assert/strict";
import { test } from "node:test";

import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { screenshotHiddenOverlays } from "../screenshot/captureChart";
import type { TradePositionHistory } from "../types/client/trade";
import { orderHistoryMarkers, orderHistoryZLevels } from "./orderHistoryWindow";
import {
  positionHistoryOverlay,
  positionHistorySpans,
  positionHistoryZLevels,
  spansInWindow,
} from "./positionHistoryOverlay";

const CLOSED: TradePositionHistory = {
  position_id: "p1",
  symbol_key: "exchange#btcusdt#swap",
  position_side: "short",
  quantity: -2,
  entry_price: 100,
  exit_price: 90,
  open_at: "2026-01-01T00:00:00Z",
  closed_at: 1_767_229_200_000,
  exit_type: null,
  fee: 0.1,
  realized_profit: 19.9,
  cost: 200,
};

test("a closed position's span is in the position history group, so a screenshot without trading leaves it out", () => {
  const overlay = positionHistoryOverlay(CLOSED);
  assert.ok(overlay !== null);
  assert.equal(overlay.groupId, TRADING_OVERLAY_GROUPS.positionHistory);
  assert.ok(
    screenshotHiddenOverlays(false).some(
      (filter) => filter.groupId === overlay.groupId
    )
  );
  assert.ok(
    screenshotHiddenOverlays(true).every(
      (filter) => filter.groupId !== overlay.groupId
    )
  );
});

test("the span runs from the entry to the exit with the closed size", () => {
  const overlay = positionHistoryOverlay(CLOSED);
  assert.ok(overlay !== null);
  const opened = Date.parse("2026-01-01T00:00:00Z");
  assert.equal(overlay.name, "tradePositionHistory");
  assert.equal(overlay.lock, true);
  assert.equal(overlay.id, `trade_position_history_p1_${opened}_1767229200000`);
  assert.deepEqual(overlay.points, [
    { timestamp: opened, value: 100 },
    { timestamp: 1_767_229_200_000, value: 90 },
  ]);
  assert.deepEqual(overlay.extendData, {
    position_side: "short",
    quantity: 2,
    realized_profit: 19.9,
    showInfo: false,
  });
});

test("a position without valid times or prices has no span", () => {
  assert.equal(positionHistoryOverlay({ ...CLOSED, open_at: "soon" }), null);
  assert.equal(positionHistoryOverlay({ ...CLOSED, exit_price: 0 }), null);
  assert.equal(positionHistoryOverlay({ ...CLOSED, entry_price: -1 }), null);
});

const HOUR = 3_600_000;
const T0 = Date.UTC(2026, 0, 1);

function closedAt(id: string, openHour: number, closeHour: number) {
  return {
    ...CLOSED,
    position_id: id,
    open_at: T0 + openHour * HOUR,
    closed_at: T0 + closeHour * HOUR,
  };
}

test("the chart's spans are the closed positions of its symbol with valid times and prices, in list order", () => {
  const spans = positionHistorySpans(
    [
      closedAt("b", 5, 8),
      { ...closedAt("other", 1, 2), symbol_key: "exchange#ethusdt#swap" },
      { ...closedAt("bad", 1, 2), exit_price: 0 },
      closedAt("a", 1, 3),
    ],
    CLOSED.symbol_key
  );
  assert.deepEqual(
    spans.map(({ overlay, index, from, to }) => [
      overlay.extendData,
      index,
      from,
      to,
    ]),
    [
      [
        {
          position_side: "short",
          quantity: 2,
          realized_profit: 19.9,
          showInfo: false,
        },
        0,
        T0 + 5 * HOUR,
        T0 + 8 * HOUR,
      ],
      [
        {
          position_side: "short",
          quantity: 2,
          realized_profit: 19.9,
          showInfo: false,
        },
        1,
        T0 + HOUR,
        T0 + 3 * HOUR,
      ],
    ]
  );
  assert.deepEqual(
    spans.map(({ key, overlay }) => key === overlay.id),
    [true, true]
  );
});

test("a span is drawn when it reaches into the window, also when it starts before and ends after it", () => {
  const spans = positionHistorySpans(
    [
      closedAt("before", 0, 2),
      closedAt("touch", 1, 4),
      closedAt("across", 2, 20),
      closedAt("inside", 5, 6),
      closedAt("after", 11, 12),
    ],
    CLOSED.symbol_key
  );
  const shown = spansInWindow(spans, {
    from: T0 + 4 * HOUR,
    to: T0 + 10 * HOUR,
  });
  assert.deepEqual(
    shown.map(({ overlay }) => overlay.id.split("_")[3]),
    ["touch", "across", "inside"]
  );
});

test("spans that reach the chart with the same overlay count as the fills stack below every fill", () => {
  const spans = positionHistorySpans(
    Array.from({ length: 300 }, (_, index) =>
      closedAt(`p${index}`, index, index + 1)
    ),
    CLOSED.symbol_key
  );
  const fills = orderHistoryMarkers(
    [
      {
        external_order_id: "f-1",
        client_order_id: null,
        symbol_key: CLOSED.symbol_key,
        side: "buy",
        position_side: "long",
        order_type: "limit",
        status: "filled",
        quantity: 1,
        filled_quantity: 1,
        price: 100,
        average_price: 100,
        stop_price: null,
        commission: 0,
        realized_profit: null,
        created_at: T0,
        updated_at: T0,
      },
    ],
    CLOSED.symbol_key,
    true
  );
  const spanLevels = [...positionHistoryZLevels(spans, new Map(), 9).values()];
  const fillLevels = [...orderHistoryZLevels(fills, new Map(), 9).values()];
  assert.ok(Math.max(...spanLevels) < Math.min(...fillLevels));
  assert.ok(spanLevels.every((level) => level > 8 && level < 9));
});
