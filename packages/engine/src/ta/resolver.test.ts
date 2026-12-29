import test from "node:test";
import assert from "node:assert/strict";

import { ValueProgramContext } from "../runtime/context";
import { formatEngineError } from "../runtime/errors";
import { compileEffects } from "../runtime/execution";
import { FunctionRegistry } from "../runtime/registry";
import { parseEffectProgram } from "../syntax/programParser";
import { NULL_VALUE, TRUE_VALUE, emptyObject } from "../value/value";
import { TaContext, TaState } from "./context";
import {
  compileTaMetadata,
  registerTaNamespace,
  taDirectives,
} from "./resolver";
import type { Candle } from "@ltx-lab/ta";
import type { EngineError, EngineResult } from "../runtime/errors";
import type { Program } from "../syntax/ast";
import type { Value } from "../value/value";
import type { TaDependency } from "./context";
import type { TaContextLookup, TaMetadata } from "./resolver";

const MINUTE = 60;
const FIVE_MINUTES = 300;

function lines(...source: string[]): string {
  return source.join("\n");
}

function bars(closes: readonly number[], timeframe = MINUTE): Candle[] {
  return closes.map((close, index) => ({
    timestamp: index * timeframe * 1000,
    open: close,
    high: close + 1,
    low: close - 1,
    close,
    volume: 5,
  }));
}

/** A minute context over closes 1..5 and a five-minute one over 100..300. */
function contexts(): ReadonlyMap<number, TaContext> {
  return new Map([
    [MINUTE, new TaContext(MINUTE, bars([1, 2, 3, 4, 5]))],
    [FIVE_MINUTES, new TaContext(FIVE_MINUTES, bars([100, 200, 300], 300))],
  ]);
}

function execute(
  source: string,
  lookup: TaContextLookup,
  timeframe: number | null,
  functionName = "main"
): EngineResult<Value> {
  const compiled = compileEffects(source);
  if (!compiled.ok) {
    throw new Error(formatEngineError(compiled.error));
  }
  const registry = new FunctionRegistry();
  registerTaNamespace(registry, lookup, timeframe);
  return compiled.value.executeFunctionWithState(
    functionName,
    [],
    new ValueProgramContext(emptyObject()),
    registry,
    new Map()
  );
}

/** Runs `return <expression>` in `fn main` over `contexts()`. */
function evaluate(
  expression: string,
  timeframe: number | null = MINUTE,
  ...body: string[]
): EngineResult<Value> {
  return execute(
    lines(
      "fn main():",
      ...body.map((line) => `    ${line}`),
      `    return ${expression}`
    ),
    contexts(),
    timeframe
  );
}

function number(value: number): EngineResult<Value> {
  return { ok: true, value: { type: "number", value } };
}

function runtimeMessage(result: EngineResult<Value>): string {
  if (result.ok) {
    throw new Error("expected an error");
  }
  assert.equal(result.error.kind, "runtime");
  return result.error.message;
}

function program(source: string): Program {
  const parsed = parseEffectProgram(source);
  if (!parsed.ok) {
    throw new Error(parsed.error.message);
  }
  return parsed.value;
}

function metadata(...source: string[]): TaMetadata {
  const result = compileTaMetadata(program(lines(...source)));
  if (!result.ok) {
    throw new Error(formatEngineError(result.error));
  }
  return result.value;
}

function compileMessage(...source: string[]): string {
  const result = compileTaMetadata(program(lines(...source)));
  if (result.ok) {
    throw new Error("expected a compile error");
  }
  const error: EngineError = result.error;
  assert.equal(error.kind, "compile");
  return error.message;
}

/** Compile error of `fn main(): return <expression>` under `header` lines. */
function staticMessage(expression: string, ...header: string[]): string {
  return compileMessage(...header, "fn main():", `    return ${expression}`);
}

function dependency(
  indicator: string,
  parameters: number[],
  options: { offset?: number; timeframe?: number; output?: string } = {}
): TaDependency {
  return {
    indicator,
    output: options.output ?? "value",
    timeframe: options.timeframe ?? MINUTE,
    parameters,
    offset: options.offset ?? 0,
  };
}

const PROGRAM_MINUTE = "// @program(timeframe=60)";

// ---------------------------------------------------------------------------
// Runtime
// ---------------------------------------------------------------------------

