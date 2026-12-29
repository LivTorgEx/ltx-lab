import { test } from "node:test";
import assert from "node:assert/strict";

import { CHART_TYPES, type ChartType } from "../types/client/chart";
import type { SymbolFacet, SymbolType } from "../types/client/symbol";
import {
  compareActive,
  compareDataKey,
  compareDialogOptions,
  compareFromValues,
  compareNoteText,
  comparePickerLabel,
  comparePickerLabeler,
  compareSymbolLabel,
  compareSymbolOptions,
  compareTarget,
  compareTimeframeSupported,
  newCompare,
  removeCompare,
  type CompareChartContext,
} from "./compareSymbols";

const MAIN = "EXCHANGE#BASE-QUOTE#SWAP";
const OTHER = "EXCHANGE#OTHER-QUOTE#SWAP";
const OTHER_LOWER = "exchange#other-quote#swap";
const SPOT = "EXCHANGE#BASE-QUOTE#SPOT";
const MAX = 5;

const symbols: SymbolType[] = [
  {
    id: 1,
    symbol: "BASE-QUOTE",
    symbol_key: MAIN,
    provider: { value: "1", label: "Provider A" },
    inst_type: { value: "SWAP", label: "Perpetual" },
  },
  {
    id: 2,
    symbol: "OTHER-QUOTE",
    name: "OTHER/QUOTE",
    symbol_key: OTHER,
    market_data_symbol_key: "LINKED#OTHER-QUOTE#SWAP",
    provider: { value: "1", label: "Provider A" },
    inst_type: { value: "SWAP", label: "Perpetual" },
    supported_timeframes: [60, 3600],
  },
  { id: 3, symbol: "other-quote", symbol_key: OTHER_LOWER },
  {
    id: 4,
    symbol: "BASE-QUOTE",
    symbol_key: SPOT,
    provider: { value: "2", label: "Provider B" },
    inst_type: { value: "SPOT", label: "Spot" },
  },
];

function symbolAt(index: number): SymbolType {
  const symbol = symbols[index];
  assert.ok(symbol);
  return symbol;
}

test("picker options leave out the chart symbol and keep exact keys and facets", () => {
  const options = compareSymbolOptions(symbols, MAIN, [], MAX);

  assert.deepEqual(options, [
    {
      value: OTHER,
      label: "OTHER/QUOTE",
      provider: { value: "1", label: "Provider A" },
      instType: { value: "SWAP", label: "Perpetual" },
    },
    {
      value: OTHER_LOWER,
      label: "other-quote",
      provider: { value: "", label: "Other" },
      instType: { value: "", label: "Other" },
    },
    {
      value: SPOT,
      label: "BASE-QUOTE",
      provider: { value: "2", label: "Provider B" },
      instType: { value: "SPOT", label: "Spot" },
    },
  ]);
});

test("the picker lists a symbol under the app's market label, else its name, then its ticker", () => {
  const key = "EXCHANGE#LABEL-QUOTE#SWAP";
  const labelled: SymbolType = {
    id: 5,
    symbol: "LABEL-QUOTE-SWAP",
    name: "LABEL-QUOTE-SWAP",
    market_label: "LABEL/QUOTE",
    symbol_key: key,
  };

  assert.deepEqual(
    compareSymbolOptions([...symbols, labelled], MAIN, [], MAX).map(
      (option) => option.label
    ),
    ["OTHER/QUOTE", "other-quote", "BASE-QUOTE", "LABEL/QUOTE"]
  );
  assert.equal(comparePickerLabel(labelled, key), "LABEL/QUOTE");
  assert.equal(comparePickerLabel(undefined, key), key);
  // The symbol's own name, for list rows that would read the same.
  assert.equal(compareSymbolLabel(labelled, key), "LABEL-QUOTE-SWAP");
});

