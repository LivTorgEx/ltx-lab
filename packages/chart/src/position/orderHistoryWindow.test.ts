import assert from "node:assert/strict";
import { test } from "node:test";

import type { OverlayCreate } from "klinecharts";

import { TRADING_OVERLAY_GROUPS } from "../display/displayGroups";
import { screenshotHiddenOverlays } from "../screenshot/captureChart";
import type { TradeOrderFill } from "../utils/tradeOrderFill";
import {
  markersInWindow,
  ORDER_HISTORY_DRAWN_LIMIT,
  ORDER_HISTORY_LIMIT_NOTICE,
  orderHistoryLayer,
  orderHistoryLimitNotice,
  orderHistoryMarkerData,
  orderHistoryMarkers,
  orderHistoryView,
  orderHistoryWindow,
  orderHistoryZLevels,
  sameOrderHistoryView,
  sameOrderHistoryWindow,
  type OrderHistoryMarker,
} from "./orderHistoryWindow";
import {
  createOverlayPool,
  syncOverlayPool,
  type OverlayPoolChart,
} from "./overlayPool";

const SYMBOL = "exchange#base-quote#swap";
const T0 = Date.UTC(2026, 5, 1, 0, 0, 0);
const MINUTE = 60_000;

function order(overrides: Partial<TradeOrderFill> = {}): TradeOrderFill {
  return {
    external_order_id: "f-1",
    client_order_id: null,
    symbol_key: SYMBOL,
    side: "buy",
    position_side: "long",
    order_type: "limit",
    status: "filled",
    quantity: 2,
    filled_quantity: 2,
    price: 100,
    average_price: 100,
    stop_price: null,
    commission: 0.02,
    realized_profit: null,
    created_at: T0,
    updated_at: T0,
    ...overrides,
  };
}

/** `count` fills one minute apart from T0, and the 1m bars they sit on. */
function minuteRun(count: number) {
  const orders = Array.from({ length: count }, (_, index) =>
    order({
      external_order_id: `f-${index}`,
      side: index % 2 === 0 ? "buy" : "sell",
      created_at: T0 + index * MINUTE,
      updated_at: T0 + index * MINUTE,
    })
  );
  const bars = Array.from({ length: count }, (_, index) => ({
    timestamp: T0 + index * MINUTE,
  }));
  return { orders, bars };
}

/**
 * A chart that keeps its overlays and counts the calls the markers make. As klinecharts does,
 * a new overlay without a z-level gets the pane's overlay count, and a new `extendData` is
 * merged into the overlay's own.
 */
function fakeChart() {
  const overlays = new Map<string, OverlayCreate & { id: string }>();
  const calls: {
    create: number;
    override: Partial<OverlayCreate>[];
    remove: string[];
  } = {
    create: 0,
    override: [],
    remove: [],
  };
  let next = 0;
  const chart: OverlayPoolChart = {
    createOverlay(value) {
      calls.create += 1;
      const ids = (Array.isArray(value) ? value : [value]).map((item) => {
        if (typeof item === "string") return null;
        const id = `overlay_${next}`;
        next += 1;
        overlays.set(id, {
          visible: true,
          zLevel: overlays.size,
          ...item,
          id,
        });
        return id;
      });
      return Array.isArray(value) ? ids : (ids[0] ?? null);
    },
    overrideOverlay(override) {
      const id = override.id;
      if (id === undefined) return false;
      calls.override.push(override);
      const overlay = overlays.get(id);
      if (overlay === undefined) return false;
      const before = overlay.extendData;
      const after = override.extendData;
      overlays.set(id, {
        ...overlay,
        ...override,
        id,
        extendData:
          typeof before === "object" &&
          before !== null &&
          typeof after === "object" &&
          after !== null
            ? { ...before, ...after }
            : (after ?? before),
      });
      return true;
    },
    removeOverlay(filter) {
      if (filter?.id === undefined) return false;
      calls.remove.push(filter.id);
      return overlays.delete(filter.id);
    },
    getOverlays() {
      return [...overlays.values()].map(({ id, zLevel }) => ({
        id,
        zLevel: zLevel ?? 0,
      }));
    },
  };
  /** The drawn overlays' fills, by their order id. */
  const drawn = () =>
    [...overlays.values()]
      .filter((overlay) => overlay.visible === true)
      .map((overlay) => {
        const data = overlay.extendData;
        return typeof data === "object" &&
          data !== null &&
          "external_order_id" in data &&
          typeof data.external_order_id === "string"
          ? data.external_order_id
          : null;
      });
  /** Whether the fill of overlay `id` shows its info label on hover; null without one. */
  const executionLabel = (id: string) => {
    const data = overlays.get(id)?.extendData;
    return typeof data === "object" &&
      data !== null &&
      "execution_label" in data &&
      typeof data.execution_label === "boolean"
      ? data.execution_label
      : null;
  };
  return { chart, overlays, calls, drawn, executionLabel };
}

