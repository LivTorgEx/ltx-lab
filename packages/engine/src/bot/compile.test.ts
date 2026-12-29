import test from "node:test";
import assert from "node:assert/strict";

import { formatEngineError } from "../runtime/errors";
import { Decimal } from "../value/decimal";
import { compileBotProgram } from "./compile";
import type { BotCompileFailure, BotProgram } from "./compile";

function lines(...source: string[]): string {
  return source.join("\n");
}

function compiled(source: string): BotProgram {
  const result = compileBotProgram(source);
  if (!result.ok) {
    throw new Error(formatEngineError(result.error));
  }
  return result.program;
}

function rejected(source: string): BotCompileFailure {
  const result = compileBotProgram(source);
  if (result.ok) {
    throw new Error("expected the program to be rejected");
  }
  return result;
}

test("a parse error keeps its byte offset and gets a line and column", () => {
  const failure = rejected(lines("fn main():", "    let x = (1 +"));
  assert.deepEqual(failure.error, {
    kind: "parse",
    message: "expected expression",
    offset: 27,
  });
  assert.equal(failure.offset, 27);
  assert.deepEqual(failure.location, { line: 2, column: 17, index: 27 });
});

test("QuantFlow compile checks run before the bot rules", () => {
  const missingMain = rejected(
    lines("@on_position_update()", "fn update():", "    return None")
  );
  assert.deepEqual(missingMain.error, {
    kind: "compile",
    message: "function-form programs must define an fn main() entry point",
  });
  assert.equal(missingMain.offset, null);

  const arity = rejected(
    lines("fn helper(a):", "    return a", "", "fn main(a, b):", "    helper()")
  );
  assert.equal(arity.error.kind, "compile");
  assert.equal(
    arity.error.message,
    "function `helper` expects 1 arguments, received 0"
  );
});

test("a static check error points at its source line", () => {
  const failure = rejected(lines("fn main():", "    let a = 1", "    b = 2"));
  assert.deepEqual(failure.error, {
    kind: "compile",
    message: "assignment target `b` is not a declared `let` variable",
  });
  assert.equal(failure.offset, 29);
  assert.deepEqual(failure.location, { line: 3, column: 5, index: 29 });
});

test("compilation produces the TA requirements and indicator handlers", () => {
  const program = compiled(
    lines(
      "// @program(timeframe=60)",
      "let warm = ta.ema(20)[1].value",
      "",
      "fn main():",
      "    return None",
      "",
      "@on_indicator(60)",
      "fn on_minute():",
      "    let fast = ta.ema(9).value",
      "    let strength = ta.secure(300, ta.rsi(14)[2]).value",
      "    return None",
      "",
      "@on_indicator(900)",
      "fn on_quarter():",
      "    return None"
    )
  );
  assert.equal(program.timeframe, 60);
  assert.deepEqual(program.requirements, [
    { timeframe: 60, bars: 21 },
    { timeframe: 300, bars: 16 },
    { timeframe: 900, bars: 1 },
  ]);
  const [minute, quarter] = program.handlers.indicators;
  assert.equal(minute?.functionName, "on_minute");
  assert.deepEqual(
    minute?.dependencies.map((dependency) => [
      dependency.indicator,
      dependency.timeframe,
      dependency.offset,
    ]),
    [
      ["ema", 60, 0],
      ["rsi", 300, 2],
    ]
  );
  assert.equal(quarter?.functionName, "on_quarter");
  assert.deepEqual(quarter?.dependencies, []);
  assert.equal(program.dependencies.length, 3);
});

test("TA directives are validated before inputs and TA reads", () => {
  const failure = rejected(
    lines(
      "// @program(timeframe=0)",
      'let size = input("size", 1)',
      "fn main():",
      "    return ta.ema(9).value"
    )
  );
  assert.deepEqual(failure.error, {
    kind: "compile",
    message: "program timeframe must be a positive integer literal",
  });
});