test("symbols whose picker rows would read the same are listed under their own names", () => {
  const providerA = { value: "1", label: "Provider A" };
  const providerB = { value: "2", label: "Provider B" };
  const swap = { value: "SWAP", label: "Perpetual" };
  const spot = { value: "SPOT", label: "Spot" };
  const market = (
    id: number,
    name: string,
    provider: SymbolFacet,
    instType: SymbolFacet
  ): SymbolType => ({
    id,
    symbol: name,
    name,
    market_label: "PAIR/QUOTE",
    symbol_key: `${provider.value}#${name}#${instType.value}`,
    provider,
    inst_type: instType,
  });
  const perpetual = market(1, "PAIRQUOTE", providerA, swap);
  const dated = market(2, "PAIRQUOTE-D1", providerA, swap);
  const datedLater = market(3, "PAIRQUOTE-D2", providerA, swap);
  const otherProvider = market(4, "PAIR-QUOTE", providerB, swap);
  const otherType = market(5, "PAIRQUOTE", providerA, spot);
  const list = [perpetual, dated, datedLater, otherProvider, otherType];

  // The chart's own symbol is not a row, but it still shares the label with the dated ones.
  assert.deepEqual(
    compareSymbolOptions(list, perpetual.symbol_key, [], MAX).map((option) => [
      option.value,
      option.label,
    ]),
    [
      [dated.symbol_key, "PAIRQUOTE-D1"],
      [datedLater.symbol_key, "PAIRQUOTE-D2"],
      [otherProvider.symbol_key, "PAIR/QUOTE"],
      [otherType.symbol_key, "PAIR/QUOTE"],
    ]
  );

  // "Added symbols" uses the same names; a key the list does not have shows as is.
  const label = comparePickerLabeler(list);
  assert.equal(label(perpetual, perpetual.symbol_key), "PAIRQUOTE");
  assert.equal(label(otherType, otherType.symbol_key), "PAIR/QUOTE");
  assert.equal(label(undefined, "1#GONE#SWAP"), "1#GONE#SWAP");
});

test("with the maximum selected only the selected symbols stay pickable", () => {
  const options = compareSymbolOptions(symbols, MAIN, [OTHER, SPOT], 2);

  assert.deepEqual(
    options.map((option) => [option.value, option.disabled === true]),
    [
      [OTHER, false],
      [OTHER_LOWER, true],
      [SPOT, false],
    ]
  );
  assert.ok(
    compareSymbolOptions(symbols, MAIN, [OTHER], 2).every(
      (option) => option.disabled !== true
    )
  );
});

const PRICE_BASED: readonly ChartType[] = [
  "renko",
  "line_break",
  "kagi",
  "point_and_figure",
];

function context(
  update: Partial<CompareChartContext> = {}
): CompareChartContext {
  return {
    chartSymbolKey: MAIN,
    timeframe: 60,
    chartType: "candles",
    ...update,
  };
}

test("the dialog rows: compared symbols cannot be added again, and none at the limit", () => {
  assert.deepEqual(
    compareDialogOptions(symbols, MAIN, [OTHER], MAX).map((option) => [
      option.value,
      option.disabled === true,
    ]),
    [
      [OTHER, true],
      [OTHER_LOWER, false],
      [SPOT, false],
    ]
  );
  assert.ok(
    compareDialogOptions(symbols, MAIN, [OTHER, SPOT], 2).every(
      (option) => option.disabled === true
    )
  );
});

test("a picker change keeps stored items with their mode, appends new ones and drops removed ones", () => {
  const spot = {
    ...newCompare(SPOT, "new_pane"),
    priceSource: "high" as const,
  };
  const other = { ...newCompare(OTHER, "same_percent"), visible: false };
  const current = [spot, other];

  assert.deepEqual(
    compareFromValues(current, [OTHER, SPOT, OTHER_LOWER], MAX),
    [spot, other, newCompare(OTHER_LOWER, "same_percent")]
  );
  assert.deepEqual(compareFromValues(current, [OTHER], MAX), [other]);
  assert.deepEqual(compareFromValues(current, [], MAX), []);
  assert.deepEqual(compareFromValues([], [SPOT], MAX, "new_scale"), [
    {
      symbolKey: SPOT,
      mode: "new_scale",
      visible: true,
      priceSource: "close",
    },
  ]);
});