test("a direct call reads the @program timeframe context", () => {
  assert.deepEqual(evaluate("ta.candle().close"), number(5));
  assert.deepEqual(evaluate("ta.ema(1).value"), number(5));
  assert.deepEqual(evaluate("ta.candle().close", FIVE_MINUTES), number(300));
  // TA values combine with the rest of the language.
  assert.deepEqual(evaluate("ta.candle().close - ta.candle()[1].close > 0"), {
    ok: true,
    value: TRUE_VALUE,
  });
});

test("direct calls read the program timeframe also inside @on_indicator for another timeframe", () => {
  const source = lines(
    PROGRAM_MINUTE,
    "fn main():",
    "    return None",
    "@on_indicator(300)",
    "fn on_slow():",
    "    return [ta.candle().close, ta.secure(300, ta.candle()).close]"
  );
  const result = execute(source, contexts(), MINUTE, "on_slow");
  assert.deepEqual(result, {
    ok: true,
    value: {
      type: "array",
      items: [
        { type: "number", value: 5 },
        { type: "number", value: 300 },
      ],
    },
  });
});

test("the offset is any expression that evaluates to a whole non-negative number", () => {
  assert.deepEqual(evaluate("ta.candle()[2].close"), number(3));
  assert.deepEqual(
    evaluate("ta.candle()[k].close", MINUTE, "let k = 4"),
    number(1)
  );
  assert.deepEqual(evaluate("ta.candle()[1 + 1].close"), number(3));
  for (const offset of ["-1", "1.5", '"1"', "None"]) {
    assert.equal(
      runtimeMessage(evaluate(`ta.candle()[${offset}].close`)),
      "TA candle offset must be a non-negative integer"
    );
  }
  assert.equal(
    runtimeMessage(evaluate("ta.candle()[5].close")),
    "TA candle offset is outside the available history"
  );
});

test("a TA call must select an output", () => {
  const selectOutput =
    "TA calls must select an output property, for example ta.sar(14).value";
  const historyOutput =
    "TA history indexing must select an output property, for example ta.sar(14)[1].value";
  assert.equal(runtimeMessage(evaluate("ta.ema(3)")), selectOutput);
  assert.equal(runtimeMessage(evaluate("ta.ema(3)[1]")), selectOutput);
  assert.equal(
    runtimeMessage(evaluate("ta.ema(3)[1][0].value")),
    historyOutput
  );
  assert.equal(
    runtimeMessage(evaluate("ta.ema(3).value[0].inner")),
    historyOutput
  );
});

test("direct calls need a program timeframe with a context", () => {
  assert.equal(
    runtimeMessage(evaluate("ta.ema(3).value", null)),
    "direct TA calls require // @program(timeframe=<seconds>)"
  );
  assert.equal(
    runtimeMessage(evaluate("ta.ema(3).value", 900)),
    "no worker TA state is available for timeframe 900"
  );
});

test("parameters are evaluated and must be numbers", () => {
  assert.deepEqual(
    evaluate("ta.ema(period).value", MINUTE, "let period = 3"),
    evaluate("ta.ema(3).value")
  );
  assert.equal(
    runtimeMessage(evaluate('ta.ema("3").value')),
    "indicator parameters must be finite numbers"
  );
  // Named arguments arrive as one struct value, which is not a number.
  assert.equal(
    runtimeMessage(evaluate("ta.sar(2, step=0.02).value")),
    "indicator parameters must be finite numbers"
  );
  assert.equal(
    runtimeMessage(evaluate("ta.macd(3).value")),
    "unsupported indicator macd"
  );
});

test("indicator and output names are normalized", () => {
  const upper = evaluate("ta.bollingerbands(2).upper");
  assert.ok(upper.ok);
  assert.deepEqual(evaluate("ta.Bollinger_Bands(2).Upper"), upper);
  assert.deepEqual(
    evaluate("ta.sar(2).next_sar"),
    evaluate("ta.SAR(2).nextSar")
  );
  assert.deepEqual(
    evaluate("ta.candle().qty_buy"),
    evaluate("ta.Candle().QtyBuy")
  );
});

test("a warm-up row fails the call with insufficient candle history", () => {
  assert.equal(
    runtimeMessage(evaluate("ta.ema(9).value")),
    "insufficient candle history for ema(9) at offset 0"
  );
  assert.equal(
    runtimeMessage(evaluate("ta.ema(3)[3].value")),
    "insufficient candle history for ema(3) at offset 3"
  );
});

