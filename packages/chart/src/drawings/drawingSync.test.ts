import assert from "node:assert/strict";
import { test } from "node:test";

import {
  createDrawingSyncLayouts,
  DRAWING_SYNC_CHOICES,
  drawingShownOn,
  drawingSyncAvailable,
  drawingSyncChoice,
  drawingSyncFor,
  type DrawingSyncTarget,
} from "./drawingSync";

const TILE_A: DrawingSyncTarget = { chartId: "trade-a", layoutId: "grid-1" };
const TILE_B: DrawingSyncTarget = { chartId: "trade-b", layoutId: "grid-1" };
const OTHER_LAYOUT: DrawingSyncTarget = {
  chartId: "trade-c",
  layoutId: "grid-2",
};
const SINGLE: DrawingSyncTarget = { chartId: "screener", layoutId: null };

test("a global drawing shows on every chart of the symbol", () => {
  const sync = { kind: "global" } as const;

  [TILE_A, TILE_B, OTHER_LAYOUT, SINGLE].forEach((target) =>
    assert.equal(drawingShownOn(sync, target), true)
  );
});

test("a layout drawing shows on the charts of its layout only", () => {
  const sync = { kind: "layout", layoutId: "grid-1" } as const;

  assert.equal(drawingShownOn(sync, TILE_A), true);
  assert.equal(drawingShownOn(sync, TILE_B), true);
  assert.equal(drawingShownOn(sync, OTHER_LAYOUT), false);
  assert.equal(drawingShownOn(sync, SINGLE), false);
});

test("a chart drawing (Not synced) shows on its own chart only", () => {
  const sync = { kind: "chart", chartId: "trade-a" } as const;

  assert.equal(drawingShownOn(sync, TILE_A), true);
  assert.equal(drawingShownOn(sync, TILE_B), false);
  assert.equal(drawingShownOn(sync, { ...SINGLE, chartId: "trade-a" }), true);
});

test("new drawings take the chosen sync in a layout and sync globally outside one", () => {
  assert.deepEqual(drawingSyncFor("chart", TILE_A), {
    kind: "chart",
    chartId: "trade-a",
  });
  assert.deepEqual(drawingSyncFor("layout", TILE_A), {
    kind: "layout",
    layoutId: "grid-1",
  });
  assert.deepEqual(drawingSyncFor("global", TILE_A), { kind: "global" });

  assert.deepEqual(drawingSyncFor("chart", SINGLE), { kind: "global" });
  assert.deepEqual(drawingSyncFor("layout", SINGLE), { kind: "global" });

  // A drawing made Not synced on tile A shows there and not on tile B.
  const made = drawingSyncFor("chart", TILE_A);
  assert.equal(drawingShownOn(made, TILE_A), true);
  assert.equal(drawingShownOn(made, TILE_B), false);
});

test("the Sync menu marks the choice a drawing was made with", () => {
  DRAWING_SYNC_CHOICES.forEach((choice) =>
    assert.equal(drawingSyncChoice(drawingSyncFor(choice, TILE_A)), choice)
  );
});

test("Sync drawings shows from the second chart of a layout and hides when one is left", () => {
  const layouts = createDrawingSyncLayouts();
  let changes = 0;
  layouts.subscribe(() => {
    changes += 1;
  });

  // The trade page with one tile: a single-chart page.
  const leaveA = layouts.join("grid-1", "tile-a");
  assert.equal(drawingSyncAvailable("grid-1", layouts), false);

  // "Add chart": both tiles show Sync drawings.
  const leaveB = layouts.join("grid-1", "tile-b");
  assert.equal(drawingSyncAvailable("grid-1", layouts), true);

  // A chart of another layout does not count for this one.
  const leaveC = layouts.join("grid-2", "tile-c");
  assert.equal(drawingSyncAvailable("grid-2", layouts), false);

  // The second tile is removed: the remaining tile hides it again.
  leaveB();
  assert.equal(drawingSyncAvailable("grid-1", layouts), false);
  // A second leave of the same chart changes nothing.
  leaveB();
  assert.equal(layouts.chartCount("grid-1"), 1);

  leaveA();
  leaveC();
  assert.equal(layouts.chartCount("grid-1"), 0);
  assert.equal(layouts.chartCount("grid-2"), 0);
  assert.equal(changes, 6);
});

test("a chart outside a layout never shows Sync drawings", () => {
  const layouts = createDrawingSyncLayouts();
  layouts.join("grid-1", "tile-a");
  layouts.join("grid-1", "tile-b");

  assert.equal(drawingSyncAvailable(null, layouts), false);
});
