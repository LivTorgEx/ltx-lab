import assert from "node:assert/strict";
import { test } from "node:test";
import { utils } from "klinecharts";

import { sessionBreakTimes } from "../navigation/timeScaleActions";
import { overrideOverlayData } from "./overrideOverlayData";
import {
  EMPTY_POINTER_EFFECT,
  RIPPLE_DURATION,
  addRipple,
  expirePointerEffects,
  movePointer,
  pointerEffectFigures,
  pointerEffectLook,
  type PointerEffectColors,
  type PointerEffectData,
} from "./pointerEffect";
import type { SessionBreaksData } from "./sessionBreaks";

const COLORS: PointerEffectColors = {
  dot: "#ffffff",
  accent: (alpha) => `rgba(0, 0, 255, ${alpha})`,
};

const HOUR = 3_600_000;
const JAN_1 = Date.UTC(2026, 0, 1);
const BREAK_COLOR = "#2962ff";

type EngineUpdate<Data> = {
  id?: string;
  points?: ReadonlyArray<{ timestamp: number; value: number }>;
  extendData?: Data | null;
};

/**
 * One overlay of a chart, updated as klinecharts does it: the overlay keeps a copy of the
 * created data, and an update's `extendData` is merged into that object in place
 * (klinecharts `OverlayImp.override`).
 */
function engineOverlay<Data>(id: string, extendData: Data) {
  const overlay: { id: string; extendData: Data | null } = {
    id,
    extendData: null,
  };
  utils.merge(overlay, { extendData });
  const sent: EngineUpdate<Data>[] = [];
  const chart = {
    overrideOverlay(update: EngineUpdate<Data>): boolean {
      sent.push(update);
      if (update.id !== overlay.id) {
        return false;
      }
      if (update.extendData !== undefined) {
        utils.merge(overlay, { extendData: update.extendData });
      }
      return true;
    },
  };
  return { overlay, sent, chart };
}

/** Hourly bar times from `from`. */
function hours(from: number, count: number): number[] {
  return Array.from({ length: count }, (_, index) => from + index * HOUR);
}

test("an ended ripple leaves only the ring at the pointer on the effect overlay", () => {
  const look = pointerEffectLook("demonstration");
  let state = movePointer(
    EMPTY_POINTER_EFFECT,
    "candle_pane",
    10,
    10,
    0,
    false
  );
  state = addRipple(state, 100);
  const early: PointerEffectData = {
    figures: pointerEffectFigures(state, look, 100, COLORS),
  };
  state = expirePointerEffects(state, 100 + RIPPLE_DURATION);
  const late: PointerEffectData = {
    figures: pointerEffectFigures(state, look, 100 + RIPPLE_DURATION, COLORS),
  };
  assert.equal(early.figures.length, 2);
  assert.equal(late.figures.length, 1);

  const { overlay, chart } = engineOverlay("effect", early);
  overrideOverlayData(chart, { id: "effect", extendData: late });
  assert.deepEqual(overlay.extendData, late);
});

test("the session breaks of a shorter bar list keep none of the old list's breaks", () => {
  // 20:00 on 1 January to 02:00 on 4 January, then a shorter history from 20:00 on 3 January.
  const before: SessionBreaksData = {
    times: sessionBreakTimes(hours(JAN_1 + 20 * HOUR, 55), 3_600, "UTC"),
    color: BREAK_COLOR,
  };
  const after: SessionBreaksData = {
    times: sessionBreakTimes(hours(JAN_1 + 68 * HOUR, 7), 3_600, "UTC"),
    color: BREAK_COLOR,
  };
  assert.deepEqual(before.times, [
    JAN_1 + 24 * HOUR,
    JAN_1 + 48 * HOUR,
    JAN_1 + 72 * HOUR,
  ]);
  assert.deepEqual(after.times, [JAN_1 + 72 * HOUR]);

  const { overlay, chart } = engineOverlay("breaks", before);
  overrideOverlayData(chart, {
    id: "breaks",
    points: [{ timestamp: JAN_1 + 68 * HOUR, value: 0 }],
    extendData: after,
  });
  assert.deepEqual(overlay.extendData, after);
});

test("an update without data is sent once and the overlay keeps its data", () => {
  const breaks: SessionBreaksData = {
    times: [JAN_1 + 24 * HOUR],
    color: BREAK_COLOR,
  };
  const { overlay, sent, chart } = engineOverlay("breaks", breaks);
  const update = {
    id: "breaks",
    points: [{ timestamp: JAN_1, value: 0 }],
  };
  overrideOverlayData(chart, update);
  assert.deepEqual(sent, [update]);
  assert.deepEqual(overlay.extendData, breaks);
});