test("null outputs inside a row are legal values", () => {
  // Over closes 1..5 the SAR is in an uptrend: its short side is null.
  assert.deepEqual(evaluate("ta.sar(2).short"), {
    ok: true,
    value: NULL_VALUE,
  });
  assert.deepEqual(evaluate("ta.sar(2).short == None"), {
    ok: true,
    value: TRUE_VALUE,
  });
  assert.deepEqual(evaluate("ta.sar(2).uptrend"), {
    ok: true,
    value: TRUE_VALUE,
  });
});

test("ta.secure reads another timeframe and the offset belongs to the inner call", () => {
  assert.deepEqual(evaluate("ta.secure(300, ta.candle()).close"), number(300));
  assert.deepEqual(
    evaluate("ta.secure(300, ta.candle()[2]).close"),
    number(100)
  );
  assert.deepEqual(
    evaluate("ta.secure(tf, ta.candle()[1]).close", MINUTE, "let tf = 300"),
    number(200)
  );
  assert.deepEqual(
    evaluate(
      "ta.secure(tf, ta.candle(), [60, 300]).close",
      MINUTE,
      "let tf = 60"
    ),
    number(5)
  );
  // No program timeframe is needed for ta.secure.
  assert.deepEqual(evaluate("ta.secure(60, ta.ema(1)).value", null), number(5));
  assert.equal(
    runtimeMessage(evaluate("ta.secure(300, ta.ema(1)[3]).value")),
    "TA candle offset is outside the available history"
  );
});

test("ta.secure argument rules", () => {
  const cases: [string, string][] = [
    [
      "ta.secure(300, ta.candle())[1].close",
      "ta.secure history offset must be applied to its nested indicator call",
    ],
    [
      "ta.secure(300).close",
      "ta.secure expects a timeframe, one indicator call, and an optional static timeframe list",
    ],
    [
      "ta.secure(300, ta.candle(), [300], 1).close",
      "ta.secure expects a timeframe, one indicator call, and an optional static timeframe list",
    ],
    [
      "ta.secure(300, ta.candle(), 300).close",
      "the third ta.secure argument must be a static list, for example [60, 300]",
    ],
    [
      "ta.secure(300, ta.candle(), []).close",
      "the ta.secure timeframe list cannot be empty",
    ],
    [
      "ta.secure(300, ta.candle(), [tf]).close",
      "the ta.secure timeframe list must contain positive integer literals",
    ],
    [
      "ta.secure(300, ta.candle(), [1.5]).close",
      "the ta.secure timeframe list must contain positive integer literals in range",
    ],
    [
      "ta.secure(0, ta.candle()).close",
      "ta.secure timeframe must be a positive integer",
    ],
    [
      "ta.secure(1.5, ta.candle()).close",
      "ta.secure timeframe must be a non-negative integer",
    ],
    [
      "ta.secure(3000000000, ta.candle()).close",
      "ta.secure timeframe is outside the supported range",
    ],
    [
      "ta.secure(900, ta.candle()).close",
      "no worker TA state is available for timeframe 900",
    ],
    ["ta.secure(300, tf).close", "expected a TA indicator call"],
    [
      "ta.secure(300, tf[1]).close",
      "TA history index must follow an indicator call",
    ],
    [
      "ta.secure(300, math.abs(1)).close",
      "ta.secure second argument must be a non-secure ta.* call",
    ],
    [
      "ta.secure(300, ta.secure(60, ta.candle())).close",
      "ta.secure second argument must be a non-secure ta.* call",
    ],
  ];
  for (const [expression, message] of cases) {
    assert.equal(
      runtimeMessage(evaluate(expression, MINUTE, "let tf = [300]")),
      message,
      expression
    );
  }
});

test("ta.ntps is unavailable, as in live bots", () => {
  assert.equal(
    runtimeMessage(evaluate("ta.ntps().value")),
    "NTPS is unavailable in this TA context"
  );
});

test("a TaState registered once always serves its current contexts", () => {
  const state = new TaState(
    [{ timeframe: MINUTE, bars: 1 }],
    new Map([[MINUTE, bars([1, 2, 3])]]),
    60_000
  );
  const source = lines("fn main():", "    return ta.candle().close");
  assert.deepEqual(execute(source, state, MINUTE), number(1));
  state.advance(180_000);
  assert.deepEqual(execute(source, state, MINUTE), number(3));
});

