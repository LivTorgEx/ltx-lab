import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createTransientDrawingRegistry,
  transientMenuItems,
  type TransientDrawingRegistration,
} from "./transientDrawings";

function forecast(
  id: string,
  label = "Forecast",
  menuItems: TransientDrawingRegistration["menuItems"] = ["remove", "settings"]
): TransientDrawingRegistration {
  return {
    id,
    kind: "forecast",
    label,
    fields: { steps: 10 },
    onFieldChange: () => undefined,
    onRemove: () => undefined,
    menuItems,
    undoable: false,
  };
}

test("a registered transient drawing is found by its overlay id until it unregisters", () => {
  const registry = createTransientDrawingRegistry();
  let changes = 0;
  const unsubscribe = registry.subscribe(() => {
    changes += 1;
  });
  const unregister = registry.register(forecast("path"));
  assert.equal(registry.get("path")?.label, "Forecast");
  assert.equal(registry.get("other"), null);
  assert.equal(registry.list().length, 1);

  unregister();
  assert.equal(registry.get("path"), null);
  assert.equal(changes, 2);

  unsubscribe();
  registry.register(forecast("path"));
  assert.equal(changes, 2);
});

test("a registration with the same id replaces the earlier one, whose unregister is then a no-op", () => {
  const registry = createTransientDrawingRegistry();
  const first = registry.register(forecast("path", "Old"));
  const second = registry.register(forecast("path", "New"));
  assert.equal(registry.list().length, 1);
  assert.equal(registry.get("path")?.label, "New");

  first();
  assert.equal(registry.get("path")?.label, "New");
  second();
  assert.equal(registry.get("path"), null);
});

test("the context menu lists the registered rows in TradingView's order", () => {
  assert.deepEqual(transientMenuItems(forecast("a")), ["settings", "remove"]);
  assert.deepEqual(transientMenuItems(forecast("a", "Forecast", ["remove"])), [
    "remove",
  ]);
});