/** The markers of `orders` and their z-levels, as the chart draws them first. */
function drawnMarkers(
  orders: readonly TradeOrderFill[],
  executionLabels = true
) {
  const markers = orderHistoryMarkers(orders, SYMBOL, executionLabels);
  return { markers, zLevels: orderHistoryZLevels(markers, new Map(), 0) };
}

function windowOf(
  bars: readonly { timestamp: number }[],
  realFrom: number,
  realTo: number
) {
  const span = orderHistoryWindow({ realFrom, realTo }, bars, MINUTE);
  assert.ok(span !== null);
  return span;
}

function keysOf(markers: readonly OrderHistoryMarker[]) {
  return markers.map(({ key }) => key);
}

test("every filled order of the chart's symbol gets one marker; working, cancelled, empty and priceless orders and other symbols get none", () => {
  const markers = orderHistoryMarkers(
    [
      order({ external_order_id: "filled" }),
      order({
        external_order_id: "other",
        symbol_key: "exchange#x-quote#swap",
      }),
      order({ external_order_id: "new", status: "new" }),
      order({ external_order_id: "part", status: "partially_filled" }),
      order({ external_order_id: "trigger", status: "pending_trigger" }),
      order({ external_order_id: "canceled", status: "canceled" }),
      order({ external_order_id: "empty", quantity: 0 }),
      order({
        external_order_id: "priceless",
        average_price: null,
        price: null,
        stop_price: null,
      }),
    ],
    SYMBOL,
    true
  );
  assert.deepEqual(keysOf(markers), ["filled"]);
});

test("a marker sits at the fill's average price, else its order price, else its stop price, at its update time", () => {
  const [average, price, stop, created] = orderHistoryMarkers(
    [
      order({ external_order_id: "a", average_price: 101, price: 100 }),
      order({
        external_order_id: "p",
        average_price: null,
        price: 102,
        updated_at: T0 + MINUTE,
      }),
      order({
        external_order_id: "s",
        order_type: "stop_market",
        average_price: null,
        price: null,
        stop_price: 103,
        updated_at: T0 + 2 * MINUTE,
      }),
      order({
        external_order_id: "c",
        created_at: T0 + 3 * MINUTE,
        updated_at: 0,
      }),
    ],
    SYMBOL,
    false
  );
  assert.deepEqual(
    [average, price, stop, created].map((marker) => {
      assert.ok(marker !== undefined);
      const data = orderHistoryMarkerData(marker);
      return [
        marker.key,
        marker.price,
        marker.time,
        data.display_price,
        data.execution_label,
        data.isActive,
      ];
    }),
    [
      ["a", 101, T0, 101, false, false],
      ["p", 102, T0 + MINUTE, 102, false, false],
      ["s", 103, T0 + 2 * MINUTE, 103, false, false],
      ["c", 100, T0 + 3 * MINUTE, 100, false, false],
    ]
  );
});