// ---------------------------------------------------------------------------
// Directives
// ---------------------------------------------------------------------------

test("TA directives: program timeframe and secure timeframes", () => {
  assert.deepEqual(taDirectives(program(lines("fn main():", "    return 1"))), {
    ok: true,
    value: { timeframe: null, secureTimeframes: [] },
  });
  assert.deepEqual(
    taDirectives(
      program(
        lines(
          "// @program(timeframe=300)",
          "// @secure_timeframes(60, 900, 60)",
          "fn main():",
          "    return 1"
        )
      )
    ),
    { ok: true, value: { timeframe: 300, secureTimeframes: [60, 900] } }
  );
});

test("TA directive errors", () => {
  const main = ["fn main():", "    return 1"];
  const cases: [string[], string][] = [
    [
      ["// @program(timeframe=60)", "// @program(timeframe=300)"],
      "program can declare only one // @program directive",
    ],
    [
      ["// @program(60)"],
      "program directive must use // @program(timeframe=<seconds>)",
    ],
    [
      ["// @program(tf=60)"],
      "program directive must use // @program(timeframe=<seconds>)",
    ],
    [
      ["// @program(timeframe=60, extra=1)"],
      "program directive must use // @program(timeframe=<seconds>)",
    ],
    [
      ["// @program(timeframe=0)"],
      "program timeframe must be a positive integer literal",
    ],
    [
      ["// @program(timeframe=1.5)"],
      "program timeframe must be a positive integer literal",
    ],
    [
      ["// @program(timeframe=tf)"],
      "program timeframe must be a positive integer literal",
    ],
    [
      ["// @program(timeframe=3000000000)"],
      "program timeframe must be a positive integer literal",
    ],
    [
      ["// @secure_timeframes(60)", "// @secure_timeframes(300)"],
      "program can declare only one // @secure_timeframes(...) directive",
    ],
    [
      ["// @secure_timeframes()"],
      "// @secure_timeframes must list at least one timeframe in seconds",
    ],
    [
      ["// @secure_timeframes(tf=60)"],
      "// @secure_timeframes must use positional integer values",
    ],
    [
      ["// @secure_timeframes(60, 0)"],
      "secure timeframe declaration must be a positive integer literal",
    ],
  ];
  for (const [header, message] of cases) {
    assert.equal(compileMessage(...header, ...main), message, header.join(" "));
  }
});

// ---------------------------------------------------------------------------
// Static dependencies
// ---------------------------------------------------------------------------

test("dependencies come from module declarations, main, annotated handlers and the functions they reach", () => {
  const result = metadata(
    PROGRAM_MINUTE,
    "let seed = ta.ema(5).value",
    "fn helper():",
    "    return ta.rsi(14)[2].value",
    "fn unused():",
    "    return ta.cci(20).value",
    "fn main():",
    "    if ta.ema(9).value > 0:",
    "        return helper()",
    "    return ta.ema(9).value",
    "@on_position_update()",
    "fn on_update():",
    "    for item in [ta.Bollinger_Bands(20).upper]:",
    "        return item",
    "    return None"
  );
  assert.deepEqual(result.dependencies, [
    dependency("ema", [5]),
    dependency("ema", [9]),
    dependency("rsi", [14], { offset: 2 }),
    dependency("Bollinger_Bands", [20], { output: "upper" }),
  ]);
  assert.equal(result.timeframe, MINUTE);
  assert.deepEqual(result.indicatorHandlers, []);
  assert.deepEqual(result.requirements, [{ timeframe: MINUTE, bars: 20 }]);
});

test("dependencies keep every literal parameter, the period first", () => {
  const result = metadata(
    PROGRAM_MINUTE,
    "fn main():",
    "    return [ta.sar(14, 0.02, 0.2).nextSar, ta.emacross(12, 26)[1].value, ta.candle()[3].close, ta.ntps().value]"
  );
  assert.deepEqual(result.dependencies, [
    dependency("sar", [14, 0.02, 0.2], { output: "nextSar" }),
    dependency("emacross", [12, 26], { offset: 1 }),
    dependency("candle", [], { offset: 3, output: "close" }),
    dependency("ntps", []),
  ]);
  assert.deepEqual(result.requirements, [{ timeframe: MINUTE, bars: 27 }]);
});

