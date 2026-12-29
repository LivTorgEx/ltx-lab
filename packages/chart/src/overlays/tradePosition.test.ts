import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData, OverlayCreate, OverlayFilter } from "klinecharts";

import { registerForecastAhead } from "../forecast/forecastAhead";
import { PositionDirection } from "../types/client/direction";
import {
  discardProtectionDrag,
  getProtectionPreviewOverlayId,
  positionPnlPrice,
  type TradePositionOverlayData,
} from "./tradePosition";

/** A long position of 3 ACT entered at 0.006029, which can get a TP and an SL. */
const LONG: TradePositionOverlayData = {
  position_side: PositionDirection.LONG,
  quantity: 3,
  entry_price: 0.006029,
  reference_price: 0.006029,
  entry_timestamp: 7,
  position_id: "position-1",
  symbol_key: "act-usdt",
  can_set_stop_loss: true,
  can_set_take_profit: true,
};

/** A chart holding the `tradePosition` lines `lines`; it records every update and removal. */
function dragChart(
  lines: readonly { id: string; extendData: TradePositionOverlayData }[]
) {
  const sent: Partial<OverlayCreate>[] = [];
  const removed: (OverlayFilter | undefined)[] = [];
  const chart = {
    getOverlays: (filter: OverlayFilter) =>
      filter.name === "tradePosition" ? lines : [],
    overrideOverlay: (override: Partial<OverlayCreate>) => {
      sent.push(override);
      return true;
    },
    removeOverlay: (filter?: OverlayFilter) => {
      removed.push(filter);
      return true;
    },
  };
  return { chart, sent, removed };
}

test("Esc during a TP/SL drag from a position line removes its preview and puts the line back at its entry", () => {
  const { chart, sent, removed } = dragChart([
    { id: "trade_position_position-2", extendData: LONG },
    {
      id: "trade_position_position-1",
      extendData: {
        ...LONG,
        show_protection_actions: true,
        dragging_protection: true,
        has_dragged_protection: true,
      },
    },
  ]);
  assert.equal(discardProtectionDrag(chart), true);
  assert.deepEqual(removed, [
    { id: getProtectionPreviewOverlayId("position-1") },
  ]);
  // Locked until the release, which then places no TP/SL.
  assert.deepEqual(sent, [
    {
      id: "trade_position_position-1",
      lock: true,
      points: [{ timestamp: 7, value: 0.006029 }],
      extendData: {
        dragging_protection: false,
        has_dragged_protection: false,
        move_discarded: true,
      },
    },
  ]);
});

test("Esc while a position line is only hovered, or after the TP/SL release, changes nothing", () => {
  const { chart, sent, removed } = dragChart([
    {
      id: "trade_position_position-1",
      extendData: {
        ...LONG,
        show_protection_actions: true,
        dragging_protection: false,
      },
    },
  ]);
  assert.equal(discardProtectionDrag(chart), false);
  assert.deepEqual(sent, []);
  assert.deepEqual(removed, []);
});

test("a run's open position takes its P&L at the forecast end while the data does not hold it; a live one at the last bar", () => {
  // The data ends with a loaded Heikin Ashi forecast candle; the forecast ends at 66.8.
  const data: KLineData[] = [
    { timestamp: 1, open: 60, high: 62, low: 59, close: 61 },
    {
      timestamp: 2,
      open: 61,
      high: 64,
      low: 60,
      close: 62.5,
      rawClose: 63,
      forecast: true,
    },
  ];
  const chart = { getDataList: () => data };
  const unregister = registerForecastAhead(chart, () => ({
    start: 3,
    endClose: 66.8,
    candles: () => [],
  }));

  assert.equal(positionPnlPrice(chart, true), 66.8, "the run's end");
  assert.equal(positionPnlPrice(chart, false), 63, "the last bar's real close");

  unregister();
  assert.equal(
    positionPnlPrice(chart, true),
    63,
    "with every candle in the data, the last bar is the run's end"
  );
});
