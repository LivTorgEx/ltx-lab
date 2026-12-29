import assert from "node:assert/strict";
import { test } from "node:test";

import type { Hotkey } from "klinecharts";

import { resolveShortcut } from "../constants/shortcuts";
import { applyChartHotkeys, createActiveChartStore } from "./activeChartStore";

function recordChanges(store: ReturnType<typeof createActiveChartStore>) {
  const changes: (string | null)[] = [];
  store.subscribe(() => changes.push(store.getActiveChartId()));
  return changes;
}

test("the first mounted chart takes shortcuts until another chart is pressed", () => {
  const store = createActiveChartStore();
  const changes = recordChanges(store);

  store.register("left");
  store.register("right");
  assert.equal(store.getActiveChartId(), "left");

  store.activate("right");
  store.activate("right");
  store.register("third");
  assert.equal(store.getActiveChartId(), "right");
  assert.deepEqual(changes, ["left", "right"]);
});

test("unmounting the active chart leaves no chart active until the next press or mount", () => {
  const store = createActiveChartStore();
  store.register("left");
  store.register("right");
  const changes = recordChanges(store);

  store.release("right");
  assert.equal(store.getActiveChartId(), "left");

  store.release("left");
  assert.equal(store.getActiveChartId(), null);

  store.register("next");
  assert.equal(store.getActiveChartId(), "next");
  assert.deepEqual(changes, [null, "next"]);
});

test("an unsubscribed listener is not called", () => {
  const store = createActiveChartStore();
  let calls = 0;
  const unsubscribe = store.subscribe(() => {
    calls += 1;
  });

  store.activate("left");
  unsubscribe();
  store.activate("right");
  assert.equal(calls, 1);
});

/** The hotkeys klinecharts 10.1.0 registers itself, with their key codes (its `hotkeys` map). */
const LIBRARY_HOTKEYS: Readonly<Record<string, readonly string[]>> = {
  scrollLeft: ["shift+arrowleft"],
  scrollRight: ["shift+arrowright"],
  zoomIn: ["shift+equal", "shift+numpadadd"],
  zoomOut: ["shift+minus", "shift+numpadsubtract"],
};

/** A chart that keeps its hotkey options as klinecharts does (`setHotkey` merges). */
function hotkeyChart() {
  let options: Hotkey = { enabled: true, exclude: [] };
  return {
    setHotkey: (next: Partial<Hotkey>) => {
      options = { ...options, ...next };
    },
    /** The library hotkeys a key press runs, by klinecharts' rule. */
    fired: (keys: string) =>
      options.enabled
        ? Object.entries(LIBRARY_HOTKEYS)
            .filter(([name]) => !options.exclude.includes(name))
            .filter(([, combos]) => combos.includes(keys))
            .map(([name]) => name)
        : [],
  };
}

const LIBRARY_KEYS = Object.values(LIBRARY_HOTKEYS).flat();

test("the active chart runs none of klinecharts' own Shift+Arrow and Shift+=/- keys", () => {
  const chart = hotkeyChart();
  assert.deepEqual(LIBRARY_KEYS.flatMap(chart.fired), [
    "scrollLeft",
    "scrollRight",
    "zoomIn",
    "zoomIn",
    "zoomOut",
    "zoomOut",
  ]);

  applyChartHotkeys(chart, true);
  assert.deepEqual(LIBRARY_KEYS.flatMap(chart.fired), []);
});

test("Shift+Right during a replay steps the replay and does not scroll the chart", () => {
  const chart = hotkeyChart();
  applyChartHotkeys(chart, true);
  const shiftRight = {
    key: "ArrowRight",
    code: "ArrowRight",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: true,
  };

  assert.equal(
    resolveShortcut(shiftRight, ["replay", "chart"], false)?.id,
    "replay_step"
  );
  assert.deepEqual(chart.fired("shift+arrowright"), []);
});

test("an inactive chart turns its library hotkeys off and keeps the exclude list", () => {
  const chart = hotkeyChart();
  applyChartHotkeys(chart, true);
  applyChartHotkeys(chart, false);

  assert.deepEqual(LIBRARY_KEYS.flatMap(chart.fired), []);
  applyChartHotkeys(chart, true);
  assert.deepEqual(chart.fired("shift+equal"), []);
});