test("a direct ta call needs @program(timeframe)", () => {
  const failure = rejected(
    lines("fn main():", "    let fast = ta.ema(9).value", "    return None")
  );
  assert.deepEqual(failure.error, {
    kind: "compile",
    message: "direct TA calls require // @program(timeframe=<seconds>)",
  });
});

test("plain and typed inputs become input declarations", () => {
  const program = compiled(
    lines(
      'let tp_pct = input("tp_pct", 0.17)',
      'let direction = input("direction", "both")',
      'let cycles = input.number("max_cycles", 3, min=1, max=10, step=1)',
      'let amount = input.decimal("amount", "1.2", description="Order amount")',
      "fn main():",
      '    alert.info("tick")'
    )
  );
  assert.deepEqual(
    program.metadata.inputs.map((input) => [
      input.name,
      input.variableName,
      input.defaultValue.type,
    ]),
    [
      ["tp_pct", "tp_pct", "number"],
      ["direction", "direction", "string"],
      ["max_cycles", "cycles", "number"],
      ["amount", "amount", "decimal"],
    ]
  );
  const amount = program.metadata.inputs[3]?.defaultValue;
  assert.ok(
    amount?.type === "decimal" &&
      amount.value.equals(new Decimal(BigInt(12), 1))
  );
});

test("inputs inside functions are rejected", () => {
  const failure = rejected(
    lines(
      "fn main():",
      '    let tp_pct = input("tp_pct", 0.17)',
      '    alert.info("tick")'
    )
  );
  assert.deepEqual(failure.error, {
    kind: "compile",
    message: "input(...) may only initialize a module-level let or const",
  });
});

test("browser runs refuse programs that start WASM modules", () => {
  const topLevel = rejected(
    lines('module.start("alpha")', "fn main():", "    return None")
  );
  assert.deepEqual(topLevel.error, {
    kind: "unsupported",
    feature: "modules",
    message:
      "module.start needs WASM modules, which browser runs do not support",
  });
  assert.equal(topLevel.location?.line, 1);

  const nested = rejected(
    lines(
      "fn main():",
      "    if true:",
      '        module.start("alpha")',
      "    return None"
    )
  );
  assert.equal(nested.error.kind, "unsupported");
  assert.equal(nested.location?.line, 3);
});

test("the main rules run after the annotation rules and the metadata", () => {
  // Live keeps a one-parameter `main` through the annotation rules (running
  // bots), so a later annotation or metadata error is reported first.
  const annotation = rejected(
    lines(
      "fn main(signal):",
      "    return None",
      "",
      "@on_action()",
      "fn act(values):",
      "    return None"
    )
  );
  assert.equal(
    annotation.error.message,
    '@on_action must use one code string argument, for example @on_action("start")'
  );
  const metadata = rejected(
    lines(
      "fn main(signal):",
      "    return None",
      "",
      "@on_indicator(1.5)",
      "fn bar():",
      "    return None"
    )
  );
  assert.equal(
    metadata.error.message,
    "@on_indicator timeframe must be a positive integer literal"
  );
  const main = rejected(
    lines('module.start("alpha")', "fn main(signal):", "    return None")
  );
  assert.equal(main.error.kind, "compile");
  assert.match(
    main.error.message,
    /^bot fn main must not declare parameters: /
  );
  assert.equal(main.location?.line, 2);
});

test("a compile error wins over the module refusal", () => {
  const failure = rejected(
    lines('module.start("alpha")', "fn main(a, b):", "    return None")
  );
  assert.equal(failure.error.kind, "compile");
});

test("an @on_market_decision handler compiles with a skip note", () => {
  const program = compiled(
    lines(
      "fn main():",
      "    return None",
      "",
      "@on_market_decision()",
      "fn on_decision():",
      "    return None"
    )
  );
  assert.deepEqual(program.notes, [
    {
      kind: "market_decision_skipped",
      functionName: "on_decision",
      message:
        "@on_market_decision handler `on_decision` does not run: candle runs have no market decisions",
    },
  ]);
  assert.deepEqual(compiled(lines("fn main():", "    return None")).notes, []);
});
