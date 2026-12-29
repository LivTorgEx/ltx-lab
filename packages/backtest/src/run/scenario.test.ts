import assert from "node:assert/strict";
import { test } from "node:test";

import {
  ScenarioTimeline,
  orderedScenario,
  scenarioError,
  scenarioEventLabel,
  scenarioSignal,
  skippedScenarioDiagnostic,
} from "./scenario";
import type { BacktestActionDefinition, ScenarioEvent } from "../protocol";

const ACTIONS: readonly BacktestActionDefinition[] = [
  { code: "set_amount", name: "Set amount", params: [] },
];

function action(id: string, time: number, code = "set_amount"): ScenarioEvent {
  return { id, time_ms: time, kind: "action", code, values: { amount: 5 } };
}

function signal(id: string, time: number): ScenarioEvent {
  return {
    id,
    time_ms: time,
    kind: "signal",
    code: "open_long",
    direction: "long",
    values: { size: 1, note: "x" },
  };
}

test("a valid scenario has no error; signal codes are free", () => {
  assert.equal(scenarioError([action("a", 10), signal("b", 5)], ACTIONS), null);
  assert.equal(scenarioError([], []), null);
});

test("scenario errors name the event and the problem", () => {
  assert.equal(
    scenarioError([action("", 1)], ACTIONS),
    "scenario event 1 needs an id"
  );
  assert.equal(
    scenarioError([action("a", 1), action("a", 2)], ACTIONS),
    "scenario event 2 repeats the id `a`"
  );
  assert.equal(
    scenarioError([action("a", Number.NaN)], ACTIONS),
    "scenario event 1 needs a finite time"
  );
  assert.equal(
    scenarioError([action("a", 1, "")], ACTIONS),
    "scenario event 1 needs a code"
  );
  assert.equal(
    scenarioError(
      [
        {
          id: "a",
          time_ms: 1,
          kind: "action",
          code: "set_amount",
          values: { amount: Number.POSITIVE_INFINITY },
        },
      ],
      ACTIONS
    ),
    "scenario event 1: value `amount` must be a finite number"
  );
  assert.equal(
    scenarioError([signal("s", 1), action("a", 2, "set_margin")], ACTIONS),
    "scenario event 2: bot action code `set_margin` is not configured"
  );
});

test("events are ordered by time; equal times keep the list order", () => {
  const events = [action("c", 30), action("a", 10), signal("b", 10)];
  assert.deepEqual(
    orderedScenario(events).map((event) => event.id),
    ["a", "b", "c"]
  );
});

test("the timeline hands out each event at the first close at or after its time", () => {
  const timeline = new ScenarioTimeline([
    action("late", 250),
    action("early", -5),
    signal("exact", 200),
    action("tie", 200),
  ]);
  assert.deepEqual(
    timeline.due(100).map((event) => event.id),
    ["early"]
  );
  assert.deepEqual(timeline.due(199), []);
  assert.deepEqual(
    timeline.due(200).map((event) => event.id),
    ["exact", "tie"]
  );
  assert.deepEqual(
    timeline.remaining().map((event) => event.id),
    ["late"]
  );
  assert.deepEqual(
    timeline.due(300).map((event) => event.id),
    ["late"]
  );
  assert.deepEqual(timeline.due(400), []);
  assert.deepEqual(timeline.remaining(), []);
});

test("skipped events and signals carry the event data", () => {
  const event = signal("go", 1234);
  assert.equal(scenarioEventLabel(event), "signal open_long");
  assert.deepEqual(skippedScenarioDiagnostic(event, "the bot stopped"), {
    time: 1234,
    kind: "scenario_skipped",
    message:
      "scenario event go (signal open_long) was not applied: the bot stopped",
  });
  if (event.kind !== "signal") {
    throw new Error("expected a signal event");
  }
  assert.deepEqual(
    scenarioSignal(event, "exchange#base-quote#swap", 101.5, {
      margin: 250,
      leverage: 3,
    }),
    {
      symbolKey: "exchange#base-quote#swap",
      direction: "long",
      code: "open_long",
      price: 101.5,
      leverage: 3,
      margin: 250,
      values: { size: 1, note: "x" },
    }
  );
});