test("markers come oldest first, and an order listed twice keeps its last listing at its first place", () => {
  const markers = orderHistoryMarkers(
    [
      order({ external_order_id: "late", updated_at: T0 + 5 * MINUTE }),
      order({ external_order_id: "twice", updated_at: T0 + MINUTE }),
      order({ external_order_id: "early", updated_at: T0 }),
      order({
        external_order_id: "twice",
        average_price: 99,
        updated_at: T0 + 2 * MINUTE,
      }),
    ],
    SYMBOL,
    true
  );
  assert.deepEqual(
    markers.map(({ key, index, time, price }) => [key, index, time, price]),
    [
      ["early", 2, T0, 100],
      ["twice", 1, T0 + 2 * MINUTE, 99],
      ["late", 0, T0 + 5 * MINUTE, 100],
    ]
  );
});

test("the window holds the visible bars and two bars on each side; after the last bar it goes on at the bar length", () => {
  const { bars } = minuteRun(100);
  assert.deepEqual(windowOf(bars, 40, 60), {
    from: T0 + 38 * MINUTE,
    to: T0 + 62 * MINUTE,
  });
  // The view reaches 20 bars past the last bar (index 99).
  assert.deepEqual(windowOf(bars, 90, 120), {
    from: T0 + 88 * MINUTE,
    to: T0 + 122 * MINUTE,
  });
  assert.deepEqual(
    orderHistoryWindow({ realFrom: 90, realTo: 120 }, bars, null),
    { from: T0 + 88 * MINUTE, to: Number.POSITIVE_INFINITY }
  );
});

test("a view at the first bars takes every earlier marker; a chart without bars needs none", () => {
  const { bars } = minuteRun(100);
  assert.equal(windowOf(bars, 0, 30).from, Number.NEGATIVE_INFINITY);
  assert.equal(windowOf(bars, 2, 30).from, Number.NEGATIVE_INFINITY);
  assert.equal(windowOf(bars, 3, 30).from, T0 + MINUTE);
  assert.equal(
    orderHistoryWindow({ realFrom: 0, realTo: 30 }, [], MINUTE),
    null
  );
});

test("the markers in a window are those whose time is in it, both ends included", () => {
  const { orders } = minuteRun(10);
  const markers = orderHistoryMarkers(orders, SYMBOL, true);
  assert.deepEqual(
    keysOf(
      markersInWindow(markers, { from: T0 + 3 * MINUTE, to: T0 + 5 * MINUTE })
    ),
    ["f-3", "f-4", "f-5"]
  );
  assert.deepEqual(
    keysOf(
      markersInWindow(markers, {
        from: Number.NEGATIVE_INFINITY,
        to: T0 + MINUTE,
      })
    ),
    ["f-0", "f-1"]
  );
  assert.deepEqual(
    keysOf(
      markersInWindow(markers, { from: T0 + 20 * MINUTE, to: T0 + 30 * MINUTE })
    ),
    []
  );
});

test("the same window is the same; a moved window or a missing one is not", () => {
  const span = { from: T0, to: T0 + MINUTE };
  assert.equal(sameOrderHistoryWindow(span, { ...span }), true);
  assert.equal(sameOrderHistoryWindow(null, null), true);
  assert.equal(sameOrderHistoryWindow(span, null), false);
  assert.equal(
    sameOrderHistoryWindow(span, { from: T0, to: T0 + 2 * MINUTE }),
    false
  );
});

/** Draws the markers of `zLevels` for each view as the chart's renderer does. */
function renderer(zLevels: ReadonlyMap<string, number>) {
  const fake = fakeChart();
  const pool = createOverlayPool<OrderHistoryMarker>();
  const layer = orderHistoryLayer(zLevels);
  const draw = (shown: readonly OrderHistoryMarker[]) =>
    syncOverlayPool(fake.chart, pool, layer, shown);
  return { ...fake, pool, draw };
}

function viewOf(
  markers: readonly OrderHistoryMarker[],
  bars: readonly { timestamp: number }[],
  realFrom: number,
  realTo: number
) {
  return orderHistoryView({ realFrom, realTo }, bars, MINUTE, markers);
}

