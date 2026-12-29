import assert from "node:assert/strict";
import { test } from "node:test";

import {
  compareMode,
  comparePriceSource,
  compareVisible,
  decodeCompare,
} from "./compareSettings";

const SYMBOL = "EXCHANGE#BASE-QUOTE#SWAP";

test("items stored with a symbol key only share the percent scale, shown, on close", () => {
  assert.deepEqual(decodeCompare([{ symbolKey: SYMBOL }]), [
    {
      symbolKey: SYMBOL,
      mode: "same_percent",
      visible: true,
      priceSource: "close",
    },
  ]);
});

test("stored modes, eyes and sources are kept; unknown ones default", () => {
  assert.deepEqual(
    decodeCompare([
      { symbolKey: "A", mode: "new_pane", visible: false, priceSource: "high" },
      { symbolKey: "B", mode: "overlay", visible: "no", priceSource: "hl2" },
    ]),
    [
      { symbolKey: "A", mode: "new_pane", visible: false, priceSource: "high" },
      {
        symbolKey: "B",
        mode: "same_percent",
        visible: true,
        priceSource: "close",
      },
    ]
  );
});

test("compare keeps the first five distinct symbol keys exactly as stored", () => {
  const keys = [
    "EXCHANGE#AAA-QUOTE#SWAP",
    "exchange#aaa-quote#swap",
    "EXCHANGE#BBB-QUOTE#SWAP",
    "EXCHANGE#CCC-QUOTE#SWAP",
    "EXCHANGE#DDD-QUOTE#SWAP",
    "EXCHANGE#EEE-QUOTE#SWAP",
  ];
  const compare = decodeCompare([
    { symbolKey: keys[0] ?? "" },
    { symbolKey: "" },
    { symbolKey: 7 },
    "EXCHANGE#ZZZ-QUOTE#SWAP",
    { symbolKey: keys[0] ?? "" },
    ...keys.slice(1).map((symbolKey) => ({ symbolKey })),
  ]);

  assert.deepEqual(
    compare.map((item) => item.symbolKey),
    keys.slice(0, 5)
  );
  assert.deepEqual(decodeCompare("EXCHANGE#AAA-QUOTE#SWAP"), []);
});

test("an item written from its symbol key alone reads the defaults", () => {
  const [item] = decodeCompare([{ symbolKey: SYMBOL }]);
  assert.ok(item);

  assert.equal(compareMode(item), "same_percent");
  assert.equal(compareVisible(item), true);
  assert.equal(comparePriceSource(item), "close");
  assert.equal(compareMode({ ...item, mode: "new_scale" }), "new_scale");
  assert.equal(compareVisible({ ...item, visible: false }), false);
});
