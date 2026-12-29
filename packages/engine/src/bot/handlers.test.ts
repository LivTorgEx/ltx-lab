import test from "node:test";
import assert from "node:assert/strict";

import { formatEngineError } from "../runtime/errors";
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

/** The compile error text and its 1-based line. */
function annotationError(source: string): [string, number | null] {
  const failure = rejected(source);
  assert.equal(failure.error.kind, "compile");
  return [
    failure.error.message,
    failure.location === null ? null : failure.location.line,
  ];
}

const MAIN = lines("fn main():", "    return None", "");

/** The text that ends every `main` rule error (live). */
const MAIN_RECEIVES_NO_SIGNAL =
  'main runs once when the bot starts and receives no signal; handle signals in "@on_signal() fn on_signal(signal)"';

test("the handler table lists main, indicator, event, signal and action handlers", () => {
  const program = compiled(
    lines(
      "fn main():",
      "    return None",
      "",
      "@on_signal()",
      "fn on_grid_signal(signal):",
      "    return None",
      "",
      "@on_indicator(300)",
      "fn slow():",
      "    return None",
      "",
      "@on_indicator(60)",
      "fn fast_one():",
      "    return None",
      "",
      "@on_indicator(60)",
      "fn fast_two():",
      "    return None",
      "",
      "@on_order_update()",
      "fn on_order(order):",
      "    return None",
      "",
      "@on_position_opened()",
      "fn opened(position):",
      "    return None",
      "",
      "@on_position_closed()",
      "fn closed(position):",
      "    return None",
      "",
      "@on_position_update()",
      "fn updated():",
      "    return None",
      "",
      "@on_market_decision()",
      "fn decided():",
      "    return None",
      "",
      '@on_action("start")',
      "fn start(values):",
      "    return None",
      "",
      '@on_action("set_amount")',
      "fn set_amount(values):",
      "    return None"
    )
  );
  const handlers = program.handlers;
  assert.deepEqual(handlers.main, { functionName: "main" });
  assert.deepEqual(handlers.eventHandler("signal"), {
    kind: "signal",
    functionName: "on_grid_signal",
  });
  assert.deepEqual(
    handlers.indicatorHandlers(60).map((handler) => handler.functionName),
    ["fast_one", "fast_two"]
  );
  assert.deepEqual(
    handlers.indicatorHandlers(300).map((handler) => handler.functionName),
    ["slow"]
  );
  assert.deepEqual(handlers.indicatorHandlers(900), []);
  assert.deepEqual(handlers.indicatorTimeframes(), [60, 300]);
  assert.deepEqual(handlers.eventHandler("order_update"), {
    kind: "order_update",
    functionName: "on_order",
  });
  assert.equal(
    handlers.eventHandler("position_opened")?.functionName,
    "opened"
  );
  assert.equal(
    handlers.eventHandler("position_closed")?.functionName,
    "closed"
  );
  assert.equal(
    handlers.eventHandler("position_update")?.functionName,
    "updated"
  );
  assert.equal(
    handlers.eventHandler("market_decision")?.functionName,
    "decided"
  );
  assert.deepEqual(handlers.actionHandler("set_amount"), {
    code: "set_amount",
    functionName: "set_amount",
  });
  assert.equal(handlers.actionHandler("Set_Amount"), null);
  assert.equal(handlers.actionHandler("stop"), null);
});

test("a program without handlers has only main", () => {
  const handlers = compiled(MAIN).handlers;
  assert.deepEqual(handlers.main, { functionName: "main" });
  assert.deepEqual(handlers.indicators, []);
  assert.equal(handlers.eventHandler("order_update"), null);
  assert.equal(handlers.eventHandler("signal"), null);
  assert.deepEqual(handlers.actions, []);
});

test("fn main declares no parameters and no annotation", () => {
  const parameters = `bot fn main must not declare parameters: ${MAIN_RECEIVES_NO_SIGNAL}`;
  assert.deepEqual(
    annotationError(lines("fn main(signal):", "    return signal")),
    [parameters, 1]
  );
  assert.deepEqual(
    annotationError(lines("fn main(signal, extra):", "    return None")),
    [parameters, 1]
  );
  assert.deepEqual(
    annotationError(
      lines("@on_position_update()", "fn main():", "    return None")
    ),
    ["fn main is the program entry point and must not have an annotation", 2]
  );
  assert.deepEqual(
    annotationError(lines("@on_signal()", "fn main():", "    return None")),
    ["fn main is the program entry point and must not have an annotation", 2]
  );
});

test("@on_signal takes no annotation arguments, one signal parameter and one handler", () => {
  const handler = (annotation: string, parameters: string): string =>
    lines(MAIN, annotation, `fn on_signal(${parameters}):`, "    return None");
  assert.deepEqual(annotationError(handler('@on_signal("grid")', "signal")), [
    "@on_signal handler `on_signal` must not declare annotation arguments",
    4,
  ]);
  assert.deepEqual(annotationError(handler("@on_signal()", "")), [
    "@on_signal handler `on_signal` must declare exactly one parameter: signal",
    5,
  ]);
  assert.deepEqual(annotationError(handler("@on_signal()", "values")), [
    "@on_signal handler `on_signal` must declare exactly one parameter: signal",
    5,
  ]);
  assert.deepEqual(
    annotationError(
      lines(
        MAIN,
        "@on_signal()",
        "fn first(signal):",
        "    return None",
        "",
        "@on_signal()",
        "fn second(signal):",
        "    return None"
      )
    ),
    ["bot programs can define only one @on_signal handler", 8]
  );
});