test("a run of 100,000 fills draws only the fills on and around the visible bars, in one create call", () => {
  const { orders, bars } = minuteRun(100_000);
  const { markers, zLevels } = drawnMarkers(orders);
  const { overlays, calls, pool, draw } = renderer(zLevels);

  // 1,000 fills on the visible bars 50,000 to 50,999: all of them are drawn.
  const view = viewOf(markers, bars, 50_000, 50_999);
  assert.equal(view.overLimit, false);
  draw(view.drawn);

  // Bars 49,998 to 51,001, both included.
  assert.equal(overlays.size, 1_004);
  assert.equal(calls.create, 1);
  assert.deepEqual(calls.override, []);
  assert.ok(pool.byKey.has("f-49998") && pool.byKey.has("f-51001"));
  assert.ok(!pool.byKey.has("f-49997") && !pool.byKey.has("f-51002"));
});

test("with more than 1,000 fills on the visible bars none is drawn and their overlays wait hidden; zooming in draws them again with the same overlays", () => {
  const { orders, bars } = minuteRun(5_000);
  const { markers, zLevels } = drawnMarkers(orders);
  const { overlays, calls, drawn, draw } = renderer(zLevels);
  draw(viewOf(markers, bars, 1_000, 1_500).drawn);
  assert.equal(drawn().length, 505);

  const wide = viewOf(markers, bars, 1_000, 1_000 + ORDER_HISTORY_DRAWN_LIMIT);
  assert.equal(wide.overLimit, true);
  assert.deepEqual(wide.drawn, []);
  draw(wide.drawn);
  assert.deepEqual(drawn(), []);
  assert.equal(overlays.size, 505);
  assert.deepEqual(calls.remove, []);

  // Zoomed in again: the same 505 overlays draw the view's fills; none is created.
  draw(viewOf(markers, bars, 2_000, 2_500).drawn);
  assert.equal(calls.create, 1);
  assert.equal(overlays.size, 505);
  assert.deepEqual(
    drawn().sort(),
    keysOf(markersInWindow(markers, windowOf(bars, 2_000, 2_500))).sort()
  );
});

test("the limit counts the fills on the visible bars only: exactly 1,000 in view are all drawn", () => {
  const { orders, bars } = minuteRun(3_000);
  const markers = orderHistoryMarkers(orders, SYMBOL, true);
  // Bars 1,000 to 1,999: 1,000 fills in view, 1,004 drawn with the window's margin.
  const atLimit = viewOf(markers, bars, 1_000, 1_999);
  assert.equal(atLimit.overLimit, false);
  assert.equal(atLimit.drawn.length, 1_004);
  assert.equal(viewOf(markers, bars, 1_000, 2_000).overLimit, true);
});

test("the app is told once each time the view comes to hold more fills than the chart draws", () => {
  const over = { overLimit: true };
  const under = { overLimit: false };
  const views = [under, over, over, over, under, under, over];
  let wasOverLimit = false;
  const notices = views.map((view) => {
    const notice = orderHistoryLimitNotice(wasOverLimit, view);
    wasOverLimit = view.overLimit;
    return notice;
  });
  assert.deepEqual(notices, [
    null,
    ORDER_HISTORY_LIMIT_NOTICE,
    null,
    null,
    null,
    null,
    ORDER_HISTORY_LIMIT_NOTICE,
  ]);
  assert.deepEqual(ORDER_HISTORY_LIMIT_NOTICE, {
    kind: "limit",
    message:
      "Only 1000 orders can be drawn. Zoom in or use a lower timeframe to see more.",
  });
});

test("a scroll by one bar gives the overlay of the fill that left to the one that came in: nothing is created or removed", () => {
  const { orders, bars } = minuteRun(1_000);
  const { markers, zLevels } = drawnMarkers(orders);
  const { overlays, calls, drawn, pool, draw } = renderer(zLevels);
  draw(viewOf(markers, bars, 100, 200).drawn);
  const left = pool.byKey.get("f-98")?.id;
  assert.ok(left !== undefined);

  draw(viewOf(markers, bars, 101, 201).drawn);

  assert.deepEqual(calls.remove, []);
  assert.equal(calls.create, 1);
  assert.equal(calls.override.length, 1);
  assert.equal(pool.byKey.get("f-203")?.id, left);
  // The pane keeps its overlay count, so an overlay created now stacks above the fills.
  assert.equal(overlays.size, 105);
  assert.equal(drawn().length, 105);
  assert.ok(!drawn().includes("f-98") && drawn().includes("f-203"));
  assert.equal(overlays.get(left)?.zLevel, zLevels.get("f-203"));
});

