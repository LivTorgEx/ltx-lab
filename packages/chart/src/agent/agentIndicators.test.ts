import assert from "node:assert/strict";
import { test } from "node:test";

import type { IndicatorCatalogEntry } from "../components/IndicatorsDialog";
import type { ChartSettingsIndicator } from "../types/client/chart";
import {
  agentIndicator,
  agentIndicators,
  type AgentIndicatorContext,
} from "./agentIndicators";

const CATALOG: readonly IndicatorCatalogEntry[] = [
  { name: "EMA", calcParams: [25], label: "EMA", pane: "candle" },
  { name: "RSI", label: "RSI", pane: null },
];

function stored(
  id: string,
  name: string,
  visible = true
): ChartSettingsIndicator {
  return {
    id,
    indicator: {
      name,
      calcParams: [14],
      ...(visible ? {} : { visible: false }),
    },
    isStack: true,
  };
}

type Harness = {
  context: AgentIndicatorContext;
  added: IndicatorCatalogEntry[];
  calls: string[];
};

/** The indicator commands over in-memory indicators and recording operations. */
function harness(
  items: ChartSettingsIndicator[],
  parts: Partial<AgentIndicatorContext> = {}
): Harness {
  const added: IndicatorCatalogEntry[] = [];
  const calls: string[] = [];
  const context: AgentIndicatorContext = {
    operations: {
      remove: (ids) => {
        calls.push(`remove ${ids.join(",")}`);
        return true;
      },
      setHidden: (id, hidden) => {
        calls.push(`hide ${id} ${String(hidden)}`);
        return true;
      },
      moveToPane: (id, move) => {
        calls.push(`move ${id} ${move}`);
        return false;
      },
      pinToScale: (id, pin) => {
        calls.push(`pin ${id} ${pin}`);
        return true;
      },
      setVisualOrder: (id, order) => {
        calls.push(`order ${id} ${order}`);
        return true;
      },
    },
    stored: () => items,
    locked: false,
    catalog: () => CATALOG,
    add: (entry) => {
      added.push(entry);
      return `${entry.name.toLowerCase()}_1`;
    },
    saveInputs: (item, calcParams) => {
      calls.push(`inputs ${item.id} ${calcParams.join(",")}`);
      return calcParams.length === 1;
    },
    ...parts,
  };
  return { context, added, calls };
}

test("create adds the Indicators dialog's row of that name and returns its id", () => {
  const { context, added } = harness([]);

  assert.deepEqual(agentIndicator(context, { kind: "create", name: "EMA" }), {
    ok: true,
    value: { id: "ema_1" },
  });
  assert.deepEqual(added, [CATALOG[0]]);
});

test("an indicator the catalog does not list is not added", () => {
  const { context, added } = harness([]);

  assert.deepEqual(agentIndicator(context, { kind: "create", name: "Magic" }), {
    ok: false,
    code: "unknown_indicator",
  });
  assert.deepEqual(added, []);
});

test("a template the chart lacks adds nothing", () => {
  const { context } = harness([], { add: () => null });

  assert.deepEqual(agentIndicator(context, { kind: "create", name: "RSI" }), {
    ok: false,
    code: "unknown_indicator",
  });
});

test("Lock indicators keeps Remove and the Inputs tab away", () => {
  const { context, calls } = harness([stored("rsi_1", "RSI")], {
    locked: true,
  });

  assert.deepEqual(agentIndicator(context, { kind: "remove", id: "rsi_1" }), {
    ok: false,
    code: "not_available",
  });
  assert.deepEqual(
    agentIndicator(context, { kind: "inputs", id: "rsi_1", calcParams: [21] }),
    { ok: false, code: "not_available" }
  );
  assert.deepEqual(calls, []);
});

test("a command on an indicator the chart does not store changes nothing", () => {
  const { context, calls } = harness([stored("rsi_1", "RSI")]);

  assert.deepEqual(agentIndicator(context, { kind: "remove", id: "ema_9" }), {
    ok: false,
    code: "unknown_indicator",
  });
  assert.deepEqual(calls, []);
});

test("hiding a hidden indicator leaves it as it is", () => {
  const { context, calls } = harness([stored("rsi_1", "RSI", false)]);

  assert.deepEqual(
    agentIndicator(context, { kind: "hide", id: "rsi_1", hidden: true }),
    { ok: true, value: { id: "rsi_1" } }
  );
  agentIndicator(context, { kind: "hide", id: "rsi_1", hidden: false });
  assert.deepEqual(calls, ["hide rsi_1 false"]);
});

test("Inputs refuse other counts and values that are no numbers", () => {
  const { context, calls } = harness([stored("rsi_1", "RSI")]);

  assert.deepEqual(
    agentIndicator(context, {
      kind: "inputs",
      id: "rsi_1",
      calcParams: [21, 3],
    }),
    { ok: false, code: "unknown_field" }
  );
  assert.deepEqual(
    agentIndicator(context, {
      kind: "inputs",
      id: "rsi_1",
      calcParams: [Number.POSITIVE_INFINITY],
    }),
    { ok: false, code: "unknown_field" }
  );
  assert.deepEqual(
    agentIndicator(context, { kind: "inputs", id: "rsi_1", calcParams: [21] }),
    { ok: true, value: { id: "rsi_1" } }
  );
  assert.deepEqual(calls, ["inputs rsi_1 21,3", "inputs rsi_1 21"]);
});

test("a move the legend does not offer is not available", () => {
  const { context } = harness([stored("rsi_1", "RSI")]);

  assert.deepEqual(
    agentIndicator(context, { kind: "move", id: "rsi_1", move: "pane_above" }),
    { ok: false, code: "not_available" }
  );
});

test("the state lists stored indicators with their names and panes", () => {
  assert.deepEqual(
    agentIndicators(
      [stored("ema_1", "EMA"), stored("rsi_1", "RSI", false)],
      [
        { id: "ema_1", paneId: "candle_pane" },
        { id: "rsi_1", paneId: "pane_7" },
      ],
      CATALOG
    ),
    [
      {
        id: "ema_1",
        name: "EMA",
        label: "EMA",
        calcParams: [14],
        pane: "candle",
        hidden: false,
      },
      {
        id: "rsi_1",
        name: "RSI",
        label: "RSI",
        calcParams: [14],
        pane: "pane_7",
        hidden: true,
      },
    ]
  );
});