test("static rules of direct TA calls", () => {
  const cases: [string, string][] = [
    [
      "ta.get(60, ta.ema(9)).value",
      "use ta.secure(timeframe, ta.indicator(...)) for a specific timeframe",
    ],
    [
      "ta.ema(9)",
      "ta.ema must select an output property, for example ta.ema(...).value",
    ],
    [
      "ta.ema(9)[1]",
      "ta.ema must select an output property, for example ta.ema(...).value",
    ],
    [
      "ta.ema(9)[k].value",
      "TA candle offset must be a non-negative integer literal",
    ],
    [
      "ta.ema(9)[1.5].value",
      "TA candle offset must be a non-negative integer literal",
    ],
    ["ta.ema(period).value", "TA period must be a positive integer literal"],
    ["ta.ema(9.5).value", "TA period must be a positive integer literal"],
    ["ta.ema(0).value", "TA period must be a positive integer literal"],
    [
      "ta.ema().value",
      "TA indicator `ema` requires a period as its first argument",
    ],
    [
      "ta.sar(14, step).value",
      "TA parameters for `sar` must be positive numeric literals in an annotated handler",
    ],
    [
      "ta.sar(14, 0, 0.2).value",
      "TA parameters for `sar` must be positive numeric literals in an annotated handler",
    ],
    [
      "ta.sar(14, step=0.02).value",
      "TA parameters for `sar` must be positive numeric literals in an annotated handler",
    ],
    ["ta.candle(1).close", "ta.candle does not accept parameters"],
    ["ta.ntps(1).value", "ta.ntps does not accept parameters"],
    // Calls nested in other expressions are found too.
    [
      "math.abs(ta.ema(x).value)",
      "TA period must be a positive integer literal",
    ],
  ];
  for (const [expression, message] of cases) {
    assert.equal(
      staticMessage(expression, PROGRAM_MINUTE),
      message,
      expression
    );
  }
  assert.equal(
    staticMessage("ta.ema(9).value"),
    "direct TA calls require // @program(timeframe=<seconds>)"
  );
});

test("difference from live: ta.Candle() is ta.candle() also in the static check", () => {
  // Live compares the raw name and asks `ta.Candle()` for a period.
  assert.deepEqual(
    metadata(PROGRAM_MINUTE, "fn main():", "    return ta.Candle().close")
      .dependencies,
    [dependency("Candle", [], { output: "close" })]
  );
  assert.equal(
    staticMessage("ta.CANDLE(1).close", PROGRAM_MINUTE),
    "ta.CANDLE does not accept parameters"
  );
});

test("ta.secure dependencies use a literal timeframe, a static list or @secure_timeframes", () => {
  const read = (expression: string, ...header: string[]) =>
    metadata(
      ...header,
      "fn main():",
      "    let tf = 300",
      `    return ${expression}`
    ).dependencies;

  assert.deepEqual(read("ta.secure(300, ta.ema(9)[2]).value"), [
    dependency("ema", [9], { offset: 2, timeframe: FIVE_MINUTES }),
  ]);
  assert.deepEqual(
    read("ta.secure(tf, ta.ema(9)).value", "// @secure_timeframes(300, 900)"),
    [
      dependency("ema", [9], { timeframe: FIVE_MINUTES }),
      dependency("ema", [9], { timeframe: 900 }),
    ]
  );
  // A static list wins over the literal timeframe and the declaration.
  assert.deepEqual(
    read(
      "ta.secure(300, ta.candle(), [60, 3600, 60]).close",
      "// @secure_timeframes(900)"
    ),
    [
      dependency("candle", [], { output: "close" }),
      dependency("candle", [], { output: "close", timeframe: 3600 }),
    ]
  );
  // ta.secure needs no @program timeframe.
  assert.equal(
    metadata("fn main():", "    return ta.secure(60, ta.ema(3)).value")
      .timeframe,
    null
  );
});