test("a pan across a run of 100,000 fills never holds more overlays than one view draws", () => {
  const { orders, bars } = minuteRun(100_000);
  const { markers, zLevels } = drawnMarkers(orders);
  const { overlays, calls, drawn, draw } = renderer(zLevels);
  for (let end = 100_000; end > 999; end -= 400) {
    draw(viewOf(markers, bars, end - 999, end).drawn);
  }
  assert.ok(overlays.size <= 1_004);
  assert.deepEqual(calls.remove, []);
  assert.equal(drawn().length, overlays.size);
});

test("an overlay that drew another fill keeps nothing of it: no note, mark or old order data", () => {
  const { bars } = minuteRun(10);
  const orders = [
    order({ external_order_id: "noted", note: "grid", mark: "g-1" }),
    order({
      external_order_id: "plain",
      side: "sell",
      created_at: T0 + 5 * MINUTE,
      updated_at: T0 + 5 * MINUTE,
    }),
  ];
  const { markers, zLevels } = drawnMarkers(orders);
  const { overlays, pool, draw } = renderer(zLevels);
  draw(markersInWindow(markers, { from: T0, to: T0 }));
  const id = pool.byKey.get("noted")?.id;
  assert.ok(id !== undefined);

  draw(viewOf(markers, bars, 5, 6).drawn.filter(({ key }) => key === "plain"));

  assert.equal(pool.byKey.get("plain")?.id, id);
  const plain = markers.find(({ key }) => key === "plain");
  assert.ok(plain !== undefined);
  assert.deepEqual(overlays.get(id)?.extendData, orderHistoryMarkerData(plain));
  const data = orderHistoryMarkerData(plain);
  assert.equal(data.note, undefined);
  assert.equal(data.mark, undefined);
  assert.equal(data.side, "sell");
});

test("changed orders update the drawn fills at once, at the z-levels their orders got", () => {
  const { orders, bars } = minuteRun(50);
  const first = drawnMarkers(orders, true);
  const { chart, overlays, calls, executionLabel, pool, draw } = renderer(
    first.zLevels
  );
  draw(viewOf(first.markers, bars, 30, 40).drawn);
  calls.override = [];

  // A replay step or a refetch: the same orders, Execution labels now off.
  const changed = orderHistoryMarkers(orders, SYMBOL, false);
  const zLevels = orderHistoryZLevels(changed, first.zLevels, overlays.size);
  syncOverlayPool(
    chart,
    pool,
    orderHistoryLayer(zLevels),
    viewOf(changed, bars, 30, 40).drawn
  );
  // The 15 fills in view take their new data at their own z-levels.
  assert.equal(calls.override.length, 15);
  assert.ok(
    calls.override.every(
      (override) =>
        override.extendData !== undefined && override.zLevel === undefined
    )
  );
  const id = pool.byKey.get("f-35")?.id;
  assert.ok(id !== undefined);
  assert.equal(executionLabel(id), false);
  assert.deepEqual([...zLevels.entries()], [...first.zLevels.entries()]);
});

test("a marker is a locked history order in the order history group, so a screenshot without trading leaves it out", () => {
  const fill = order({ external_order_id: "f-1", note: "grid", mark: "g-1" });
  const { markers, zLevels } = drawnMarkers([fill]);
  const { overlays, draw } = renderer(zLevels);
  draw(markers);

  const [overlay] = [...overlays.values()];
  assert.ok(overlay !== undefined);
  assert.equal(overlay.name, "tradeOrder");
  assert.equal(overlay.groupId, TRADING_OVERLAY_GROUPS.orderHistory);
  assert.equal(overlay.lock, true);
  assert.deepEqual(overlay.points, [{ timestamp: T0, value: 100 }]);
  assert.deepEqual(overlay.extendData, {
    ...fill,
    chart_overlay_key: undefined,
    display_price: 100,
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
    execution_label: true,
    move_discarded: undefined,
  });
  assert.ok(
    screenshotHiddenOverlays(false).some(
      (filter) => filter.groupId === overlay.groupId
    )
  );
});

