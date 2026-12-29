import assert from "node:assert/strict";
import { test } from "node:test";

import type { Indicator } from "klinecharts";

import { indicatorTableColumns } from "./tableViewColumns";

type ColumnSource = Pick<Indicator, "id" | "name" | "shortName" | "figures">;

function labels(indicator: ColumnSource): string[] {
  return indicatorTableColumns(indicator).map(({ label }) => label);
}

/** The trade page's Volume overlay (`VOLUME_OVERLAY`, no MA lengths): only the volume bar. */
const VOLUME: ColumnSource = {
  id: "vol",
  name: "VOL",
  shortName: "VOL",
  figures: [{ key: "volume", title: "VOLUME: ", type: "bar" }],
};

/** The chart's RSI (`LTE_RSI`). */
const RSI: ColumnSource = {
  id: "rsi",
  name: "LTE_RSI",
  shortName: "RSI",
  figures: [{ key: "rsi", title: "RSI: ", type: "line" }],
};

test("an indicator with one titled figure is one column under its legend name", () => {
  assert.deepEqual(indicatorTableColumns(VOLUME), [
    { key: "vol:volume", label: "Vol" },
  ]);
  assert.deepEqual(indicatorTableColumns(RSI), [
    { key: "rsi:rsi", label: "RSI" },
  ]);
  assert.deepEqual(
    labels({
      id: "alma",
      name: "ALMA",
      shortName: "ALMA",
      figures: [{ key: "alma", title: "ALMA: ", type: "line" }],
    }),
    ["ALMA"]
  );
});

test("of several titled figures, one whose title starts with the indicator's name stands alone", () => {
  assert.deepEqual(
    labels({
      id: "macd",
      name: "MACD",
      shortName: "MACD",
      figures: [
        { key: "dif", title: "DIF: ", type: "line" },
        { key: "dea", title: "DEA: ", type: "line" },
        { key: "macd", title: "MACD: ", type: "bar" },
      ],
    }),
    ["MACD DIF", "MACD DEA", "MACD"]
  );
  assert.deepEqual(
    labels({
      id: "ma",
      name: "MA",
      shortName: "MA",
      figures: [
        { key: "ma1", title: "MA5: ", type: "line" },
        { key: "ma2", title: "MA10: ", type: "line" },
      ],
    }),
    ["MA5", "MA10"]
  );
  assert.deepEqual(
    labels({
      ...VOLUME,
      figures: [
        { key: "ma1", title: "MA5: ", type: "line" },
        { key: "ma2", title: "MA10: ", type: "line" },
        { key: "volume", title: "VOLUME: ", type: "bar" },
      ],
    }),
    ["Vol MA5", "Vol MA10", "VOLUME"],
    "the Volume bar of a VOL with MA lengths: its title starts with the template's short name"
  );
});

test("an untitled figure has no column, and the others keep their keys", () => {
  assert.deepEqual(
    indicatorTableColumns({
      id: "boll",
      name: "BOLL",
      shortName: "BOLL",
      figures: [
        { key: "up", title: "UP: ", type: "line" },
        { key: "mid", title: "MID: ", type: "line" },
        { key: "dn", title: "DN: ", type: "line" },
        { key: "fill", type: "line" },
      ],
    }),
    [
      { key: "boll:up", label: "BOLL UP" },
      { key: "boll:mid", label: "BOLL MID" },
      { key: "boll:dn", label: "BOLL DN" },
    ]
  );
  assert.deepEqual(
    indicatorTableColumns({
      ...RSI,
      figures: [...RSI.figures, { key: "band", type: "line" }],
    }),
    [{ key: "rsi:rsi", label: "RSI" }],
    "one titled figure among untitled ones is still the indicator's only column"
  );
});