test("@on_action needs one non-empty positional code string and a values parameter", () => {
  const handler = (annotation: string, parameters = "values"): string =>
    lines(MAIN, annotation, `fn act(${parameters}):`, "    return None");
  assert.deepEqual(annotationError(handler("@on_action()")), [
    '@on_action must use one code string argument, for example @on_action("start")',
    4,
  ]);
  assert.deepEqual(annotationError(handler('@on_action("a", "b")')), [
    '@on_action must use one code string argument, for example @on_action("start")',
    4,
  ]);
  assert.deepEqual(annotationError(handler("@on_action(1)")), [
    "@on_action argument must be a non-empty code string literal",
    4,
  ]);
  assert.deepEqual(annotationError(handler('@on_action(code="start")')), [
    '@on_action must use a non-empty positional code string, for example @on_action("start")',
    4,
  ]);
  assert.deepEqual(annotationError(handler('@on_action("   ")')), [
    '@on_action must use a non-empty positional code string, for example @on_action("start")',
    4,
  ]);
  assert.deepEqual(annotationError(handler('@on_action("start")', "")), [
    "@on_action handler must declare exactly one parameter: values",
    5,
  ]);
  assert.deepEqual(annotationError(handler('@on_action("start")', "value")), [
    "@on_action handler must declare exactly one parameter: values",
    5,
  ]);
});

test("an @on_action code may be handled once", () => {
  assert.deepEqual(
    annotationError(
      lines(
        MAIN,
        '@on_action("start")',
        "fn first(values):",
        "    return None",
        "",
        '@on_action("start")',
        "fn second(values):",
        "    return None"
      )
    ),
    ['@on_action("start") is defined more than once', 8]
  );
});

test("event handlers take no annotation arguments and their own parameters", () => {
  const handler = (annotation: string, parameters: string): string =>
    lines(MAIN, annotation, `fn handle(${parameters}):`, "    return None");
  assert.deepEqual(annotationError(handler("@on_order_update(1)", "order")), [
    "@on_order_update handler `handle` must not declare annotation arguments",
    4,
  ]);
  assert.deepEqual(annotationError(handler("@on_order_update()", "")), [
    "@on_order_update handler `handle` must declare exactly one parameter: order",
    5,
  ]);
  assert.deepEqual(annotationError(handler("@on_position_opened()", "order")), [
    "@on_position_opened handler `handle` must declare exactly one parameter: position",
    5,
  ]);
  assert.deepEqual(annotationError(handler("@on_position_closed()", "")), [
    "@on_position_closed handler `handle` must declare exactly one parameter: position",
    5,
  ]);
  assert.deepEqual(
    annotationError(handler("@on_position_update()", "position")),
    ["@on_position_update handler `handle` must not declare parameters", 5]
  );
  assert.deepEqual(
    annotationError(handler("@on_market_decision()", "decision")),
    ["@on_market_decision handler `handle` must not declare parameters", 5]
  );
});

test("each event has at most one handler", () => {
  assert.deepEqual(
    annotationError(
      lines(
        MAIN,
        "@on_position_update()",
        "fn first():",
        "    return None",
        "",
        "@on_position_update()",
        "fn second():",
        "    return None"
      )
    ),
    ["bot programs can define only one @on_position_update handler", 8]
  );
});

test("a function has at most one action or event annotation", () => {
  assert.deepEqual(
    annotationError(
      lines(
        MAIN,
        "@on_market_decision()",
        "@on_position_update()",
        "fn both():",
        "    return None"
      )
    ),
    ["function `both` can have only one bot handler annotation", 6]
  );
});

test("@on_indicator does not count as a handler annotation; unknown ones are ignored", () => {
  const program = compiled(
    lines(
      MAIN,
      "@on_indicator(60)",
      "@on_position_update()",
      "fn both():",
      "    return None",
      "",
      '@note("helper")',
      "fn helper():",
      "    return None"
    )
  );
  assert.equal(program.handlers.indicatorHandlers(60)[0]?.functionName, "both");
  assert.equal(
    program.handlers.eventHandler("position_update")?.functionName,
    "both"
  );
});

test("@on_indicator needs one positional positive integer and no parameters", () => {
  const indicator = (annotation: string, parameters = ""): string =>
    lines(MAIN, annotation, `fn bar(${parameters}):`, "    return None");
  const error = (source: string): string => rejected(source).error.message;
  assert.equal(
    error(indicator("@on_indicator()")),
    "@on_indicator must use one positional timeframe argument and declare no function parameters"
  );
  assert.equal(
    error(indicator("@on_indicator(60)", "event")),
    "@on_indicator must use one positional timeframe argument and declare no function parameters"
  );
  assert.equal(
    error(indicator("@on_indicator(timeframe=60)")),
    "@on_indicator must use one positional timeframe argument and declare no function parameters"
  );
  assert.equal(
    error(indicator("@on_indicator(1.5)")),
    "@on_indicator timeframe must be a positive integer literal"
  );
});