test("overlapping triangles stack as their orders are listed", () => {
  // A hedged run lists the long position's fills, then the short position's, which overlap
  // in time.
  const orders = [
    order({ external_order_id: "long-1", updated_at: T0 }),
    order({ external_order_id: "long-2", updated_at: T0 + 2 * MINUTE }),
    order({
      external_order_id: "short-1",
      side: "sell",
      position_side: "short",
      updated_at: T0 + MINUTE,
    }),
  ];
  const { zLevels } = drawnMarkers(orders);
  const level = (key: string) => zLevels.get(key) ?? Number.NaN;
  assert.ok(level("long-1") < level("long-2"));
  assert.ok(level("long-2") < level("short-1"));
});

test("a fill stacks above the overlays made before its order reached the chart and below those made after, in its orders' order", () => {
  const { orders } = minuteRun(3);
  const markers = orderHistoryMarkers(orders, SYMBOL, true);
  // 7 overlays in the pane: klinecharts gives the next one z-level 7.
  const first = orderHistoryZLevels(markers, new Map(), 7);
  const levels = keysOf(markers).map((key) => first.get(key) ?? Number.NaN);
  assert.deepEqual(
    levels,
    [...levels].sort((a, b) => a - b)
  );
  assert.ok(levels.every((level) => level > 6 && level < 7));

  // A new fill arrives with 20 overlays in the pane: the earlier fills keep their z-levels.
  const more = orderHistoryMarkers(
    [
      ...orders,
      order({ external_order_id: "f-3", updated_at: T0 + 3 * MINUTE }),
    ],
    SYMBOL,
    true
  );
  const next = orderHistoryZLevels(more, first, 20);
  assert.deepEqual(
    keysOf(markers).map((key) => next.get(key)),
    levels
  );
  const late = next.get("f-3") ?? Number.NaN;
  assert.ok(late > 19 && late < 20);

  // An order that is no longer listed has no z-level.
  assert.deepEqual(
    [...orderHistoryZLevels(more.slice(1), next, 21).keys()],
    ["f-1", "f-2", "f-3"]
  );
});

test("a fill that a scroll draws takes the z-level its order got, not the one of the scroll's time", () => {
  const { orders, bars } = minuteRun(100);
  const markers = orderHistoryMarkers(orders, SYMBOL, true);
  const zLevels = orderHistoryZLevels(markers, new Map(), 4);
  const { overlays, pool, draw } = renderer(zLevels);
  draw(viewOf(markers, bars, 10, 20).drawn);
  draw(viewOf(markers, bars, 60, 70).drawn);

  const id = pool.byKey.get("f-65")?.id;
  assert.ok(id !== undefined);
  assert.equal(overlays.get(id)?.zLevel, zLevels.get("f-65"));
  const level = overlays.get(id)?.zLevel ?? Number.NaN;
  assert.ok(level > 3 && level < 4);
});

test("two views of the same window draw the same; a moved view does not", () => {
  const { orders, bars } = minuteRun(100);
  const markers = orderHistoryMarkers(orders, SYMBOL, true);
  const view = viewOf(markers, bars, 10, 20);
  assert.equal(sameOrderHistoryView(view, viewOf(markers, bars, 10, 20)), true);
  assert.equal(
    sameOrderHistoryView(view, viewOf(markers, bars, 11, 21)),
    false
  );
  assert.equal(sameOrderHistoryView(null, view), false);
});

test("two views of the same window with a different count on their visible bars are not the same", () => {
  const { orders, bars } = minuteRun(3_000);
  const markers = orderHistoryMarkers(orders, SYMBOL, true);
  // At the first bars both windows take every earlier fill; the visible bars hold 1,001 and 1,000.
  const over = viewOf(markers, bars, 1, 1_001);
  const under = viewOf(markers, bars, 2, 1_001);
  assert.deepEqual(over.window, under.window);
  assert.equal(over.overLimit, true);
  assert.equal(under.overLimit, false);
  assert.equal(sameOrderHistoryView(over, under), false);
  assert.equal(sameOrderHistoryView(under, over), false);
});
