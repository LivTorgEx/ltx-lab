import assert from "node:assert/strict";
import { test } from "node:test";

import { compileBotProgram, formatEngineError } from "@ltx-lab/engine";
import { resultIndicators, timeframeLabel } from "./indicatorsOut";
import type { BotProgram } from "@ltx-lab/engine";

function compile(...body: string[]): BotProgram {
  const compiled = compileBotProgram(
    [
      "// @program(timeframe=60)",
      "fn main():",
      "    return None",
      "",
      "@on_indicator(60)",
      "fn on_bar():",
      ...body.map((line) => `    ${line}`),
    ].join("\n")
  );
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  return compiled.program;
}

test("timeframes get short labels", () => {
  assert.equal(timeframeLabel(45), "45s");
  assert.equal(timeframeLabel(90), "90s");
  assert.equal(timeframeLabel(300), "5m");
  assert.equal(timeframeLabel(14_400), "4h");
  assert.equal(timeframeLabel(86_400), "1d");
});

test("each configuration and timeframe the program reads is one indicator", () => {
  const program = compile(
    "let lower = ta.bollingerbands(3).lower",
    "let upper = ta.bollingerbands(3).upper",
    "let before = ta.bollingerbands(3)[1].upper",
    "let fast = ta.ema(2).value",
    "let slow = ta.secure(300, ta.ema(2)).value",
    "let close = ta.candle().close",
    "return None"
  );

  assert.deepEqual(resultIndicators(program.dependencies), [
    {
      name: "bollingerbands",
      params: [3],
      timeframe: 60,
      pane: "main",
      title: "bollingerbands(3) 1m",
    },
    {
      name: "ema",
      params: [2],
      timeframe: 60,
      pane: "main",
      title: "ema(2) 1m",
    },
    {
      name: "ema",
      params: [2],
      timeframe: 300,
      pane: "main",
      title: "ema(2) 5m",
    },
  ]);
});

test("omitted optional parameters get their catalog defaults", () => {
  const program = compile(
    "let sar = ta.sar(5).value",
    "let trend = ta.sar(5).uptrend",
    "let exit = ta.chandelierexit(22).long",
    "let tuned = ta.sar(5, 0.03, 0.3).value",
    "return None"
  );

  assert.deepEqual(
    resultIndicators(program.dependencies).map((indicator) => [
      indicator.name,
      indicator.params,
      indicator.pane,
    ]),
    [
      ["sar", [5, 0.02, 0.2], "main"],
      ["chandelierexit", [22, 3], "main"],
      ["sar", [5, 0.03, 0.3], "main"],
    ]
  );
});

test("sub-pane indicators keep their pane", () => {
  const program = compile(
    "let rsi = ta.rsi(14).value",
    "let k = ta.stoch(14, 1, 3).k",
    "return None"
  );

  assert.deepEqual(
    resultIndicators(program.dependencies).map((indicator) => [
      indicator.title,
      indicator.pane,
    ]),
    [
      ["rsi(14) 1m", "sub"],
      ["stoch(14,1,3) 1m", "sub"],
    ]
  );
});