test("a picker change drops empty and repeated keys and keeps at most the maximum", () => {
  assert.deepEqual(
    compareFromValues([], ["", OTHER, OTHER, OTHER_LOWER, SPOT], 2),
    [newCompare(OTHER, "same_percent"), newCompare(OTHER_LOWER, "same_percent")]
  );
});

test("removing a compare matches the exact key", () => {
  const current = [
    newCompare(OTHER, "same_percent"),
    newCompare(OTHER_LOWER, "new_pane"),
  ];

  assert.deepEqual(removeCompare(current, OTHER), [
    newCompare(OTHER_LOWER, "new_pane"),
  ]);
  assert.deepEqual(removeCompare(current, SPOT), current);
});

test("only a shown same % compare of another symbol forces the percent scale", () => {
  const same = newCompare(OTHER, "same_percent");

  assert.equal(compareActive([], MAIN), false);
  assert.equal(compareActive([newCompare(MAIN, "same_percent")], MAIN), false);
  assert.equal(
    compareActive([newCompare(MAIN, "same_percent"), same], MAIN),
    true
  );
  assert.equal(compareActive([newCompare(OTHER, "new_scale")], MAIN), false);
  assert.equal(compareActive([newCompare(OTHER, "new_pane")], MAIN), false);
  assert.equal(compareActive([{ ...same, visible: false }], MAIN), false);
  assert.equal(compareActive([same], MAIN, "candles"), true);
  for (const chartType of PRICE_BASED) {
    assert.equal(compareActive([same], MAIN, chartType), false, chartType);
  }
});

test("labels and bars keys come from the symbol list", () => {
  assert.equal(compareSymbolLabel(symbolAt(1), OTHER), "OTHER/QUOTE");
  assert.equal(compareSymbolLabel(symbolAt(0), MAIN), "BASE-QUOTE");
  assert.equal(compareSymbolLabel(undefined, OTHER), OTHER);
  assert.equal(compareDataKey(symbolAt(1)), "LINKED#OTHER-QUOTE#SWAP");
  assert.equal(compareDataKey(symbolAt(3)), SPOT);
});

test("a timeframe is supported when the provider has it or a lower timeframe builds it", () => {
  // The provider has 1m and 1h bars: 1h as is, 5m and 2h built, 90s from nothing.
  assert.equal(compareTimeframeSupported(symbolAt(1), 3600), true);
  assert.equal(compareTimeframeSupported(symbolAt(1), 300), true);
  assert.equal(compareTimeframeSupported(symbolAt(1), 7200), true);
  assert.equal(compareTimeframeSupported(symbolAt(1), 90), false);
  assert.equal(compareTimeframeSupported(symbolAt(3), 90), true);
});

test("a stored compare gets a line only when it can be drawn on this chart", () => {
  assert.deepEqual(compareTarget(MAIN, symbolAt(0), true, context()), {
    kind: "skipped",
    reason: "chart_symbol",
  });
  assert.deepEqual(compareTarget(OTHER, undefined, false, context()), {
    kind: "pending",
  });
  assert.deepEqual(compareTarget(OTHER, undefined, true, context()), {
    kind: "skipped",
    reason: "unavailable",
  });
  assert.deepEqual(
    compareTarget(OTHER, symbolAt(1), true, context({ timeframe: 90 })),
    { kind: "skipped", reason: "unsupported_timeframe" }
  );
  assert.deepEqual(
    compareTarget(OTHER, symbolAt(1), true, context({ timeframe: 3600 })),
    { kind: "line", symbol: symbolAt(1) }
  );
});

test("the five price-based chart types draw no compare and the row names the type", () => {
  for (const chartType of CHART_TYPES) {
    const target = compareTarget(
      OTHER,
      symbolAt(1),
      true,
      context({ chartType })
    );
    if (PRICE_BASED.includes(chartType)) {
      assert.deepEqual(
        target,
        { kind: "skipped", reason: "chart_type" },
        chartType
      );
    } else {
      assert.equal(target.kind, "line", chartType);
    }
  }
  assert.equal(compareNoteText("chart_type", "renko"), "Not shown on Renko");
  assert.equal(
    compareNoteText("chart_type", "point_and_figure"),
    "Not shown on Point & figure"
  );
});