test("static rules of ta.secure", () => {
  const cases: [string, string][] = [
    [
      "ta.secure(tf, ta.ema(9)).value",
      "a variable ta.secure timeframe requires // @secure_timeframes(<seconds>, ...) so the worker can subscribe to its candles",
    ],
    [
      "ta.secure(300, ta.ema(9))",
      "ta.secure must select an output property, for example ta.secure(60, ta.sar(14)).value",
    ],
    [
      "ta.secure(300, ta.ema(9))[1].value",
      "ta.secure history offset must be applied to its nested indicator call",
    ],
    [
      "ta.secure(300).value",
      "ta.secure expects a timeframe, one indicator call, and an optional static timeframe list",
    ],
    [
      "ta.secure(300, ta.ema(9), [300], 1).value",
      "ta.secure expects a timeframe, one indicator call, and an optional static timeframe list",
    ],
    [
      "ta.secure(tf, ta.ema(9), tf).value",
      "ta.secure timeframe list must be a static list, for example [60, 300]",
    ],
    [
      "ta.secure(tf, ta.ema(9), []).value",
      "ta.secure timeframe list cannot be empty",
    ],
    [
      "ta.secure(tf, ta.ema(9), [60, tf]).value",
      "ta.secure timeframe list must be a positive integer literal",
    ],
    [
      "ta.secure(0, ta.ema(9)).value",
      "ta.secure timeframe must be a positive integer literal",
    ],
    [
      "ta.secure(300, tf).value",
      "ta.secure second argument must be an indicator call",
    ],
    [
      "ta.secure(300, math.abs(1)).value",
      "ta.secure second argument must be a non-secure ta.* call",
    ],
    [
      "ta.secure(300, ta.secure(60, ta.ema(9))).value",
      "ta.secure second argument must be a non-secure ta.* call",
    ],
    [
      "ta.secure(300, ta.ema(9)[tf]).value",
      "TA candle offset must be a non-negative integer literal",
    ],
    [
      "ta.secure(300, ta.ema(tf)).value",
      "TA period must be a positive integer literal",
    ],
  ];
  for (const [expression, message] of cases) {
    assert.equal(
      compileMessage(
        "fn main():",
        "    let tf = 300",
        `    return ${expression}`
      ),
      message,
      expression
    );
  }
});

// ---------------------------------------------------------------------------
// Indicator handlers and requirements
// ---------------------------------------------------------------------------

test("@on_indicator handlers list the dependencies they reach and need one bar of their timeframe", () => {
  const result = metadata(
    PROGRAM_MINUTE,
    "fn main():",
    "    return ta.ema(9).value",
    "fn slow_value():",
    "    return ta.secure(300, ta.rsi(14)[1]).value",
    "@on_indicator(300)",
    "fn on_slow():",
    "    return [ta.ema(9)[1].value, slow_value()]",
    "@on_indicator(900)",
    "fn on_quarter():",
    "    return None"
  );
  const ema = dependency("ema", [9]);
  const emaPrevious = dependency("ema", [9], { offset: 1 });
  const slowRsi = dependency("rsi", [14], {
    offset: 1,
    timeframe: FIVE_MINUTES,
  });
  assert.deepEqual(result.dependencies, [ema, emaPrevious, slowRsi]);
  // A direct call in a 300-second handler still reads the program timeframe.
  assert.deepEqual(result.indicatorHandlers, [
    {
      functionName: "on_slow",
      timeframe: FIVE_MINUTES,
      dependencies: [emaPrevious, slowRsi],
    },
    { functionName: "on_quarter", timeframe: 900, dependencies: [] },
  ]);
  assert.deepEqual(result.requirements, [
    { timeframe: MINUTE, bars: 10 },
    { timeframe: FIVE_MINUTES, bars: 15 },
    { timeframe: 900, bars: 1 },
  ]);
});

test("@on_indicator annotation rules", () => {
  const usage =
    "@on_indicator must use one positional timeframe argument and declare no function parameters";
  const cases: [string, string][] = [
    ["@on_indicator(60)\nfn handler(value):", usage],
    ["@on_indicator()\nfn handler():", usage],
    ["@on_indicator(60, 300)\nfn handler():", usage],
    ["@on_indicator(timeframe=60)\nfn handler():", usage],
    [
      "@on_indicator(tf)\nfn handler():",
      "@on_indicator timeframe must be a positive integer literal",
    ],
    [
      "@on_indicator(0)\nfn handler():",
      "@on_indicator timeframe must be a positive integer literal",
    ],
  ];
  for (const [header, message] of cases) {
    assert.equal(
      compileMessage(
        "fn main():",
        "    return None",
        header,
        "    return None"
      ),
      message,
      header
    );
  }
});

test("a program without TA calls or handlers needs no candles", () => {
  assert.deepEqual(metadata("fn main():", "    return 1"), {
    timeframe: null,
    secureTimeframes: [],
    dependencies: [],
    indicatorHandlers: [],
    requirements: [],
  });
});
