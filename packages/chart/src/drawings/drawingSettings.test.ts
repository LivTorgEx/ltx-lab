import assert from "node:assert/strict";
import { test } from "node:test";

import {
  DEFAULT_DRAWINGS,
  DEFAULT_INTERVAL_VISIBILITY,
  decodeDrawings,
  decodeIntervalVisibility,
  drawingsPanelVisible,
  withDrawingsPanelVisible,
} from "./drawingSettings";

test("drawings stored with only today's eye keep it and default the new fields", () => {
  assert.deepEqual(decodeDrawings({ visible: false }), {
    ...DEFAULT_DRAWINGS,
    visible: false,
  });
});

test("stored toolbar choices are kept and unknown ones default", () => {
  const drawings = decodeDrawings({
    hideOption: "all",
    lockOption: "indicators",
    magnetChoice: "strong_magnet",
    newDrawingSync: "layout",
    cursor: "demonstration",
    panelVisible: false,
    toolbarOffset: { x: -40, y: 12.5 },
  });

  assert.equal(drawings.hideOption, "all");
  assert.equal(drawings.lockOption, "indicators");
  assert.equal(drawings.magnetChoice, "strong_magnet");
  assert.equal(drawings.newDrawingSync, "layout");
  assert.equal(drawings.cursor, "demonstration");
  assert.equal(drawings.panelVisible, false);
  assert.deepEqual(drawings.toolbarOffset, { x: -40, y: 12.5 });

  assert.deepEqual(
    decodeDrawings({
      hideOption: "everything",
      magnetChoice: "normal",
      cursor: "laser",
      panelVisible: "yes",
      toolbarOffset: { x: 3 },
    }),
    DEFAULT_DRAWINGS
  );
});

test("the drawing toolbar shows by default except on compact charts", () => {
  assert.equal(drawingsPanelVisible(DEFAULT_DRAWINGS, false), true);
  assert.equal(drawingsPanelVisible(DEFAULT_DRAWINGS, true), false);

  const hiddenWide = withDrawingsPanelVisible(DEFAULT_DRAWINGS, false, false);
  assert.equal(drawingsPanelVisible(hiddenWide, false), false);
  const shownCompact = withDrawingsPanelVisible(DEFAULT_DRAWINGS, true, true);
  assert.equal(drawingsPanelVisible(shownCompact, true), true);
});

test("turning the panel on and off on a compact chart leaves the wide chart's panel", () => {
  const shown = withDrawingsPanelVisible(DEFAULT_DRAWINGS, true, true);
  const back = withDrawingsPanelVisible(shown, true, false);
  assert.equal(drawingsPanelVisible(back, true), false);
  assert.equal(drawingsPanelVisible(back, false), true);

  // A panel hidden on the wide chart stays hidden there after the compact round trip.
  const hiddenWide = withDrawingsPanelVisible(DEFAULT_DRAWINGS, false, false);
  const roundTrip = withDrawingsPanelVisible(
    withDrawingsPanelVisible(hiddenWide, true, true),
    true,
    false
  );
  assert.equal(drawingsPanelVisible(roundTrip, false), false);
  // The wide choice does not open the panel on a compact chart.
  const shownWide = withDrawingsPanelVisible(DEFAULT_DRAWINGS, false, true);
  assert.equal(drawingsPanelVisible(shownWide, true), false);
});

test("stored wide and compact panel choices load separately", () => {
  const drawings = decodeDrawings({
    panelVisible: true,
    compactPanelVisible: true,
  });
  assert.equal(drawingsPanelVisible(drawings, false), true);
  assert.equal(drawingsPanelVisible(drawings, true), true);
  assert.equal(
    drawingsPanelVisible(decodeDrawings({ compactPanelVisible: "yes" }), true),
    false
  );
});

test("interval visibility keeps valid unit ranges and resets invalid ones", () => {
  const visibility = decodeIntervalVisibility({
    ticks: false,
    seconds: { enabled: false, from: 1, to: 5 },
    minutes: { enabled: true, from: 5, to: 30 },
    hours: { enabled: false, from: 3, to: 2 },
    days: { enabled: true, from: 1, to: 400 },
    ranges: false,
  });

  // The chart has no tick, seconds or range intervals: their stored keys are ignored.
  assert.deepEqual(Object.keys(visibility), [
    "minutes",
    "hours",
    "days",
    "weeks",
    "months",
  ]);
  assert.deepEqual(visibility.minutes, { enabled: true, from: 5, to: 30 });
  assert.deepEqual(visibility.hours, {
    ...DEFAULT_INTERVAL_VISIBILITY.hours,
    enabled: false,
  });
  assert.deepEqual(visibility.days, DEFAULT_INTERVAL_VISIBILITY.days);
  assert.deepEqual(
    decodeIntervalVisibility(undefined),
    DEFAULT_INTERVAL_VISIBILITY
  );
});
