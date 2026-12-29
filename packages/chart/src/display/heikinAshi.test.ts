import assert from "node:assert/strict";
import { test } from "node:test";
import type { KLineData } from "klinecharts";

import { applyRealtimeTradeUpdate } from "../helpers/realtimeCandle";
import {
  heikinAshiChainEnd,
  heikinAshiPage,
  heikinAshiPrices,
  heikinAshiUpdate,
  rawBar,
  toHeikinAshi,
} from "./heikinAshi";

const SYMBOL_KEY = "EXCHANGE#BASE-QUOTE#SWAP";
const MINUTE = 60_000;

function bar(
  index: number,
  open: number,
  high: number,
  low: number,
  close: number
): KLineData {
  return {
    timestamp: index * MINUTE,
    open,
    high,
    low,
    close,
    volume: 5 + index,
    buy: 3,
    sell: 2 + index,
  };
}

const BARS = [
  bar(0, 10, 14, 8, 12),
  bar(1, 12, 16, 11, 15),
  bar(2, 15, 15, 9, 10),
  // A gap up: the Heikin Ashi open is below the real low.
  bar(3, 20, 21, 19.5, 20.5),
];

function heikinAshi(
  source: KLineData,
  open: number,
  high: number,
  low: number,
  close: number
): KLineData {
  return {
    ...source,
    open,
    high,
    low,
    close,
    rawOpen: source.open,
    rawHigh: source.high,
    rawLow: source.low,
    rawClose: source.close,
  };
}

function barAt(index: number): KLineData {
  const source = BARS[index];
  assert.ok(source);
  return source;
}

test("the first bar seeds the chain; later opens continue from the previous Heikin Ashi bar", () => {
  assert.deepEqual(toHeikinAshi(BARS), [
    // close = (10 + 14 + 8 + 12) / 4, open = (10 + 12) / 2
    heikinAshi(barAt(0), 11, 14, 8, 11),
    // close = 54 / 4, open = (11 + 11) / 2
    heikinAshi(barAt(1), 11, 16, 11, 13.5),
    // close = 49 / 4, open = (11 + 13.5) / 2
    heikinAshi(barAt(2), 12.25, 15, 9, 12.25),
    // close = 81 / 4, open = (12.25 + 12.25) / 2 is the low
    heikinAshi(barAt(3), 12.25, 21, 12.25, 20.25),
  ]);
});

test("Heikin Ashi bars convert again from their real prices", () => {
  const once = toHeikinAshi(BARS);

  assert.deepEqual(toHeikinAshi(once), once);
  assert.deepEqual(once.map(rawBar), BARS);
});

test("a newer page continues the chain from the last bar", () => {
  const full = toHeikinAshi(BARS);

  assert.deepEqual(
    heikinAshiPage("backward", BARS.slice(2), full.slice(0, 2)),
    full.slice(2)
  );
});

test("init and older pages start their own chain", () => {
  const full = toHeikinAshi(BARS);

  assert.deepEqual(
    heikinAshiPage("init", BARS.slice(0, 2), full.slice(2)),
    full.slice(0, 2)
  );
  assert.deepEqual(
    heikinAshiPage("forward", BARS.slice(0, 2), full.slice(2)),
    full.slice(0, 2)
  );
});

test("after a page start the open differs from the full chain by half as much each bar", () => {
  const full = toHeikinAshi(BARS);
  const page = toHeikinAshi(BARS.slice(1));

  const differences = page.map((item, index) => {
    const reference = full[index + 1];
    assert.ok(reference);
    assert.equal(item.close, reference.close);
    return item.open - reference.open;
  });

  // The page seed: (12 + 15) / 2 instead of 11.
  assert.deepEqual(differences, [2.5, 1.25, 0.625]);
});

test("a realtime bar replaces the last bar or continues after it", () => {
  const dataList = toHeikinAshi(BARS.slice(0, 3));
  const changed = bar(2, 15, 17, 9, 16);

  assert.deepEqual(
    heikinAshiUpdate(dataList, changed),
    toHeikinAshi([barAt(0), barAt(1), changed])[2]
  );
  assert.deepEqual(heikinAshiUpdate(dataList, barAt(3)), toHeikinAshi(BARS)[3]);
  assert.deepEqual(heikinAshiUpdate([], barAt(0)), toHeikinAshi([barAt(0)])[0]);
});

test("a realtime trade merges into the real prices of the last bar", () => {
  const dataList = toHeikinAshi(BARS.slice(0, 3));
  const last = dataList[dataList.length - 1];
  assert.ok(last);

  const { currentCandle, ignored } = applyRealtimeTradeUpdate({
    currentCandle: null,
    trade: {
      symbol: SYMBOL_KEY,
      price: 16,
      quantity: 1,
      was_buyer_maker: false,
      trade_time: 2 * MINUTE + 30_000,
    },
    timeframe: 60,
    symbolKey: SYMBOL_KEY,
    lastBar: rawBar(last),
  });

  assert.equal(ignored, false);
  assert.ok(currentCandle);
  assert.deepEqual(currentCandle, {
    timestamp: 2 * MINUTE,
    open: 15,
    high: 16,
    low: 9,
    close: 16,
    volume: 8,
    buy: 4,
    sell: 4,
  });
  // close = (15 + 16 + 9 + 16) / 4, open = (11 + 13.5) / 2
  assert.deepEqual(
    heikinAshiUpdate(dataList, currentCandle),
    heikinAshi(currentCandle, 12.25, 16, 9, 14)
  );
});

test("the real bar of a plain bar is the bar itself", () => {
  assert.deepEqual(rawBar(barAt(0)), barAt(0));
});

test("the chain's end and the price list match the Heikin Ashi bars, after a bar or as the seed", () => {
  const previous = { open: 9, close: 10.5 };
  for (const before of [undefined, previous]) {
    const bars = toHeikinAshi(BARS, before);
    const last = bars[bars.length - 1];
    assert.ok(last);
    assert.deepEqual(heikinAshiChainEnd(BARS, before), {
      open: last.open,
      close: last.close,
    });
    // Heikin Ashi input bars count by their real prices, as `toHeikinAshi` does.
    assert.deepEqual(heikinAshiChainEnd(toHeikinAshi(BARS), before), {
      open: last.open,
      close: last.close,
    });
    assert.deepEqual(
      heikinAshiPrices(BARS, before),
      bars.map(({ timestamp, open, high, low, close, volume }) => ({
        timestamp,
        open,
        high,
        low,
        close,
        volume,
      }))
    );
  }
  assert.equal(heikinAshiChainEnd([], previous), previous);
});
