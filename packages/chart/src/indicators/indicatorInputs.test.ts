import assert from "node:assert/strict";
import { test } from "node:test";
import { PRICE_SOURCES, VWAP_ANCHORS } from "@ltx-lab/ta";

import {
  indicatorInputCalcParams,
  indicatorInputFields,
  indicatorInputs,
  indicatorInputsNamed,
  indicatorInputValues,
} from "./indicatorInputs";

const labels = (name: string, count: number) =>
  indicatorInputs(name, count).map(({ label }) => label);

test("a known template shows its named input labels", () => {
  assert.deepEqual(labels("BOLL", 2), ["Length", "StdDev"]);
  assert.deepEqual(labels("MACD", 3), [
    "Fast length",
    "Slow length",
    "Signal smoothing",
  ]);
  assert.deepEqual(labels("Stochastic", 3), [
    "%K length",
    "%K smoothing",
    "%D smoothing",
  ]);
  assert.deepEqual(labels("Keltner channels", 6), [
    "Length",
    "Multiplier",
    "Source",
    "Use exponential MA",
    "Bands style",
    "ATR length",
  ]);
  assert.equal(indicatorInputsNamed("BOLL", 2), true);
});

test("a template with one input per line numbers the lines", () => {
  assert.deepEqual(labels("MA", 4), [
    "Length #1",
    "Length #2",
    "Length #3",
    "Length #4",
  ]);
  assert.deepEqual(labels("MA", 1), ["Length"]);
  assert.deepEqual(labels("RSI", 2), ["RSI length #1", "RSI length #2"]);
});

test("an indicator the table does not name keeps Parameter n", () => {
  assert.deepEqual(labels("KDJ", 3), [
    "Parameter 1",
    "Parameter 2",
    "Parameter 3",
  ]);
  assert.equal(indicatorInputsNamed("KDJ", 3), false);
  // A calc param past the named ones.
  assert.deepEqual(labels("TRIX", 2), ["Length", "Parameter 2"]);
  assert.equal(indicatorInputsNamed("TRIX", 2), false);
  assert.equal(indicatorInputsNamed("Balance of power", 0), true);
});

test("choices and switches show their options and states and store indexes and 1 / 0", () => {
  const inputs = indicatorInputs("Volume-weighted average price", 11);
  const fields = indicatorInputFields(inputs);
  const anchor = fields[1];
  assert.equal(anchor?.kind, "choice");
  assert.deepEqual(
    anchor?.kind === "choice" ? anchor.options.map(({ label }) => label) : [],
    [...VWAP_ANCHORS]
  );
  assert.equal(fields[0]?.kind, "toggle");
  assert.equal(fields[4]?.section, "Bands");

  const stored = [0, 2, 3, 0, 1, 1, 1.5, 0, 2, 0, 3];
  const values = indicatorInputValues(inputs, stored);
  assert.equal(values["input0"], false);
  assert.equal(values["input1"], 2);
  assert.equal(values["input2"], 3);
  assert.equal(values["input5"], true);

  const edited = {
    ...values,
    input0: true,
    input2: PRICE_SOURCES.indexOf("hl2"),
    input6: 2.5,
  };
  assert.deepEqual(
    indicatorInputCalcParams(inputs, edited, stored),
    [1, 2, 4, 0, 1, 1, 2.5, 0, 2, 0, 3]
  );
});

test("a value of another type keeps the stored calc param", () => {
  const inputs = indicatorInputs("BOLL", 2);
  assert.deepEqual(
    indicatorInputCalcParams(inputs, { input0: "x", input1: 3 }, [20, 2]),
    [20, 3]
  );
  // A stored choice out of range shows the nearest option.
  const ribbon = indicatorInputs("Moving average ribbon", 12);
  assert.equal(indicatorInputValues(ribbon, [9])["input0"], 4);
});
