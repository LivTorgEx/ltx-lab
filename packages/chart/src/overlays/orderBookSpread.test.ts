import assert from "node:assert/strict";
import { test } from "node:test";

import {
  orderBookSpread,
  orderBookSpreadLines,
  orderBookSpreadParts,
  spreadBlockLayout,
  spreadPercentText,
} from "./orderBookSpread";

/** A chart whose symbol has `pricePrecision` decimals, with no thousands separator or decimal fold. */
function chartOf(pricePrecision: number) {
  return {
    getSymbol: () => ({ ticker: "TEST", pricePrecision, volumePrecision: 0 }),
    getThousandsSeparator: () => ({
      sign: "",
      format: (value: string | number) => String(value),
    }),
    getDecimalFold: () => ({
      threshold: 3,
      format: (value: string | number) => String(value),
    }),
  };
}

/** A book with its best prices and its summed amounts. */
function book(
  ask: number | null,
  bid: number | null,
  bidAmount = 1_200_000,
  askAmount = 900_000
) {
  return {
    ask_price: ask,
    bid_price: bid,
    bid_amount: bidAmount,
    ask_amount: askAmount,
  };
}

test("bug 00247: the spread block reads the spread at the price precision, its percent of the mid price and the summed bid and ask amounts", () => {
  const spread = orderBookSpread(book(10.001, 10));
  assert.ok(spread !== null);
  assert.ok(Math.abs(spread.spread - 0.001) < 1e-12);
  // 0.001 over the mid price 10.0005.
  assert.ok(Math.abs(spread.percent - 0.001 / 0.100005) < 1e-12);
  assert.equal(spread.bidAmount, 1_200_000);
  assert.equal(spread.askAmount, 900_000);
  assert.deepEqual(orderBookSpreadParts(chartOf(3), spread), [
    "Spread 0.001 (0.010%)",
    "Bids 1.20m₮",
    "Asks 900.00k₮",
  ]);
  // A spread finer than the price precision is rounded to it, as the price axis writes it.
  const wide = orderBookSpread(book(0.007262, 0.007261, 48_000, 52_500));
  assert.ok(wide !== null);
  assert.deepEqual(orderBookSpreadParts(chartOf(6), wide), [
    "Spread 0.000001 (0.014%)",
    "Bids 48.00k₮",
    "Asks 52.50k₮",
  ]);
});

test("bug 00247: no spread block while a best price is unknown", () => {
  assert.equal(orderBookSpread(book(null, 10)), null);
  assert.equal(orderBookSpread(book(10, null)), null);
  assert.equal(orderBookSpread(book(null, null)), null);
});

test("a spread percent keeps two decimals and at least two significant digits", () => {
  assert.equal(spreadPercentText(12.345), "12.35%");
  assert.equal(spreadPercentText(1.5), "1.50%");
  assert.equal(spreadPercentText(0.25), "0.25%");
  assert.equal(spreadPercentText(0.0139), "0.014%");
  assert.equal(spreadPercentText(0.0033), "0.0033%");
  // Just under a power of ten: two significant digits once rounded.
  assert.equal(spreadPercentText(0.0099995), "0.010%");
  // A crossed or locked book (best ask at or under the best bid).
  assert.equal(spreadPercentText(0), "0.00%");
  assert.equal(spreadPercentText(-0.01), "-0.01%");
});

/** The text width of the tests: 6 px a character. */
const measure = (line: string) => line.length * 6;

/** klinecharts' default overlay text: 12 px, 4 px padding on every side. */
const TEXT = {
  size: 12,
  paddingLeft: 4,
  paddingRight: 4,
  paddingTop: 4,
  paddingBottom: 4,
};

const PARTS = [
  "Spread 0.001 (0.010%)",
  "Bids 1.20m₮",
  "Asks 900.00k₮",
] as const;

test("bug 00247: the spread block is one line when it fits, else it wraps so it reads in full", () => {
  // "Spread 0.001 (0.010%) · Bids 1.20m₮ · Asks 900.00k₮" is 51 characters, 306 px.
  assert.deepEqual(orderBookSpreadLines(PARTS, measure, 306), [
    "Spread 0.001 (0.010%) · Bids 1.20m₮ · Asks 900.00k₮",
  ]);
  // Narrower: the spread above the amounts ("Bids 1.20m₮ · Asks 900.00k₮", 27 characters).
  assert.deepEqual(orderBookSpreadLines(PARTS, measure, 305), [
    "Spread 0.001 (0.010%)",
    "Bids 1.20m₮ · Asks 900.00k₮",
  ]);
  // Narrower than the amounts' line: one part a line.
  assert.deepEqual(orderBookSpreadLines(PARTS, measure, 140), PARTS);
});

test("bug 00247: the spread block sits at the pane's right edge with its middle on the current price row", () => {
  // A wide pane: one line, 306 px of text, 4 px padding and a 1 px border on each side.
  const wide = spreadBlockLayout(PARTS, measure, TEXT, 800, 200);
  assert.deepEqual(wide.box, {
    x: 800 - 316,
    y: 200 - 11,
    width: 316,
    height: 22,
  });
  assert.deepEqual(wide.lines, [
    {
      text: "Spread 0.001 (0.010%) · Bids 1.20m₮ · Asks 900.00k₮",
      x: 800 - 316 + 5,
      y: 200 - 11 + 5,
    },
  ]);
  // A phone-wide pane (280 px): two lines, as wide as the longer one (27 characters, 162 px).
  const phone = spreadBlockLayout(PARTS, measure, TEXT, 280, 100);
  assert.deepEqual(phone.box, {
    x: 280 - 172,
    y: 100 - 18,
    width: 172,
    height: 36,
  });
  assert.deepEqual(
    phone.lines.map(({ text, x, y }) => [text, x, y]),
    [
      ["Spread 0.001 (0.010%)", 113, 87],
      ["Bids 1.20m₮ · Asks 900.00k₮", 113, 101],
    ]
  );
  assert.ok(phone.box.x >= 0);
});
