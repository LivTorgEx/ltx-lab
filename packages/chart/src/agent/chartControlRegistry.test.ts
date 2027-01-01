import assert from "node:assert/strict";
import { test } from "node:test";

import { createChartControlRegistry } from "./chartControlRegistry";

test("a control's element is the one mounted last, until it is released", () => {
  const registry = createChartControlRegistry<string>();
  assert.equal(registry.element("forecast.button"), null);

  const releaseFirst = registry.register("forecast.button", "first");
  const releaseRemount = registry.register("forecast.button", "remount");
  registry.register("toolbar.trend", "trend");
  assert.equal(registry.element("forecast.button"), "remount");

  releaseRemount();
  releaseRemount();
  assert.equal(registry.element("forecast.button"), "first");
  assert.equal(registry.element("toolbar.trend"), "trend");

  releaseFirst();
  assert.equal(registry.element("forecast.button"), null);
});

test("one element mounted twice under an id stays until both are released", () => {
  const registry = createChartControlRegistry<string>();
  const releaseOne = registry.register("forecast.clear", "clear");
  const releaseTwo = registry.register("forecast.clear", "clear");

  releaseOne();
  assert.equal(registry.element("forecast.clear"), "clear");
  releaseTwo();
  assert.equal(registry.element("forecast.clear"), null);
});
